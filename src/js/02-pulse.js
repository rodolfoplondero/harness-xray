/* ---- Pulsos: luz que corre por toda conexão à vista, e para sozinha ---- */
const PULSE = { trip: 3, train: 3, tail: 0.07, steps: 6, most: 600, pick: 7, glow: 0.8 };
let pulses = [],
  began = 0,
  ends = 0;
const inert = () => calm.matches || inList() || onBoard();
const CALLED = /^(skill|command|agent|workflow|plugin|mcp|tool)$/;
// sentido do pulso: de quem chama para quem é chamado; sem chamada, de quem age para quem recebe
const course = ({ kind, a, b }) => {
  if (kind === 'triggers') return [b, a]; // a tool roda e chama o hook que a vigia
  if (kind === 'core' && !CALLED.test(b.type)) return [b, a]; // memória, configurações e hooks agem sobre o modelo
  return [a, b];
};
// todas as conexões pulsam; só em mapas enormes ficam as peças mais chamadas
const courses = edges =>
  [...edges]
    .sort((x, y) => course(y)[1].uses - course(x)[1].uses)
    .slice(0, PULSE.most)
    .map(e => ({ e, back: course(e)[0] !== e.a }));
const fire = (list, seconds) => {
  pulses = [];
  if (inert()) return;
  // vários pulsos por conexão, a distâncias iguais; com muitas conexões, um em cada
  const train = list.length > 80 ? 1 : PULSE.train;
  pulses = list.flatMap(p => {
    const wait = Math.random() * 0.3; // para que as conexões não pulsem todas juntas
    return Array.from({ length: train }, (_, i) => ({ ...p, wait: wait + i / train }));
  });
  if (!pulses.length) return;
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
// um traço por faixa da cauda: o custo não cresce com o número de pulsos
const drawPulses = (now, px) => {
  if (!pulses.length) return false;
  if (now >= ends || inert()) {
    pulses = [];
    return true;
  }
  const seconds = (now - began) / 1000,
    fade = PULSE.glow * Math.min(1, seconds / 0.6, (ends - now) / 1200),
    dot = (on ? 1.8 : 1.2) * px, // sobre linha já vermelha, a cabeça precisa ser maior para aparecer
    points = [];
  for (let s = 0; s < PULSE.steps; s++) {
    const band = new Path2D();
    for (const p of pulses) {
      const turn = seconds / PULSE.trip - p.wait;
      if (turn < 0) continue; // ainda não saiu de quem chama
      const u = (turn % 1) * (1 + PULSE.tail),
        end = Math.min(1, u - (s * PULSE.tail) / PULSE.steps),
        start = Math.max(0, u - ((s + 1) * PULSE.tail) / PULSE.steps);
      if (end <= start) continue;
      const head = along(p, end);
      band.moveTo(...along(p, start));
      band.lineTo(...head);
      if (!s) {
        points.push(head);
      }
    }
    c.globalAlpha = fade * (1 - s / PULSE.steps) ** 1.5;
    c.strokeStyle = C.hot;
    c.lineWidth = px * (3.2 - 0.3 * s);
    c.stroke(band);
  }
  // halo em volta da cabeça de cada pulso, menor quando há muitos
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
  discs(8 * halo, C.hot, 0.16);
  discs(4.8 * halo, C.hot, 0.32);
  discs(dot, '#fff', 1);
  return true;
};
