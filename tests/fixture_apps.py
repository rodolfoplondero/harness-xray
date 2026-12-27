"""Adds Codex and GitHub Copilot to the fake HOME in argv[1]. Everything here is made up."""

import json
import sys
from pathlib import Path

H = Path(sys.argv[1])
P = H / "dev/app"


def w(path, text):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(text if isinstance(text, str) else json.dumps(text), encoding="utf-8")


def skill(name, description, body="body"):
    return f"---\nname: {name}\ndescription: {description}\n---\n{body}\n"


(P / ".git").mkdir(parents=True, exist_ok=True)

# .agents: Codex and Copilot read it
w(
    H / ".agents/skills/shared-note/SKILL.md",
    skill("shared-note", "Writes notes. Use when someone asks for a note."),
)
w(P / ".agents/skills/shared-note/SKILL.md", skill("shared-note", "Project notes. Use when asked.", "b"))
w(H / ".agents/skills/manual-only/SKILL.md", skill("manual-only", "Only when the person calls it."))
w(H / ".agents/skills/manual-only/agents/openai.yaml", "policy:\n  allow_implicit_invocation: false\n")

# Codex
C = H / ".codex"
w(C / "AGENTS.md", "Codex instructions. Use shared-note.")
w(P / "AGENTS.override.md", "")
w(
    C / "config.toml",
    """
model = "gpt-x"
approval_policy = "never"
sandbox_mode = "danger-full-access"
private_extra = "VALUECODEXCLASSIFIED"

[mcp_servers.search]
url = "https://CODEXURLCLASSIFIED.example"
http_headers = { Authorization = "CODEXHEADERCLASSIFIED" }

[mcp_servers.stopped]
command = "npx"
args = ["CODEXARGCLASSIFIED"]
env = { K = "CODEXENVCLASSIFIED" }
enabled = false

[plugins."shop@market"]
enabled = false

[[skills.config]]
name = "manual-only"
enabled = false

[[hooks.Stop]]
[[hooks.Stop.hooks]]
type = "command"
command = "echo end"
""",
)
w(P / ".codex/config.toml", '[mcp_servers.search]\ncommand = "search-local"\n')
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
    'prefix_rule(pattern=["rm"], decision="forbidden", justification="no")\n',
)
w(
    C / "agents/inspector.toml",
    'name = "inspector"\ndescription = "Reviews changes"\nsandbox_mode = "workspace-write"\n'
    'developer_instructions = """Review with shared-note."""\n',
)
for name in ("shop", "active"):
    root = C / f"plugins/cache/market/{name}/1.0"
    w(root / ".codex-plugin/plugin.json", {"name": name, "description": "Codex plugin"})
    w(root / "skills/sell/SKILL.md", skill("sell", f"Sells through {name}. Use when there is an order."))

# GitHub Copilot
G = H / ".copilot"
w(G / "copilot-instructions.md", "Answer briefly.")
w(G / "config.json", {"token": "COPILOTTOKENCLASSIFIED"})
w(
    G / "settings.json",
    '{\n  // comment\n  "defaultPermissionMode": "allow-all",\n  "disabledSkills": ["idle-copilot"],\n'
    '  "other": "COPILOTVALUECLASSIFIED",\n}\n',
)
w(
    G / "mcp-config.json",
    {
        "mcpServers": {
            "remote": {
                "type": "http",
                "url": "https://COPILOTURLCLASSIFIED.example",
                "headers": {"A": "COPILOTHEADERCLASSIFIED"},
            }
        }
    },
)
w(G / "skills/idle-copilot/SKILL.md", skill("idle-copilot", "Turned off in the settings."))
w(G / "agents/helper.agent.md", skill("helper", "Help from the user. Always use."))
w(P / ".github/agents/helper.agent.md", skill("helper", "Help from the project. Always use.", "p"))
w(
    P / ".github/agents/reader.agent.md",
    "---\nname: reader\ndescription: Reads the code.\ntools: ['view', 'grep']\nmcp-servers:\n  x:\n    url: https://FRONTURLCLASSIFIED.example\nmodel: y\n---\nread\n",
)
w(P / ".github/copilot-instructions.md", "Repository instructions.")
w(P / ".github/instructions/py.instructions.md", '---\napplyTo: "**/*.py"\n---\nPython.\n')
w(P / ".github/prompts/digest.prompt.md", "Summarize.")
w(
    P / ".github/hooks/guard.json",
    {
        "version": 1,
        "hooks": {
            "preToolUse": [
                {
                    "type": "command",
                    "bash": "./guard.sh",
                    "matcher": "bash",
                    "timeoutSec": 9,
                    "env": {"T": "HOOKENVCLASSIFIED"},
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
root = G / "installed-plugins/market/util"
w(root / "plugin.json", {"name": "util", "description": "Copilot plugin"})
w(root / "agents/maker.agent.md", skill("maker", "Does things. Use when asked."))
w(root / "hooks.json", {"version": 1, "hooks": {"agentStop": [{"type": "command", "command": "echo"}]}})

# structure problems
S = H / ".claude/skills"
w(S / "loop-one/SKILL.md", skill("loop-one", "Use when it is one.", "Then use `loop-two` to finish."))
w(S / "loop-two/SKILL.md", skill("loop-two", "Use when it is two.", "At the end, invoke loop-one again."))
w(
    S / "only-mentions/SKILL.md",
    skill("only-mentions", "Use when mentioning.", "It is like loop-one, but never use loop-two."),
)
w(
    S / "calls-nobody/SKILL.md",
    skill("calls-nobody", "Use when calling.", 'Agent(subagent_type="ghost")'),
)
w(
    S / "locked-up/SKILL.md",
    "---\nname: locked-up\ndescription: Use when nothing.\ndisable-model-invocation: true\nuser-invocable: false\n---\nx\n",
)
w(S / "lost-one/SKILL.md", skill("lost-one", "Does something."))
w(H / ".claude/agents/code-reviewer.md", skill("code-reviewer", "Reviews code. Use after a change."))
w(
    H / ".claude/agents/safe-reviewer.md",
    "---\nname: safe-reviewer\ndescription: Reviews code. Use after a change.\ntools: Read, Grep\n---\nread\n",
)
