/* ---- Selection ---- */
// connections highlighted in the current selection
const lit = e =>
  shown(e) &&
  visible(e.a) &&
  visible(e.b) &&
  (sel
    ? e.a === sel || e.b === sel
    : !marking &&
      !hits &&
      (lobeSel ? e.kind !== 'core' && (e.a.lobe === lobeSel || e.b.lobe === lobeSel) : !!kind));
let lit0 = '',
  marking = null; // pieces marked by hand, or the ones of the open problem
// in a selection, its connections pulse
const flow = () => fire(lit0 ? courses(G.edges.filter(lit)) : [], PULSE.pick);
const focus = () => {
  const q = $('q').value.trim().toLowerCase();
  hits = q ? new Set(G.nodes.filter(n => inReach(n) && n.hay.includes(q))) : null;
  marking = mark || (tab === 'summary' && !lobeSel && !look && (asTable ? chosen() : weak.get(row))) || null;
  on = sel
    ? new Set([
        sel,
        ...sel.links
          .filter(shown)
          .flatMap(e => [e.a, e.b])
          .filter(n => sel.type !== 'core' || inReach(n)),
      ])
    : hits ||
      marking ||
      (lobeSel
        ? new Set(G.nodes.filter(n => inReach(n) && n.lobe === lobeSel))
        : kind
          ? new Set(G.edges.filter(e => shown(e) && inReach(e.a) && inReach(e.b)).flatMap(e => [e.a, e.b]))
          : null);
  const key = sel?.id ?? (hits || marking ? '' : lobeSel || kind);
  if (key !== lit0) {
    lit0 = key;
    if (key) flow();
    else pulses = [];
  }
  wake();
};
const inList = () => narrow.matches && $('main').dataset.view === 'list';
// on the phone the page scrolls; on the desktop, the panel beside the map
const place = () => (narrow.matches ? scrollY : $('side').scrollTop);
const putBack = y => {
  if (narrow.matches) scrollTo(0, y);
  else $('side').scrollTop = y;
};
// on the phone, the details sit below the map: the page scrolls up to it, and the rest is read by scrolling
const reveal = () => {
  $('side').scrollTop = 0;
  if (!narrow.matches) return;
  if ($('main').dataset.view === 'map')
    document.querySelector('.stage').scrollIntoView({ behavior: calm.matches ? 'auto' : 'smooth' });
  else $('side').scrollIntoView();
};
let back0 = 0;
const pick = n => {
  if (!sel) back0 = place();
  sel = n;
  focus();
  panel();
  reveal();
  if (inList() || onBoard()) return;
  // brings the node into the visible part, without changing the zoom
  const k = scale * t.k,
    sx = n.hx * k + t.x,
    sy = n.hy * k + t.y;
  if (t.k > 1.2 || sx < 40 || sx > W - 40 || sy < 20 || sy > H - 30) {
    fling = null;
    t.x += W / 2 - sx;
    t.y += H / 2 - sy;
    if (calm.matches) jump();
    wake();
  }
};
const clear = () => {
  const was = sel;
  sel = lobeSel = mark = look = null;
  row = '';
  $('q').value = '';
  focus();
  panel();
  if (was && t.k <= 1.2) fit();
};

let look0 = 0;
const back = () => {
  if (!sel) {
    const l = look;
    clear();
    if (l || onBoard()) putBack(look0);
    return;
  }
  sel = null;
  focus();
  panel();
  if (t.k <= 1.2) fit();
  putBack(back0);
}; // back to the list the piece was opened from
// on the desktop, the map takes the place of the list, which is always beside it
const pressed = () => {
  const k = $('main').dataset.view,
    shownAs = !narrow.matches && k === 'list' ? 'map' : k;
  for (const b of document.querySelectorAll('.vw button'))
    b.setAttribute('aria-pressed', b.dataset.v === shownAs);
  for (const b of $('shapes').children)
    b.setAttribute('aria-pressed', onBoard() ? !!b.dataset.v : b.dataset.shape === shape);
};
narrow.addEventListener('change', pressed);
const view = k => {
  $('main').dataset.view = k;
  pressed();
  size();
  board();
  panel();
  if (k === 'map') flow();
  if (k === 'map' && sel) pick(sel);
  else if (k === 'map') document.querySelector('.vw').scrollIntoView();
};
// the tabs live in the header: they leave whatever is open
const go = k => {
  tab = k;
  clear();
  if (narrow.matches) view('list');
  $('side').scrollTop = 0;
};
$('tabs').onclick = e => {
  const k = e.target.closest('button')?.dataset.tab;
  if (k) go(k);
};
