/* ---- Map shape: the brain or a wheel, with one slice per area ---- */
const SHAPE_KEY = 'harness-shape-v1',
  BRAIN = {
    core: [...CORE],
    areas: Object.fromEntries(Object.entries(LOBES).map(([k, { d, s, at }]) => [k, { d, s, at }])),
  },
  SLICES = [
    'frontal',
    'parietal',
    'callosum',
    'occipital',
    'cerebellum',
    'brainstem',
    'temporal',
    'amygdala',
    'thalamus',
  ];
const tags = new Map(); // where the name of each area is, on the map
let shape = 'brain';
try {
  if (localStorage.getItem(SHAPE_KEY) === 'wheel') shape = 'wheel';
} catch {}

const wheel = nodes => {
  const core = [500, 410],
    at = (r, a) => [core[0] + r * Math.cos(a), core[1] + r * Math.sin(a)],
    // the slice grows with the count, but none disappears next to a huge area
    share = k => Math.max(1, nodes.length * 0.04, nodes.filter(n => lobeOf[n.type] === k).length) ** 0.72,
    total = SLICES.reduce((t, k) => t + share(k), 0),
    areas = {};
  let turn = 2.76;
  for (const k of SLICES) {
    const a = turn + 0.02,
      b = (turn += (share(k) / total) * 2 * Math.PI) - 0.02,
      big = b - a > Math.PI ? 1 : 0,
      [x, y] = at(372, (a + b) / 2);
    areas[k] = {
      d: `M${at(118, a + 0.02)}L${at(385, a)}A385 385 0 ${big} 1 ${at(385, b)}L${at(118, b - 0.02)}A118 118 0 ${big} 0 ${at(118, a + 0.02)}Z`,
      s: '',
      at: [x, y + 5],
    };
  }
  return { core, areas };
};
const layAreas = nodes => {
  const { core, areas } = shape === 'wheel' ? wheel(nodes) : BRAIN;
  Object.assign(CORE, core);
  for (const k in LOBES) {
    Object.assign(LOBES[k], areas[k]);
    PATH[k] = [new Path2D(LOBES[k].d), new Path2D(LOBES[k].s)];
    tags.delete(k);
  }
  pressed();
};
$('shapes').onclick = e => {
  const k = e.target.dataset.shape;
  if (e.target.dataset.v) return view('cards');
  if (!k) return;
  if (onBoard()) view('map');
  if (k === shape) return;
  shape = k;
  try {
    localStorage.setItem(SHAPE_KEY, k);
  } catch {}
  if (raw0) build(raw0, true);
  fit();
};
