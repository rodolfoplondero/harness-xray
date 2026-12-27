/* ---- Profiles ---- */
let prof = null,
  profName = '';
const plugs = () =>
  G.nodes.filter(n => n.type === 'plugin' && n.key).sort((a, b) => a.name.localeCompare(b.name));
const profSet = () =>
  prof ??
  new Set(
    plugs()
      .filter(p => !p.off)
      .map(p => p.key),
  );
const profDiff = on =>
  Object.fromEntries(
    plugs()
      .filter(p => on.has(p.key) === p.off)
      .map(p => [p.key, on.has(p.key)]),
  );
const profTab = () => {
  const P = plugs(),
    on = profSet(),
    d = profDiff(on),
    n = Object.keys(d).length;
  if (!P.length) return '<div class="det"><p>No plugin that can be turned on or off in this scan.</p></div>';
  const base = weigh(G.main.filter(n => !P.includes(owner(n)))),
    tk = P.filter(p => on.has(p.key) && !p.off).reduce((t, p) => t + weigh(members(p)), base),
    cold = P.some(p => on.has(p.key) && p.off);
  return `<div class="det"><p>A profile is a set of enabled plugins. Choose them, save the set under a name and switch everything at once.</p>
 ${G.profiles.length ? `<h2 class="sec">Your profiles</h2><ul class="du">${G.profiles.map((p, i) => `<li><p><b>${esc(p.name)}</b> <span>${pl(p.on.length, 'plugin on', 'plugins on')}</span></p><div class="da"><button data-pf="${i}">View</button><button data-px="${i}">Delete profile</button></div></li>`).join('')}</ul>` : ''}
 <h2 class="sec">Plugins on: ${on.size} of ${P.length}</h2><p class="meta">~${nf(tk)} fixed tokens per session${cold ? ', not counting the ones disabled today' : ''}.</p>
 ${P.map(p => `<label class="ck"><input type="checkbox" data-pk="${esc(p.key)}"${on.has(p.key) ? ' checked' : ''}><span>${esc(p.name)}<small>${p.off ? 'disabled today' : `~${nf(weigh(members(p)))} tokens`}</small></span></label>`).join('')}
 <label class="fd2">Profile name<input id="pn" maxlength="60" placeholder="Code, writing…" value="${esc(profName)}"></label>
 <div class="acts">${
   can()
     ? `<button data-psave>Save profile</button> <button data-papply class="pri"${n ? '' : ' disabled'}>${n ? `Apply ${pl(n, 'change', 'changes')}` : 'Nothing to change'}</button>`
     : `<button data-cp="${esc(
         Object.entries(d)
           .map(([k, v]) => `claude plugin ${v ? 'enable' : 'disable'} ${k}`)
           .join('\n'),
       )}"${n ? '' : ' disabled'}>${n ? `Copy ${pl(n, 'command', 'commands')}` : 'Nothing to change'}</button>`
 }</div>
 <p class="meta">${can() ? 'Applying writes enabledPlugins to settings.json, keeps the previous version and can be undone. It applies from the next session, or in this one after /reload-plugins.' : 'Saving and applying profiles works on your computer, with --serve. Here you can copy the commands.'}</p></div>`;
};
