#!/usr/bin/env python3
"""Maps the harness of any coding agent into a JSON graph. Needs Python 3.11 or later.

    python3 scan_harness.py                      # writes harness.json
    python3 scan_harness.py --usage              # + real usage frequency (transcripts)
    python3 scan_harness.py --project ~/dev/app -o app.json
    python3 scan_harness.py --no-content         # only names, descriptions and connections
    python3 scan_harness.py --files              # + harness-files/ folder, with the text of the other files
    python3 scan_harness.py --repo owner/name    # maps a public GitHub repository, without installing it
    python3 scan_harness.py --serve --usage      # opens the live map at 127.0.0.1

--serve needs harness-xray.html in the same folder as this script. The server only
accepts connections from this machine and scans again when a file it read changes.

The scan is read-only. With --serve, the page can edit and delete the files the map
lists, always by your action: the previous version goes to ~/.claude-trash.
--serve also keeps, in ~/.claude-history.json, a digest of the last state you saw, to
point out what changed. --read-only turns editing and deletion off. On a shared machine,
use that option: another local user can reach the same port.

The JSON includes the text of skills, agents, commands, CLAUDE.md, rules, memory and hooks.
Values that look like secrets become [hidden], but review it before sharing.
MCP env, headers, args and URLs, prompts and answers never go in.
"""

import sys

if sys.version_info < (3, 11):  # before the other imports, so an old version gets this far
    sys.exit(
        "harness-xray needs Python 3.11 or later, and this is "
        + ".".join(map(str, sys.version_info[:3]))
        + ". Install the newest from https://www.python.org/downloads/ and run it again with that one."
    )

import argparse
import ast
import hashlib
import io
import json
import os
import re
import secrets
import shutil
import subprocess
import tarfile
import tempfile
import threading
import time
import tomllib
import urllib.error
import urllib.request
import webbrowser
import zlib
from datetime import datetime
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, quote, urlsplit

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
APPS = {"codex": "Codex", "copilot": "Copilot"}  # the others come from the AGENTS table, further down
TOOLS = {  # tools that go on each app's map
    "": CORE_TOOLS,
    "codex": ("Bash", "apply_patch", "spawn_agent"),
    "copilot": tuple("ask_user bash create edit glob grep powershell task view web_fetch".split()),
    "agents": (),
}
nodes, edges, bodies = {}, {}, {}
edge_days, watched = {}, set()
marks = {}  # full commands and addresses, in memory only: they help notice a change and never go into the JSON
APP = [
    ""
]  # app being read: "" is Claude Code; "agents" is the .agents folder, which almost all the others read
PRESENT = []  # which other apps exist on this machine or in this project
SHARED = []  # the ones that read the .agents folder
REAL = {}  # real file -> piece: a symbolic link to a skill already read does not become another piece
ALONE = [False]  # when mapping a repository, nothing from this machine goes in
conflicts, endpoints = [], []
HOME = [None]  # Claude Code's folder in this scan


def tilde(path):
    path, home = Path(path).absolute().as_posix(), Path.home().as_posix()
    return "~" + path[len(home) :] if path == home or path.startswith(home + "/") else path


def slashes(cmd):
    """On Windows, a command may carry paths with backslashes."""
    return cmd.replace("\\", "/") if os.name == "nt" else cmd


def named(name):
    """The name of another app's piece carries the app, so it doesn't mix with Claude Code's."""
    return f"{name} ({APPS.get(APP[0], '.agents')})" if APP[0] else name


def add(type_, name, description="", path=None, **extra):
    if APP[0]:
        own = {"called": name, "apps": [APP[0]] if APP[0] in APPS else list(SHARED)}
        name, extra = named(name), {**own, **{k: v for k, v in extra.items() if v is not None}}
    id_ = f"{type_}:{name}"
    node = nodes.setdefault(id_, {"id": id_, "type": type_, "name": name, "description": ""})
    if description and not node["description"]:
        node["description"] = redact(" ".join(description.split())[:1500])
    if path and tilde(path) not in node.setdefault("paths", []):
        node["paths"].append(tilde(path))
    node.update({k: v for k, v in extra.items() if v is not None})
    return id_


# Which one wins when a name repeats, according to code.claude.com/docs (skills, sub-agents, workflows, mcp)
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
    "agents": "Codex shows both skills. Copilot and Gemini CLI use the project one.",
    "gemini": "In Gemini CLI, the project piece wins over the user one.",
    "cursor-agent": "In Cursor, the project subagent wins over the user one.",
    "cline-skill": "In Cline, the user skill wins over the project one.",
    "codex-mcp": "In Codex, the project's config.toml wins over the user's.",
    "copilot": "In Copilot, the project's piece wins over the user's.",
    "copilot-mcp": "In Copilot, the project's MCP wins over the user's.",
    "copilot-agent": "In Copilot, the user's agent wins over the project's.",
    "": "The documentation doesn't say which one wins.",
}


def T(text):
    """Marks a word that is also code, for tools/build.mjs to translate."""
    return text


WHERE = {
    "user": T("user"),
    "project": T("project"),
    "local": "local",
    "account": T("account"),
    "managed": "organization",
}


def claim(type_, name, scope, path):
    """Node name for a piece of yours. The winner is read first; the repeated one becomes another node, tied to a conflict."""
    old = nodes.get(f"{type_}:{named(name)}")
    if not old or not old.get("paths") or tilde(path) in old["paths"] and old.get("scope") in (None, scope):
        return name
    copy = f"{name} ({WHERE[scope]})"
    while f"{type_}:{named(copy)}" in nodes:
        copy += " 2"
    if APP[0]:
        rule = next((x for x in (f"{APP[0]}-{type_}", APP[0]) if x in RULES), "")
        hidden = rule not in ("", "agents") and old.get("scope") != scope
    elif "account" in (scope, old.get("scope")):
        rule, hidden = "synced", False
    elif old.get("scope") == scope:
        rule, hidden = "same" if type_ == "agent" else "", False
    else:
        rule, hidden = (type_, True) if type_ in ("skill", "agent", "workflow", "mcp") else ("", False)
    clash(name, f"{type_}:{named(name)}", f"{type_}:{named(copy)}", rule, hidden)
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
        if n["type"] == "command" and n.get("scope") and not n.get("apps") and f"skill:{n['name']}" in nodes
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


def mark(id_, text):
    marks[id_] = marks.get(id_, "") + "\n" + text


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
        risk(
            id_, "medium", f"{who} accesses the network" + (f": {', '.join(hosts)}." if hosts else "."), path
        )


def scan_script(id_, script, known):
    """Script called by a hook: content, origin and write permission."""
    scan_code(id_, read(script), f"O script {script.name}", script)
    if ALONE[0]:
        return  # in a downloaded repository, the folder and the file permissions say nothing
    real = script.resolve()
    if str(real).startswith(("/tmp/", "/var/tmp/", "/private/tmp/")):
        risk(
            id_,
            "high",
            f"The script {script.name} is in a temporary folder, which other programs can change.",
            script,
        )
    elif not any(root and Path(root).resolve() in real.parents for root in known):
        risk(
            id_,
            "medium",
            f"The script {script.name} is outside the app folder, the project and the plugin.",
            script,
        )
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


def address(cfg):
    """A remote MCP's address, under the key name each app uses."""
    return str(next((cfg[k] for k in ("url", "httpUrl", "serverUrl") if cfg.get(k)), ""))


def scan_mcp_risks(id_, name, cfg):
    url = address(cfg)
    if cfg.get("trust") is True:
        risk(id_, "medium", f"The MCP {name} is set to trust: none of its tools ask for confirmation.")
    free = next((cfg[k] for k in ("autoApprove", "alwaysAllow") if isinstance(cfg.get(k), list)), [])
    if free:
        risk(id_, "low", f"The MCP {name} runs without asking: {', '.join(map(str, free[:8]))}.")
    if url.startswith(("http://", "ws://")) and not re.match(r"\w+://(?:localhost|127\.|\[::1\])", url):
        risk(id_, "high", f"MCP {name} uses an unencrypted address.")
    args = [str(x) for x in cfg["args"]] if isinstance(cfg.get("args"), list) else []
    if Path(str(cfg.get("command") or "")).name in ("npx", "uvx", "bunx", "pipx"):
        package = next((a for a in args if not a.startswith("-") and a not in ("run", "dlx")), "")
        if package and not re.search(r"(?<!^)@\d|==\d", package):
            risk(
                id_,
                "medium",
                f"MCP {name} downloads a package without a pinned version on every start. Pin the version.",
            )


def digest(text):
    return hashlib.sha1(text.strip().encode(), usedforsecurity=False).hexdigest()[:12]


def read(path):
    watched.add(Path(path))
    try:
        return Path(path).read_text(encoding="utf-8-sig", errors="replace")
    except OSError:
        return ""


def uncomment(text):
    text = re.sub(r'("(?:\\.|[^"\\])*")|//[^\n]*|/\*.*?\*/', lambda m: m[1] or "", text, flags=re.S)
    return re.sub(r'("(?:\\.|[^"\\])*")|,(?=\s*[}\]])', lambda m: m[1] or "", text)


def read_json(path):
    text = read(path)
    if APP[0] not in ("", "codex"):  # almost all the others accept comments and trailing commas
        text = uncomment(text)
    try:
        data = json.loads(text.strip() or "{}")
        return data if isinstance(data, dict) else {}
    except json.JSONDecodeError as e:
        print(f"warning: invalid JSON in {path}: {e}", file=sys.stderr)
        return {}


OLD_KEYS = {"sal": "salt", "projetos": "projects", "pecas": "pieces", "em": "since", "perfis": "profiles"}


def read_store(path):
    """A file of ours: profiles or history. Up to version 1.7, its keys were in Portuguese."""

    def rename(data):
        return {OLD_KEYS.get(k, k): v for k, v in data.items()}

    data = rename(read_json(path))
    if isinstance(data.get("projects"), dict):
        data["projects"] = {k: rename(v) for k, v in data["projects"].items() if isinstance(v, dict)}
    return data


