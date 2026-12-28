/* ---- Diagnosis ---- */
// a long list shows its first pieces; the rest is one tap away
const chips = l => {
  const row = list => `<div class="chips">${list.map(n => btn(n)).join('')}</div>`,
    cut = l.length > 10 ? 8 : l.length;
  return `${row(l.slice(0, cut))}${l.length > cut ? `<details class="rest"><summary>Show the other ${l.length - cut}</summary>${row(l.slice(cut))}</details>` : ''}`;
};
let groups = [];
// the detail sections stay open when the panel is drawn again
const opened = new Set();
$('side').addEventListener(
  'toggle',
  e => {
    const k = e.target.id?.startsWith('sec-') && e.target.id.slice(4);
    if (k) e.target.open ? opened.add(k) : opened.delete(k);
    // the open problem marks its pieces; when another opens, this one closes by itself
    const { row: r } = e.target.dataset ?? {};
    if (!r || (row === r) === e.target.open) return;
    row = e.target.open ? r : '';
    mark = null;
    focus();
  },
  true,
);
const item = (title, text, list, extra = '', fixes = []) => {
  const i = groups.push(list) - 1;
  return `<div class="fd"><h3>${esc(title)}</h3>${text ? `<p>${esc(text)}</p>` : ''}${extra}${list.length ? chips(list) : ''}${list.length > 1 ? `<button data-mark="${i}">Show on map</button>` : ''}${todo(fixes)}</div>`;
};
const by = (l, f) => {
  const m = new Map();
  for (const x of l) {
    const k = f(x);
    if (k) (m.get(k) || m.set(k, []).get(k)).push(x);
  }
  return [...m.values()].filter(x => x.length > 1);
};
const matches = (m, t) => {
  if (!m || m === '*') return true;
  try {
    return new RegExp(`^(?:${m})$`).test(t);
  } catch {
    return false;
  }
};
// the problem of a group of pieces
const fixOf = (kind, l) =>
  having(kind).filter(x => x.list.length === l.length && l.every(n => x.list.includes(n)));
const unused = l =>
  l.filter(
    n => /skill|agent|command|mcp/.test(n.type) && n.note !== 'subagent' && n.note !== 'app' && !n.uses,
  );
