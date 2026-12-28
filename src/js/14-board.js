/* ---- Cards: the same reading as the map on a floor plan, with one card per area linked to the center ---- */
const COLUMNS = [
  ['frontal', 'temporal', 'amygdala', 'brainstem'],
  ['callosum', 'thalamus'],
  ['parietal', 'occipital', 'cerebellum'],
];
const AREA_ICON = {
  frontal: 'skill',
  parietal: 'mcp',
  occipital: 'agent',
  callosum: 'plugin',
  thalamus: 'config',
  amygdala: 'permission',
  temporal: 'memory',
  cerebellum: 'tool',
  brainstem: 'hook',
};
const onBoard = () => $('main').dataset.view === 'cards';
let alerts = [];
const alertsOf = list => {
  const idle = n => G.used && n.main && !n.off && !n.uses && /^(skill|command|agent|mcp)$/.test(n.type);
  return [
    ['Broken', 'The scan found a problem in the declaration.', list.filter(n => n.issues.length)],
    [
      'Duplicate or similar',
      'The text or the endpoint repeats in another piece.',
      list.filter(n => G.dup.ring.has(n)),
    ],
    ['Unused', 'No calls in the chosen period.', list.filter(idle)],
    ['Disabled', 'Installed, but not loaded into the session.', list.filter(n => n.off)],
  ].filter(([, , l]) => l.length);
};
const rows = list => {
  const used = list.some(n => n.uses && !n.off),
    value = n =>
      used ? n.uses : n.links.filter(e => e.kind !== 'core' && e.weight > 0 && connects(e)).length,
    top = list
      .filter(n => !n.off && value(n))
      .sort((a, b) => value(b) - value(a))
      .slice(0, 4);
  if (!top.length) return '';
  return `<h3>${used ? 'Most used' : 'Most connected'}</h3>${top
    .map(
      n =>
        `<button class="br" data-id="${esc(n.id)}"><span>${icon(n)}${esc(n.label)}</span><b>${nf(value(n))}</b><i style="width:${(value(n) / value(top[0])) * 100}%"></i></button>`,
    )
    .join('')}`;
};
// what is disabled closes the card, in gray and without a bar
const resting = list => {
  const off = list.filter(n => n.off).slice(0, 3);
  return off.length
    ? `<h3>${T('Disabled', 'pieces')}</h3>${off.map(n => `<button class="br off" data-id="${esc(n.id)}"><span>${icon(n)}${esc(n.label)}</span></button>`).join('')}`
    : '';
};
// the other areas linked to these pieces, from the most linked to the least
const nearby = list => {
  const count = {};
  for (const n of list)
    for (const e of n.links) {
      const { lobe } = e.a === n ? e.b : e.a;
      if (e.weight > 0 && connects(e) && lobe && lobe !== n.lobe) count[lobe] = (count[lobe] || 0) + 1;
    }
  return Object.entries(count).sort((a, b) => b[1] - a[1]);
};
const tile = k => {
  const list = G.nodes.filter(n => inView(n) && n.lobe === k),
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
      ? `${tokens ? `<p>~${nf(tokens)} fixed tokens</p>` : ''}${warn.length ? `<div class="tw">${warn.join('')}</div>` : ''}${rows(list)}${resting(list)}${joined.length ? `<p>Linked to ${joined.join(', ')}</p>` : ''}`
      : `<p>${G.nodes.some(n => n.lobe === k) ? 'No piece with these filters.' : 'No pieces in the scan.'}</p>`
  }</div></section>`;
};
const board = () => {
  $('legend2').innerHTML = G.mixed ? PROJECT_KEY : '';
  $('tiles').innerHTML = $('wires').innerHTML = '';
  if (!onBoard()) return;
  alerts = [];
  const h = health(undefined, inReach),
    hub = `<button class="hub" data-area="core"><span>Your harness</span><b>${h.score}</b><small>out of 100 in health</small><small>${pl(countOf(reach), 'piece', 'pieces')}${{ user: ' from the user', project: ' from the project' }[reach] ?? ''}</small><!--review--></button>`;
  const page = COLUMNS.map(
    (keys, i) => `<div>${keys.map((k, j) => (i === 1 && j === 1 ? hub : '') + tile(k)).join('')}</div>`,
  ).join('');
  const review = new Set(alerts.flatMap(a => a.list)).size;
  $('tiles').innerHTML = page.replace('<!--review-->', review ? `<em>${nf(review)} to review</em>` : '');
  wires();
};
// the cards' pulses look like the map's: three tail bands, two halos and the white head
const LAYERS = ['halo', 'halo near', 'tail', 'tail mid', 'tail end', 'head'];
// they run while the cards are on screen; the browser already stops everything when the tab is hidden
new IntersectionObserver(l => $('wires').classList.toggle('live', l.at(-1).isIntersecting)).observe(
  $('board'),
);
const trace = line => 'M' + line.map(p => p.join(' ')).join('L');
const span = line =>
  line.slice(1).reduce((t, [x, y], i) => t + Math.abs(x - line[i][0]) + Math.abs(y - line[i][1]), 0);
// right-angle wires between the center and each card; on a narrow screen, one rail on the left per direction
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
      // as on the map: the model calls the area, or the area acts on the model
      const inward = !LOBES[q.k].types.some(type => CALLED.test(type));
      let line; // from the center to the card
      if (rail) {
        const x = q.left - (inward ? 13 : 27),
          from = hub.bottom - (inward ? 24 : 48);
        line = [
          [hub.left, from],
          [x, from],
          [x, y],
          [q.left, y],
        ];
      } else if (q.left < middle && q.right > middle) {
        const up = q.bottom <= hub.top;
        line = [
          [middle, up ? hub.top : hub.bottom],
          [middle, up ? q.bottom : q.top],
        ];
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
      }
      const [px, py] = line.at(-1),
        d = trace(line);
      if (inward) line.reverse();
      lines.push(line);
      return `<g style="--a:var(--${q.k})"><path d="${d}"/><circle cx="${px}" cy="${py}" r="6"/></g>`;
    })
    .join('');
  // the dashes of each wire split its length into equal parts: all carry the same number of pulses, which leave and arrive together
  const pulse = (layer, line) =>
    `<path class="go ${layer}" style="--n:${span(line) / PULSE.train}px;animation-duration:${PULSE.card / PULSE.train}s" d="${trace(line)}"/>`;
  $('wires').innerHTML = base + LAYERS.map(x => lines.map(line => pulse(x, line)).join('')).join('');
};
$('board').onclick = e => {
  const b = e.target.closest('button');
  if (!b) return;
  if (b.dataset.id) return pick(byId.get(b.dataset.id));
  look0 = place();
  clear();
  if (b.dataset.lobe) lobeSel = b.dataset.lobe;
  else if (b.dataset.alert) look = alerts[b.dataset.alert];
  else {
    tab = 'summary';
    if (narrow.matches) view('list');
  }
  focus();
  panel();
  if (lobeSel || look) reveal();
};
new ResizeObserver(() => onBoard() && wires()).observe($('board'));
