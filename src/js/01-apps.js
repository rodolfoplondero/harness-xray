/* ---- Apps: Claude Code, Codex e GitHub Copilot no mesmo mapa ---- */
const APP = { claude: 'Claude Code', codex: 'Codex', copilot: 'GitHub Copilot' };
let app = ''; // filtro escolhido; vazio mostra todos
// tools que os hooks de cada app costumam vigiar
const WATCHED = {
  claude: ['Bash', 'Read', 'Edit', 'Write', 'Grep', 'Glob', 'Agent'],
  codex: ['Bash', 'apply_patch', 'spawn_agent'],
  copilot: ['bash', 'view', 'edit', 'create', 'grep', 'glob', 'task'],
};
const onTool = n => n.type === 'hook' && /^P(re|ost)ToolUse$/i.test(n.plain) && n.handlers.length;
// deixa só o app escolhido e marca o app da análise: nota, custo e achados são sempre de um app só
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
const appKeys = () =>
  [['', 'Todos'], ...G.apps.map(k => [k, APP[k]])]
    .map(([k, l]) => `<button data-app="${k}" aria-pressed="${app === k}">${l}</button>`)
    .join('');
const appBar = () => (G.apps.length < 2 ? '' : `<small>App</small>${appKeys()}<span class="gap"></span>`);
// na lista do celular a barra não aparece, então o filtro vai junto das abas
const appTabs = () =>
  G.apps.length < 2 ? '' : `<div class="fl ap" role="group" aria-label="App">${appKeys()}</div>`;
const pickApp = k => {
  app = k;
  build(raw0, true);
};
const appNote = () =>
  G.apps.length > 1 && !app
    ? `<p class="meta">A nota, os custos e os achados são do ${APP[G.app]}. Para ver os de outro app, escolha-o no alto.</p>`
    : '';
// como mudar ou remover uma peça que não é do Claude Code
const elsewhere = n => {
  const codex = n.apps.includes('codex'),
    nm = esc(n.called),
    plug = n.type === 'plugin' ? n : owner(n);
  if (plug?.type === 'plugin')
    return `${n === plug ? '' : `Faz parte do plugin ${esc(plug.called)}, que liga e desliga por inteiro. `}Abra <code>${codex ? '/plugins' : '/plugin'}</code> no ${codex ? 'Codex' : 'Copilot'} para desligar ou remover.`;
  if (n.type === 'tool' || n.note === 'app')
    return 'Vem embutido no app. Não há arquivo para editar ou excluir.';
  if (n.type === 'skill')
    return `${EDITS} Para desligar sem apagar:${codex ? cmd(`[[skills.config]]\nname = "${n.called}"\nenabled = false`) : cmd(`copilot skill disable ${n.called}`)}${codex ? 'No Codex, isso vai no <code>~/.codex/config.toml</code>.' : ''}`;
  if (n.type === 'mcp')
    return codex
      ? `Para remover:${cmd(`codex mcp remove ${n.called}`)}`
      : `No Copilot, use <code>/mcp disable ${nm}</code>.`;
  return EDITS;
};
