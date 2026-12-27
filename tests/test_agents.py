"""The other coding agents: AGENTS table, unknown agent and a machine without Claude Code. Usage: python tests/test_agents.py [path of the scanner]"""

import importlib.util
import json
import os
import subprocess
import sys
import tempfile
from pathlib import Path

HERE = Path(__file__).resolve().parent
SCANNER = Path(
    sys.argv[1] if len(sys.argv) > 1 else HERE.parent / "plugin/skills/harness-xray/en/scan_harness.py"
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
    print("ok   " if passed else "FAIL", name, "" if passed else str(detail)[:700])
    if not passed:
        failures.append(name)


def scan(project="dev/shop"):
    graph = scanner.scan(H / ".claude", H / project)
    return graph, {n["id"]: n for n in graph["nodes"]}


def risky(id_, level, text):
    return any(r["level"] == level and text in r["text"] for r in N[id_].get("risks", []))


graph, N = scan()
for text in (json.dumps(graph), json.dumps(scanner.export_texts(graph))):
    ok(
        "nothing private and nothing outside the project",
        "CLASSIFIED" not in text and "OUTSIDEPROJECT" not in text,
    )
ok(
    "the agents are found, with their names",
    graph["apps"]
    == {
        "cursor": "Cursor",
        "gemini": "Gemini CLI",
        "opencode": "OpenCode",
        "devin": "Devin/Windsurf",
        "cline": "Cline",
        "qwen": "Qwen Code",
        "new-agent": "New-agent",
    },
    graph["apps"],
)
ok(
    "without Claude Code, nothing of its own goes in",
    all("claude" not in n.get("apps", ["claude"]) for n in graph["nodes"]),
)
ok("the VS Code folder does not become an agent", "vscode" not in graph["apps"])
readers = ["cursor", "gemini", "opencode", "devin", "cline", "qwen"]
ok(
    "a skill in .agents applies to whoever reads the folder",
    N["skill:shared-note (.agents)"]["apps"] == readers,
)
ok("AGENTS.md is a single piece", N["memory:AGENTS.md"]["apps"] == [x for x in readers if x != "gemini"])

ok("Cursor: an always-on rule counts in the context", N["memory:rules/base.mdc (Cursor)"]["tokens"] > 0)
ok("Cursor: a per-file rule does not count", "tokens" not in N["memory:rules/ui/screen.mdc (Cursor)"])
ok("Cursor: the project subagent wins", N["agent:inspector (user) (Cursor)"].get("shadowed") is True)
ok("Cursor: the hook's script is read", risky("hook:preToolUse (Cursor)", "high", "downloads a script"))
ok("Cursor: local plugin", N["skill:kit:measure (Cursor)"]["apps"] == ["cursor"])

ok("Gemini CLI: command in TOML", N["command:git:commit (Gemini CLI)"]["description"] == "Makes a commit")
ok("Gemini CLI: policy", "Bash(rm:*)" in N["permission:deny (Gemini CLI)"]["body"])
ok("Gemini CLI: skill turned off", N["skill:idle (Gemini CLI)"].get("disabled") is True)
ok("Gemini CLI: an open shell is a risk", risky("permission:allow (Gemini CLI)", "high", "any command"))
ok("Gemini CLI: an MCP with trust is a risk", risky("mcp:cloud (Gemini CLI)", "medium", "trust"))
ok("Gemini CLI: extension with MCP and context", "memory:maps:GEMINI.md (Gemini CLI)" in N)

ok("OpenCode: permission in format 1", risky("permission:allow (OpenCode)", "high", "Bash(*)"))
ok("OpenCode: permission in format 2", "Bash(npm test)" in N["permission:allow (OpenCode)"]["body"])
ok("OpenCode: MCP in both formats", N["mcp:docs (OpenCode)"]["disabled"] and "mcp:bank (OpenCode)" in N)
ok("OpenCode: agent folder, singular", "agent:researcher (OpenCode)" in N)
ok("OpenCode: instructions, only inside the project", "memory:style.md (~/dev/shop/docs) (OpenCode)" in N)
ok("OpenCode: built-in agent turned off", N["agent:plan (OpenCode)"].get("disabled") is True)
ok("OpenCode: plugin as code", risky("plugin:notify (OpenCode)", "medium", "accesses the network"))

ok("Devin: Exec counts as shell", risky("permission:allow (Devin/Windsurf)", "high", "Bash(*)"))
ok("Devin: hooks.v1.json is the object itself", "hook:PreToolUse (Devin/Windsurf)" in N)
ok("Devin: an agent in AGENT.md takes the folder's name", "agent:reader (Devin/Windsurf)" in N)
ok("Devin: reads the Windsurf rules and workflows", "command:deliver (Devin/Windsurf)" in N)
ok("Devin: also reads the Cursor rules", "devin" in N["memory:rules/base.mdc (Cursor)"]["apps"])

ok("Cline: the user skill wins", N["skill:test-all (project) (Cline)"].get("shadowed") is True)
ok("Cline: paths makes the rule conditional", "tokens" not in N["memory:.clinerules/part.md (Cline)"])
ok("Cline: a hook is the file named after the event", risky("hook:PreToolUse (Cline)", "medium", "sudo"))
ok("Cline: autoApprove shows up", risky("mcp:files (Cline)", "low", "read_it, write_it"))

ok(
    "agent with only a name in the list",
    "mcp:qw (Qwen Code)" in N and "skill:translate-text (Qwen Code)" in N,
)
ok("an unknown agent goes in by its folder", "memory:rules/house.md (New-agent)" in N)

# only what is shared: with no agent at all, .agents and AGENTS.md still show
other = Path(folder.name).resolve() / "other"
(other / "app/.agents/skills/only-here").mkdir(parents=True)
(other / "app/.agents/skills/only-here/SKILL.md").write_text("---\nname: only-here\ndescription: x\n---\ny")
(other / "app/AGENTS.md").write_text("Common.")
os.environ.update(HOME=str(other), USERPROFILE=str(other))
graph = scanner.scan(other / ".claude", other / "app")
ids = {n["id"] for n in graph["nodes"]}
ok(
    "with no known agent, the common base shows",
    graph["apps"] == {"agents": ".agents"} and {"skill:only-here (.agents)", "memory:AGENTS.md"} <= ids,
    (graph["apps"], ids),
)

# a symbolic link to a skill already read, like the ones `npx skills` creates, does not become another piece
if os.name == "posix":
    for d in (".claude", ".trae"):
        (other / d / "skills").mkdir(parents=True)
        (other / d / "skills/only-here").symlink_to(other / "app/.agents/skills/only-here")
    graph = scanner.scan(other / ".claude", other / "app")
    found = [n for n in graph["nodes"] if n["type"] == "skill"]
    ok("a symbolic link does not duplicate", len(found) == 1 and "trae" in found[0]["apps"], found)
    ok("with Claude Code, its tools are back", any(n["id"] == "tool:Bash" for n in graph["nodes"]))

print(len(failures), "failures")
sys.exit(bool(failures))
