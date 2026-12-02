"""Testes da política de acesso remoto atrás de proxy confiável."""
import asyncio
import hashlib
import os
import sqlite3
import tempfile
import threading
import unittest
from contextlib import closing
from pathlib import Path
from unittest.mock import patch

from fastapi.testclient import TestClient

import server
from lan_security import approve_pairing_locally, finalize_pairing, generate_pairing_code, reserve_pairing
from pairing_rate_limit import SQLiteSlidingWindowRateLimiter


PUBLIC_HOST = "sermax-test.example.ts.net"
PUBLIC_ORIGIN = "https://" + PUBLIC_HOST


class RemoteAccessGuardTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        server.DATA_DIR = Path(self.temp.name)
        server.DB_PATH = server.DATA_DIR / "platform.sqlite3"
        server.SECURITY_DB_PATH = server.DATA_DIR / "device_security.sqlite3"
        server.initialize_database()
        self.client = TestClient(server.app, client=("127.0.0.1", 51234))
        self.local_headers = {"host": "127.0.0.1:8765"}
        self.proxy_headers = {
            "host": PUBLIC_HOST,
            "origin": PUBLIC_ORIGIN,
            "x-forwarded-proto": "https",
        }
        self.env = patch.dict(os.environ, {
            "SERMAX_REMOTE_ACCESS_ENABLED": "1",
            "SERMAX_PUBLIC_HOST": PUBLIC_HOST,
            "SERMAX_TRUSTED_PROXY_IPS": "127.0.0.1,::1",
        })
        self.env.start()

    def tearDown(self):
        self.env.stop()
        self.client.close()
        self.temp.cleanup()

    def _credential(self):
        device = "android-remote-test"
        code = generate_pairing_code(device, db_path=server.SECURITY_DB_PATH)
        reservation = reserve_pairing(device, code, db_path=server.SECURITY_DB_PATH)
        self.assertIsNotNone(reservation)
        self.assertTrue(approve_pairing_locally(reservation, device, db_path=server.SECURITY_DB_PATH))
        credential = finalize_pairing(reservation, device, db_path=server.SECURITY_DB_PATH)
        self.assertTrue(credential)
        return device, credential

    def test_global_request_body_limit_rejects_oversized_body_before_route_parsing(self):
        body = b"x" * (server.MAX_REQUEST_BODY_BYTES + 1)
        response = self.client.post(
            "/api/chat/stream",
            content=body,
            headers=self.local_headers,
        )
        self.assertEqual(response.status_code, 413)

    def test_local_loopback_interface_remains_available(self):
        with patch.dict(os.environ, {"SERMAX_REMOTE_ACCESS_ENABLED": "0"}):
            response = self.client.get("/api/health", headers=self.local_headers)
        self.assertEqual(response.status_code, 200)


    def test_remote_authenticated_requests_are_rate_limited_per_device(self):
        device, credential = self._credential()
        headers = {
            **self.proxy_headers,
            "cookie": f"sermax_device_id={device}; sermax_device_credential={credential}",
        }
        with patch.object(server, "REMOTE_REQUEST_RATE_LIMITER",
                          SQLiteSlidingWindowRateLimiter(limit=1, window_seconds=60)):
            first = self.client.get("/api/projects", headers=headers)
            second = self.client.get("/api/projects", headers=headers)
        self.assertEqual(first.status_code, 200)
        self.assertEqual(second.status_code, 429)
        self.assertEqual(second.headers.get("retry-after"), "60")
        self.assertEqual(second.headers.get("cache-control"), "no-store")
        with closing(sqlite3.connect(server.SECURITY_DB_PATH)) as conn:
            audit = conn.execute(
                "SELECT event,device_hash FROM remote_security_audit ORDER BY event_id DESC LIMIT 1"
            ).fetchone()
        self.assertEqual(audit[0], "rate_limit_rejected")
        self.assertEqual(audit[1], hashlib.sha256(device.encode("utf-8")).hexdigest())
        self.assertNotIn(credential, str(audit))

    def test_failed_authentication_is_audited_without_credentials(self):
        response = self.client.get("/api/projects", headers=self.proxy_headers)
        self.assertEqual(response.status_code, 401)
        with closing(sqlite3.connect(server.SECURITY_DB_PATH)) as conn:
            audit = conn.execute(
                "SELECT event,device_hash FROM remote_security_audit ORDER BY event_id DESC LIMIT 1"
            ).fetchone()
        self.assertEqual(audit, ("authentication_rejected", None))

    def test_remote_concurrency_slot_is_released_after_response(self):
        device, credential = self._credential()
        headers = {
            **self.proxy_headers,
            "cookie": f"sermax_device_id={device}; sermax_device_credential={credential}",
        }
        semaphore = asyncio.Semaphore(1)
        with patch.object(server, "REMOTE_REQUEST_SEMAPHORE", semaphore):
            response = self.client.get("/api/projects", headers=headers)
            self.assertEqual(response.status_code, 200)
            self.assertEqual(semaphore._value, 1)

    def test_remote_streaming_slot_is_held_until_stream_finishes(self):
        device, credential = self._credential()
        headers = {
            **self.proxy_headers,
            "cookie": f"sermax_device_id={device}; sermax_device_credential={credential}",
        }
        started = threading.Event()
        release = threading.Event()
        response_data = {}
        semaphore = asyncio.Semaphore(1)

        def fake_chat_request(payload, on_update=None):
            started.set()
            if on_update is not None:
                on_update("resposta parcial")
            if not release.wait(timeout=5):
                raise RuntimeError("stream test timed out")
            return {
                "conversation_id": "stream-test",
                "answer": "resposta completa",
                "created_at": "2026-11-28T00:00:00+00:00",
            }

        def consume_stream():
            with self.client.stream(
                "POST",
                "/api/chat/stream",
                json={"message": "teste de streaming"},
                headers=headers,
            ) as response:
                response_data["status"] = response.status_code
                response_data["body"] = response.read().decode("utf-8")

        with patch.object(server, "REMOTE_REQUEST_SEMAPHORE", semaphore), \
             patch.object(server, "_chat_request", side_effect=fake_chat_request):
            consumer = threading.Thread(target=consume_stream)
            consumer.start()
            self.assertTrue(started.wait(timeout=3))
            self.assertEqual(semaphore._value, 0)
            release.set()
            consumer.join(timeout=5)
            self.assertFalse(consumer.is_alive())

        self.assertEqual(response_data["status"], 200)
        self.assertIn("event: complete", response_data["body"])
        self.assertEqual(semaphore._value, 1)

    def test_remote_concurrency_limit_rejects_when_capacity_is_exhausted(self):
        device, credential = self._credential()
        headers = {
            **self.proxy_headers,
            "cookie": f"sermax_device_id={device}; sermax_device_credential={credential}",
        }
        with patch.object(server, "REMOTE_REQUEST_SEMAPHORE", asyncio.Semaphore(0)):
            response = self.client.get("/api/projects", headers=headers)
        self.assertEqual(response.status_code, 429)
        self.assertEqual(response.headers.get("retry-after"), "2")
        self.assertEqual(response.headers.get("cache-control"), "no-store")
        with closing(sqlite3.connect(server.SECURITY_DB_PATH)) as conn:
            audit = conn.execute(
                "SELECT event FROM remote_security_audit ORDER BY event_id DESC LIMIT 1"
            ).fetchone()
        self.assertEqual(audit, ("concurrency_limit_rejected",))

    def test_public_health_endpoint_does_not_disclose_core_state(self):
        response = self.client.get("/api/health", headers=self.proxy_headers)
        self.assertEqual(response.status_code, 200)
        self.assertEqual(
            set(response.json()),
            {"status", "service", "version"},
        )

    def test_remote_data_routes_require_individual_device_credential(self):
        missing = self.client.get("/api/projects", headers=self.proxy_headers)
        self.assertEqual(missing.status_code, 401)

        device, credential = self._credential()
        headers = {
            **self.proxy_headers,
            "cookie": f"sermax_device_id={device}; sermax_device_credential={credential}",
        }
        accepted = self.client.get("/api/projects", headers=headers)
        self.assertEqual(accepted.status_code, 200)

    def test_remote_mutations_require_exact_origin(self):
        headers = {key: value for key, value in self.proxy_headers.items() if key != "origin"}
        response = self.client.post("/api/device/pairing/reserve", json={
            "device_id": "phone", "code": "invalid"
        }, headers=headers)
        self.assertEqual(response.status_code, 403)

    def test_authenticated_device_session_uses_cookie_identity(self):
        device, credential = self._credential()
        headers = {
            **self.proxy_headers,
            "cookie": f"sermax_device_id={device}; sermax_device_credential={credential}",
        }
        response = self.client.get("/api/device/session", headers=headers)
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json(), {"authenticated": True, "device_id": device})

    def test_remote_logout_clears_both_protected_cookies_without_revoking_device(self):
        device, credential = self._credential()
        headers = {
            **self.proxy_headers,
            "cookie": f"sermax_device_id={device}; sermax_device_credential={credential}",
        }
        response = self.client.post("/api/device/logout", headers=headers)
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json(), {"logged_out": True, "device_id": device})
        cookies = response.headers.get_list("set-cookie")
        self.assertEqual(len(cookies), 2)
        self.assertTrue(all("max-age=0" in value.lower() for value in cookies))
        self.assertTrue(all("httponly" in value.lower() for value in cookies))
        self.assertTrue(all("secure" in value.lower() for value in cookies))
        self.assertEqual(response.headers.get("cache-control"), "no-store")

        still_valid = self.client.get("/api/device/session", headers=headers)
        self.assertEqual(still_valid.status_code, 200)

    def test_remote_logout_requires_authenticated_device(self):
        response = self.client.post("/api/device/logout", headers=self.proxy_headers)
        self.assertEqual(response.status_code, 401)

    def test_remote_admin_routes_remain_forbidden_even_with_valid_credential(self):
        device, credential = self._credential()
        headers = {
            **self.proxy_headers,
            "cookie": f"sermax_device_id={device}; sermax_device_credential={credential}",
        }
        response = self.client.get("/api/local/pairings/pending", headers=headers)
        self.assertEqual(response.status_code, 403)

    def test_remote_request_requires_exact_public_host_and_https_assertion(self):
        wrong_host = self.client.get(
            "/api/projects", headers={**self.proxy_headers, "host": "attacker.example"}
        )
        self.assertEqual(wrong_host.status_code, 403)

        no_https = self.client.get(
            "/api/projects", headers={k: v for k, v in self.proxy_headers.items()
                                      if k != "x-forwarded-proto"}
        )
        self.assertEqual(no_https.status_code, 403)

        wrong_origin = self.client.get(
            "/api/projects", headers={**self.proxy_headers, "origin": "https://attacker.example"}
        )
        self.assertEqual(wrong_origin.status_code, 403)

    def test_remote_access_is_closed_when_feature_flag_is_off(self):
        with patch.dict(os.environ, {"SERMAX_REMOTE_ACCESS_ENABLED": "0"}):
            response = self.client.get("/api/health", headers=self.proxy_headers)
        self.assertEqual(response.status_code, 403)

    def test_untrusted_network_peer_is_rejected_even_with_proxy_headers(self):
        external = TestClient(server.app, client=("192.0.2.40", 51235))
        try:
            response = external.get("/api/health", headers=self.proxy_headers)
            self.assertEqual(response.status_code, 403)
        finally:
            external.close()


if __name__ == "__main__":
    unittest.main()
