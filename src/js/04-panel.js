/* ---- Reading panel ---- */
const inline = s =>
  s
    .split(/(`[^`]+`)/)
    .map(p =>
      /^`[^`]+`$/.test(p)
        ? `<code>${esc(p.slice(1, -1))}</code>`
        : esc(p)
            .replace(/\*\*(.+?)\*\*/g, '<b>$1</b>')
            .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1'),
    )
    .join('');
const md = src => {
  // minimal markdown; everything goes through esc before it becomes HTML
  const out = [];
  let paragraph = [],
    list = [],
    code = null;
  const end = () => {
    if (paragraph.length) out.push(`<p>${inline(paragraph.join(' '))}</p>`);
    if (list.length) out.push(`<ul>${list.map(x => `<li>${inline(x)}</li>`).join('')}</ul>`);
    paragraph = [];
    list = [];
  };
  for (const l of src.split('\n')) {
    const f = l.match(/^\s*(`{3,}|~{3,})/);
    if (code) {
      if (f && f[1].length >= code.n && !l.trim().replace(/[`~]/g, '')) {
        out.push(`<pre><code>${esc(code.t.join('\n'))}</code></pre>`);
        code = null;
      } else code.t.push(l);
      continue;
    }
    if (f) {
      end();
      code = { n: f[1].length, t: [] };
      continue;
    }
    if (/^\s*\|.*\|\s*$/.test(l)) {
      end();
      const p = out.at(-1);
      if (p?.startsWith('<pre class="tb">'))
        out[out.length - 1] = p.replace('</pre>', '\n' + esc(l) + '</pre>');
      else out.push(`<pre class="tb">${esc(l)}</pre>`);
      continue;
    }
    const h = l.match(/^#{1,6}\s+(.*)/),
      i = l.match(/^\s*(?:[-*+]|\d+[.)])\s+(.*)/);
    if (h) {
      end();
      out.push(`<h4>${inline(h[1])}</h4>`);
    } else if (i) {
      if (paragraph.length) end();
      list.push(i[1]);
    } else if (!l.trim() || /^\s*([-*_])\1{2,}\s*$/.test(l)) end();
    else if (list.length && /^\s/.test(l)) list[list.length - 1] += ' ' + l.trim();
    else {
      if (list.length) end();
      paragraph.push(l.trim());
    }
  }
  if (code) out.push(`<pre><code>${esc(code.t.join('\n'))}</code></pre>`);
  end();
  return out.join('');
};
const tiny = p => p.replace(/\/([0-9a-f]{4})[0-9a-f-]{20,}[0-9a-f_-]*([0-9a-f]{4})(?=\/|$)/g, '/$1…$2');
const editor = p => {
  const a = (p.startsWith('~') ? G.home + p.slice(1) : p).replace(/\\/g, '/');
  return `${G.editor}://file/${a
    .replace(/^\//, '')
    .split('/')
    .map((x, i) => (i ? encodeURIComponent(x) : x))
    .join('/')}`;
};
const btn = (n, x = '') => `<button data-id="${esc(n.id)}">${icon(n)}${esc(n.name)}${x}</button>`;
const cmd = x => `<div class="cmd"><code>${esc(x)}</code><button data-cp="${esc(x)}">Copy</button></div>`;
const EDITS = 'Open the file here in local mode (<code>--serve</code>) to edit it.',
  LOCALDEL =
    'Open the file here in local mode (<code>--serve</code>) to edit it, move it between user and project, or delete it.';
