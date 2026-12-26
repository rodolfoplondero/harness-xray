#!/usr/bin/env python3
"""Maps the Claude Code harness (~/.claude + current project) into a JSON graph.

    python3 scan_harness.py                      # writes harness.json
    python3 scan_harness.py --usage              # + real usage frequency (transcripts)
    python3 scan_harness.py --project ~/dev/app -o app.json
    python3 scan_harness.py --no-content         # only names, descriptions and connections
    python3 scan_harness.py --files              # + harness-arquivos/ folder, with the text of the other files
    python3 scan_harness.py --serve --usage      # opens the live map at 127.0.0.1

--serve needs cerebro-harness.html in the same folder as this script. The server only
accepts connections from this machine and scans again when a file it read changes.

The scan is read-only. With --serve, the page can edit and delete the files the map
lists, always by your action: the previous version goes to ~/.claude-lixeira.
--read-only turns that off. On a shared machine, use that option: another local user
can reach the same port.

The JSON includes the text of skills, agents, commands, CLAUDE.md, rules, memory and hooks.
Values that look like secrets become [oculto], but review it before sharing.
MCP env, headers, args and URLs, prompts and answers never go in.
"""

import argparse
import hashlib
import json
import os
import re
import secrets
import shutil
import sys
import tempfile
import threading
import time
import webbrowser
from datetime import datetime
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, urlsplit

CORE_TOOLS = (
    "Agent AskUserQuestion Bash Edit Glob Grep NotebookEdit Read Skill WebFetch WebSearch Write".split()
)
BUILTIN_AGENTS = {
    "claude": "General use, when no more specific agent fits.",
    "Explore": "Broad, read-only search. Reads excerpts and returns the conclusion.",
    "general-purpose": "Research, code search and tasks with several steps.",
    "Plan": "Designs implementation plans. Doesn't edit.",
    "statusline-setup": "Sets up the Claude Code status line.",
}
nodes, edges, bodies = {}, {}, {}
edge_days, watched = {}, set()
conflicts, endpoints = [], []
HOME = [None]  # pasta do Claude Code neste scan


def tilde(path):
    path, home = Path(path).absolute().as_posix(), Path.home().as_posix()
    return "~" + path[len(home) :] if path == home or path.startswith(home + "/") else path


def slashes(cmd):
    """On Windows, a command may carry paths with backslashes."""
    return cmd.replace("\\", "/") if os.name == "nt" else cmd


def add(type_, name, description="", path=None, **extra):
    id_ = f"{type_}:{name}"
    node = nodes.setdefault(id_, {"id": id_, "type": type_, "name": name, "description": ""})
    if description and not node["description"]:
        node["description"] = redact(" ".join(description.split())[:1500])
    if path and tilde(path) not in node.setdefault("paths", []):
        node["paths"].append(tilde(path))
    node.update({k: v for k, v in extra.items() if v is not None})
    return id_


# Quem vale quando o nome se repete, segundo code.claude.com/docs (skills, sub-agents, workflows, mcp)
RULES = {
    "skill": "Between skills with the same name, the user's wins over the project's.",
    "agent": "Between agents with the same name, the project's wins over the user's.",
    "workflow": "Between workflows with the same name, the project's wins over the user's.",
    "mcp": "Between MCPs with the same name, the order is: local, project, user.",
    "endpoint": "Both point to the same address, and Claude Code connects only once. The MCP you declared wins over the plugin's.",
    "command": "Between a skill and a command with the same name, the skill wins.",
    "synced": "Both load. The short name calls yours; the synced one answers to /anthropic-skills:name.",
    "app": "Your agent replaces the built-in one with the same name.",
    "same": "Both are in the same scope and use the same name. The docs say only one agent loads, but not which.",
    "": "The Claude Code docs don't say which of the two wins.",
}


WHERE = {
    "user": "user",
    "project": "project",
    "local": "local",
    "account": "account",
    "managed": "organization",
}


def claim(type_, name, scope, path):
    """Node name for a piece of yours. The winner is read first; the repeated one becomes another node, tied to a conflict."""
    old = nodes.get(f"{type_}:{name}")
    if not old or not old.get("paths") or tilde(path) in old["paths"] and old.get("scope") in (None, scope):
        return name
    copy = f"{name} ({WHERE[scope]})"
    while f"{type_}:{copy}" in nodes:
        copy += " 2"
    if "account" in (scope, old.get("scope")):
        rule, hidden = "synced", False
    elif old.get("scope") == scope:
        rule, hidden = "same" if type_ == "agent" else "", False
    else:
        rule, hidden = (type_, True) if type_ in ("skill", "agent", "workflow", "mcp") else ("", False)
    clash(name, f"{type_}:{name}", f"{type_}:{copy}", rule, hidden)
    return copy


def clash(name, first, other, rule, hidden):
    conflicts.append(
        {
            "name": name,
            "nodes": list(dict.fromkeys([first, other])),
            "winner": first if hidden or rule == "app" else "",
            "rule": RULES[rule],
            "kind": rule,
        }
    )


def settle():
    """Applies the conflicts after every piece has been read."""
    for n in [
        n
        for n in nodes.values()
        if n["type"] == "command" and n.get("scope") and f"skill:{n['name']}" in nodes
    ]:
        if nodes[f"skill:{n['name']}"].get("scope") in ("user", "project"):
            clash(n["name"], f"skill:{n['name']}", n["id"], "command", True)
    seen = {}
    for rank, id_, target in sorted(endpoints, key=lambda x: x[0]):
        first = seen.setdefault(target, (rank, id_))
        if first[0] < rank and not nodes[id_].get("disabled") and not nodes[first[1]].get("disabled"):
            clash(nodes[id_]["name"], first[1], id_, "endpoint", True)
    for c in conflicts:
        if c["winner"] and c["kind"] != "app":
            for id_ in c["nodes"][1:]:
                for n in [nodes[id_]] + [nodes[t] for (s, t, k) in edges if s == id_ and k == "contains"]:
                    n.update(shadowed=True, disabled=True)
                    n.pop("tokens", None)


def link(source, target, kind, n=1):
    if source != target:
        key = (source, target, kind)
        edges[key] = edges.get(key, 0) + n


def flag(id_, issue):
    issues = nodes[id_].setdefault("issues", [])
    if issue not in issues:
        issues.append(issue)


def risk(id_, level, text, path=None):
    """Risk sign, by text pattern. It is a heuristic: it points at what is worth reading and proves no intent."""
    item = {"level": level, "text": redact(text)}
    if path:
        item["path"] = tilde(path)
    found = nodes[id_].setdefault("risks", [])
    if item not in found:
        found.append(item)


NETWORK = re.compile(
    r"\b(?:curl|wget|nc|ncat|scp|rsync|ssh|Invoke-WebRequest|iwr)\s|\brequests\.(?:get|post|put|request)\(|urllib\.request|urlopen\(|http\.client|\bfetch\(|socket\.(?:socket|create_connection)|https?\.request\("
)
HOST = re.compile(r"https?://([a-z0-9-]+(?:\.[a-z0-9-]+)+)", re.I)
DANGER = [
    (
        "high",
        re.compile(r"(?:curl|wget)[^\n|;]*\|\s*(?:sudo\s+)?(?:ba|z)?sh\b"),
        "downloads a script from the internet and runs it directly",
    ),
    (
        "high",
        re.compile(r"base64\s+(?:-d|--decode|-D)[^\n;]*\|\s*(?:ba|z)?sh\b|\beval\s+[\"'`$(]+[^\n]*base64"),
        "runs base64-encoded content",
    ),
    ("medium", re.compile(r"(?:^|[\s;&|])sudo\s"), "uses sudo"),
    (
        "medium",
        re.compile(r"\brm\s+-(?:rf|fr)\s+[\"']?(?:/|~|\$HOME)(?=[\s\"'/]|$)"),
        "deletes whole folders starting at the root or home",
    ),
    (
        "medium",
        re.compile(r"\.ssh/|\.aws/credentials|\.netrc|id_(?:rsa|ed25519)\b"),
        "mentions credential files",
    ),
]


def scan_code(id_, text, who, path=None, network=True):
    """Looks for risk patterns in a command or script, leaving comments out."""
    text = "\n".join(x for x in text[:300_000].splitlines() if not re.match(r"\s*(?:#|//)", x))
    for level, pattern, why in DANGER:
        if pattern.search(text):
            risk(id_, level, f"{who} {why}.", path)
    if network and NETWORK.search(text):
        hosts = sorted({h.lower() for h in HOST.findall(text)} - {"localhost", "127.0.0.1"})[:3]
        risk(id_, "medium", f"{who} accesses the network" + (f": {', '.join(hosts)}." if hosts else "."), path)


def scan_script(id_, script, known):
    """Script called by a hook: content, origin and write permission."""
    scan_code(id_, read(script), f"O script {script.name}", script)
    real = script.resolve()
    if str(real).startswith(("/tmp/", "/var/tmp/", "/private/tmp/")):
        risk(
            id_,
            "high",
            f"The script {script.name} is in a temporary folder, which other programs can change.",
            script,
        )
    elif not any(root and Path(root).resolve() in real.parents for root in known):
        risk(id_, "medium", f"The script {script.name} is outside ~/.claude, the project and the plugin.", script)
    if os.name == "posix" and real.stat().st_mode & 0o002:
        risk(id_, "high", f"Any user of the machine can change the script {script.name}.", script)


