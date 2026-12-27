/* ---- Seleção ---- */
// conexões em destaque na seleção atual
const lit = e =>
  shown(e) &&
  visible(e.a) &&
  visible(e.b) &&
  (sel
    ? e.a === sel || e.b === sel
    : !mark &&
      !hits &&
      (lobeSel ? e.kind !== 'core' && (e.a.lobe === lobeSel || e.b.lobe === lobeSel) : !!kind));
let lit0 = '';
// na seleção, pulsam as conexões dela
const flow = () => fire(lit0 ? courses(G.edges.filter(lit)) : [], PULSE.pick);
const focus = () => {
  const q = $('q').value.trim().toLowerCase();
  hits = q ? new Set(G.nodes.filter(n => inReach(n) && n.hay.includes(q))) : null;
  on = sel
    ? new Set([
        sel,
        ...sel.links
          .filter(shown)
          .flatMap(e => [e.a, e.b])
          .filter(n => sel.type !== 'core' || inReach(n)),
      ])
    : hits ||
      mark ||
      (lobeSel
        ? new Set(G.nodes.filter(n => inReach(n) && n.lobe === lobeSel))
        : kind
          ? new Set(G.edges.filter(e => shown(e) && inReach(e.a) && inReach(e.b)).flatMap(e => [e.a, e.b]))
          : null);
  const key = sel?.id ?? (hits || mark ? '' : lobeSel || kind);
  if (key !== lit0) {
    lit0 = key;
    if (key) flow();
    else pulses = [];
  }
  wake();
};
const inList = () => narrow.matches && $('main').dataset.view === 'lista';
// no celular quem rola é a página; no desktop, o painel ao lado
const place = () => (narrow.matches ? scrollY : $('side').scrollTop);
const putBack = y => {
  if (narrow.matches) scrollTo(0, y);
  else $('side').scrollTop = y;
};
// no celular, os detalhes ficam abaixo do mapa: a página sobe até ele, e o resto se lê rolando
const reveal = () => {
  $('side').scrollTop = 0;
  if (!narrow.matches) return;
  if ($('main').dataset.view === 'mapa')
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
  // leva o nó para a parte visível, sem mudar o zoom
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
}; // volta à lista de onde a peça foi aberta
// no desktop, o mapa ocupa o lugar da lista, que fica sempre ao lado
const pressed = () => {
  const k = $('main').dataset.view,
    shownAs = !narrow.matches && k === 'lista' ? 'mapa' : k;
  for (const b of document.querySelectorAll('.vw button'))
    b.setAttribute('aria-pressed', b.dataset.v === shownAs);
};
narrow.addEventListener('change', pressed);
pressed();
const view = k => {
  $('main').dataset.view = k;
  pressed();
  size();
  board();
  panel();
  if (k === 'mapa') flow();
  if (k === 'mapa' && sel) pick(sel);
  else if (k === 'mapa') document.querySelector('.vw').scrollIntoView();
};
