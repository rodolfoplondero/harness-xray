/* ---- View: v is what is seen, t is the target; the loop brings one closer to the other ---- */
const v = { x: 0, y: 0, k: 1 },
  t = { x: 0, y: 0, k: 1 };
let dim = 0,
  fling = null,
  grab = null,
  on = null,
  raf = 0,
  last = 0,
  C = {};
const MAX = 9;
const clamp = () => {
  t.k = Math.min(MAX, Math.max(0.8, t.k));
  const s = scale * t.k,
    m = 60;
  t.x = Math.min(W - m - 80 * s, Math.max(m - 910 * s, t.x));
  t.y = Math.min(H - m - 50 * s, Math.max(m - 780 * s, t.y));
};
const jump = () => {
  Object.assign(v, t);
};
const fit = now => {
  scale = Math.min(W / 930, H / 820);
  fling = null;
  const free = (H - 820 * scale) / 2,
    up = W < 500 ? Math.min(28, free) : 0; // on a narrow screen, the bottom buttons need room
  Object.assign(t, { k: 1, x: (W - 1000 * scale) / 2, y: free - up + 4 * scale });
  if (now || calm.matches) jump();
  touch();
  wake();
};
const touch = () => {
  cv.style.touchAction = t.k > 1.05 ? 'none' : 'pan-y';
}; // with the whole brain in view, the finger still scrolls the page
const zoom = (f, cx = W / 2, cy = H / 2, now) => {
  const k = Math.min(MAX, Math.max(0.8, t.k * f));
  f = k / t.k;
  fling = null;
  t.x = cx - (cx - t.x) * f;
  t.y = cy - (cy - t.y) * f;
  t.k = k;
  clamp();
  if (now || calm.matches) jump();
  touch();
  wake();
};
const wake = () => {
  if (!raf) {
    last = performance.now();
    raf = requestAnimationFrame(tick);
  }
};
const near = (a, b, e) => Math.abs(a - b) < e;
const colors = () => {
  const p = document.createElement('i');
  p.hidden = true;
  document.body.append(p);
  const get = x => {
    p.style.color = x;
    return getComputedStyle(p).color;
  };
  C = {
    bg: get('var(--bg)'),
    ink: get('var(--ink)'),
    hot: get('var(--hot)'),
    fade: get('rgb(from var(--hot) r g b / 0)'),
    off: get('var(--off)'),
    offText: get('var(--off-text)'),
  };
  for (const k in LOBES) {
    C[k] = get(`var(--${k})`);
    C[k + 'N'] = get(`color-mix(in srgb,var(--${k}) 38%,var(--ink))`);
  }
  p.remove();
  wake();
};

const physics = dt => {
  // each node returns home on a spring; neighbors pull each other
  let live = !!grab;
  const h = dt / 2;
  for (let q = 0; q < 2; q++)
    for (const n of G.nodes) {
      if (grab?.n === n) {
        n.x += (grab.x - n.x) * 0.5;
        n.y += (grab.y - n.y) * 0.5;
        n.vx = n.vy = 0;
        continue;
      }
      const dx = n.x - n.hx,
        dy = n.y - n.hy;
      let ax = -90 * dx,
        ay = -90 * dy;
      if (n.near.length) {
        let sx = 0,
          sy = 0;
        for (const m of n.near) {
          sx += m.x - m.hx - dx;
          sy += m.y - m.hy - dy;
        }
        const w = 70 / Math.sqrt(n.near.length);
        ax += sx * w;
        ay += sy * w;
      }
      if (grab) {
        const ex = n.x - grab.n.x,
          ey = n.y - grab.n.y,
          d = Math.hypot(ex, ey) || 1,
          min = n.r + grab.n.r + 8;
        if (d < min) {
          ax += (ex / d) * (min - d) * 500;
          ay += (ey / d) * (min - d) * 500;
        }
      }
      const f = Math.exp(-9 * h);
      n.vx = (n.vx + ax * h) * f;
      n.vy = (n.vy + ay * h) * f;
      n.x += n.vx * h;
      n.y += n.vy * h;
      if (Math.abs(n.vx) + Math.abs(n.vy) > 0.4 || Math.abs(dx) + Math.abs(dy) > 0.15) live = true;
      else if (q) {
        n.x = n.hx;
        n.y = n.hy;
        n.vx = n.vy = 0;
      }
    }
  return live;
};

