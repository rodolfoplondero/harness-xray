/* ---- Limpar: simular, custo contra uso e plano ---- */
let cut = new Set(); // ids das peças marcadas para simular
const owner = n => n.links.find(e => e.kind === 'contains' && e.b === n)?.a;
const loosePlug = p => /anthropic-skills/.test(p.name); // as skills da conta ligam e desligam uma a uma
const unit = n => {
  // o menor pedaço que dá para remover: peça de plugin só sai com o plugin
  const o = n.type === 'plugin' ? null : owner(n);
  if (o && !(o.type === 'plugin' && loosePlug(o))) return unit(o);
  return (/^(plugin|skill|agent|command|mcp|style|workflow)$/.test(n.type) &&
    !/^(app|sumido)$/.test(n.note)) ||
    (n.type === 'memory' && n.note !== 'memoria' && n.paths.length)
    ? n
    : null;
};
const members = u => {
  const o = new Set([u]);
  for (const n of o)
    for (const e of n.links)
      if (
        e.kind === 'contains' &&
        e.a === n &&
        (e.b.type !== 'hook' ||
          e.b.links.filter(x => x.kind === 'contains' || x.kind === 'declares').length < 2)
      )
        o.add(e.b);
  return o;
};
const all = us => new Set([...us].flatMap(u => [...members(u)]));
const weigh = l => [...l].reduce((t, n) => t + (n.off ? 0 : n.tokens), 0);
const act1 = u => {
  // o que dá para fazer com a peça: desativar, excluir ou só orientar
  if (u.type === 'plugin')
    return u.key
      ? { k: 'off', label: 'Desativar plugin', cmd: `claude plugin disable ${u.key}` }
      : { k: 'how', label: 'Como remover' };
  if (u.type === 'mcp')
    return u.paths.length && !owner(u) && u.apps.includes('claude')
      ? { k: 'cmd', cmd: `claude mcp remove ${u.called}` }
      : { k: 'how', label: 'Como remover' };
  return isFile(u, u.paths[0] || '') && !owner(u)
    ? { k: 'del', label: 'Excluir' }
    : { k: 'how', label: 'Como remover' };
};
const can = () => live && G.token && !G.readonly;
const doBtns = u => {
  const a = act1(u);
  return `<button data-cut="${esc(u.id)}" aria-pressed="${cut.has(u.id)}">${cut.has(u.id) ? 'Tirar da simulação' : 'Simular'}</button>${can() && /off|del/.test(a.k) ? `<button data-apply="${esc(u.id)}">${a.label}</button>` : a.cmd ? `<button data-cp="${esc(a.cmd)}">Copiar comando</button>` : `<button data-id="${esc(u.id)}">Como remover</button>`}`;
};
const outcome = ex => {
  const a = health(),
    b = health(ex),
    row = (t, x, y, f = nf) => `<div class="hr"><span>${t}</span><b>${f(x)} → ${f(y)}</b></div>`;
  return (
    row('Tokens fixos por sessão', a.tk, b.tk) +
    row('Nota de saúde', a.score, b.score) +
    row('Peças ativas', a.n, b.n)
  );
};
const simTab = () => {
  const U = [...cut].map(i => byId.get(i)).filter(Boolean),
    ex = all(U);
  if (!U.length)
    return '<div class="det"><p><b>Nada marcado ainda.</b></p><p>Marque peças em Plano, em Custo e uso ou no painel de uma peça. Aqui você vê o que muda antes de mexer em qualquer arquivo.</p></div>';
  const cites = [
      ...new Set(
        G.edges
          .filter(
            e =>
              e.kind === 'references' &&
              ex.has(e.b) &&
              !ex.has(e.a) &&
              /skill|agent|command|memory/.test(e.a.type),
          )
          .map(e => e.a),
      ),
    ],
    heirs = (G.clash || [])
      .filter(x => x.win && ex.has(byId.get(x.win)))
      .flatMap(x => x.ids.map(i => byId.get(i)).filter(n => !ex.has(n))),
    hooks = [
      ...new Set(
        U.filter(u => u.type === 'plugin').flatMap(u =>
          u.links.filter(e => e.kind === 'contains' && e.a === u && e.b.type === 'hook').map(e => e.b),
        ),
      ),
    ],
    used = [...ex].filter(n => n.all),
    kids = [...ex].filter(n => !U.includes(n));
  groups = [[...ex]];
  const part = (t, x, l) =>
    l.length ? `<h3>${t} (${l.length})</h3><p class="meta">${x}</p>${chips(l)}` : '';
  return `<div class="det"><h2 class="sec">Se você remover ${pl(U.length, 'item', 'itens')}</h2>${outcome(ex)}
 ${part('Citam o que sai', 'O texto destas peças menciona algo que você marcou. Revise depois de remover.', cites)}
 ${part('Passam a valer', 'Estavam escondidas pelo nome repetido.', heirs)}
 ${part('Hooks que param', 'Rodavam sem ninguém chamar.', hooks)}
 ${part('Foram usadas no histórico', 'Confirme se você não precisa mais delas.', used)}
 ${kids.length ? `<details><summary>Saem junto (${kids.length})</summary>${chips(kids)}</details>` : ''}
 <h2 class="sec">Marcados</h2><ul class="du">${U.map(u => `<li><p><b>${esc(u.name)}</b> <span>${TYPE[u.type]}, ~${nf(weigh(members(u)))} tokens</span></p><div class="da">${doBtns(u)}</div></li>`).join('')}</ul>
 <div class="acts"><button data-mark="0">Ver no mapa</button> <button data-cut="">Limpar a simulação</button></div>
 <p class="meta">A simulação não altera nada. Ela só enxerga citações escritas no texto das peças.</p></div>`;
};
const weeks = () =>
  Math.max(
    1,
    G.first
      ? (Date.parse((G.at || new Date().toISOString()).slice(0, 10)) - Date.parse(G.first)) / 6048e5
      : 1,
  );
