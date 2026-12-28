/* ---- Plugins ---- */
const plugTab = () => {
  const many = {
      skill: 'skills',
      command: 'commands',
      agent: T('agents'),
      mcp: 'MCPs',
      hook: 'hook events',
    },
    one = { skill: 'skill', command: T('command'), agent: T('agent'), mcp: 'MCP', hook: 'hook event' };
  const L = G.nodes
    .filter(n => n.type === 'plugin' && kept(n))
    .map(p => {
      const kids = [
        ...new Set(
          p.links
            .filter(e => e.kind === 'contains' && e.a === p)
            .map(e => e.b)
            .filter(kept),
        ),
      ].sort((a, b) => b.tokens - a.tokens || a.name.localeCompare(b.name));
      return {
        p,
        kids,
        tk: kids.reduce((t, n) => t + n.tokens, 0),
        us: kids.reduce((t, n) => t + n.uses, 0),
      };
    })
    .sort((a, b) => a.p.off - b.p.off || b.tk - a.tk || b.kids.length - a.kids.length);
  const m = Math.max(1, ...L.map(x => x.tk));
  return `<div class="det"><h2 class="sec">${pl(L.length, 'plugin', 'plugins')}</h2><p class="meta">They add up to ~${nf(L.reduce((t, x) => t + x.tk, 0))} fixed tokens per session. ${L.some(x => x.p.off) ? "Disabled ones come last and don't add up." : ''}</p><ul class="du">${L.map(
    ({ p, kids, tk, us }) => {
      const i = groups.push([p, ...kids]) - 1,
        by = {};
      for (const n of kids) by[n.type] = (by[n.type] || 0) + 1;
      return `<li><button class="cost" data-id="${esc(p.id)}"><span><b>${icon(p)}${esc(p.name)}</b></span><b>${p.off ? T('disabled', 'plugin') : tk ? '~' + nf(tk) : 'no measured cost'}</b><i style="width:${(tk / m) * 100}%"></i></button><p><span>${
        Object.keys(many)
          .filter(k => by[k])
          .map(k => `${by[k]} ${by[k] === 1 ? one[k] : many[k]}`)
          .join(', ') || 'No pieces in the scan'
      }${G.used ? `, ${pl(us, 'call', 'calls')}${period ? ` in ${period} days` : ''}` : ''}${p.issues.length ? `, <b>${pl(p.issues.length, 'problem', 'problems')}</b>` : ''}</span></p>
  ${kids.length ? `<details><summary>View pieces</summary>${kids.map(n => `<button class="dn" data-id="${esc(n.id)}">${icon(n)}${esc(n.name.startsWith(p.name + ':') ? n.name.slice(p.name.length + 1) : n.name)} <small>${TYPE[n.type]}${n.tokens ? `, ~${nf(n.tokens)} tokens` : ''}</small></button>`).join('')}</details>` : ''}<div class="da"><button data-doc="${esc(p.id)}">Read files</button><button data-mark="${i}">Show on map</button></div></li>`;
    },
  ).join('')}</ul></div>`;
};