const tick = now => {
  raf = 0;
  const dt = Math.min(0.033, Math.max(0.001, (now - last) / 1000));
  last = now;
  let live = false;
  if (fling) {
    t.x += fling.x * dt;
    t.y += fling.y * dt;
    const f = Math.exp(-4.5 * dt);
    fling.x *= f;
    fling.y *= f;
    clamp();
    v.x = t.x;
    v.y = t.y;
    if (Math.hypot(fling.x, fling.y) < 12) fling = null;
    live = true;
  }
  const e = calm.matches ? 1 : 1 - Math.exp(-13 * dt);
  if (!near(v.k, t.k, 0.0005 * t.k) || !near(v.x, t.x, 0.1) || !near(v.y, t.y, 0.1)) {
    for (const p in v) v[p] += (t[p] - v[p]) * e;
    live = true;
  } else jump();
  const goal = on ? 1 : 0;
  if (!near(dim, goal, 0.005)) {
    dim += (goal - dim) * e;
    live = true;
  } else dim = goal;
  for (const n of G.nodes) {
    const g = !visible(n) ? 0 : !on || on.has(n) ? 1 : 0.15;
    if (!near(n.dim, g, 0.01)) {
      n.dim += (g - n.dim) * e;
      live = true;
    } else n.dim = g;
    if (!near(n.r, n.R, 0.05)) {
      n.r += (n.R - n.r) * e;
      live = true;
    } else n.r = n.R;
  }
  if (physics(dt)) live = true;
  if (draw(e, now)) live = true;
  if (live) wake();
};

const bend = e => {
  const mx = (e.a.x + e.b.x) / 2,
    my = (e.a.y + e.b.y) / 2,
    f = e.kind === 'contains' ? 0 : 0.28;
  return [mx + (CORE[0] - mx) * f, my + (CORE[1] - my) * f];
};
// 0 with the whole map in view, 1 up close: the lines of each piece only show on touch or zoom
const closeUp = () => Math.max(0, Math.min(1, (v.k - 1.5) * 2.5));
const curve = (p, e) => {
  p.moveTo(e.a.x, e.a.y);
  p.quadraticCurveTo(...bend(e), e.b.x, e.b.y);
};
let dpr = 1;
// drawn radius: a piece with its own icon never gets too small to recognize
const radius = (n, px) => Math.max(n.r, BADGE.test(n.type) ? 7.5 * px : 0) * (n === sel ? 1.35 : 1);
const faces = {};
const drawRobot = (n, f) => {
  const part = k => (faces[k] ??= new Path2D(FACE[k]));
  c.translate(n.x - 32 * f, n.y - 32 * f);
  c.scale(f, f);
  c.lineWidth = 2.4;
  c.strokeStyle = C.bg;
  c.stroke(part('ears'));
  c.fillStyle = C[hueOf(n)];
  c.fill(part('head'));
  c.stroke(part('head'));
  c.fillStyle = C.ink;
  c.fill(part('screen'));
  c.stroke(part(reviews(n) ? 'glasses' : 'eyes'));
  c.translate(21.5, 1);
  c.scale(0.875, 0.875);
  c.stroke((faces[`top ${n.icon}`] ??= new Path2D(topOf(n))));
};
const drawIcon = (n, px) => {
  const r = radius(n, px);
  if (!n.icon || r < 7 * px) return;
  const f = r / 17.5;
  c.save();
  if (n.type === 'agent' && !n.off && r > 17 * px) {
    drawRobot(n, r / 42); // up close, there is room for the whole robot
    c.restore();
    return;
  }
  c.translate(n.x - 12 * f, n.y - 12 * f);
  c.scale(f, f);
  c.strokeStyle = C.bg;
  c.lineWidth = Math.max(2, (1.1 * px) / f);
  c.stroke(glyph(n.icon));
  c.restore();
};
const draw = (ease, now) => {
  const k = scale * v.k,
    px = 1 / k;
  c.setTransform(dpr, 0, 0, dpr, 0, 0);
  c.clearRect(0, 0, W, H);
  c.translate(v.x, v.y);
  c.scale(k, k);
  c.lineCap = c.lineJoin = 'round';
  for (const l in LOBES) {
    c.globalAlpha = 1 - dim * (lobeSel === l ? 0.1 : 0.55);
    c.fillStyle = C[l];
    c.fill(PATH[l][0]);
    c.globalAlpha *= 0.5;
    c.strokeStyle = C.bg;
    c.lineWidth = 4;
    c.stroke(PATH[l][1]);
  }
  const detail = closeUp();
  // edges in few strokes: one per style
  const weak = new Path2D(),
    mid = new Path2D(),
    hot = new Path2D(),
    use = [];
  for (const e of G.edges) {
    if (!shown(e) || !visible(e.a) || !visible(e.b)) continue;
    if (on && lit(e)) curve(hot, e);
    else if (!detail) continue;
    else if (e.kind === 'usage') use.push(e);
    else curve(e.kind === 'core' || e.kind === 'contains' ? weak : mid, e);
  }
  c.strokeStyle = C.ink;
  c.lineWidth = px;
  c.globalAlpha = (0.13 - 0.1 * dim) * detail;
  c.stroke(weak);
  c.globalAlpha = (0.36 - 0.31 * dim) * detail;
  c.stroke(mid);
  for (const e of use) {
    const p = new Path2D();
    curve(p, e);
    c.lineWidth = px * Math.min(7, 1 + Math.log2(e.weight));
    c.stroke(p);
  }
  if (on) {
    c.globalAlpha = 0.9 * dim;
    c.strokeStyle = C.hot;
    c.lineWidth = px * (sel || kind ? 1.6 : 1);
    c.stroke(hot);
  }
  const flowing = drawPulses(now, px),
    rising = drawWave(now, px);
  c.strokeStyle = C.bg;
  c.lineWidth = 1.5 * px;
  for (const n of G.by) {
    if (!n.dim) continue;
    c.globalAlpha = n.dim;
    c.fillStyle = n === sel || n.type === 'core' ? C.hot : n.off ? C.off : C[n.lobe + 'N'];
    c.beginPath();
    c.arc(n.x, n.y, radius(n, px), 0, 7);
    c.fill();
    c.stroke();
    drawIcon(n, px);
    if (ours(n)) {
      const r = radius(n, px),
        far = 0.72 * (r + 2.5 * px);
      c.fillStyle = C.ink;
      c.beginPath();
      c.arc(n.x + far, n.y - far, Math.max(3 * px, r * 0.28), 0, 7);
      c.fill();
      c.stroke();
    }
  }
  // solid ring: broken declaration; dashed: duplicate or similar text
  c.strokeStyle = C.hot;
  c.lineWidth = 2 * px;
  for (const n of G.by) {
    const bad = n.issues.length;
    if (!n.dim || (!bad && !G.dup.ring.has(n))) continue;
    const q = radius(n, px) + 2.6 * px;
    c.globalAlpha = n.dim;
    c.setLineDash(bad ? [] : [3.2 * px, 2.6 * px]);
    c.beginPath();
    c.arc(n.x, n.y, q, 0, 7);
    c.stroke();
  }
  c.setLineDash([]);
  c.setTransform(dpr, 0, 0, dpr, 0, 0);
  const naming = labels(k, ease);
  drawCrest(now);
  return naming || flowing || rising;
};