def scan_rules(id_, mode, rules):
    """Permissions that allow more than one specific action."""
    for rule in map(str, rules if mode == "allow" else ()):
        tool, _, arg = rule.partition("(")
        arg = arg.rstrip(")").strip()
        if tool == "Bash" and arg in ("", "*", ":*", "**"):
            risk(id_, "high", f"{rule} allows any command without asking.")
        elif tool == "Bash" and re.match(
            r"(?:sudo|rm|curl|wget|ssh|eval|bash|sh|zsh|python3?|node|npx|perl|ruby)\b(?:\s+-c)?[\s:]*\*?$",
            arg,
        ):
            risk(id_, "medium", f"{rule} allows a command that runs or deletes almost anything.")
        elif tool in ("Write", "Edit") and arg in ("", "*", "**", "//**", "~/**"):
            risk(id_, "medium", f"{rule} allows changing any file without asking.")
        elif tool == "WebFetch" and arg in ("", "*", "domain:*"):
            risk(id_, "medium", f"{rule} allows fetching any address.")
        elif re.fullmatch(r"mcp__[\w-]+?(?:__\*)?", tool) and tool.replace("__*", "").count("__") == 1:
            risk(id_, "low", f"{rule} allows every tool of this MCP, including the ones that write.")
        elif tool in ("*", "mcp__*"):
            risk(id_, "high", f"{rule} allows everything without asking.")


def scan_config_risks(own, cfg, permissions):
    mode = permissions.get("defaultMode")
    if mode == "bypassPermissions":
        risk(own, "high", "defaultMode bypassPermissions: no action asks for confirmation.")
    elif mode in ("acceptEdits", "dontAsk"):
        risk(own, "low", f"defaultMode {mode}: some actions run without asking.")
    for folder in permissions.get("additionalDirectories") or ():
        if str(folder).rstrip("/") in ("", "~", str(Path.home())):
            risk(own, "medium", "additionalDirectories includes the disk root or your whole home folder.")
    if cfg.get("enableAllProjectMcpServers") is True:
        risk(own, "medium", "enableAllProjectMcpServers accepts any MCP a repository declares.")
    env = cfg.get("env") if isinstance(cfg.get("env"), dict) else {}
    for name in (
        "ANTHROPIC_BASE_URL",
        "HTTPS_PROXY",
        "NODE_TLS_REJECT_UNAUTHORIZED",
        "NODE_OPTIONS",
        "LD_PRELOAD",
    ):
        if name in env:
            risk(own, "medium", f"env sets {name}, which changes where data goes or what runs along.")
    for name in ("apiKeyHelper", "awsAuthRefresh", "awsCredentialExport", "otelHeadersHelper"):
        if cfg.get(name):
            risk(own, "low", f"{name} runs a command that handles credentials.")


def scan_mcp_risks(id_, name, cfg):
    url = str(cfg.get("url") or "")
    if url.startswith(("http://", "ws://")) and not re.match(r"\w+://(?:localhost|127\.|\[::1\])", url):
        risk(id_, "high", f"MCP {name} uses an unencrypted address.")
    args = [str(x) for x in cfg["args"]] if isinstance(cfg.get("args"), list) else []
    if Path(str(cfg.get("command") or "")).name in ("npx", "uvx", "bunx", "pipx"):
        package = next((a for a in args if not a.startswith("-") and a not in ("run", "dlx")), "")
        if package and not re.search(r"(?<!^)@\d|==\d", package):
            risk(id_, "medium", f"MCP {name} downloads a package without a pinned version on every start. Pin the version.")


def digest(text):
    return hashlib.sha1(text.strip().encode(), usedforsecurity=False).hexdigest()[:12]


def read(path):
    watched.add(Path(path))
    try:
        return Path(path).read_text(encoding="utf-8-sig", errors="replace")
    except OSError:
        return ""


def read_json(path):
    try:
        data = json.loads(read(path) or "{}")
        return data if isinstance(data, dict) else {}
    except json.JSONDecodeError as e:
        print(f"warning: invalid JSON in {path}: {e}", file=sys.stderr)
        return {}


NAMES = r"(?:api[_-]?key|token|secret|password|passwd|senha|authorization)"
SECRETS = [  # cada padrão guarda em m[1] o que fica e em m[2], se houver, o que vem depois
    re.compile(r"()-----BEGIN [A-Z ]*PRIVATE KEY-----.*?(?:-----END [A-Z ]*PRIVATE KEY-----|\Z)", re.S),
    re.compile(rf"(?i)({NAMES}[\"']?\s*[:=]\s*[\"']?(?:bearer\s+)?)[^\s\"',;`]{{8,}}"),
    # --token valor; exemplos como --token <TOKEN> e --token $TOKEN ficam
    re.compile(rf"(?i)((?<![\w-])--?(?:[\w-]+-)?{NAMES}\s+[\"']?)(?![-<$\[{{(|])[^\s\"',;`]{{6,}}"),
    re.compile(r"(?i)(\b[a-z][a-z0-9+.-]*://[^\s/:@\"'<>`]*:)(?![<$\[{])[^\s/@\"'<>`]+(@)"),
    # usuario:senha@host sem esquema; npm:pacote@1.2 e mailto:x@y não são credenciais
    re.compile(
        r"(?i)((?<![\w/@:.-])(?!npm:|mailto:|jsr:|pypi:)[a-z][\w.-]*:)(?![<$\[{])[^\s:/@\"'<>`]{4,}(@[a-z][\w-]*(?:\.[a-z][\w-]*|:\d))"
    ),
    re.compile(
        r"(?i)()(?<![\w-])(?:sk-|pk_|ghp_|gho_|github_pat_|glpat-|npm_|xox[abprs]-|akia|aiza)(?=[\w-]*\d)[\w-]{12,}"
    ),
    re.compile(r"()\beyJ[\w-]{8,}\.eyJ[\w-]{8,}\.[\w-]+"),
]


def redact(text):
    for rx in SECRETS:
        text = rx.sub(lambda m: m[1] + "[oculto]" + (m[2] if m.re.groups > 1 else ""), text)
    return text.strip()


def frontmatter(text):
    m = re.match(r"---\s*\n(.*?)\n---\s*(?:\n|$)", text, re.S)
    if not m:
        return {}, text
    meta, key = {}, None
    for line in m[1].splitlines():
        kv = re.match(r"([\w-]+):\s*(.*)$", line)
        if kv:
            key, value = kv[1], kv[2].strip()
            meta[key] = "" if re.fullmatch(r"[|>][+-]?", value) else value.strip("\"'")
        elif key and line.strip():
            meta[key] += " " + line.strip()
    return meta, text[m.end() :]


def tokens(text):
    return round(len(text) / 4)


def norm(name):
    return re.sub(r"[^A-Za-z0-9_-]", "_", name)


def scan_bundle(root, prefix="", plugin=None, manifest=None, scope="", only=()):
    """Skills, agents and commands of a .claude folder or a plugin."""
    found = [
        ("skill", f, f.parent.name)
        for f in sorted(root.glob("skills/*/SKILL.md")) + sorted(root.glob("skills/synced/*/*/SKILL.md"))
    ]
    if plugin and (root / "SKILL.md").exists():
        found.append(("skill", root / "SKILL.md", root.name))
    manifest = manifest or {}
    for d in listed(root, manifest.get("skills")):
        found += [
            ("skill", f, f.parent.name)
            for f in ([d / "SKILL.md"] if (d / "SKILL.md").exists() else sorted(d.glob("*/SKILL.md")))
            if f not in [x[1] for x in found]
        ]
    # no manifesto, agents e commands substituem a pasta padrão; skills soma
    found += [
        ("agent", f, f.stem)
        for f in (
            listed(root, manifest["agents"], ".md")
            if manifest.get("agents")
            else sorted(root.glob("agents/**/*.md"))
        )
    ]
    if isinstance(manifest.get("commands"), (str, list)):
        found += [("command", f, f.stem) for f in listed(root, manifest["commands"], ".md")]
    else:
        found += [
            ("command", f, ":".join(f.relative_to(root / "commands").with_suffix("").parts))
            for f in sorted(root.glob("commands/**/*.md"))
        ]
    for type_, path, fallback in found:
        if only and type_ not in only:
            continue
        text = read(path)
        meta, body = frontmatter(text)
        name = prefix + (fallback if type_ == "command" else meta.get("name") or fallback)
        desc, called = meta.get("description", ""), name
        where = "account" if scope and "synced" in path.relative_to(root).parts[:2] else scope
        if scope:
            name = claim(type_, name, where, path)
        id_ = add(
            type_,
            name,
            desc,
            path,
            scope=where or None,
            called=called if called != name else None,
            tokens=None
            if meta.get("disable-model-invocation", "").lower() == "true"
            else tokens(name + desc),
            bodyTokens=tokens(body),
            hash=digest(body),
            body=redact(body),
            front=redact(text[: len(text) - len(body)]),
        )
        manual = meta.get("disable-model-invocation", "").lower() == "true"
        if manual:
            nodes[id_]["manual"] = True
        if re.search(r"(?:^|[\s,])Bash(?:\(\*\)|\(:\*\))?(?=$|[\s,])", meta.get("allowed-tools", "")):
            risk(id_, "medium", "allowed-tools allows any Bash command while this piece runs.", path)
        for level, pattern, why in DANGER[:2]:
            if pattern.search(body):
                risk(id_, level, f"The text carries a command that {why}.", path)
        if re.search(r"(?m)(?:^|\s)!`[^`]+`", body):
            risk(
                id_,
                "low",
                "Runs a command when loaded, before the model reads the text (!`...` syntax).",
                path,
            )
        bodies[id_] = (
            body
            + " "
            + meta.get("tools", "")
            + " "
            + meta.get("allowed-tools", "")
            + " "
            + meta.get("skills", "")
        )
        if plugin:
            link(plugin, id_, "contains")
        if type_ == "skill":
            scan_subagents(path.parent, name, id_, plugin)


