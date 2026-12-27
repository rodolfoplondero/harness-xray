/* ---- Duplicatas ---- */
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
// o plugin de onde a peça vem; a que não é de plugin responde por si mesma
const origin = n => {
  while (n.type !== 'plugin' && owner(n)) n = owner(n);
  return n;
};
// repetição dentro de um mesmo plugin é escolha de quem o fez, e só sairia com ele inteiro
const apart = l => origin(l[0]).type !== 'plugin' || new Set(l.map(origin)).size > 1;
const dups = () => {
  // idênticos por hash; parecidos por sequências de 4 palavras em comum; descrições por vocabulário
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
      .filter(n => n.type !== 'memory' && n.note !== 'subagente')
      .map(n => [n, new Set(n.description.toLowerCase().match(/\p{L}{4,}/gu) || [])])
      .filter(x => x[1].size >= 5);
  // de cada texto entra uma cópia só: se ela é do mesmo plugin, procura outra que não seja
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
    n: list.length,
    ring: new Set([...same.flat(), ...near.flatMap(x => [x[0], x[1]])]),
  };
};
const twins = n => {
  const l = [
    ...G.dup.same
      .filter(g => g.includes(n))
      .flatMap(g => g.filter(x => x !== n))
      .map(x => [x, 'idêntico']),
    ...G.dup.near
      .filter(x => x[0] === n || x[1] === n)
      .map(x => [x[0] === n ? x[1] : x[0], `${Math.round(x[2] * 100)}% igual`]),
  ];
  return l.length
    ? `<h3>Duplicidade</h3><div class="chips">${l.map(([o, x]) => `<button data-cmp="${esc(n.id)}" data-with="${esc(o.id)}">${esc(o.name)}, ${x}: comparar</button>`).join('')}</div>`
    : '';
};
const rival = n =>
  G.rivals
    .filter(x => x.ids.includes(n.id))
    .map(x => {
      const o = x.ids.filter(i => i !== n.id).map(i => byId.get(i));
      return `<h3>Conflito de nome</h3><p>${x.win ? `<b>${x.win === n.id ? 'Esta é a que vale.' : 'Esta não é usada.'}</b> ` : ''}${esc(x.rule)}</p>${o.length ? `<div class="chips">${o.map(y => btn(y)).join('')}</div>` : ''}`;
    })
    .join('');
const clashTab = () => {
  if (!G.clash)
    return '<div class="det"><p>Este scan é de uma versão anterior e não traz os conflitos. Escaneie de novo.</p></div>';
  if (!G.clash.length)
    return `<div class="det"><p><b>Nenhum conflito de nome.</b></p><p class="meta">${session && raw0 === session ? 'Esta sessão não tinha um projeto aberto, então só há peças do usuário.' : 'Nenhuma peça sua esconde outra.'}</p></div>`;
  return `<div class="det"><h2 class="sec">${pl(G.clash.length, 'conflito de nome', 'conflitos de nome')}</h2><ul class="du">${G.clash
    .map(
      x =>
        `<li><p><b>${esc(x.name)}</b></p><p><span>${esc(x.rule)}</span></p>${x.ids
          .map(i => {
            const n = byId.get(i);
            return `<button class="dn" data-id="${esc(i)}">${esc(n.name)} <small>${TYPE[n.type]}${n.scope ? `, ${esc(SCOPE[n.scope] ?? n.scope)}` : ''}${x.win ? (i === x.win ? ', <b>vale</b>' : ', escondida') : ''}</small></button>`;
          })
          .join(
            '',
          )}${x.ids.length > 1 && !/mcp|endpoint/.test(x.kind) ? `<div class="da"><button data-cmp="${esc(x.ids[0])}" data-with="${esc(x.ids[1])}">Comparar</button></div>` : ''}${todo(having(`clash:${x.name}:${x.ids.join()}`))}</li>`,
    )
    .join('')}</ul></div>`;
};
const DUP = {
  same: ['Texto idêntico', 'Idênticas', 'Cada cópia ocupa contexto com a mesma descrição. Fique com uma.'],
  near: ['Texto parecido', 'Parecidas', 'Percentual do texto menor que também está no maior.'],
  desc: [
    'Descrição parecida',
    'Descrições',
    'Percentual de palavras em comum. O modelo escolhe a peça pela descrição: se elas se confundem, ele pode errar.',
  ],
  name: ['Mesmo nome', 'Mesmo nome', 'Textos diferentes com o mesmo nome: o modelo pode escolher a errada.'],
  mcp: ['MCP repetido', 'MCP', 'O mesmo servidor declarado em mais de um plugin.'],
  file: [
    'Arquivo idêntico',
    'Arquivos',
    'Arquivos de apoio com o mesmo conteúdo. Não ocupam contexto, só disco.',
  ],
};
let dupKind = '';
const dupTab = () => {
  groups = [];
  const ks = Object.keys(DUP).filter(k => G.dup.list.some(x => x.k === k));
  if (!ks.includes(dupKind)) dupKind = '';
  if (!ks.length)
    return '<div class="det"><p><b>Nenhuma duplicidade encontrada.</b></p><p class="meta">Só entram na comparação os textos que vieram no scan.</p></div>';
  const list = G.dup.list.filter(x => !dupKind || x.k === dupKind);
  const row = x => {
    const i = groups.push(x.l) - 1;
    return `<li><p><b>${DUP[x.k][0]}${x.k !== 'same' && x.p ? `, ${Math.round(x.p * 100)}%` : ''}</b>${x.t ? ` <span>${esc(x.t)}</span>` : ''}${x.k === 'same' && x.l[0].tokens ? ` <span>~${nf(x.l[0].tokens)} tokens a menos sem a cópia</span>` : ''}</p>
  ${x.f ? x.f.map(p => `<button class="dn" data-file="${esc(p)}" data-of="${esc(G.owner.get(p).id)}">${esc(G.owner.get(p).name)}/${esc(rel(G.owner.get(p), p))}</button>`).join('') : x.l.map(n => `<button class="dn" data-doc="${esc(n.id)}">${esc(n.name)}</button>`).join('')}
  <div class="da">${/file|mcp/.test(x.k) ? '' : `<button data-cmp="${esc(x.l[0].id)}" data-with="${esc(x.l[1].id)}">Comparar</button>`}<button data-mark="${i}">Ver no mapa</button></div>${todo(having(`dup:${x.k}:${x.l.map(n => n.id).join()}`))}</li>`;
  };
  return `<div class="det"><h2 class="sec">${pl(G.dup.n, 'duplicidade', 'duplicidades')}</h2><div class="fl" role="group" aria-label="Tipo de duplicidade">${[['', 'Todas', G.dup.n], ...ks.map(k => [k, DUP[k][1], G.dup.list.filter(x => x.k === k).length])].map(([k, l, n]) => `<button data-dk="${k}" aria-pressed="${dupKind === k}">${l} ${n}</button>`).join('')}</div>
 <p class="meta">${dupKind ? DUP[dupKind][2] : 'Toque em um nome para abrir o arquivo. Repetições dentro de um mesmo plugin não entram.'}</p><ul class="du">${list.slice(0, 200).map(row).join('')}</ul>${list.length > 200 ? `<p class="meta">e mais ${nf(list.length - 200)}</p>` : ''}</div>`;
};
