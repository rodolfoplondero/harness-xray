/* ---- Diagnóstico ---- */
const chips = l =>
  `<div class="chips">${l
    .slice(0, 24)
    .map(n => btn(n))
    .join('')}</div>${l.length > 24 ? `<p>e mais ${l.length - 24}</p>` : ''}`;
let groups = [];
const item = (title, text, list, extra = '', fixes = []) => {
  const i = groups.push(list) - 1;
  return `<div class="fd"><h3>${esc(title)}</h3>${text ? `<p>${esc(text)}</p>` : ''}${extra}${list.length ? chips(list) : ''}${list.length > 1 ? `<button data-mark="${i}">Ver no mapa</button>` : ''}${todo(fixes)}</div>`;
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
// o problema de um grupo de peças
const fixOf = (kind, l) =>
  having(kind).filter(x => x.list.length === l.length && l.every(n => x.list.includes(n)));
const diag = () => {
  groups = [];
  const N = G.main.filter(n => !n.off),
    bodies = N.filter(n => /skill|agent|command/.test(n.type)),
    fix = [],
    rev = [],
    cost = [];
  const same = by(bodies, n => n.hash),
    dup = new Set(same.flat());
  for (const l of same)
    fix.push(
      item(
        `${l[0].label}: texto idêntico em ${l.length} lugares`,
        'As descrições ocupam contexto em dobro. Mantenha uma e desative a outra.',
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
          'declaração quebrada',
          'declarações quebradas',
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
    if (!l.every(n => dup.has(n)))
      rev.push(
        item(
          `${l[0].label}: mesmo nome, textos diferentes`,
          'O modelo pode escolher a errada.',
          l,
          '',
          fixOf('dup:name', l),
        ),
      );
  const srv = new Map();
  for (const n of N) for (const m of n.mcps) (srv.get(m) || srv.set(m, new Set()).get(m)).add(n);
  const rep = [...srv].filter(([, v]) => v.size > 1);
  if (rep.length)
    rev.push(
      item(
        `${pl(rep.length, 'servidor MCP declarado', 'servidores MCP declarados')} em mais de um plugin`,
        rep.map(([k, v]) => `${k} (${v.size})`).join(', '),
        [...new Set(rep.flatMap(([, v]) => [...v]))],
        '',
        having('dup:mcp'),
      ),
    );
  const imp = bodies.filter(n => /\b(MUST|ALWAYS|NEVER|MANDATORY|REQUIRED|before ANY)\b/.test(n.description));
  if (imp.length)
    rev.push(
      item(
        `${pl(imp.length, 'descrição com ordem', 'descrições com ordens')} em maiúsculas`,
        'MUST, ALWAYS e afins disputam com as suas instruções. Veja se cada uma deve mesmo ter esse peso.',
        imp,
        '',
        having('desc:loud'),
      ),
    );
  if (G.used) {
    const idle = N.filter(
      n => /skill|agent|command|mcp/.test(n.type) && n.note !== 'subagente' && n.note !== 'app' && !n.uses,
    ).sort((a, b) => b.tokens - a.tokens);
    if (idle.length)
      rev.push(
        item(
          `${pl(idle.length, 'peça sem uso', 'peças sem uso')} ${period ? `em ${period} dias` : 'no histórico'}`,
          `Somam ~${nf(idle.reduce((t, n) => t + n.tokens, 0))} tokens fixos. Os transcripts só cobrem o que o Claude Code ainda guarda.`,
          idle,
          '',
          having('cut:idle'),
        ),
      );
  }
  const hk = N.filter(n => n.type === 'hook' && n.handlers.length);
  if (hk.length) {
    const get = (ev, t) =>
        (hk.find(n => n.plain.toLowerCase() === ev.toLowerCase())?.handlers || []).filter(h =>
          matches(h.matcher, t),
        ),
      rows = [...WATCHED[G.app], 'mcp__x']
        .map(t => [t, get('PreToolUse', t), get('PostToolUse', t)])
        .map(([t, a, b]) => ({
          t: t === 'mcp__x' ? 'MCP' : t,
          a: a.length,
          b: b.length,
          sy: [...a, ...b].filter(h => !h.async).length,
        }))
        .filter(x => x.a + x.b)
        .sort((x, y) => y.sy - x.sy || y.a + y.b - x.a - x.b);
    if (rows.length)
      cost.push(
        item(
          'Hooks por chamada de tool',
          'Os síncronos seguram a execução; os async rodam em paralelo.',
          hk.filter(n => /ToolUse$/.test(n.plain)),
          `<ul>${rows.map(x => `<li><b>${x.t}</b>: ${x.a} antes, ${x.b} depois, ${pl(x.sy, 'síncrono', 'síncronos')}</li>`).join('')}</ul>`,
          having('hook'),
        ),
      );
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
      `<div class="fd"><h3>Tokens fixos por plugin</h3><p>Descrições que entram em toda sessão.</p>${own
        .slice(0, 10)
        .map(([n, v]) => row(n, v, own[0][1]))
        .join('')}</div>`,
    );
  const top = N.filter(n => n.tokens)
    .sort((a, b) => b.tokens - a.tokens)
    .slice(0, 6);
  if (top.length)
    cost.push(
      `<div class="fd"><h3>Peças mais caras</h3>${top.map(n => row(n, n.tokens, top[0].tokens)).join('')}</div>`,
    );
  const sec = (t, l) => (l.length ? `<h2 class="sec">${t}</h2>${l.join('')}` : '');
  return `<div class="det">${appNote()}${reachNote()}${sec('Corrigir', fix) || '<p>Nenhuma duplicata nem declaração quebrada.</p>'}${sec('Revisar', rev)}${sec('Custo', cost)}${G.used ? '' : '<p class="meta">Para ver peças sem uso, escaneie com --uso.</p>'}</div>`;
};