const how = n => {
  // how to change or remove each type, according to the Claude Code documentation
  if (!n.apps.includes('claude')) return elsewhere(n);
  const plug =
      n.type === 'plugin'
        ? n
        : n.links.find(e => e.kind === 'contains' && e.b === n && e.a.type === 'plugin')?.a,
    nm = n.called;
  const synced = p => p.key.endsWith('@synced') || p.paths.some(x => x.includes('/synced/'));
  if (n.hid && !plug)
    return "Another piece with the same name wins over this one. Rename one of them, or move or delete the one you don't use, in local mode (<code>--serve</code>).";
  if (plug && (plug.off || (n.type !== 'hook' && n.type !== 'mcp'))) {
    const key =
      plug.key || (synced(plug) && plug.type === 'plugin' ? plug.name.replace(/ .*/, '') + '@synced' : '');
    if (/anthropic-skills/.test(plug.name))
      return "Comes from your account. Turn it on or off in claude.ai, in the skills settings. Editing the local copy won't help: it is synced again.";
    return `${n === plug ? '' : `Part of the plugin ${esc(plug.name)}, which turns on and off as a whole. `}${plug.off ? 'It is disabled. To use it again:' : 'To stop using it without deleting it:'}${key ? cmd(`claude plugin ${plug.off ? 'enable' : 'disable'} ${key}`) : ' use <code>/plugin</code>.'}${n === plug ? '' : 'Changes to the file are lost when the plugin updates.'}`;
  }
  switch (n.type) {
    case 'skill':
      if (n.note === 'native' || !n.paths.length)
        return `To hide it, put this in settings.json:${cmd(`"skillOverrides": {"${nm}": "off"}`)}`;
      return `${LOCALDEL} To turn it off without deleting it, put this in settings.json:${cmd(`"skillOverrides": {"${nm}": "off"}`)}`;
    case 'agent':
      if (n.note === 'subagent') return "It is an internal text of the skill. Edit the skill's file.";
      if (n.note === 'app')
        return `It has no file to edit or delete. To block it, put this in permissions.deny:${cmd(`Agent(${nm})`)}`;
      return n.note === 'missing'
        ? 'The file no longer exists. The node goes away when the usage history expires.'
        : LOCALDEL;
    case 'command':
    case 'style':
    case 'workflow':
      return LOCALDEL;
    case 'tool':
      return `It can't be edited or removed. To block it, put this in permissions.deny:${cmd(nm)}`;
    case 'mcp':
      if (plug)
        return `Declared by the plugin ${esc(plug.name)}. Disable the plugin, or turn off just the server in <code>/mcp</code>.`;
      return n.paths.length
        ? `To turn it off in this project, use <code>/mcp</code>. To remove it:${cmd('claude mcp remove ' + nm + ({ local: ' --scope local', project: ' --scope project', user: ' --scope user' }[n.scope] || ''))}To change its scope, remove it and add it again with <code>claude mcp add --scope</code>.`
        : 'It is a connector of your account. Turn it off in this project with <code>/mcp</code>, or remove it in claude.ai, in the connectors settings.';
    case 'hook':
      return `Hooks can't be deleted from here. Edit the file that declares it: ${n.paths.some(p => /settings/.test(p)) ? 'settings.json, in local mode' : 'it comes from a plugin, so disable the plugin'}. To turn them all off:${cmd('"disableAllHooks": true')}`;
    case 'permission':
      return 'Edit the list in settings.json, in local mode, or use <code>/permissions</code>.';
    case 'memory':
      return n.note === 'memory'
        ? 'Lives in your account. Change it in claude.ai, in settings.'
        : /\/rules\//.test(n.paths[0])
          ? LOCALDEL
          : 'Open the file here in local mode (<code>--serve</code>) to edit or delete it.';
    case 'config':
      return /^\.claude\.json$/.test(nm)
        ? 'Read-only here: Claude Code rewrites this file and it holds account data. Use <code>/config</code> and <code>/mcp</code>.'
        : /managed|remote/.test(nm)
          ? 'Belongs to the organization. Only the administrator can change it.'
          : EDITS + " This file can't be deleted from here.";
  }
  return '';
};
const panel = () => {
  const s = $('side');
  todos = [];
  groups = [];
  s.classList.toggle('open', !!(sel || hits || lobeSel || look));
  nav();
  if (sel) {
    const all =
      sel.type === 'core'
        ? Object.entries(Object.groupBy(sel.links.filter(inKind), e => TYPE[(e.a === sel ? e.b : e.a).type]))
        : [];
    const meta = [
      TYPE[sel.type],
      sel.hid ? 'hidden by another with the same name' : sel.off && T('disabled'),
      sel.type !== 'core' && G.apps.length > 1 && allOf(sel.apps.map(k => APP[k])),
      (sel.scope || sel.from?.length) &&
        `scope: ${sel.scope ? (SCOPE[sel.scope] ?? sel.scope) : sel.from.map(k => SCOPE[k]).join(' and ')}`,
      sel.uses && pl(sel.uses, 'call', 'calls'),
      sel.count && `${sel.count} ${sel.type === 'hook' ? 'handlers' : 'items'}`,
      sel.tokens && `~${sel.tokens.toLocaleString('en-US')} fixed tokens`,
    ]
      .filter(Boolean)
      .join(', ');
    const files = sel.paths
      .map(
        (p, i) =>
          `<div class="path"><code title="${esc(p)}">${esc(tiny(p)).replace(/\//g, '/<wbr>')}</code>${isFile(sel, p) ? `<button data-file="${esc(p)}">Read</button>` : ''}${G.home && G.editor && /^[~/]|^[A-Za-z]:/.test(p) && !sel.note ? `<a href="${esc(editor(p))}">Editor</a>` : ''}<button data-p="${i}" aria-label="Copy full path">Copy</button></div>`,
      )
      .join('');
    s.innerHTML = `<div class="det"><div class="nav"><button id="back">${lobeSel || hits || look || mark || tab !== 'summary' ? 'Back' : 'Close'}</button>${sel.type !== 'core' ? `<button data-open class="pri">${disk(sel).length ? 'Read and edit' : sel.body || sel.front ? 'Read in full' : 'Open'}</button>` : ''}${narrow.matches || onBoard() ? '<button class="gomap" data-map>Map</button>' : ''}</div>${SHEET.test(sel.type) ? `<div class="hd" style="--a:var(--${sel.lobe})">${sel.type === 'agent' ? robot(sel) : `<span>${icon(sel)}</span>`}<div>${sel.name.includes(':') ? `<p class="meta">${esc(sel.name.split(':')[0])}</p>` : ''}` : ''}<h2>${SHEET.test(sel.type) ? '' : icon(sel)}${esc(SHEET.test(sel.type) ? sel.name.split(':').pop() : sel.name).replace(/([:-])/g, '$1<wbr>')}</h2><p class="meta">${meta}</p>${SHEET.test(sel.type) ? '</div></div>' : ''}
  ${sel.issues.map(x => `<p><b>Problem:</b> ${esc(x)}</p>`).join('')}
  ${todo(tasks().filter(x => x.list.includes(sel) && x.id !== 'cost'))}
  ${SHEET.test(sel.type) ? sheet(sel) : ''}${!SHEET.test(sel.type) && sel.description ? `<h3>Description</h3><p>${esc(sel.description)}</p>` : ''}${sel.type === 'core' ? '' : interactions(sel)}${twins(sel)}${rival(sel)}${sel.risks.length ? `<h3>Risk</h3>${sel.risks.map(x => `<p><b>${x.level[0].toUpperCase() + x.level.slice(1)}:</b> ${esc(x.text)}</p>`).join('')}` : ''}
  ${sel.type !== 'core' && !G.repo && !sel.off && unit(sel) ? `<div class="acts"><button data-cut="${esc(unit(sel).id)}" aria-pressed="${cut.has(unit(sel).id)}">${cut.has(unit(sel).id) ? 'Remove from simulation' : unit(sel) === sel ? 'Simulate removal' : `Simulate without ${esc(unit(sel).name)}`}</button></div>` : ''}
  ${sel.paths.length > 2 ? `<details><summary>Files (${sel.paths.length})</summary>${files}</details>` : files && `<h3>${sel.paths.length > 1 ? 'Files' : sel.type === 'plugin' ? 'Folder' : 'File'}</h3>${files}`}
  ${sel.files.length ? `<details><summary>Other files (${sel.files.length})</summary><div class="chips">${sel.files.map(p => `<button data-file="${esc(p)}">${esc(rel(sel, p))}</button>`).join('')}</div></details>` : ''}
  ${NOTE[sel.note] && sel.note !== 'file' ? `<p class="meta">${NOTE[sel.note]}${sel.note === 'memory' && !sel.body ? " The text didn't come with this scan." : ''}</p>` : ''}
  ${sel.vis && sel.vis !== 'off' ? `<p class="meta">${sel.vis === 'name-only' ? "The model sees only this skill's name." : 'Only you call this skill, with /command.'}</p>` : ''}
  ${sel.type !== 'core' && !G.repo && how(sel) ? `<details class="how"><summary>How to change or remove it</summary><p>${how(sel)}</p></details>` : ''}
  ${all.map(([type, l]) => `<h3>${type} (${l.length})</h3><div class="chips">${l.map(e => btn(e.a === sel ? e.b : e.a)).join('')}</div>`).join('')}
  ${sel.body ? `<div class="txt">${md(sel.body)}</div>` : sel.note === 'file' ? `<p class="meta">${NOTE.file}</p>` : ''}</div>`;
  } else if (hits || lobeSel) {
    const l = hits ? [...hits] : G.nodes.filter(n => inView(n) && n.lobe === lobeSel);
    l.sort((a, b) => b.uses - a.uses || a.name.localeCompare(b.name));
    s.innerHTML = `<div class="det"><button id="back">All areas</button><h2>${hits ? `${l.length} ${l.length === 1 ? 'result' : 'results'}` : LOBES[lobeSel].what}</h2>${hits ? '' : `<p class="meta">${LOBES[lobeSel].name} ${LOBES[lobeSel].why}</p>`}${lobeSel === 'occipital' && !hits ? gallery(l.filter(n => n.type === 'agent')) : ''}<div class="chips">${
      l
        .filter(n => hits || n.type !== 'agent')
        .map(n => btn(n, n.uses ? ` ×${n.uses}` : ''))
        .join('') || (hits ? 'Nothing found. Try part of the name.' : '')
    }</div></div>`;
  } else if (look)
    s.innerHTML = `<div class="det"><button id="back">Back</button><h2>${esc(look.title)}</h2><p class="meta">${esc(look.text)}</p><button data-mark="look">Show on map</button><div class="rk">${look.list.map(n => rank(n, look.max)).join('')}</div></div>`;
  else if (tab === 'summary') {
    s.innerHTML = tabs() + repoCard() + summary();
    if (row || asTable) focus(); // the pieces may be new
  } else if (tab === 'plug') s.innerHTML = tabs() + plugTab();
  else if (tab === 'agt') s.innerHTML = tabs() + agentTab();
  else if (tab === 'plan' || tab === 'action') s.innerHTML = tabs() + planTab();
  else if (tab === 'cost') s.innerHTML = tabs() + costTab();
  else if (tab === 'sim') s.innerHTML = tabs() + simTab();
  else if (tab === 'profiles') s.innerHTML = tabs() + profTab();
  else if (tab === 'prompt') {
    s.innerHTML = tabs() + promptTab();
    $('pq').value = asked;
    ask();
  } else if (tab === 'repo') s.innerHTML = tabs() + repoTab();
  else if (UNDER[tab] === 'diag' || tab === 'diag') {
    s.innerHTML = tabs() + diag();
    if (tab !== 'diag') s.querySelector(`#sec-${tab}`)?.scrollIntoView();
  } else if (tab === 'diff') s.innerHTML = tabs() + diff();
  else {
    const q = k => G.nodes.filter(n => inView(n) && n.lobe === k).length,
      m = Math.max(1, ...Object.keys(LOBES).map(q));
    s.innerHTML =
      tabs() +
      Object.entries(LOBES)
        .map(
          ([k, l]) =>
            `<button class="lrow" data-lobe="${k}"><span><b>${l.what}</b><b>${q(k)}</b></span><i style="width:${Math.max(2, (q(k) / m) * 100)}%;background:var(--${k})"></i></button>`,
        )
        .join('');
  }
  planBar();
};

