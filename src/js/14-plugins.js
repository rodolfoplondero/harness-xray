/* ---- Plugins ---- */
const plugTab = () => {
  groups = [];
  const many = {
      skill: 'skills',
      command: 'comandos',
      agent: 'agentes',
      mcp: 'MCPs',
      hook: 'eventos de hook',
    },
    one = { skill: 'skill', command: 'comando', agent: 'agente', mcp: 'MCP', hook: 'evento de hook' };
  const L = G.nodes
    .filter(n => n.type === 'plugin')
    .map(p => {
      const kids = [...new Set(p.links.filter(e => e.kind === 'contains' && e.a === p).map(e => e.b))].sort(
        (a, b) => b.tokens - a.tokens || a.name.localeCompare(b.name),
      );
      return {
        p,
        kids,
        tk: kids.reduce((t, n) => t + n.tokens, 0),
        us: kids.reduce((t, n) => t + n.uses, 0),
      };
    })
    .sort((a, b) => a.p.off - b.p.off || b.tk - a.tk || b.kids.length - a.kids.length);
  const m = Math.max(1, ...L.map(x => x.tk));
  return `<div class="det"><h2 class="sec">${pl(L.length, 'plugin', 'plugins')}</h2><p class="meta">Somam ~${nf(L.reduce((t, x) => t + x.tk, 0))} tokens fixos por sessão. ${L.some(x => x.p.off) ? 'Os desativados aparecem no fim e não somam.' : ''}</p><ul class="du">${L.map(
    ({ p, kids, tk, us }) => {
      const i = groups.push([p, ...kids]) - 1,
        by = {};
      for (const n of kids) by[n.type] = (by[n.type] || 0) + 1;
      return `<li><button class="cost" data-id="${esc(p.id)}"><span><b>${icon(p)}${esc(p.name)}</b></span><b>${p.off ? 'desativado' : tk ? '~' + nf(tk) : 'sem custo medido'}</b><i style="width:${(tk / m) * 100}%"></i></button><p><span>${
        Object.keys(many)
          .filter(k => by[k])
          .map(k => `${by[k]} ${by[k] === 1 ? one[k] : many[k]}`)
          .join(', ') || 'Nenhuma peça no scan'
      }${G.used ? `, ${pl(us, 'chamada', 'chamadas')}${period ? ` em ${period} dias` : ''}` : ''}${p.issues.length ? `, <b>${pl(p.issues.length, 'problema', 'problemas')}</b>` : ''}</span></p>
  ${kids.length ? `<details><summary>Ver peças</summary>${kids.map(n => `<button class="dn" data-id="${esc(n.id)}">${icon(n)}${esc(n.name.startsWith(p.name + ':') ? n.name.slice(p.name.length + 1) : n.name)} <small>${TYPE[n.type]}${n.tokens ? `, ~${nf(n.tokens)} tokens` : ''}</small></button>`).join('')}</details>` : ''}<div class="da"><button data-doc="${esc(p.id)}">Ler arquivos</button><button data-mark="${i}">Ver no mapa</button></div></li>`;
    },
  ).join('')}</ul></div>`;
};
