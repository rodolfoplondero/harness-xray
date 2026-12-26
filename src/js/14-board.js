/* ---- Cartões: a mesma leitura do mapa em uma planta, com um cartão por área ligado ao centro ---- */
const COLUMNS = [
  ['frontal', 'temporal', 'amigdala', 'tronco'],
  ['caloso', 'talamo'],
  ['parietal', 'occipital', 'cerebelo'],
];
const AREA_ICON = {
  frontal: 'skill',
  parietal: 'mcp',
  occipital: 'agent',
  caloso: 'plugin',
  talamo: 'config',
  amigdala: 'permission',
  temporal: 'memory',
  cerebelo: 'tool',
  tronco: 'hook',
};
const onBoard = () => $('main').dataset.view === 'cartoes';
let alerts = [];
const alertsOf = list => {
  const idle = n => G.used && n.main && !n.off && !n.uses && /^(skill|command|agent|mcp)$/.test(n.type);
  return [
    ['Quebradas', 'O scan achou um problema na declaração.', list.filter(n => n.issues.length)],
    [
      'Duplicadas ou parecidas',
      'O texto ou o endereço se repete em outra peça.',
      list.filter(n => G.dup.ring.has(n)),
    ],
    ['Sem uso', 'Nenhuma chamada no período escolhido.', list.filter(idle)],
    ['Desativadas', 'Estão instaladas, mas não entram na sessão.', list.filter(n => n.off)],
  ].filter(([, , l]) => l.length);
};
const rows = list => {
  const used = list.some(n => n.uses),
    value = n => (used ? n.uses : n.links.filter(e => e.kind !== 'core' && e.weight > 0).length),
    top = list
      .filter(value)
      .sort((a, b) => value(b) - value(a))
      .slice(0, 4);
  if (!top.length) return '';
  return `<h3>${used ? 'Mais usadas' : 'Mais conectadas'}</h3>${top
    .map(
      n =>
        `<button class="br" data-id="${esc(n.id)}"><span>${icon(n)}${esc(n.label)}</span><b>${nf(value(n))}</b><i style="width:${(value(n) / value(top[0])) * 100}%"></i></button>`,
    )
    .join('')}`;
};
// as outras áreas ligadas a estas peças, da mais ligada para a menos
const nearby = list => {
  const count = {};
  for (const n of list)
    for (const e of n.links) {
      const { lobe } = e.a === n ? e.b : e.a;
      if (e.weight > 0 && lobe && lobe !== n.lobe) count[lobe] = (count[lobe] || 0) + 1;
    }
  return Object.entries(count).sort((a, b) => b[1] - a[1]);
};
const tile = k => {
  const list = G.nodes.filter(n => n.lobe === k),
    tokens = list.reduce((t, n) => t + (n.off ? 0 : n.tokens), 0),
    joined = nearby(list)
      .slice(0, 3)
      .map(([lobe, n]) => `${LOBES[lobe].what} (${nf(n)})`);
  const warn = alertsOf(list).map(([title, text, l]) => {
    const i = alerts.push({ title: `${LOBES[k].what}: ${title.toLowerCase()}`, text, list: l, max: 0 }) - 1;
    return `<button data-alert="${i}">${title} <b>${nf(l.length)}</b></button>`;
  });
  return `<section class="tile" data-area="${k}" style="--a:var(--${k})">
  <button class="th" data-lobe="${k}"><svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path d="${ICON[AREA_ICON[k]]}"/></svg><span>${LOBES[k].what}</span><b>${nf(list.length)}</b></button>
  <div class="tb">${
    list.length
      ? `${tokens ? `<p>~${nf(tokens)} tokens fixos</p>` : ''}${warn.length ? `<div class="tw">${warn.join('')}</div>` : ''}${rows(list)}${joined.length ? `<p>Ligada a ${joined.join(', ')}</p>` : ''}`
      : '<p>Nenhuma peça no scan.</p>'
  }</div></section>`;
};
const board = () => {
  $('tiles').innerHTML = $('wires').innerHTML = '';
  if (!onBoard()) return;
  alerts = [];
  const h = health(),
    hub = `<button class="hub" data-area="core"><span>Seu harness</span><b>${h.score}</b><small>de 100 em saúde</small><small>${pl(G.nodes.length - 1, 'peça', 'peças')}</small><!--review--></button>`;
  const page = COLUMNS.map(
    (keys, i) => `<div>${keys.map((k, j) => (i === 1 && j === 1 ? hub : '') + tile(k)).join('')}</div>`,
  ).join('');
  const review = new Set(alerts.flatMap(a => a.list)).size;
  $('tiles').innerHTML = page.replace('<!--review-->', review ? `<em>${nf(review)} para revisar</em>` : '');
  wires();
  $('tiles')
    .querySelectorAll('.tile')
    .forEach(el => seen.observe(el));
};
// os pulsos dos cartões têm o desenho dos do mapa: três faixas de cauda, dois halos e a cabeça branca
const BEAT = 90; // distância entre pulsos, a mesma do tracejado em style.css
const LAYERS = ['halo', 'halo near', 'tail', 'tail mid', 'tail end', 'head'];
let rest;
// começa ao abrir, ao tocar e quando um cartão entra na tela; depois para sozinho
const beat = () => {
  if (calm.matches || !onBoard()) return;
  const box = $('wires');
  box.classList.add('run', 'live');
  clearTimeout(rest);
  rest = setTimeout(() => {
    box.classList.remove('live');
    rest = setTimeout(() => box.classList.remove('run'), 1200);
  }, PULSE.pick * 1000);
};
const seen = new IntersectionObserver(l => l.some(x => x.isIntersecting) && beat());
const trace = line => 'M' + line.map(p => p.join(' ')).join('L');
const span = line =>
  line.slice(1).reduce((t, [x, y], i) => t + Math.abs(x - line[i][0]) + Math.abs(y - line[i][1]), 0);
