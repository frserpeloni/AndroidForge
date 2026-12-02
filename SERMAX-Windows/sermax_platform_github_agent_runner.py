"""Equipe SERMAX para desenvolvimento controlado da SERMAX Platform."""

from __future__ import annotations

import os
import sys
import tempfile
from pathlib import Path

from sermax_dev_team import DevelopmentTeam
from sermax_groq_backend import GroqChatBackend
from sermax_workspace import TestRunner, WorkspaceAdapter, WorkspaceError


class PlatformWorkspaceAdapter(WorkspaceAdapter):
    """Restringe a tarefa remota aos dois arquivos explicitamente autorizados."""

    ALLOWED_PLATFORM_FILES = {
        "backend/lan_security.py",
        "tests/test_lan_security.py",
    }

    def _resolve(self, relative: str | Path, *, allow_missing: bool = False) -> Path:
        raw = str(relative).replace("\\", "/")
        normalized = "/".join(raw.split("/"))
        if normalized not in self.ALLOWED_PLATFORM_FILES:
            raise WorkspaceError(
                "Fora do escopo: esta tarefa autoriza exclusivamente "
                "backend/lan_security.py e tests/test_lan_security.py."
            )
        return super()._resolve(relative, allow_missing=allow_missing)


CONTEXT_FILES = (
    "backend/lan_security.py",
    "tests/test_lan_security.py",
)
MAX_CONTEXT_CHARS = 4_500
MAX_CONTEXT_FILE_CHARS = 3_500


def collect_code_context(project_root: Path) -> str:
    """Coleta contexto real, priorizado e com truncamento sempre identificado."""
    sections: list[str] = []
    remaining = MAX_CONTEXT_CHARS

    for relative in CONTEXT_FILES:
        path = project_root / relative
        if remaining <= 0:
            break
        try:
            if not path.is_file() or path.stat().st_size > 1_000_000:
                continue
            content = path.read_text(encoding="utf-8")
        except (OSError, UnicodeDecodeError):
            continue

        allowance = min(MAX_CONTEXT_FILE_CHARS, remaining)
        excerpt = content[:allowance]
        section = f"\n--- {relative} ({len(content)} caracteres) ---\n{excerpt}"
        if len(excerpt) < len(content):
            section += (
                "\n[ARQUIVO TRUNCADO: contexto parcial. "
                "Não inferir conteúdo ausente.]"
            )
        if len(section) > remaining:
            section = section[:remaining]
        sections.append(section)
        remaining -= len(section)

    if not sections:
        return "[NENHUM ARQUIVO DE CONTEXTO DISPONÍVEL]"
    return "\n".join(sections)


def main() -> int:
    objective = os.environ.get("SERMAX_DEV_TASK", "").strip()
    if not objective:
        print("SERMAX_DEV_TASK vazio.", file=sys.stderr)
        return 2

    project_root = Path(__file__).resolve().parents[1] / "SERMAX-Platform"
    if not project_root.is_dir():
        print("SERMAX-Platform ausente no checkout.", file=sys.stderr)
        return 2

    workspace = PlatformWorkspaceAdapter(project_root)
    test_runner = TestRunner(workspace, timeout_seconds=300, isolate_as_nobody=True)
    backend = GroqChatBackend(max_retries=3)
    evidence = (
        "GitHub Actions em checkout isolado. Esta tarefa autoriza escrita exclusivamente "
        "em backend/lan_security.py e tests/test_lan_security.py. O adaptador rejeita "
        "qualquer outro caminho, inclusive outros módulos backend, launcher, README e server.py. "
        "A validação do workspace impõe esse limite tecnicamente, não dependa somente do prompt. "
        "Exija unittest. Toda alteração de comportamento deve incluir teste novo ou atualizado "
        "em tests/test_*.py. Nunca declare que adicionou teste se nenhum arquivo de teste estiver "
        "em files. Se o contexto estiver marcado como truncado, não infira código ausente. "
        "O TestRunner roda unittest e compileall em sandbox descartável; falha provoca rollback. "
        "Não altere frontend, instalador, workflows, SERMAX-Windows, Terminal, memória, backups, "
        "SERMAX Control ou Drive Connect. Não acesse C:\\SERMAX. Não faça merge nem altere main. "
        "CI Linux não comprova homologação Windows. O PC central permanece como servidor único. "
        "Esta tarefa inicial está limitada ao módulo backend/lan_security.py e "
        "tests/test_lan_security.py: implemente pareamento por código de uso único, expiração, "
        "limites de tentativas, armazenamento de hash de credenciais, autenticação por dispositivo "
        "e revogação, com testes positivos e negativos. Não altere backend/server.py, launcher, "
        "bind, middleware, CORS, Host/Origin, TLS ou firewall nesta etapa. Não abra portas nem "
        "exponha a API. A proposta deve ser JSON puro com exatamente summary, files e tests. "
        "Inclua unittest nos testes propostos e baseie-se no código real abaixo.\n"
        + collect_code_context(project_root)
    )
    team = DevelopmentTeam(
        Path(tempfile.gettempdir()) / "sermax-platform-development-team.sqlite3",
        model_call=backend,
        max_attempts=2,
        workspace_adapter=workspace,
        test_runner=test_runner,
    )
    task_id = team.enqueue(objective, evidence=evidence)
    print(f"Tarefa SERMAX Platform registrada: {task_id}")
    team.run_next()
    result = team.get_task(task_id)
    print(f"Status: {result['status']}")
    if result["status"] != "completed":
        print(result.get("error", "Tarefa não concluída."), file=sys.stderr)
        return 1
    print(result["result"])
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
