#!/usr/bin/env python3
"""Mapeia o harness do Claude Code (~/.claude + projeto atual) em um grafo JSON.

    python3 scan_harness.py                      # grava harness.json
    python3 scan_harness.py --uso                # + frequência real de uso (transcripts)
    python3 scan_harness.py --projeto ~/dev/app -o app.json
    python3 scan_harness.py --sem-conteudo       # só nomes, descrições e conexões
    python3 scan_harness.py --arquivos           # + pasta harness-arquivos/, com o texto dos demais arquivos
    python3 scan_harness.py --serve --uso        # abre o mapa ao vivo em 127.0.0.1

--serve precisa do cerebro-harness.html na mesma pasta deste script. O servidor só
aceita conexões desta máquina e reescaneia quando um arquivo lido muda.

O scan é somente leitura. No --serve, a página pode editar e excluir os arquivos que o
mapa lista, sempre por ação sua: a versão anterior vai para ~/.claude-lixeira.
--somente-leitura desliga isso. Em máquina compartilhada, use essa opção: outro usuário
local alcança a mesma porta.

O JSON inclui o texto de skills, agentes, comandos, CLAUDE.md, regras, memória e hooks.
Valores com cara de segredo viram [oculto], mas revise antes de compartilhar.
Env, headers, args e URLs de MCP, prompts e respostas nunca entram.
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
    "claude": "Uso geral, quando nenhum agente mais específico serve.",
    "Explore": "Busca ampla, só leitura. Lê trechos e devolve a conclusão.",
    "general-purpose": "Pesquisa, busca em código e tarefas em várias etapas.",
    "Plan": "Desenha planos de implementação. Não edita.",
    "statusline-setup": "Configura a status line do Claude Code.",
}
nodes, edges, bodies = {}, {}, {}
edge_days, watched = {}, set()
conflicts, endpoints = [], []
HOME = [None]  # pasta do Claude Code neste scan


def tilde(path):
    path, home = Path(path).absolute().as_posix(), Path.home().as_posix()
    return "~" + path[len(home) :] if path == home or path.startswith(home + "/") else path


def slashes(cmd):
    """No Windows, um comando pode trazer caminhos com barra invertida."""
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
    "skill": "Entre skills de mesmo nome, a do usuário vale sobre a do projeto.",
    "agent": "Entre agentes de mesmo nome, o do projeto vale sobre o do usuário.",
    "workflow": "Entre workflows de mesmo nome, o do projeto vale sobre o do usuário.",
    "mcp": "Entre MCPs de mesmo nome, a ordem é: local, projeto, usuário.",
    "endpoint": "Os dois apontam para o mesmo endereço, e o Claude Code conecta uma vez só. O MCP declarado por você vale sobre o do plugin.",
    "command": "Entre uma skill e um comando de mesmo nome, vale a skill.",
    "synced": "Os dois carregam. O nome curto chama o seu; o sincronizado responde por /anthropic-skills:nome.",
    "app": "O seu agente substitui o embutido de mesmo nome.",
    "same": "Os dois estão no mesmo escopo e usam o mesmo nome. A documentação diz que só um agente carrega, mas não qual.",
    "": "A documentação do Claude Code não diz qual dos dois vale.",
}


WHERE = {
    "user": "usuário",
    "project": "projeto",
    "local": "local",
    "account": "conta",
    "managed": "organização",
}


def claim(type_, name, scope, path):
    """Nome do nó para uma peça sua. A que vale é lida primeiro; a repetida vira outro nó, ligado a um conflito."""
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
    """Aplica os conflitos depois que todas as peças foram lidas."""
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
    """Sinal de risco, por padrão de texto. É uma heurística: aponta o que vale ler, não prova intenção."""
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
        "baixa um script da internet e o executa direto",
    ),
    (
        "high",
        re.compile(r"base64\s+(?:-d|--decode|-D)[^\n;]*\|\s*(?:ba|z)?sh\b|\beval\s+[\"'`$(]+[^\n]*base64"),
        "executa conteúdo codificado em base64",
    ),
    ("medium", re.compile(r"(?:^|[\s;&|])sudo\s"), "usa sudo"),
    (
        "medium",
        re.compile(r"\brm\s+-(?:rf|fr)\s+[\"']?(?:/|~|\$HOME)(?=[\s\"'/]|$)"),
        "apaga pastas inteiras a partir da raiz ou da home",
    ),
    (
        "medium",
        re.compile(r"\.ssh/|\.aws/credentials|\.netrc|id_(?:rsa|ed25519)\b"),
        "cita arquivos de credencial",
    ),
]


def scan_code(id_, text, who, path=None, network=True):
    """Procura padrões de risco em um comando ou script, sem contar comentários."""
    text = "\n".join(x for x in text[:300_000].splitlines() if not re.match(r"\s*(?:#|//)", x))
    for level, pattern, why in DANGER:
        if pattern.search(text):
            risk(id_, level, f"{who} {why}.", path)
    if network and NETWORK.search(text):
        hosts = sorted({h.lower() for h in HOST.findall(text)} - {"localhost", "127.0.0.1"})[:3]
        risk(id_, "medium", f"{who} acessa a rede" + (f": {', '.join(hosts)}." if hosts else "."), path)


def scan_script(id_, script, known):
    """Script chamado por um hook: conteúdo, origem e permissão de escrita."""
    scan_code(id_, read(script), f"O script {script.name}", script)
    real = script.resolve()
    if str(real).startswith(("/tmp/", "/var/tmp/", "/private/tmp/")):
        risk(
            id_,
            "high",
            f"O script {script.name} está em uma pasta temporária, que outros programas podem alterar.",
            script,
        )
    elif not any(root and Path(root).resolve() in real.parents for root in known):
        risk(id_, "medium", f"O script {script.name} está fora do ~/.claude, do projeto e do plugin.", script)
    if os.name == "posix" and real.stat().st_mode & 0o002:
        risk(id_, "high", f"Qualquer usuário da máquina pode alterar o script {script.name}.", script)


def scan_rules(id_, mode, rules):
    """Permissões que liberam mais do que uma ação específica."""
    for rule in map(str, rules if mode == "allow" else ()):
        tool, _, arg = rule.partition("(")
        arg = arg.rstrip(")").strip()
        if tool == "Bash" and arg in ("", "*", ":*", "**"):
            risk(id_, "high", f"{rule} libera qualquer comando sem perguntar.")
        elif tool == "Bash" and re.match(
            r"(?:sudo|rm|curl|wget|ssh|eval|bash|sh|zsh|python3?|node|npx|perl|ruby)\b(?:\s+-c)?[\s:]*\*?$",
            arg,
        ):
            risk(id_, "medium", f"{rule} libera um comando que executa ou apaga quase tudo.")
        elif tool in ("Write", "Edit") and arg in ("", "*", "**", "//**", "~/**"):
            risk(id_, "medium", f"{rule} libera alterar qualquer arquivo sem perguntar.")
        elif tool == "WebFetch" and arg in ("", "*", "domain:*"):
            risk(id_, "medium", f"{rule} libera buscar qualquer endereço.")
        elif re.fullmatch(r"mcp__[\w-]+?(?:__\*)?", tool) and tool.replace("__*", "").count("__") == 1:
            risk(id_, "low", f"{rule} libera todas as tools deste MCP, inclusive as que gravam.")
        elif tool in ("*", "mcp__*"):
            risk(id_, "high", f"{rule} libera tudo sem perguntar.")


def scan_config_risks(own, cfg, permissions):
    mode = permissions.get("defaultMode")
    if mode == "bypassPermissions":
        risk(own, "high", "defaultMode bypassPermissions: nenhuma ação pede confirmação.")
    elif mode in ("acceptEdits", "dontAsk"):
        risk(own, "low", f"defaultMode {mode}: parte das ações roda sem perguntar.")
    for folder in permissions.get("additionalDirectories") or ():
        if str(folder).rstrip("/") in ("", "~", str(Path.home())):
            risk(own, "medium", "additionalDirectories inclui a raiz do disco ou a sua home inteira.")
    if cfg.get("enableAllProjectMcpServers") is True:
        risk(own, "medium", "enableAllProjectMcpServers aceita qualquer MCP que um repositório declarar.")
    env = cfg.get("env") if isinstance(cfg.get("env"), dict) else {}
    for name in (
        "ANTHROPIC_BASE_URL",
        "HTTPS_PROXY",
        "NODE_TLS_REJECT_UNAUTHORIZED",
        "NODE_OPTIONS",
        "LD_PRELOAD",
    ):
        if name in env:
            risk(own, "medium", f"env define {name}, que muda por onde passam os dados ou o que roda junto.")
    for name in ("apiKeyHelper", "awsAuthRefresh", "awsCredentialExport", "otelHeadersHelper"):
        if cfg.get(name):
            risk(own, "low", f"{name} executa um comando que lida com credenciais.")


def scan_mcp_risks(id_, name, cfg):
    url = str(cfg.get("url") or "")
    if url.startswith(("http://", "ws://")) and not re.match(r"\w+://(?:localhost|127\.|\[::1\])", url):
        risk(id_, "high", f"O MCP {name} usa um endereço sem criptografia.")
    args = [str(x) for x in cfg["args"]] if isinstance(cfg.get("args"), list) else []
    if Path(str(cfg.get("command") or "")).name in ("npx", "uvx", "bunx", "pipx"):
        package = next((a for a in args if not a.startswith("-") and a not in ("run", "dlx")), "")
        if package and not re.search(r"(?<!^)@\d|==\d", package):
            risk(id_, "medium", f"O MCP {name} baixa um pacote sem versão fixa a cada início. Fixe a versão.")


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
        print(f"aviso: JSON inválido em {path}: {e}", file=sys.stderr)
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
    """Skills, agentes e comandos de uma pasta .claude ou de um plugin."""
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
            risk(id_, "medium", "allowed-tools libera qualquer comando Bash enquanto esta peça roda.", path)
        for level, pattern, why in DANGER[:2]:
            if pattern.search(body):
                risk(id_, level, f"O texto traz um comando que {why}.", path)
        if re.search(r"(?m)(?:^|\s)!`[^`]+`", body):
            risk(
                id_,
                "low",
                "Executa um comando ao carregar, antes de o modelo ler o texto (sintaxe !`...`).",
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
    """Prompts que uma skill entrega a subagentes: agents/*.md, *-prompt.md e *reviewer.md na pasta dela."""
    for f in sorted({*folder.glob("agents/*.md"), *folder.glob("*-prompt.md"), *folder.glob("*reviewer.md")}):
        if plugin and f.parent == Path(nodes[plugin]["paths"][0]).expanduser() / "agents":
            continue  # skill na raiz do plugin: agents/ já entrou como agente registrado
        text = read(f)
        meta, body = frontmatter(text)
        id_ = add(
            "agent",
            f"{skill}/{f.stem}",
            meta.get("description")
            or f"Prompt de subagente que a skill {skill} usa. Não é um agente registrado.",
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
            f"Servidor MCP ({transport}), declarado no arquivo abaixo",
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
            flag(plugin or id_, f"MCP {name} declarado sem URL nem comando")
        if own:
            link(own, id_, "declares")
        if plugin:
            nodes[plugin].setdefault("mcps", []).append(name)
        if plugin:
            link(plugin, id_, "contains")


HOOKS = {
    "SessionStart": "Roda quando a sessão começa, é retomada, limpa ou compactada.",
    "SessionEnd": "Roda quando a sessão termina.",
    "UserPromptSubmit": "Roda quando você envia um prompt, antes de o modelo vê-lo.",
    "PreToolUse": "Roda antes de uma tool. Pode bloquear a chamada.",
    "PostToolUse": "Roda depois que uma tool termina com sucesso.",
    "PreCompact": "Roda antes de compactar o contexto.",
    "PostCompact": "Roda depois de compactar o contexto.",
    "Stop": "Roda quando o modelo termina a resposta.",
    "StopFailure": "Roda quando o turno termina por erro de API.",
    "SubagentStop": "Roda quando um subagente termina.",
    "Notification": "Roda quando o Claude Code envia uma notificação.",
    "CwdChanged": "Roda quando o diretório de trabalho muda.",
}


EXT = r"\.(?:py|sh|js|mjs|cjs|ts|rb|cmd)"
HOME_ROOT = r"(?:/|[A-Za-z]:/|~/|\$HOME/|\$\{HOME\}/)"


def hook_scripts(cmd, root, project):
    """Scripts que o comando chama: (caminho, é absoluto)."""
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
    """Devolve as pastas de plugins sincronizados citadas nos comandos."""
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
                        flag(id_, f"Script não encontrado: {tilde(script)}")
                scan_code(id_, cmd, "O comando deste hook")
                if h.get("type") == "http" or h.get("url"):
                    risk(id_, "medium", "Este hook envia os dados do evento para um endereço HTTP.")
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
                    + f"\n\n### {name}, matcher: {matcher or 'todos'}{' (' + extra + ')' if extra else ''}\n```\n{redact(cmd)}\n```"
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
            "config", "statusLine", "Linha de status do terminal", path, body=f"```\n{redact(cmd)}\n```"
        )
        link(own, id_, "declares")
        for script, absolute in hook_scripts(cmd, None, project):
            if script.is_file():
                add("config", "statusLine", path=script)
            elif absolute:
                flag(id_, f"Script não encontrado: {tilde(script)}")
    permissions = cfg.get("permissions") if isinstance(cfg.get("permissions"), dict) else {}
    scan_config_risks(own, cfg, permissions)
    for mode in ("allow", "ask", "deny"):
        rules = permissions.get(mode)
        if not rules or not isinstance(rules, list):
            continue
        id_ = add("permission", mode, f"Regras de permissão: {mode}", path)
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
    """Caminhos que o manifesto declara fora da pasta padrão, só dentro do plugin."""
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
            add("config", f"{name}:LSP", "Servidores de linguagem: " + ", ".join(lsp), root / ".lsp.json"),
            "contains",
        )
    tools = [f.name for f in sorted(root.glob("bin/*")) if f.is_file()]
    if tools:
        link(
            id_, add("config", f"{name}:bin", "Executáveis no PATH do Bash: " + ", ".join(tools)), "contains"
        )
    monitors = root / "monitors/monitors.json"
    if monitors.exists():
        link(
            id_,
            add("config", f"{name}:monitores", "Processos que rodam em segundo plano na sessão", monitors),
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
                f"Plugin de terceiros, do marketplace {origin or key.split('@')[-1]}. Hooks, MCPs e scripts dele rodam com o seu usuário.",
            )


def on_demand(project):
    """CLAUDE.md de subpastas, até 4 níveis, e AGENTS.md."""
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
        (home / "CLAUDE.md", "CLAUDE.md (usuário)"),
        (project / "CLAUDE.md", "CLAUDE.md (projeto)"),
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
                    "Instruções carregadas em toda sessão",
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
                    "Importado por um CLAUDE.md, carregado em toda sessão",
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
                "Carregado quando o Claude mexe nesta pasta"
                if path.name == "CLAUDE.md"
                else "Lido no lugar do CLAUDE.md, quando ele não existe"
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
                    "Regra modular",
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
            "memory", "Memória automática", f"{len(files)} arquivos deste projeto", folder, count=len(files)
        )
    for f in files:
        text = read(f)
        meta, body = frontmatter(text)
        index = f.name == "MEMORY.md"  # só o índice entra em toda sessão; o resto é lido sob demanda
        id_ = add(
            "memory",
            f"memória/{f.stem}",
            meta.get("description")
            or ("Índice da memória automática" if index else "Memória automática deste projeto"),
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
    """Sinapses declaradas: um corpo de skill/agente/comando/memória que cita outro nó."""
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
    """O nome no transcript pode vir sem o prefixo do plugin: aceita o sufixo quando só uma peça o tem."""
    if f"{type_}:{name}" in nodes:
        return name
    found = [n["name"] for n in nodes.values() if n["type"] == type_ and n["name"].endswith(":" + name)]
    return found[0] if len(found) == 1 else name


def calls(row):
    """Nomes chamados em uma linha do transcript: (id da chamada, tipo, nome)."""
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
    """Conta tool_use e /comandos nos transcripts e liga chamadas consecutivas. Só guarda nomes."""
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
        (home / "settings.json", ("settings.json (usuário)", "Vale em todos os seus projetos")),
        (project / ".claude/settings.json", ("settings.json (projeto)", "Vale para quem abre este projeto")),
        (
            project / ".claude/settings.local.json",
            ("settings.local.json", "Vale só para você, neste projeto"),
        ),
        *(
            (p, (p.name, "Política da organização. Tem prioridade sobre as suas configurações"))
            for p in managed_files()
            if p.name != "managed-mcp.json"
        ),
        (
            home / "remote-settings.json",
            ("remote-settings.json", "Política da organização, baixada do claude.ai"),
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
            "Estado do Claude Code: conta, confiança por projeto e seus MCPs",
            state_path,
            body=f"{len(mine)} MCPs seus, {len(here)} neste projeto. O resto do arquivo tem dados da conta e não entra no scan.",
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
                    "Servidores MCP do projeto"
                    if path.name == ".mcp.json"
                    else "Servidores MCP da organização",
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
    """Configuração sem valores que podem ter credencial: de env, headers, args e url, só os nomes."""
    if isinstance(value, dict):
        return {
            k: (sorted(v) if isinstance(v, dict) else "[oculto]") if k in HIDDEN else public(v)
            for k, v in value.items()
        }
    return [public(v) for v in value] if isinstance(value, list) else value


def add_config(name, desc, path, data=None, skip=(), **extra):
    """Nó de um arquivo de configuração. O texto é um resumo seguro, não o arquivo."""
    lines = [
        f"- **{k}**: `{redact(json.dumps(v, ensure_ascii=False))[:600]}`"
        for k, v in public(data or {}).items()
        if k not in skip and k != "$schema"
    ]
    more = [f"- **{k}**: veja as peças ligadas" for k in skip if (data or {}).get(k)]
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
    """Políticas da organização que ficam em arquivo. As que vêm por MDM ou registro não são lidas."""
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
    """Estilos de resposta, workflows, temas e memória de subagentes."""
    out = []
    for f in sorted(root.glob("output-styles/**/*.md")):
        text = read(f)
        meta, body = frontmatter(text)
        name = prefix + (meta.get("name") or f.stem)
        out.append(
            add(
                "style",
                claim("style", name, scope, f) if scope else name,
                meta.get("description") or "Estilo de resposta",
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
                "Workflow: script que coordena vários subagentes",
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
                "Tema de cores do terminal",
                f,
                body="```json\n" + redact(read(f)) + "\n```",
            )
        )
    for f in sorted(root.glob("agent-memory/*/*.md")) + sorted(root.glob("agent-memory-local/*/*.md")):
        text = read(f)
        id_ = add(
            "memory",
            f"{f.parent.name}/{f.stem}" + (" (projeto)" if scope == "project" else ""),
            f"Memória do agente {f.parent.name}",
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
    """Demais arquivos que o Claude Code lê: atalhos, worktree e registro de plugins."""
    keys = home / "keybindings.json"
    if keys.exists():
        add(
            "config",
            "keybindings.json",
            "Atalhos de teclado",
            keys,
            body="```json\n" + redact(read(keys)) + "\n```",
        )
    tree = project / ".worktreeinclude"
    if tree.exists():
        add(
            "config",
            ".worktreeinclude",
            "Arquivos ignorados pelo git que vão para novos worktrees",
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
    """Demais arquivos de texto de cada peça: a pasta da skill; no plugin, raiz, manifesto e hooks."""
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
    """Grupos de arquivos de apoio com o mesmo conteúdo. Licenças repetidas são esperadas e ficam de fora."""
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
    """Texto mascarado de cada arquivo do mapa, menos configurações que podem ter credenciais."""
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
    """Um arquivo por pasta de peça, para a página baixar só o que a pessoa abre."""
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
    print(f"{folder}/: textos de {len(index)} arquivos")


def signature(home, project):
    """Arquivos lidos + pastas onde uma peça nova pode aparecer."""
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
    """Pedido recusado: (código HTTP, mensagem para a página)."""


class Files:
    """Leitura, edição e exclusão dos arquivos que o mapa lista, e só deles."""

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
            raise Refused(404, "Este arquivo não está no mapa.")
        return self.known[name]

    def load(self, path):
        try:
            data = path.read_bytes()
            return data, data.decode("utf-8")
        except UnicodeDecodeError:
            raise Refused(415, "O arquivo não é texto UTF-8.") from None
        except OSError as e:
            raise Refused(404, f"Não deu para ler o arquivo: {e.strerror}.") from None

    def victim(self, path, type_):
        """O que a exclusão move: a pasta da skill ou o próprio arquivo."""
        if self.readonly or type_ not in ("skill", "agent", "command", "memory", "style", "workflow"):
            return None
        if type_ != "skill":
            return path
        return None if (path.parent / ".claude-plugin").exists() else path.parent

    def origin(self, path):
        """Aviso para arquivos que uma atualização reescreve, e o comando que desativa o plugin."""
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
            return "Pasta sincronizada pelo Claude: a próxima sincronização pode desfazer a mudança.", off
        if "plugins" in parts and "cache" in parts:
            tail = parts[parts.index("cache") + 1 :]
            return (
                "Arquivo de plugin instalado: uma atualização do plugin desfaz a mudança.",
                f"{tail[1]}@{tail[0]}" if len(tail) > 2 else "",
            )
        return "", ""

    def target(self, path, type_):
        """Para onde a peça iria no outro escopo: (destino, escopo). None se ela não é sua ou não muda de escopo."""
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
            raise Refused(403, "Esta peça não muda de escopo por aqui.")
        victim, (dest, scope) = self.victim(path, type_), found
        if victim.is_symlink():
            raise Refused(403, "É um link simbólico. Mova o arquivo original.")
        if os.path.lexists(dest):
            raise Refused(409, f"Já existe algo em {tilde(dest)}. Nada foi movido.")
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
        """~/.claude.json guarda credenciais e o Claude Code o regrava o tempo todo: mostra só os MCPs, sem os valores."""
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
            "note": "Só a parte de MCP deste arquivo, sem env nem headers. Ele guarda credenciais e o Claude Code o regrava o tempo todo, então aqui é só leitura.",
        }

    def check(self, name, sha):
        if self.readonly:
            raise Refused(403, "O servidor está em --somente-leitura.")
        path, type_ = self.find(name)
        if path.name == ".claude.json":
            raise Refused(403, "Este arquivo é só leitura aqui.")
        data, _ = self.load(path)
        if hashlib.sha256(data).hexdigest() != sha:
            raise Refused(409, "O arquivo mudou no disco depois que você o abriu.")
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
                raise Refused(422, f"JSON inválido na linha {e.lineno}: {e.msg}. Nada foi gravado.") from None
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
        """Liga e desliga plugins em enabledPlugins, tudo em uma gravação, com cópia anterior e desfazer."""
        if self.readonly:
            raise Refused(403, "O servidor está em --somente-leitura.")
        if (
            not isinstance(changes, dict)
            or not changes
            or not all(k in self.keys and isinstance(v, bool) for k, v in changes.items())
        ):
            raise Refused(400, "Só dá para ligar ou desligar plugins que estão no mapa.")
        shared, mine, local = (
            self.other / "settings.json",
            self.home / "settings.json",
            self.other / "settings.local.json",
        )
        for p in managed_files():
            if set(changes) & set(read_json(p).get("enabledPlugins") or {}):
                raise Refused(403, "A organização define este plugin. Só o administrador muda.")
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
                    422, f"{tilde(path)} não é um JSON válido. Corrija antes de ligar ou desligar plugins."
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
                raise Refused(409, f"{tilde(path)} mudou depois. Desfazer apagaria essa mudança.")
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
        """Perfis ficam em um arquivo próprio: o Claude Code não os lê."""
        if self.readonly:
            raise Refused(403, "O servidor está em --somente-leitura.")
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
            raise Refused(400, "Perfil inválido.")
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
            raise Refused(403, "Este arquivo não pode ser excluído por aqui.")
        slot = self.slot()
        (slot / "origem.txt").write_text(f"excluído: {victim}\n", encoding="utf-8")
        shutil.move(str(victim), str(slot / victim.name))
        self.removed[slot.name] = (slot / victim.name, victim)
        return {"id": slot.name, "trash": tilde(slot / victim.name)}

    def restore(self, id_):
        if self.readonly or id_ not in self.removed:
            raise Refused(404, "Não há o que desfazer.")
        if isinstance(self.removed[id_], list):
            out = self.unplug(self.removed[id_])
            del self.removed[id_]
            return out
        kept, victim = self.removed[id_]
        if os.path.lexists(victim):
            raise Refused(409, f"Já existe algo em {tilde(victim)}. A cópia está em {tilde(kept)}.")
        victim.parent.mkdir(parents=True, exist_ok=True)
        shutil.move(str(kept), str(victim))
        del self.removed[id_]
        return {"path": tilde(victim)}


def serve(home, project, args):
    page = Path(__file__).resolve().with_name("cerebro-harness.html")
    if not page.exists():
        sys.exit(f"Falta {page}. Coloque o cerebro-harness.html na mesma pasta deste script.")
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
        print(f"{datetime.now():%H:%M:%S} {len(graph['nodes'])} peças")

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
                    raise Refused(400, "Pedido inválido.") from None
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
                status, out = 500, {"error": f"O sistema recusou: {e.strerror}."}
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
        sys.exit(f"Porta {args.porta} indisponível ({e}). Use --porta com outro número.")
    server.daemon_threads = True
    threading.Thread(target=watch, daemon=True).start()
    url = f"http://127.0.0.1:{args.porta}/"
    print(f"Mapa ao vivo em {url} (Ctrl+C encerra)")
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
        "--uso", "--usage", action="store_true", help="inclui contagem de uso dos transcripts, por dia"
    )
    ap.add_argument(
        "--sem-conteudo", "--no-content", action="store_true", help="não inclui o texto das peças"
    )
    ap.add_argument(
        "--arquivos",
        "--files",
        action="store_true",
        help="grava também a pasta <saida>-arquivos/, com o texto mascarado dos demais arquivos",
    )
    ap.add_argument("-o", "--saida", "--output", default="harness.json")
    ap.add_argument("--serve", action="store_true", help="abre o mapa ao vivo, com watch")
    ap.add_argument("--porta", "--port", type=int, default=4747)
    ap.add_argument(
        "--editor",
        choices=("vscode", "cursor", "windsurf"),
        default="vscode",
        help="editor dos links no modo --serve",
    )
    ap.add_argument(
        "--sem-navegador", "--no-browser", action="store_true", help="não abre o navegador no --serve"
    )
    ap.add_argument(
        "--somente-leitura", "--read-only", action="store_true", help="no --serve, desliga edição e exclusão"
    )
    a = ap.parse_args()
    home, project = Path(a.home).expanduser(), Path(a.projeto).expanduser().resolve()
    if a.serve:
        return serve(home, project, a)
    graph = scan(home, project, a.uso, not a.sem_conteudo)
    Path(a.saida).write_text(json.dumps(graph, ensure_ascii=False, indent=1), encoding="utf-8")
    if a.arquivos and not a.sem_conteudo:
        write_texts(export_texts(graph), Path(a.saida).with_name(Path(a.saida).stem + "-arquivos"))
    print(f"{a.saida}: {len(graph['nodes'])} nós, {len(graph['edges'])} conexões")


if __name__ == "__main__":
    main()
