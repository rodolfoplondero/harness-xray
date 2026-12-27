/* ---- Painel leitor ---- */
const inline = s =>
  s
    .split(/(`[^`]+`)/)
    .map(p =>
      /^`[^`]+`$/.test(p)
        ? `<code>${esc(p.slice(1, -1))}</code>`
        : esc(p)
            .replace(/\*\*(.+?)\*\*/g, '<b>$1</b>')
            .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1'),
    )
    .join('');
const md = src => {
  // markdown mínimo; tudo passa por esc antes de virar HTML
  const out = [];
  let para = [],
    list = [],
    code = null;
  const end = () => {
    if (para.length) out.push(`<p>${inline(para.join(' '))}</p>`);
    if (list.length) out.push(`<ul>${list.map(x => `<li>${inline(x)}</li>`).join('')}</ul>`);
    para = [];
    list = [];
  };
  for (const l of src.split('\n')) {
    const f = l.match(/^\s*(`{3,}|~{3,})/);
    if (code) {
      if (f && f[1].length >= code.n && !l.trim().replace(/[`~]/g, '')) {
        out.push(`<pre><code>${esc(code.t.join('\n'))}</code></pre>`);
        code = null;
      } else code.t.push(l);
      continue;
    }
    if (f) {
      end();
      code = { n: f[1].length, t: [] };
      continue;
    }
    if (/^\s*\|.*\|\s*$/.test(l)) {
      end();
      const p = out.at(-1);
      if (p?.startsWith('<pre class="tb">'))
        out[out.length - 1] = p.replace('</pre>', '\n' + esc(l) + '</pre>');
      else out.push(`<pre class="tb">${esc(l)}</pre>`);
      continue;
    }
    const h = l.match(/^#{1,6}\s+(.*)/),
      i = l.match(/^\s*(?:[-*+]|\d+[.)])\s+(.*)/);
    if (h) {
      end();
      out.push(`<h4>${inline(h[1])}</h4>`);
    } else if (i) {
      if (para.length) end();
      list.push(i[1]);
    } else if (!l.trim() || /^\s*([-*_])\1{2,}\s*$/.test(l)) end();
    else if (list.length && /^\s/.test(l)) list[list.length - 1] += ' ' + l.trim();
    else {
      if (list.length) end();
      para.push(l.trim());
    }
  }
  if (code) out.push(`<pre><code>${esc(code.t.join('\n'))}</code></pre>`);
  end();
  return out.join('');
};
const tiny = p => p.replace(/\/([0-9a-f]{4})[0-9a-f-]{20,}[0-9a-f_-]*([0-9a-f]{4})(?=\/|$)/g, '/$1…$2');
const editor = p => {
  const a = (p.startsWith('~') ? G.home + p.slice(1) : p).replace(/\\/g, '/');
  return `${G.editor}://file/${a
    .replace(/^\//, '')
    .split('/')
    .map((x, i) => (i ? encodeURIComponent(x) : x))
    .join('/')}`;
};
const btn = (n, x = '') => `<button data-id="${esc(n.id)}">${icon(n)}${esc(n.name)}${x}</button>`;
const cmd = x => `<div class="cmd"><code>${esc(x)}</code><button data-cp="${esc(x)}">Copiar</button></div>`;
const EDITS = 'Abra o arquivo aqui no modo local (<code>--serve</code>) para editar.',
  LOCALDEL =
    'Abra o arquivo aqui no modo local (<code>--serve</code>) para editar, mover entre usuário e projeto ou excluir.';
