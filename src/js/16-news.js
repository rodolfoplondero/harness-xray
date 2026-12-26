/* ---- O que mudou desde a última vez que a pessoa marcou como visto (só no modo local) ---- */
const PART = {
  desc: 'descrição',
  text: 'texto',
  mark: 'comando, script ou endereço',
  risk: 'sinais de risco',
  off: 'ligada ou desligada',
};
// hook, MCP e peça de plugin mudam o que roda na máquina sem que a pessoa abra um arquivo
const alarming = x => !x.updated && (/^(hook|mcp)$/.test(x.type) || (!!x.plugin && x.how !== 'gone'));
const alarms = () => (G.news?.items || []).filter(alarming);
const newsBlock = () => {
  if (!G.news) return '';
  const all = G.news.items,
    since = `<h2 class="sec">Desde ${when(G.news.since)}</h2>`;
  if (!all.length)
    return `${since}<p><b>Nada mudou fora deste mapa.</b></p><p class="meta">O que você muda por aqui não entra nesta lista.</p>`;
  const row = x => {
      const what =
        x.how === 'new'
          ? 'nova'
          : x.how === 'gone'
            ? 'removida'
            : `mudou: ${x.what.map(k => PART[k]).join(', ')}`;
      return `<li>${byId.has(x.id) ? btn(byId.get(x.id)) : `<b>${esc(x.name)}</b>`}<p><span>${TYPE[x.type]}, ${what}${x.updated ? '. O plugin foi atualizado' : ''}</span></p></li>`;
    },
    part = (title, text, l) =>
      l.length
        ? `<h3>${title} (${l.length})</h3><p class="meta">${text}</p><ul class="du">${l.slice(0, 80).map(row).join('')}</ul>${l.length > 80 ? `<p class="meta">e mais ${nf(l.length - 80)}</p>` : ''}`
        : '';
  return `${since}${part('Confira', 'Hooks, MCPs e peças de plugin que mudaram fora deste mapa. Se não foi você, leia antes de usar.', all.filter(alarming))}${part(
    'Outras mudanças',
    'Edições suas em outro programa, atualizações de plugin e peças removidas.',
    all.filter(x => !alarming(x)),
  )}<div class="acts"><button data-seen class="pri">Marcar como visto</button></div>`;
};
