/* ---- Structure: broken or circular delegation, orphan piece and a reviewer that writes. These are heuristics over the text ---- */
const listOf = value => (value || '').match(/[\w:*-]+(?:\([^)]*\))?/g) || [];
const CANWRITE = /^(\*|all|write|edit|multiedit|notebookedit|create|apply_patch|write_file|replace)$/i;
const REVIEWER = /review|revis|audit|critique/i;
// can it change files? In Codex the sandbox decides; elsewhere, the tool list, and without a list the agent inherits all of them
const writes = n => {
  const f = fields(n.front),
    banned = listOf(f.disallowedTools);
  if (!n.apps.includes('claude') && n.apps.includes('codex')) return f.sandbox_mode !== 'read-only';
  if (f.readonly === 'true') return false;
  if (f.permissionMode === 'plan' || ['Write', 'Edit'].every(t => banned.includes(t))) return false;
  return !f.tools || listOf(f.tools).some(t => CANWRITE.test(t));
};
const SAMPLE = /^(name|type|skill|agent|skill-name|agent-name|your-.*|my-.*|example.*|nome|x+)$/i;
// what a piece says it will call: [type or empty, name]
const targets = n => {
  const f = fields(n.front),
    out = [
      ...listOf(f.skills).map(x => ['skill', x]),
      ...(f.agent ? [['agent', f.agent]] : []),
      ...[...(f.tools || '').matchAll(/\bAgent\(([^)]*)\)/g)].flatMap(m =>
        listOf(m[1]).map(x => ['agent', x]),
      ),
      ...[...n.body.matchAll(/\bsubagent_type["']?\s*[:=]\s*["']([\w:-]+)["']/g)].map(m => ['agent', m[1]]),
      ...[...n.body.matchAll(/\bSkill\(\s*(?:skill\s*[:=]\s*)?["']([\w:-]+)["']/g)].map(m => ['skill', m[1]]),
      ...[...n.body.matchAll(/[`"'/*]([\w-]+:[\w-]+)(?=[`"'*\s])/g)].map(m => ['', m[1]]),
    ];
  return [...new Map(out.map(x => [x.join(), x])).values()].filter(
    ([, name]) => !SAMPLE.test(name.split(':').pop()),
  );
};
// a real call, not just a mention: an action verb before the name, in the same sentence
const ORDER =
  '\\b(?:use|using|invoke|call|dispatch|launch|spawn|run|delegate|sub-skill|chame|invoque|acione|delegue|dispare)\\b[^.\\n]{0,60}';
const delegates = e =>
  quotes(e.a, e.b).some(q =>
    q.text
      .split('\n')
      .some(l => new RegExp(ORDER + q.rule, 'i').test(l) && !/\b(not|never|instead|não|nunca)\b/i.test(l)),
  );
// the shortest path back to the piece itself
const loops = next => {
  const out = new Map();
  for (const start of next.keys()) {
    const from = new Map(),
      queue = [start];
    for (const n of queue)
      for (const o of next.get(n) || []) {
        if (o === start) {
          const way = [n];
          while (way[0] !== start) way.unshift(from.get(way[0]));
          const id = way
            .map(x => x.id)
            .sort()
            .join();
          if (!out.has(id)) out.set(id, way);
          queue.length = 0;
          break;
        }
        if (!from.has(o)) {
          from.set(o, n);
          queue.push(o);
        }
      }
  }
  return [...out.values()];
};
const structure = () => {
  if (G.struct) return G.struct;
  const N = G.main.filter(n => SHEET.test(n.type) && !n.off && n.note !== 'app' && n.note !== 'missing'),
    all = G.main.filter(n => SHEET.test(n.type)),
    names = new Map(),
    plugins = new Set(G.main.filter(n => n.type === 'plugin').map(n => n.plain));
  for (const n of all)
    for (const name of [n.plain, n.plain.split(':').pop()])
      (names.get(name) || names.set(name, []).get(name)).push(n);
  const broken = [];
  for (const n of N)
    for (const [type, name] of targets(n)) {
      if (!type && !plugins.has(name.split(':')[0])) continue;
      const found = (names.get(name) || []).filter(o => !type || o.type === type);
      if (!found.length)
        broken.push([n, name, `${n.name} ${T('calls', 'verb')} ${name}, which isn't on the map.`]);
      else if (found.every(o => o.off))
        broken.push([n, name, `${n.name} ${T('calls', 'verb')} ${name}, which is turned off.`]);
    }
  const next = new Map();
  for (const e of G.edges)
    if (e.kind === 'references' && N.includes(e.a) && N.includes(e.b) && delegates(e))
      (next.get(e.a) || next.set(e.a, []).get(e.a)).push(e.b);
  const cites = n =>
      n.links.some(
        e => e.kind === 'references' && e.b === n && (SHEET.test(e.a.type) || e.a.type === 'memory'),
      ),
    own = N.filter(n => n.type === 'skill' && !NOTED.test(n.note)),
    locked = own.filter(n => n.manual && fields(n.front)['user-invocable'] === 'false'),
    orphan = own.filter(
      n => !locked.includes(n) && !cites(n) && !n.all && (n.manual ? G.used : !n.description || silent(n)),
    ),
    reviewer = N.filter(
      n =>
        n.type === 'agent' &&
        !n.note &&
        (REVIEWER.test(n.plain.split(/[:/]/).pop()) ||
          /^(reviews?|audits?|revisa|audita)\b/i.test(n.description)) &&
        writes(n),
    );
  return (G.struct = { broken, loops: loops(next), locked, orphan, reviewer });
};
// the same lists, only with what touches the chosen scope
const cracks = () =>
  Object.fromEntries(
    Object.entries(structure()).map(([k, l]) => [k, l.filter(x => touches([x].flat().filter(n => n.id)))]),
  );
const faults = () => Object.values(cracks()).flat().length;
const structTab = () => {
  const s = cracks(),
    out = [];
  if (s.broken.length)
    out.push(
      item(
        `Broken delegation (${s.broken.length})`,
        "The piece says to call another one that doesn't exist or is turned off.",
        [...new Set(s.broken.map(x => x[0]))],
        `<ul>${s.broken.map(x => `<li>${esc(x[2])}</li>`).join('')}</ul>`,
        having('broken'),
      ),
    );
  if (s.locked.length)
    out.push(
      item(
        `Nobody can call it (${s.locked.length})`,
        "The model can't call the skill, and you don't see it either.",
        s.locked,
        '',
        having('locked'),
      ),
    );
  if (s.loops.length)
    out.push(
      item(
        `Circular delegation (${s.loops.length})`,
        'One calls the next and the path comes back to the start. Check that something makes it stop.',
        [...new Set(s.loops.flat())],
        `<ul>${s.loops.map(l => `<li>${[...l, l[0]].map(n => esc(n.label)).join(' → ')}</li>`).join('')}</ul>`,
        having('loop'),
      ),
    );
  if (s.reviewer.length)
    out.push(
      item(
        `Reviewer that can write (${s.reviewer.length})`,
        "A reviewer doesn't need to change files. Limit its tools to reading.",
        s.reviewer,
        '',
        having('reviewer'),
      ),
    );
  if (s.orphan.length)
    out.push(
      item(
        `Orphan skill (${s.orphan.length})`,
        "No piece mentions it, there is no recorded use, and its description doesn't say when it steps in.",
        s.orphan,
        '',
        having('orphan'),
      ),
    );
  return `<div class="det">${out.join('') || '<p><b>No structure errors found.</b></p>'}<p class="meta">The analysis reads the pieces and looks for names and verbs. It is a heuristic: check before you change anything. It doesn't count towards the score.</p></div>`;
};