const how = n => {
  // como modificar ou remover cada tipo, segundo a documentação do Claude Code
  if (!n.apps.includes('claude')) return elsewhere(n);
  const plug =
      n.type === 'plugin'
        ? n
        : n.links.find(e => e.kind === 'contains' && e.b === n && e.a.type === 'plugin')?.a,
    nm = n.called;
  const synced = p => p.key.endsWith('@synced') || p.paths.some(x => x.includes('/synced/'));
  if (n.hid && !plug)
    return 'Outra peça de mesmo nome vale no lugar desta. Renomeie uma delas, mova ou exclua a que não usa, no modo local (<code>--serve</code>).';
  if (plug && n.type !== 'hook' && n.type !== 'mcp') {
    const key =
      plug.key || (synced(plug) && plug.type === 'plugin' ? plug.name.replace(/ .*/, '') + '@synced' : '');
    if (/anthropic-skills/.test(plug.name))
      return 'Vem da sua conta. Ligue ou desligue em claude.ai, nas configurações de skills. Editar a cópia local não adianta: ela é sincronizada de novo.';
    return `${n === plug ? '' : `Faz parte do plugin ${esc(plug.name)}, que liga e desliga por inteiro. `}${plug.off ? 'Está desativado. Para voltar a usar:' : 'Para parar de usar sem apagar:'}${key ? cmd(`claude plugin ${plug.off ? 'enable' : 'disable'} ${key}`) : ' use <code>/plugin</code>.'}${n === plug ? '' : 'Mudanças no arquivo se perdem quando o plugin atualiza.'}`;
  }
  switch (n.type) {
    case 'skill':
      if (n.note === 'nativa' || !n.paths.length)
        return `Para esconder, ponha em settings.json:${cmd(`"skillOverrides": {"${nm}": "off"}`)}`;
      return `${LOCALDEL} Para desligar sem apagar, ponha em settings.json:${cmd(`"skillOverrides": {"${nm}": "off"}`)}`;
    case 'agent':
      if (n.note === 'subagente') return 'É um texto interno da skill. Edite o arquivo da skill.';
      if (n.note === 'app')
        return `Não tem arquivo para editar ou excluir. Para bloquear, ponha em permissions.deny:${cmd(`Agent(${nm})`)}`;
      return n.note === 'sumido'
        ? 'O arquivo não existe mais. O nó some quando o histórico de uso expirar.'
        : LOCALDEL;
    case 'command':
    case 'style':
    case 'workflow':
      return LOCALDEL;
    case 'tool':
      return `Não dá para editar nem remover. Para bloquear, ponha em permissions.deny:${cmd(nm)}`;
    case 'mcp':
      if (plug)
        return `Declarado pelo plugin ${esc(plug.name)}. Desative o plugin, ou desligue só o servidor em <code>/mcp</code>.`;
      return n.paths.length
        ? `Para desligar neste projeto, use <code>/mcp</code>. Para remover:${cmd('claude mcp remove ' + nm + ({ local: ' --scope local', project: ' --scope project', user: ' --scope user' }[n.scope] || ''))}Para mudar de escopo, remova e adicione de novo com <code>claude mcp add --scope</code>.`
        : 'É um conector da sua conta. Desligue neste projeto com <code>/mcp</code>, ou remova em claude.ai, nas configurações de conectores.';
    case 'hook':
      return `Não existe exclusão de hook por aqui. Edite o arquivo que o declara: ${n.paths.some(p => /settings/.test(p)) ? 'o settings.json, no modo local' : 'ele vem de um plugin, então desative o plugin'}. Para desligar todos:${cmd('"disableAllHooks": true')}`;
    case 'permission':
      return 'Edite a lista no settings.json, no modo local, ou use <code>/permissions</code>.';
    case 'memory':
      return n.note === 'memoria'
        ? 'Fica na sua conta. Mude em claude.ai, nas configurações.'
        : /\/rules\//.test(n.paths[0])
          ? LOCALDEL
          : 'Abra o arquivo aqui no modo local (<code>--serve</code>) para editar ou excluir.';
    case 'config':
      return /^\.claude\.json$/.test(nm)
        ? 'Só leitura aqui: o Claude Code regrava este arquivo e ele guarda dados da conta. Use <code>/config</code> e <code>/mcp</code>.'
        : /managed|remote/.test(nm)
          ? 'É da organização. Só o administrador muda.'
          : EDITS + ' Este arquivo não pode ser excluído por aqui.';
  }
  return '';
};
const panel = () => {
  const s = $('side');
  todos = [];
  s.classList.toggle('open', !!(sel || hits || lobeSel || look));
  if (sel) {
    const all =
      sel.type === 'core'
        ? Object.entries(Object.groupBy(sel.links.filter(shown), e => TYPE[(e.a === sel ? e.b : e.a).type]))
        : [];
    const meta = [
      TYPE[sel.type],
      sel.hid ? 'escondida por outra de mesmo nome' : sel.off && 'desativada',
      sel.type !== 'core' && G.apps.length > 1 && allOf(sel.apps.map(k => APP[k])),
      (sel.scope || sel.from?.length) &&
        `escopo: ${sel.scope ? (SCOPE[sel.scope] ?? sel.scope) : sel.from.map(k => SCOPE[k]).join(' e ')}`,
      sel.uses && pl(sel.uses, 'chamada', 'chamadas'),
      sel.count && `${sel.count} ${sel.type === 'hook' ? 'handlers' : 'itens'}`,
      sel.tokens && `~${sel.tokens.toLocaleString('pt-BR')} tokens fixos`,
    ]
      .filter(Boolean)
      .join(', ');
    const files = sel.paths
      .map(
        (p, i) =>
          `<div class="path"><code title="${esc(p)}">${esc(tiny(p)).replace(/\//g, '/<wbr>')}</code>${isFile(sel, p) ? `<button data-file="${esc(p)}">Ler</button>` : ''}${G.home && G.editor && /^[~/]|^[A-Za-z]:/.test(p) && !sel.note ? `<a href="${esc(editor(p))}">Editor</a>` : ''}<button data-p="${i}" aria-label="Copiar caminho completo">Copiar</button></div>`,
      )
      .join('');
    s.innerHTML = `<div class="det"><div class="nav"><button id="back">${lobeSel || hits || look || mark || tab !== 'resumo' ? 'Voltar' : 'Fechar'}</button>${sel.type !== 'core' ? `<button data-open class="pri">${disk(sel).length ? 'Ler e editar' : sel.body || sel.front ? 'Ler na íntegra' : 'Abrir'}</button>` : ''}${narrow.matches || onBoard() ? '<button class="gomap" data-map>Mapa</button>' : ''}</div>${SHEET.test(sel.type) ? `<div class="hd" style="--a:var(--${sel.lobe})">${sel.type === 'agent' ? robot(sel) : `<span>${icon(sel)}</span>`}<div>${sel.name.includes(':') ? `<p class="meta">${esc(sel.name.split(':')[0])}</p>` : ''}` : ''}<h2>${SHEET.test(sel.type) ? '' : icon(sel)}${esc(SHEET.test(sel.type) ? sel.name.split(':').pop() : sel.name).replace(/([:-])/g, '$1<wbr>')}</h2><p class="meta">${meta}</p>${SHEET.test(sel.type) ? '</div></div>' : ''}
  ${sel.issues.map(x => `<p><b>Problema:</b> ${esc(x)}</p>`).join('')}
  ${todo(tasks().filter(x => x.list.includes(sel) && x.id !== 'cost'))}
  ${SHEET.test(sel.type) ? sheet(sel) : ''}${!SHEET.test(sel.type) && sel.description ? `<h3>Descrição</h3><p>${esc(sel.description)}</p>` : ''}${sel.type === 'core' ? '' : interactions(sel)}${twins(sel)}${rival(sel)}${sel.risks.length ? `<h3>Risco</h3>${sel.risks.map(x => `<p><b>${x.level[0].toUpperCase() + x.level.slice(1)}:</b> ${esc(x.text)}</p>`).join('')}` : ''}
  ${sel.type !== 'core' && !G.repo && !sel.off && unit(sel) ? `<div class="acts"><button data-cut="${esc(unit(sel).id)}" aria-pressed="${cut.has(unit(sel).id)}">${cut.has(unit(sel).id) ? 'Tirar da simulação' : unit(sel) === sel ? 'Simular remoção' : `Simular sem ${esc(unit(sel).name)}`}</button></div>` : ''}
  ${sel.paths.length > 2 ? `<details><summary>Arquivos (${sel.paths.length})</summary>${files}</details>` : files && `<h3>${sel.paths.length > 1 ? 'Arquivos' : sel.type === 'plugin' ? 'Pasta' : 'Arquivo'}</h3>${files}`}
  ${sel.files.length ? `<details><summary>Outros arquivos (${sel.files.length})</summary><div class="chips">${sel.files.map(p => `<button data-file="${esc(p)}">${esc(rel(sel, p))}</button>`).join('')}</div></details>` : ''}
  ${NOTE[sel.note] && sel.note !== 'arquivo' ? `<p class="meta">${NOTE[sel.note]}${sel.note === 'memoria' && !sel.body ? ' O texto não veio neste scan.' : ''}</p>` : ''}
  ${sel.vis && sel.vis !== 'off' ? `<p class="meta">${sel.vis === 'name-only' ? 'O modelo vê só o nome desta skill.' : 'Só você chama esta skill, por /comando.'}</p>` : ''}
  ${sel.type !== 'core' && !G.repo && how(sel) ? `<details class="how"><summary>Como modificar ou remover</summary><p>${how(sel)}</p></details>` : ''}
  ${all.map(([type, l]) => `<h3>${type} (${l.length})</h3><div class="chips">${l.map(e => btn(e.a === sel ? e.b : e.a)).join('')}</div>`).join('')}
  ${sel.body ? `<div class="txt">${md(sel.body)}</div>` : sel.note === 'arquivo' ? `<p class="meta">${NOTE.arquivo}</p>` : ''}</div>`;
  } else if (hits || lobeSel) {
    const l = hits ? [...hits] : G.nodes.filter(n => inReach(n) && n.lobe === lobeSel);
    l.sort((a, b) => b.uses - a.uses || a.name.localeCompare(b.name));
    s.innerHTML = `<div class="det"><button id="back">Todas as áreas</button><h2>${hits ? `${l.length} ${l.length === 1 ? 'resultado' : 'resultados'}` : LOBES[lobeSel].what}</h2>${hits ? '' : `<p class="meta">${LOBES[lobeSel].name} ${LOBES[lobeSel].why}</p>`}${lobeSel === 'occipital' && !hits ? gallery(l.filter(n => n.type === 'agent')) : ''}<div class="chips">${
      l
        .filter(n => hits || n.type !== 'agent')
        .map(n => btn(n, n.uses ? ` ×${n.uses}` : ''))
        .join('') || (hits ? 'Nada encontrado. Tente parte do nome.' : '')
    }</div></div>`;
  } else if (look)
    s.innerHTML = `<div class="det"><button id="back">Voltar</button><h2>${esc(look.title)}</h2><p class="meta">${esc(look.text)}</p><button data-mark="look">Ver no mapa</button><div class="rk">${look.list.map(n => rank(n, look.max)).join('')}</div></div>`;
  else if (tab === 'resumo') s.innerHTML = tabs() + repoCard() + summary();
  else if (tab === 'plug') s.innerHTML = tabs() + plugTab();
  else if (tab === 'agt') s.innerHTML = tabs() + agentTab();
  else if (tab === 'dup') s.innerHTML = tabs() + dupTab();
  else if (tab === 'risco') s.innerHTML = tabs() + riskTab();
  else if (tab === 'plano') s.innerHTML = tabs() + planTab();
  else if (tab === 'custo') s.innerHTML = tabs() + costTab();
  else if (tab === 'sim') s.innerHTML = tabs() + simTab();
  else if (tab === 'perfil') s.innerHTML = tabs() + profTab();
  else if (tab === 'prompt') {
    s.innerHTML = tabs() + promptTab();
    $('pq').value = asked;
    ask();
  } else if (tab === 'repo') s.innerHTML = tabs() + repoTab();
  else if (tab === 'estr') s.innerHTML = tabs() + structTab();
  else if (tab === 'nome') s.innerHTML = tabs() + clashTab();
  else if (tab === 'acao') s.innerHTML = tabs() + actionTab();
  else if (tab === 'diag') s.innerHTML = tabs() + diag();
  else if (tab === 'diff') s.innerHTML = tabs() + diff();
  else {
    const q = k => G.nodes.filter(n => inReach(n) && n.lobe === k).length,
      m = Math.max(1, ...Object.keys(LOBES).map(q));
    s.innerHTML =
      tabs() +
      Object.entries(LOBES)
        .map(
          ([k, l]) =>
            `<button class="lrow" data-lobe="${k}"><span><b>${l.what}</b><b>${q(k)}</b></span><i style="width:${Math.max(2, (q(k) / m) * 100)}%;background:var(--${k})"></i><small>${l.name} ${l.why}</small></button>`,
        )
        .join('');
  }
};

