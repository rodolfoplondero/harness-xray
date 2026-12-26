/* ---- Pulsos: luz que corre de quem chama para quem é chamado, e para sozinha ---- */
const PULSE = { trip: 3, train: 3, tail: 0.07, steps: 6, most: 40, open: 4, pick: 7, glow: 0.8 };
let pulses = [],
  began = 0,
  ends = 0;
const inert = () => calm.matches || inList() || onBoard();
const CALLED = /^(skill|command|agent|workflow|plugin|mcp|tool)$/;
// de quem chama para quem é chamado; null quando a conexão não é uma chamada
const calls = e =>
  ({
    core: CALLED.test(e.b.type) && [e.a, e.b], // o modelo aciona; memória e configurações só são lidas
    contains: [e.a, e.b], // o pedido chega à peça pelo plugin
    references: [e.a, e.b],
    triggers: [e.b, e.a], // a tool roda e chama o hook que a vigia
  })[e.kind] || null; // "seguido por", "declara" e "regula" não são chamadas
// as peças mais chamadas primeiro, até o limite
const called = edges =>
  edges
    .filter(calls)
    .sort((x, y) => calls(y)[1].uses - calls(x)[1].uses)
    .slice(0, PULSE.most)
    .map(e => ({ e, back: calls(e)[0] !== e.a }));
const fire = (list, seconds) => {
  pulses = [];
  if (inert()) return;
  // vários pulsos por conexão, a distâncias iguais
  pulses = list.flatMap(p => {
    const phase = Math.random();
    return Array.from({ length: PULSE.train }, (_, i) => ({ ...p, at: phase + i / PULSE.train }));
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
    heads = new Path2D();
  for (let s = 0; s < PULSE.steps; s++) {
    const band = new Path2D();
    for (const p of pulses) {
      const u = ((seconds / PULSE.trip + p.at) % 1) * (1 + PULSE.tail),
        end = Math.min(1, u - (s * PULSE.tail) / PULSE.steps),
        start = Math.max(0, u - ((s + 1) * PULSE.tail) / PULSE.steps);
      if (end <= start) continue;
      const head = along(p, end);
      band.moveTo(...along(p, start));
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
