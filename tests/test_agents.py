"""Os demais agentes de código: tabela AGENTS, agente desconhecido e máquina sem Claude Code. Uso: python tests/test_agents.py [caminho do scanner]"""

import importlib.util
import json
import os
import subprocess
import sys
import tempfile
from pathlib import Path

HERE = Path(__file__).resolve().parent
SCANNER = Path(
    sys.argv[1] if len(sys.argv) > 1 else HERE.parent / "plugin/skills/harness-xray/pt/scan_harness.py"
)
folder = tempfile.TemporaryDirectory()
H = Path(folder.name).resolve() / "home"
subprocess.run(
    [sys.executable, str(HERE / "fixture_agents.py"), str(H)],
    check=True,
    env={**os.environ, "PYTHONUTF8": "1"},
)
os.environ.update(HOME=str(H), USERPROFILE=str(H))
for name in "CLAUDE_CONFIG_DIR CODEX_HOME COPILOT_HOME XDG_CONFIG_HOME CLINE_DIR OPENCODE_CONFIG_DIR".split():
    os.environ.pop(name, None)
sys.dont_write_bytecode = True
spec = importlib.util.spec_from_file_location("scanner", SCANNER)
scanner = importlib.util.module_from_spec(spec)
spec.loader.exec_module(scanner)
failures = []


def ok(name, passed, detail=""):
    print("ok   " if passed else "FALHA", name, "" if passed else str(detail)[:700])
    if not passed:
        failures.append(name)


def scan(project="dev/loja"):
    graph = scanner.scan(H / ".claude", H / project)
    return graph, {n["id"]: n for n in graph["nodes"]}


def risky(id_, level, text):
    return any(r["level"] == level and text in r["text"] for r in N[id_].get("risks", []))


graph, N = scan()
for text in (json.dumps(graph), json.dumps(scanner.export_texts(graph))):
    ok("nada privado e nada fora do projeto", "SEGRED" not in text and "FORADOPROJETO" not in text)
ok(
    "os agentes são achados, com nome",
    graph["apps"]
    == {
        "cursor": "Cursor",
        "gemini": "Gemini CLI",
        "opencode": "OpenCode",
        "devin": "Devin/Windsurf",
        "cline": "Cline",
        "qwen": "Qwen Code",
        "novo-agente": "Novo-agente",
    },
    graph["apps"],
)
ok("sem Claude Code, nada dele entra", all("claude" not in n.get("apps", ["claude"]) for n in graph["nodes"]))
ok("pasta do VS Code não vira agente", "vscode" not in graph["apps"])
readers = ["cursor", "gemini", "opencode", "devin", "cline", "qwen"]
ok("skill de .agents vale em quem lê a pasta", N["skill:nota-comum (.agents)"]["apps"] == readers)
ok("AGENTS.md é uma peça só", N["memory:AGENTS.md"]["apps"] == [x for x in readers if x != "gemini"])

ok("Cursor: regra sempre ativa conta no contexto", N["memory:rules/base.mdc (Cursor)"]["tokens"] > 0)
ok("Cursor: regra por arquivo não conta", "tokens" not in N["memory:rules/ui/tela.mdc (Cursor)"])
ok("Cursor: o subagente do projeto vale", N["agent:revisor (usuário) (Cursor)"].get("shadowed") is True)
ok("Cursor: o script do hook é lido", risky("hook:preToolUse (Cursor)", "high", "baixa um script"))
ok("Cursor: plugin local", N["skill:kit:medir (Cursor)"]["apps"] == ["cursor"])

if scanner.tomllib:
    ok("Gemini CLI: comando em TOML", N["command:git:commit (Gemini CLI)"]["description"] == "Faz commit")
    ok("Gemini CLI: política", "Bash(rm:*)" in N["permission:deny (Gemini CLI)"]["body"])