NAMES = r"(?:api[_-]?key|token|secret|password|passwd|senha|authorization)"
SECRETS = [  # each pattern keeps in m[1] what stays and in m[2], if any, what comes after
    re.compile(r"()-----BEGIN [A-Z ]*PRIVATE KEY-----.*?(?:-----END [A-Z ]*PRIVATE KEY-----|\Z)", re.S),
    re.compile(rf"(?i)({NAMES}[\"']?\s*[:=]\s*[\"']?(?:bearer\s+)?)[^\s\"',;`]{{8,}}"),
    # --token value; examples such as --token <TOKEN> and --token $TOKEN stay
    re.compile(rf"(?i)((?<![\w-])--?(?:[\w-]+-)?{NAMES}\s+[\"']?)(?![-<$\[{{(|])[^\s\"',;`]{{6,}}"),
    re.compile(r"(?i)(\b[a-z][a-z0-9+.-]*://[^\s/:@\"'<>`]*:)(?![<$\[{])[^\s/@\"'<>`]+(@)"),
    # user:password@host without a scheme; npm:package@1.2 and mailto:x@y are not credentials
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
        text = rx.sub(lambda m: m[1] + "[hidden]" + (m[2] if m.re.groups > 1 else ""), text)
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


def head(text):
    """A file's front matter, without the MCP declarations an agent may carry in it."""
    return re.sub(r"(?m)^(mcp-?[sS]ervers:).*\n(?:(?:[ \t]+|-).*(?:\n|$))+", r"\1 [hidden]\n", text)


def tokens(text):
    return round(len(text) / 4)


def norm(name):
    return re.sub(r"[^A-Za-z0-9_-]", "_", name)


def scan_bundle(root, prefix="", plugin=None, manifest=None, scope="", only=()):
    """Skills, agents and commands of a .claude folder or a plugin."""
    found = [
        ("skill", f, f.parent.name)
        for f in sorted(root.glob("skills/*/SKILL.md")) + sorted(root.glob("skills/synced/*/*/SKILL.md"))
        if not (manifest and manifest.get("strict") is False and manifest.get("skills"))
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
    # in the manifest, agents and commands replace the default folder; skills adds to it
    found += [
        ("agent", f, re.sub(r"\.agent$", "", f.stem))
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
        real = path.resolve()
        twin = nodes.get(REAL.get(real)) if APP[0] and scope else None
        if twin and tilde(path) not in twin["paths"]:
            twin["paths"].append(tilde(path))
            enable(twin, SHARED if APP[0] == "agents" else [APP[0]])
            continue
        text = read(path)
        meta, body = frontmatter(text)
        fallback = path.parent.name if type_ == "agent" and path.name == "AGENT.md" else fallback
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
            front=redact(head(text[: len(text) - len(body)])),
        )
        REAL.setdefault(real, id_)
        manual = meta.get("disable-model-invocation", "").lower() == "true"
        if type_ == "skill" and "codex" in nodes[id_].get("apps", ()):
            policy = path.parent / "agents/openai.yaml"
            if policy.is_file() and re.search(r"allow_implicit_invocation:\s*false", read(policy)):
                manual = True
                nodes[id_].pop("tokens", None)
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
            continue  # skill at the plugin root: agents/ already went in as a registered agent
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
            front=redact(head(text[: len(text) - len(body)])),
            note="subagent",
        )
        bodies[id_] = body
        link(plugin or owner, id_, "contains")
        if plugin:
            link(owner, id_, "references")


def title(id_):
    return nodes[id_].get("called") or nodes[id_]["name"]


def scan_mcp(servers, source, plugin=None, own=None, scope=""):
    for name, cfg in servers.items() if isinstance(servers, dict) else ():
        cfg = dict(cfg) if isinstance(cfg, dict) else {}
        if isinstance(cfg.get("command"), list):  # in OpenCode, command and arguments come together
            cfg["command"], cfg["args"] = "".join(map(str, cfg["command"][:1])), cfg["command"][1:]
        transport = cfg.get("type") or ("http" if address(cfg) else "stdio")
        full = f"plugin_{title(plugin)}_{name}" if plugin else name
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
            address(cfg).rstrip("/")
            or " ".join(
                [
                    str(cfg.get("command") or ""),
                    *map(str, cfg["args"] if isinstance(cfg.get("args"), list) else []),
                ]
            ).strip()
        )
        mark(id_, json.dumps(cfg, sort_keys=True))
        if cfg.get("enabled") is False or cfg.get("disabled") is True:
            nodes[id_]["disabled"] = True
        if target and not APP[0]:  # in memory only: an MCP address is not exported
            endpoints.append((1 if plugin else 0, id_, target))
        scan_mcp_risks(plugin or id_, name, cfg)
        if not address(cfg) and not cfg.get("command"):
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
    "SubagentStart": "Runs when a subagent starts.",
    "PermissionRequest": "Runs when an action asks for permission.",
    "PreModelRequest": "Runs before each model call.",
    "PostModelRequest": "Runs after each model call.",
    "Interrupt": "Runs when you interrupt the response.",
}
SAME_EVENT = {  # the names the other apps give to the same events
    "userPromptSubmitted": "UserPromptSubmit",
    "beforeSubmitPrompt": "UserPromptSubmit",
    "BeforeAgent": "UserPromptSubmit",
    "agentStop": "Stop",
    "AfterAgent": "Stop",
    "BeforeTool": "PreToolUse",
    "AfterTool": "PostToolUse",
    "BeforeModel": "PreModelRequest",
    "AfterModel": "PostModelRequest",
    "PreCompress": "PreCompact",
    "PostCompaction": "PostCompact",
}


EXT = r"\.(?:py|sh|js|mjs|cjs|ts|rb|cmd)"
HOME_ROOT = r"(?:/|[A-Za-z]:/|~/|\$HOME/|\$\{HOME\}/)"


def hook_scripts(cmd, root, project):
    """Scripts the command calls: (path, is it absolute)."""
    for var, value in (("CLAUDE_PLUGIN_ROOT", root), ("PLUGIN_ROOT", root), ("CLAUDE_PROJECT_DIR", project)):
        if value:
            cmd = cmd.replace("${%s}" % var, str(value)).replace("$" + var, str(value))
    cmd = slashes(cmd)
    for m in re.finditer(
        rf'"({HOME_ROOT}[^"]+?{EXT})"|(?:^|[\s"\'=])({HOME_ROOT}[^\s"\';]+{EXT})(?![\w.])', cmd
    ):
        yield Path(os.path.expandvars(m[1] or m[2])).expanduser(), True
    # a plugin's launcher gets the script as an argument relative to the plugin root
    base = re.search(r'([^"\s]*/plugins/synced/[^/]+/[^/"\s]+)/', cmd)
    base = Path(base[1]) if base else root
    for m in (
        re.finditer(rf"(?<![\w/.-])((?:\./)?(?:\.\w+/)?(?:skills|scripts|hooks)/[\w./-]+{EXT})(?![\w.])", cmd)
        if base
        else ()
    ):
        yield Path(base) / m[1], False


COMMANDS = ("command", "bash", "exec", "powershell", "prompt", "url")