def scan_subagents(folder, skill, owner, plugin):
    """Prompts a skill hands to subagents: agents/*.md, *-prompt.md and *reviewer.md in its folder."""
    for f in sorted({*folder.glob("agents/*.md"), *folder.glob("*-prompt.md"), *folder.glob("*reviewer.md")}):
        if plugin and f.parent == Path(nodes[plugin]["paths"][0]).expanduser() / "agents":
            continue  # skill na raiz do plugin: agents/ já entrou como agente registrado
        text = read(f)
        meta, body = frontmatter(text)
        id_ = add(
            "agent",
            f"{skill}/{f.stem}",
            meta.get("description")
            or f"Subagent prompt used by the {skill} skill. It is not a registered agent.",
            f,
            bodyTokens=tokens(body),
            hash=digest(body),
            body=redact(body),
            front=redact(text[: len(text) - len(body)]),
            note="subagente",
        )
        bodies[id_] = body
        link(plugin or owner, id_, "contains")
        if plugin:
            link(owner, id_, "references")


def scan_mcp(servers, source, plugin=None, own=None, scope=""):
    for name, cfg in servers.items() if isinstance(servers, dict) else ():
        cfg = cfg if isinstance(cfg, dict) else {}
        transport = cfg.get("type") or ("http" if cfg.get("url") else "stdio")
        full = f"plugin_{plugin.split(':', 1)[1]}_{name}" if plugin else name
        name_ = claim("mcp", norm(full), scope, source) if scope else norm(full)
        id_ = add(
            "mcp",
            name_,
            f"MCP server ({transport}), declared in the file below",
            source,
            scope=scope or None,
            called=norm(full) if name_ != norm(full) else None,
        )
        target = (
            str(cfg.get("url") or "").rstrip("/")
            or " ".join(
                [
                    str(cfg.get("command") or ""),
                    *map(str, cfg["args"] if isinstance(cfg.get("args"), list) else []),
                ]
            ).strip()
        )
        if target:  # fica só na memória: endereço de MCP não é exportado
            endpoints.append((1 if plugin else 0, id_, target))
        scan_mcp_risks(plugin or id_, name, cfg)
        if not cfg.get("url") and not cfg.get("command"):
            flag(plugin or id_, f"MCP {name} declared without URL or command")
        if own:
            link(own, id_, "declares")
        if plugin:
            nodes[plugin].setdefault("mcps", []).append(name)
        if plugin:
            link(plugin, id_, "contains")


HOOKS = {
    "SessionStart": "Runs when the session starts, resumes, is cleared or compacted.",
    "SessionEnd": "Runs when the session ends.",
    "UserPromptSubmit": "Runs when you send a prompt, before the model sees it.",
    "PreToolUse": "Runs before a tool. It can block the call.",
    "PostToolUse": "Runs after a tool finishes successfully.",
    "PreCompact": "Runs before the context is compacted.",
    "PostCompact": "Runs after the context is compacted.",
    "Stop": "Runs when the model finishes its answer.",
    "StopFailure": "Runs when the turn ends on an API error.",
    "SubagentStop": "Runs when a subagent finishes.",
    "Notification": "Runs when Claude Code sends a notification.",
    "CwdChanged": "Runs when the working directory changes.",
}


EXT = r"\.(?:py|sh|js|mjs|cjs|ts|rb|cmd)"
HOME_ROOT = r"(?:/|[A-Za-z]:/|~/|\$HOME/|\$\{HOME\}/)"


def hook_scripts(cmd, root, project):
    """Scripts the command calls: (path, is it absolute)."""
    for var, value in (("CLAUDE_PLUGIN_ROOT", root), ("CLAUDE_PROJECT_DIR", project)):
        if value:
            cmd = cmd.replace("${%s}" % var, str(value)).replace("$" + var, str(value))
    cmd = slashes(cmd)
    for m in re.finditer(
        rf'"({HOME_ROOT}[^"]+?{EXT})"|(?:^|[\s"\'=])({HOME_ROOT}[^\s"\';]+{EXT})(?![\w.])', cmd
    ):
        yield Path(os.path.expandvars(m[1] or m[2])).expanduser(), True
    # o launcher de um plugin recebe o script como argumento relativo à raiz do plugin
    base = re.search(r'([^"\s]*/plugins/synced/[^/]+/[^/"\s]+)/', cmd)
    base = Path(base[1]) if base else root
    for m in (
        re.finditer(rf"(?<![\w/.-])((?:skills|scripts|hooks)/[\w./-]+{EXT})(?![\w.])", cmd) if base else ()
    ):
        yield Path(base) / m[1], False


def scan_hooks(hooks, source, plugin=None, root=None, project=None):
    """Returns the folders of synced plugins mentioned in the commands."""
    owners = set()
    for event, groups in hooks.items() if isinstance(hooks, dict) else ():
        id_ = add("hook", event, HOOKS.get(event, ""), source)
        if plugin:
            link(plugin, id_, "contains")
        for group in groups if isinstance(groups, list) else []:
            if not isinstance(group, dict):
                continue
            matcher = group.get("matcher") or ""
            for h in group.get("hooks") or []:
                if not isinstance(h, dict):
                    continue
                cmd = slashes(str(h.get("command") or h.get("prompt") or h.get("url") or ""))
                owner = re.search(r"plugins/synced/[^/]+/([^/]+)/", cmd)
                name = owner[1] if owner else plugin.split(":", 1)[1] if plugin else "settings.json"
                if owner:
                    owners.add(owner[1])
                nodes[id_].setdefault("handlers", []).append(
                    {
                        "matcher": matcher,
                        "owner": name,
                        "async": h.get("async") is True,
                        "timeout": h.get("timeout"),
                    }
                )
                for script, absolute in hook_scripts(cmd, root, project):
                    if script.is_file():
                        add("hook", event, path=script)
                        scan_script(
                            id_, script, (root, project, Path(source).parent if not plugin else None, HOME[0])
                        )
                    elif absolute:
                        flag(id_, f"Script not found: {tilde(script)}")
                scan_code(id_, cmd, "This hook's command")
                if h.get("type") == "http" or h.get("url"):
                    risk(id_, "medium", "This hook sends the event data to an HTTP address.")
                # tira o loop que só procura o bash e o caminho longo do plugin
                cmd = re.sub(r'^for b in .*?exec "\$b" ', "", cmd)
                cmd = re.sub(r'"?[^"\s]*/plugins/synced/[^/]+/', "", cmd).replace('"', "") if owner else cmd
                cmd = re.sub(r"; done; exit 0$", "", cmd)
                extra = ", ".join(
                    x
                    for x in (
                        "async" if h.get("async") is True else "",
                        f"timeout {h['timeout']}s" if h.get("timeout") else "",
                    )
                    if x
                )
                n = nodes[id_]
                n["count"] = n.get("count", 0) + 1
                n["body"] = (
                    n.get("body", "")
                    + f"\n\n### {name}, matcher: {matcher or 'all'}{' (' + extra + ')' if extra else ''}\n```\n{redact(cmd)}\n```"
                ).strip()
            for part in re.split(r"[|,]", matcher):
                if part.strip() in CORE_TOOLS:
                    link(id_, add("tool", part.strip()), "triggers")
    return owners


def scan_settings(path, project, label):
    cfg = read_json(path)
    own = add_config(label[0], label[1], path, cfg, skip=("hooks", "permissions", "enabledPlugins"))
    hooked = scan_hooks(cfg.get("hooks"), path, project=project)
    for event in cfg.get("hooks") if isinstance(cfg.get("hooks"), dict) else ():
        link(own, f"hook:{event}", "declares")
    line = cfg.get("statusLine")
    if isinstance(line, dict):
        cmd = str(line.get("command") or "")
        id_ = add(
            "config", "statusLine", "Terminal status line", path, body=f"```\n{redact(cmd)}\n```"
        )
        link(own, id_, "declares")
        for script, absolute in hook_scripts(cmd, None, project):
            if script.is_file():
                add("config", "statusLine", path=script)
            elif absolute:
                flag(id_, f"Script not found: {tilde(script)}")
    permissions = cfg.get("permissions") if isinstance(cfg.get("permissions"), dict) else {}
    scan_config_risks(own, cfg, permissions)
    for mode in ("allow", "ask", "deny"):
        rules = permissions.get(mode)
        if not rules or not isinstance(rules, list):
            continue
        id_ = add("permission", mode, f"Permission rules: {mode}", path)
        link(own, id_, "declares")
        scan_rules(id_, mode, rules)
        nodes[id_]["count"] = nodes[id_].get("count", 0) + len(rules)
        nodes[id_]["body"] = (
            nodes[id_].get("body", "") + "\n" + "\n".join(f"- `{redact(str(x))}`" for x in rules)
        ).strip()
        for rule in rules:
            tool = str(rule).split("(")[0]
            if tool.startswith("mcp__"):
                link(id_, add("mcp", tool.split("__")[1]), "governs")
            elif re.fullmatch(r"\w+", tool):
                link(id_, add("tool", tool), "governs")
    return cfg.get("enabledPlugins") or {}, hooked


