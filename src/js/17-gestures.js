/* ---- Gestures: drag, inertia, pinch, pull a node ---- */
const ptr = new Map();
let moved = 0,
  trail = [];
const at = e => {
  const r = cv.getBoundingClientRect();
  return [e.clientX - r.left, e.clientY - r.top];
};
const world = p => [(p[0] - v.x) / (scale * v.k), (p[1] - v.y) / (scale * v.k)];
const hit = (p, slop) => {
  const k = scale * v.k;
  let b = null,
    d = slop;
  for (const n of G.nodes) {
    if (!visible(n)) continue;
    const q = Math.hypot(n.x * k + v.x - p[0], n.y * k + v.y - p[1]) - radius(n, 1 / k) * k;
    if (q < d) ((d = q), (b = n));
  }
  return b;
};
cv.addEventListener(
  'wheel',
  e => {
    e.preventDefault();
    zoom(
      Math.exp(
        -Math.max(-120, Math.min(120, e.deltaY * (e.deltaMode ? 16 : 1))) * (e.ctrlKey ? 0.01 : 0.0022),
      ),
      ...at(e),
    );
  },
  { passive: false },
);
cv.onpointerdown = e => {
  const p = at(e);
  cv.setPointerCapture(e.pointerId);
  ptr.set(e.pointerId, p);
  fling = null;
  if (ptr.size > 1) {
    grab = null;
    moved = 99;
    return;
  }
  moved = 0;
  trail = [[e.timeStamp, ...p]];
  Object.assign(t, v);
  // on touch, a node is only pulled when zoomed in; otherwise nodes are too small and the gesture means move
  const n = e.pointerType === 'mouse' ? hit(p, 4) : t.k > 1.8 ? hit(p, 6) : null;
  if (n && n.type !== 'core') {
    const w = world(p);
    grab = { n, x: n.x, y: n.y, ox: n.x - w[0], oy: n.y - w[1] };
  }
  wake();
};
cv.onpointermove = e => {
  const p = at(e),
    o = ptr.get(e.pointerId);
  if (!o) {
    if (e.pointerType === 'mouse') cv.style.cursor = hit(p, 4) ? 'pointer' : 'grab';
    return;
  }
  if (ptr.size === 1) {
    moved += Math.hypot(p[0] - o[0], p[1] - o[1]);
    if (grab) {
      if (moved > 4) {
        const w = world(p);
        grab.x = w[0] + grab.ox;
        grab.y = w[1] + grab.oy;
      }
    } else if (moved > 4) {
      cv.style.cursor = 'grabbing';
      t.x += p[0] - o[0];
      t.y += p[1] - o[1];
      clamp();
      v.x = t.x;
      v.y = t.y;
      trail.push([e.timeStamp, ...p]);
      while (trail.length > 2 && e.timeStamp - trail[0][0] > 90) trail.shift();
    }
  } else {
    const q = [...ptr].find(([i]) => i !== e.pointerId)[1],
      D = a => Math.hypot(a[0] - q[0], a[1] - q[1]) || 1;
    t.x += (p[0] - o[0]) / 2;
    t.y += (p[1] - o[1]) / 2;
    zoom(D(p) / D(o), (p[0] + q[0]) / 2, (p[1] + q[1]) / 2, 1);
  }
  ptr.set(e.pointerId, p);
  wake();
};
cv.onpointercancel = e => {
  ptr.delete(e.pointerId);
  grab = null;
  moved = 99;
  wake();
};
cv.onpointerup = e => {
  if (!ptr.delete(e.pointerId)) return;
  grab = null;
  cv.style.cursor = 'grab';
  wake();
  if (moved > 4) {
    const a = trail[0],
      b = trail.at(-1),
      d = (e.timeStamp - a[0]) / 1000;
    if (!ptr.size && trail.length > 2 && d > 0 && e.timeStamp - b[0] < 60 && !calm.matches)
      fling = { x: (b[1] - a[1]) / d, y: (b[2] - a[2]) / d };
    return;
  }
  const p = at(e),
    n = hit(p, e.pointerType === 'mouse' ? 8 : 20);
  if (n) return pick(n);
  const w = world(p),
    l = Object.keys(LOBES).find(k => {
      c.save();
      c.setTransform(1, 0, 0, 1, 0, 0);
      const r = c.isPointInPath(PATH[k][0], ...w);
      c.restore();
      return r;
    });
  if (l && !sel && !marking && l !== lobeSel) {
    $('q').value = '';
    lobeSel = l;
    focus();
    panel();
    reveal();
  } else clear();
};