def scan_hooks(hooks, source, plugin=None, root=None, project=None, off=False):
    """Returns the folders of synced plugins mentioned in the commands."""
    # hooks that are off get nodes of their own: the node of an event only adds up what runs
    owners = set()
    for event, groups in hooks.items() if isinstance(hooks, dict) else ():
        known = SAME_EVENT.get(event, event[:1].upper() + event[1:])
        node = f"{title(plugin)}:{event}" if off else event
        id_ = add("hook", node, HOOKS.get(known, ""), source, called=event if off else None)
        if plugin:
            link(plugin, id_, "contains")
        for group in groups if isinstance(groups, list) else []:
            if not isinstance(group, dict):
                continue
            matcher = str(group.get("matcher") or "")
            for h in group.get("hooks") or ([] if "hooks" in group else [group]):  # Copilot does not group
                if not isinstance(h, dict):
                    continue
                cmd = slashes(str(next((h[k] for k in COMMANDS if h.get(k)), "")))
                mark(id_, matcher + json.dumps(h, sort_keys=True))
                owner = re.search(r"plugins/synced/[^/]+/([^/]+)/", cmd)
                name = (
                    owner[1]
                    if owner
                    else title(plugin)
                    if plugin
                    else Path(source).name
                    if APP[0]
                    else "settings.json"
                )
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
                        add("hook", node, path=script)
                        mark(id_, read(script))
                        scan_script(
                            id_, script, (root, project, Path(source).parent if not plugin else None, HOME[0])
                        )
                    elif absolute:
                        flag(id_, f"Script not found: {tilde(script)}")
                scan_code(id_, cmd, "This hook's command")
                if h.get("type") == "http" or h.get("url"):
                    risk(id_, "medium", "This hook sends the event data to an HTTP address.")
                # drops the loop that only looks for bash and the plugin's long path
                cmd = re.sub(r'^for b in .*?exec "\$b" ', "", cmd)
                cmd = re.sub(r'"?[^"\s]*/plugins/synced/[^/]+/', "", cmd).replace('"', "") if owner else cmd
                cmd = re.sub(r"; done; exit 0$", "", cmd)
                extra = ", ".join(
                    x
                    for x in (
                        "async" if h.get("async") is True else "",
                        f"timeout {h.get('timeout') or h['timeoutSec']}s"
                        if h.get("timeout") or h.get("timeoutSec")
                        else "",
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
                tool = part.strip()
                if APP[0] == "codex":  # in Codex, these Claude Code names work as synonyms
                    tool = {"Edit": "apply_patch", "Write": "apply_patch", "Agent": "spawn_agent"}.get(
                        tool, tool
                    )
                if not off and tool in TOOLS.get(APP[0], ()):
                    link(id_, add("tool", tool), "triggers")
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
        id_ = add("config", "statusLine", "Terminal status line", path, body=f"```\n{redact(cmd)}\n```")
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


MANIFESTS = {
    "": (".claude-plugin/plugin.json",),
    "codex": (".codex-plugin/plugin.json", "plugin.json", ".claude-plugin/plugin.json"),
    "copilot": (
        "plugin.json",
        ".plugin/plugin.json",
        ".github/plugin/plugin.json",
        ".claude-plugin/plugin.json",
    ),
    "cursor": (".cursor-plugin/plugin.json", "plugin.json"),
    "gemini": ("gemini-extension.json",),
}


def scan_plugin(root, fallback=None, hooked=(), key="", off=False, entry=None):
    """entry is what a marketplace says about the plugin; plugin.json completes or corrects it."""
    own = next(
        (root / m for m in MANIFESTS.get(APP[0], MANIFESTS[""]) if (root / m).is_file()),
        root / MANIFESTS[""][0],
    )
    manifest = {**(entry or {}), **read_json(own)}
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
        link(id_, add("config", f"{name}:bin", "Executables on Bash's PATH: " + ", ".join(tools)), "contains")
    monitors = root / "monitors/monitors.json"
    if monitors.exists():
        link(
            id_,
            add(
                "config",
                f"{name}:monitores",
                "Processes that run in the background during the session",
                monitors,
            ),
            "contains",
        )
    openai = (manifest.get("extensions") or {}).get("com.openai") if APP[0] == "codex" else None
    extra = manifest.get("hooks") or (openai.get("hooks") if isinstance(openai, dict) else None)
    main = root / "hooks/hooks.json"
    if APP[0] == "copilot" and (root / "hooks.json").is_file():
        main = root / "hooks.json"
    # in Codex, what the manifest declares replaces the default file; in Claude Code, it adds to it
    hooks = None if APP[0] == "codex" and extra else read_json(main).get("hooks")
    if root.name in hooked and not off:  # already counted in settings.json
        for event in hooks or {}:
            if f"hook:{event}" in nodes:
                add("hook", event, path=root / "hooks/hooks.json")
                link(id_, f"hook:{event}", "contains")
    else:
        scan_hooks(hooks, main, id_, root, off=off)
        for item in extra if isinstance(extra, list) else [extra]:
            if isinstance(item, dict):
                scan_hooks(item.get("hooks", item), own, id_, root, off=off)
            for path in listed(root, item):
                if path.is_file() and path != main:
                    scan_hooks(read_json(path).get("hooks"), path, id_, root, off=off)
    for name in (".mcp.json", "mcp.json") if APP[0] else (".mcp.json",):
        mcp = read_json(root / name)
        scan_mcp(mcp.get("mcpServers", mcp), root / name, id_)
    extra = manifest.get("mcpServers")
    for item in extra if isinstance(extra, list) else [extra]:
        if isinstance(item, dict):
            scan_mcp(item, own, id_)
        for path in listed(root, item):
            if path.suffix == ".json":
                data = read_json(path)
                scan_mcp(data.get("mcpServers", data), path, id_)
    if APP[0] in AGENTS:
        scan_toml_commands(root, "", id_, f"{title(id_)}:")
        for f in (
            *sorted(root.glob("rules/**/*.md*")),
            root / Path(str(manifest.get("contextFileName") or "GEMINI.md")).name,
        ):
            if scan_note(f"{title(id_)}:{f.name}", "Instructions that come with the plugin", f, always(f)):
                link(id_, f"memory:{named(f'{title(id_)}:{f.name}')}", "contains")
    if off:  # on disk, but not loaded. An MCP may already be here because a permission names it
        held = {t for (s, t, k) in edges if s == id_ and k == "contains" and nodes[t]["type"] == "mcp"}
        for n in (nodes[i] for i in held | set(nodes) - before):
            n["disabled"] = True
            n.pop("tokens", None)
    return id_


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
        return  # walking the whole home would be slow and would read other projects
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
    seen = set()  # with --project ~, ~/.claude/CLAUDE.md shows up twice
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
    while imports:  # @path.md inside a CLAUDE.md goes into the context along with it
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
        hub = add("memory", "Auto memory", f"{len(files)} files of this project", folder, count=len(files))
    for f in files:
        text = read(f)
        meta, body = frontmatter(text)
        index = f.name == "MEMORY.md"  # only the index goes into every session; the rest is read on demand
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
            front=redact(head(text[: len(text) - len(body)])),
        )
        bodies[id_] = body
        link(hub, id_, "contains")


def scan_references():
    """Declared synapses: a skill/agent/command/memory body that mentions another node."""
    apps = {i: set(n.get("apps") or ("claude",)) for i, n in nodes.items()}
    plain = {
        i: (n.get("called") or n["name"]) if "claude" not in apps[i] else n["name"] for i, n in nodes.items()
    }
    mcps = {}
    for id_, n in nodes.items():
        if n["type"] == "mcp":
            mcps.setdefault(plain[id_], []).append(id_)
    simple, odd = (
        {},
        {},
    )  # name -> pieces; in odd, names with spaces, dots and the like, which need a regex of their own
    for id_, n in nodes.items():
        if n["type"] in ("skill", "agent", "command"):
            # one-word names ("quick", "health") give false positives: the plugin prefix is required
            for name in {plain[id_], plain[id_].split(":")[-1]}:
                if ":" in name or "-" in name:
                    (simple if re.fullmatch(r"[\w:-]+", name) else odd).setdefault(name, []).append(id_)
    rules = {name: re.compile(rf"(?<![\w:-]){re.escape(name)}(?![\w-])") for name in odd}
    for id_, body in bodies.items():
        for server in set(re.findall(r"mcp__([A-Za-z0-9_-]+?)__", body)):
            for other in mcps.get(server, ()):
                if apps[id_] & apps[other]:
                    link(id_, other, "references")
        APP[0] = "" if "claude" in apps[id_] else min(apps[id_], default="agents")
        for tool in TOOLS.get(APP[0], ()):
            if tool in body and re.search(rf"`{tool}`|\b{tool} tool\b|\b{tool}\(", body):
                link(id_, add("tool", tool), "references")
        APP[0] = ""
        cited = set()
        for word in set(re.findall(r"[\w:-]+", body)):
            parts = word.split(":")  # "ops:deploy:x" mentions "ops:deploy"
            cited.update(":".join(parts[: n + 1]) for n in range(len(parts)))
        found = {other for name in cited & simple.keys() for other in simple[name]}
        found.update(other for name, rule in rules.items() if rule.search(body) for other in odd[name])
        for other in sorted(x for x in found if apps[id_] & apps[x]):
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
            # /name typed by the person: creates no tool_use. /clear and other built-in ones are left out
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


def app_home(app):
    """User folder of each app. When mapping a repository, there is no user."""
    var, folder = {"codex": ("CODEX_HOME", "~/.codex"), "copilot": ("COPILOT_HOME", "~/.copilot")}.get(
        app
    ) or AGENTS[app]["home"]
    if ALONE[0]:
        return Path(os.devnull) / app
    config = os.environ.get("XDG_CONFIG_HOME")
    if config and folder.startswith("~/.config/"):
        folder = os.path.join(config, folder[len("~/.config/") :])
    return Path(os.environ.get(var) or folder).expanduser()


def up_to_root(project):
    """From the project to the git repository root, which is as far up as Codex and Copilot go."""
    chain = [project, *project.parents]
    top = next((i for i, d in enumerate(chain) if (d / ".git").exists()), 0)
    return chain[: 1 if ALONE[0] else top + 1]


COPILOT_FILES = (
    "copilot-instructions.md",
    "instructions",
    "prompts",
    "agents",
    "skills",
    "hooks",
    "copilot",
    "mcp.json",
)


def scan_apps(project):
    """The other agents on this machine or in this project."""
    folders = up_to_root(project)
    copilot = any((d / ".github" / f).exists() for d in folders for f in COPILOT_FILES)
    readers = [("codex", scan_codex, any((d / ".codex").is_dir() for d in folders))]
    readers.append(("copilot", scan_copilot, copilot))
    for app, spec in AGENTS.items():
        here = any(next(d.glob(m), None) for d in folders if d != Path.home() for m in spec["marks"])
        readers.append((app, scan_agent, here))
    PRESENT.extend(app for app, _, here in readers if here or app_home(app).is_dir())
    others = discover(folders)
    PRESENT.extend(others)
    APPS.update({k: spec["name"] for k, spec in (*AGENTS.items(), *others.items())})
    SHARED.extend(k for k in PRESENT if k not in others or k in SHARES)
    base = [Path.home()] * (not ALONE[0]) + folders
    if not SHARED and any((d / ".agents/skills").is_dir() or (d / "AGENTS.md").is_file() for d in base):
        PRESENT.append("agents")
        SHARED.append("agents")
        APPS["agents"] = ".agents"
    before = HOME[0]
    try:
        APP[0] = "agents"
        for d in folders if SHARED else ():
            if ALONE[0] or d != Path.home():
                scan_bundle(watch(d / ".agents", "skills"), scope="project", only=("skill",))
        if SHARED and not ALONE[0]:
            scan_bundle(watch(Path.home() / ".agents", "skills"), scope="user", only=("skill",))
        for app, read_app, _ in readers:
            if app in PRESENT:
                APP[0], HOME[0] = app, app_home(app)
                for tool in TOOLS.get(app, ()):
                    add("tool", tool)
                read_app(HOME[0], folders)
        for app, spec in others.items():
            APP[0], HOME[0] = app, spec["root"]
            scan_agent(spec["root"], folders, spec)
        if "agents" in PRESENT:
            APP[0] = "agents"
            scan_agent(Path(os.devnull) / "agents", folders, {**ANY, "name": "coding agents in general"})
    finally:
        APP[0], HOME[0] = "", before


def watch(root, *subs):
    """Watches the folders where a new piece may appear."""
    for sub in subs:
        watched.update({root / sub, *(root / sub).glob("*/")})
    return root


def enable(n, apps):
    """Marks that a piece already read for one app also applies in others."""
    old = n.setdefault("apps", ["claude"])
    old += [a for a in apps if a not in old]


def share(app, path):
    """Marks that a file already read for one app also applies in another."""
    found = [n for n in nodes.values() if tilde(path) in n.get("paths", [])]
    for n in found:
        if n["type"] in ("skill", "agent", "command", "memory", "mcp"):
            enable(n, [app])
    return found


def scan_note(name, desc, path, fixed=True, type_="memory", **extra):
    """Another app's markdown instructions. The ones Claude Code also reads only get the app's mark."""
    text = read(path)
    if not text.strip():
        return ""
    for n in share(APP[0], path):
        n.setdefault("appTokens", {})[APP[0]] = tokens(text) if fixed else 0
        return text
    meta, body = frontmatter(text)
    size = {"tokens" if fixed else "bodyTokens": tokens(text)}
    id_ = add(
        type_,
        name,
        meta.get("description") or desc,
        path,
        hash=digest(body),
        body=redact(body),
        **size,
        **extra,
    )
    nodes[id_]["front"] = redact(head(text[: len(text) - len(body)]))
    bodies[id_] = body
    return text


def summary(cfg, keys):
    """Only the chosen keys of a settings file, and the names of the others: they may hold credentials."""
    lines = [f"- **{k}**: `{redact(json.dumps(cfg[k], ensure_ascii=False))[:300]}`" for k in keys if k in cfg]
    rest = sorted(set(cfg) - set(keys) - {"$schema"})
    return "\n".join(lines + ([f"- Other keys: {', '.join(rest)}"] if rest else [])) or None


def scan_modes(cfg, own, path, risky):
    """Permission and sandbox mode: one node that sums up what the app does without asking."""
    chosen = {k: cfg[k] for k in risky if isinstance(cfg.get(k), (str, bool))}
    if not chosen:
        return
    id_ = add("permission", "mode", "How much the app does without asking", path)
    nodes[id_]["body"] = (nodes[id_].get("body", "") + "\n" + summary(chosen, chosen)).strip()
    link(own, id_, "declares")
    for key, value in chosen.items():
        level, why = risky[key].get(value, ("", ""))
        if level:
            risk(id_, level, f"{key} = {value}: {why}", path)


def scan_rule_list(own, path, groups):
    """Permission rules grouped by decision, with the same risk signs as Claude Code's."""
    for mode, rules in groups.items():
        id_ = add("permission", mode, f"Permission rules: {mode}", path)
        n = nodes[id_]
        n["count"] = n.get("count", 0) + len(rules)
        n["body"] = (n.get("body", "") + "\n" + "\n".join(f"- `{redact(x)}`" for x in rules)).strip()
        scan_rules(id_, mode, rules)
        if own:
            link(own, id_, "declares")


def read_toml(path):
    text = read(path)
    try:
        return tomllib.loads(text)
    except tomllib.TOMLDecodeError as e:
        print(f"warning: invalid TOML in {path}: {e}", file=sys.stderr)
        return {}


def table(cfg, key):
    return cfg[key] if isinstance(cfg.get(key), dict) else {}


CODEX_KEYS = (
    "model model_provider model_reasoning_effort approval_policy sandbox_mode default_permissions web_search "
    "features project_doc_max_bytes project_doc_fallback_filenames"
).split()
CODEX_RISKS = {
    "approval_policy": {"never": ("medium", "no action asks for confirmation.")},
    "sandbox_mode": {
        "danger-full-access": (
            "high",
            "commands run without a sandbox, with access to the disk and the network.",
        )
    },
    "default_permissions": {":danger-full-access": ("high", "commands run without a sandbox.")},
}


def prefix_rules(text):
    """Codex rules (Starlark). The syntax is read as a tree, without running anything."""
    groups = {}
    try:
        tree = ast.parse(text)
    except (SyntaxError, ValueError):
        return groups
    for call in ast.walk(tree):
        if not isinstance(call, ast.Call) or getattr(call.func, "id", "") != "prefix_rule":
            continue
        try:
            values = {
                k.arg: ast.literal_eval(k.value) for k in call.keywords if k.arg in ("pattern", "decision")
            }
            words = ["|".join(w) if isinstance(w, list) else w for w in values["pattern"]]
            rule = f"Bash({' '.join(words)}:*)"
        except (ValueError, KeyError, TypeError):
            continue
        groups.setdefault(str(values.get("decision", "allow")), []).append(rule)
    return groups


def scan_codex(home, folders):
    """Formats from learn.chatgpt.com/docs, read in December 2026."""
    scopes = [(d / ".codex", "project") for d in folders if (d / ".codex").resolve() != home.resolve()]
    scopes.append((home, "user"))  # the one that wins is read first
    plugins, limit, names, no_hooks = {}, 32768, [], False
    for root, scope in scopes:
        path = root / "config.toml"
        cfg = read_toml(path)
        watched.add(root / "hooks.json")
        watch(root, "agents", "rules")
        own = None
        if path.is_file():
            own = add(
                "config",
                f"config.toml ({WHERE[scope]})",
                "Codex settings",
                path,
                body=summary(cfg, CODEX_KEYS),
            )
            scan_modes(cfg, own, path, CODEX_RISKS)
            if table(cfg, "sandbox_workspace_write").get("network_access") is True:
                risk(own, "low", "The sandbox lets commands reach the network.", path)
        scan_mcp(cfg.get("mcp_servers"), path, own=own, scope=scope)
        for hooks, source in (
            (read_json(root / "hooks.json").get("hooks"), root / "hooks.json"),
            (cfg.get("hooks"), path),
        ):
            scan_hooks(hooks, source, project=folders[0])
            for event in hooks if own and source == path and isinstance(hooks, dict) else ():
                link(own, f"hook:{named(event)}", "declares")
        for f in sorted(root.glob("rules/*.rules")):
            scan_rule_list(own, f, prefix_rules(read(f)))
        for f in sorted(root.glob("agents/*.toml")):
            scan_codex_agent(f, scope)
        plugins = {**table(cfg, "plugins"), **plugins}
        no_hooks = no_hooks or table(cfg, "features").get("hooks") is False
        limit = cfg.get("project_doc_max_bytes", limit)
        names = names or cfg.get("project_doc_fallback_filenames") or []
        for item in table(cfg, "skills").get("config") or ():
            for n in nodes.values() if isinstance(item, dict) and item.get("enabled") is False else ():
                if n["type"] == "skill" and "codex" in n.get("apps", ()):
                    where = str(Path(str(item.get("path") or "")).expanduser())
                    if (n.get("called") or n["name"]) == item.get("name") or any(
                        str(Path(p).expanduser()).startswith(where + os.sep)
                        or str(Path(p).expanduser()) == where
                        for p in n["paths"]
                        if item.get("path")
                    ):
                        n["disabled"] = True
    if not ALONE[0]:
        scan_bundle(Path("/etc/codex"), scope="managed", only=("skill",))
    scan_agents_md(home, folders, names, limit)
    for root in sorted(home.glob("plugins/cache/*/*/")):
        versions = sorted((d for d in root.glob("*/") if d.is_dir()), key=lambda d: d.stat().st_mtime)
        if versions:
            key = f"{root.name}@{root.parent.name}"
            on = table(plugins, key).get("enabled")
            scan_app_plugin(versions[-1], root.name, root.parent.name, on is False)
    for name, desc in (
        ("default", "General use, built into Codex."),
        ("worker", "Carries out implementation tasks, built into Codex."),
        ("explorer", "Explores the code, built into Codex."),
    ):
        if not ALONE[0] and f"agent:{named(name)}" not in nodes:
            add("agent", name, desc, note="app")
    silence(no_hooks)


def silence(off):
    for n in nodes.values():
        if off and n["type"] == "hook" and n.get("apps") == [APP[0]]:
            n["disabled"] = True


def scan_app_plugin(root, name, market, off):
    id_ = scan_plugin(root, name, off=off)
    source = f"Plugin from the {market} marketplace" if market else "Plugin you installed"
    risk(id_, "low", f"{source}. Its hooks, MCPs and scripts run as your user.")


def scan_codex_agent(path, scope):
    cfg = read_toml(path)
    text = str(cfg.get("developer_instructions") or "")
    name, desc = str(cfg.get("name") or path.stem), str(cfg.get("description") or "")
    shown = {
        k: cfg[k] for k in ("sandbox_mode", "model", "model_reasoning_effort") if isinstance(cfg.get(k), str)
    }
    id_ = add(
        "agent",
        claim("agent", name, scope, path),
        desc,
        path,
        scope=scope,
        called=name,
        tokens=tokens(name + desc),
        bodyTokens=tokens(text),
        hash=digest(text) if text else None,
        body=redact(text) or None,
        front="---\n" + "\n".join(f"{k}: {v}" for k, v in shown.items()) + "\n---" if shown else None,
    )
    bodies[id_] = text
    scan_mcp(cfg.get("mcp_servers"), path, own=id_)


def scan_agents_md(home, folders, names, limit):
    """Only one file counts per folder: the override, then AGENTS.md, then the extra names."""
    used, last = 0, None
    for d in (home, *reversed(folders)):
        for name in ("AGENTS.override.md", "AGENTS.md", *(map(str, names) if d != home else ())):
            text = scan_note(f"{name} ({tilde(d)})", "Instructions Codex loads in every session", d / name)
            if text.strip():
                last = d / name
                used += len(text.encode()) if d != home else 0
                break
    if last and isinstance(limit, int) and used > limit:
        for n in nodes.values():
            if tilde(last) in n.get("paths", []):
                flag(
                    n["id"],
                    f"The project instructions add up to {used} bytes. Codex reads up to {limit} and cuts the rest.",
                )


COPILOT_KEYS = (
    "model defaultPermissionMode disableAllHooks disabledSkills disabledMcpServers enabledPlugins sandbox "
    "skillDirectories ignoredSkillsLocations allowedUrls deniedUrls"
).split()
COPILOT_RISKS = {
    "defaultPermissionMode": {"allow-all": ("high", "no action asks for confirmation.")},
    "storeTokenPlaintext": {True: ("medium", "the account token stays in plain text on disk.")},
}


def scan_copilot(home, folders):
    """Formats from docs.github.com/copilot/reference, read in December 2026."""
    project, repo = folders[0], [d / ".github" for d in folders]
    off = {"skill": set(), "mcp": set(), "agent": set()}
    enabled, no_hooks = {}, False
    for path, label in (
        (project / ".github/copilot/settings.local.json", "settings.local.json"),
        (project / ".github/copilot/settings.json", "settings.json (project)"),
        (home / "settings.json", "settings.json (user)"),
    ):
        cfg = read_json(path)
        if not path.is_file():
            continue
        own = add("config", label, "GitHub Copilot settings", path, body=summary(cfg, COPILOT_KEYS))
        scan_modes(cfg, own, path, COPILOT_RISKS)
        scan_hooks(cfg.get("hooks"), path, project=project)
        for event in table(cfg, "hooks"):
            link(own, f"hook:{named(event)}", "declares")
        off["skill"] |= set(map(str, cfg.get("disabledSkills") or ()))
        off["mcp"] |= set(map(str, cfg.get("disabledMcpServers") or ()))
        off["agent"] |= set(map(str, table(cfg, "subagents").get("disabledSubagents") or ()))
        enabled = {**table(cfg, "enabledPlugins"), **enabled}
        no_hooks = no_hooks or cfg.get("disableAllHooks") is True
    for root in repo:
        scan_bundle(watch(root, "skills", "agents"), scope="project", only=("skill",))
    scan_bundle(watch(home, "skills", "agents"), scope="user", only=("skill", "agent"))
    for root in repo:
        scan_bundle(root, scope="project", only=("agent",))
    for f in sorted({*project.glob(".claude/skills/*/SKILL.md"), *project.glob(".claude/commands/*.md")}):
        share("copilot", f)  # Copilot also reads these project folders
    for f in sorted(project.glob(".claude/agents/*.md")):
        share("copilot", f)
    for path in (project / ".mcp.json", *(r / "mcp.json" for r in repo), project / ".vscode/mcp.json"):
        if path.is_file() and not (path.name == ".mcp.json" and share("copilot", path)):
            cfg = read_json(path)
            editor = path.parent.name == ".vscode"
            desc = "VS Code MCP servers" if editor else "Project MCP servers"
            name = f"{path.parent.name}/{path.name}"
            servers = cfg.get("servers" if editor else "mcpServers")
            scan_mcp(servers, path, own=add("config", name, desc, path), scope="project")
    path = home / "mcp-config.json"
    if path.is_file():
        scan_mcp(
            read_json(path).get("mcpServers"),
            path,
            own=add("config", path.name, "Your Copilot MCP servers", path),
            scope="user",
        )
    # the hooks in the project's .claude/settings.json also run in Copilot
    for f in (
        *(f for r in repo for f in sorted(r.glob("hooks/*.json"))),
        *sorted(home.glob("hooks/*.json")),
        project / ".claude/settings.json",
        project / ".claude/settings.local.json",
    ):
        cfg = read_json(f)
        if cfg.get("disableAllHooks") is not True:
            scan_hooks(cfg.get("hooks"), f, project=project)
    for root in (*repo, home):
        watch(root, "hooks", "prompts", "instructions")
        scan_note(
            f"copilot-instructions.md ({tilde(root)})",
            "Instructions Copilot loads in every session",
            root / "copilot-instructions.md",
        )
        for f in sorted(root.glob("instructions/**/*.instructions.md")):
            name = f.name.replace(".instructions.md", "")
            wide = frontmatter(read(f))[0].get("applyTo", "") in ("**", "**/*")
            scan_note(f"instructions/{name}", "Instructions for some of the files", f, fixed=wide)
        for f in sorted(root.glob("prompts/*.prompt.md")):
            name = f.name.replace(".prompt.md", "")
            scan_note(
                name,
                "Saved prompt. It works only in IDEs, not in Copilot CLI",
                f,
                False,
                "command",
                scope="project",
            )
    for d in dict.fromkeys((folders[-1], project)):
        for name in ("AGENTS.md", "CLAUDE.md", "GEMINI.md"):
            scan_note(f"{name} ({tilde(d)})", "Instructions Copilot loads in every session", d / name)
    for root in sorted(home.glob("installed-plugins/*/*/")):
        key = f"{root.name}@{root.parent.name}"
        scan_app_plugin(root, root.name, root.parent.name, enabled.get(key) is False)
    scan_approvals(home / "permissions-config.json", folders)
    for name, desc in (
        ("explore", "Explores the code, built into Copilot."),
        ("task", "Runs commands and sums up the result, built into Copilot."),
        ("general-purpose", "General use, built into Copilot."),
        ("code-review", "Reviews changes, built into Copilot."),
        ("security-review", "Reviews security, built into Copilot."),
        ("research", "Researches many sources, built into Copilot."),
        ("rubber-duck", "Challenges a plan before it runs, built into Copilot."),
    ):
        if not ALONE[0] and f"agent:{named(name)}" not in nodes:
            add("agent", name, desc, note="app")
    for n in nodes.values():
        if n.get("apps") == ["copilot"] and (n.get("called") or n["name"]) in off.get(n["type"], ()):
            n["disabled"] = True
    silence(no_hooks)


# The other agents. A new agent goes in as an item here, without code:
#   name, home     name on screen; (environment variable, user folder)
#   dirs, marks    its folders in the project; what, in the project, shows that it is used
#   layouts        where skills, agents and commands are, when not in skills/, agents/ and commands/
#   notes, own     instructions in the project and in the user folder; in each group the first file that exists wins
#   rules, top     rules inside its folders; rules elsewhere in the project or, with ~, on the machine
#   files          (settings file, key of the MCPs, key of the hooks); the key "" is the whole file
#   also           what it reads from Claude Code's folders
# Formats according to the official documentation of each one, read in December 2026.
ANY = {
    "name": "",
    "dirs": (),
    "notes": (("AGENTS.md",),),
    "own": (("AGENTS.md",),),
    "rules": ("rules/**/*.md", "rules/**/*.mdc", "steering/**/*.md"),
    "files": (
        ("mcp.json", "mcpServers", None),
        ("mcp_config.json", "mcpServers", None),
        ("mcp_settings.json", "mcpServers", None),
        ("settings/mcp.json", "mcpServers", None),
        ("settings.json", "mcpServers", "hooks"),
        ("hooks.json", None, "hooks"),
    ),
}
AGENTS = {
    "cursor": {
        "name": "Cursor",
        "home": ("", "~/.cursor"),
        "dirs": (".cursor",),
        "marks": (".cursor", ".cursorrules"),
        "notes": (("AGENTS.md",),),
        "rules": ("rules/**/*.mdc",),
        "top": (".cursorrules",),
        "files": (("mcp.json", "mcpServers", None), ("hooks.json", None, "hooks")),
        "also": ("skills/*/SKILL.md", "agents/**/*.md"),
        "plugins": "plugins/local/*/",
        "tools": "Shell Read Write Grep Delete Task",
        "agents": {"explore": "Explores the code", "browser": "Controls the browser"},
    },
    "gemini": {
        "name": "Gemini CLI",
        "home": ("", "~/.gemini"),
        "dirs": (".gemini",),
        "marks": (".gemini", "GEMINI.md"),
        "notes": (("GEMINI.md",),),
        "own": (("GEMINI.md",),),
        "files": (("settings.json", "mcpServers", "hooks"),),
        "keys": "general.defaultApprovalMode tools.sandbox tools.core context.fileName security.folderTrust.enabled",
        "risks": {
            "general.defaultApprovalMode": {"auto_edit": ("low", "file edits don't ask for confirmation.")},
            "security.folderTrust.enabled": {
                False: ("medium", "the settings of any folder apply without you trusting it.")
            },
        },
        "plugins": "extensions/*/",
        "tools": "run_shell_command read_file read_many_files write_file replace glob grep_search "
        "list_directory web_fetch google_web_search",
        "agents": {
            "codebase_investigator": "Explores the code",
            "cli_help": "Answers about Gemini CLI itself",
            "generalist": "General purpose",
            "browser_agent": "Controls the browser",
        },
    },
    "opencode": {
        "name": "OpenCode",
        "home": ("OPENCODE_CONFIG_DIR", "~/.config/opencode"),
        "dirs": (".opencode",),
        "marks": (".opencode", "opencode.json", "opencode.jsonc"),
        "layouts": ({}, {"skills": "skill", "agents": "agent", "commands": "command"}),
        "notes": (("AGENTS.md", "CLAUDE.md"),),
        "own": (("AGENTS.md", "~/.claude/CLAUDE.md"),),
        "files": (("opencode.json", "mcp", None), ("opencode.jsonc", "mcp", None)),
        "loose": True,  # the configuration also sits loose at the project root
        "keys": "model small_model share default_agent instructions",
        "also": ("skills/*/SKILL.md",),
        "code": ("plugins/*.[jt]s", "plugin/*.[jt]s"),
        "open": "With no permission rules of yours, OpenCode runs without asking.",
        "tools": "read edit glob grep bash task skill webfetch websearch",
        "agents": {
            "build": "Default agent",
            "plan": "Plans without editing",
            "general": "General purpose",
            "explore": "Explores the code",
        },
    },
    "devin": {
        "name": "Devin/Windsurf",
        "home": ("", "~/.config/devin"),
        "dirs": (".devin", ".windsurf"),
        "marks": (".devin", ".windsurf", ".windsurfrules"),
        "layouts": ({"commands": "workflows"},),
        "notes": (("AGENTS.md",), ("AGENTS.local.md",), ("AGENT.md",), ("CLAUDE.md",)),
        "own": (("~/.claude/CLAUDE.md",),),
        "rules": ("rules/*.md", "global_rules.md"),
        "top": (
            ".windsurfrules",
            ".cursor/rules/*.md*",
            "~/.devin/rules/*.md",
            "~/.devin/global_rules.md",
            "~/.codeium/windsurf/memories/global_rules.md",
        ),
        "files": (
            ("mcp_config.json", "mcpServers", None),
            ("mcp_config.local.json", "mcpServers", None),
            ("config.json", "mcpServers", "hooks"),
            ("config.local.json", "mcpServers", "hooks"),
            ("hooks.v1.json", None, ""),
        ),
        "more": (("~/.codeium/windsurf", {}),),
        "keys": "agent subagents_enabled read_config_from",
        "also": ("skills/*/SKILL.md", "commands/**/*.md"),
    },
    "cline": {
        "name": "Cline",
        "home": ("CLINE_DIR", "~/.cline"),
        "dirs": (".cline", ".clinerules"),
        "marks": (".cline", ".clinerules"),
        "layouts": ({"commands": "workflows"},),
        "notes": (("AGENTS.md",),),
        "own": (("~/.agents/AGENTS.md",),),
        "rules": ("rules/**/*.md", "rules/**/*.txt"),
        "top": (".clinerules/*.md", "~/Documents/Cline/Rules/*.md", "~/Cline/Rules/*.md"),
        "files": (("data/settings/cline_mcp_settings.json", "mcpServers", None),),
        "more": (("~/Documents/Cline", {"commands": "Workflows"}),),
        "code": ("plugins/*.[jt]s",),
        "scripts": "hooks/*",
        "user_first": True,
    },
}
TOOLS.update({k: tuple(spec.get("tools", "").split()) for k, spec in AGENTS.items()})
# Agents without a reader of their own, found by their folder. Those in SHARES also read .agents, according to the list of the skills package
SHARES = {
    "amp": "Amp",
    "augment": "Augment",
    "commandcode": "Command Code",
    "crush": "Crush",
    "factory": "Droid",
    "goose": "Goose",
    "grok": "Grok Build",
    "junie": "Junie",
    "kilocode": "Kilo Code",
    "kimi": "Kimi Code",
    "kiro": "Kiro",
    "openhands": "OpenHands",
    "pi": "Pi",
    "qoder": "Qoder",
    "qwen": "Qwen Code",
    "roo": "Roo Code",
    "rovodev": "Rovo Dev",
    "vibe": "Mistral Vibe",
    "warp": "Warp",
    "zencoder": "Zencoder",
}
NAMES_OWN = {
    "aider-desk": "AiderDesk",
    "bob": "IBM Bob",
    "codebuddy": "CodeBuddy",
    "continue": "Continue",
    "forge": "ForgeCode",
    "hermes": "Hermes Agent",
    "openclaw": "OpenClaw",
    "trae": "Trae",
    "trae-cn": "Trae CN",
}
READ_ELSEWHERE = re.compile(
    r"claude|codex|copilot|agents$|git|vscode|cursor|gemini|opencode|devin|windsurf|codeium|cline|config$|cache|local$"
)


def discover(folders):
    """Any other agent: a hidden folder with skills, subagents, rules or MCPs in the common formats."""
    places = [(d, ".*") for d in folders if d != Path.home()]
    places += [] if ALONE[0] else [(Path.home(), ".*"), (Path.home() / ".config", "*")]
    signs = (
        "skills/*/SKILL.md",
        "agents/*.md",
        "rules/*.md",
        "rules/*.mdc",
        "steering/*.md",
        "mcp.json",
        "settings/mcp.json",
    )
    found = {}
    for base, pattern in places:
        try:
            roots = [r for r in sorted(base.glob(pattern)) if any(next(r.glob(x), None) for x in signs)]
        except OSError:
            continue
        for root in roots:
            key = re.sub(r"[^a-z0-9]+", "-", root.name.lower()).strip("-")[:32]
            if not key or READ_ELSEWHERE.match(key):
                continue
            spec = found.setdefault(key, {**ANY, "root": Path(os.devnull) / key})
            spec["name"] = {**SHARES, **NAMES_OWN}.get(key) or key.capitalize()
            spec["own"] = (("AGENTS.md",), (f"{key.upper()}.md",))
            spec["notes"] = ((("AGENTS.md",),) if key in SHARES else ()) + ((f"{key.upper()}.md",),)
            if base in folders and base != Path.home():
                spec["dirs"] = (root.name,)
            else:
                spec["root"] = root
    return found


def always(path):
    """Does the rule load in every session? Each app says so in the header, with its own key."""
    meta = frontmatter(read(path))[0]
    for key, value in (("alwaysApply", "true"), ("trigger", "always_on"), ("inclusion", "always")):
        if key in meta:
            return meta[key].lower() == value
    return path.suffix != ".mdc" and not any(meta.get(k) for k in ("paths", "globs", "applyTo"))


def pick(cfg, key):
    for part in key.split("."):
        cfg = cfg.get(part) if isinstance(cfg, dict) else None
    return cfg


SAME_TOOL = {
    **dict.fromkeys(("Shell", "Exec", "shell", "bash", "run_shell_command", "ShellTool"), "Bash"),
    **dict.fromkeys(("edit", "replace"), "Edit"),
    **dict.fromkeys(("write", "write_file"), "Write"),
    **dict.fromkeys(("webfetch", "web_fetch", "Fetch"), "WebFetch"),
}


def granted(cfg):
    """Permission rules, in any of the forms the apps use, in the Claude Code format."""
    out = {}

    def put(mode, tool, arg=""):
        if mode in ("allow", "ask", "deny"):
            rule = SAME_TOOL.get(tool, tool) + (f"({arg})" if arg else "")
            out.setdefault(mode, []).append(rule)

    rules = cfg.get("permissions")
    for mode, items in rules.items() if isinstance(rules, dict) else ():
        for item in items if isinstance(items, list) else ():
            tool, _, arg = str(item).partition("(")
            put(mode, tool, arg.rstrip(")"))
    for item in rules if isinstance(rules, list) else ():
        if isinstance(item, dict):
            put(item.get("effect"), str(item.get("action")), str(item.get("resource") or "*"))
    old = cfg.get("permission")
    for tool, value in ({"*": old} if isinstance(old, str) else old if isinstance(old, dict) else {}).items():
        for arg, mode in (value if isinstance(value, dict) else {"": value}).items():
            put(mode, tool, arg)
    for key, mode in (("tools.allowed", "allow"), ("tools.exclude", "deny")):
        for item in pick(cfg, key) or ():
            tool, _, arg = str(item).partition("(")
            put(mode, tool, arg.rstrip(")") + ":*" if arg else "")
    return out


def scan_toml_commands(root, scope, plugin=None, prefix=""):
    """Gemini CLI commands: a TOML with description and prompt."""
    for f in sorted(root.glob("commands/**/*.toml")):
        cfg = read_toml(f)
        name = prefix + ":".join(f.relative_to(root / "commands").with_suffix("").parts)
        text = str(cfg.get("prompt") or "")
        id_ = add(
            "command",
            claim("command", name, scope, f) if scope else name,
            str(cfg.get("description") or ""),
            f,
            scope=scope or None,
            called=name,
            bodyTokens=tokens(text),
            hash=digest(text) if text else None,
            body=redact(text) or None,
        )
        bodies[id_] = text
        if plugin:
            link(plugin, id_, "contains")


def scan_policies(home):
    """Gemini CLI Policy Engine rules. It still ignores the project's."""
    for f in sorted(home.glob("policies/*.toml")):
        groups = {}
        rules = read_toml(f).get("rule")
        for item in rules if isinstance(rules, list) else ():
            mode = {"ask_user": "ask"}.get(str(item.get("decision")), str(item.get("decision")))
            start = item.get("commandPrefix")
            tools = item.get("toolName") or ("run_shell_command" if start else "*")
            for tool in tools if isinstance(tools, list) else [tools]:
                tool = f"mcp__{item['mcpName']}__{tool}" if item.get("mcpName") else SAME_TOOL.get(tool, tool)
                for arg in start if isinstance(start, list) else [start]:
                    groups.setdefault(mode, []).append(f"{tool}({arg}:*)" if arg else str(tool))
        scan_rule_list(None, f, groups)


def scan_code_plugins(root, patterns):
    """Plugins that are loose code: they run inside the app, as your user."""
    for f in sorted({f for g in patterns for f in root.glob(g)}):
        id_ = add("plugin", f.stem, "Code plugin that runs inside the app", f)
        scan_code(id_, read(f), f"O plugin {f.name}", f)


def scan_hook_files(root, pattern, project):
    """Hooks that are a script named after the event."""
    for f in sorted(x for x in root.glob(pattern) if x.is_file() and not x.name.startswith(".")):
        id_ = add("hook", f.stem, HOOKS.get(f.stem, ""), f)
        n = nodes[id_]
        n["count"] = n.get("count", 0) + 1
        n.setdefault("handlers", []).append({"matcher": "", "owner": f.name, "async": False, "timeout": None})
        mark(id_, read(f))
        scan_script(id_, f, (root, project))


def scan_agent_file(spec, path, scope, name, project, keys):
    """A JSON configuration: MCPs, hooks, permissions and the keys that change behavior."""
    cfg = read_json(path)
    _, mcp, hooks = keys
    own = None
    if mcp:
        wanted = spec.get("keys", "").split()
        flat = {k: pick(cfg, k) for k in wanted if pick(cfg, k) is not None}
        rest = {k: v for k, v in cfg.items() if not any(w.split(".")[0] == k for w in flat)}
        own = add(
            "config", name, f"{spec['name']} configuration", path, body=summary({**rest, **flat}, wanted)
        )
        scan_modes(flat, own, path, spec.get("risks", {}))
        scan_rule_list(own, path, granted(cfg))
        servers = table(cfg, mcp)
        inner = servers.get("servers")
        if mcp == "mcp" and isinstance(inner, dict) and "type" not in inner and "command" not in inner:
            servers = inner  # OpenCode 2
        elif mcp == "mcp":
            servers = {k: v for k, v in servers.items() if isinstance(v, dict)}
        scan_mcp(servers, path, own=own, scope=scope)
    if hooks is not None:
        events = {k: v for k, v in (table(cfg, hooks) if hooks else cfg).items() if isinstance(v, list)}
        scan_hooks(events, path, root=project if scope == "project" else path.parent, project=project)
        for event in events if own else ():
            link(own, f"hook:{named(event)}", "declares")
    return cfg


def scan_agent(home, folders, spec=None):
    """Reads an agent from its row in the table."""
    spec = spec or AGENTS[APP[0]]
    project, label = folders[0], spec["name"]
    fixed = f"Instructions that {label} loads in every session"
    roots = [
        (d / sub, "project", d)
        for d in folders
        for sub in spec["dirs"]
        if (d / sub).resolve() != home.resolve()
    ]
    roots.append((home, "user", None))
    if spec.get("user_first"):
        roots.insert(0, roots.pop())
    settings = []

    def rule(f, name):
        name = name if f"memory:{named(name)}" not in nodes else f"{name} ({tilde(f.parent)})"
        on = always(f)
        scan_note(
            name, fixed if on else "Rule that only loads when the topic or the file calls for it", f, on
        )

    for root, scope, base in roots:
        watch(root, "skills", "agents", "commands", "rules", "hooks", "workflows")
        for layout in spec.get("layouts", ({},)):
            scan_bundle(root, scope=scope, manifest=layout)
        scan_toml_commands(root, scope)
        for f in sorted({f for g in spec.get("rules", ()) for f in root.glob(g)}):
            rule(f, f.relative_to(root).as_posix())
        for keys in spec.get("files", ()):
            for path in (root / keys[0], *([base / keys[0]] if base and spec.get("loose") else ())):
                watched.add(path)
                if path.is_file():
                    name = path.relative_to(base).as_posix() if base else f"{path.name} (user)"
                    settings.append((scan_agent_file(spec, path, scope, name, project, keys), path, scope))
        scan_code_plugins(root, spec.get("code", ()))
        if spec.get("scripts"):
            scan_hook_files(root, spec["scripts"], project)
    for folder, layout in () if ALONE[0] else spec.get("more", ()):
        scan_bundle(Path(folder).expanduser(), scope="user", manifest=layout)
    for g in spec.get("top", ()):
        far = g.startswith("~/")
        for base in ([] if ALONE[0] else [Path.home()]) if far else folders:
            for f in sorted(base.glob(g[2:] if far else g)):
                if not share(APP[0], f):
                    rule(f, f.relative_to(base).as_posix())
    # instructions, with the names the configuration changes
    names = next((pick(c, "context.fileName") for c, _, _ in settings if pick(c, "context.fileName")), None)
    names = [names] if isinstance(names, str) else names if isinstance(names, list) else []
    groups = [(n,) for n in names if isinstance(n, str) and Path(n).name == n] or spec.get("notes", ())
    for d, sets in [(home, spec.get("own", ()))] * (not ALONE[0]) + [(d, groups) for d in reversed(folders)]:
        for group in sets:
            for f in (d / Path(name).expanduser() for name in group):
                if scan_note(f"{f.name} ({tilde(f.parent)})", fixed, f):
                    break
    for cfg, path, scope in settings:
        scan_agent_extras(cfg, path, scope, project)
    for g in spec.get("also", ()):
        for base in dict.fromkeys((project, *([] if ALONE[0] else [Path.home()]))):
            for f in sorted(base.glob(f".claude/{g}")):
                share(APP[0], f)
    if spec.get("plugins"):
        for root in sorted(home.glob(spec["plugins"])):
            scan_app_plugin(root, root.name, "", False)
    if APP[0] == "gemini":
        scan_policies(home)
    ruled = any(n["type"] == "permission" and n.get("apps") == [APP[0]] for n in nodes.values())
    if spec.get("open") and not ruled and not ALONE[0]:
        risk(
            add("permission", "mode", "How much the app does without asking", body=spec["open"]),
            "medium",
            spec["open"],
        )
    for name, desc in {} if ALONE[0] else spec.get("agents", {}).items():
        if f"agent:{named(name)}" not in nodes:
            add("agent", name, f"{desc}, built into {label}.", note="app")
    turn_off([cfg for cfg, _, _ in settings])


def turn_off(settings):
    """Pieces that the configuration turns off."""
    off = {"skill": set(), "agent": set(), "mcp": set()}
    for cfg in settings:
        off["skill"] |= set(map(str, pick(cfg, "skills.disabled") or ()))
        off["mcp"] |= set(map(str, pick(cfg, "mcp.excluded") or ()))
        for key in ("agents", "agent", "agents.overrides"):
            for name, item in (pick(cfg, key) or {}).items() if isinstance(pick(cfg, key), dict) else ():
                gone = isinstance(item, dict) and (
                    True in (item.get("disabled"), item.get("disable")) or item.get("enabled") is False
                )
                off["agent"] |= {name} if gone else set()
    for n in nodes.values():
        if n.get("apps") == [APP[0]] and (n.get("called") or n["name"]) in off.get(n["type"], ()):
            n["disabled"] = True
    silence(any(pick(cfg, "hooksConfig.enabled") is False for cfg in settings))


def scan_agent_extras(cfg, path, scope, project):
    """What OpenCode declares inside its configuration: instructions, agents, commands and packages."""
    if APP[0] != "opencode":
        return
    for item in cfg.get("instructions") or ():
        base = path.parent if scope == "user" else project
        far = Path(str(item)).expanduser()
        if "://" in str(item) or far.is_absolute() and scope != "user":
            continue  # a project does not choose files outside its own folder
        try:
            found = [far] if far.is_absolute() else sorted(base.glob(str(item)))[:50]
        except (ValueError, NotImplementedError):
            continue
        for f in found:
            inside = scope == "user" or project.resolve() in f.resolve().parents
            if inside and f.suffix in (".md", ".mdc", ".txt") and f.is_file():
                scan_note(
                    f"{f.name} ({tilde(f.parent)})", "Instructions listed in the OpenCode configuration", f
                )
    for key, type_, body in (
        ("agent", "agent", "prompt"),
        ("agents", "agent", "system"),
        ("command", "command", "template"),
        ("commands", "command", "template"),
    ):
        for name, item in table(cfg, key).items():
            if isinstance(item, dict) and f"{type_}:{named(name)}" not in nodes:
                text, desc = str(item.get(body) or ""), str(item.get("description") or "")
                id_ = add(
                    type_, name, desc, path, scope=scope, bodyTokens=tokens(text), body=redact(text) or None
                )
                bodies[id_] = text
    for item in (*(cfg.get("plugin") or ()), *(cfg.get("plugins") or ())):
        name = str(item[0] if isinstance(item, list) and item else item)
        if isinstance(item, (str, list)) and not name.startswith((".", "/", "~", "file:")):
            id_ = add("plugin", name, "npm package that OpenCode loads at startup", path)
            if not re.search(r"(?<!^)@\d", name):
                risk(
                    id_, "medium", f"The plugin {name} is a package with no pinned version. Pin the version."
                )


def scan_approvals(path, folders):
    """What you have approved for this project in Copilot."""
    here = {str(d) for d in folders}
    rules = []
    for place, cfg in table(read_json(path), "locations").items():
        for item in cfg.get("tool_approvals") or () if place in here and isinstance(cfg, dict) else ():
            if isinstance(item, dict):
                rules += [f"Bash({c})" for c in item.get("commandIdentifiers") or ()]
                if item.get("kind") == "mcp":
                    rules.append(
                        f"mcp__{item.get('serverName')}"
                        + (f"__{item['toolName']}" if item.get("toolName") else "")
                    )
                elif item.get("kind") != "commands":
                    rules.append(str(item.get("kind")))
    if rules:
        scan_rule_list(None, path, {"allow": rules})


def uses_claude(home, project):
    """Is Claude Code on this machine, or something of its in this project?"""
    signs = (".claude", "CLAUDE.md", ".mcp.json", ".claude-plugin")
    return (
        home.is_dir()
        or any(n["type"] != "tool" and "apps" not in n for n in nodes.values())
        or any((project / m).exists() for m in signs)
    )


def scan(home, project, usage=False, content=True, repo=()):
    """repo holds the plugins of a downloaded repository: (folder, what the marketplace says about it)."""
    APP[0] = ""
    for store in (
        nodes,
        edges,
        bodies,
        edge_days,
        watched,
        conflicts,
        endpoints,
        marks,
        PRESENT,
        SHARED,
        REAL,
    ):
        store.clear()
    for app in set(APPS) - {"codex", "copilot"}:
        del APPS[app]
    for tool in CORE_TOOLS:
        add("tool", tool)
    HOME[0] = home
    enabled, hooked, shown, off_mcp, no_hooks = {}, set(), {}, set(), False
    settings = {}
    for path, label in [
        (home / "settings.json", ("settings.json (user)", "Applies to all your projects")),
        (
            project / ".claude/settings.json",
            ("settings.json (project)", "Applies to everyone who opens this project"),
        ),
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
        settings.setdefault(path.resolve(), (path, label))  # with --project ~, two of these are the same file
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
        if root == home or apart:  # the one that wins is read first
            scan_bundle(root, scope=scope, only=only)
    for name, how in shown.items():  # skillOverrides does not apply to plugin skills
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
    for root, entry in repo:
        scan_repo_plugin(root, entry)
    for n in list(nodes.values()):
        for own in declared.get(n.get("key"), ()):
            link(own, n["id"], "declares")
    scan_files(home, project)
    default_home = Path("~/.claude").expanduser()
    state_path = Path("~/.claude.json").expanduser() if home == default_home else home / ".claude.json"
    state = read_json(state_path)
    watched.discard(state_path)  # Claude Code rewrites this file all the time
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
                    "Project MCP servers" if path.name == ".mcp.json" else "Organization MCP servers",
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
    scan_apps(project)
    claude = uses_claude(home, project) or not PRESENT
    scan_references()
    if usage:
        scan_usage(home)
    for name, desc in BUILTIN_AGENTS.items() if claude and not ALONE[0] else ():
        if "paths" not in nodes.get(f"agent:{name}", {}):  # a file of yours with the same name has priority
            add("agent", name, desc, note="app")
        elif nodes[f"agent:{name}"].get("scope"):
            clash(name, f"agent:{name}", f"agent:{name}", "app", False)
    if not claude:  # without Claude Code on this machine or in the project, its tools do not go in
        for id_ in [i for i, n in nodes.items() if n["type"] == "tool" and "apps" not in n]:
            del nodes[id_]
            for key in [k for k in edges if id_ in k[:2]]:
                del edges[key]
        for n in nodes.values():  # AGENTS.md goes in when Claude Code's memory is read
            if len(n.get("apps", ())) > 1 and "claude" in n["apps"]:
                n["apps"].remove("claude")
    settle()
    for n in nodes.values():
        if n["type"] in ("agent", "skill") and "paths" not in n and "note" not in n:
            n["note"] = "missing"
    list_files()
    repeated = same_files()
    if not content:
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
        "apps": {k: v for k, v in APPS.items() if k in PRESENT},
        "scope": {"home": tilde(home), "project": tilde(project), "usage": usage},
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


HIDDEN = {"env", "environment", "headers", "url", "args", "httpUrl", "serverUrl", "auth", "oauth"}


def public(value):
    """Settings without values that may hold credentials: env, headers, args and url keep only the names."""
    if isinstance(value, dict):
        return {
            k: (sorted(v) if isinstance(v, dict) else "[hidden]") if k in HIDDEN else public(v)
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
    places = ("/Library/Application Support/ClaudeCode", "/etc/claude-code", "C:/Program Files/ClaudeCode")
    for root in () if ALONE[0] else places:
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
                front=redact(head(text[: len(text) - len(body)])),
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
                f"{prefix}theme {f.stem}",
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


TEXT = set(".md .mdc .mdx .txt .json .yaml .yml .toml .py .sh .js .mjs .cjs .ts .rb .cmd .html .css".split())
PRIVATE = {
    ".claude.json",
    ".mcp.json",
    "settings.json",
    "settings.local.json",
    "managed-settings.json",
    "managed-mcp.json",
    "remote-settings.json",
    ".lsp.json",
    "config.toml",
    "mcp.json",
    "mcp-config.json",
    "permissions-config.json",
    "opencode.json",
    "opencode.jsonc",
    "config.json",
    "config.local.json",
    "mcp_config.json",
    "mcp_config.local.json",
    "mcp_settings.json",
    "cline_mcp_settings.json",
}  # may hold credentials: not exported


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
            if path.name in ("plugin.json", "gemini-extension.json") and "mcpServers" in read_json(path):
                continue
            text = path.read_text(encoding="utf-8", errors="replace")
            if path.suffix in (".json", ".jsonc", ".toml") and re.search(
                r"\b(?:env|environment|headers|mcp_servers|mcpServers)\b", text
            ):
                continue
            body = frontmatter(text)[1] if path.suffix == ".md" else text
            out[p] = redact(head(text[: len(text) - len(body)]) + body)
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
    (folder / "index.json").write_text(json.dumps(index, ensure_ascii=False, indent=0), encoding="utf-8")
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
    # the root folder changes for reasons unrelated to the harness: only its existence matters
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
        self.trash = home.with_name(home.name + "-trash")
        self.store = home.with_name(home.name + "-profiles.json")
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
                known.setdefault(p, (Path(p).expanduser(), "file"))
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
                    a: {x: "[hidden]" for x in b} if a in ("env", "headers") and isinstance(b, dict) else b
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
        if path.suffix in (".json", ".jsonc"):
            claude = ".claude" in path.parts or path.name == ".mcp.json"
            try:  # Claude Code does not accept comments; the other apps do
                json.loads(text if claude else uncomment(text))
            except json.JSONDecodeError as e:
                raise Refused(
                    422, f"Invalid JSON on line {e.lineno}: {e.msg}. Nothing was written."
                ) from None
        if b"\r\n" in data:  # the browser's textarea normalizes line breaks
            text = text.replace("\r\n", "\n").replace("\n", "\r\n")
        new = text.encode("utf-8")
        if new == data:
            return {"sha": sha}
        slot = self.slot()
        (slot / path.name).write_bytes(data)
        (slot / "origin.txt").write_text(f"edited: {path}\n", encoding="utf-8")
        self.write(path, new)
        return {"sha": hashlib.sha256(new).hexdigest(), "backup": tilde(slot / path.name)}

    def write(self, path, new):
        real = path.resolve()  # follows the symlink instead of replacing it with a file
        fd, tmp = tempfile.mkstemp(dir=real.parent, prefix=".harness-xray-")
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
        ):  # the project's file wins over yours; to leave the team's alone, uses the local one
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
        (slot / "origin.txt").write_text("".join(f"plugins: {p}\n" for p, _, _ in done), encoding="utf-8")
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
        data = read_store(self.store).get("profiles")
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
                {"profiles": [{"name": p["name"].strip()[:60], "on": p["on"]} for p in profiles]},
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
        (slot / "origin.txt").write_text(f"deleted: {victim}\n", encoding="utf-8")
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
            raise Refused(
                409, f"There is already something at {tilde(victim)}. The copy is at {tilde(kept)}."
            )
        victim.parent.mkdir(parents=True, exist_ok=True)
        shutil.move(str(kept), str(victim))
        del self.removed[id_]
        return {"path": tilde(victim)}


REPO = re.compile(
    r"(?:https://github\.com/)?([A-Za-z0-9][\w-]{0,38})/([\w.-]{1,100}?)(?:\.git)?/?(?:@([\w./-]{1,100}))?"
)
REPO_LIMITS = {"download": 40_000_000, "text": 60_000_000, "files": 8000}


def repo_name(spec):
    """owner/name, owner/name@ref or the GitHub address. Anything else is refused."""
    m = REPO.fullmatch(spec.strip())
    if not m or m[2] in (".", "..") or ".." in (m[3] or ""):
        raise Refused(400, "Write owner/name, owner/name@version or the repository's GitHub address.")
    return m[1], m[2], m[3] or "HEAD"


def fetch_repo(owner, name, ref):
    """Downloads the repository as an archive, only from GitHub. Nothing is cloned or run."""
    url = f"https://codeload.github.com/{owner}/{name}/tar.gz/{quote(ref)}"
    try:
        with urllib.request.urlopen(url, timeout=30) as answer:  # noqa: S310  the address is always https
            data = answer.read(REPO_LIMITS["download"] + 1)
    except urllib.error.HTTPError as e:
        if e.code == 404:
            raise Refused(
                404, "This repository or version wasn't found. Only public ones can be read."
            ) from None
        raise Refused(502, f"GitHub answered with error {e.code}.") from None
    except OSError as e:
        raise Refused(502, f"Couldn't download from GitHub: {getattr(e, 'reason', e)}.") from None
    if len(data) > REPO_LIMITS["download"]:
        raise Refused(
            413,
            "This repository is too big to map here. The limit is 40 MB compressed and 8,000 text files.",
        )
    return data


def unpack(data, root):
    """Writes only plain text files, inside root. Links and paths that leave it are skipped."""
    size = count = 0
    try:
        with tarfile.open(fileobj=io.BytesIO(data), mode="r:gz") as pack:
            for item in pack:
                size += item.size
                if size > REPO_LIMITS["text"] * 5:
                    raise Refused(
                        413,
                        "This repository is too big to map here. The limit is 40 MB compressed and 8,000 text files.",
                    )
                parts = item.name.split("/")[1:]
                odd = any(p in ("", ".", "..") or re.search(r'[\\:*?"<>|\x00-\x1f]', p) for p in parts)
                if not item.isfile() or not parts or odd or len(parts) > 15 or item.size > 500_000:
                    continue
                if Path(parts[-1]).suffix not in TEXT | {".rules"}:
                    continue
                count += 1
                if count > REPO_LIMITS["files"]:
                    raise Refused(
                        413,
                        "This repository is too big to map here. The limit is 40 MB compressed and 8,000 text files.",
                    )
                path = root.joinpath(*parts)
                path.parent.mkdir(parents=True, exist_ok=True)
                path.write_bytes(pack.extractfile(item).read())
    except (tarfile.TarError, EOFError, zlib.error, OSError) as e:
        raise Refused(422, f"Couldn't open the repository archive: {e}.") from None


def installable(root, name):
    """What you install from this repository: (plugins with their folders, plugins that live elsewhere)."""
    found, outside = {}, []
    for place in (".claude-plugin", ".agents/plugins", ".github/plugin", "."):
        market = read_json(root / place / "marketplace.json")
        base = str(table(market, "metadata").get("pluginRoot") or ".")
        for entry in market["plugins"] if isinstance(market.get("plugins"), list) else ():
            if not isinstance(entry, dict):
                continue
            source = entry.get("source")
            if isinstance(source, dict) and source.get("source") == "local":
                source = source.get("path")
            folder = next(listed(root, os.path.join(base, source)), None) if isinstance(source, str) else None
            if folder:
                found.setdefault((folder.resolve(), entry.get("name")), entry)
            elif str(entry.get("name")) not in outside:
                outside.append(str(entry.get("name")))
        if found:
            break
    manifests = {m for app in MANIFESTS.values() for m in app}
    if not found and any((root / m).is_file() for m in manifests):
        found[root, name] = {}
    if not found:  # a loose collection of skills can also be installed, by copying the folders
        skills = [f.parent.relative_to(root) for f in sorted(root.rglob("SKILL.md"))]
        skills = [d.as_posix() for d in skills if not any(p.startswith(".") for p in d.parts)][:500]
        if skills:
            found[root, name] = {"name": name, "skills": skills}
    return [(folder, entry) for (folder, _), entry in found.items()], outside


def scan_repo_plugin(root, entry):
    """The plugin enters as Claude Code's. If it only has another app's manifest, it enters as that app's."""
    has = [app for app in ("codex", "cursor", "gemini") if (root / MANIFESTS[app][0]).is_file()]
    only = has[0] if has and not (root / MANIFESTS[""][0]).is_file() else ""
    before = set(nodes)
    for app in has if only else ():
        PRESENT.extend({app} - set(PRESENT))
        APPS.setdefault(app, AGENTS[app]["name"] if app in AGENTS else "")
    APP[0] = only
    scan_plugin(root, str(entry.get("name") or root.name), entry=entry)
    APP[0] = ""
    for n in (nodes[i] for i in set(nodes) - before if has):
        if n["type"] in ("plugin", "skill", "agent", "command", "mcp"):
            n["apps"] = has if only else ["claude", *has]


def map_repo(spec, content=True):
    """Map of a public GitHub repository, without installing anything. Its text is data, never instructions."""
    owner, name, ref = repo_name(spec)
    data = fetch_repo(owner, name, ref)
    with tempfile.TemporaryDirectory(prefix="harness-xray-") as folder:
        top = Path(folder).resolve()
        root, empty = top / name, top / "empty"
        root.mkdir()
        empty.mkdir()
        unpack(data, root)
        ALONE[0] = True
        plugins, outside = installable(root, name)
        graph = scan(empty, empty if plugins else root, content=content, repo=plugins)
        used = {e[k] for e in graph["edges"] for k in ("source", "target")}
        graph["nodes"] = [n for n in graph["nodes"] if n["type"] != "tool" or n["id"] in used]
        graph["title"] = f"{owner}/{name}"
        del graph["scope"]
        graph["repo"] = {
            "name": f"{owner}/{name}",
            "ref": "" if ref == "HEAD" else ref,
            "plugins": len(plugins),
            "outside": outside[:200],
        }
        # the paths become the repository's, not the temporary folder's
        text = json.dumps(graph, ensure_ascii=False)
        for path in (tilde(root), root.as_posix(), str(root)):
            text = text.replace(json.dumps(path, ensure_ascii=False)[1:-1], f"{owner}/{name}")
    return json.loads(text)


class History:
    """The harness as it was the last time you marked the changes as seen.

    Holds only names and salted digests, in a file only you can read."""

    def __init__(self, home, project):
        self.store = home.with_name(home.name + "-history.json")
        self.place = str(project)
        data = read_store(self.store)
        self.salt = str(data.get("salt") or secrets.token_hex(16))
        self.all = table(data, "projects")
        self.old = table(self.all, self.place)
        self.now = {}

    def print(self, text):
        return hashlib.sha256((self.salt + text).encode()).hexdigest()[:16] if text else ""

    def take(self, graph):
        """Snapshot of the current scan. Use, counts and nodes without a file don't count as changes."""
        plugin = {t: s for (s, t, k) in edges if k == "contains" and s.startswith("plugin:")}
        self.now = {
            n["id"]: {
                "type": n["type"],
                "name": n["name"],
                "plugin": nodes[plugin[n["id"]]]["name"] if n["id"] in plugin and n["type"] != "hook" else "",
                "desc": self.print(n["description"]),
                "text": self.print(
                    n.get("hash") or ("" if n["type"] in ("hook", "mcp") else n.get("body", ""))
                ),
                "mark": self.print(marks.get(n["id"], "")),
                "risk": self.print(json.dumps([r["text"] for r in n.get("risks", [])])),
                "off": bool(n.get("disabled")),
                "place": self.print(n["paths"][0]) if n["type"] == "plugin" and n.get("paths") else "",
            }
            for n in graph["nodes"]
            if n.get("paths") and n["id"] != "memory:Auto memory" and not n["name"].startswith("memory/")
        }

    def news(self):
        """What changed since the kept snapshot. The first time, it only keeps it."""
        if not self.old:
            self.keep()
        before, out = table(self.old, "pieces"), []
        moved = {
            n["name"]
            for i, n in self.now.items()
            if n["type"] == "plugin" and i in before and before[i].get("place") != n["place"]
        }
        for i in {**before, **self.now}:
            old, new = before.get(i), self.now.get(i)
            how = "new" if not old else "gone" if not new else ""
            what = [] if how else [k for k in ("desc", "text", "mark", "risk", "off") if old.get(k) != new[k]]
            if how or what:
                n = new or old
                out.append(
                    {
                        "id": i,
                        "type": n["type"],
                        "name": n["name"],
                        "plugin": n["plugin"],
                        "how": how or "changed",
                        "what": what,
                        "updated": n["plugin"] in moved or n["name"] in moved,
                    }
                )
        return {"since": str(self.old.get("since") or ""), "items": out}

    def keep(self, ids=None):
        """Keeps the current snapshot, whole or only for the pieces you just changed on the map."""
        if ids is None or not self.old:
            self.old = {
                "since": datetime.now().astimezone().isoformat(timespec="seconds"),
                "pieces": dict(self.now),
            }
        else:
            for i in ids:
                if i in self.now:
                    self.old["pieces"][i] = self.now[i]
                else:
                    self.old["pieces"].pop(i, None)
        self.all[self.place] = self.old
        data = json.dumps({"salt": self.salt, "projects": self.all}, ensure_ascii=False)
        fd, tmp = tempfile.mkstemp(
            dir=self.store.parent, prefix=".harness-xray-"
        )  # created readable by the owner only
        with os.fdopen(fd, "w", encoding="utf-8") as fh:
            fh.write(data)
        os.replace(tmp, self.store)


# up to version 1.1, the trash, the profiles and the history had Portuguese names
def rename_stores(home):
    for old, new in (
        ("-lixeira", "-trash"),
        ("-perfis.json", "-profiles.json"),
        ("-historico.json", "-history.json"),
    ):
        old, new = home.with_name(home.name + old), home.with_name(home.name + new)
        if old.exists() and not new.exists():
            old.rename(new)


def serve(home, project, args):
    page = Path(__file__).resolve().with_name("harness-xray.html")
    if not page.exists():
        sys.exit(f"{page} is missing. Put harness-xray.html in the same folder as this script.")
    rename_stores(home)
    lock, changed = threading.Lock(), threading.Condition()
    live = {"version": 0, "json": b"", "sig": None}
    files, token = Files(home, args.readonly, project), secrets.token_urlsafe(24)
    history = History(home, project)
    hosts = (f"127.0.0.1:{args.port}", f"localhost:{args.port}")

    def refresh(mine=False):
        """mine: the change came from your own action on this page, so it isn't news."""
        with lock:
            graph = scan(home, project, args.usage, not args.no_content)
            before = history.now
            history.take(graph)
            if mine:
                history.keep([i for i in {**before, **history.now} if before.get(i) != history.now.get(i)])
            files.update(graph)
            graph.update(
                home=str(Path.home()),
                editor=args.editor,
                token=token,
                readonly=args.readonly,
                profiles=files.profiles(),
                news=history.news(),
            )  # local mode only
            sig = signature(home, project)
        with changed:
            live.update(
                version=live["version"] + 1, json=json.dumps(graph, ensure_ascii=False).encode(), sig=sig
            )
            changed.notify_all()
        print(f"{datetime.now():%H:%M:%S} {len(graph['nodes'])} pieces")

    def look():
        while True:
            time.sleep(1.5)
            try:
                with lock:
                    sig = signature(home, project)
                if sig != live["sig"]:
                    refresh()
            except Exception as e:  # half-saved file: tries again in the next cycle
                print(f"aviso: {e}", file=sys.stderr)

    def seen(_):
        history.keep()
        return {}

    def visit(body):
        """Maps a repository in another process, so it doesn't mix with your map."""
        spec = "/".join(repo_name(str(body["repo"]))[:2]) + "@" + repo_name(str(body["repo"]))[2]
        command = [sys.executable, str(Path(__file__).resolve()), "--repo", spec, "-o", "-"]
        try:
            done = subprocess.run(command, capture_output=True, timeout=120, encoding="utf-8")  # noqa: S603  the name has already been checked
        except subprocess.TimeoutExpired:
            raise Refused(504, "The repository took too long to download.") from None
        if done.returncode:
            raise Refused(422, (done.stderr.strip().splitlines() or ["Couldn't map it."])[-1])
        return json.loads(done.stdout)

    class Handler(BaseHTTPRequestHandler):
        def do_GET(self):
            # the Host has to be local: keeps an outside site from reading the map through DNS rebinding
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
                "/seen": seen,
                "/repo": visit,
            }.get(self.path)
            if not action:
                return self.send_error(404)

            def run():
                try:
                    body = json.loads(raw)
                    if action is visit:  # does not touch your harness nor hold the map while it downloads
                        return visit(body)
                    with lock:
                        out = action(body)
                except (ValueError, KeyError, TypeError, AttributeError):
                    raise Refused(400, "Invalid request.") from None
                refresh(mine=True)
                return out

            self.answer(run)

        def answer(self, run):
            # the token only exists in /harness.json, which another origin cannot read: without it, an outside site cannot read or write a file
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
        server = ThreadingHTTPServer(("127.0.0.1", args.port), Handler)
    except OSError as e:
        sys.exit(f"Port {args.port} is not available ({e}). Use --port with another number.")
    server.daemon_threads = True
    threading.Thread(target=look, daemon=True).start()
    url = f"http://127.0.0.1:{args.port}/"
    print(f"Live map at {url} (Ctrl+C stops it)")
    if not args.no_browser:
        webbrowser.open(url)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print()


def save_repo(args):
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8")
        sys.stderr.reconfigure(encoding="utf-8")
    try:
        text = json.dumps(map_repo(args.repo, not args.no_content), ensure_ascii=False, indent=1)
    except Refused as e:
        sys.exit(e.args[1])
    if args.output == "-":
        return print(text)
    Path(args.output).write_text(text, encoding="utf-8")
    print(f"{args.output}: map of {args.repo}")


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--home", default=os.environ.get("CLAUDE_CONFIG_DIR", "~/.claude"))
    ap.add_argument("--project", "--projeto", metavar="FOLDER", default=".")
    ap.add_argument(
        "--usage",
        "--uso",
        dest="usage",
        action="store_true",
        help="includes usage counts from the transcripts, per day",
    )
    ap.add_argument(
        "--no-content",
        "--sem-conteudo",
        dest="no_content",
        action="store_true",
        help="leaves the text of the pieces out",
    )
    ap.add_argument(
        "--files",
        "--arquivos",
        dest="files",
        action="store_true",
        help="also writes the <output>-files/ folder, with the masked text of the other files",
    )
    ap.add_argument("-o", "--output", "--saida", dest="output", metavar="FILE", default="harness.json")
    ap.add_argument("--serve", action="store_true", help="opens the live map, with watch")
    ap.add_argument("--port", "--porta", dest="port", metavar="PORT", type=int, default=4747)
    ap.add_argument(
        "--editor",
        choices=("vscode", "cursor", "windsurf"),
        default="vscode",
        help="editor used by the links in --serve mode",
    )
    ap.add_argument(
        "--no-browser",
        "--sem-navegador",
        dest="no_browser",
        action="store_true",
        help="doesn't open the browser with --serve",
    )
    ap.add_argument(
        "--read-only",
        "--somente-leitura",
        dest="readonly",
        action="store_true",
        help="with --serve, turns editing and deleting off",
    )
    ap.add_argument(
        "--repo", metavar="OWNER/NAME", help="maps a public GitHub repository, without installing it"
    )
    a = ap.parse_args()
    if a.repo:
        return save_repo(a)
    home, project = Path(a.home).expanduser(), Path(a.project).expanduser().resolve()
    if a.serve:
        return serve(home, project, a)
    graph = scan(home, project, a.usage, not a.no_content)
    Path(a.output).write_text(json.dumps(graph, ensure_ascii=False, indent=1), encoding="utf-8")
    if a.files and not a.no_content:
        write_texts(export_texts(graph), Path(a.output).with_name(Path(a.output).stem + "-files"))
    print(f"{a.output}: {len(graph['nodes'])} nodes, {len(graph['edges'])} connections")


if __name__ == "__main__":
    main()