const diag = () => {
  const every = G.main.filter(n => !n.off),
    N = every.filter(inReach),
    bodies = every.filter(n => /skill|agent|command/.test(n.type)),
    fix = [],
    rev = [],
    cost = [];
  const same = by(bodies, n => n.hash).filter(touches),
    dup = new Set(same.flat());
  for (const l of same)
    fix.push(
      item(
        `${l[0].label}: identical text in ${l.length} places`,
        'The descriptions take twice the context. Keep one and disable the other.',
        l,
        '',
        fixOf('dup:same', l),
      ),
    );
  const iss = N.filter(n => n.issues.length);
  if (iss.length)
    fix.push(
      item(
        `${pl(
          iss.reduce((t, n) => t + n.issues.length, 0),
          'broken declaration',
          'broken declarations',
        )}`,
        '',
        iss,
        `<ul>${iss.flatMap(n => n.issues.map(x => `<li>${esc(n.name)}: ${esc(x)}</li>`)).join('')}</ul>`,
        having('issue'),
      ),
    );
  for (const l of by(
    bodies.filter(n => n.type !== 'command'),
    n => n.type + n.label.toLowerCase(),
  ))
    if (touches(l) && !l.every(n => dup.has(n)))
      rev.push(
        item(
          `${l[0].label}: same name, different texts`,
          'The model may pick the wrong one.',
          l,
          '',
          fixOf('dup:name', l),
        ),
      );
  const srv = new Map();
  for (const n of every) for (const m of n.mcps) (srv.get(m) || srv.set(m, new Set()).get(m)).add(n);
  const rep = [...srv].filter(([, v]) => v.size > 1 && touches([...v]));
  if (rep.length)
    rev.push(
      item(
        `${pl(rep.length, 'MCP server declared', 'MCP servers declared')} in more than one plugin`,
        rep.map(([k, v]) => `${k} (${v.size})`).join(', '),
        [...new Set(rep.flatMap(([, v]) => [...v]))],
        '',
        having('dup:mcp'),
      ),
    );
  const imp = bodies.filter(n => inReach(n) && LOUD.test(n.description));
  if (imp.length)
    rev.push(
      item(
        `${pl(imp.length, 'description with orders', 'descriptions with orders')} in capitals`,
        'MUST, ALWAYS and the like compete with your instructions. Check whether each one really deserves that weight.',
        imp,
        '',
        having('desc:loud'),
      ),
    );
  if (G.used) {
    const idle = unused(N).sort((a, b) => b.tokens - a.tokens);
    if (idle.length)
      rev.push(
        item(
          `${pl(idle.length, 'unused piece', 'unused pieces')} ${period ? `in ${period} days` : 'in the history'}`,
          `They add up to ~${nf(idle.reduce((t, n) => t + n.tokens, 0))} fixed tokens. Transcripts only cover what Claude Code still keeps.`,
          idle,
          '',
          having('cut:idle'),
        ),
      );
  }
  const hk = N.filter(n => n.type === 'hook' && n.handlers.length);
  if (hk.length) {
    const get = (ev, t) =>
        (hk.find(n => eventOf(n) === ev.toLowerCase())?.handlers || []).filter(h => matches(h.matcher, t)),
      rows = [...watchedTools(), 'mcp__x']
        .map(t => [t, get('PreToolUse', t), get('PostToolUse', t)])
        .map(([t, a, b]) => ({
          t: t === 'mcp__x' ? 'MCP' : t,
          a: a.length,
          b: b.length,
          sy: [...a, ...b].filter(h => !h.async).length,
        }))
        .filter(x => x.a + x.b)
        .sort((x, y) => y.sy - x.sy || y.a + y.b - x.a - x.b);
    if (rows.length) {
      const most = rows.filter(x => x.sy === rows[0].sy).map(x => x.t);
      cost.push(
        item(
          'Hooks per tool call',
          rows[0].sy
            ? `${allOf(most)} ${most.length > 1 ? 'wait for' : 'waits for'} ${pl(rows[0].sy, 'synchronous hook', 'synchronous hooks')} on every call.`
            : 'No hook holds up the tools: they all run in parallel.',
          hk.filter(n => /ToolUse$/.test(n.plain)),
          `<details><summary>Per tool</summary><ul>${rows.map(x => `<li><b>${x.t}</b>: ${x.a} before, ${x.b} after, ${pl(x.sy, 'synchronous', T('synchronous', 'plural'))}</li>`).join('')}</ul></details>`,
          having('hook'),
        ),
      );
    }
  }
  const own = N.filter(n => n.type === 'plugin')
    .map(p => [
      p,
      p.links.filter(e => e.kind === 'contains' && e.a === p).reduce((t, e) => t + e.b.tokens, 0),
    ])
    .filter(x => x[1])
    .sort((a, b) => b[1] - a[1]);
  const row = (n, v, m) =>
    `<button class="cost" data-id="${esc(n.id)}"><span>${esc(n.name)}</span><b>~${nf(v)}</b><i style="width:${(v / m) * 100}%"></i></button>`;
  if (own.length)
    cost.push(
      `<div class="fd"><h3>Fixed tokens per plugin</h3><p>Descriptions that enter every session.</p>${own
        .slice(0, 10)
        .map(([n, v]) => row(n, v, own[0][1]))
        .join('')}</div>`,
    );
  const top = N.filter(n => n.tokens)
    .sort((a, b) => b.tokens - a.tokens)
    .slice(0, 6);
  if (top.length)
    cost.push(
      `<div class="fd"><h3>Most expensive pieces</h3>${top.map(n => row(n, n.tokens, top[0].tokens)).join('')}</div>`,
    );
  const sec = (t, l) =>
      l.length ? `<h2 class="sec">${t}${t === 'Cost' ? '' : ` (${l.length})`}</h2>${l.join('')}` : '',
    // the detailed lists, closed, so the page reads as one list; a link to one of them opens it
    more = [
      ['struct', 'Structure', faults(), structTab],
      ['dup', 'Duplicates', repeats().length, dupTab],
      ['names', 'Name conflicts', G.clash && clashes().length, clashTab],
      ['risk', 'Risk', G.audit && audits().length, riskTab],
    ].filter(x => x[2]);
  return `<div class="det">${sec('Fix', fix) || '<p>Nothing to fix.</p>'}${sec('Review', rev)}${sec('Cost', cost)}${more.length ? `<h2 class="sec">In detail</h2>${more.map(([k, t, n, f]) => `<details class="more" id="sec-${k}"${tab === k || opened.has(k) ? ' open' : ''}><summary>${t} (${nf(n)})</summary>${f()}</details>`).join('')}` : ''}${G.used ? '' : '<p class="meta">To see unused pieces, scan with --usage.</p>'}${appNote()}${reachNote()}</div>`;
};
