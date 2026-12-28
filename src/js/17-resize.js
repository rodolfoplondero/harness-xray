/* ---- Side panel width: the panel takes the left half by default; drag the handle between it and the map, or use the
   arrow keys; double-click goes back to half ---- */
const SIDE_KEY = 'harness-side-v2',
  grip = $('grip'),
  sideBox = grip.parentElement;
// the map keeps at least 360px, and the panel at least 300px
const sideMax = () => Math.max(300, sideBox.clientWidth - 360);
let sideW = null; // null: half the width
const sideTo = w => {
  if (w === null) sideBox.style.removeProperty('--side-w');
  else sideBox.style.setProperty('--side-w', (w = Math.round(Math.min(sideMax(), Math.max(300, w)))) + 'px');
  grip.setAttribute('aria-valuenow', Math.round($('side').getBoundingClientRect().width));
  grip.setAttribute('aria-valuemin', 300);
  grip.setAttribute('aria-valuemax', sideMax());
  return w;
};
const sideSave = w => {
  try {
    if (w === null) localStorage.removeItem(SIDE_KEY);
    else localStorage.setItem(SIDE_KEY, w);
  } catch {}
};
try {
  sideW = +localStorage.getItem(SIDE_KEY) || null;
} catch {}
sideTo(sideW);
const sideNow = () => $('side').getBoundingClientRect().width;
grip.onpointerdown = e => {
  if (e.button) return;
  e.preventDefault();
  grip.setPointerCapture(e.pointerId);
  grip.classList.add('drag');
  sideBox.classList.add('drag');
  const x0 = e.clientX,
    w0 = sideNow();
  grip.onpointermove = m => (sideW = sideTo(w0 + m.clientX - x0));
  grip.onpointerup = grip.onpointercancel = () => {
    grip.onpointermove = grip.onpointerup = grip.onpointercancel = null;
    grip.classList.remove('drag');
    sideBox.classList.remove('drag');
    sideSave(sideW);
  };
};
grip.ondblclick = () => sideSave((sideW = sideTo(null)));
grip.onkeydown = e => {
  const step = e.shiftKey ? 80 : 20,
    to = { ArrowRight: sideNow() + step, ArrowLeft: sideNow() - step, End: sideMax(), Home: 300 }[e.key];
  if (to === undefined) return;
  e.preventDefault();
  sideSave((sideW = sideTo(to)));
};
// a narrower window can leave the saved width too big for the map
addEventListener('resize', () => (sideW = sideTo(sideW)));
