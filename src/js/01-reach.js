/* ---- Scope: what belongs to the user and what belongs to the project. Pieces from a plugin, the account, the organization or the app belong to neither ---- */
const REACH = { '': T('All', 'scope'), user: 'User', project: 'Project' };
let reach = ''; // chosen filter; empty shows everything
const HOMES = /^~[\\/](\.|Documents[\\/]Cline|Cline[\\/])/; // each agent keeps its own things in a hidden folder in the home
const under = (path, folder) =>
  !!folder && (path === folder || path.startsWith(folder + '/') || path.startsWith(folder + '\\'));
// hooks, permissions, settings and memories carry no scope: the folder they come from decides
const ownerOf = (path, { home, project }) => {
  if (/[\\/](synced|plugins[\\/](cache|marketplaces)|installed-plugins)[\\/]/.test(path)) return ''; // comes from the account or from a plugin
  if (HOMES.test(project) && !under(path, home) && under(path, project)) return 'project';
  if (HOMES.test(path) || under(path, home)) return /[\\/]projects[\\/]/.test(path) ? 'project' : 'user'; // auto memory belongs to this project
  if (under(path, project)) return 'project';
  const folder = path.replace(/[\\/][^\\/]*$/, '');
  return folder && under(project, folder) ? 'project' : ''; // CLAUDE.md in a folder above the project
};
const setReach = (g, raw) => {
  const at = { home: String(raw.scope?.home ?? ''), project: String(raw.scope?.project ?? '') },
    plugins = new Set(g.nodes.filter(n => n.type === 'plugin').map(n => n.id)),
    packed = new Set(g.edges.filter(e => e.kind === 'contains' && plugins.has(e.source)).map(e => e.target));
  for (const n of g.nodes) {
    // the hook also names the scripts it calls: the settings file is what declares it
    const declared = n.type === 'hook' ? n.paths.filter(p => /\.(json|toml)$/.test(p)) : [];
    n.from =
      plugins.has(n.id) || (packed.has(n.id) && n.type !== 'hook') || n.type === 'tool' || n.note === 'app'
        ? []
        : n.scope
          ? [{ local: 'project' }[n.scope] ?? n.scope]
          : (declared.length ? declared : n.paths).map(p => ownerOf(p, at));
    n.from = Object.keys(REACH).filter(k => k && n.from.includes(k));
  }
  g.count = Object.fromEntries(
    Object.keys(REACH).map(k => [k, g.nodes.filter(n => !k || n.from.includes(k)).length]),
  );
  g.mixed = !g.repo && g.count.project > 0;
  if (g.repo || !g.count[reach]) reach = '';
};
// the choice to hide what is disabled changes what is on screen, not the score or the findings
const OFF_KEY = 'harness-disabled-v1';
let hideOff = false;
try {
  hideOff = localStorage.getItem(OFF_KEY) === 'hide';
} catch {}
const setHideOff = hide => {
  hideOff = hide;
  try {
    if (hide) localStorage.setItem(OFF_KEY, 'hide');
    else localStorage.removeItem(OFF_KEY);
  } catch {}
};
const kept = n => !hideOff || !n.off;
const inReach = n => !reach || n.type === 'core' || n.from.includes(reach);
const inView = n => inReach(n) && kept(n);
// a problem shared by several pieces counts in the scope of any of them
const touches = l => l.some(inReach);
const ours = n => G.mixed && n.from.includes('project');
// a piece hidden by a filter still shows when the current choice points to it
const visible = n => inView(n) || !!on?.has(n);
const countOf = k => G.nodes.filter(n => n.type !== 'core' && (!k || n.from.includes(k)) && kept(n)).length;
// a scope with no pieces is left out, and the filter too when no choice would change the list
const reachKeys = () =>
  Object.entries(REACH)
    .filter(([k]) => G.count[k])
    .map(
      ([k, l]) =>
        `<button data-reach="${k}" aria-pressed="${reach === k}">${l} <span class="n">${nf(countOf(k))}</span></button>`,
    )
    .join('');
const reachUseful = () =>
  !G.repo && Object.keys(REACH).some(k => k && G.count[k] && G.count[k] < G.count['']);
const reachBar = () => (reachUseful() ? group('Scope', `<div class="seg">${reachKeys()}</div>`, reach) : '');
// the bar is not shown in the phone list, so the filter goes next to the pieces
const reachTabs = () =>
  reachUseful() ? `<div class="fl ap" role="group" aria-label="Scope">${reachKeys()}</div>` : '';
const offUseful = () => G.nodes.some(n => n.off);
const offKeys = () =>
  `<button data-off="" aria-pressed="${!hideOff}">Show <span class="n">${nf(G.nodes.filter(n => n.off && inReach(n)).length)}</span></button><button data-off="hide" aria-pressed="${hideOff}">Hide</button>`;
const offBar = () => (offUseful() ? group('Disabled', `<div class="seg">${offKeys()}</div>`, hideOff) : '');
const offTabs = () =>
  offUseful()
    ? `<div class="fl ap" role="group" aria-label="Disabled"><small>Disabled</small>${offKeys()}</div>`
    : '';
const refilter = () => {
  arrange();
  lit0 = '';
  bar();
  board();
  focus();
  panel();
};
const pickReach = k => {
  reach = k;
  refilter();
};
const pickOff = k => {
  setHideOff(k === 'hide');
  refilter();
};
const reachNote = () =>
  reach
    ? '<p class="meta">The score and the findings follow the scope. The clean-up plan covers the whole harness.</p>'
    : '';
