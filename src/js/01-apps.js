/* ---- Apps: every coding agent on the same map ---- */
const APP = { claude: 'Claude Code', codex: 'Codex', copilot: 'GitHub Copilot' };
const FIXED = Object.keys(APP);
let app = ''; // chosen filter; empty shows all of them
// the other agents come in the scan itself, so a new agent needs no change to the page
const learnApps = raw => {
  for (const k of Object.keys(APP)) if (!FIXED.includes(k)) delete APP[k];
  const more = raw.apps && typeof raw.apps === 'object' ? Object.entries(raw.apps) : [];
  for (const [k, label] of more.slice(0, 60))
    if (!FIXED.includes(k) && /^[a-z0-9]+(-[a-z0-9]+)*$/.test(k))
      APP[k] =
        String(label)
          .replace(/[^\p{L}\p{N} .,/()+-]/gu, '')
          .slice(0, 40) || k; // the name becomes HTML
};
// tools that each app's hooks usually watch; for the others, the ones the scan listed
const WATCHED = {
  claude: ['Bash', 'Read', 'Edit', 'Write', 'Grep', 'Glob', 'Agent'],
  codex: ['Bash', 'apply_patch', 'spawn_agent'],
  copilot: ['bash', 'view', 'edit', 'create', 'grep', 'glob', 'task'],
};
const watchedTools = () => {
  const own = WATCHED[G.app] || G.main.filter(n => n.type === 'tool').map(n => n.called);
  return own.length ? own : ['*'];
};
// the same event has a different name in each app
const eventOf = n =>
  n.plain
    .toLowerCase()
    .replace(/^before(?=tool$)/, 'pre')
    .replace(/^after(?=tool$)/, 'post')
    .replace(/^(pre|post)tool$/, '$1tooluse');
const onTool = n => n.type === 'hook' && /^p(re|ost)tooluse$/.test(eventOf(n)) && n.handlers.length;
const allOf = l => (l.length < 2 ? l.join('') : `${l.slice(0, -1).join(', ')} and ${l.at(-1)}`);
// keeps only the chosen app and marks the app under analysis: score, cost and findings always cover a single app
const narrowTo = g => {
  const real = n => n.type !== 'tool' && n.note !== 'app';
  g.apps = Object.keys(APP).filter(k => g.nodes.some(n => real(n) && n.apps.includes(k)));
  if (!g.apps.includes(app)) app = '';
  g.app = app || g.apps[0] || 'claude';
  if (app) {
    const ids = new Set((g.nodes = g.nodes.filter(n => n.apps.includes(app))).map(n => n.id));
    g.edges = g.edges.filter(e => ids.has(e.source) && ids.has(e.target));
    g.clash = g.clash?.filter(x => x.ids.every(i => ids.has(i))) ?? null;
  }
  for (const n of g.nodes) {
    n.main = n.apps.includes(g.app);
    n.plain = n.apps.includes('claude') ? n.name : n.called;
    if (g.app !== 'claude' && g.app in n.appTokens) n.tokens = n.appTokens[g.app];
  }
  g.main = g.nodes.filter(n => n.main);
  const main = new Set(g.main.map(n => n.id));
  g.rivals = g.clash || [];
  g.clash &&= g.clash.filter(x => x.ids.every(i => main.has(i)));
  return g;
};
const appKeys = () => {
  const l = [['', T('All', 'apps')], ...G.apps.map(k => [k, APP[k]])];
  if (l.length > 5)
    return `<select data-apps aria-label="App">${l.map(([k, x]) => `<option value="${k}"${app === k ? ' selected' : ''}>${x}</option>`).join('')}</select>`; // with many agents, the buttons would take over the screen
  return l.map(([k, x]) => `<button data-app="${k}" aria-pressed="${app === k}">${x}</button>`).join('');
};
const appBar = () => (G.apps.length < 2 ? '' : `<small>App</small>${appKeys()}<span class="gap"></span>`);
// the bar is not shown in the phone list, so the filter goes next to the tabs
const appTabs = () =>
  G.apps.length < 2 ? '' : `<div class="fl ap" role="group" aria-label="App">${appKeys()}</div>`;
const pickApp = k => {
  app = k;
  build(raw0, true);
};
const appNote = () =>
  G.apps.length > 1 && !app
    ? `<p class="meta">The score, costs and findings are for ${APP[G.app]}. To see another app's, pick it at the top.</p>`
    : '';
// how to change or remove a piece that is not Claude Code's
const elsewhere = n => {
  const k = n.apps[0],
    label = APP[k],
    x = n.called,
    nm = esc(x),
    plug = n.type === 'plugin' ? n : owner(n);
  if (plug?.type === 'plugin') {
    const how =
      k === 'gemini'
        ? `To turn it off without deleting:${cmd(`gemini extensions disable ${plug.called}`)}`
        : /^(codex|copilot)$/.test(k)
          ? `${T('Open', 'command')} <code>${k === 'codex' ? '/plugins' : '/plugin'}</code> ${T('in', 'app')} ${k === 'codex' ? 'Codex' : 'Copilot'} to turn it off or remove it.`
          : `Turn it off or remove it in ${label}, or in the file or folder shown below.`;
    return `${n === plug ? '' : `Part of the plugin ${esc(plug.called)}, which turns on and off as a whole. `}${how}`;
  }
  if (n.type === 'tool' || n.note === 'app')
    return 'It comes with the app. There is no file to edit or delete.';
  if (n.apps.length > 1) return `${EDITS} The change applies to ${allOf(n.apps.map(a => APP[a]))}.`;
  if (n.type === 'skill' && k === 'codex')
    return `${EDITS} To turn it off without deleting:${cmd(`[[skills.config]]\nname = "${x}"\nenabled = false`)}In Codex, this goes in <code>~/.codex/config.toml</code>.`;
  if (n.type === 'skill' && /^(copilot|gemini)$/.test(k))
    return `${EDITS} To turn it off without deleting:${cmd(k === 'copilot' ? `copilot skill disable ${x}` : `gemini skills disable ${x}`)}`;
  if (n.type === 'mcp' && /^(codex|gemini)$/.test(k)) return `To remove it:${cmd(`${k} mcp remove ${x}`)}`;
  if (n.type === 'mcp' && k === 'copilot') return `${T('In Copilot, use')} <code>/mcp disable ${nm}</code>.`;
  if (n.type === 'mcp')
    return `Remove the entry <code>${nm}</code> from the file below, or turn it off in ${label}.`;
  return EDITS;
};
