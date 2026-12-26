/* ---- Pulsos: luz que corre pelas conexões reais, da origem ao destino, e para sozinha ---- */
const PULSE = { trip: 2.2, tail: 0.14, steps: 6, most: 40, open: 2.4, pick: 7, glow: 0.8 };
let pulses = [],
  began = 0,
  ends = 0;
const inert = () => calm.matches || inList();
// conexão mais usada leva mais pulsos; acima do limite, ficam as de maior peso
const fire = (edges, seconds, most = PULSE.most) => {
  pulses = [];
  if (inert()) return;
  const list = edges.length > most ? [...edges].sort((a, b) => b.weight - a.weight) : edges;
  for (const e of list.slice(0, most)) {
    const n = e.kind === 'usage' ? Math.min(2, 1 + Math.floor(Math.log10(Math.max(1, e.weight)))) : 1;
    const phase = Math.random();
    for (let i = 0; i < n; i++) pulses.push({ e, at: (phase + i / n) % 1 });
  }
  began = last = performance.now();
  ends = began + seconds * 1000;
  wake();
};
const along = (e, u) => {
  const [x, y] = bend(e),
    w = 1 - u;
  return [w * w * e.a.x + 2 * w * u * x + u * u * e.b.x, w * w * e.a.y + 2 * w * u * y + u * u * e.b.y];
};
// um traço por faixa da cauda: o custo não cresce com o número de pulsos
const drawPulses = (now, px) => {
  if (!pulses.length) return false;
  if (now >= ends || inert()) {
    pulses = [];
    return true;
  }
  const seconds = (now - began) / 1000,
    fade = PULSE.glow * Math.min(1, seconds / 0.6, (ends - now) / 1200),
    heads = new Path2D();
  for (let s = 0; s < PULSE.steps; s++) {
    const band = new Path2D();
    for (const { e, at } of pulses) {
      const u = ((seconds / PULSE.trip + at) % 1) * (1 + PULSE.tail),
        end = Math.min(1, u - (s * PULSE.tail) / PULSE.steps),
        start = Math.max(0, u - ((s + 1) * PULSE.tail) / PULSE.steps);
      if (end <= start) continue;
      const head = along(e, end);
      band.moveTo(...along(e, start));
      band.lineTo(...head);
      if (!s) {
        heads.moveTo(head[0] + 1.2 * px, head[1]);
        heads.arc(...head, 1.2 * px, 0, 7);
      }
    }
    c.globalAlpha = fade * (1 - s / PULSE.steps) ** 1.5;
    c.strokeStyle = C.hot;
    c.lineWidth = px * (3.2 - 0.3 * s);
    c.stroke(band);
  }
  c.globalAlpha = fade;
  c.fillStyle = '#fff';
  c.fill(heads);
  return true;
};