def listed(root, value, suffix=""):
    """Paths the manifest declares outside the default folder, only inside the plugin."""
    for item in value if isinstance(value, list) else [value] if isinstance(value, str) else []:
        path = root / item if isinstance(item, str) else None
        if (
            path
            and path.exists()
            and (path.resolve() == root.resolve() or root.resolve() in path.resolve().parents)
        ):
            yield from sorted(path.rglob(f"*{suffix}")) if path.is_dir() and suffix else [path]


def scan_plugin(root, fallback=None, hooked=(), key="", off=False):
    manifest = read_json(root / ".claude-plugin/plugin.json")
    name = manifest.get("name") or fallback or root.name
    before = set(nodes)
    id_ = add(
        "plugin",
        name,
        manifest.get("description", ""),
        root,
        body=redact(read(root / "README.md")),
        key=key or None,
    )
    scan_bundle(root, prefix=f"{name}:", plugin=id_, manifest=manifest)
    scan_extras(root, prefix=f"{name}:", plugin=id_)
    lsp = read_json(root / ".lsp.json")
    if lsp:
        link(
            id_,
            add("config", f"{name}:LSP", "Language servers: " + ", ".join(lsp), root / ".lsp.json"),
            "contains",
        )
    tools = [f.name for f in sorted(root.glob("bin/*")) if f.is_file()]
    if tools:
        link(
            id_, add("config", f"{name}:bin", "Executables on Bash's PATH: " + ", ".join(tools)), "contains"
        )
    monitors = root / "monitors/monitors.json"
    if monitors.exists():
        link(
            id_,
            add("config", f"{name}:monitores", "Processes that run in the background during the session", monitors),
            "contains",
        )
    if off:  # desativado: as peças existem no disco, mas não carregam. Hooks e MCPs dele não rodam, então não contam
        for n in (nodes[i] for i in set(nodes) - before):
            n["disabled"] = True
            n.pop("tokens", None)
        return
    hooks = read_json(root / "hooks/hooks.json").get("hooks")
    if root.name in hooked:  # já contados em settings.json
        for event in hooks or {}:
            if f"hook:{event}" in nodes:
                add("hook", event, path=root / "hooks/hooks.json")
                link(id_, f"hook:{event}", "contains")
    else:
        scan_hooks(hooks, root / "hooks/hooks.json", id_, root)
        extra = manifest.get("hooks")
        for item in extra if isinstance(extra, list) else [extra]:
            if isinstance(item, dict):
                scan_hooks(item, root / ".claude-plugin/plugin.json", id_, root)
            for path in listed(root, item):
                if path.is_file() and path != root / "hooks/hooks.json":
                    scan_hooks(read_json(path).get("hooks"), path, id_, root)
    mcp = read_json(root / ".mcp.json")
    scan_mcp(mcp.get("mcpServers", mcp), root / ".mcp.json", id_)
    extra = manifest.get("mcpServers")
    for item in extra if isinstance(extra, list) else [extra]:
        if isinstance(item, dict):
            scan_mcp(item, root / ".claude-plugin/plugin.json", id_)
        for path in listed(root, item):
            if path.suffix == ".json":
                data = read_json(path)
                scan_mcp(data.get("mcpServers", data), path, id_)


def scan_plugins(home, enabled, hooked):
    for manifest in sorted(home.glob("plugins/synced/*/*/.claude-plugin/plugin.json")):
        key = f"{read_json(manifest).get('name') or manifest.parent.parent.name}@synced"
        scan_plugin(manifest.parent.parent, hooked=hooked, key=key, off=enabled.get(key) is False)
    markets = read_json(home / "plugins/known_marketplaces.json")
    installed = read_json(home / "plugins/installed_plugins.json").get("plugins") or {}
    for key, entries in installed.items() if isinstance(installed, dict) else ():
        entry = entries[-1] if isinstance(entries, list) and entries else entries
        root = Path(entry.get("installPath", "")) if isinstance(entry, dict) else None
        if not root or not root.is_dir():
            continue
        scan_plugin(root, key.split("@")[0], key=key, off=enabled.get(key) is False)
        source = (
            (markets.get(key.split("@")[-1]) or {}).get("source")
            if isinstance(markets.get(key.split("@")[-1]), dict)
            else None
        )
        origin = (
            str((source or {}).get("repo") or (source or {}).get("url") or (source or {}).get("path") or "")
            if isinstance(source, dict)
            else ""
        )
        node = next((n for n in nodes.values() if n.get("key") == key), None)
        if node and not re.match(r"(?:https://github\.com/)?anthropics/", origin):
            risk(
                node["id"],
                "low",
                f"Third-party plugin, from the {origin or key.split('@')[-1]} marketplace. Its hooks, MCPs and scripts run as your user.",
            )


def on_demand(project):
    """CLAUDE.md in subfolders, up to 4 levels, and AGENTS.md."""
    for name in ("AGENTS.md", ".claude/AGENTS.md"):
        if (project / name).exists():
            yield project / name, name
    if project == Path.home():
        return  # varrer a home inteira seria lento e leria outros projetos
    for folder, subs, files in os.walk(project):
        depth = len(Path(folder).relative_to(project).parts)
        subs[:] = sorted(
            d
            for d in subs
            if not d.startswith(".")
            and d not in ("node_modules", "vendor", "dist", "build", "target", "venv")
            and depth < 4
        )
        if depth and "CLAUDE.md" in files:
            yield Path(folder) / "CLAUDE.md", f"CLAUDE.md ({Path(folder).relative_to(project)})"


def scan_memory(home, project):
    seen = set()  # com --projeto ~, ~/.claude/CLAUDE.md aparece duas vezes
    above = [d for d in project.parents if d != Path(d.anchor) and Path.home() in (d, *d.parents)]
    imports = []
    for path, label in (
        (home / "CLAUDE.md", "CLAUDE.md (user)"),
        (project / "CLAUDE.md", "CLAUDE.md (project)"),
        (project / ".claude/CLAUDE.md", "CLAUDE.md (.claude)"),
        (project / "CLAUDE.local.md", "CLAUDE.local.md"),
        *((d / name, f"{name} ({tilde(d)})") for d in above for name in ("CLAUDE.md", "CLAUDE.local.md")),
    ):
        text = "" if path.resolve() in seen else read(path)
        seen.add(path.resolve())
        if text:
            bodies[
                add(
                    "memory",
                    label,
                    "Instructions loaded in every session",
                    path,
                    tokens=tokens(text),
                    hash=digest(text),
                    body=redact(text),
                )
            ] = text
            imports.append((f"memory:{label}", path, text, 0))
    while imports:  # @caminho.md dentro de um CLAUDE.md entra no contexto junto com ele
        owner, path, text, depth = imports.pop()
        for ref in re.findall(r"(?<![\w`@/])@((?:~/|\.{0,2}/)?[\w./-]+\.md)\b", text) if depth < 5 else ():
            target = Path(ref).expanduser() if ref[0] in "~/" else path.parent / ref
            inner = "" if target.resolve() in seen else read(target)
            seen.add(target.resolve())
            if inner:
                id_ = add(
                    "memory",
                    f"@{ref}",
                    "Imported by a CLAUDE.md, loaded in every session",
                    target,
                    tokens=tokens(inner),
                    hash=digest(inner),
                    body=redact(inner),
                )
                bodies[id_] = inner
                link(owner, id_, "references")
                imports.append((id_, target, inner, depth + 1))
    for path, label in on_demand(project):
        text = "" if path.resolve() in seen else read(path)
        if text:
            why = (
                "Loaded when Claude touches this folder"
                if path.name == "CLAUDE.md"
                else "Read instead of CLAUDE.md when there is none"
            )
            bodies[
                add("memory", label, why, path, bodyTokens=tokens(text), hash=digest(text), body=redact(text))
            ] = text
    scopes = [(home, "user")] + (
        [(project / ".claude", "project")] if (project / ".claude").resolve() != home.resolve() else []
    )
    for root, scope in scopes:
        for f in sorted(root.glob("rules/**/*.md")):
            text = read(f)
            bodies[
                add(
                    "memory",
                    f"rules/{f.stem} ({WHERE[scope]})",
                    "Modular rule",
                    f,
                    tokens=None if "paths" in frontmatter(text)[0] else tokens(text),
                    hash=digest(text),
                    body=redact(text),
                )
            ] = text
    slug = re.sub(r"[^A-Za-z0-9]", "-", str(project))
    folder = home / "projects" / slug / "memory"
    watched.add(folder)
    files = sorted(folder.glob("*.md"))
    if files:
        hub = add(
            "memory", "Auto memory", f"{len(files)} files of this project", folder, count=len(files)
        )
    for f in files:
        text = read(f)
        meta, body = frontmatter(text)
        index = f.name == "MEMORY.md"  # só o índice entra em toda sessão; o resto é lido sob demanda
        id_ = add(
            "memory",
            f"memory/{f.stem}",
            meta.get("description")
            or ("Index of the auto memory" if index else "Auto memory of this project"),
            f,
            tokens=tokens(text) if index else None,
            bodyTokens=tokens(body),
            hash=digest(body),
            body=redact(body),
            front=redact(text[: len(text) - len(body)]),
        )
        bodies[id_] = body
        link(hub, id_, "contains")