const units = () =>
  [
    ...new Set(
      G.main
        .filter(n => !n.off && n.type !== 'core')
        .map(unit)
        .filter(u => u && !(u.type === 'plugin' && loosePlug(u))),
    ),
  ].map(u => {
    const m = [...members(u)];
    return {
      u,
      m,
      tk: weigh(m),
      us: m.reduce((t, n) => t + n.all, 0),
      hook: m.some(n => n.type === 'hook') || u.links.some(e => e.kind === 'contains' && e.b.type === 'hook'),
    };
  });
const costTab = () => {
  const L = units()
      .filter(x => x.tk)
      .sort((a, b) => b.tk - a.tk),
    sum = L.reduce((t, x) => t + x.tk, 0);
  if (!L.length) return '<div class="det"><p>O scan não trouxe tokens.</p></div>';
  let acc = 0;
  const w = weeks(),
    mx = L[0].tk;
  for (const x of L) {
    x.big = acc < sum * 0.8;
    acc += x.tk;
    x.call = /plugin|skill|agent|command|mcp/.test(x.u.type);
    x.rare = G.used && x.call && x.us < w;
  }
  const row = x =>
    `<li><button class="cost" data-id="${esc(x.u.id)}"><span>${esc(x.u.name)}</span><b>~${nf(x.tk)}</b><i style="width:${(x.tk / mx) * 100}%"></i></button><p><span>${TYPE[x.u.type]}, ${Math.round((x.tk / sum) * 100)}% do custo fixo${!x.call ? ', lida em toda sessão' : G.used ? `, ${x.us ? pl(x.us, 'chamada', 'chamadas') : 'nenhuma chamada'}` : ''}${x.hook ? ', tem hooks que rodam sozinhos' : ''}</span></p><div class="da">${doBtns(x.u)}</div></li>`;
  const sec = (t, d, l) =>
    l.length
      ? `<h2 class="sec">${t}</h2><p class="meta">${d}</p><ul class="du">${l.slice(0, 12).map(row).join('')}</ul>${l.length > 12 ? `<p class="meta">e mais ${l.length - 12}, com ~${nf(l.slice(12).reduce((t, x) => t + x.tk, 0))} tokens</p>` : ''}`
      : '';
  return `<div class="det">${
    G.used
      ? sec(
          'Pesam e quase não são usadas',
          `Estão entre as que somam 80% do custo e tiveram menos de uma chamada por semana, em ${pl(Math.round(w), 'semana', 'semanas')} de histórico.`,
          L.filter(x => x.big && x.rare),
        ) +
        sec(
          'Pesam e são usadas',
          'O custo se paga com uso.',
          L.filter(x => x.big && x.call && !x.rare),
        ) +
        sec(
          'Entram sempre',
          'São instruções, e não peças chamadas. Encurte o que não muda o comportamento.',
          L.filter(x => x.big && !x.call),
        ) +
        sec(
          'Leves',
          'Somadas, ficam nos 20% finais do custo.',
          L.filter(x => !x.big),
        )
      : `<p><b>Este scan não contou chamadas.</b> A lista mostra só o custo. Escaneie com <code>--uso</code> para cruzar com o uso.</p>` +
        sec('Custo fixo', 'Tokens que entram em toda sessão.', L)
  }<p class="meta">Tokens estimados pelo tamanho das descrições. Schemas de MCP não entram.</p></div>`;
};
const plan = () => {
  // cada item: o que fazer, por quê e quanto rende
  const out = [],
    fix = [],
    got = new Set(),
    h0 = health(),
    add = (k, u, title, why) => {
      if (!u || got.has(u)) return;
      got.add(u);
      const m = members(u);
      out.push({ k, u, title, why, tk: weigh(m), up: health(m).score - h0.score });
    };
  for (const n of G.main)
    if (n.hid && unit(n) === n)
      add('hid', n, `Excluir ${n.name}`, 'Outra peça de mesmo nome já vale no lugar dela.');
  for (const g of G.dup.same) {
    const own = g.filter(n => unit(n) === n && n.type !== 'mcp'),
      keep = [...g].sort((a, b) => b.all - a.all || own.includes(a) - own.includes(b))[0],
      drop = own.filter(n => n !== keep);
    if (drop.length)
      for (const n of drop)
        add('dup', n, `Excluir ${n.name}`, `O texto é idêntico ao de ${keep.name}, que fica.`);
    else
      fix.push({
        t: `${g[0].label}: cópias idênticas dentro de plugins`,
        w: 'Cada cópia sai só com o plugin inteiro. Compare e decida qual plugin manter.',
        l: g,
        cmp: g,
      });
  }
  if (G.used)
    for (const x of units())
      if (
        !x.us &&
        !x.hook &&
        (x.tk || x.u.type === 'mcp') &&
        /plugin|skill|agent|command|mcp/.test(x.u.type) &&
        !loosePlug(x.u)
      )
        add(
          'idle',
          x.u,
          `${x.u.type === 'plugin' ? 'Desativar' : 'Remover'} ${x.u.name}`,
          `Nenhuma chamada em ${pl(Math.round(weeks()), 'semana', 'semanas')} de histórico.`,
        );
  out.sort((a, b) => b.tk - a.tk || b.up - a.up);
  for (const [a, b, p] of G.dup.near)
    if (!got.has(unit(a)) && !got.has(unit(b)))
      fix.push({
        t: `${a.label} e ${b.label}: ${Math.round(p * 100)}% iguais`,
        w: 'Compare. Se fazem a mesma coisa, fique com uma.',
        l: [a, b],
        cmp: [a, b],
      });
  const iss = G.main.filter(n => !n.off && n.issues.length && !got.has(unit(n)));
  for (const n of iss)
    fix.unshift({
      t: `${n.name}: ${pl(n.issues.length, 'declaração quebrada', 'declarações quebradas')}`,
      w: n.issues.join('; '),
      l: [n],
    });
  const txt = G.main.filter(
      n => !n.off && /skill|agent/.test(n.type) && !/subagente|sumido/.test(n.note) && !got.has(unit(n)),
    ),
    mute = txt.filter(n => n.description.length < 40),
    loud = txt.filter(n => LOUD.test(n.description));
  if (mute.length)
    fix.push({
      t: pl(mute.length, 'descrição vazia ou curta', 'descrições vazias ou curtas'),
      w: 'Escreva quando usar a peça. É só pela descrição que o modelo decide.',
      l: mute,
    });
  if (loud.length)
    fix.push({
      t: pl(loud.length, 'descrição com ordens', 'descrições com ordens'),
      w: 'Troque MUST e ALWAYS pela situação em que a peça ajuda.',
      l: loud,
    });
  return { out, fix };
};
const planTab = () => {
  const { out, fix } = plan(),
    ex = all(out.map(x => x.u));
  groups = [];
  return `<div class="det">${
    out.length
      ? `<h2 class="sec">Remover, do maior ganho para o menor</h2>${outcome(ex)}<p class="meta">Resultado se você fizer ${out.length > 1 ? `os ${out.length}` : 'este'}. ${can() ? 'Cada ação pode ser desfeita.' : 'Para aplicar daqui, abra o mapa no seu computador com --serve.'}</p>${out.length > 1 ? '<button data-cutall>Simular todos</button>' : ''}
 <ul class="du">${out.map(x => `<li><p><b>${esc(x.title)}</b></p><p><span>${esc(x.why)}</span></p><p>${[x.tk && `−${nf(x.tk)} tokens`, x.up > 0 && `+${x.up} na nota`].filter(Boolean).join(', ') || 'Sem ganho de tokens nem de nota, só menos peças'}</p><div class="da">${doBtns(x.u)}</div>${todo(having(`cut:${x.k}:${x.u.id}`))}</li>`).join('')}</ul>`
      : `<p><b>Nada que eu recomende remover com os dados deste scan.</b></p>`
  }
 ${G.used ? '' : '<p class="meta">Sem contagem de uso, o plano não aponta peças paradas. Escaneie com <code>--uso</code> para completar a lista.</p>'}
 ${fix.length ? `<h2 class="sec">Corrigir ou comparar</h2><ul class="du">${fix.map(x => `<li><p><b>${esc(x.t)}</b></p><p><span>${esc(x.w)}</span></p>${chips(x.l)}${x.cmp ? `<div class="da"><button data-cmp="${esc(x.cmp[0].id)}" data-with="${esc(x.cmp[1].id)}">Comparar</button></div>` : ''}</li>`).join('')}</ul>` : ''}</div>`;
};
const png = () =>
  new File([Uint8Array.from(atob(M.src.split(',')[1]), x => x.charCodeAt())], 'harness.png', {
    type: 'image/png',
  });
