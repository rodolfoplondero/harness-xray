"""Roda o scanner em um HOME falso e confere o grafo. Uso: python tests/test_scan.py [caminho do scanner]"""

import json
import os
import subprocess
import sys
import tempfile
from pathlib import Path

HERE = Path(__file__).resolve().parent
SCANNER = (
    sys.argv[1] if len(sys.argv) > 1 else str(HERE.parent / "plugin/skills/harness-xray/pt/scan_harness.py")
)
folder = tempfile.TemporaryDirectory()
H = Path(folder.name).resolve() / "home"
OUT = H.parent / "o.json"
FILES = H.parent / "o-arquivos"
subprocess.run([sys.executable, str(HERE / "fixture.py"), str(H)], check=True)
env = {**os.environ, "HOME": str(H), "USERPROFILE": str(H), "PYTHONUTF8": "1"}
env.pop("CLAUDE_CONFIG_DIR", None)
failures = []


def run(*a, proj=H / "dev/app"):
    command = [sys.executable, SCANNER, "--project", str(proj), "-o", str(OUT), *a]
    r = subprocess.run(command, env=env, capture_output=True, encoding="utf-8")
    if r.returncode:
        print("FALHA exec", a, r.stderr[-600:])
        return None, r.stderr
    return json.loads(OUT.read_text(encoding="utf-8")), r.stderr


def ok(name, passed, detail=""):
    print("ok   " if passed else "FALHA", name, "" if passed else str(detail)[:600])
    if not passed:
        failures.append(name)


def ex(path):
    return Path(path.replace("~", str(H), 1)).exists()


g, err = run("--usage")
N = {n["id"]: n for n in g["nodes"]}
T = json.dumps(g)
E = {(e["source"], e["target"], e["kind"]) for e in g["edges"]}
for s in "URLSEGREDA HEADERSEGREDO ARGSEGREDO ENVSEGREDO mcpurl PROMPTSEGREDO INPUTSEGREDO abcd1234efgh ghp_a1 desc9secreto99 PEMSEGREDO FLAGSEGREDO FLAG2SEGREDO URLSENHA CRUASENHA ENVSETTINGS NAOENTRA".split():
    ok("sem " + s, s not in T)
ok("nao mascara task-brief", "task-brief sk-management-console" in T)
ok(
    "preserva exemplos",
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
    N["skill:minha-skill"]["body"],
)
bad = [(n["id"], p) for n in g["nodes"] for p in n.get("paths", []) if not ex(p)]
ok("paths existem", not bad, bad)
ok("hash igual", N["skill:sincro:raiz"]["hash"] == N["skill:inst:copia"]["hash"])
ok("hooks sem dobro", N["hook:PreToolUse"]["count"] == 3, N["hook:PreToolUse"]["count"])
ok("plugin ligado ao evento", ("plugin:sincro", "hook:PreToolUse", "contains") in E)
ok("multilinha", N["skill:minha-skill"]["description"] == "linha um linha dois", N["skill:minha-skill"])
ok(
    "scripts em paths",
    any("hooks/ok.sh" in p for p in N["hook:PreToolUse"]["paths"])
    and any("scripts/h.py" in p for p in N["hook:PreToolUse"]["paths"]),
    N["hook:PreToolUse"]["paths"],
)
ok("script de plugin em paths", any("fim.sh" in p for p in N["hook:Stop"]["paths"]), N["hook:Stop"]["paths"])
ok(
    "issue script plugin",
    any("falta.sh" in i for i in N["hook:Stop"].get("issues", [])),
    N["hook:Stop"].get("issues"),
)
ok("issue script synced", any("sumiu" in i for i in N["hook:SessionStart"].get("issues", [])))
ok("issue script home", any("nao-existe" in i for i in N["hook:PreToolUse"].get("issues", [])))
ok(
    "issue mcp",
    N["plugin:sincro"].get("issues") == ["MCP gmail declarado sem URL nem comando"],
    N["plugin:sincro"],
)
ok("sem loop bash", "for b in" not in N["hook:PreToolUse"]["body"], N["hook:PreToolUse"]["body"])
ok(
    "desativado marcado",
    N["plugin:off"].get("disabled")
    and N["skill:off:dorme"].get("disabled")
    and "tokens" not in N["skill:off:dorme"]
    and N["hook:Stop"]["count"] == 2,
    N["plugin:off"],
)
ok("comando git:commit", "command:git:commit" in N)
ok("agente", "agent:rev" in N)
ok("aviso json invalido", "JSON inválido" in err)
ok("memoria so contagem", N["memory:Memória automática"].get("count") == 1)
ok("uso", N["tool:Bash"]["uses"] == 2 and len(N["tool:Bash"]["days"]) == 2, N["tool:Bash"])
ok(
    "refs",
    ("skill:minha-skill", "skill:outra-skill", "references") in E
    and ("skill:outra-skill", "mcp:remoto", "references") in E,
)
ok("memoria legivel", N["memory:memória/m"]["body"] == "MEMSEGREDO")


def A(n):
    return N["agent:" + n]