const widths = new Map(),
  face = '"Alegreya Sans",Optima,Candara,sans-serif';
const wide = (s, f) => {
  const q = f + s;
  let w = widths.get(q);
  if (w == null) {
    c.font = f;
    widths.set(q, (w = c.measureText(s).width));
  }
  return w;
};
// the width measured before the font arrived is no longer valid
document.fonts.addEventListener('loadingdone', () => {
  widths.clear();
  wake();
});
// points inside an area, on a grid
const grid = path => {
  const out = [];
  c.save();
  c.setTransform(1, 0, 0, 1, 0, 0);
  for (let x = 6; x < 1000; x += 12)
    for (let y = 6; y < 830; y += 12) if (c.isPointInPath(path, x, y)) out.push([x, y]);
  c.restore();
  return out;
};
// up close, the name of the area moves to the part of it that is on screen, without covering another name
const tagSpot = (q, k, half, up, h, box, ease) => {
  if (!tags.has(q)) tags.set(q, { all: grid(PATH[q][0]), at: null });
  const tag = tags.get(q),
    [ax, ay] = LOBES[q].at,
    foot = H - 72, // the map buttons sit at the bottom
    fits = ([mx, my]) => {
      const x = mx * k + v.x,
        y = my * k + v.y;
      return (
        x - half > 4 &&
        x + half < W - 4 &&
        y - up > 4 &&
        y - up + h < foot &&
        !box.some(
          o => o[0] < x + half + 4 && o[2] > x - half - 4 && o[1] < y - up + h + 4 && o[3] > y - up - 4,
        )
      );
    },
    far = ([x, y]) => (x - ax) ** 2 + (y - ay) ** 2;
  let to = null;
  if (fits([ax, ay])) to = [ax, ay];
  else for (const p of tag.all) if ((!to || far(p) < far(to)) && fits(p)) to = p;
  if (!to) return (tag.at = null);
  tag.at = tag.at ? tag.at.map((z, i) => z + (to[i] - z) * ease) : [...to];
  tag.live = Math.hypot(tag.at[0] - to[0], tag.at[1] - to[1]) * k > 0.5;
  return tag;
};
const labels = (k, ease) => {
  const small = W < 500,
    fs = small ? 13 : 14,
    box = [],
    norm = `500 ${fs}px ${face}`,
    bold = `800 ${fs}px ${face}`;
  let live = false;
  c.textAlign = 'center';
  c.strokeStyle = C.bg;
  c.fillStyle = C.ink;
  c.lineWidth = 4;
  const text = (s, x, y, f, a) => {
    c.globalAlpha = a;
    c.font = f;
    c.strokeText(s, x, y);
    c.fillText(s, x, y);
  };
  const la = marking && !sel && !hits ? 1 : 1 - dim; // around a problem, the areas keep their names
  if (la > 0.01) {
    const f = `800 ${small ? 14 : 18}px ${face}`;
    for (const q in LOBES) {
      const l = LOBES[q],
        w = wide(l.what, f) / 2 + (small ? 7 : 11),
        up = small ? 16 : 21,
        h = small ? 23 : 30;
      let [x, y] = l.at;
      if (v.k > 1.05) {
        const tag = tagSpot(q, k, w, up, h, box, ease);
        if (!tag) continue;
        live ||= tag.live;
        [x, y] = tag.at;
      } else if (tags.has(q)) tags.get(q).at = null;
      x = Math.min(W - w, Math.max(w, x * k + v.x));
      y = y * k + v.y;
      box.push([x - w, y - up, x + w, y - up + h]);
      c.save();
      c.globalAlpha = la;
      c.font = f;
      c.fillStyle = C[q];
      c.strokeStyle = C.bg;
      c.lineWidth = 3;
      c.beginPath();
      c.roundRect(x - w, y - up, 2 * w, h, h / 2);
      c.stroke();
      c.fill();
      c.fillStyle = C.ink;
      c.fillText(l.what, x, y);
      c.restore();
    }
  }
  // no name covers the icon of another piece
  for (const n of G.nodes) {
    if (!BADGE.test(n.type) || !visible(n) || (on && !on.has(n))) continue;
    const r = radius(n, 1 / k) * k * 0.8,
      x = n.x * k + v.x,
      y = n.y * k + v.y;
    box.push([x - r, y - r, x + r, y + r]);
  }
  const pr = n =>
    (n === sel
      ? 99
      : n.type === 'core'
        ? 90
        : on?.has(n)
          ? 50
          : n.type === 'plugin'
            ? 40
            : n.uses
              ? 10 + n.uses / G.top[n.type]
              : n.links.length / 9) + (n.la > 0.3 ? 0.4 : 0); // a name that is already visible has priority: avoids flicker
  const crowd = countOf(reach);
  for (const n of [...G.nodes].sort((a, b) => pr(b) - pr(a))) {
    let ok = visible(n) && (!on || on.has(n));
    if (
      ok &&
      !on &&
      v.k < 1.4 &&
      !n.uses &&
      ((n.type === 'skill' && crowd > 60) ||
        (small && crowd > 25 && n.type !== 'plugin' && n.type !== 'core'))
    )
      ok = false;
    const f = n === sel || n.type === 'plugin' || n.type === 'core' ? bold : norm,
      x = n.x * k + v.x,
      y = n.y * k + v.y + radius(n, 1 / k) * k + fs,
      w = wide(n.label, f) / 2 + 3;
    if (ok && (x + w < 0 || x - w > W || y < 0 || y - fs > H)) ok = false;
    if (ok && n !== sel) {
      for (const o of box)
        if (o[0] < x + w && o[2] > x - w && o[1] < y + 4 && o[3] > y - fs) {
          ok = false;
          break;
        }
    }
    if (ok) box.push([x - w, y - fs, x + w, y + 4]);
    const g = ok ? 1 : 0;
    if (near(n.la, g, 0.02)) n.la = g;
    else {
      n.la += (g - n.la) * ease;
      live = true;
    }
    if (n.la > 0.02) {
      c.fillStyle = n.off && n !== sel ? C.offText : C.ink;
      text(n.label, x, y, f, n.la);
    }
  }
  c.globalAlpha = 1;
  return live;
};
