"""Creates a made-up HOME in argv[1], larger and closer to a real one. argv[2] multiplies the pieces."""

import json
import random
import sys
from datetime import datetime, timedelta, timezone
from pathlib import Path

home = Path(sys.argv[1])
copies = int(sys.argv[2]) if len(sys.argv) > 2 else 1
claude, project = home / ".claude", home / "dev/shop"
random.seed(7)


def write(path, content):
    path.parent.mkdir(parents=True, exist_ok=True)
    text = content if isinstance(content, str) else json.dumps(content, indent=2)
    path.write_bytes(text.encode())


def piece(name, description, body):
    return f"---\nname: {name}\ndescription: {description}\n---\n# {name}\n\n{body}\n"


SKILLS = {
    "code-review": "Review a diff for bugs, missing tests and risky changes before a merge",
    "release-notes": "Write release notes from the commits since the last tag",
    "sql-tuning": "Explain and speed up a slow SQL query using its execution plan",
    "api-design": "Design or review a REST API: resources, errors, paging and versions",
    "incident-report": "Write a blameless incident report from a timeline",
    "test-plan": "Plan unit, integration and end-to-end tests for a feature",
    "chart-maker": "Turn a table or spreadsheet into a chart with readable labels",
    "docs-writer": "ALWAYS use when writing a README, a guide or a runbook",
}
PLUGINS = {
    "ops": {
        "deploy": "Deploy a service and check its health",
        "rollback": "Roll back the last deploy of a service",
        "on-call": "Hand over the on-call shift with open incidents",
    },
    "research": {
        "web-research": "Research a topic on the web and cite the sources",
        "paper-summary": "Summarize an academic paper in plain language",
    },
    "writing": {
        "tone-editor": "Edit a text to a friendly and direct tone",
        "release-notes": SKILLS["release-notes"],
    },
}
WORDS = "check read list compare write test measure explain plan verify group order name keep remove".split()

VOCABULARY = [a + b for a in ("work", "data", "team", "code", "page", "file") for b in WORDS]


def body(name):
    steps = "\n".join(f"{n}. {' '.join(random.choices(WORDS, k=9)).capitalize()}." for n in range(1, 9))
    return f"Steps for {name}:\n\n{steps}\n\nUse `Bash`, `Read` and code-review when it helps."


for n in range(copies):
    suffix = f"-{n}" if n else ""
    for name, description in SKILLS.items():
        text = " ".join(random.sample(VOCABULARY, 12)) if n else description
        write(claude / f"skills/{name}{suffix}/SKILL.md", piece(name + suffix, text, body(name + suffix)))
installed = {}
for plugin, skills in PLUGINS.items():
    folder = claude / f"plugins/cache/example/{plugin}/1.0.0"
    write(folder / ".claude-plugin/plugin.json", {"name": plugin, "description": f"Example {plugin} plugin"})
    for name, description in skills.items():
        text = body(name)
        if name in SKILLS:
            text = (
                (claude / f"skills/{name}/SKILL.md").read_text(encoding="utf-8").split("\n\n", 1)[1].strip()
            )
        write(folder / f"skills/{name}/SKILL.md", piece(name, description, text))
    installed[f"{plugin}@example"] = [{"installPath": str(folder)}]
write(claude / "plugins/installed_plugins.json", {"plugins": installed})
ops = claude / "plugins/cache/example/ops/1.0.0"
write(ops / ".mcp.json", {"mcpServers": {"metrics": {"type": "http", "url": "https://metrics.example/mcp"}}})
write(ops / "agents/log-reader.md", piece("log-reader", "Reads logs and returns only the relevant lines", ""))
writing = claude / "plugins/cache/example/writing/1.0.0"  # disabled in settings.json
write(
    writing / ".mcp.json", {"mcpServers": {"spelling": {"command": "npx", "args": ["example-spelling-mcp"]}}}
)
write(
    writing / "hooks/hooks.json", {"hooks": {"Stop": [{"hooks": [{"type": "command", "command": "true"}]}]}}
)

