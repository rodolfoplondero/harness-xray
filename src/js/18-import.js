/* ---- Importação ---- */
const msg = x => ($('msg').textContent = x);
const imp = txt => {
  let raw;
  try {
    raw = JSON.parse(txt);
  } catch (e) {
    return msg('JSON inválido: ' + e.message);
  }
  try {
    build(raw);
  } catch (e) {
    return msg(e.message);
  }
  sweep(Promise.resolve());
  let ok = 1;
  try {
    localStorage.setItem(KEY, txt);
  } catch {
    ok = 0;
  }
  msg(
    `${G.nodes.length - 1} peças desenhadas.` +
      (ok ? '' : ' Não coube no navegador: importe de novo na próxima visita.'),
  );
  scrollTo({ top: 0, behavior: calm.matches ? 'auto' : 'smooth' });
};
$('load').onclick = () => imp($('paste').value);
$('file').onchange = async e => {
  const f = e.target.files[0];
  if (f) imp(await f.text());
  e.target.value = '';
};
const load = async (u, options) => {
  const r = await fetch(u, options);
  if (!r.ok) throw Error(r.status);
  return r.json();
};
const pull = async (u, back) => {
  if (G.repo && !back) return; // não troca o mapa do repositório enquanto a pessoa o vê
  const j = await sweep(load(u, { cache: 'no-store' })),
    first = !live;
  live = true;
  build(j, !first && !back);
  if (first) base = clean(j);
}; // no modo local, a base é o estado de quando a página abriu
const home = async () => {
  if (LOCAL)
    try {
      live = false;
      await pull('harness.json');
      return true;
    } catch {
      live = false;
    }
  try {
    session ??= await sweep(load('sessao.json'));
    build(session);
    return true;
  } catch {
    $('sub').textContent =
      'Não foi possível carregar a sessão. Recarregue a página ou importe um harness.json.';
    return false;
  }
};
$('reset').onclick = async () => {
  try {
    localStorage.removeItem(KEY);
  } catch {}
  if (await home()) msg('Mostrando a sessão.');
};
addEventListener('dragover', e => e.preventDefault());
addEventListener('drop', async e => {
  e.preventDefault();
  const f = e.dataTransfer.files[0];
  if (f) imp(await f.text());
});
fetch('scan_harness.txt')
  .then(r => {
    if (!r.ok) throw 0;
    return r.text();
  })
  .then(x => ($('code').textContent = x))
  .catch(() => ($('code').textContent = 'Não carregou. Use o arquivo scan_harness.py enviado na conversa.'));
$('cp').onclick = () => copy($('cp'), $('code').textContent);

const size = () => {
  const r = cv.getBoundingClientRect();
  if (!r.width || (near(r.width, W, 0.5) && near(r.height, H, 0.5))) return;
  W = r.width;
  H = r.height;
  dpr = Math.min(2, devicePixelRatio || 1);
  cv.width = W * dpr;
  cv.height = H * dpr;
  fit(1);
};
colors();
size();
const ro = new ResizeObserver(size);
ro.observe(cv);
const mo = new MutationObserver(colors);
mo.observe(root, { attributes: true, attributeFilter: ['data-theme'] });
matchMedia('(prefers-color-scheme:dark)').addEventListener('change', colors);
document.fonts?.ready.then(() => {
  widths.clear();
  wake();
});
(async () => {
  if (LOCAL && (await home()) && live) {
    const es = new EventSource('events');
    let v = null;
    es.onmessage = e => {
      if (v !== null && e.data !== v) pull('harness.json').catch(() => {});
      v = e.data;
    };
    return;
  }
  let old = null;
  try {
    old = JSON.parse(localStorage.getItem(KEY));
  } catch {}
  if (old)
    try {
      return sweep(Promise.resolve(build(old)));
    } catch {}
  if (!G.nodes.length) home();
})();
const hot = window.claude?.hot;
hot?.snapshot?.(() => ({ paste: $('paste').value }));
hot?.ready?.(d => {
  if (d?.paste) $('paste').value = d.paste;
});
