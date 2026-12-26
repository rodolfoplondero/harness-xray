/* ---- Modal: ler, comparar, editar e excluir ---- */
const dlg = $('dlg');
let M = null;
const isFile = (n, p) => n.type !== 'plugin' && n.note !== 'memoria' && /\.[a-z]+$/i.test(p); // plugin e memória automática apontam para pastas
const filesOf = n => [...n.paths.filter(p => isFile(n, p)), ...n.files];
const disk = n => (live && G.token ? filesOf(n) : []);
const rel = (n, p) => {
  const r = n.type === 'plugin' ? n.paths[0] : (n.paths[0] || '').replace(/\/[^/]*$/, '');
  return tiny(r && p.startsWith(r + '/') ? p.slice(r.length + 1) : p.split('/').slice(-2).join('/'));
};
const digested = n => /hook|permission|config/.test(n.type) && !!n.body; // o texto destas é um resumo do scan, não um arquivo
const loose = n => digested(n) || (!!n.body && !isFile(n, n.paths[0] || '')); // o texto do scan não corresponde a um arquivo da lista
const readable = n => !!(n.body || n.front || disk(n).length || n.type === 'agent');
const parts = new Map(),
  json = u =>
    parts.get(u) ||
    parts
      .set(
        u,
        fetch('sessao-arquivos/' + u)
          .then(r => {
            if (!r.ok) throw 0;
            return r.json();
          })
          .catch(() => {
            parts.delete(u);
            return {};
          }),
      )
      .get(u);
const textOf = async p => {
  if (!raw0 || raw0 !== session) return '';
  const i = await json('indice.json');
  if (!Object.hasOwn(i, p)) return '';
  const t = await json(+i[p] + '.json');
  return Object.hasOwn(t, p) ? String(t[p]) : '';
}; // baixa só a pasta da peça aberta
const call = async (u, b) => {
  let r;
  try {
    r = await fetch(u, {
      method: b ? 'POST' : 'GET',
      cache: 'no-store',
      headers: {
        'X-Token': G.token || mine0?.token || '',
        ...(b ? { 'Content-Type': 'application/json' } : {}),
      },
      body: b && JSON.stringify(b),
    });
  } catch {
    throw Error('O servidor local não respondeu. Ele ainda está rodando?');
  }
  const j = await r.json().catch(() => null);
  if (!r.ok)
    throw Object.assign(
      Error(
        j?.error ||
          (r.status === 403 ? 'O servidor foi reiniciado. Recarregue a página.' : `Erro ${r.status}.`),
      ),
      { status: r.status },
    );
  return j;
};
const dirty = () => M?.mode === 'edit' && $('ed') && $('ed').value !== M.text;
const openDoc = async (n, path, ask) => {
  const paths = filesOf(n),
    whole = n.front + (n.front && n.body ? '\n\n' : '') + n.body,
    on = disk(n).length > 0,
    m = (M = {
      n,
      paths,
      path: path ?? (loose(n) && !on ? '' : paths[0] || ''),
      mode: 'read',
      text: '',
      ask: false,
    });
  if (on && m.path)
    try {
      const j = await call('file?path=' + encodeURIComponent(m.path));
      if (M !== m) return;
      Object.assign(m, j, { text: j.text.replace(/\r\n?/g, '\n'), disk: true, ask: !!ask && !!j.remove });
    } catch (e) {
      if (M !== m) return;
      m.err = e.message;
    }
  else if (m.path && (m.path !== n.paths[0] || digested(n) || !whole)) {
    m.wait = true;
    modal();
    m.text = await textOf(m.path);
    if (M !== m) return;
    m.wait = false;
    if (!m.text && !(m.path === n.paths[0] && !digested(n)))
      m.miss = /(^|\/)(settings(\.local)?\.json|\.mcp\.json|\.claude\.json|plugin\.json)$/.test(m.path)
        ? 'Este arquivo de configuração pode guardar URLs e credenciais, então o texto dele não vem no scan. No modo local (--serve), ele abre aqui.'
        : 'O scan não trouxe o texto deste arquivo. No modo local (--serve), ele abre aqui.';
  } else m.text = whole;
  modal();
  $('db').scrollTop = 0;
};
const compare = (a, b) => {
  M = { mode: 'cmp', a, b };
  modal();
  $('db').scrollTop = 0;
};
const chooser = m =>
  m.paths.length + (loose(m.n) ? 1 : 0) > 1
    ? `<select id="dp" aria-label="Arquivo">${loose(m.n) ? `<option value=""${m.path ? '' : ' selected'}>${digested(m.n) ? 'Resumo do scan' : 'Texto do scan'}</option>` : ''}${m.paths.map(p => `<option value="${esc(p)}"${p === m.path ? ' selected' : ''}>${esc(rel(m.n, p))}</option>`).join('')}</select>`
    : '';
