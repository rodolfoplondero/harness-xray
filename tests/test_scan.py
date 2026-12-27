"""Runs the scanner on a fake HOME and checks the graph. Usage: python tests/test_scan.py [path of the scanner]"""

import json
import os
import subprocess
import sys
import tempfile
from pathlib import Path

HERE = Path(__file__).resolve().parent
SCANNER = (
    sys.argv[1] if len(sys.argv) > 1 else str(HERE.parent / "plugin/skills/harness-xray/en/scan_harness.py")
)
folder = tempfile.TemporaryDirectory()
H = Path(folder.name).resolve() / "home"
OUT = H.parent / "o.json"
FILES = H.parent / "o-files"
subprocess.run([sys.executable, str(HERE / "fixture.py"), str(H)], check=True)
env = {**os.environ, "HOME": str(H), "USERPROFILE": str(H), "PYTHONUTF8": "1"}
env.pop("CLAUDE_CONFIG_DIR", None)
failures = []


def run(*a, proj=H / "dev/app"):
    command = [sys.executable, SCANNER, "--project", str(proj), "-o", str(OUT), *a]
    r = subprocess.run(command, env=env, capture_output=True, encoding="utf-8")
    if r.returncode:
        print("FAIL exec", a, r.stderr[-600:])
        return None, r.stderr
    return json.loads(OUT.read_text(encoding="utf-8")), r.stderr


def ok(name, passed, detail=""):
    print("ok   " if passed else "FAIL", name, "" if passed else str(detail)[:600])
    if not passed:
        failures.append(name)


def ex(path):
    return Path(path.replace("~", str(H), 1)).exists()


g, err = run("--usage")
N = {n["id"]: n for n in g["nodes"]}
T = json.dumps(g)
E = {(e["source"], e["target"], e["kind"]) for e in g["edges"]}
for s in "URLCLASSIFIED HEADERCLASSIFIED ARGCLASSIFIED ENVCLASSIFIED mcpurl PROMPTCLASSIFIED INPUTCLASSIFIED abcd1234efgh ghp_a1 desc9private99 PEMCLASSIFIED FLAGCLASSIFIED FLAG2CLASSIFIED URLPASSPHRASE CRUAPASSPHRASE ENVSETTINGS STAYSOUT".split():
    ok("without " + s, s not in T)
