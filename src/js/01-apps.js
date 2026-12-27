/* ---- Apps: todos os agentes de código no mesmo mapa ---- */
const APP = { claude: 'Claude Code', codex: 'Codex', copilot: 'GitHub Copilot' };
const FIXED = Object.keys(APP);
let app = ''; // filtro escolhido; vazio mostra todos
// os demais agentes vêm no próprio scan, então um agente novo não exige mudar a página
const learnApps = raw => {
  for (const k of Object.keys(APP)) if (!FIXED.includes(k)) delete APP[k];
  const more = raw.apps && typeof raw.apps === 'object' ? Object.entries(raw.apps) : [];
  for (const [k, label] of more.slice(0, 60))
    if (!FIXED.includes(k) && /^[a-z0-9]+(-[a-z0-9]+)*$/.test(k))
      APP[k] =
        String(label)
          .replace(/[^\p{L}\p{N} .,/()+-]/gu, '')
          .slice(0, 40) || k; // o nome vira HTML
};
// tools que os hooks de cada app costumam vigiar; nos demais, as que o scan listou
const WATCHED = {
  claude: ['Bash', 'Read', 'Edit', 'Write', 'Grep', 'Glob', 'Agent'],
  codex: ['Bash', 'apply_patch', 'spawn_agent'],
  copilot: ['bash', 'view', 'edit', 'create', 'grep', 'glob', 'task'],
};
const watchedTools = () => {
  const own = WATCHED[G.app] || G.main.filter(n => n.type === 'tool').map(n => n.called);
  return own.length ? own : ['*'];
};
// o mesmo evento muda de nome entre os apps
const eventOf = n =>
  n.plain
    .toLowerCase()
    .replace(/^before(?=tool$)/, 'pre')
    .replace(/^after(?=tool$)/, 'post')
    .replace(/^(pre|post)tool$/, '$1tooluse');
const onTool = n => n.type === 'hook' && /^p(re|ost)tooluse$/.test(eventOf(n)) && n.handlers.length;
const allOf = l => (l.length < 2 ? l.join('') : `${l.slice(0, -1).join(', ')} e ${l.at(-1)}`);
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
const appKeys = () => {
  const l = [['', 'Todos'], ...G.apps.map(k => [k, APP[k]])];
  if (l.length > 5)
    return `<select data-apps aria-label="App">${l.map(([k, x]) => `<option value="${k}"${app === k ? ' selected' : ''}>${x}</option>`).join('')}</select>`; // com muitos agentes, os botões tomariam a tela
  return l.map(([k, x]) => `<button data-app="${k}" aria-pressed="${app === k}">${x}</button>`).join('');
};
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
  const k = n.apps[0],
    label = APP[k],
    x = n.called,
    nm = esc(x),
    plug = n.type === 'plugin' ? n : owner(n);
  if (plug?.type === 'plugin') {
    const how =
      k === 'gemini'
        ? `Para desligar sem apagar:${cmd(`gemini extensions disable ${plug.called}`)}`
        : /^(codex|copilot)$/.test(k)
          ? `Abra <code>${k === 'codex' ? '/plugins' : '/plugin'}</code> no ${k === 'codex' ? 'Codex' : 'Copilot'} para desligar ou remover.`
          : `Desligue ou remova pelo ${label}, ou no arquivo ou pasta que aparece abaixo.`;
    return `${n === plug ? '' : `Faz parte do plugin ${esc(plug.called)}, que liga e desliga por inteiro. `}${how}`;
  }
  if (n.type === 'tool' || n.note === 'app')
    return 'Vem embutido no app. Não há arquivo para editar ou excluir.';
  if (n.apps.length > 1) return `${EDITS} A mudança vale para ${allOf(n.apps.map(a => APP[a]))}.`;
  if (n.type === 'skill' && k === 'codex')
    return `${EDITS} Para desligar sem apagar:${cmd(`[[skills.config]]\nname = "${x}"\nenabled = false`)}No Codex, isso vai no <code>~/.codex/config.toml</code>.`;
  if (n.type === 'skill' && /^(copilot|gemini)$/.test(k))
    return `${EDITS} Para desligar sem apagar:${cmd(k === 'copilot' ? `copilot skill disable ${x}` : `gemini skills disable ${x}`)}`;
  if (n.type === 'mcp' && /^(codex|gemini)$/.test(k)) return `Para remover:${cmd(`${k} mcp remove ${x}`)}`;
  if (n.type === 'mcp' && k === 'copilot') return `No Copilot, use <code>/mcp disable ${nm}</code>.`;
  if (n.type === 'mcp')
    return `Tire a entrada <code>${nm}</code> do arquivo abaixo, ou desligue pelo ${label}.`;
  return EDITS;
};