// fios em ângulo reto, do centro a cada cartão; em tela estreita, um trilho à esquerda
const wires = () => {
  const box = $('board').getBoundingClientRect();
  if (!box.width) return;
  const place = el => {
    const r = el.getBoundingClientRect();
    return {
      left: r.left - box.left,
      right: r.right - box.left,
      top: r.top - box.top,
      bottom: r.bottom - box.top,
    };
  };
  const hub = place($('tiles').querySelector('.hub')),
    tiles = [...$('tiles').querySelectorAll('.tile')].map(el => ({ k: el.dataset.area, ...place(el) })),
    rail = tiles.every(q => near(q.left, tiles[0].left, 1)),
    middle = (hub.left + hub.right) / 2,
    lanes = { left: 0, right: 0 };
  const lines = [];
  const base = tiles
    .map(q => {
      const y = q.top + 24;
      let line, inside; // do centro ao cartão; inside aponta para dentro dele
      if (rail) {
        const x = q.left - 14;
        line = [
          [hub.left, hub.bottom - 24],
          [x, hub.bottom - 24],
          [x, y],
          [q.left, y],
        ];
        inside = [1, 0];
      } else if (q.left < middle && q.right > middle) {
        const up = q.bottom <= hub.top;
        line = [
          [middle, up ? hub.top : hub.bottom],
          [middle, up ? q.bottom : q.top],
        ];
        inside = [0, up ? -1 : 1];
      } else {
        const side = q.right < middle ? 'left' : 'right',
          way = side === 'left' ? -1 : 1,
          lane = lanes[side]++,
          x = hub[side] + way * (12 + lane * 6),
          from = hub.top + 24 + lane * 18;
        line = [
          [hub[side], from],
          [x, from],
          [x, y],
          [side === 'left' ? q.right : q.left, y],
        ];
        inside = [way, 0];
      }
      // o modelo chama a área, ou a área age sobre o modelo
      const inward = !LOBES[q.k].types.some(type => CALLED.test(type)),
        [px, py] = line.at(-1),
        d = trace(line);
      if (inward) {
        // sai de trás do cartão, para que todos cheguem ao centro no mesmo compasso
        const extra = BEAT - (span(line) % BEAT);
        line.push([px + inside[0] * extra, py + inside[1] * extra]);
        line.reverse();
      }
      lines.push(trace(line));
      return `<g style="--a:var(--${q.k})"><path d="${d}"/><circle cx="${px}" cy="${py}" r="6"/></g>`;
    })
    .join('');
  // um só traço por camada: onde os fios se juntam, o brilho não se acumula
  $('wires').innerHTML = base + LAYERS.map(x => `<path class="go ${x}" d="${lines.join('')}"/>`).join('');
};
$('board').onclick = e => {
  const b = e.target.closest('button');
  if (!b) return;
  beat();
  if (b.dataset.id) return pick(byId.get(b.dataset.id));
  look0 = place();
  clear();
  if (b.dataset.lobe) lobeSel = b.dataset.lobe;
  else if (b.dataset.alert) look = alerts[b.dataset.alert];
  else {
    tab = 'resumo';
    if (narrow.matches) view('lista');
  }
  focus();
  panel();
  if (lobeSel || look) reveal();
};
new ResizeObserver(() => onBoard() && wires()).observe($('board'));
