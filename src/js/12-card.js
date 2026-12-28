/* ---- Card ---- */
const card = () => {
  const k = document.createElement('canvas'),
    x = k.getContext('2d'),
    h = health(),
    F = '"Alegreya Sans",sans-serif';
  k.width = 1200;
  k.height = 630;
  x.fillStyle = C.bg;
  x.fillRect(0, 0, 1200, 630);
  x.save();
  x.translate(500, 28);
  x.scale(0.72, 0.72);
  for (const l in LOBES) {
    x.fillStyle = C[l];
    x.fill(PATH[l][0]);
  }
  x.strokeStyle = C.ink;
  x.globalAlpha = 0.12;
  x.lineWidth = 1.2;
  x.beginPath();
  for (const e of G.edges)
    if (e.kind !== 'core' && connects(e)) {
      x.moveTo(e.a.hx, e.a.hy);
      x.lineTo(e.b.hx, e.b.hy);
    }
  x.stroke();
  x.globalAlpha = 1;
  for (const n of G.by) {
    x.fillStyle = n.type === 'core' ? C.hot : n.off ? C.off : C[n.lobe + 'N'];
    x.beginPath();
    x.arc(n.hx, n.hy, n.R, 0, 7);
    x.fill();
  }
  x.restore();
  const t = (s, y, f, c = C.ink, X = 64) => {
    x.font = f + ' ' + F;
    x.fillStyle = c;
    x.textBaseline = 'alphabetic';
    x.fillText(s, X, y);
  };
  t(`My harness for ${APP[G.app]}`, 92, '800 34px');
  t(String(h.score), 250, '800 150px', C.hot);
  const w = ((x.font = '800 150px ' + F), x.measureText(String(h.score)).width);
  t('out of 100', 250, '500 34px', C.ink, 76 + w);
  const n = q => G.main.filter(q).length,
    L = [
      ['skills and commands', a => /skill|command/.test(a.type)],
      [T('agents'), a => a.type === 'agent'],
      ['MCPs', a => a.type === 'mcp'],
      ['plugins', a => a.type === 'plugin'],
      ['hooks', a => a.type === 'hook'],
    ];
  L.forEach(([s, q], i) => {
    const c = nf(n(q));
    t(c, 322 + i * 44, '800 32px');
    t(s, 322 + i * 44, '500 28px', C.ink, 150);
  });
  t(`~${nf(h.tk)} fixed tokens per session`, 572, '500 28px');
  return k.toDataURL('image/png');
};

const gauge = (h, n) =>
  `<section class="hp"><div class="hn"><b>${h.score}</b><div><h2>${n ? `${pl(n, 'problem', 'problems')}${h.score < 100 ? `, ${pl(100 - h.score, T('point'), T('points'))} ${T('lost')}` : ''}` : 'No problems found'}</h2><i class="ht"><i style="width:${h.score}%"></i><i id="gain"></i></i><span>out of 100, <strong>${h.score >= 85 ? 'Good health' : h.score >= 65 ? 'Fair health' : 'Needs attention'}</strong></span></div></div></section>`;
const scoring = (h, note = '') =>
  `<details class="more hp"><summary>How the score works</summary>${h.rows.map(x => `<div class="hr"><span>${x.t}<small>${x.why}</small></span><b>${x.lost ? `−${x.lost}` : 'no loss'}</b></div>`).join('')}${h.out.length ? `<p class="meta">Left out for lack of data in this scan: ${h.out.join(', ').toLowerCase()}.</p>` : ''}<p class="meta">This tool's own criteria, not an official measure. Use it to compare your harness with itself.</p>${note}</details>${G.repo ? '' : '<div class="acts"><button data-card>Create image to share</button></div>'}`;
