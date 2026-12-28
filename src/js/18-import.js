/* ---- Import ---- */
const own = $('own');
$('mine').onclick = () => own.showModal();
$('ox').onclick = () => own.close();
own.onclick = e => e.target === own && own.close();
// a dropped file can fail with the dialog closed: it opens to say why
const msg = x => {
  $('msg').textContent = x;
  if (!own.open) own.showModal();
};
const imp = txt => {
  let raw;
  try {
    raw = JSON.parse(txt);
  } catch (e) {
    return msg('Invalid JSON: ' + e.message);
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
  own.close();
  toast(
    `${G.nodes.length - 1} pieces drawn.` +
      (ok ? '' : " It didn't fit in the browser: import it again on your next visit."),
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
  if (G.repo && !back) return; // does not replace the repository's map while the person is looking at it
  const j = await sweep(load(u, { cache: 'no-store' })),
    first = !live;
  live = true;
  build(j, !first && !back);
  if (first) base = clean(j);
}; // in local mode, the baseline is the state when the page opened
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
    session ??= await sweep(load('session.json'));
    build(session);
    return true;
  } catch {
    $('sub').textContent = "Couldn't load the session. Reload the page or import a harness.json.";
    return false;
  }
};
$('reset').onclick = async () => {
  try {
    localStorage.removeItem(KEY);
  } catch {}
  if (!(await home())) return;
  own.close();
  toast('Showing the session.');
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
  .catch(() => ($('code').textContent = "Didn't load. Use the scan_harness.py file in the repository."));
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
size();
const ro = new ResizeObserver(size);
ro.observe(cv);
/* ---- Theme: follows the system until the person picks the other one ---- */
const night = matchMedia('(prefers-color-scheme:dark)'),
  isDark = () => (root.dataset.theme ? root.dataset.theme === 'dark' : night.matches),
  themed = () => {
    $('theme').setAttribute('aria-pressed', isDark());
    colors();
  };
$('theme').onclick = () => {
  const dark = !isDark(),
    theme = dark ? 'dark' : 'light';
  try {
    // back to the system's theme: forget the choice
    if (dark === night.matches) localStorage.removeItem('harness-theme');
    else localStorage.setItem('harness-theme', theme);
  } catch {}
  if (dark === night.matches) delete root.dataset.theme;
  else root.dataset.theme = theme;
};
new MutationObserver(themed).observe(root, { attributes: true, attributeFilter: ['data-theme'] });
night.addEventListener('change', themed);
themed();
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