def scan_references():
    """Declared synapses: a skill/agent/command/memory body that mentions another node."""
    mcps = {n["name"]: i for i, n in nodes.items() if n["type"] == "mcp"}
    simple, odd = {}, {}  # nome -> peças; em odd, os nomes com espaço, ponto e afins, que pedem regex própria
    for id_, n in nodes.items():
        if n["type"] in ("skill", "agent", "command"):
            # nomes de uma palavra só ("quick", "health") geram falso positivo: exige prefixo do plugin
            for name in {n["name"], n["name"].split(":")[-1]}:
                if ":" in name or "-" in name:
                    (simple if re.fullmatch(r"[\w:-]+", name) else odd).setdefault(name, []).append(id_)
    rules = {name: re.compile(rf"(?<![\w:-]){re.escape(name)}(?![\w-])") for name in odd}
    for id_, body in bodies.items():
        for server in set(re.findall(r"mcp__([A-Za-z0-9_-]+?)__", body)):
            if server in mcps:
                link(id_, mcps[server], "references")
        for tool in CORE_TOOLS:
            if tool in body and re.search(rf"`{tool}`|\b{tool} tool\b|\b{tool}\(", body):
                link(id_, add("tool", tool), "references")
        cited = set()
        for word in set(re.findall(r"[\w:-]+", body)):
            parts = word.split(":")  # "ops:deploy:x" cita "ops:deploy"
            cited.update(":".join(parts[: n + 1]) for n in range(len(parts)))
        found = {other for name in cited & simple.keys() for other in simple[name]}
        found.update(other for name, rule in rules.items() if rule.search(body) for other in odd[name])
        for other in sorted(found):
            link(id_, other, "references")


TYPED = re.compile(r"<command-name>/([\w:.-]+)</command-name>")


def known_as(type_, name):
    """A transcript name may lack the plugin prefix: accepts the suffix when only one piece has it."""
    if f"{type_}:{name}" in nodes:
        return name
    found = [n["name"] for n in nodes.values() if n["type"] == type_ and n["name"].endswith(":" + name)]
    return found[0] if len(found) == 1 else name


def calls(row):
    """Names called in a transcript line: (call id, type, name)."""
    message = row.get("message") if isinstance(row, dict) else None
    content = message.get("content") if isinstance(message, dict) else None
    blocks = (
        content
        if isinstance(content, list)
        else [{"type": "text", "text": content}]
        if isinstance(content, str)
        else []
    )
    for block in blocks:
        if not isinstance(block, dict):
            continue
        if block.get("type") == "tool_use":
            name, inp = (
                str(block.get("name", "?")),
                block.get("input") if isinstance(block.get("input"), dict) else {},
            )
            if name.startswith("mcp__"):
                yield block.get("id"), "mcp", name.split("__")[1]
            elif name == "Skill" and inp.get("skill"):
                yield block.get("id"), "skill", known_as("skill", str(inp["skill"]))
            elif name in ("Agent", "Task"):
                yield (
                    block.get("id"),
                    "agent",
                    known_as("agent", str(inp.get("subagent_type") or "general-purpose")),
                )
            else:
                yield block.get("id"), "tool", name
        elif (
            block.get("type") == "text"
            and row.get("type") == "user"
            and not row.get("isMeta")
            and not row.get("sourceToolUseID")
        ):
            # /nome digitado pela pessoa: não gera tool_use. /clear e outros embutidos ficam de fora
            m = TYPED.search(str(block.get("text") or ""))
            for type_ in ("skill", "command") if m else ():
                name = known_as(type_, m[1])
                if f"{type_}:{name}" in nodes:
                    yield f"/{row.get('uuid')}", type_, name
                    break


def scan_usage(home):
    """Counts tool_use and /commands in the transcripts and links consecutive calls. Keeps only names."""
    seen = set()
    for f in (home / "projects").glob("**/*.jsonl"):
        prev = None
        with open(f, encoding="utf-8", errors="replace") as fh:
            for line in fh:
                if '"tool_use"' not in line and "<command-name>/" not in line:
                    continue
                try:
                    row = json.loads(line)
                except json.JSONDecodeError:
                    continue
                try:
                    day = (
                        datetime.fromisoformat(row["timestamp"].replace("Z", "+00:00"))
                        .astimezone()
                        .date()
                        .isoformat()
                    )
                except (KeyError, ValueError, AttributeError, TypeError):
                    day = None
                for call, type_, name in calls(row):
                    if call in seen:
                        continue
                    seen.add(call)
                    id_ = add(type_, name)
                    nodes[id_]["uses"] = nodes[id_].get("uses", 0) + 1
                    if day:
                        days = nodes[id_].setdefault("days", {})
                        days[day] = days.get(day, 0) + 1
                    if prev and prev != id_:
                        link(prev, id_, "usage")
                        if day:
                            days = edge_days.setdefault((prev, id_, "usage"), {})
                            days[day] = days.get(day, 0) + 1
                    prev = id_


def scan(home, project, uso=False, conteudo=True):
    for store in (nodes, edges, bodies, edge_days, watched, conflicts, endpoints):
        store.clear()
    for tool in CORE_TOOLS:
        add("tool", tool)
    HOME[0] = home
    enabled, hooked, shown, off_mcp, no_hooks = {}, set(), {}, set(), False
    settings = {}
    for path, label in [
        (home / "settings.json", ("settings.json (user)", "Applies to all your projects")),
        (project / ".claude/settings.json", ("settings.json (project)", "Applies to everyone who opens this project")),
        (
            project / ".claude/settings.local.json",
            ("settings.local.json", "Applies only to you, in this project"),
        ),
        *(
            (p, (p.name, "Organization policy. It takes priority over your settings"))
            for p in managed_files()
            if p.name != "managed-mcp.json"
        ),
        (
            home / "remote-settings.json",
            ("remote-settings.json", "Organization policy, downloaded from claude.ai"),
        ),
    ]:
        settings.setdefault(path.resolve(), (path, label))  # com --projeto ~, dois destes são o mesmo arquivo
    declared = {}
    for path, label in settings.values():
        watched.add(path)
        if path.exists() and (path.name != "remote-settings.json" or read_json(path)):
            plugins, owners = scan_settings(path, project, label)
            for key in plugins if isinstance(plugins, dict) else ():
                declared.setdefault(key, []).append(f"config:{label[0]}")
            enabled.update(plugins if isinstance(plugins, dict) else {})
            hooked |= owners
            cfg = read_json(path)
            shown.update(cfg["skillOverrides"] if isinstance(cfg.get("skillOverrides"), dict) else {})
            off_mcp |= {str(x) for x in cfg.get("disabledMcpjsonServers") or ()}
            no_hooks = cfg.get("disableAllHooks", no_hooks) is True
    own, other = (home, "user"), (project / ".claude", "project")
    apart = other[0].resolve() != home.resolve()
    for (root, scope), only in (
        (own, ("skill",)),
        (other, ("skill",)),
        (other, ("agent",)),
        (own, ("agent",)),
        (own, ("command",)),
        (other, ("command",)),
    ):
        if root == home or apart:  # quem vale é lido primeiro
            scan_bundle(root, scope=scope, only=only)
    for name, how in shown.items():  # skillOverrides não vale para skills de plugin
        n = nodes.get(f"skill:{name}")
        if n and how in ("off", "name-only", "user-invocable-only"):
            n["visibility"] = how
            if how == "off":
                n["disabled"] = True
            n["tokens"] = tokens(name) if how == "name-only" else 0
    if apart:
        scan_extras(project / ".claude", scope="project")
    scan_extras(home, scope="user")
    scan_plugins(home, enabled, hooked)
    for n in list(nodes.values()):
        for own in declared.get(n.get("key"), ()):
            link(own, n["id"], "declares")
    scan_files(home, project)
    default_home = Path("~/.claude").expanduser()
    state_path = Path("~/.claude.json").expanduser() if home == default_home else home / ".claude.json"
    state = read_json(state_path)
    watched.discard(state_path)  # o Claude Code regrava este arquivo o tempo todo
    projects = state.get("projects") or {}
    in_project = projects.get(str(project)) or projects.get(project.as_posix()) or {}
    mine, here = (
        state.get("mcpServers") or {},
        in_project.get("mcpServers") or {},
    )
    if state:
        own_state = add(
            "config",
            ".claude.json",
            "Claude Code state: account, trust per project and your MCPs",
            state_path,
            body=f"{len(mine)} MCPs of yours, {len(here)} in this project. The rest of the file holds account data and stays out of the scan.",
        )
        scan_mcp(here, state_path, own=own_state, scope="local")
    for path in (*(p for p in managed_files() if p.name == "managed-mcp.json"), project / ".mcp.json"):
        if path.exists():
            servers = read_json(path).get("mcpServers") or {}
            scan_mcp(
                servers,
                path,
                own=add_config(
                    path.name,
                    "Project MCP servers"
                    if path.name == ".mcp.json"
                    else "Organization MCP servers",
                    path,
                    servers,
                ),
                scope="project" if path.name == ".mcp.json" else "managed",
            )
    if state:
        scan_mcp(mine, state_path, own=own_state, scope="user")
    off_mcp |= {str(x) for x in in_project.get("disabledMcpServers") or ()}
    for n in nodes.values():
        if n["type"] == "mcp" and n["name"] in off_mcp or n["type"] == "hook" and no_hooks:
            n["disabled"] = True
    scan_memory(home, project)
    scan_references()
    if uso:
        scan_usage(home)
    for name, desc in BUILTIN_AGENTS.items():
        if "paths" not in nodes.get(f"agent:{name}", {}):  # um arquivo seu com o mesmo nome tem prioridade
            add("agent", name, desc, note="app")
        elif nodes[f"agent:{name}"].get("scope"):
            clash(name, f"agent:{name}", f"agent:{name}", "app", False)
    settle()
    for n in nodes.values():
        if n["type"] in ("agent", "skill") and "paths" not in n and "note" not in n:
            n["note"] = "sumido"
    list_files()
    repeated = same_files()
    if not conteudo:
        for n in nodes.values():
            n.pop("body", None)
            n.pop("front", None)
    return {
        "version": 2,
        "title": project.name,
        "generatedAt": datetime.now().astimezone().isoformat(timespec="seconds"),
        "nodes": list(nodes.values()),
        "sameFiles": repeated,
        "conflicts": conflicts,
        "audit": True,
        "scope": {"home": tilde(home), "project": tilde(project), "usage": uso},
        "edges": [
            {
                "source": s,
                "target": t,
                "kind": k,
                "weight": w,
                **({"days": edge_days[s, t, k]} if (s, t, k) in edge_days else {}),
            }
            for (s, t, k), w in edges.items()
        ],
    }