let armed = '';
const apply = async (u, b) => {
  const a = act1(u);
  if (armed !== u.id) {
    armed = u.id;
    const t = b.textContent;
    b.textContent = a.k === 'del' ? 'Mover para a lixeira?' : 'Confirmar?';
    b.classList.add('pri');
    setTimeout(() => {
      if (armed === u.id) armed = '';
      if (b.isConnected) {
        b.textContent = t;
        b.classList.remove('pri');
      }
    }, 4000);
    return;
  }
  armed = '';
  b.disabled = true;
  try {
    let j;
    if (a.k === 'off') j = await call('plugins', { set: { [u.key]: false } });
    else {
      const p = u.paths[0],
        f = await call('file?path=' + encodeURIComponent(p));
      if (!f.remove) throw Error('Este arquivo não pode ser excluído por aqui.');
      j = await call('delete', { path: p, sha: f.sha });
    }
    cut.delete(u.id);
    await sync();
    done(
      a.k === 'off' ? `${u.name} desativado. Vale nas próximas sessões.` : `${u.called} foi para a lixeira.`,
      j.id,
    );
  } catch (e) {
    toast(e.message);
    b.disabled = false;
  }
};
const done = (x, id) =>
  toast(x, async () => {
    try {
      await call('restore', { id });
      await sync();
      toast('Desfeito.');
    } catch (e) {
      toast(e.message);
    }
  });