const UNDER = {
  perfil: 'lobos',
  custo: 'plano',
  sim: 'plano',
  risco: 'diag',
  plug: 'lobos',
  agt: 'lobos',
  dup: 'diag',
  nome: 'diag',
  estr: 'diag',
  acao: 'diag',
  repo: 'prompt',
}; // listas que moram dentro de outra aba
const seg = l =>
  `<div class="fl sg" role="group">${l.map(([k, t]) => `<button data-tab="${k}" aria-pressed="${tab === k}">${t}</button>`).join('')}</div>`;
const tabs = () => {
  const up = UNDER[tab] || tab;
  return (
    `<div class="tabs" role="tablist">${[
      ['resumo', 'Resumo'],
      ['lobos', 'Peças'],
      ['diag', 'Diagnóstico'],
      ['plano', 'Limpar'],
      ['prompt', 'Testar'],
      ['diff', alarms().length ? `Comparar ${alarms().length}` : 'Comparar'],
    ]
      .filter(([k]) => !G.repo || !/plano|diff/.test(k))
      .map(([k, l]) => `<button role="tab" data-tab="${k}" aria-selected="${up === k}">${l}</button>`)
      .join('')}</div>${appTabs()}` +
    (up === 'lobos' && G.nodes.some(n => /^(plugin|agent)$/.test(n.type))
      ? seg([
          ['lobos', 'Por área'],
          ['plug', 'Por plugin'],
          ['agt', 'Agentes'],
          ['perfil', 'Perfis'],
        ])
      : up === 'plano'
        ? seg([
            ['plano', 'Plano'],
            ['custo', 'Custo e uso'],
            ['sim', `Simular${cut.size ? ` ${cut.size}` : ''}`],
          ])
        : up === 'diag'
          ? seg([
              ['diag', 'Achados'],
              ['acao', planLabel()],
              ['estr', `Estrutura ${faults()}`],
              ['dup', `Duplicatas ${G.dup.n}`],
              ...(G.clash ? [['nome', `Conflitos ${G.clash.length}`]] : []),
              ...(G.audit ? [['risco', `Risco ${audits().length}`]] : []),
            ])
          : up === 'prompt'
            ? seg([
                ['prompt', 'Pedido'],
                ['repo', 'Repositório'],
              ])
            : '') +
    (up === 'lobos' ? reachTabs() : '')
  );
};
const nf = x => x.toLocaleString('pt-BR'),
  pl = (n, a, b) => `${nf(n)} ${n === 1 ? a : b}`;