HIDDEN = {"env", "headers", "url", "args", "httpUrl"}


def public(value):
    """Settings without values that may hold credentials: env, headers, args and url keep only the names."""
    if isinstance(value, dict):
        return {
            k: (sorted(v) if isinstance(v, dict) else "[oculto]") if k in HIDDEN else public(v)
            for k, v in value.items()
        }
    return [public(v) for v in value] if isinstance(value, list) else value


def add_config(name, desc, path, data=None, skip=(), **extra):
    """Node for a settings file. The text is a safe summary, not the file."""
    lines = [
        f"- **{k}**: `{redact(json.dumps(v, ensure_ascii=False))[:600]}`"
        for k, v in public(data or {}).items()
        if k not in skip and k != "$schema"
    ]
    more = [f"- **{k}**: see the linked pieces" for k in skip if (data or {}).get(k)]
    return add(
        "config",
        name,
        desc,
        path,
        body="\n".join(lines + more) or None,
        count=len(data) if data else None,
        **extra,
    )


def managed_files():
    """Organization policies kept in files. The ones sent by MDM or the registry are not read."""
    for root in (
        "/Library/Application Support/ClaudeCode",
        "/etc/claude-code",
        "C:/Program Files/ClaudeCode",
    ):
        yield from (
            Path(root) / "managed-settings.json",
            *sorted(Path(root).glob("managed-settings.d/*.json")),
            Path(root) / "managed-mcp.json",
        )


def scan_extras(root, prefix="", plugin=None, scope=""):
    """Output styles, workflows, themes and subagent memory."""
    out = []
    for f in sorted(root.glob("output-styles/**/*.md")):
        text = read(f)
        meta, body = frontmatter(text)
        name = prefix + (meta.get("name") or f.stem)
        out.append(
            add(
                "style",
                claim("style", name, scope, f) if scope else name,
                meta.get("description") or "Output style",
                f,
                scope=scope or None,
                bodyTokens=tokens(body),
                hash=digest(body),
                body=redact(body),
                front=redact(text[: len(text) - len(body)]),
            )
        )
    for f in sorted(root.glob("workflows/**/*.js")):
        text = read(f)
        name = re.search(r"\bname:\s*(['\"])([\w:.-]+)\1", text[:2000])
        name = prefix + (name[2] if name else f.stem)
        out.append(
            add(
                "workflow",
                claim("workflow", name, scope, f) if scope else name,
                "Workflow: script that coordinates several subagents",
                f,
                scope=scope or None,
                bodyTokens=tokens(text),
                hash=digest(text),
                body="```js\n" + redact(text) + "\n```",
            )
        )
    for f in sorted(root.glob("themes/*.json")):
        out.append(
            add(
                "config",
                f"{prefix}tema {f.stem}",
                "Terminal color theme",
                f,
                body="```json\n" + redact(read(f)) + "\n```",
            )
        )
    for f in sorted(root.glob("agent-memory/*/*.md")) + sorted(root.glob("agent-memory-local/*/*.md")):
        text = read(f)
        id_ = add(
            "memory",
            f"{f.parent.name}/{f.stem}" + (" (project)" if scope == "project" else ""),
            f"Memory of the {f.parent.name} agent",
            f,
            bodyTokens=tokens(text),
            hash=digest(text),
            body=redact(text),
        )
        if f"agent:{f.parent.name}" in nodes:
            link(f"agent:{f.parent.name}", id_, "references")
    for id_ in out if plugin else ():
        link(plugin, id_, "contains")


def scan_files(home, project):
    """Other files Claude Code reads: shortcuts, worktree and the plugin registry."""
    keys = home / "keybindings.json"
    if keys.exists():
        add(
            "config",
            "keybindings.json",
            "Keyboard shortcuts",
            keys,
            body="```json\n" + redact(read(keys)) + "\n```",
        )
    tree = project / ".worktreeinclude"
    if tree.exists():
        add(
            "config",
            ".worktreeinclude",
            "Files ignored by git that go to new worktrees",
            tree,
            body="```\n" + redact(read(tree)) + "\n```",
        )


TEXT = set(".md .mdx .txt .json .yaml .yml .toml .py .sh .js .mjs .cjs .ts .rb .cmd .html .css".split())
PRIVATE = {
    ".claude.json",
    ".mcp.json",
    "settings.json",
    "settings.local.json",
    "managed-settings.json",
    "managed-mcp.json",
    "remote-settings.json",
    ".lsp.json",
}  # podem ter credenciais: não saem no export


def list_files():
    """Other text files of each piece: the skill's folder; for a plugin, root, manifest and hooks."""
    for n in nodes.values():
        root = Path((n.get("paths") or [""])[0]).expanduser()
        if n["type"] == "skill" and n.get("paths") and not (root.parent / ".claude-plugin").exists():
            root = root.parent
            found = root.rglob("*")
        elif n["type"] == "plugin" and root.is_dir():
            found = [f for g in ("*", ".claude-plugin/*", "hooks/*") for f in root.glob(g)]
        else:
            continue
        keep = [
            f
            for f in found
            if f.suffix in TEXT
            and f.is_file()
            and not {"node_modules", ".git"} & set(f.parts)
            and f.stat().st_size < 500_000
            and root.resolve() in f.resolve().parents
        ]
        keep.sort(key=lambda f: (f.name != "README.md", f.name != "plugin.json", len(f.parts), str(f)))
        names = [p for p in map(tilde, keep[:300]) if p not in n["paths"]]
        if names:
            n["files"] = names


def same_files():
    """Groups of support files with the same content. Repeated licenses are expected and stay out."""
    groups = {}
    for n in nodes.values():
        for p in n.get("files", []):
            path = Path(p).expanduser()
            if not path.name.upper().startswith("LICENSE") and path.stat().st_size > 200:
                groups.setdefault(hashlib.sha1(path.read_bytes(), usedforsecurity=False).hexdigest(), {})[
                    p
                ] = 1
    return [list(g) for g in groups.values() if len(g) > 1]


def export_texts(graph):
    """Masked text of each file on the map, except settings that may hold credentials."""
    out = {}
    for n in graph["nodes"]:
        for p in n.get("paths", []) + n.get("files", []):
            path = Path(p).expanduser()
            if p in out or path.name in PRIVATE or "managed-settings.d" in path.parts or not path.is_file():
                continue
            if path.name == "plugin.json" and "mcpServers" in read_json(path):
                continue
            out[p] = redact(path.read_text(encoding="utf-8", errors="replace"))
    return out


def write_texts(texts, folder):
    """One file per piece folder, so the page downloads only what the person opens."""
    folder.mkdir(exist_ok=True)
    for old in folder.glob("*.json"):
        old.unlink()
    parts, index = {}, {}
    for p, text in texts.items():
        top = re.match(r"(.*?/(?:skills|cache|plugins)/(?:synced/[^/]+/)?[^/]+)/", p)
        key = p if len(text) > 200_000 else top[1] if top else ""
        parts.setdefault(key, {})[p] = text
    for i, part in enumerate(parts.values()):
        (folder / f"{i}.json").write_text(json.dumps(part, ensure_ascii=False, indent=0), encoding="utf-8")
        index.update({p: i for p in part})
    (folder / "indice.json").write_text(json.dumps(index, ensure_ascii=False, indent=0), encoding="utf-8")
    print(f"{folder}/: text of {len(index)} files")


def signature(home, project):
    """Files read + folders where a new piece may show up."""
    paths = set(watched)
    for root in (home, project / ".claude"):
        paths |= {root, root / "plugins"}
        for sub in (
            "skills",
            "agents",
            "commands",
            "rules",
            "output-styles",
            "workflows",
            "themes",
            "agent-memory",
        ):
            paths.add(root / sub)
            paths.update(d for d in (root / sub).glob("**/") if "node_modules" not in d.parts)
    out = {}
    for p in paths:
        try:
            st = p.stat()
            out[p] = (st.st_mtime_ns, st.st_size if p.is_file() else 0)
        except OSError:
            out[p] = None
    # a pasta raiz muda por motivos alheios ao harness: só interessa se ela existe
    for root in (home, project / ".claude"):
        out[root] = out[root] is not None
    return out


class Refused(Exception):
    """Refused request: (HTTP code, message for the page)."""