ok("does not mask task-brief", "task-brief sk-management-console" in T)
ok(
    "keeps examples",
    all(
        x in T
        for x in [
            "--token <TOKEN>",
            "--token $TOKEN",
            "npm:react@18.2",
            "mailto:ana@x.com",
            "git@github.com:a/b.git",
            "@db.local/x",
        ]
    ),
    N["skill:main-skill"]["body"],
)
bad = [(n["id"], p) for n in g["nodes"] for p in n.get("paths", []) if not ex(p)]
ok("paths exist", not bad, bad)
ok("same hash", N["skill:syncro:root"]["hash"] == N["skill:inst:copy"]["hash"])
ok("hooks not doubled", N["hook:PreToolUse"]["count"] == 3, N["hook:PreToolUse"]["count"])
ok("plugin linked to the event", ("plugin:syncro", "hook:PreToolUse", "contains") in E)
ok("multiline", N["skill:main-skill"]["description"] == "line one line two", N["skill:main-skill"])
ok(
    "scripts in paths",
    any("hooks/ok.sh" in p for p in N["hook:PreToolUse"]["paths"])
    and any("scripts/h.py" in p for p in N["hook:PreToolUse"]["paths"]),
    N["hook:PreToolUse"]["paths"],
)
ok("plugin script in paths", any("end.sh" in p for p in N["hook:Stop"]["paths"]), N["hook:Stop"]["paths"])
ok(
    "issue script plugin",
    any("absent.sh" in i for i in N["hook:Stop"].get("issues", [])),
    N["hook:Stop"].get("issues"),
)
ok("issue script synced", any("vanished" in i for i in N["hook:SessionStart"].get("issues", [])))
ok("issue script home", any("gone" in i for i in N["hook:PreToolUse"].get("issues", [])))
ok(
    "issue mcp",
    N["plugin:syncro"].get("issues") == ["MCP gmail declared without URL or command"],
    N["plugin:syncro"],
)
ok("no bash loop", "for b in" not in N["hook:PreToolUse"]["body"], N["hook:PreToolUse"]["body"])
ok(
    "disabled one is marked",
    N["plugin:off"].get("disabled")
    and N["skill:off:sleeper"].get("disabled")
    and "tokens" not in N["skill:off:sleeper"]
    and N["hook:Stop"]["count"] == 2,
    N["plugin:off"],
)
ok(
    "hooks and MCPs of a disabled plugin show up apart",
    N["hook:off:Stop"].get("disabled")
    and N["mcp:plugin_off_nap"].get("disabled")
    and not N["hook:Stop"].get("disabled")
    and not any(e["source"] == "hook:off:PreToolUse" for e in g["edges"])
    and not any("mcp:plugin_off_nap" in c["nodes"] for c in g["conflicts"]),
    N["hook:off:Stop"],
)
ok("command git:commit", "command:git:commit" in N)
ok("agent", "agent:rev" in N)
ok("invalid json warning", "invalid JSON" in err)
ok("memory as a count only", N["memory:Auto memory"].get("count") == 1)
ok("use", N["tool:Bash"]["uses"] == 2 and len(N["tool:Bash"]["days"]) == 2, N["tool:Bash"])
ok(
    "refs",
    ("skill:main-skill", "skill:other-skill", "references") in E
    and ("skill:other-skill", "mcp:remote", "references") in E,
)
ok("readable memory", N["memory:memory/m"]["body"] == "MEMCLASSIFIED")


def A(n):
    return N["agent:" + n]


ok(
    "agents of a skill",
    A("other-skill/judge")["body"].endswith("JUDGEPROMPT") and "body" in A("other-skill/plan-prompt"),
)
ok(
    "built-in/missing agent",
    A("Plan")["note"] == "app" and A("erased")["note"] == "missing" and "note" not in A("rev"),
)
ok(
    "use by /command",
    N["skill:inst:quick"].get("uses") == 2
    and "skill:quick" not in N
    and "skill:clear" not in N
    and "TYPEDARG" not in T,
    N["skill:inst:quick"],
)
ok(
    "settings is a node",
    all(x in N["config:settings.json (user)"]["body"] for x in ("opus", "CLASSIFIED_NOME"))
    and all(
        ("config:settings.json (user)", x, "declares") in E
        for x in ("hook:PreToolUse", "permission:allow", "config:statusLine", "plugin:off")
    ),
    N["config:settings.json (user)"],
)
ok(
    "claude.json and .mcp.json link to the MCPs",
    ("config:.claude.json", "mcp:remote", "declares") in E
    and ("config:.mcp.json", "mcp:proj", "declares") in E,
)
K = {c["name"] + "|" + c["kind"]: c for c in g["conflicts"]}


def win(k, w, lost):
    return (
        k in K
        and K[k]["winner"] == w
        and K[k]["nodes"][1] == lost
        and N[lost].get("shadowed")
        and "tokens" not in N[lost]
    )


ok(
    "skill: user wins",
    win("double|skill", "skill:double", "skill:double (project)")
    and N["skill:double"]["body"] == "body USER",
    K,
)
ok(
    "agent and workflow: project wins",
    win("pair|agent", "agent:pair", "agent:pair (user)")
    and "PROJECT" in N["agent:pair"]["body"]
    and win("flow|workflow", "workflow:flow", "workflow:flow (user)"),
    K,
)
ok("skill over command", win("double|command", "skill:double", "command:double"))
ok("local mcp wins", win("ofproj|mcp", "mcp:ofproj", "mcp:ofproj (user)"))
ok(
    "duplicate plugin mcp",
    any(c["kind"] == "endpoint" and c["winner"] == "mcp:same" for c in g["conflicts"]),
    K,
)
ok("command without a rule", K["cmd2|"]["winner"] == "" and not N["command:cmd2 (project)"].get("shadowed"))
ok("replaces a built-in one", K["Explore|app"]["nodes"] == ["agent:Explore"])


