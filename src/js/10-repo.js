/* ---- Repository: see the pieces, the cost and the risks before installing ---- */
let mine0 = null, // the person's own map, while they look at a repository's
  wanted = '',
  repoSay = '';
const REPO = /^(?:https:\/\/github\.com\/)?[\w-]+\/[\w.-]+?\/?(?:@[\w./-]+)?$/;
const repoTab = () => {
  const ok = REPO.test(wanted.trim()),
    form = `<label class="fd2">Public GitHub repository<input id="rp" value="${esc(wanted)}" placeholder="owner/name" autocapitalize="off" autocomplete="off" spellcheck="false"></label>`,
    note =
      '<p class="meta">Downloads a temporary copy from GitHub, reads the files and deletes it. Nothing is installed or run. The text comes from third parties: read it as information, not as instructions.</p>';
  return `<div class="det"><p>See what a plugin brings before you install it: pieces, tokens, risks and names you already use.</p>${form}${
    live
      ? `<div class="acts"><button data-repo class="pri">Map it</button></div><p id="rm" role="status">${esc(repoSay)}</p>`
      : `<p>This page can't reach GitHub. Run this on your computer and load the file with the button beside the page title:</p><div id="rc">${cmd(`python3 scan_harness.py --repo ${ok ? wanted.trim() : 'owner/name'} -o repo.json`)}</div>`
  }${note}</div>`;
};
const visit = async b => {
  if (!REPO.test(wanted.trim())) {
    $('rm').textContent = "Write owner/name or the repository's address.";
    return $('rp').focus();
  }
  b.disabled = true;
  $('rm').textContent = 'Downloading and reading…';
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
  const real = n => /^(skill|agent|command|mcp)$/.test(n.type) && n.note !== 'subagent',
    last = n => n.type + (n.apps?.includes('claude') === false ? n.called : n.name).split(':').pop(),
    had = new Set(mine0 ? clean(mine0).nodes.filter(real).map(last) : []),
    both = G.nodes.filter(n => n.type !== 'core' && real(n) && had.has(last(n))),
    high = audits().filter(x => x.level === 'high').length,
    tk = G.main.reduce((t, n) => t + n.tokens, 0);
  return `<section class="hp"><h2>${esc(r.name)}${r.ref ? ` <small>${esc(r.ref)}</small>` : ''}</h2><p>${r.plugins ? `Installing everything adds ~${nf(tk)} fixed tokens per session.` : "This isn't a plugin. The map shows the setup the repository itself uses."} ${high ? `<b>${pl(high, 'high risk sign', 'high risk signs')}.</b>` : 'No high-risk signs.'}</p>${
    r.outside.length
      ? `<details><summary>${pl(r.outside.length, 'plugin lives', 'plugins live')} in another repository</summary><p>${r.outside.map(esc).join(', ')}</p></details>`
      : ''
  }${both.length ? `<details${both.length > 4 ? '' : ' open'}><summary>${pl(both.length, 'name you already have', 'names you already have')}</summary>${chips(both)}</details>` : ''}<p class="meta">Read-only, nothing installed. The text comes from third parties. No signs doesn't mean it's safe.</p>${mine0 ? '<div class="acts"><button data-mine class="pri">Back to my map</button></div>' : ''}</section>`;
};