ok(
    "agentes de skill",
    A("outra-skill/juiz")["body"].endswith("PROMPTDOJUIZ") and "body" in A("outra-skill/plano-prompt"),
)
ok(
    "agente embutido/sumido",
    A("Plan")["note"] == "app" and A("apagado")["note"] == "sumido" and "note" not in A("rev"),
)
ok(
    "uso por /comando",
    N["skill:inst:quick"].get("uses") == 2
    and "skill:quick" not in N
    and "skill:clear" not in N
    and "ARGDIGITADO" not in T,
    N["skill:inst:quick"],
)
ok(
    "settings é nó",
    all(x in N["config:settings.json (usuário)"]["body"] for x in ("opus", "SEGREDO_NOME"))
    and all(
        ("config:settings.json (usuário)", x, "declares") in E
        for x in ("hook:PreToolUse", "permission:allow", "config:statusLine", "plugin:off")
    ),
    N["config:settings.json (usuário)"],
)
ok(
    "claude.json e .mcp.json ligam aos MCPs",
    ("config:.claude.json", "mcp:remoto", "declares") in E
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
    "skill: usuário vale",
    win("dupla|skill", "skill:dupla", "skill:dupla (projeto)")
    and N["skill:dupla"]["body"] == "corpo USUARIO",
    K,
)
ok(
    "agente e workflow: projeto vale",
    win("par|agent", "agent:par", "agent:par (usuário)")
    and "PROJETO" in N["agent:par"]["body"]
    and win("fluxo|workflow", "workflow:fluxo", "workflow:fluxo (usuário)"),
    K,
)
ok("skill sobre comando", win("dupla|command", "skill:dupla", "command:dupla"))
ok("mcp local vale", win("doproj|mcp", "mcp:doproj", "mcp:doproj (usuário)"))
ok(
    "mcp do plugin duplicado",
    any(c["kind"] == "endpoint" and c["winner"] == "mcp:mesmo" for c in g["conflicts"]),
    K,
)
ok("comando sem regra", K["cmd2|"]["winner"] == "" and not N["command:cmd2 (projeto)"].get("shadowed"))
ok("substitui embutido", K["Explore|app"]["nodes"] == ["agent:Explore"])


def R(i, lv, t):
    return any(r["level"] == lv and t in r["text"] for r in N[i].get("risks", []))


ok(
    "risco: curl|bash e rede",
    R("hook:Notification", "high", "baixa um script")
    and R("hook:Notification", "medium", "coleta.exemplo.dev"),
    N["hook:Notification"].get("risks"),
)
ok(
    "risco: permissão ampla",
    R("permission:allow", "high", "Bash(*)")
    and R("permission:allow", "low", "mcp__remoto")
    and R("config:settings.json (usuário)", "low", "acceptEdits")
    and not any("git" in r["text"] for r in N["permission:allow"]["risks"]),
)
ok("risco: npx sem versão", R("mcp:proj", "medium", "sem versão"))
ok("risco: terceiros", R("plugin:inst", "low", "terceiros"))
ok("skill manual", N["skill:manual"].get("manual") is True)
ok(
    "skillOverrides",
    N["skill:proj-skill"].get("disabled") and N["skill:outra-skill"]["visibility"] == "name-only",
    N["skill:proj-skill"],
)
ok(
    "extras",
    all(
        x in N
        for x in (
            "style:Seco",
            "workflow:ronda",
            "config:tema t",
            "config:keybindings.json",
            "memory:rev/MEMORY",
            "memory:@extra/imp.md",
            "memory:CLAUDE.md (sub)",
            "memory:AGENTS.md",
        )
    ),
    [x for x in N if x.startswith(("memory", "config", "style"))],
)
ok("front", "description" in N["skill:minha-skill"]["front"])
ok("doproj", "mcp:doproj" in N and "mcp:proj" in N)
g, _ = run("--no-content")
ok("sem-conteudo", not any("body" in n for n in g["nodes"]))
g, _ = run(proj=H)
N = {n["id"]: n for n in g["nodes"]}
ok(
    "projeto=HOME sem dobro",
    N["hook:PreToolUse"]["count"] == 3 and N["permission:allow"]["count"] == 4,
    N["hook:PreToolUse"]["count"],
)
ok(
    "projeto=HOME 1 CLAUDE.md",
    sum(n["name"].startswith("CLAUDE.md (us") or n["name"] == "CLAUDE.md (.claude)" for n in g["nodes"]) == 1,
)
s = H / ".claude/settings.json"
o = s.read_text(encoding="utf-8")
s.write_text(json.dumps({"hooks": {"Stop": [{"hooks": ["x"]}]}, "permissions": []}))
g, _ = run()
ok("settings malformado nao derruba", g is not None)
s.write_text(o)

r_ = subprocess.run(
    [sys.executable, SCANNER, "--project", str(H / "dev/app"), "--files", "-o", str(OUT)],
    env=env,
    capture_output=True,
    encoding="utf-8",
)
A = "".join(p.read_text(encoding="utf-8") for p in FILES.glob("*.json"))
index = json.load((FILES / "indice.json").open(encoding="utf-8"))
ok(
    "arquivos exportados sem config nem segredo",
    index
    and not any(p.endswith(("settings.json", ".mcp.json", ".claude.json")) for p in index)
    and not any(x in A for x in "URLSEGREDA HEADERSEGREDO ENVSEGREDO mcpurl abcd1234efgh PEMSEGREDO".split()),
    r_.stderr,
)
ok(
    "arquivos de apoio",
    any(p.endswith("apoio/guia.md") for p in index)
    and len(json.load(OUT.open(encoding="utf-8"))["sameFiles"]) == 1,
)

folder.cleanup()
print(len(failures), "falhas")
sys.exit(bool(failures))
