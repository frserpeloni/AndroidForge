import os
import sys
import tempfile
import threading
import types
import unittest
from pathlib import Path
from unittest.mock import patch

import sermax_platform_launcher as launcher


class LauncherCoreEnvironmentTests(unittest.TestCase):
    def test_run_server_separates_core_code_and_persistent_data_paths(self):
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary)
            backend = root / "backend"
            core = root / "SERMAX-Windows"
            data = root / "isolated-data"
            backend.mkdir()
            core.mkdir()
            (backend / "server.py").write_text("app = None", encoding="utf-8")
            (core / "sermax_core.py").write_text("# core", encoding="utf-8")

            fake_uvicorn = types.ModuleType("uvicorn")

            class Config:
                def __init__(self, *args, **kwargs):
                    pass

            class Server:
                should_exit = False
                started = False

                def __init__(self, config):
                    pass

                def run(self):
                    return None

            fake_uvicorn.Config = Config
            fake_uvicorn.Server = Server

            previous = {
                key: os.environ.get(key)
                for key in ("SERMAX_CORE_DIR", "SERMAX_ROOT", "SERMAX_DATA_DIR", "SERMAX_PLATFORM_DATA")
            }
            try:
                with (
                    patch.object(launcher, "configure_logging"),
                    patch.object(launcher.os, "chdir"),
                    patch.object(launcher, "wait_for_health", return_value=False),
                    patch.object(launcher, "shutdown_server", return_value=True),
                    patch.dict(sys.modules, {"uvicorn": fake_uvicorn}),
                    patch.dict(os.environ, {}, clear=False),
                ):
                    launcher._run_server(
                        types.SimpleNamespace(health_timeout=0.01, no_browser=True),
                        root,
                        data,
                    )
                    self.assertEqual(Path(os.environ["SERMAX_CORE_DIR"]), core.resolve())
                    self.assertEqual(Path(os.environ["SERMAX_ROOT"]), core.resolve())
                    self.assertEqual(Path(os.environ["SERMAX_DATA_DIR"]), data.resolve())
                    self.assertEqual(Path(os.environ["SERMAX_PLATFORM_DATA"]), data)
            finally:
                for key, value in previous.items():
                    if value is None:
                        os.environ.pop(key, None)
                    else:
                        os.environ[key] = value


if __name__ == "__main__":
    unittest.main()
