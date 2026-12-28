/* ---- Wave: climbs the map while it is created or updated ---- */
const RISE = 1400, // ms per climb, as in the CSS
  TAIL = 170, // glow behind the crest, in px
  SWELL = 7;
let wave = null,
  sweeps = 0,
  calmDown = 0;
const sweep = work => {
  const el = $('wave'),
    shownNow = [cv, $('board'), $('side')].find(x => x.getBoundingClientRect().width),
    area = shownNow.getBoundingClientRect(),
    top = Math.max(area.top, 0),
    bottom = shownNow === cv ? Math.min(area.bottom, innerHeight) : innerHeight;
  el.style.cssText = `left:${area.left}px;top:${top}px;width:${area.width}px;height:${Math.max(120, bottom - top)}px`;
  el.classList.toggle('onmap', shownNow === cv);
  el.hidden = false;
  clearTimeout(calmDown);
  sweeps++;
  wave = { began: wave?.began ?? performance.now() };
  wake();
  // one last climb: the new map below the crest, the old one above
  const stop = () => {
    if (--sweeps) return;
    const old = !inert() && photo();
    wave = { began: performance.now(), last: true, old };
    for (const a of el.getAnimations({ subtree: true })) a.currentTime = 0;
    calmDown = setTimeout(() => {
      el.hidden = true;
      wave = null;
      wake();
    }, RISE);
    wake();
  };
  work.then(stop, stop);
  return work;
};
// the map still on screen, without the wave
const photo = () => {
  if (wave.drawn) {
    wave = null;
    draw(0, performance.now());
  }
  const p = document.createElement('canvas');
  p.width = cv.width;
  p.height = cv.height;
  p.getContext('2d').drawImage(cv, 0, 0);
  return p;
};
const crestAt = now => {
  const u = (now - wave.began) / RISE;
  return H + SWELL - (wave.last ? Math.min(1, u) : u % 1) * (H + TAIL + 2 * SWELL);
};
// the crest, or the area between it and `to`
const slope = (now, to) => {
  const p = new Path2D(),
    y = crestAt(now);
  for (let x = 0; x < W + 8; x += 8) p.lineTo(x, y + SWELL * Math.sin(x / 30 + now / 160));
  if (to) {
    p.lineTo(W + 8, to);
    p.lineTo(0, to);
  }
  return p;
};
const drawWave = (now, px) => {
  if (!wave || inert()) return false;
  wave.drawn = true;
  const top = (crestAt(now) - SWELL - v.y) * px,
    end = top + TAIL * px,
    light = top + 3 * SWELL * px,
    glow = c.createLinearGradient(0, top, 0, end),
    lines = new Path2D(),
    halos = new Path2D(),
    heads = new Path2D(),
    disc = (p, x, y, r) => {
      p.moveTo(x + r, y);
      p.arc(x, y, r, 0, 7);
    };
  glow.addColorStop(0, C.hot);
  glow.addColorStop(1, C.fade);
  for (const e of G.edges) {
    if (!shown(e) || !visible(e.a) || !visible(e.b)) continue;
    const [, y] = bend(e),
      { a, b } = e;
    if (Math.max(a.y, y, b.y) < top || Math.min(a.y, y, b.y) > end) continue;
    curve(lines, e);
    // where the curve crosses the light
    const w = a.y - 2 * y + b.y,
      q = 2 * (y - a.y),
      s = a.y - light,
      m = -(q + (q < 0 ? -1 : 1) * Math.sqrt(q * q - 4 * w * s)) / 2;
    for (const u of [m / w, s / m]) if (u >= 0 && u <= 1) disc(heads, ...along({ e }, u), 1.8 * px);
  }
  for (const n of G.nodes)
    if (visible(n) && n.y > top - 30 && n.y < end + 30) disc(halos, n.x, n.y, radius(n, px) + 5 * px);
  c.save();
  c.setTransform(dpr, 0, 0, dpr, 0, 0);
  c.clip(slope(now, H + 2 * SWELL));
  c.translate(v.x, v.y);
  c.scale(1 / px, 1 / px);
  c.strokeStyle = c.fillStyle = glow;
  c.lineWidth = 1.3 * px;
  c.globalAlpha = 0.6;
  c.stroke(lines);
  c.fill(halos);
  c.globalAlpha = 1;
  c.fillStyle = C.hot;
  c.fill(heads);
  c.restore();
  return true;
};
const drawCrest = now => {
  if (!wave || inert()) return;
  const { old } = wave;
  if (old) {
    // dropped on resize, theme, zoom or drag
    const at = [v.x, v.y, v.k, W, H, C.bg].join();
    old.at ??= at;
    if (old.at !== at) wave.old = null;
    else {
      c.save();
      c.clip(slope(now, -2 * SWELL));
      c.clearRect(0, 0, W, H);
      c.drawImage(old, 0, 0, W, H);
      c.restore();
    }
  }
  c.strokeStyle = C.hot;
  c.lineWidth = 2;
  c.stroke(slope(now));
};