const bar = () => {
  const ks = Object.keys(KIND).filter(k => G.edges.some(e => e.kind === k));
  $('bar').innerHTML =
    `${appBar()}${reachBar()}<small class="kx">Conexões</small>${[['', 'Todas'], ...ks.map(k => [k, k === 'core' ? 'Aciona' : KIND[k][0].toUpperCase() + KIND[k].slice(1)])].map(([k, l]) => `<button data-k="${k}" aria-pressed="${kind === k}">${l}</button>`).join('')}` +
    (G.dated
      ? `<span class="gap"></span><small>Uso</small><select id="per" aria-label="Período de uso">${[
          [7, '7 dias'],
          [30, '30 dias'],
          [90, '90 dias'],
          [0, 'Tudo'],
        ]
          .map(([v, l]) => `<option value="${v}"${v === period ? ' selected' : ''}>${l}</option>`)
          .join(
            '',
          )}</select><small>histórico desde ${new Date(G.first).toLocaleDateString('pt-BR', { timeZone: 'UTC' })}</small>`
      : '') +
    (G.nodes.some(n => n.issues.length) || G.dup.ring.size
      ? `<span class="gap"></span>${G.nodes.some(n => n.issues.length) ? '<small><i class="key"></i>quebrada</small>' : ''}${G.dup.ring.size ? '<small><i class="key dup"></i>duplicada ou parecida</small>' : ''}`
      : '') +
    (G.nodes.some(n => n.off) ? '<small><i class="key off"></i>desativada</small>' : '') +
    (G.mixed ? '<small><i class="key pj"></i>do projeto</small>' : '') +
    (live && !G.repo ? '<span class="gap"></span><button data-fresh>Reescanear</button>' : '');
};
$('bar').onclick = e => {
  const b = e.target.closest('button');
  if (!b) return;
  if ('fresh' in b.dataset) return pull('harness.json?fresh');
  if ('app' in b.dataset) return pickApp(b.dataset.app);
  if ('reach' in b.dataset) return pickReach(b.dataset.reach);
  kind = b.dataset.k;
  if (!sel) {
    mark = null;
    lobeSel = null;
  }
  bar();
  focus();
  panel();
};
$('bar').onchange = e => {
  if ('apps' in e.target.dataset) return pickApp(e.target.value);
  if (e.target.id !== 'per') return;
  period = +e.target.value;
  usage();
  look = mark = null;
  focus();
  panel();
};
