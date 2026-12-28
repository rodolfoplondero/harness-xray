/* ---- Comparison ---- */
const ops = (a, b) => {
  // LCS diff with 2 lines of context; returns text when it is too large
  a = a.split('\n');
  b = b.split('\n');
  let i = 0,
    x = a.length,
    y = b.length;
  while (i < x && i < y && a[i] === b[i]) i++;
  while (x > i && y > i && a[x - 1] === b[y - 1]) (x--, y--);
  const A = a.slice(i, x),
    B = b.slice(i, y),
    n = A.length,
    m = B.length;
  if (n * m > 4e6) return `<p class="meta">Change too large to detail: ${nf(n)} lines became ${nf(m)}.</p>`;
  const L = Array.from({ length: n + 1 }, () => new Uint16Array(m + 1));
  for (let p = n - 1; p >= 0; p--)
    for (let q = m - 1; q >= 0; q--)
      L[p][q] = A[p] === B[q] ? L[p + 1][q + 1] + 1 : Math.max(L[p + 1][q], L[p][q + 1]);
  const o = a.slice(Math.max(0, i - 2), i).map(t => ['', t]);
  let p = 0,
    q = 0;
  while (p < n || q < m)
    if (p < n && q < m && A[p] === B[q]) {
      o.push(['', A[p]]);
      p++;
      q++;
    } else if (p < n && (q >= m || L[p + 1][q] >= L[p][q + 1])) o.push(['d', A[p++]]);
    else o.push(['a', B[q++]]);
  o.push(...a.slice(x, x + 2).map(t => ['', t]));
  const keep = o.map((_, j) => o.slice(Math.max(0, j - 2), j + 3).some(t => t[0])),
    out = [];
  o.forEach((l, j) => {
    if (keep[j]) out.push(l);
    else if (out.at(-1)?.[0] !== 's') out.push(['s', '…']);
  });
  return out;
};
const lines = (a, b) => {
  const o = ops(a, b);
  return typeof o === 'string'
    ? o
    : `<div class="dl">${o.map(([k, t]) => (k === 's' ? '<div class="s">…</div>' : `<div class="${k}">${k === 'a' ? '+' : k === 'd' ? '−' : ' '} ${esc(t) || ' '}</div>`)).join('')}</div>`;
};
const beside = (a, b, A, B) => {
  // the same comparison in two columns
  const o = ops(a, b);
  if (typeof o === 'string') return o;
  const out = [];
  let d = [],
    n = [];
  const cell = (k, t) => `<div class="${t == null ? '' : k}">${t == null ? '' : esc(t) || ' '}</div>`,
    end = () => {
      for (let i = 0; i < Math.max(d.length, n.length); i++) out.push(cell('d', d[i]) + cell('a', n[i]));
      d = [];
      n = [];
    };
  for (const [k, t] of o)
    if (k === 'd') d.push(t);
    else if (k === 'a') n.push(t);
    else {
      end();
      out.push(k === 's' ? '<div class="s">…</div>' : cell('', t) + cell('', t));
    }
  end();
  return `<div class="sbs"><b>${esc(A)}</b><b>${esc(B)}</b>${out.join('')}</div>`;
};
const when = x => {
  const d = new Date(x);
  return x && !isNaN(d) ? d.toLocaleString('en-US', { dateStyle: 'short', timeStyle: 'short' }) : 'no date';
};
const change = (o, n) => {
  const w = [];
  if (o.description !== n.description) w.push('description');
  if (o.hash && n.hash ? o.hash !== n.hash : o.body && n.body && o.body !== n.body) w.push(T('text'));
  if (JSON.stringify(o.handlers) !== JSON.stringify(n.handlers)) w.push('hooks');
  else if (o.count !== n.count && n.type !== 'hook') w.push('count');
  if (o.issues.join() !== n.issues.join()) w.push('problems');
  return w;
};
const diff = () => {
  const old = base && (app ? { ...base, nodes: base.nodes.filter(n => n.apps.includes(app)) } : base);
  const pickr = `<div class="acts"><label class="pick">Choose an older scan<input type="file" id="bf" accept=".json,application/json"></label><button data-base>Use the current one as the base</button></div>`;
  if (!base)
    return `<div class="det">${newsBlock()}<p>Choose an earlier harness.json, or one from another machine, to see what changed up to the current map.</p>${pickr}<p id="bm" class="meta"></p></div>`;
  const O = new Map(old.nodes.map(n => [n.id, n])),
    N = G.nodes.filter(n => n.type !== 'core'),
    add = N.filter(n => !O.has(n.id)),
    gone = old.nodes.filter(n => !byId.has(n.id)),
    ch = N.filter(n => O.has(n.id))
      .map(n => [n, O.get(n.id), change(O.get(n.id), n)])
      .filter(x => x[2].length);
  const key = e => [e.source, e.target, e.kind].join('\n'),
    E = new Set(base.edges.filter(e => !app || (O.has(e.source) && O.has(e.target))).map(key)),
    F = new Set(G.edges.filter(e => e.kind !== 'core').map(key)),
    ea = [...F].filter(k => !E.has(k)).length,
    ed = [...E].filter(k => !F.has(k)).length;
  const tk = l => l.reduce((t, n) => t + n.tokens, 0),
    dt = tk(N) - tk(old.nodes),
    mk = groups.push([...add, ...ch.map(x => x[0])]) - 1;
  return `<div class="det">${newsBlock()}${G.news ? '<h2 class="sec">Compare two scans</h2>' : ''}<p class="meta">Base: ${esc(base.title)}, ${when(base.at)}. Current: ${esc(G.title)}, ${when(G.at)}.</p>${pickr}<p id="bm" class="meta"></p>
 ${add.length + gone.length + ch.length + ea + ed ? `<p><b>${pl(add.length, 'new piece', 'new pieces')}, ${pl(gone.length, 'removed', T('removed', 'plural'))}, ${pl(ch.length, 'changed', T('changed', 'plural'))}.</b> Connections: +${nf(ea)}, −${nf(ed)}. Fixed tokens: ${dt > 0 ? '+' : dt < 0 ? '−' : ''}${nf(Math.abs(dt))}.</p>${add.length + ch.length ? `<button data-mark="${mk}">Show on map</button>` : ''}` : '<p><b>No differences.</b></p>'}
 ${
   ch.length
     ? `<h2 class="sec">Changed</h2>${ch
         .slice(0, 60)
         .map(
           ([n, o, w]) =>
             `<div class="fd"><h3>${esc(n.name)}</h3><p>Changed: ${w.join(', ')}</p>${chips([n])}${w.includes('description') ? `<details><summary>Description</summary>${lines(o.description, n.description)}</details>` : ''}${w.includes('text') || w.includes('hooks') ? (o.body && n.body ? `<details><summary>Text</summary>${lines(o.body, n.body)}</details>` : "<p>One of the scans doesn't have the text, so all we know is that it changed.</p>") : ''}</div>`,
         )
         .join('')}${ch.length > 60 ? `<p>and more: ${ch.length - 60}</p>` : ''}`
     : ''
 }
 ${add.length ? `<h2 class="sec">New</h2>${chips(add)}` : ''}${gone.length ? `<h2 class="sec">Removed</h2><ul>${gone.map(n => `<li>${esc(n.name)} (${TYPE[n.type]})</li>`).join('')}</ul>` : ''}</div>`;
};
$('side').addEventListener('input', e => {
  if (e.target.id === 'pq') {
    asked = e.target.value;
    ask();
  }
  if (e.target.id === 'pn') profName = e.target.value;
  if (e.target.id === 'rp') {
    wanted = e.target.value;
    if ($('rc') && REPO.test(wanted.trim()))
      $('rc').innerHTML = cmd(`python3 scan_harness.py --repo ${wanted.trim()} -o repo.json`);
  }
});
$('side').addEventListener('change', async e => {
  if ('apps' in e.target.dataset) return pickApp(e.target.value);
  if (e.target.dataset.pk) {
    const s = new Set(profSet());
    e.target.checked ? s.add(e.target.dataset.pk) : s.delete(e.target.dataset.pk);
    prof = s;
    const y = $('side').scrollTop,
      k = e.target.dataset.pk;
    panel();
    $('side').scrollTop = y;
    $('side')
      .querySelector(`[data-pk="${CSS.escape(k)}"]`)
      ?.focus();
    return;
  }
  if (e.target.id !== 'bf' || !e.target.files[0]) return;
  try {
    base = clean(JSON.parse(await e.target.files[0].text()));
    panel();
  } catch (x) {
    $('bm').textContent = "Couldn't read: " + x.message;
  }
});

