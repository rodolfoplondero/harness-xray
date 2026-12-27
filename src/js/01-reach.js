/* ---- Escopo: o que é do usuário e o que é do projeto. Peças de plugin, da conta, da organização e do app não são de nenhum dos dois ---- */
const REACH = { '': 'Tudo', user: 'Usuário', project: 'Projeto' };
let reach = ''; // filtro escolhido; vazio mostra tudo
const HOMES = /^~[\\/](\.|Documents[\\/]Cline|Cline[\\/])/; // cada agente guarda o que é seu em uma pasta oculta da home
const under = (path, folder) =>
  !!folder && (path === folder || path.startsWith(folder + '/') || path.startsWith(folder + '\\'));
// hooks, permissões, configurações e memórias não trazem escopo: vale a pasta de onde vêm
const ownerOf = (path, { home, project }) => {
  if (/[\\/](synced|plugins[\\/](cache|marketplaces)|installed-plugins)[\\/]/.test(path)) return ''; // vem da conta ou de um plugin
  if (HOMES.test(project) && !under(path, home) && under(path, project)) return 'project';
  if (HOMES.test(path) || under(path, home)) return /[\\/]projects[\\/]/.test(path) ? 'project' : 'user'; // a memória automática é deste projeto
  if (under(path, project)) return 'project';
  const folder = path.replace(/[\\/][^\\/]*$/, '');
  return folder && under(project, folder) ? 'project' : ''; // CLAUDE.md de uma pasta acima do projeto
};
const setReach = (g, raw) => {
  const at = { home: String(raw.scope?.home ?? ''), project: String(raw.scope?.project ?? '') },
    plugins = new Set(g.nodes.filter(n => n.type === 'plugin').map(n => n.id)),
    packed = new Set(g.edges.filter(e => e.kind === 'contains' && plugins.has(e.source)).map(e => e.target));
  for (const n of g.nodes) {
    // o hook cita também os scripts que chama: quem o declara é o arquivo de configuração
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
const inReach = n => !reach || n.type === 'core' || n.from.includes(reach);
const ours = n => G.mixed && n.from.includes('project');
// quem o filtro esconde ainda aparece quando a escolha feita aponta para ele
const visible = n => inReach(n) || !!on?.has(n);
const reachKeys = () =>
  Object.entries(REACH)
    .map(
      ([k, l]) =>
        `<button data-reach="${k}" aria-pressed="${reach === k}"${G.count[k] ? '' : ' disabled'}>${l} ${nf(G.count[k])}</button>`,
    )
    .join('');
const reachBar = () => (G.repo ? '' : `<small>Escopo</small>${reachKeys()}<span class="gap"></span>`);
// na lista do celular a barra não aparece, então o filtro vai junto das peças
const reachTabs = () =>
  G.repo ? '' : `<div class="fl ap" role="group" aria-label="Escopo">${reachKeys()}</div>`;
const pickReach = k => {
  reach = k;
  lit0 = '';
  bar();
  board();
  focus();
  panel();
};
const reachNote = () =>
  reach
    ? '<p class="meta">O filtro de escopo vale para o mapa, os cartões e a lista de peças. A nota e os achados são do harness inteiro.</p>'
    : '';
