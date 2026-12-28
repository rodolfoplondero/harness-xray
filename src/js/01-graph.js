/* ---- Graph + layout ---- */
const LOCAL = /^(localhost|127\.0\.0\.1)$/.test(location.hostname);
let tab = 'summary',
  look = null,
  mark = null,
  kind = '',
  period = 0,
  base = null,
  live = false,
  raw0 = null;
let G = { nodes: [], edges: [], by: [], count: {} },
  byId = new Map(),
  W = 1,
  H = 1,
  scale = 1,
  sel = null,
  lobeSel = null,
  hits = null,
  session = null;
const dated = o => {
  if (!o || typeof o !== 'object') return null;
  const l = Object.entries(o).filter(([d]) => /^\d{4}-\d\d-\d\d$/.test(d));
  return l.length ? Object.fromEntries(l) : null;
}; // the date becomes HTML: only the right format gets through
// notes of a scan made up to version 1.7
const OLD_NOTE = {
  arquivo: 'file',
  memoria: 'memory',
  nativa: 'native',
  remoto: 'remote',
  subagente: 'subagent',
  sumido: 'missing',
};
const clean = raw => {
  if (!raw || !Array.isArray(raw.nodes) || !raw.nodes.length) throw Error('The JSON has no "nodes" list.');
  learnApps(raw);
  const seen = new Set(),
    num = v => (Number.isFinite(+v) ? +v : 0),
    arr = v => (Array.isArray(v) ? v : []),
    nodes = [];
  for (const n of raw.nodes) {
    const t = String(n?.type);
    if (!lobeOf[t] || n.id == null || n.id === 'core' || seen.has(String(n.id))) continue;
    seen.add(String(n.id));
    nodes.push({
      id: String(n.id),
      type: t,
      // instructions read by several apps do not carry the name of just one
      name: String((n.type === 'memory' && arr(n.apps).length > 1 && n.called) || (n.name ?? n.id)),
      description: String(n.description ?? ''),
      body: String(n.body ?? ''),
      front: String(n.front ?? ''),
      note: OLD_NOTE[n.note] ?? String(n.note ?? ''),
      off: n.disabled === true,
      key: String(n.key ?? ''),
      vis: String(n.visibility ?? ''),
      hid: n.shadowed === true,
      manual: n.manual === true,
      risks: arr(n.risks)
        .filter(x => x && x.text)
        .map(x => ({
          level: /^(high|medium|low)$/.test(x.level) ? x.level : 'low',
          text: String(x.text),
          path: String(x.path ?? ''),
        })),
      scope: String(n.scope ?? ''),
      called: String(n.called ?? n.name ?? n.id),
      apps: arr(n.apps).filter(k => Object.hasOwn(APP, k)).length
        ? arr(n.apps).filter(k => Object.hasOwn(APP, k))
        : ['claude'],
      appTokens: Object.fromEntries(
        Object.keys(APP).flatMap(k => (n.appTokens?.[k] >= 0 ? [[k, num(n.appTokens[k])]] : [])),
      ),
      paths: (Array.isArray(n.paths) ? n.paths : []).map(String),
      files: arr(n.files).map(String),
      uses: num(n.uses),
      tokens: num(n.tokens),
      count: num(n.count),
      hash: String(n.hash ?? ''),
      issues: arr(n.issues).map(String),
      mcps: arr(n.mcps).map(String),
      days: dated(n.days),
      handlers: arr(n.handlers)
        .filter(h => h && typeof h === 'object')
        .map(h => ({
          matcher: String(h.matcher ?? ''),
          owner: String(h.owner ?? ''),
          async: h.async === true,
        })),
    });
  }
  if (!nodes.length) throw Error('No node of a known type.');
  const edges = (Array.isArray(raw.edges) ? raw.edges : [])
    .filter(e => e && seen.has(String(e.source)) && seen.has(String(e.target)))
    .map(e => ({
      source: String(e.source),
      target: String(e.target),
      kind: KIND[e.kind] ? e.kind : 'references',
      weight: num(e.weight) || 1,
      days: dated(e.days),
    }));
  const clash = Array.isArray(raw.conflicts)
    ? raw.conflicts
        .filter(x => x && Array.isArray(x.nodes) && x.nodes.length && x.nodes.every(i => seen.has(String(i))))
        .map(x => ({
          name: String(x.name ?? ''),
          ids: x.nodes.map(String),
          win: String(x.winner ?? ''),
          rule: String(x.rule ?? ''),
          kind: String(x.kind ?? ''),
        }))
    : null;
  return {
    clash,
    audit: raw.audit === true,
    readonly: raw.readonly === true,
    profiles: arr(raw.profiles)
      .filter(p => p && Array.isArray(p.on))
      .map(p => ({ name: String(p.name), on: p.on.map(String) })),
    same: arr(raw.sameFiles)
      .filter(Array.isArray)
      .map(g => g.map(String)),
    title: String(raw.title || 'imported'),
    repo:
      raw.repo && typeof raw.repo === 'object'
        ? {
            name: String(raw.repo.name),
            ref: String(raw.repo.ref ?? ''),
            plugins: num(raw.repo.plugins),
            outside: arr(raw.repo.outside).map(String),
          }
        : null,
    news: Array.isArray(raw.news?.items)
      ? {
          since: String(raw.news.since ?? ''),
          items: raw.news.items
            .filter(x => x && TYPE[x.type])
            .map(x => ({
              id: String(x.id),
              type: x.type,
              name: String(x.name),
              plugin: String(x.plugin ?? ''),
              how: String(x.how),
              what: arr(x.what).filter(k => Object.hasOwn(PART, k)),
              updated: x.updated === true,
            })),
        }
      : null,
    at: String(raw.generatedAt || ''),
    home: String(raw.home || ''),
    token: String(raw.token || ''),
    editor: /^(vscode|cursor|windsurf)$/.test(raw.editor) ? raw.editor : '',
    nodes,
    edges,
  };
};

