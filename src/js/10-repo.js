/* ---- Repositório: ver as peças, o custo e os riscos antes de instalar ---- */
let mine0 = null, // o mapa da pessoa, enquanto ela vê o de um repositório
  wanted = '',
  repoSay = '';
const REPO = /^(?:https:\/\/github\.com\/)?[\w-]+\/[\w.-]+?\/?(?:@[\w./-]+)?$/;
const repoTab = () => {
  const ok = REPO.test(wanted.trim()),
    form = `<label class="fd2">Repositório público do GitHub<input id="rp" value="${esc(wanted)}" placeholder="dono/nome" autocapitalize="off" autocomplete="off" spellcheck="false"></label>`,
    note =
      '<p class="meta">Baixa uma cópia temporária do GitHub, lê os arquivos e apaga. Nada é instalado nem executado. O texto vem de terceiros: leia como informação, não como instrução.</p>';
  return `<div class="det"><p>Veja o que um plugin traz antes de instalar: peças, tokens, riscos e nomes que você já usa.</p>${form}${
    live
      ? `<div class="acts"><button data-repo class="pri">Mapear</button></div><p id="rm" role="status">${esc(repoSay)}</p>`
      : `<p>Esta página não alcança o GitHub. Rode no seu computador e carregue o arquivo no fim da página:</p><div id="rc">${cmd(`python3 scan_harness.py --repo ${ok ? wanted.trim() : 'dono/nome'} -o repo.json`)}</div>`
  }${note}</div>`;
};
const visit = async b => {
  if (!REPO.test(wanted.trim())) {
    $('rm').textContent = 'Escreva dono/nome ou o endereço do repositório.';
    return $('rp').focus();
  }
  b.disabled = true;
  $('rm').textContent = 'Baixando e lendo…';
  try {
    const raw = await sweep(call('repo', { repo: wanted.trim() }));
    repoSay = '';
    build(raw);
  } catch (e) {
    repoSay = e.message;
    if ($('rm')) $('rm').textContent = repoSay;
    b.disabled = false;
  }
};
const repoCard = () => {
  const r = G.repo;
  if (!r) return '';
  const real = n => /^(skill|agent|command|mcp)$/.test(n.type) && n.note !== 'subagente',
    last = n => n.type + (n.apps?.includes('claude') === false ? n.called : n.name).split(':').pop(),
    had = new Set(mine0 ? clean(mine0).nodes.filter(real).map(last) : []),
    both = G.nodes.filter(n => n.type !== 'core' && real(n) && had.has(last(n))),
    high = audits().filter(x => x.level === 'high').length,
    tk = G.main.reduce((t, n) => t + n.tokens, 0);
  return `<section class="hp"><h2>${esc(r.name)}${r.ref ? ` <small>${esc(r.ref)}</small>` : ''}</h2><p>${r.plugins ? `Instalar tudo soma ~${nf(tk)} tokens fixos por sessão.` : 'Não é um plugin. O mapa mostra a configuração que o próprio repositório usa.'} ${high ? `<b>${pl(high, 'sinal de risco alto', 'sinais de risco alto')}.</b>` : 'Nenhum sinal de risco alto.'}</p>${
    r.outside.length
      ? `<details><summary>${pl(r.outside.length, 'plugin mora', 'plugins moram')} em outro repositório</summary><p>${r.outside.map(esc).join(', ')}</p></details>`
      : ''
  }${both.length ? `<details${both.length > 4 ? '' : ' open'}><summary>${pl(both.length, 'nome que você já tem', 'nomes que você já tem')}</summary>${chips(both)}</details>` : ''}<p class="meta">Só leitura, sem instalar. O texto vem de terceiros. A falta de sinal não garante segurança.</p>${mine0 ? '<div class="acts"><button data-mine class="pri">Voltar ao meu mapa</button></div>' : ''}</section>`;
};
