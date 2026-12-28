/* ---- Duplicates ---- */
const grams = (s, k) => {
  const w = s.toLowerCase().match(/[\p{L}\p{N}]+/gu) || [],
    o = new Set();
  for (let i = 0; i + k <= w.length; i++) o.add(w.slice(i, i + k).join(' '));
  return o;
};
const common = (a, b) => {
  if (a.size > b.size) [a, b] = [b, a];
  let n = 0;
  for (const x of a) if (b.has(x)) n++;
  return n;
};
// the plugin a piece comes from; one that is not from a plugin answers for itself
const origin = n => {
  while (n.type !== 'plugin' && owner(n)) n = owner(n);
  return n;
};
// repetition inside a single plugin is its author's choice, and would only go away with the whole plugin
const apart = l => origin(l[0]).type !== 'plugin' || new Set(l.map(origin)).size > 1;
const dups = () => {
  // identical by hash; similar by shared sequences of 4 words; descriptions by vocabulary
  const txt = G.main.filter(n => !n.off && /skill|agent|command|memory/.test(n.type)),
    twin = by(txt, n => n.hash),
    same = twin.filter(apart),
    copies = new Map(twin.flatMap(l => l.map(n => [n, l]))),
    seen = new Set(),
    one = txt.filter(n => !n.hash || (!seen.has(n.hash) && seen.add(n.hash))),
    near = [],
    desc = [],
    pair = new Set();
  const B = one.map(n => [n, grams(n.body, 4)]).filter(x => x[1].size >= 40),
    D = one
      .filter(n => n.type !== 'memory' && n.note !== 'subagent')
      .map(n => [n, new Set(n.description.toLowerCase().match(/\p{L}{4,}/gu) || [])])
      .filter(x => x[1].size >= 5);
  // only one copy of each text is used: if it comes from the same plugin, looks for one that does not
  const cross = (a, b) => {
    for (const x of copies.get(a) || [a])
      for (const y of copies.get(b) || [b]) if (apart([x, y])) return [x, y];
  };
  const each = (L, f) => {
    for (let i = 0; i < L.length; i++)
      for (let j = i + 1; j < L.length; j++)
        f(L[i][0], L[j][0], common(L[i][1], L[j][1]), L[i][1].size, L[j][1].size);
  };
  each(B, (a, b, n, x, y) => {
    const p = n / Math.min(x, y);
    if (p < 0.4) return;
    pair.add(a.id + '\n' + b.id);
    const l = cross(a, b);
    if (l) near.push([...l, p]);
  });
  each(D, (a, b, n, x, y) => {
    const p = n / (x + y - n);
    const l = p >= 0.5 && !pair.has(a.id + '\n' + b.id) && cross(a, b);
    if (l) desc.push([...l, p]);
  });
  near.sort((a, b) => b[2] - a[2]);
  desc.sort((a, b) => b[2] - a[2]);
  const name = by(
    txt.filter(n => !/command|memory/.test(n.type)),
    n => n.type + n.name.split(':').pop().toLowerCase(),
  ).filter(l => new Set(l.map(n => n.hash || n.id)).size > 1 && apart(l));
  const srv = new Map();
  for (const n of G.main) if (!n.off) for (const m of n.mcps) (srv.get(m) || srv.set(m, []).get(m)).push(n);
  const last = n => n.name.split(':').pop(),
    list = [
      ...same.map(l => ({ k: 'same', p: 1, l })),
      ...near.map(([a, b, p]) => ({ k: 'near', p, l: [a, b] })),
      ...desc.map(([a, b, p]) => ({ k: 'desc', p, l: [a, b] })),
      ...name.map(l => ({ k: 'name', t: last(l[0]), l })),
      ...[...srv].filter(x => x[1].length > 1 && apart(x[1])).map(([t, l]) => ({ k: 'mcp', t, l })),
      ...G.same
        .map(g => g.filter(p => G.owner.get(p)?.main))
        .filter(g => g.length > 1 && apart(g.map(p => G.owner.get(p))))
        .map(g => ({
          k: 'file',
          t: g[0].split('/').pop(),
          l: [...new Set(g.map(p => G.owner.get(p)))],
          f: g,
        })),
    ];
  return {
    same,
    near,
    desc,
    name,
    list,
    ring: new Set([...same.flat(), ...near.flatMap(x => [x[0], x[1]])]),
  };
};
const twins = n => {
  const l = [
    ...G.dup.same
      .filter(g => g.includes(n))
      .flatMap(g => g.filter(x => x !== n))
      .map(x => [x, 'identical']),
    ...G.dup.near
      .filter(x => x[0] === n || x[1] === n)
      .map(x => [x[0] === n ? x[1] : x[0], `${Math.round(x[2] * 100)}% equal`]),
  ];
  return l.length
    ? `<h3>Duplicates</h3><div class="chips">${l.map(([o, x]) => `<button data-cmp="${esc(n.id)}" data-with="${esc(o.id)}">${esc(o.name)}, ${x}: compare</button>`).join('')}</div>`
    : '';
};
const rival = n =>
  G.rivals
    .filter(x => x.ids.includes(n.id))
    .map(x => {
      const o = x.ids.filter(i => i !== n.id).map(i => byId.get(i));
      return `<h3>Name conflict</h3><p>${x.win ? `<b>${x.win === n.id ? 'This is the one that wins.' : 'This one is not used.'}</b> ` : ''}${esc(x.rule)}</p>${o.length ? `<div class="chips">${o.map(y => btn(y)).join('')}</div>` : ''}`;
    })
    .join('');