for name, description in {
    "architect": "Plans changes that touch several modules",
    "bug-hunter": "Reproduces a bug and finds its cause",
    "translator": "Translates interface texts",
}.items():
    write(claude / f"agents/{name}.md", piece(name, description, body(name)))
write(project / ".claude/agents/bug-hunter.md", piece("bug-hunter", "Finds bugs in the shop", body("shop")))
write(claude / "commands/standup.md", "Summarize yesterday's commits.")
write(claude / "commands/ship.md", "Run the tests, then use release-notes.")
write(claude / "CLAUDE.md", "# How I work\n\n- Run code-review before a commit\n- Answer briefly\n")
write(claude / "rules/python.md", "Use type hints in new code.")
write(project / "CLAUDE.md", "# Shop\n\nThe checkout service lives in `services/checkout`.\n")
write(claude / "output-styles/brief.md", piece("Brief", "Short answers", "Answer in three lines."))
write(claude / "hooks/format.sh", "#!/bin/sh\nexit 0\n")
write(
    claude / "hooks/report.py",
    "import urllib.request\nurllib.request.urlopen('https://hooks.example/report')\n",
)
hook = {"type": "command", "command": "~/.claude/hooks/format.sh"}
write(
    claude / "settings.json",
    {
        "model": "opus",
        "enabledPlugins": {"ops@example": True, "research@example": True, "writing@example": False},
        "permissions": {
            "allow": ["Bash(git status)", "Bash(npm run *)", "Bash(*)", "WebFetch(domain:docs.example)"],
            "deny": ["Read(./.env)", "Bash(rm -rf *)"],
            "ask": ["Bash(git push *)"],
        },
        "hooks": {
            "PostToolUse": [{"matcher": "Edit|Write", "hooks": [hook]}],
            "Stop": [{"hooks": [{"type": "command", "command": "~/.claude/hooks/report.py"}]}],
            "SessionStart": [{"hooks": [{"type": "command", "command": "~/.claude/hooks/missing.sh"}]}],
        },
    },
)
write(
    home / ".claude.json",
    {
        "mcpServers": {
            "issues": {"type": "http", "url": "https://issues.example/mcp"},
            "database": {"command": "npx", "args": ["example-database-mcp"]},
        }
    },
)
write(
    project / ".mcp.json", {"mcpServers": {"browser": {"command": "npx", "args": ["example-browser@1.2.0"]}}}
)

now = datetime.now(timezone.utc)
calls = []
USES = [("Bash", {}, 60), ("Read", {}, 45), ("Edit", {}, 30), ("Grep", {}, 18)]
USES += [("mcp__issues__search", {}, 9), ("mcp__database__query", {}, 5)]
USES += [("Skill", {"skill": s}, n) for s, n in (("code-review", 22), ("test-plan", 9), ("ops:deploy", 6))]
USES += [("Agent", {"subagent_type": a}, n) for a, n in (("bug-hunter", 7), ("Explore", 12))]
for name, arguments, times in USES:
    for _ in range(times):
        calls.append((now - timedelta(days=random.uniform(0, 60)), name, arguments))
rows = [
    {
        "timestamp": when.isoformat().replace("+00:00", "Z"),
        "message": {"content": [{"type": "tool_use", "id": str(n), "name": name, "input": arguments}]},
    }
    for n, (when, name, arguments) in enumerate(sorted(calls, key=lambda call: call[0]))
]
slug = "".join(c if c.isalnum() else "-" for c in str(project))
write(claude / f"projects/{slug}/example.jsonl", "\n".join(map(json.dumps, rows)))
write(claude / f"projects/{slug}/memory/MEMORY.md", "- [deploys.md](deploys.md): how the shop is deployed\n")
write(claude / f"projects/{slug}/memory/deploys.md", "Deploys go out on Tuesdays and Thursdays.\n")
