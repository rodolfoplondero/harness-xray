/* ---- Troncos: com o mapa inteiro à vista, um traço por par de áreas; as linhas de cada peça aparecem ao tocar ou aproximar ---- */
let trunks = [];
const portOf = n => (n.type === 'core' ? n : LOBES[n.lobe].port);
const bundle = edges => {
  const pairs = new Map();
  for (const e of edges) {
    if (!(e.weight > 0) || e.a.lobe === e.b.lobe) continue;
    const swap = String(e.a.lobe) > String(e.b.lobe),
      [a, b] = swap ? [e.b, e.a] : [e.a, e.b],
      key = `${a.lobe} ${b.lobe}`;
    if (!pairs.has(key))
      pairs.set(key, { a: portOf(a), b: portOf(b), n: 0, way: 0, lobes: [a.lobe, b.lobe] });
    const t = pairs.get(key),
      from = calls(e)?.[0];
    t.n++;
    if (from) t.way += from === a ? 1 : -1; // o sentido do pulso é o da maioria das chamadas
  }
  return [...pairs.values()];
};
const thick = t => Math.min(8, 1 + Math.log2(t.n)) * (W < 500 ? 0.6 : 1);
// 0 com o mapa inteiro à vista, 1 de perto
const closeUp = () => Math.max(0, Math.min(1, (v.k - 1.5) * 2.5));
const drawTrunks = px => {
  const alpha = (0.34 - 0.26 * dim) * (1 - closeUp());
  if (alpha <= 0) return;
  const ends = new Set();
  c.strokeStyle = C.ink;
  c.globalAlpha = alpha;
  for (const t of trunks) {
    const p = new Path2D();
    curve(p, t);
    c.lineWidth = thick(t) * px;
    c.stroke(p);
    ends.add(t.a).add(t.b);
  }
  c.fillStyle = C.ink;
  c.globalAlpha = alpha * 2;
  for (const { x, y } of ends) c.fillRect(x - 3 * px, y - 3 * px, 6 * px, 6 * px);
};
