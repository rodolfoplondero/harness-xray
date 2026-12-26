/* ---- Radar: gira enquanto o mapa é gerado ou atualizado, por uma volta no mínimo ---- */
const TURN = 1400; // uma volta, em ms; a mesma duração está no CSS
let sweeps = 0;
const sweep = work => {
  const el = $('radar'),
    since = performance.now(),
    // no centro do que está à vista: mapa, cartões ou lista, que pode ainda estar vazia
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
