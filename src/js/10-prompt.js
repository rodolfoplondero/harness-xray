/* ---- Testar um prompt ---- */
let asked = '';
const STOP = new Set(
  'antes depois entao ainda tudo toda todo todos todas para com uma por que dos das nos nas como mais mas foi ele ela seu sua isso esta este essa esse meu minha quero preciso pode fazer faca favor sobre quando user users when with this that the and for use uses used using from into your you any all are not has have can will should would before after asks ask want wants need needs also only such than then them they their what which while its via etc skill skills claude code'.split(
    ' ',
  ),
);
const PTEN = {
  planilha: 'spreadsheet xlsx excel',
  apresentacao: 'presentation slides pptx deck',
  slide: 'slides pptx presentation',
  documento: 'document docx word',
  relatorio: 'report',
  tabela: 'table spreadsheet',
  grafico: 'chart graph visualization',
  painel: 'dashboard',
  revisar: 'review',
  revisao: 'review',
  codigo: 'code',
  teste: 'test testing',
  testar: 'test testing',
  testes: 'test testing',
  erro: 'error bug debug',
  depurar: 'debug debugging',
  corrigir: 'fix bug',
  escrever: 'write writing',
  escrita: 'writing prose',
  texto: 'text writing prose',
  resumir: 'summarize summary',
  resumo: 'summary',
  tarefa: 'task tasks',
  tarefas: 'task tasks',
  agenda: 'calendar schedule',
  calendario: 'calendar',
  arquivo: 'file',
  arquivos: 'files',
  imagem: 'image',
  pagina: 'page web',
  site: 'website web page',
  tela: 'screen ui design',
  marca: 'brand',
  acessibilidade: 'accessibility',
  seguranca: 'security',
  plano: 'plan',
  planejar: 'plan planning',
  pesquisar: 'research search',
  pesquisa: 'research',
  navegador: 'browser chrome',
  banco: 'database bank',
  dados: 'data',
  arquitetura: 'architecture',
  implantar: 'deploy',
  publicar: 'publish deploy',
  incidente: 'incident',
  documentacao: 'documentation docs',
  ferramenta: 'tool',
  memoria: 'memory',
  contexto: 'context',
  gastar: 'cost waste',
  atalho: 'keyboard shortcut keybindings',
  componente: 'component',
  prototipo: 'prototype mockup',
  email: 'email mail gmail',
  vaga: 'job',
  vagas: 'job jobs',
  humano: 'human',
  traduzir: 'translate',
  video: 'video',
  aplicativo: 'app application',
  celular: 'mobile phone android iphone',
};
const fold = x =>
    x
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, ''),
  stem = w =>
    w.length > 5
      ? w.replace(/(ations?|ings?|ers?|es|s|ed|acoes|acao|ar|er|ir|ando|endo)$/, '')
      : w.replace(/s$/, '');
const VERB = Object.keys(PTEN)
    .filter(k => /[aei]r$/.test(k))
    .map(k => [k.slice(0, -2), k]),
  toEn = w =>
    PTEN[
      [w, w.replace(/s$/, ''), VERB.find(([p]) => w.startsWith(p))?.[1]].find(
        k => k && Object.hasOwn(PTEN, k),
      )
    ]; // revise, revisando e revisar dão no mesmo
const words = (x, mix) => {
  const o = [];
  for (const w of fold(x).match(/[\p{L}\p{N}]{3,}/gu) || []) {
    if (STOP.has(w)) continue;
    o.push(stem(w));
    if (mix) for (const y of toEn(w)?.split(' ') || []) o.push(stem(y));
  }
  return o;
};
const contest = q => {
  // TF-IDF: palavra rara em comum vale mais; o nome da peça pesa o dobro
  const L = G.nodes
      .filter(
        n =>
          /skill|agent/.test(n.type) &&
          !n.off &&
          !n.manual &&
          n.vis !== 'user-invocable-only' &&
          !/subagente|sumido/.test(n.note),
      )
      .map(n => ({
        n,
        name: new Set(words(n.label)),
        set: new Set([...words(n.label), ...(n.vis === 'name-only' ? [] : words(n.description))]),
      })),
    df = new Map();
  for (const x of L) for (const w of x.set) df.set(w, (df.get(w) || 0) + 1);
  const Q = [...new Set(words(q, 1))];
  return L.map(x => {
    const hit = Q.filter(w => x.set.has(w));
    return {
      n: x.n,
      hit,
      s:
        hit.reduce((t, w) => t + Math.log(1 + L.length / df.get(w)) * (x.name.has(w) ? 2 : 1), 0) /
        Math.sqrt(8 + x.set.size),
    };
  })
    .filter(x => x.s > 0)
    .sort((a, b) => b.s - a.s);
};
const promptTab = () =>
  `<div class="det"><label class="fd2">Escreva um pedido como você faria ao Claude<textarea id="pq" rows="3" placeholder="Revise este código antes do merge"></textarea></label><div id="pr" aria-live="polite"></div><p class="meta">É uma estimativa por palavras em comum entre o pedido e as descrições, com um pequeno dicionário de português para inglês. O modelo lê o sentido e a conversa inteira, então a escolha real pode ser outra.</p></div>`;
const ask = () => {
  const R = contest(asked),
    e = $('pr');
  if (!asked.trim()) {
    e.innerHTML = '';
    return;
  }
  if (!R.length) {
    e.innerHTML =
      '<p><b>Nenhuma skill ou agente tem palavras em comum com este pedido.</b></p><p class="meta">Se você esperava uma, veja se a descrição dela usa os termos que você usa.</p>';
    return;
  }
  const tie = R.filter(x => x.s >= R[0].s * 0.85),
    m = R[0].s;
  e.innerHTML = `<h2 class="sec">${tie.length > 1 ? `${tie.length} disputam este pedido` : `${esc(R[0].n.name)} sai na frente`}</h2>${tie.length > 1 ? '<p class="meta">As pontuações estão a menos de 15% da primeira. Descrições mais específicas ajudam o modelo a separar.</p>' : ''}<div class="rk">${R.slice(
    0,
    8,
  )
    .map(
      x =>
        `<button class="cost" data-id="${esc(x.n.id)}"><span>${esc(x.n.name)}<small class="wh">${esc([...new Set(x.hit)].slice(0, 6).join(', '))}</small></span><b>${Math.round((x.s / m) * 100)}</b><i style="width:${(x.s / m) * 100}%"></i></button>`,
    )
    .join(
      '',
    )}</div>${tie.length > 1 ? `<button data-cmp="${esc(tie[0].n.id)}" data-with="${esc(tie[1].n.id)}">Comparar as duas primeiras</button>` : ''}`;
};
