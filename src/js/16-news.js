/* ---- What changed since the person last marked it as seen (local mode only) ---- */
const PART = {
  desc: 'description',
  text: T('text'),
  mark: 'command, script or address',
  risk: 'risk signs',
  off: 'on or off',
};
// a hook, an MCP or a plugin piece changes what runs on the machine without the person opening a file
const alarming = x => !x.updated && (/^(hook|mcp)$/.test(x.type) || (!!x.plugin && x.how !== 'gone'));
const alarms = () => (G.news?.items || []).filter(alarming);
const newsBlock = () => {
  if (!G.news) return '';
  const all = G.news.items,
    since = `<h2 class="sec">Since ${when(G.news.since)}</h2>`;
  if (!all.length)
    return `${since}<p><b>Nothing changed outside this map.</b></p><p class="meta">What you change here doesn't go in this list.</p>`;
  const row = x => {
      const what =
        x.how === 'new'
          ? T('new')
          : x.how === 'gone'
            ? 'removed'
            : `changed: ${x.what.map(k => PART[k]).join(', ')}`;
      return `<li>${byId.has(x.id) ? btn(byId.get(x.id)) : `<b>${esc(x.name)}</b>`}<p><span>${TYPE[x.type]}, ${what}${x.updated ? '. The plugin was updated' : ''}</span></p></li>`;
    },
    part = (title, text, l) =>
      l.length
        ? `<h3>${title} (${l.length})</h3><p class="meta">${text}</p><ul class="du">${l.slice(0, 80).map(row).join('')}</ul>${l.length > 80 ? `<p class="meta">and more: ${nf(l.length - 80)}</p>` : ''}`
        : '';
  return `${since}${part('Check', "Hooks, MCPs and plugin pieces that changed outside this map. If it wasn't you, read them before using them.", all.filter(alarming))}${part(
    'Other changes',
    'Your edits in another program, plugin updates and removed pieces.',
    all.filter(x => !alarming(x)),
  )}<div class="acts"><button data-seen class="pri">Mark as seen</button></div>`;
};