const clashes = () => (G.clash || []).filter(x => touches(x.ids.map(i => byId.get(i))));
const repeats = () => G.dup.list.filter(x => touches(x.l));
const clashTab = () => {
  const all = clashes();
  if (!G.clash)
    return '<div class="det"><p>This scan comes from an earlier version and has no conflicts. Scan again.</p></div>';
  if (!all.length)
    return `<div class="det"><p><b>No name conflicts.</b></p><p class="meta">${session && raw0 === session ? 'This session had no project open, so there are only user pieces.' : 'None of your pieces hides another.'}</p></div>`;
  return `<div class="det"><h2 class="sec">${pl(all.length, 'name conflict', 'name conflicts')}</h2><ul class="du">${all
    .map(
      x =>
        `<li><p><b>${esc(x.name)}</b></p><p><span>${esc(x.rule)}</span></p>${x.ids
          .map(i => {
            const n = byId.get(i);
            return `<button class="dn" data-id="${esc(i)}">${esc(n.name)} <small>${TYPE[n.type]}${n.scope ? `, ${esc(SCOPE[n.scope] ?? n.scope)}` : ''}${x.win ? (i === x.win ? ', <b>wins</b>' : ', hidden') : ''}</small></button>`;
          })
          .join(
            '',
          )}${x.ids.length > 1 && !/mcp|endpoint/.test(x.kind) ? `<div class="da"><button data-cmp="${esc(x.ids[0])}" data-with="${esc(x.ids[1])}">Compare</button></div>` : ''}${todo(having(`clash:${x.name}:${x.ids.join()}`))}</li>`,
    )
    .join('')}</ul></div>`;
};
const DUP = {
  same: ['Identical text', 'Identical', 'Each copy takes context with the same description. Keep one.'],
  near: ['Similar text', 'Similar', 'Share of the shorter text that is also in the longer one.'],
  desc: [
    'Similar description',
    'Descriptions',
    'Share of words in common. The model picks a piece by its description: if two look alike, it may pick wrong.',
  ],
  name: ['Same name', 'Same name', 'Different texts with the same name: the model may pick the wrong one.'],
  mcp: ['Repeated MCP', 'MCP', 'The same server declared in more than one plugin.'],
  file: ['Identical file', 'Files', 'Support files with the same content. They take no context, only disk.'],
};
let dupKind = '';
const dupTab = () => {
  const all = repeats(),
    ks = Object.keys(DUP).filter(k => all.some(x => x.k === k));
  if (!ks.includes(dupKind)) dupKind = '';
  if (!ks.length)
    return '<div class="det"><p><b>No duplicates found.</b></p><p class="meta">Only texts that came with the scan are compared.</p></div>';
  const list = all.filter(x => !dupKind || x.k === dupKind);
  const row = x => {
    const i = groups.push(x.l) - 1;
    return `<li><p><b>${DUP[x.k][0]}${x.k !== 'same' && x.p ? `, ${Math.round(x.p * 100)}%` : ''}</b>${x.t ? ` <span>${esc(x.t)}</span>` : ''}${x.k === 'same' && x.l[0].tokens ? ` <span>~${nf(x.l[0].tokens)} fewer tokens without the copy</span>` : ''}</p>
  ${x.f ? x.f.map(p => `<button class="dn" data-file="${esc(p)}" data-of="${esc(G.owner.get(p).id)}">${esc(G.owner.get(p).name)}/${esc(rel(G.owner.get(p), p))}</button>`).join('') : x.l.map(n => `<button class="dn" data-doc="${esc(n.id)}">${esc(n.name)}</button>`).join('')}
  <div class="da">${/file|mcp/.test(x.k) ? '' : `<button data-cmp="${esc(x.l[0].id)}" data-with="${esc(x.l[1].id)}">Compare</button>`}<button data-mark="${i}">Show on map</button></div>${todo(having(`dup:${x.k}:${x.l.map(n => n.id).join()}`))}</li>`;
  };
  return `<div class="det"><h2 class="sec">${pl(all.length, 'duplicate', 'duplicates')}</h2><div class="fl" role="group" aria-label="Kind of duplicate">${[['', 'All', all.length], ...ks.map(k => [k, DUP[k][1], all.filter(x => x.k === k).length])].map(([k, l, n]) => `<button data-dk="${k}" aria-pressed="${dupKind === k}">${l} ${n}</button>`).join('')}</div>
 <p class="meta">${dupKind ? DUP[dupKind][2] : 'Tap a name to open the file. Repeats inside one plugin are left out.'}</p><ul class="du">${list.slice(0, 200).map(row).join('')}</ul>${list.length > 200 ? `<p class="meta">and more: ${nf(list.length - 200)}</p>` : ''}</div>`;
};
