/* ---- Resumo: pontos fortes e fracos ---- */
const CTX = 200000;
let points = [];
// os problemas do plano de ação que resolvem cada ponto fraco
const SOLVES = {
  cost: ['cost'],
  fix: ['issue'],
  dup: ['dup:same', 'dup:near'],
  mute: ['desc:mute'],
  vague: ['desc:vague'],
  loud: ['desc:loud'],
  name: ['clash'],
  hook: ['hook'],
  idle: ['cut:idle'],
  risk: ['risk:high'],
  struct: ['broken', 'loop', 'locked'],
  news: ['news'],
};
const rank = (n, m) =>
  `<button class="cost" data-id="${esc(n.id)}"><span>${icon(n)}${esc(n.name)}</span><b>${G.used && m ? nf(n.uses) : n.tokens ? `~${nf(n.tokens)}` : ''}</b>${G.used && m ? `<i style="width:${(n.uses / m) * 100}%"></i>` : ''}</button>`;
const summary = () => {
  // cada ponto sai de um dado do scan; o que o scan não mede vai para "Sem dados", não vira nota
  points = [];
  const N = G.main.filter(n => n.type !== 'core' && !n.off),
    offs = G.main.filter(n => n.off && !n.hid),
    good = [],
    bad = [],
    none = [],
    sum = (l, k) => l.reduce((t, n) => t + n[k], 0),
    pct = x =>
      x < 0.1 ? (x * 100).toLocaleString('pt-BR', { maximumFractionDigits: 1 }) : Math.round(x * 100);
  const hp = health(),
    lose = k => hp.rows.find(x => x.k === k)?.lost || 0,
    add = (l, title, text, go, k) =>
      l.push([title, text, go, l === bad && k ? lose(k) : 0, l === bad ? k : '']),
    span = period ? `em ${period} dias` : 'no histórico';
  const sk = N.filter(
      n => /skill|agent|command/.test(n.type) && n.note !== 'subagente' && n.note !== 'sumido',
    ),
    tk = sum(N, 'tokens');
  if (tk) {
    const p = tk / CTX,
      l = N.filter(n => n.tokens).sort((a, b) => b.tokens - a.tokens);
    add(
      p <= 0.05 ? good : bad,
      p <= 0.05 ? 'Custo fixo baixo' : 'Custo fixo alto',
      `~${nf(tk)} tokens entram em toda sessão, ${pct(p)}% de uma janela de 200 mil. Não inclui os schemas de MCP.`,
      { list: l },
      'cost',
    );
    const own = N.filter(n => n.type === 'plugin')
      .map(q => [q, q.links.filter(e => e.kind === 'contains' && e.a === q).map(e => e.b)])
      .map(([q, k]) => [q, k, sum(k, 'tokens')])
      .sort((a, b) => b[2] - a[2])[0];
    if (own && own[2] / tk > 0.4)
      add(
        bad,
        `${own[0].name} concentra o custo`,
        `${pct(own[2] / tk)}% dos tokens fixos vêm de ${own[1].length} peças deste grupo.`,
        { list: own[1].filter(n => n.tokens).sort((a, b) => b.tokens - a.tokens) },
      );
  } else none.push('Custo fixo: o scan não trouxe tokens.');
  const iss = N.filter(n => n.issues.length),
    ni = iss.reduce((t, n) => t + n.issues.length, 0);
  iss.length
    ? add(
        bad,
        pl(ni, 'declaração quebrada', 'declarações quebradas'),
        [...new Set(iss.flatMap(n => n.issues))].slice(0, 2).join('; ') + (ni > 2 ? '…' : ''),
        { list: iss },
        'fix',
      )
    : add(
        good,
        'Nenhuma declaração quebrada',
        'Todo MCP tem endereço e todo script de hook existe no disco.',
      );
  const twin = G.dup.same.length + G.dup.near.length;
  if (sk.some(n => n.hash))
    twin
      ? add(
          bad,
          pl(twin, 'texto repetido ou parecido', 'textos repetidos ou parecidos'),
          [
            G.dup.same.length && pl(G.dup.same.length, 'idêntico', 'idênticos'),
            G.dup.near.length && pl(G.dup.near.length, 'par parecido', 'pares parecidos'),
          ]
            .filter(Boolean)
            .join(' e ') + '. Peças que se sobrepõem disputam a escolha do modelo.',
          { tab: 'dup' },
          'dup',
        )
      : add(good, 'Sem textos repetidos', 'Nenhuma skill, agente ou comando repete o texto de outro.');
  const mute = sk.filter(n => n.type !== 'command' && n.description.length < 40);
  if (sk.length)
    mute.length
      ? add(
          bad,
          `${pl(mute.length, 'descrição vazia ou curta', 'descrições vazias ou curtas')}`,
          'O modelo decide pela descrição se usa a peça. Com menos de 40 caracteres, ele tem pouco para decidir.',
          { list: mute },
          'mute',
        )
      : add(
          good,
          'Todas as peças têm descrição',
          'O modelo consegue decidir quando usar cada skill e agente.',
        );
  const vague = sk.filter(n => silent(n) && n.description.length >= 40);
  if (vague.length)
    add(
      bad,
      pl(vague.length, 'peça não diz quando entrar', 'peças não dizem quando entrar'),
      'A descrição conta o que a peça faz, mas não quando usar. É uma estimativa por palavras-chave.',
      { list: vague },
      'vague',
    );
  const loud = sk.filter(n => LOUD.test(n.description));
  if (loud.length)
    add(
      bad,
      pl(loud.length, 'descrição que dá ordens', 'descrições que dão ordens'),
      'MUST, ALWAYS e afins disputam com as suas instruções.',
      { list: loud },
      'loud',
    );
  const cl = (G.clash || []).filter(x => x.kind !== 'app' && x.kind !== 'synced');
  if (cl.length)
    add(
      bad,
      pl(cl.length, 'conflito de nome', 'conflitos de nome'),
      'Peças com o mesmo nome: uma pode esconder a outra.',
      { tab: 'nome' },
      'name',
    );
  else if (G.clash) add(good, 'Sem conflito de nome', 'Nenhuma peça sua esconde outra de mesmo nome.');
  const cited = N.filter(n => /skill|agent|command/.test(n.type))
    .map(n => [
      n,
      new Set(
        n.links
          .filter(e => e.kind === 'references' && e.b === n && /skill|agent|command/.test(e.a.type))
          .map(e => e.a),
      ).size,
    ])
    .filter(x => x[1])
    .sort((a, b) => b[1] - a[1]);
  if (cited.length > 2)
    add(
      good,
      'Peças que se apoiam',
      `${cited.length} são citadas por outras. A mais citada é ${cited[0][0].name}, por ${cited[0][1]}.`,
      { list: cited.map(x => x[0]) },
    );
  const hk = N.filter(onTool);
  if (hk.length) {
    const w = watchedTools()
      .map(t => [t, hk.flatMap(n => n.handlers).filter(h => !h.async && matches(h.matcher, t)).length])
      .sort((a, b) => b[1] - a[1])[0];
    w[1] > 2
      ? add(
          bad,
          `Hooks seguram o ${w[0]}`,
          `${w[1]} hooks síncronos rodam a cada chamada de ${w[0]}.`,
          { list: hk },
          'hook',
        )
      : add(
          good,
          'Hooks leves',
          w[1]
            ? `No máximo ${pl(w[1], 'hook síncrono', 'hooks síncronos')} por chamada de tool.`
            : 'Nenhum hook síncrono segura as tools.',
          { list: hk },
        );
  }
  const deny = N.find(n => n.type === 'permission' && n.name === 'deny');
  if (deny)
    add(good, 'Limites declarados', `${pl(deny.count, 'regra', 'regras')} de bloqueio em deny.`, {
      list: [deny],
    });
  const mem = N.filter(n => n.type === 'memory' && n.body);
  if (mem.length)
    add(
      good,
      'Instruções escritas',
      `${pl(mem.length, 'arquivo', 'arquivos')} de memória e preferências com texto no scan.`,
      { list: mem },
    );
  if (offs.length)
    add(
      good,
      pl(offs.length, 'peça desativada', 'peças desativadas'),
      'Estão no disco, mas não carregam nem ocupam contexto.',
      { list: offs },
    );
  const cfgs = N.filter(n => n.type === 'config' && /settings|\.json/.test(n.name) && n.paths.length);
  if (!cfgs.length) none.push('Configurações: este scan não trouxe nenhum settings.json.');
  none.push(
    'Fora do alcance do scan: políticas da organização enviadas por MDM, memória guardada em claude.ai e o prompt interno de cada app.',
  );
  const used = sk.filter(n => n.type === 'skill' && n.uses).sort((a, b) => b.uses - a.uses);
  if (G.used) {
    const idle = N.filter(
      n => /skill|agent|command|mcp/.test(n.type) && n.note !== 'subagente' && n.note !== 'app' && !n.uses,
    );
    if (idle.length)
      add(
        bad,
        `${pl(idle.length, 'peça sem uso', 'peças sem uso')} ${span}`,
        `Somam ~${nf(sum(idle, 'tokens'))} tokens fixos.`,
        { list: idle.sort((a, b) => b.tokens - a.tokens) },
        'idle',
      );
  } else if (G.app === 'claude' && !G.repo)
    none.push(
      'Uso: este scan não contou chamadas. Escaneie com --uso para ver as skills mais usadas e as peças paradas.',
    );
  const hi = G.audit ? audits().filter(x => x.level === 'high') : [];
  if (hi.length)
    add(
      bad,
      pl(hi.length, 'sinal de risco alto', 'sinais de risco alto'),
      hi[0].text,
      { tab: 'risco' },
      'risk',
    );
  const st = structure(),
    cracks = st.broken.length + st.loops.length + st.locked.length;
  if (cracks)
    add(
      bad,
      pl(cracks, 'delegação com erro', 'delegações com erro'),
      'Peças que chamam o que não existe, que voltam ao começo ou que ninguém consegue chamar.',
      { tab: 'estr' },
      'struct',
    );
  bad.sort((a, b) => b[3] - a[3]);
  const odd = alarms().length;
  if (odd) {
    add(
      bad,
      pl(odd, 'mudança para conferir', 'mudanças para conferir'),
      'Hooks, MCPs ou peças de plugin mudaram fora deste mapa.',
      { tab: 'diff' },
      'news',
    );
    bad.unshift(bad.pop());
  }
  const row = ([t, x, go, lost, k]) => {
    const i = go ? points.push({ title: t, text: x, ...go }) - 1 : -1,
      h = `<b>${esc(t)}${lost ? ` <em>−${lost}</em>` : ''}</b><span>${esc(x)}</span>`;
    return `${
      go
        ? `<button class="pt" data-pt="${i}">${h} <u>Ver ${go.tab ? 'a lista' : pl(go.list.length, 'peça', 'peças')}</u></button>`
        : `<div class="pt">${h}</div>`
    }${k ? todo(having(...(SOLVES[k] || []))) : ''}`;
  };
  const top = used.length
    ? `<h2>Skills mais usadas</h2><p class="meta">Chamadas ${span}, pelo modelo ou por /comando.</p><div class="rk">${used
        .slice(0, 5)
        .map(n => rank(n, used[0].uses))
        .join(
          '',
        )}</div><button data-pt="${points.push({ title: 'Skills mais usadas', text: `Chamadas ${span}.`, list: used, max: used[0].uses }) - 1}">Ver ${used.length > 5 ? `todas as ${used.length}` : 'como lista'}</button>`
    : G.used
      ? `<h2>Skills mais usadas</h2><p class="meta">Nenhuma skill foi chamada ${span}.</p>`
      : '';
  return `<div class="det sum">${appNote()}${reachNote()}${gauge(hp)}<h2 class="bad">Pontos fracos</h2>${bad.map(row).join('') || '<p class="meta">Nenhum encontrado.</p>'}<h2 class="good">Pontos fortes</h2>${good.map(row).join('') || '<p class="meta">Nenhum que o scan consiga comprovar.</p>'}${top}${none.length ? `<h2>Sem dados</h2>${none.map(x => `<p class="meta">${esc(x)}</p>`).join('')}` : ''}</div>`;
};