const spots = (path, n) => {
  // Lloyd: n points spread evenly inside the lobe
  const pts = [],
    tags = [LOBES.thalamus, LOBES.callosum].map(l => [...l.at, l.what.length * 5]);
  c.save();
  c.setTransform(1, 0, 0, 1, 0, 0);
  for (let x = 40; x < 960; x += 8)
    for (let y = 10; y < 810; y += 8)
      if (
        c.isPointInPath(path, x, y) &&
        Math.hypot(x - CORE[0], y - CORE[1]) > 36 &&
        !tags.some(t => Math.abs(x - t[0]) < t[2] && Math.abs(y - t[1] + 6) < 16)
      )
        pts.push([x, y]);
  c.restore();
  let k = Array.from({ length: n }, (_, i) =>
    pts[Math.floor(((i + 0.5) * pts.length) / n) % pts.length].slice(),
  );
  for (let r = 0; r < 14; r++) {
    const a = k.map(() => [0, 0, 0]);
    for (const q of pts) {
      let m = 0,
        d = 1e9;
      for (let i = 0; i < k.length; i++) {
        const e = (k[i][0] - q[0]) ** 2 + (k[i][1] - q[1]) ** 2;
        if (e < d) ((d = e), (m = i));
      }
      a[m][0] += q[0];
      a[m][1] += q[1];
      a[m][2]++;
    }
    k = k.map((o, i) => (a[i][2] ? [a[i][0] / a[i][2], a[i][1] / a[i][2]] : o));
  }
  return k;
};
const short = n => {
  const name = (app ? n.plain : n.name).split(':').pop();
  return n.type === 'agent' ? name.split('/').pop() : name;
};
// gives each piece of ns, all from area k, one of the free points
const settle = (k, ns, free) => {
  const todo = new Set(ns);
  const take = (x, y) => {
    let m = 0,
      d = 1e9;
    free.forEach((p, i) => {
      const e = (p[0] - x) ** 2 + (p[1] - y) ** 2;
      if (e < d) ((d = e), (m = i));
    });
    return free.splice(m, 1)[0];
  };
  // the pieces of a plugin take a contiguous region in each area
  if (k !== 'callosum')
    for (const kids of G.nodes
      .filter(n => n.type === 'plugin')
      .map(h =>
        h.links
          .filter(
            e =>
              e.kind === 'contains' &&
              e.a === h &&
              e.b.type !== 'plugin' &&
              lobeOf[e.b.type] === k &&
              todo.has(e.b),
          )
          .map(e => e.b),
      )
      .sort((a, b) => b.length - a.length)) {
      const mine = kids.filter(n => todo.has(n));
      if (!mine.length) continue;
      const s = free.reduce((a, b) => (b[0] + b[1] * 0.35 < a[0] + a[1] * 0.35 ? b : a)).slice();
      for (const x of mine) {
        [x.hx, x.hy] = take(s[0], s[1]);
        todo.delete(x);
      }
    }
  // the plugin sits in the corpus callosum, at the average height of its pieces
  else {
    const mid = h => {
        const l = h.near.filter(n => lobeOf[n.type] !== 'callosum' && inReach(n) === inReach(h));
        return l.length ? l.reduce((t, n) => t + n.hx, 0) / l.length : 500;
      },
      hs = ns.map(h => [mid(h), h]).sort((a, b) => a[0] - b[0]);
    free.sort((a, b) => a[0] - b[0]);
    hs.forEach(([, h], i) => {
      [h.hx, h.hy] = free[i];
      todo.delete(h);
    });
  }
  for (const n of [...todo].sort((a, b) => b.links.length - a.links.length)) [n.hx, n.hy] = take(...CORE);
};
// where each piece rests: the ones in the chosen scope share the whole area
const arrange = () => {
  layAreas(G.nodes.filter(inReach));
  [byId.get('core').hx, byId.get('core').hy] = CORE;
  for (const k of [...Object.keys(LOBES).filter(k => k !== 'callosum'), 'callosum']) {
    const ns = G.nodes.filter(n => lobeOf[n.type] === k),
      here = ns.filter(inReach),
      rest = ns.filter(n => !inReach(n));
    if (here.length) settle(k, here, spots(PATH[k][0], here.length));
    if (!rest.length) continue;
    // a hidden piece can still show through a selection: it takes a point away from the visible ones
    const free = spots(PATH[k][0], ns.length);
    for (const n of here) {
      const far = free.map(([x, y]) => (x - n.hx) ** 2 + (y - n.hy) ** 2);
      free.splice(far.indexOf(Math.min(...far)), 1);
    }
    settle(k, rest, free);
  }
};
const build = (raw, keep) => {
  if (raw.repo && !keep) tab = 'summary';
  if (raw.repo && raw0 && !raw0.repo) mine0 = raw0;
  if (!raw.repo) mine0 = null;
  const g = narrowTo(clean(raw)),
    old = keep ? byId : null,
    was = sel?.id;
  setReach(g, raw);
  G = g;
  raw0 = raw;
  sel = hits = mark = look = null;
  if (!keep) {
    lobeSel = null;
    kind = '';
    period = 0;
    $('q').value = '';
  }
  G.nodes.unshift({
    id: 'core',
    type: 'core',
    name: 'Model',
    called: 'Model',
    plain: 'Model',
    apps: G.apps,
    from: [],
    description: 'Decides on each turn which skill, tool, connector or agent to call.',
    body: '',
    front: '',
    note: '',
    paths: [],
    files: [],
    uses: 0,
    tokens: 0,
    count: 0,
    hash: '',
    issues: [],
    mcps: [],
    handlers: [],
    risks: [],
  });
  byId = new Map(
    G.nodes.map(n => [n.id, Object.assign(n, { links: [], near: [], vx: 0, vy: 0, dim: 1, la: 0 })]),
  );
  const child = new Set(G.edges.filter(e => e.kind === 'contains').map(e => e.target));
  for (const n of G.nodes)
    if (n.type !== 'core' && !child.has(n.id))
      G.edges.push({ source: 'core', target: n.id, kind: 'core', weight: 1 });
  for (const e of G.edges) {
    e.a = byId.get(e.source);
    e.b = byId.get(e.target);
    e.a.links.push(e);
    if (e.a !== e.b) {
      e.b.links.push(e);
      if (e.kind !== 'core' && !e.a.off && !e.b.off) {
        e.a.near.push(e.b);
        e.b.near.push(e.a);
      }
    }
  }
  arrange();
  for (const n of G.nodes) {
    const o = old?.get(n.id);
    n.x = o?.x ?? n.hx;
    n.y = o?.y ?? n.hy;
    if (o) {
      n.r = o.r;
      n.la = o.la;
    }
    n.label = short(n);
    n.icon = iconOf(n);
    n.lobe = lobeOf[n.type];
    n.all = n.uses;
    n.hay = [n.name, n.description, TYPE[n.type], n.paths.join(' '), n.body].join('\n').toLowerCase();
  }
  for (const e of G.edges) e.all = e.weight;
  G.dated = G.nodes.some(n => n.days);
  G.first = G.dated ? G.nodes.flatMap(n => Object.keys(n.days || {})).reduce((a, b) => (b < a ? b : a)) : '';
  G.used = G.app === 'claude' && G.main.some(n => n.all);
  G.owner = new Map();
  for (const n of G.nodes) for (const p of [...n.paths, ...n.files]) if (!G.owner.has(p)) G.owner.set(p, n);
  G.dup = dups();
  usage(!old);
  const tk = G.main.reduce((t, n) => t + n.tokens, 0);
  $('sub').textContent =
    `${G.title}: ${G.nodes.length - 1} pieces, ${G.edges.filter(e => e.kind !== 'core' && e.kind !== 'contains' && connects(e)).length} ${T('connections')}` +
    (tk
      ? `, about ${tk.toLocaleString('en-US')} fixed tokens in every session${G.apps.length > 1 ? ` ${T('for', 'app')} ${APP[G.app]}` : ''}`
      : '');
  if (keep && was) sel = byId.get(was) || null;
  bar();
  focus();
  if (!keep) {
    fit(1);
    flow();
    return panel();
  }
  // live update: keeps the scroll position, what was open and the field being edited
  const side = $('side'),
    y = side.scrollTop,
    open = [...side.querySelectorAll('details[open]>summary')].map(x => x.textContent.replace(/\d+/g, '')),
    f = side.contains(document.activeElement) && document.activeElement.id,
    at = f && document.activeElement.selectionStart;
  panel();
  for (const x of side.querySelectorAll('details>summary'))
    if (open.includes(x.textContent.replace(/\d+/g, ''))) x.parentNode.open = true;
  side.scrollTop = y;
  if (f && $(f)) {
    $(f).focus();
    if (at != null) $(f).setSelectionRange?.(at, at);
  }
};
const since = () => {
  if (!period) return '';
  const d = new Date(G.at || Date.now());
  d.setDate(d.getDate() - period + 1);
  return [d.getFullYear(), d.getMonth() + 1, d.getDate()].map(x => String(x).padStart(2, '0')).join('-');
};
const usage = now => {
  // recomputes use and size for the chosen period
  const s = since(),
    sum = o => Object.entries(o || {}).reduce((t, [d, n]) => (d >= s ? t + (+n || 0) : t), 0);
  for (const n of G.nodes) n.uses = s ? sum(n.days) : n.all;
  for (const e of G.edges) e.weight = s && e.kind === 'usage' ? sum(e.days) : e.all;
  const top = {};
  for (const n of G.nodes) top[n.type] = Math.max(1, top[n.type] || 0, n.uses);
  G.top = top; // scale per type: otherwise Bash flattens every skill
  for (const n of G.nodes) {
    const m = top[n.type];
    n.R =
      n.type === 'core'
        ? 24
        : n.type === 'plugin'
          ? 9
          : G.used
            ? 4 + 13 * Math.sqrt(n.uses / m)
            : Math.min(13, 5 + 1.8 * Math.sqrt(Math.max(0, n.links.length - 1)));
    if (now || !n.r) n.r = n.R;
  }
  G.by = [...G.nodes].sort((a, b) => b.R - a.R);
  board();
  wake();
};
const inKind = e => e.weight > 0 && (!kind || e.kind === kind);
// what is disabled stays on the map, in gray, and connects to nothing
const connects = e => !e.a.off && !e.b.off;
const shown = e => inKind(e) && connects(e);
