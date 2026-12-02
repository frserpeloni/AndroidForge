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
        "backend/run_local.bat",
        "tests/test_platform_windows_stop.py",
    }

    def _resolve(self, relative: str | Path, *, allow_missing: bool = False) -> Path:
        raw = str(relative).replace("\\", "/")
        normalized = "/".join(raw.split("/"))
        if normalized not in self.ALLOWED_PLATFORM_FILES:
            raise WorkspaceError(
                "Fora do escopo: esta tarefa autoriza exclusivamente "
                "backend/run_local.bat e tests/test_platform_windows_stop.py."
            )
        return super()._resolve(relative, allow_missing=allow_missing)


CONTEXT_FILES = (
    "backend/run_local.bat",
    "tests/test_platform_windows_stop.py",
    "sermax_platform_launcher.py",
    "backend/windows_stop.py",
)
MAX_CONTEXT_CHARS = 4_500
MAX_CONTEXT_FILE_CHARS = 3_500


def collect_code_context(project_root: Path) -> str:
    """Coleta contexto real, priorizado e com truncamento sempre identificado."""
    sections: list[str] = []
    used = 0
    marker = (
        "\\n[ARQUIVO TRUNCADO: contexto parcial. "
        "Não inferir conteúdo ausente.]"
    )

    for relative in CONTEXT_FILES:
        path = project_root / relative
        separator = "\\n" if sections else ""
        available = MAX_CONTEXT_CHARS - used - len(separator)
        if available <= 0:
            break
        try:
            if not path.is_file() or path.stat().st_size > 1_000_000:
                continue
            content = path.read_text(encoding="utf-8")
        except (OSError, UnicodeDecodeError):
            continue

        header = f"--- {relative} ({len(content)} caracteres) ---\\n"
        body_budget = min(MAX_CONTEXT_FILE_CHARS, available - len(header))
        if body_budget < 0:
            break

        truncated = len(content) > body_budget
        if truncated:
            body_budget = min(body_budget, max(0, available - len(header) - len(marker)))
        excerpt = content[:body_budget]
        section = header + excerpt
        if truncated:
            section += marker

        if len(section) > available:
            # Não sacrificar o marcador para preencher o limite.
            break
        sections.append(section)
        used += len(separator) + len(section)

    if not sections:
        return "[NENHUM ARQUIVO DE CONTEXTO DISPONÍVEL]"
    return "\\n".join(sections)


def main() -> int:
    # Tarefa fixa: prevalece sobre o texto antigo ainda presente no workflow.
    objective = (
        "Investigue e corrija a falha Windows no teste "
        "test_run_local_batch_signals_event_without_starting_server. "
        "Determine por evidência por que run_local.bat --stop retorna código "
        "diferente de zero ou bloqueia. Corrija o fluxo do batch para operações "
        "de controle sem exigir entrada interativa em CI. Preserve mensagens e "
        "códigos de erro. Atualize os testes para cobrir sucesso e falhas do "
        "launcher e ausência de interpretador quando aplicável. Não aumente "
        "timeout para mascarar o problema. Não altere launcher, windows_stop.py, "
        "server.py, frontend, workflows, instalador ou qualquer outro arquivo. "
        "A proposta deve conter somente os dois arquivos autorizados."
    )

    project_root = Path(__file__).resolve().parents[1] / "SERMAX-Platform"
    if not project_root.is_dir():
        print("SERMAX-Platform ausente no checkout.", file=sys.stderr)
        return 2

    workspace = PlatformWorkspaceAdapter(project_root)
    test_runner = TestRunner(workspace, timeout_seconds=300, isolate_as_nobody=True)
    backend = GroqChatBackend(max_retries=3)
    evidence = (
        "GitHub Actions em checkout isolado. Escrita autorizada exclusivamente em "
        "backend/run_local.bat e tests/test_platform_windows_stop.py. O adaptador "
        "rejeita tecnicamente qualquer outro caminho. O launcher e "
        "backend/windows_stop.py são contexto somente leitura. Investigue a causa "
        "primária do retorno não zero antes de corrigir. O batch não deve bloquear "
        "em pause em execução não interativa; preserve mensagens e códigos de erro. "
        "Não esconda falhas do launcher, não converta erro em sucesso e não aumente "
        "timeout para mascarar o problema. Inclua testes unittest para os ramos "
        "alterados. Se o contexto estiver truncado, não infira conteúdo ausente. "
        "O TestRunner executa unittest e compileall em sandbox descartável; falha "
        "provoca rollback. Não altere outros módulos, workflows, SERMAX-Windows, "
        "Terminal, memória, backups, SERMAX Control ou Drive Connect. Não acesse "
        "C:\\SERMAX. Não faça merge nem altere main. CI Linux não comprova "
        "homologação Windows. Preserve a API em loopback e não abra portas. "
        "A proposta deve ser JSON puro com exatamente summary, files e tests. "
        "Inclua unittest nos testes propostos e baseie-se no código real abaixo.\\n"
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