const copy = async (b, txt) => {
  const old = b.textContent;
  try {
    await navigator.clipboard.writeText(txt);
    b.textContent = 'Copied';
  } catch {
    b.textContent = 'Select and copy';
  }
  setTimeout(() => (b.textContent = old), 1600);
};
$('side').onclick = e => {
  const b = e.target.closest('button');
  if (!b) return;
  if (b.id === 'back') return back();
  if ('open' in b.dataset) return openDoc(sel);
  if (b.dataset.file) return openDoc(b.dataset.of ? byId.get(b.dataset.of) : sel, b.dataset.file);
  if (b.dataset.cite) return openAt(cited[b.dataset.cite]);
  if (b.dataset.doc) return openDoc(byId.get(b.dataset.doc));
  if ('dk' in b.dataset) {
    dupKind = b.dataset.dk;
    return panel();
  }
  if ('map' in b.dataset) return view('map');
  if ('app' in b.dataset) return pickApp(b.dataset.app);
  if ('reach' in b.dataset) return pickReach(b.dataset.reach);
  if ('off' in b.dataset) return pickOff(b.dataset.off);
  if ('repo' in b.dataset) return visit(b);
  if ('mine' in b.dataset) return live ? pull('harness.json', true) : build(mine0);
  if ('seen' in b.dataset)
    return call('seen', {})
      .then(sync)
      .catch(e => toast(e.message));
  if (b.dataset.as) return setTable(b.dataset.as === 'table');
  if (planClick(b)) return;
  if (b.dataset.cp != null) return copy(b, b.dataset.cp);
  if (b.dataset.cut != null) {
    const i = b.dataset.cut;
    if (!i) cut.clear();
    else cut.has(i) ? cut.delete(i) : cut.add(i);
    const y = $('side').scrollTop;
    panel();
    $('side').scrollTop = y;
    return;
  }
  if ('cutall' in b.dataset) {
    for (const x of plan().out) cut.add(x.u.id);
    tab = 'sim';
    panel();
    $('side').scrollTop = 0;
    return;
  }
  if (b.dataset.apply) return apply(byId.get(b.dataset.apply), b);
  if ('card' in b.dataset) {
    M = { mode: 'card' };
    return modal();
  }
  if (b.dataset.pf) {
    const p = G.profiles[b.dataset.pf];
    prof = new Set(p.on.filter(k => plugs().some(x => x.key === k)));
    profName = p.name;
    return panel();
  }
  if (b.dataset.px) {
    const gone = G.profiles[b.dataset.px],
      l = G.profiles.filter(x => x !== gone);
    call('profiles', { profiles: l })
      .then(sync)
      .then(() => toast('Profile deleted.', () => call('profiles', { profiles: [...l, gone] }).then(sync)))
      .catch(e => toast(e.message));
    return;
  }
  if ('psave' in b.dataset) {
    if (!profName.trim()) {
      $('pn').focus();
      return toast('Give the profile a name.');
    }
    const on = [...profSet()];
    call('profiles', {
      profiles: [...G.profiles.filter(p => p.name !== profName.trim()), { name: profName.trim(), on }],
    })
      .then(sync)
      .then(() => toast('Profile saved.'))
      .catch(e => toast(e.message));
    return;
  }
  if ('papply' in b.dataset) {
    const d = profDiff(profSet());
    b.disabled = true;
    call('plugins', { set: d })
      .then(async j => {
        prof = null;
        await sync();
        done('Profile applied. It applies from the next session.', j.id);
      })
      .catch(e => {
        toast(e.message);
        b.disabled = false;
      });
    return;
  }
  if (b.dataset.cmp) return compare(byId.get(b.dataset.cmp), byId.get(b.dataset.with));
  if (b.dataset.pt) {
    const p = points[b.dataset.pt];
    back0 = 0;
    look0 = place();
    if (p.tab) tab = p.tab;
    else {
      look = p;
      mark = new Set(p.list);
    }
    focus();
    panel();
    reveal();
    return;
  }
  if (b.dataset.tab) {
    tab = b.dataset.tab;
    look = null;
    mark = null;
    focus();
    panel();
    return;
  }
  if ('base' in b.dataset) {
    base = clean(raw0);
    return panel();
  }
  if (b.dataset.mark) {
    mark = new Set(b.dataset.mark === 'look' ? look.list : groups[b.dataset.mark]);
    if (narrow.matches || onBoard()) view('map');
    focus();
    fit();
    if (narrow.matches) scrollTo({ top: 0, behavior: calm.matches ? 'auto' : 'smooth' });
    return;
  }
  if (b.dataset.p) return copy(b, sel.paths[b.dataset.p]);
  if (b.dataset.lobe) {
    lobeSel = b.dataset.lobe;
    focus();
    panel();
  } else if (b.dataset.id) pick(byId.get(b.dataset.id));
};
$('q').oninput = () => {
  sel = lobeSel = mark = null;
  focus();
  panel();
};
$('zi').onclick = () => zoom(1.6);
$('zo').onclick = () => zoom(1 / 1.6);
$('zr').onclick = () => {
  clear();
  fit();
};
document.querySelector('.vw').onclick = e => {
  const b = e.target.closest('button');
  if (b) view(b.dataset.v);
};
addEventListener('keydown', e => {
  if (dlg.open || $('own').open) return;
  if (e.key === 'Escape') clear();
  if (e.key === '/' && !/INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName)) {
    e.preventDefault();
    $('q').focus();
  }
});
