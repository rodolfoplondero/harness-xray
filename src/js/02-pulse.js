/* ---- Pulses: light that runs along every visible connection, and stops by itself ---- */
const PULSE = { trip: 2.4, card: 7.2, train: 3, pick: 7.2, tail: 0.07, steps: 6, most: 600, glow: 0.55 };
let pulses = [],
  began = 0,
  ends = 0;
const inert = () => calm.matches || inList() || onBoard();
const CALLED = /^(skill|command|agent|workflow|plugin|mcp|tool)$/;
// direction of the pulse: from the caller to the called; with no call, from the one that acts to the one that receives
const course = ({ kind, a, b }) => {
  if (kind === 'triggers') return [b, a]; // the tool runs and calls the hook that watches it
  if (kind === 'core' && !CALLED.test(b.type)) return [b, a]; // memory, settings and hooks act on the model
  return [a, b];
};
// every connection pulses; only on huge maps the most called pieces are kept
const courses = edges =>
  [...edges]
    .sort((x, y) => course(y)[1].uses - course(x)[1].uses)
    .slice(0, PULSE.most)
    .map(e => ({ e, back: course(e)[0] !== e.a }));
const fire = (list, seconds) => {
  pulses = [];
  if (inert()) return;
  // several per connection, in waves: each wave leaves and arrives at the same time on all of them, near or far
  const train = Math.max(1, Math.min(PULSE.train, Math.floor(PULSE.most / list.length)));
  pulses = Array.from({ length: train }, (_, i) => ({ list, wait: i / train }));
  if (!list.length) return;
  began = last = performance.now();
  ends = began + seconds * 1000;
  wake();
};
const along = ({ e, back }, u) => {
  if (back) u = 1 - u;
  const [x, y] = bend(e),
    w = 1 - u;
  return [w * w * e.a.x + 2 * w * u * x + u * u * e.b.x, w * w * e.a.y + 2 * w * u * y + u * u * e.b.y];
};
// one stroke per band of the tail: the cost does not grow with the number of pulses
const drawPulses = (now, px) => {
  if (!pulses.length) return false;
  if (now >= ends || inert()) {
    pulses = [];
    return true;
  }
  const seconds = (now - began) / 1000,
    fade = PULSE.glow * Math.min(1, seconds / 0.2, (ends - now) / 300),
    dot = (on ? 1.3 : 0.9) * px, // over a line that is already red, the head has to be larger to show
    points = [];
  const trips = (ends - began) / 1000 / PULSE.trip,
    waves = pulses.flatMap(({ list, wait }) => {
      const turn = seconds / PULSE.trip - wait;
      // a wave only leaves if it still has time to arrive
      return turn < 0 || Math.floor(turn) + wait + 1 > trips
        ? []
        : [{ list, u: (turn % 1) * (1 + PULSE.tail) }];
    });
  for (let s = 0; s < PULSE.steps; s++) {
    const band = new Path2D();
    for (const { list, u } of waves) {
      const end = Math.min(1, u - (s * PULSE.tail) / PULSE.steps),
        start = Math.max(0, u - ((s + 1) * PULSE.tail) / PULSE.steps);
      if (end <= start) continue;
      for (const p of list) {
        const head = along(p, end);
        band.moveTo(...along(p, start));
        band.lineTo(...head);
        if (!s) points.push(head);
      }
    }
    c.globalAlpha = fade * (1 - s / PULSE.steps) ** 1.5;
    c.strokeStyle = C.hot;
    c.lineWidth = px * (2 - 0.2 * s);
    c.stroke(band);
  }
  // halo around the head of each pulse, smaller when there are many
  const discs = (r, color, alpha) => {
    const p = new Path2D();
    for (const [x, y] of points) {
      p.moveTo(x + r, y);
      p.arc(x, y, r, 0, 7);
    }
    c.globalAlpha = fade * alpha;
    c.fillStyle = color;
    c.fill(p);
  };
  const halo = (pulses.length > 150 ? 0.6 : 1) * px;
  discs(5 * halo, C.hot, 0.12);
  discs(3 * halo, C.hot, 0.25);
  discs(dot, '#fff', 1);
  return true;
};