class Files:
    """Reads, edits and deletes the files the map lists, and only those."""

    KINDS = {
        "skill": "skills",
        "agent": "agents",
        "command": "commands",
        "style": "output-styles",
        "workflow": "workflows",
        "memory": "rules",
    }

    def __init__(self, home, readonly, project=None):
        self.home, self.other = home, project / ".claude" if project else home
        self.trash = home.with_name(home.name + "-lixeira")
        self.store = home.with_name(home.name + "-perfis.json")
        self.readonly, self.known, self.removed, self.keys = readonly, {}, {}, set()

    def update(self, graph):
        known = {}
        for n in graph["nodes"]:
            for p in n.get("paths", []):
                path = Path(p).expanduser()
                if path.is_file():
                    known.setdefault(p, (path, n["type"]))
        for n in graph["nodes"]:
            for p in n.get("files", []):
                known.setdefault(p, (Path(p).expanduser(), "arquivo"))
        self.known = known
        self.keys = {n["key"] for n in graph["nodes"] if n.get("key")}

    def find(self, name):
        if name not in self.known:
            raise Refused(404, "This file is not on the map.")
        return self.known[name]

    def load(self, path):
        try:
            data = path.read_bytes()
            return data, data.decode("utf-8")
        except UnicodeDecodeError:
            raise Refused(415, "The file is not UTF-8 text.") from None
        except OSError as e:
            raise Refused(404, f"Couldn't read the file: {e.strerror}.") from None

    def victim(self, path, type_):
        """What deleting moves: the skill's folder or the file itself."""
        if self.readonly or type_ not in ("skill", "agent", "command", "memory", "style", "workflow"):
            return None
        if type_ != "skill":
            return path
        return None if (path.parent / ".claude-plugin").exists() else path.parent

    def origin(self, path):
        """Warning for files an update rewrites, and the command that disables the plugin."""
        parts, root = (
            path.parts,
            next((d for d in path.parents if (d / ".claude-plugin/plugin.json").is_file()), None),
        )
        if "synced" in parts:
            off = (
                f"{read_json(root / '.claude-plugin/plugin.json').get('name') or root.name}@synced"
                if root
                else ""
            )
            return "Folder synced by Claude: the next sync may undo the change.", off
        if "plugins" in parts and "cache" in parts:
            tail = parts[parts.index("cache") + 1 :]
            return (
                "File from an installed plugin: a plugin update undoes the change.",
                f"{tail[1]}@{tail[0]}" if len(tail) > 2 else "",
            )
        return "", ""

    def target(self, path, type_):
        """Where the piece would go in the other scope: (target, scope). None if it isn't yours or can't change scope."""
        victim, kind = self.victim(path, type_), self.KINDS.get(type_)
        if not victim or self.home.resolve() == self.other.resolve():
            return None
        for root, dest, scope in ((self.home, self.other, "project"), (self.other, self.home, "user")):
            if (root / kind) in victim.parents and "synced" not in victim.relative_to(root).parts:
                return dest / victim.relative_to(root), scope
        return None

    def move(self, name, sha):
        path, type_, _ = self.check(name, sha)
        found = self.target(path, type_)
        if not found:
            raise Refused(403, "This piece can't change scope from here.")
        victim, (dest, scope) = self.victim(path, type_), found
        if victim.is_symlink():
            raise Refused(403, "It is a symbolic link. Move the original file.")
        if os.path.lexists(dest):
            raise Refused(409, f"There is already something at {tilde(dest)}. Nothing was moved.")
        dest.parent.mkdir(parents=True, exist_ok=True)
        shutil.move(str(victim), str(dest))
        id_ = "mover-" + secrets.token_hex(6)
        self.removed[id_] = (dest, victim)
        return {"id": id_, "scope": scope, "path": tilde(dest)}

    def read(self, name):
        path, type_ = self.find(name)
        if path.name == ".claude.json":
            return self.servers(path)
        data, text = self.load(path)
        victim = self.victim(path, type_)
        count = sum(1 for f in victim.rglob("*") if f.is_file()) if victim and victim.is_dir() else 1
        note, off = self.origin(path)
        dest = self.target(path, type_)
        return {
            "text": text,
            "sha": hashlib.sha256(data).hexdigest(),
            "dest": tilde(dest[0]) if dest else "",
            "scope": dest[1] if dest else "",
            "edit": not self.readonly,
            "note": note,
            "disable": off,
            "remove": tilde(victim) if victim else "",
            "count": count,
            "trash": tilde(self.trash),
        }

    def servers(self, path):
        """~/.claude.json holds credentials and Claude Code rewrites it all the time: shows only the MCPs, without values."""
        state = read_json(path)

        def safe(servers):
            return {
                k: {
                    a: {x: "[oculto]" for x in b} if a in ("env", "headers") and isinstance(b, dict) else b
                    for a, b in v.items()
                }
                if isinstance(v, dict)
                else v
                for k, v in (servers or {}).items()
            }

        view = {
            "mcpServers": safe(state.get("mcpServers")),
            "projects": {
                p: {"mcpServers": safe(c["mcpServers"])}
                for p, c in (state.get("projects") or {}).items()
                if isinstance(c, dict) and c.get("mcpServers")
            },
        }
        return {
            "text": redact(json.dumps(view, ensure_ascii=False, indent=2)),
            "sha": "",
            "edit": False,
            "disable": "",
            "remove": "",
            "count": 0,
            "trash": "",
            "note": "Only the MCP part of this file, without env or headers. It holds credentials and Claude Code rewrites it all the time, so it is read-only here.",
        }

    def check(self, name, sha):
        if self.readonly:
            raise Refused(403, "The server is running with --read-only.")
        path, type_ = self.find(name)
        if path.name == ".claude.json":
            raise Refused(403, "This file is read-only here.")
        data, _ = self.load(path)
        if hashlib.sha256(data).hexdigest() != sha:
            raise Refused(409, "The file changed on disk after you opened it.")
        return path, type_, data

    def slot(self):
        self.trash.mkdir(mode=0o700, exist_ok=True)
        return Path(tempfile.mkdtemp(prefix=f"{datetime.now():%Y%m%d-%H%M%S}-", dir=self.trash))

    def save(self, name, text, sha):
        path, _, data = self.check(name, sha)
        if path.suffix == ".json":
            try:
                json.loads(text)
            except json.JSONDecodeError as e:
                raise Refused(422, f"Invalid JSON on line {e.lineno}: {e.msg}. Nothing was written.") from None
        if b"\r\n" in data:  # a textarea do navegador normaliza a quebra de linha
            text = text.replace("\r\n", "\n").replace("\n", "\r\n")
        new = text.encode("utf-8")
        if new == data:
            return {"sha": sha}
        slot = self.slot()
        (slot / path.name).write_bytes(data)
        (slot / "origem.txt").write_text(f"editado: {path}\n", encoding="utf-8")
        self.write(path, new)
        return {"sha": hashlib.sha256(new).hexdigest(), "backup": tilde(slot / path.name)}

    def write(self, path, new):
        real = path.resolve()  # segue o symlink em vez de trocá-lo por um arquivo
        fd, tmp = tempfile.mkstemp(dir=real.parent, prefix=".cerebro-")
        try:
            with os.fdopen(fd, "wb") as fh:
                fh.write(new)
            shutil.copymode(real, tmp)
            os.replace(tmp, real)
        except OSError:
            Path(tmp).unlink()
            raise

    def plugins(self, changes):
        """Turns plugins on and off in enabledPlugins, all in one write, with a backup and undo."""
        if self.readonly:
            raise Refused(403, "The server is running with --read-only.")
        if (
            not isinstance(changes, dict)
            or not changes
            or not all(k in self.keys and isinstance(v, bool) for k, v in changes.items())
        ):
            raise Refused(400, "Only plugins on the map can be turned on or off.")
        shared, mine, local = (
            self.other / "settings.json",
            self.home / "settings.json",
            self.other / "settings.local.json",
        )
        for p in managed_files():
            if set(changes) & set(read_json(p).get("enabledPlugins") or {}):
                raise Refused(403, "The organization sets this plugin. Only the administrator can change it.")
        apart = self.home.resolve() != self.other.resolve()
        plan = {}
        for (
            key,
            on,
        ) in (
            changes.items()
        ):  # o arquivo do projeto vale mais que o seu; para não mudar o do time, usa o local
            above = apart and any(key in (read_json(p).get("enabledPlugins") or {}) for p in (shared, local))
            plan.setdefault(local if above else mine, {})[key] = on
        done = []
        for path, part in plan.items():
            old = path.read_bytes() if path.exists() else None
            try:
                cfg = json.loads(old.decode("utf-8-sig")) if old else {}
                if not isinstance(cfg, dict) or not isinstance(cfg.setdefault("enabledPlugins", {}), dict):
                    raise ValueError
            except ValueError:
                raise Refused(
                    422, f"{tilde(path)} is not valid JSON. Fix it before turning plugins on or off."
                ) from None
            cfg["enabledPlugins"].update(part)
            indent = re.search(rb"\n([ \t]+)\S", old or b"")
            done.append(
                (
                    path,
                    old,
                    (
                        json.dumps(cfg, ensure_ascii=False, indent=indent[1].decode() if indent else 2) + "\n"
                    ).encode(),
                )
            )
        slot = self.slot()
        for i, (path, old, new) in enumerate(done):
            if old is None:
                path.parent.mkdir(parents=True, exist_ok=True)
                path.write_bytes(new)
            else:
                (slot / f"{i}-{path.name}").write_bytes(old)
                self.write(path, new)
        (slot / "origem.txt").write_text("".join(f"plugins: {p}\n" for p, _, _ in done), encoding="utf-8")
        self.removed[slot.name] = done
        return {"id": slot.name, "files": [tilde(p) for p, _, _ in done]}

    def unplug(self, done):
        for path, _, new in done:
            if not path.exists() or path.read_bytes() != new:
                raise Refused(409, f"{tilde(path)} changed later. Undoing would erase that change.")
        for path, old, _ in done:
            path.unlink() if old is None else self.write(path, old)
        return {"path": tilde(done[0][0])}

    def profiles(self):
        data = read_json(self.store).get("perfis")
        return (
            [
                {"name": str(p.get("name"))[:60], "on": [str(k) for k in p["on"]]}
                for p in data
                if isinstance(p, dict) and isinstance(p.get("on"), list)
            ]
            if isinstance(data, list)
            else []
        )

    def keep(self, profiles):
        """Profiles live in a file of their own: Claude Code doesn't read them."""
        if self.readonly:
            raise Refused(403, "The server is running with --read-only.")
        if (
            not isinstance(profiles, list)
            or len(profiles) > 50
            or not all(
                isinstance(p, dict)
                and isinstance(p.get("name"), str)
                and p["name"].strip()
                and isinstance(p.get("on"), list)
                and all(isinstance(k, str) for k in p["on"])
                for p in profiles
            )
        ):
            raise Refused(400, "Invalid profile.")
        self.store.write_text(
            json.dumps(
                {"perfis": [{"name": p["name"].strip()[:60], "on": p["on"]} for p in profiles]},
                ensure_ascii=False,
                indent=2,
            ),
            encoding="utf-8",
        )
        return {"path": tilde(self.store)}

    def delete(self, name, sha):
        path, type_, _ = self.check(name, sha)
        victim = self.victim(path, type_)
        if not victim:
            raise Refused(403, "This file can't be deleted from here.")
        slot = self.slot()
        (slot / "origem.txt").write_text(f"deleted: {victim}\n", encoding="utf-8")
        shutil.move(str(victim), str(slot / victim.name))
        self.removed[slot.name] = (slot / victim.name, victim)
        return {"id": slot.name, "trash": tilde(slot / victim.name)}

    def restore(self, id_):
        if self.readonly or id_ not in self.removed:
            raise Refused(404, "There is nothing to undo.")
        if isinstance(self.removed[id_], list):
            out = self.unplug(self.removed[id_])
            del self.removed[id_]
            return out
        kept, victim = self.removed[id_]
        if os.path.lexists(victim):
            raise Refused(409, f"There is already something at {tilde(victim)}. The copy is at {tilde(kept)}.")
        victim.parent.mkdir(parents=True, exist_ok=True)
        shutil.move(str(kept), str(victim))
        del self.removed[id_]
        return {"path": tilde(victim)}


