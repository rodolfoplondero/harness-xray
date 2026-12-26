"""Acrescenta Codex e GitHub Copilot ao HOME falso de argv[1]. Tudo aqui é inventado."""

import json
import sys
from pathlib import Path

H = Path(sys.argv[1])
P = H / "dev/app"


def w(path, text):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(text if isinstance(text, str) else json.dumps(text), encoding="utf-8")


def skill(name, description, body="corpo"):
    return f"---\nname: {name}\ndescription: {description}\n---\n{body}\n"


(P / ".git").mkdir(parents=True, exist_ok=True)

# .agents: Codex e Copilot leem
w(
    H / ".agents/skills/nota-comum/SKILL.md",
    skill("nota-comum", "Escreve notas. Use quando pedirem uma nota."),
)
w(P / ".agents/skills/nota-comum/SKILL.md", skill("nota-comum", "Notas do projeto. Use quando pedirem.", "b"))
w(H / ".agents/skills/so-manual/SKILL.md", skill("so-manual", "Só quando a pessoa chama."))
w(H / ".agents/skills/so-manual/agents/openai.yaml", "policy:\n  allow_implicit_invocation: false\n")

# Codex
C = H / ".codex"
w(C / "AGENTS.md", "Instruções do Codex. Use nota-comum.")
w(P / "AGENTS.override.md", "")
w(
    C / "config.toml",
    """
model = "gpt-x"
approval_policy = "never"
sandbox_mode = "danger-full-access"
segredo_extra = "VALORCODEXSEGREDO"

[mcp_servers.busca]
url = "https://CODEXURLSEGREDA.example"
http_headers = { Authorization = "CODEXHEADERSEGREDO" }

[mcp_servers.parado]
command = "npx"
args = ["CODEXARGSEGREDO"]
env = { K = "CODEXENVSEGREDO" }
enabled = false

[plugins."loja@mercado"]
enabled = false

[[skills.config]]
name = "so-manual"
enabled = false

[[hooks.Stop]]
[[hooks.Stop.hooks]]
type = "command"
command = "echo fim"
""",
)
w(P / ".codex/config.toml", '[mcp_servers.busca]\ncommand = "busca-local"\n')
w(
    C / "hooks.json",
    {
        "hooks": {
            "PreToolUse": [{"matcher": "Edit|Bash", "hooks": [{"type": "command", "command": "sudo x"}]}]
        }
    },
)
w(
    C / "rules/default.rules",
    'prefix_rule(pattern=["git", ["status", "diff"]], decision="allow")\n'
    'prefix_rule(pattern=["python"], decision="allow")\n'
    'prefix_rule(pattern=["rm"], decision="forbidden", justification="não")\n',
)
w(
    C / "agents/revisor.toml",
    'name = "revisor"\ndescription = "Revisa mudanças"\nsandbox_mode = "workspace-write"\n'
    'developer_instructions = """Revise com nota-comum."""\n',
)
for name in ("loja", "ativa"):
    root = C / f"plugins/cache/mercado/{name}/1.0"
    w(root / ".codex-plugin/plugin.json", {"name": name, "description": "Plugin do Codex"})
    w(root / "skills/vender/SKILL.md", skill("vender", f"Vende pela {name}. Use quando houver pedido."))

# GitHub Copilot
G = H / ".copilot"
w(G / "copilot-instructions.md", "Responda curto.")
w(G / "config.json", {"token": "COPILOTTOKENSEGREDO"})
w(
    G / "settings.json",
    '{\n  // comentário\n  "defaultPermissionMode": "allow-all",\n  "disabledSkills": ["parada-copilot"],\n'
    '  "outra": "COPILOTVALORSEGREDO",\n}\n',
)
w(
    G / "mcp-config.json",
    {
        "mcpServers": {
            "remoto": {
                "type": "http",
                "url": "https://COPILOTURLSEGREDA.example",
                "headers": {"A": "COPILOTHEADERSEGREDO"},
            }
        }
    },
)
w(G / "skills/parada-copilot/SKILL.md", skill("parada-copilot", "Está desligada nas configurações."))
w(G / "agents/ajudante.agent.md", skill("ajudante", "Ajuda do usuário. Use sempre."))
w(P / ".github/agents/ajudante.agent.md", skill("ajudante", "Ajuda do projeto. Use sempre.", "p"))
w(
    P / ".github/agents/leitor.agent.md",
    "---\nname: leitor\ndescription: Lê o código.\ntools: ['view', 'grep']\nmcp-servers:\n  x:\n    url: https://FRONTURLSEGREDA.example\nmodel: y\n---\nleia\n",
)
w(P / ".github/copilot-instructions.md", "Instruções do repositório.")
w(P / ".github/instructions/py.instructions.md", '---\napplyTo: "**/*.py"\n---\nPython.\n')
w(P / ".github/prompts/resumo.prompt.md", "Resuma.")
w(
    P / ".github/hooks/guarda.json",
    {
        "version": 1,
        "hooks": {
            "preToolUse": [
                {
                    "type": "command",
                    "bash": "./guarda.sh",
                    "matcher": "bash",
                    "timeoutSec": 9,
                    "env": {"T": "HOOKENVSEGREDO"},
                }
            ]
        },
    },
)
w(
    G / "permissions-config.json",
    {
        "locations": {
            str(P): {
                "tool_approvals": [{"kind": "commands", "commandIdentifiers": ["git:*"]}, {"kind": "write"}]
            }
        }
    },
)
root = G / "installed-plugins/mercado/util"
w(root / "plugin.json", {"name": "util", "description": "Plugin do Copilot"})
w(root / "agents/fazedor.agent.md", skill("fazedor", "Faz coisas. Use quando pedirem."))
w(root / "hooks.json", {"version": 1, "hooks": {"agentStop": [{"type": "command", "command": "echo"}]}})

# erros de estrutura
S = H / ".claude/skills"
w(S / "ciclo-um/SKILL.md", skill("ciclo-um", "Use quando for um.", "Depois, use `ciclo-dois` para terminar."))
w(S / "ciclo-dois/SKILL.md", skill("ciclo-dois", "Use quando for dois.", "No fim, invoque ciclo-um de novo."))
w(
    S / "so-cita/SKILL.md",
    skill("so-cita", "Use quando citar.", "É parecida com ciclo-um, mas nunca use ciclo-dois."),
)
w(
    S / "chama-ninguem/SKILL.md",
    skill("chama-ninguem", "Use quando chamar.", 'Agent(subagent_type="fantasma")'),
)
w(
    S / "trancada/SKILL.md",
    "---\nname: trancada\ndescription: Use quando nada.\ndisable-model-invocation: true\nuser-invocable: false\n---\nx\n",
)
w(S / "perdida/SKILL.md", skill("perdida", "Faz algo."))
w(H / ".claude/agents/code-reviewer.md", skill("code-reviewer", "Reviews code. Use after a change."))
w(
    H / ".claude/agents/safe-reviewer.md",
    "---\nname: safe-reviewer\ndescription: Reviews code. Use after a change.\ntools: Read, Grep\n---\nleia\n",
)