const modal = () => {
  const m = M;
  if (!m) return;
  if (m.mode === 'card') {
    m.src = card();
    $('dn').textContent = 'Cartão';
    $('dt').innerHTML = '';
    $('db').innerHTML =
      `<img class="cd" src="${m.src}" alt="Desenho do cérebro com a nota de saúde e a contagem de peças"><p>A imagem leva só a nota, as contagens e o desenho. Nenhum nome, caminho ou texto seu.</p>`;
    $('df').innerHTML =
      `<button data-do="png">Baixar imagem</button>${navigator.canShare ? '<button data-do="share">Compartilhar</button>' : ''}`;
    if (!dlg.open) dlg.showModal();
    return;
  }
  if (m.mode === 'cmp') {
    const { a, b } = m,
      body = (a.body && b.body && a.hash !== b.hash) || (a.body && b.body && !a.hash),
      eq = a.hash && a.hash === b.hash,
      f = narrow.matches
        ? (x, y) => `<p>− só em ${esc(a.name)}<br>+ só em ${esc(b.name)}</p>${lines(x, y)}`
        : (x, y) => beside(x, y, a.name, b.name);
    $('dn').textContent = 'Comparar';
    $('dt').innerHTML = '';
    $('db').innerHTML =
      (a.description !== b.description
        ? `<h3>Descrição</h3>${f(a.description, b.description)}`
        : '<p>As descrições são iguais.</p>') +
      `<h3>Texto</h3>` +
      (eq
        ? '<p>Os textos são idênticos.</p>'
        : body
          ? f(a.body, b.body)
          : '<p>O scan não trouxe o texto das duas peças, então só dá para comparar as descrições.</p>');
    $('df').innerHTML =
      [a, b]
        .map(
          (n, i) =>
            `${readable(n) ? `<button data-do="see" data-i="${i}">Ler ${esc(n.name)}</button>` : ''}${disk(n).length ? `<button data-do="cut" data-i="${i}">Excluir ${esc(n.name)}</button>` : ''}`,
        )
        .join('') +
      (live && G.token
        ? ''
        : '<p>Para excluir uma cópia, abra o mapa no seu computador com <code>--serve</code>.</p>');
  } else if (!m.disk && !m.text && !m.err) {
    $('dn').textContent = m.n.name;
    $('dt').innerHTML = chooser(m);
    $('df').innerHTML = '';
    $('db').innerHTML = m.wait
      ? '<p>Carregando…</p>'
      : `<div class="txt"><p>${esc(m.n.description) || 'Sem descrição no scan.'}</p><h4>Por que não há mais texto</h4><p>${m.miss ? esc(m.miss) : m.n.note === 'app' && m.n.type === 'agent' ? 'Este agente é embutido no app. O prompt dele faz parte do programa e não existe como arquivo, então não há o que abrir, editar ou excluir.' : NOTE[m.n.note] || (m.n.type === 'tool' ? 'Tool nativa: faz parte do app e não tem arquivo.' : m.n.type === 'mcp' && !m.n.paths.length ? NOTE.remoto : '') || 'O scan não trouxe o texto desta peça.'}</p>${m.n.note === 'app' && m.n.type === 'agent' ? '<p>Agentes seus, em <code>~/.claude/agents</code> ou <code>.claude/agents</code>, e os de plugins abrem aqui com o arquivo completo.</p>' : ''}</div>`;
  } else {
    const isMd = !m.path || /\.mdx?$/.test(m.path);
    if (!isMd && m.mode === 'read') m.mode = 'raw';
    $('dn').textContent = m.n.name;
    $('dt').innerHTML =
      chooser(m) +
      [...(isMd ? [['read', 'Formatado']] : []), ['raw', 'Original'], ...(m.edit ? [['edit', 'Editar']] : [])]
        .map(([k, l]) => `<button data-m="${k}" aria-pressed="${m.mode === k}">${l}</button>`)
        .join('') +
      '<button data-do="copy">Copiar tudo</button>';
    const fm = m.text.match(/^---\s*\n[\s\S]*?\n---[ \t]*(?:\n|$)/)?.[0] || '';
    if (m.mode === 'edit') {
      $('db').innerHTML = '<textarea id="ed" spellcheck="false" aria-label="Conteúdo do arquivo"></textarea>';
      $('ed').value = m.draft ?? m.text;
    } else
      $('db').innerHTML =
        m.mode === 'raw'
          ? `<pre class="raw">${esc(m.text)}</pre>`
          : `<div class="txt">${fm ? `<pre><code>${esc(fm.trim())}</code></pre>` : ''}${md(m.text.slice(fm.length)) || '<p>Arquivo vazio.</p>'}</div>`;
    const say = m.err
      ? `<p class="bad" role="alert">${esc(m.err)}</p>`
      : m.ask
        ? `<p>Mover ${m.count > 1 ? `a pasta com ${nf(m.count)} arquivos` : /\/[^/.]+$/.test(m.remove) ? 'a pasta' : 'o arquivo'} <code>${esc(m.remove)}</code> para <code>${esc(m.trash)}</code>?</p>`
        : m.go
          ? `<p>Mover ${m.count > 1 ? `a pasta com ${nf(m.count)} arquivos` : 'o arquivo'} para <code>${esc(m.dest)}</code>? ${m.scope === 'project' ? 'A peça passa a valer só neste projeto. Se ele usa git, ela aparece como arquivo novo.' : 'A peça passa a valer em todos os seus projetos e sai da pasta deste.'}</p>`
          : m.disk
            ? `<p>${m.note ? `<b>${esc(m.note)}</b> ${m.disable ? `Para parar de usar, prefira desativar: <code>claude plugin disable ${esc(m.disable)}</code> ` : ''}` : ''}${m.edit ? '' : 'Servidor em modo somente leitura.'}${!m.note && m.edit ? `<code>${esc(m.path)}</code>` : ''}</p>`
            : `<p>${live ? '' : 'Leitura do scan. '}Valores com cara de segredo aparecem como [oculto].${live ? '' : ' Para editar ou excluir, abra o mapa no seu computador com <code>--serve</code>.'}</p>`;
    $('df').innerHTML =
      say +
      (m.go
        ? '<button data-do="no">Cancelar</button><button data-do="mv" class="pri">Mover</button>'
        : m.ask
          ? '<button data-do="no">Cancelar</button><button data-do="del" class="pri">Excluir</button>'
          : m.quit
            ? '<button data-do="stay">Continuar editando</button><button data-do="drop" class="pri">Descartar mudanças</button>'
            : (m.stale ? '<button data-do="reload">Recarregar do disco</button>' : '') +
              (m.disable && !m.err ? `<button data-do="off">Copiar comando</button>` : '') +
              (m.dest && m.mode !== 'edit'
                ? `<button data-do="go">Mover para o ${SCOPE[m.scope]}</button>`
                : '') +
              (m.remove && m.mode !== 'edit' ? '<button data-do="ask">Excluir</button>' : '') +
              (m.mode === 'edit' ? '<button data-do="save" class="pri">Salvar</button>' : ''));
  }
  if (!dlg.open) dlg.showModal();
};
const keepDraft = () => {
  if (M?.mode === 'edit' && $('ed')) M.draft = $('ed').value;
};
const shut = force => {
  if (!force && dirty()) {
    keepDraft();
    M.quit = () => shut(true);
    M.err = 'Há mudanças que você não salvou.';
    return modal();
  }
  M = null;
  if (dlg.open) dlg.close();
};
let tt = 0;
const toast = (x, undo) => {
  const e = $('toast');
  clearTimeout(tt);
  e.hidden = false;
  e.firstChild.textContent = x;
  e.lastChild.hidden = !undo;
  e.lastChild.onclick = undo;
  tt = setTimeout(() => (e.hidden = true), undo ? 20000 : 5000);
};
const sync = () => pull('harness.json').catch(() => {});
const swap = f => {
  if (dirty()) {
    keepDraft();
    M.quit = f;
    M.err = 'Há mudanças que você não salvou.';
    modal();
  } else f();
};
const act = {
  // no artifact, o download passa pelo próprio claude.ai; no arquivo local, por um link comum
  png: async () => {
    try {
      const d = await window.claude?.use('downloads');
      if (d) return void (await d.save({ filename: 'harness.png', data: png() }));
      const a = document.createElement('a');
      a.href = M.src;
      a.download = 'harness.png';
      a.click();
    } catch {
      toast('A imagem não foi salva. Segure a imagem para salvar.');
    }
  },
  share: async () => {
    try {
      const f = png();
      await navigator.share({ files: [f] });
    } catch (e) {
      if (e.name !== 'AbortError') toast('Este navegador não compartilhou. Segure a imagem para salvar.');
    }
  },
  see: b => openDoc(+b.dataset.i ? M.b : M.a),
  cut: b => openDoc(+b.dataset.i ? M.b : M.a, undefined, true),
  copy: b => copy(b, M.mode === 'edit' ? $('ed').value : M.text),
  off: b => copy(b, 'claude plugin disable ' + M.disable),
  ask: () => {
    M.ask = true;
    modal();
  },
  go: () => {
    M.go = true;
    M.err = null;
    modal();
  },
  no: () => {
    M.ask = M.go = false;
    modal();
  },
  reload: () => openDoc(M.n, M.path),
  stay: () => {
    M.quit = M.err = null;
    modal();
  },
  drop: () => {
    const f = M.quit;
    M.draft = null;
    $('ed').value = M.text;
    f();
  },
  save: async b => {
    const m = M,
      text = $('ed').value;
    b.disabled = true;
    try {
      const j = await call('save', { path: m.path, text, sha: m.sha });
      m.text = text;
      m.sha = j.sha;
      m.draft = m.err = m.stale = null;
      m.mode = 'read';
      if (M === m) modal();
      toast(j.backup ? `Salvo. Versão anterior em ${j.backup}` : 'Nada mudou.');
      sync();
    } catch (e) {
      m.draft = text;
      m.err = e.message;
      m.stale = e.status === 409;
      if (M === m) modal();
    }
  },
  mv: async b => {
    const m = M;
    b.disabled = true;
    try {
      const j = await call('move', { path: m.path, sha: m.sha });
      shut(true);
      await sync();
      toast(`${m.n.called} agora é do ${SCOPE[j.scope]}.`, async () => {
        try {
          await call('restore', { id: j.id });
          toast('Voltou para o lugar.');
          sync();
        } catch (e) {
          toast(e.message);
        }
      });
    } catch (e) {
      m.go = false;
      m.err = e.message;
      m.stale = e.status === 409 && /mudou no disco/.test(e.message);
      if (M === m) modal();
    }
  },
  del: async b => {
    const m = M;
    b.disabled = true;
    try {
      const j = await call('delete', { path: m.path, sha: m.sha });
      shut(true);
      await sync();
      toast(`${m.n.called} foi para a lixeira.`, async () => {
        try {
          await call('restore', { id: j.id });
          toast('Restaurado.');
          sync();
        } catch (e) {
          toast(e.message);
        }
      });
    } catch (e) {
      m.ask = false;
      m.err = e.message;
      m.stale = e.status === 409;
      if (M === m) modal();
    }
  },
};
dlg.addEventListener('cancel', e => {
  e.preventDefault();
  shut();
});
dlg.addEventListener('close', () => {
  M = null;
});
$('dx').onclick = () => shut();
dlg.addEventListener('click', e => {
  if (e.target === dlg) return shut();
  const b = e.target.closest('button');
  if (!b || !M) return;
  if (b.dataset.do) return act[b.dataset.do](b);
  if (b.dataset.m) {
    keepDraft();
    M.mode = b.dataset.m;
    M.err = null;
    M.quit = null;
    M.ask = M.go = false;
    if (M.mode !== 'edit' && M.draft != null && M.draft !== M.text) {
      M.mode = 'edit';
      M.err = 'Salve ou descarte antes de sair da edição.';
      M.quit = () => {
        M.draft = M.quit = M.err = null;
        M.mode = 'raw';
        modal();
      };
    }
    modal();
  }
});
$('dt').onchange = e => {
  if (e.target.id === 'dp') {
    const p = e.target.value,
      n = M.n;
    e.target.value = M.path;
    swap(() => openDoc(n, p));
  }
};