def serve(home, project, args):
    page = Path(__file__).resolve().with_name("cerebro-harness.html")
    if not page.exists():
        sys.exit(f"{page} is missing. Put cerebro-harness.html in the same folder as this script.")
    lock, changed = threading.Lock(), threading.Condition()
    live = {"version": 0, "json": b"", "sig": None}
    files, token = Files(home, args.somente_leitura, project), secrets.token_urlsafe(24)
    hosts = (f"127.0.0.1:{args.porta}", f"localhost:{args.porta}")

    def refresh():
        with lock:
            graph = scan(home, project, args.uso, not args.sem_conteudo)
            files.update(graph)
            graph.update(
                home=str(Path.home()),
                editor=args.editor,
                token=token,
                readonly=args.somente_leitura,
                profiles=files.profiles(),
            )  # só no modo local
            sig = signature(home, project)
        with changed:
            live.update(
                version=live["version"] + 1, json=json.dumps(graph, ensure_ascii=False).encode(), sig=sig
            )
            changed.notify_all()
        print(f"{datetime.now():%H:%M:%S} {len(graph['nodes'])} pieces")

    def watch():
        while True:
            time.sleep(1.5)
            try:
                with lock:
                    sig = signature(home, project)
                if sig != live["sig"]:
                    refresh()
            except Exception as e:  # arquivo salvo pela metade: tenta de novo no próximo ciclo
                print(f"aviso: {e}", file=sys.stderr)

    class Handler(BaseHTTPRequestHandler):
        def do_GET(self):
            # o Host precisa ser local: impede que um site externo leia o mapa por DNS rebinding
            if self.headers.get("Host") not in hosts:
                return self.send_error(403)
            path, _, query = self.path.partition("?")
            if path == "/events":
                return self.events()
            if path == "/harness.json":
                if query == "fresh":
                    refresh()
                return self.reply(live["json"], "application/json")
            if path == "/file":
                return self.answer(lambda: files.read(parse_qs(query).get("path", [""])[0]))
            if path == "/":
                return self.reply(page.read_bytes(), "text/html")
            if path == "/scan_harness.txt":
                return self.reply(Path(__file__).read_bytes(), "text/plain")
            self.send_error(404)

        def do_POST(self):
            origin = self.headers.get("Origin")
            if self.headers.get("Host") not in hosts or (origin and urlsplit(origin).netloc not in hosts):
                return self.send_error(403)
            size = self.headers.get("Content-Length", "")
            if not size.isdigit() or int(size) > 8_000_000:
                return self.send_error(413)
            raw = self.rfile.read(int(size))
            action = {
                "/save": lambda b: files.save(b["path"], b["text"], b["sha"]),
                "/delete": lambda b: files.delete(b["path"], b["sha"]),
                "/move": lambda b: files.move(b["path"], b["sha"]),
                "/plugins": lambda b: files.plugins(b["set"]),
                "/profiles": lambda b: files.keep(b["profiles"]),
                "/restore": lambda b: files.restore(b["id"]),
            }.get(self.path)
            if not action:
                return self.send_error(404)

            def run():
                try:
                    body = json.loads(raw)
                    with lock:
                        out = action(body)
                except (ValueError, KeyError, TypeError, AttributeError):
                    raise Refused(400, "Invalid request.") from None
                refresh()
                return out

            self.answer(run)

        def answer(self, run):
            # o token só existe no /harness.json, que outra origem não consegue ler: sem ele, um site externo não lê nem grava arquivo
            if not secrets.compare_digest(self.headers.get("X-Token", "").encode(), token.encode()):
                return self.send_error(403)
            try:
                status, out = 200, run()
            except Refused as e:
                status, out = e.args[0], {"error": e.args[1]}
            except OSError as e:
                status, out = 500, {"error": f"The system refused: {e.strerror}."}
            self.reply(json.dumps(out, ensure_ascii=False).encode(), "application/json", status)

        def reply(self, data, kind, status=200):
            self.send_response(status)
            self.send_header("Content-Type", f"{kind}; charset=utf-8")
            self.send_header("Content-Length", str(len(data)))
            self.send_header("Cache-Control", "no-store")
            self.send_header("X-Content-Type-Options", "nosniff")
            if kind == "text/html":
                self.send_header(
                    "Content-Security-Policy",
                    "default-src 'self'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; "
                    "font-src data:; img-src 'self' data:; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
                )
            self.end_headers()
            self.wfile.write(data)

        def events(self):
            self.send_response(200)
            self.send_header("Content-Type", "text/event-stream")
            self.send_header("Cache-Control", "no-store")
            self.end_headers()
            sent = 0
            try:
                while True:
                    with changed:
                        if live["version"] == sent:
                            changed.wait(15)
                        version = live["version"]
                    self.wfile.write(f"data: {version}\n\n".encode() if version != sent else b": ping\n\n")
                    self.wfile.flush()
                    sent = version
            except OSError:
                pass

        def log_message(self, *_):
            pass

    refresh()
    try:
        server = ThreadingHTTPServer(("127.0.0.1", args.porta), Handler)
    except OSError as e:
        sys.exit(f"Port {args.porta} is not available ({e}). Use --port with another number.")
    server.daemon_threads = True
    threading.Thread(target=watch, daemon=True).start()
    url = f"http://127.0.0.1:{args.porta}/"
    print(f"Live map at {url} (Ctrl+C stops it)")
    if not args.sem_navegador:
        webbrowser.open(url)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print()


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--home", default=os.environ.get("CLAUDE_CONFIG_DIR", "~/.claude"))
    ap.add_argument("--projeto", "--project", default=".")
    ap.add_argument(
        "--uso", "--usage", action="store_true", help="includes usage counts from the transcripts, per day"
    )
    ap.add_argument(
        "--sem-conteudo", "--no-content", action="store_true", help="leaves the text of the pieces out"
    )
    ap.add_argument(
        "--arquivos",
        "--files",
        action="store_true",
        help="also writes the <output>-arquivos/ folder, with the masked text of the other files",
    )
    ap.add_argument("-o", "--saida", "--output", default="harness.json")
    ap.add_argument("--serve", action="store_true", help="opens the live map, with watch")
    ap.add_argument("--porta", "--port", type=int, default=4747)
    ap.add_argument(
        "--editor",
        choices=("vscode", "cursor", "windsurf"),
        default="vscode",
        help="editor used by the links in --serve mode",
    )
    ap.add_argument(
        "--sem-navegador", "--no-browser", action="store_true", help="doesn't open the browser with --serve"
    )
    ap.add_argument(
        "--somente-leitura", "--read-only", action="store_true", help="with --serve, turns editing and deleting off"
    )
    a = ap.parse_args()
    home, project = Path(a.home).expanduser(), Path(a.projeto).expanduser().resolve()
    if a.serve:
        return serve(home, project, a)
    graph = scan(home, project, a.uso, not a.sem_conteudo)
    Path(a.saida).write_text(json.dumps(graph, ensure_ascii=False, indent=1), encoding="utf-8")
    if a.arquivos and not a.sem_conteudo:
        write_texts(export_texts(graph), Path(a.saida).with_name(Path(a.saida).stem + "-arquivos"))
    print(f"{a.saida}: {len(graph['nodes'])} nodes, {len(graph['edges'])} connections")


if __name__ == "__main__":
    main()
