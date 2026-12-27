/* ---- Radar: spins while the map is created or updated, for at least one turn ---- */
const TURN = 1400; // one turn, in ms; the same duration is in the CSS
let sweeps = 0;
const sweep = work => {
  const el = $('radar'),
    since = performance.now(),
    // at the center of what is in view: map, cards or list, which may still be empty
    shownNow = [cv, $('board'), $('side')].find(x => x.getBoundingClientRect().width),
    area = shownNow.getBoundingClientRect(),
    top = Math.max(area.top, 0),
    bottom = shownNow === cv ? Math.min(area.bottom, innerHeight) : innerHeight,
    side = Math.max(140, Math.min(area.width * 0.8, (bottom - top) * 0.8, 440));
  el.style.cssText = `width:${side}px;left:${area.left + area.width / 2}px;top:${(top + bottom) / 2}px`;
  el.hidden = false;
  sweeps++;
  const stop = () =>
    setTimeout(() => (el.hidden = --sweeps < 1), Math.max(0, TURN - (performance.now() - since)));
  work.then(stop, stop);
  return work;
};
