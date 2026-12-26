/* ---- Seleção ---- */
// conexões em destaque na seleção atual
const lit = e =>
  shown(e) &&
  (sel
    ? e.a === sel || e.b === sel
    : !mark &&
      !hits &&
      (lobeSel ? e.kind !== 'core' && (e.a.lobe === lobeSel || e.b.lobe === lobeSel) : !!kind));
let lit0 = '';
// na seleção, pulsam as conexões dela; ao abrir o mapa, os troncos, por pouco tempo
const flow = () =>
  lit0
    ? fire(called(G.edges.filter(lit)), PULSE.pick)
    : fire(
        trunks.filter(t => t.way).map(t => ({ e: t, back: t.way < 0 })),
        PULSE.open,
      );
const focus = () => {
  const q = $('q').value.trim().toLowerCase();
  hits = q ? new Set(G.nodes.filter(n => n.hay.includes(q))) : null;
  on = sel
    ? new Set([sel, ...sel.links.filter(shown).flatMap(e => [e.a, e.b])])
    : hits ||
      mark ||
      (lobeSel
        ? new Set(G.nodes.filter(n => n.lobe === lobeSel))
        : kind
          ? new Set(G.edges.filter(shown).flatMap(e => [e.a, e.b]))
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
let back0 = 0;
const pick = n => {
  if (!sel) back0 = inList() ? scrollY : $('side').scrollTop;
  sel = n;
  focus();
  panel();
  $('side').scrollTop = 0;
  if (inList()) {
    $('side').scrollIntoView();
    return;
  }
  if (onBoard()) return;
  // leva o nó para a parte visível, sem mudar o zoom
  const k = scale * t.k,
    r = cv.getBoundingClientRect(),
    vis = narrow.matches ? Math.min(H, innerHeight * 0.44 - Math.max(0, r.top)) : H,
    sx = n.hx * k + t.x,
    sy = n.hy * k + t.y;
  if (narrow.matches && vis < 90) scrollBy({ top: r.top - 8, behavior: calm.matches ? 'auto' : 'smooth' });
  if (t.k > 1.2 || sx < 40 || sx > W - 40 || sy < 20 || sy > Math.max(90, vis) - 30) {
    fling = null;
    t.x += W / 2 - sx;
    t.y += Math.max(60, Math.min(H, Math.max(120, vis)) / 2) - sy;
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
    if (l) {
      if (inList()) scrollTo(0, look0);
      else $('side').scrollTop = look0;
    }
    return;
  }
  sel = null;
  focus();
  panel();
  if (t.k <= 1.2) fit();
  if (inList()) scrollTo(0, back0);
  else $('side').scrollTop = back0;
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
