/* ---- Perfis ---- */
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
  if (!P.length)
    return '<div class="det"><p>Nenhum plugin que dê para ligar e desligar neste scan.</p></div>';
  const base = weigh(G.nodes.filter(n => !P.includes(owner(n)))),
    tk = P.filter(p => on.has(p.key) && !p.off).reduce((t, p) => t + weigh(members(p)), base),
    cold = P.some(p => on.has(p.key) && p.off);
  return `<div class="det"><p>Um perfil é um conjunto de plugins ligados. Escolha, salve com um nome e troque tudo de uma vez.</p>
 ${G.profiles.length ? `<h2 class="sec">Seus perfis</h2><ul class="du">${G.profiles.map((p, i) => `<li><p><b>${esc(p.name)}</b> <span>${pl(p.on.length, 'plugin ligado', 'plugins ligados')}</span></p><div class="da"><button data-pf="${i}">Ver</button><button data-px="${i}">Apagar perfil</button></div></li>`).join('')}</ul>` : ''}
 <h2 class="sec">Plugins ligados: ${on.size} de ${P.length}</h2><p class="meta">~${nf(tk)} tokens fixos por sessão${cold ? ', sem contar os que estão desativados hoje' : ''}.</p>
 ${P.map(p => `<label class="ck"><input type="checkbox" data-pk="${esc(p.key)}"${on.has(p.key) ? ' checked' : ''}><span>${esc(p.name)}<small>${p.off ? 'desativado hoje' : `~${nf(weigh(members(p)))} tokens`}</small></span></label>`).join('')}
 <label class="fd2">Nome do perfil<input id="pn" maxlength="60" placeholder="Código, escrita…" value="${esc(profName)}"></label>
 <div class="acts">${
   can()
     ? `<button data-psave>Salvar perfil</button> <button data-papply class="pri"${n ? '' : ' disabled'}>${n ? `Aplicar ${pl(n, 'mudança', 'mudanças')}` : 'Nada a mudar'}</button>`
     : `<button data-cp="${esc(
         Object.entries(d)
           .map(([k, v]) => `claude plugin ${v ? 'enable' : 'disable'} ${k}`)
           .join('\n'),
       )}"${n ? '' : ' disabled'}>${n ? `Copiar ${pl(n, 'comando', 'comandos')}` : 'Nada a mudar'}</button>`
 }</div>
 <p class="meta">${can() ? 'Aplicar grava enabledPlugins no settings.json, guarda a versão anterior e pode ser desfeito. Vale nas próximas sessões, ou nesta depois de /reload-plugins.' : 'Salvar e aplicar perfis funciona no seu computador, com --serve. Aqui você copia os comandos.'}</p></div>`;
};