ok("Gemini CLI: skill desligada", N["skill:parada (Gemini CLI)"].get("disabled") is True)
ok("Gemini CLI: shell liberado é risco", risky("permission:allow (Gemini CLI)", "high", "qualquer comando"))
ok("Gemini CLI: MCP com trust é risco", risky("mcp:nuvem (Gemini CLI)", "medium", "trust"))
ok("Gemini CLI: extensão com MCP e contexto", "memory:mapas:GEMINI.md (Gemini CLI)" in N)

ok("OpenCode: permissão do formato 1", risky("permission:allow (OpenCode)", "high", "Bash(*)"))
ok("OpenCode: permissão do formato 2", "Bash(npm test)" in N["permission:allow (OpenCode)"]["body"])
ok("OpenCode: MCP dos dois formatos", N["mcp:docs (OpenCode)"]["disabled"] and "mcp:banco (OpenCode)" in N)
ok("OpenCode: pasta agent, no singular", "agent:pesquisador (OpenCode)" in N)
ok("OpenCode: instructions, só dentro do projeto", "memory:estilo.md (~/dev/loja/docs) (OpenCode)" in N)
ok("OpenCode: agente embutido desligado", N["agent:plan (OpenCode)"].get("disabled") is True)
ok("OpenCode: plugin em código", risky("plugin:avisa (OpenCode)", "medium", "acessa a rede"))

ok("Devin: Exec conta como shell", risky("permission:allow (Devin/Windsurf)", "high", "Bash(*)"))
ok("Devin: hooks.v1.json é o próprio objeto", "hook:PreToolUse (Devin/Windsurf)" in N)
ok("Devin: agente em AGENT.md usa o nome da pasta", "agent:leitor (Devin/Windsurf)" in N)
ok("Devin: lê as regras e workflows do Windsurf", "command:entregar (Devin/Windsurf)" in N)
ok("Devin: lê também as regras do Cursor", "devin" in N["memory:rules/base.mdc (Cursor)"]["apps"])

ok("Cline: a skill do usuário vale", N["skill:testar-tudo (projeto) (Cline)"].get("shadowed") is True)
ok("Cline: paths deixa a regra condicional", "tokens" not in N["memory:.clinerules/parte.md (Cline)"])
ok("Cline: hook é o arquivo com o nome do evento", risky("hook:PreToolUse (Cline)", "medium", "sudo"))
ok("Cline: autoApprove aparece", risky("mcp:arquivos (Cline)", "low", "ler, gravar"))

ok("agente só com nome na lista", "mcp:qw (Qwen Code)" in N and "skill:traduzir-texto (Qwen Code)" in N)
ok("agente desconhecido entra pela pasta", "memory:rules/casa.md (Novo-agente)" in N)

# só o que é comum: sem agente nenhum, .agents e AGENTS.md ainda aparecem
other = Path(folder.name).resolve() / "outra"
(other / "app/.agents/skills/so-aqui").mkdir(parents=True)
(other / "app/.agents/skills/so-aqui/SKILL.md").write_text("---\nname: so-aqui\ndescription: x\n---\ny")
(other / "app/AGENTS.md").write_text("Comum.")
os.environ.update(HOME=str(other), USERPROFILE=str(other))
graph = scanner.scan(other / ".claude", other / "app")
ids = {n["id"] for n in graph["nodes"]}
ok(
    "sem agente conhecido, a base comum aparece",
    graph["apps"] == {"agents": ".agents"} and {"skill:so-aqui (.agents)", "memory:AGENTS.md"} <= ids,
    (graph["apps"], ids),
)

# um link simbólico para a skill já lida, como o que `npx skills` cria, não vira outra peça
if os.name == "posix":
    for d in (".claude", ".trae"):
        (other / d / "skills").mkdir(parents=True)
        (other / d / "skills/so-aqui").symlink_to(other / "app/.agents/skills/so-aqui")
    graph = scanner.scan(other / ".claude", other / "app")
    found = [n for n in graph["nodes"] if n["type"] == "skill"]
    ok("link simbólico não duplica", len(found) == 1 and "trae" in found[0]["apps"], found)
    ok("com Claude Code, as tools dele voltam", any(n["id"] == "tool:Bash" for n in graph["nodes"]))

print(len(failures), "falhas")
sys.exit(bool(failures))