def R(i, lv, t):
    return any(r["level"] == lv and t in r["text"] for r in N[i].get("risks", []))


ok(
    "risk: curl|bash and network",
    R("hook:Notification", "high", "downloads a script")
    and R("hook:Notification", "medium", "collect.example.dev"),
    N["hook:Notification"].get("risks"),
)
ok(
    "risk: wide permission",
    R("permission:allow", "high", "Bash(*)")
    and R("permission:allow", "low", "mcp__remote")
    and R("config:settings.json (user)", "low", "acceptEdits")
    and not any("git" in r["text"] for r in N["permission:allow"]["risks"]),
)
ok("risk: npx without a version", R("mcp:proj", "medium", "without a pinned version"))
ok("risk: third parties", R("plugin:inst", "low", "Third-party"))
ok("manual skill", N["skill:manual"].get("manual") is True)
ok(
    "skillOverrides",
    N["skill:proj-skill"].get("disabled") and N["skill:other-skill"]["visibility"] == "name-only",
    N["skill:proj-skill"],
)
ok(
    "extras",
    all(
        x in N
        for x in (
            "style:Dry",
            "workflow:round",
            "config:theme t",
            "config:keybindings.json",
            "memory:rev/MEMORY",
            "memory:@extra/imp.md",
            "memory:CLAUDE.md (sub)",
            "memory:AGENTS.md",
        )
    ),
    [x for x in N if x.startswith(("memory", "config", "style"))],
)
ok("front", "description" in N["skill:main-skill"]["front"])
ok("ofproj", "mcp:ofproj" in N and "mcp:proj" in N)
g, _ = run("--no-content")
ok("no-content", not any("body" in n for n in g["nodes"]))
g, _ = run(proj=H)
N = {n["id"]: n for n in g["nodes"]}
ok(
    "project=HOME not doubled",
    N["hook:PreToolUse"]["count"] == 3 and N["permission:allow"]["count"] == 4,
    N["hook:PreToolUse"]["count"],
)
ok(
    "project=HOME has 1 CLAUDE.md",
    sum(n["name"].startswith("CLAUDE.md (us") or n["name"] == "CLAUDE.md (.claude)" for n in g["nodes"]) == 1,
)
s = H / ".claude/settings.json"
o = s.read_text(encoding="utf-8")
s.write_text(json.dumps({"hooks": {"Stop": [{"hooks": ["x"]}]}, "permissions": []}))
g, _ = run()
ok("malformed settings do not crash", g is not None)
s.write_text(o)

r_ = subprocess.run(
    [sys.executable, SCANNER, "--project", str(H / "dev/app"), "--files", "-o", str(OUT)],
    env=env,
    capture_output=True,
    encoding="utf-8",
)
A = "".join(p.read_text(encoding="utf-8") for p in FILES.glob("*.json"))
index = json.load((FILES / "index.json").open(encoding="utf-8"))
ok(
    "exported files without settings or secrets",
    index
    and not any(p.endswith(("settings.json", ".mcp.json", ".claude.json")) for p in index)
    and not any(
        x in A
        for x in "URLCLASSIFIED HEADERCLASSIFIED ENVCLASSIFIED mcpurl abcd1234efgh PEMCLASSIFIED".split()
    ),
    r_.stderr,
)
ok(
    "support files",
    any(p.endswith("support/guide.md") for p in index)
    and len(json.load(OUT.open(encoding="utf-8"))["sameFiles"]) == 1,
)

folder.cleanup()
print(len(failures), "failures")
sys.exit(bool(failures))