const UNDER = {
  diag: 'summary',
  plan: 'summary',
  action: 'summary',
  risk: 'diag',
  dup: 'diag',
  names: 'diag',
  struct: 'diag',
  plug: 'areas',
  agt: 'areas',
  profiles: 'areas',
  cost: 'areas',
  sim: 'areas',
  repo: 'prompt',
}; // lists that live inside another tab
const topOfTab = k => (UNDER[k] ? topOfTab(UNDER[k]) : k);
const nav = () => {
  const up = topOfTab(tab),
    n = alarms().length;
  for (const b of $('tabs').children) {
    b.setAttribute('aria-selected', b.dataset.tab === up);
    if (b.dataset.tab !== 'diff') continue;
    b.hidden = !!G.repo;
    b.textContent = n ? `Compare ${n}` : 'Compare';
  }
};
const seg = l =>
  `<div class="fl sg" role="group">${l.map(([k, t]) => `<button data-tab="${k}" aria-pressed="${tab === k}">${t}</button>`).join('')}</div>`;
const tabs = () => {
  const up = topOfTab(tab),
    has = t => G.nodes.some(n => n.type === t),
    mine = l => seg(l.filter(([k, , ok = true]) => ok && !(G.repo && /plan|cost|sim/.test(k))));
  return (
    appTabs() +
    (up === 'summary'
      ? mine([
          ['summary', 'Problems'],
          ['diag', 'Diagnosis'],
          ['plan', planLabel()],
        ])
      : up === 'areas'
        ? mine([
            ['areas', 'By area'],
            ['plug', 'By plugin', has('plugin')],
            ['agt', 'Agents', has('agent')],
            ['cost', 'Cost and use'],
            ['sim', `Simulate${cut.size ? ` ${cut.size}` : ''}`],
            ['profiles', 'Profiles', has('plugin')],
          ])
        : up === 'prompt'
          ? mine([
              ['prompt', 'Request'],
              ['repo', 'Repository'],
            ])
          : '') +
    (up === 'areas' && !/cost|sim/.test(tab) ? reachTabs() + offTabs() : '')
  );
};
const nf = x => x.toLocaleString('en-US'),
  pl = (n, a, b) => `${nf(n)} ${n === 1 ? a : b}`;
// a dark border tells which filters are hiding something
const group = (label, body, active, more = '') =>
  `<div class="grp${active ? ' lim' : ''}${more}" role="group" aria-label="${label}"><small>${label}</small>${body}</div>`;
const PROJECT_KEY = '<small><i class="key pj"></i>from the project</small>';
const legend = () =>
  (G.nodes.some(n => inView(n) && n.issues.length) ? '<small><i class="key"></i>broken</small>' : '') +
  (touches([...G.dup.ring]) ? '<small><i class="key dup"></i>duplicate or similar</small>' : '') +
  (G.nodes.some(n => inView(n) && n.off) ? '<small><i class="key off"></i>disabled</small>' : '') +
  (G.mixed ? PROJECT_KEY : '');
const kindMenu = ks => {
  const count = k =>
      G.edges.filter(e => e.kind === k && e.weight > 0 && connects(e) && inReach(e.a) && inReach(e.b)).length,
    name = k => (k === 'core' ? T('Calls', 'link') : KIND[k][0].toUpperCase() + KIND[k].slice(1));
  return `<select id="kinds" aria-label="Connections"><option value="">All</option>${ks
    .map(k => `<option value="${k}"${kind === k ? ' selected' : ''}>${name(k)} (${nf(count(k))})</option>`)
    .join('')}</select>`;
};
const periodMenu = () => {
  const from = new Date(G.first).toLocaleDateString('en-US', { timeZone: 'UTC' }),
    history = `history since ${from}`;
  return `<select id="per" aria-label="Usage period" title="${history}">${[
    [7, '7 days'],
    [30, '30 days'],
    [90, '90 days'],
    [0, `Since ${from}`],
  ]
    .map(([v, l]) => `<option value="${v}"${v === period ? ' selected' : ''}>${l}</option>`)
    .join('')}</select>`;
};
const bar = () => {
  const ks = Object.keys(KIND).filter(k => G.edges.some(e => e.kind === k)),
    hidden = hideOff && offUseful(),
    held = document.activeElement;
  if (!ks.includes(kind)) kind = ''; // the chosen app may have no connection of this kind
  const draw = (box, html) => {
    const had = box.contains(held);
    box.innerHTML = html;
    // the controls were redrawn: the keyboard goes on from the same one
    if (!had) return;
    const all = [...box.querySelectorAll('button, select')],
      same = x => x.id === held.id && Object.entries(held.dataset).every(([k, v]) => x.dataset[k] === v);
    (all.find(same) ?? all[0] ?? $('q')).focus();
  };
  draw(
    $('bar'),
    appBar() +
      reachBar() +
      // the cards don't use the connection filter, so there it is not a reason to clear
      (app || reach || kind || hidden
        ? `<button data-clear${app || reach || hidden ? '' : ' class="kx"'}>Clear filters</button>`
        : ''),
  );
  draw(
    $('more'),
    group('Connections', kindMenu(ks), kind, ' kx') +
      offBar() +
      (G.dated ? group('Use', periodMenu(), period) : ''),
  );
  $('flt').classList.toggle('lim', !!(kind || period || hidden));
  $('legend').innerHTML = legend();
  $('fresh').hidden = !live || !!G.repo;
};
$('fresh').onclick = () => pull('harness.json?fresh');
$('bar').onclick = e => {
  const b = e.target.closest('button');
  if (!b) return;
  if ('app' in b.dataset) return pickApp(b.dataset.app);
  if ('reach' in b.dataset) return pickReach(b.dataset.reach);
  app = reach = kind = '';
  setHideOff(false);
  build(raw0, true);
};
const pickKind = k => {
  kind = k;
  if (!sel) {
    mark = null;
    lobeSel = null;
    row = '';
  }
  bar();
  focus();
  panel();
};
$('more').onclick = e => {
  const b = e.target.closest('[data-off]');
  if (b) pickOff(b.dataset.off);
};
$('bar').onchange = $('more').onchange = e => {
  if ('apps' in e.target.dataset) return pickApp(e.target.value);
  if (e.target.id === 'kinds') return pickKind(e.target.value);
  if (e.target.id !== 'per') return;
  period = +e.target.value;
  usage();
  look = mark = null;
  bar();
  focus();
  panel();
};
// a tap outside closes the filters under the map
addEventListener('pointerdown', e => $('flt').contains(e.target) || ($('flt').open = false));
