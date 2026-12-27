/* ---- Modal: read, compare, edit and delete ---- */
const dlg = $('dlg');
let M = null;
const isFile = (n, p) => n.type !== 'plugin' && n.note !== 'memory' && /\.[a-z]+$/i.test(p); // plugin and auto memory point to folders
const filesOf = n => [...n.paths.filter(p => isFile(n, p)), ...n.files];
const disk = n => (live && G.token ? filesOf(n) : []);
const rel = (n, p) => {
  const r = n.type === 'plugin' ? n.paths[0] : (n.paths[0] || '').replace(/\/[^/]*$/, '');
  return tiny(r && p.startsWith(r + '/') ? p.slice(r.length + 1) : p.split('/').slice(-2).join('/'));
};
const digested = n => /hook|permission|config/.test(n.type) && !!n.body; // the text of these is a summary made by the scan, not a file
const loose = n => digested(n) || (!!n.body && !isFile(n, n.paths[0] || '')); // the text from the scan does not match a file in the list
const readable = n => !!(n.body || n.front || disk(n).length || n.type === 'agent');
const parts = new Map(),
  json = u =>
    parts.get(u) ||
    parts
      .set(
        u,
        fetch('session-files/' + u)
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
  const i = await json('index.json');
  if (!Object.hasOwn(i, p)) return '';
  const t = await json(+i[p] + '.json');
  return Object.hasOwn(t, p) ? String(t[p]) : '';
}; // downloads only the folder of the open piece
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
    throw Error("The local server didn't answer. Is it still running?");
  }
  const j = await r.json().catch(() => null);
  if (!r.ok)
    throw Object.assign(
      Error(
        j?.error || (r.status === 403 ? 'The server was restarted. Reload the page.' : `Error ${r.status}.`),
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
        ? "This settings file may hold URLs and credentials, so its text doesn't come with the scan. In local mode (--serve), it opens here."
        : "The scan didn't bring this file's text. In local mode (--serve), it opens here.";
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
    ? `<select id="dp" aria-label="File">${loose(m.n) ? `<option value=""${m.path ? '' : ' selected'}>${digested(m.n) ? 'Scan summary' : 'Scan text'}</option>` : ''}${m.paths.map(p => `<option value="${esc(p)}"${p === m.path ? ' selected' : ''}>${esc(rel(m.n, p))}</option>`).join('')}</select>`
    : '';
const modal = () => {
  const m = M;
  if (!m) return;
  if (m.mode === 'card') {
    m.src = card();
    $('dn').textContent = 'Card';
    $('dt').innerHTML = '';
    $('db').innerHTML =
      `<img class="cd" src="${m.src}" alt="Drawing of the brain with the health score and the piece counts"><p>The image carries only the score, the counts and the drawing. None of your names, paths or texts.</p>`;
    $('df').innerHTML =
      `<button data-do="png">Download image</button>${navigator.canShare ? '<button data-do="share">Share</button>' : ''}`;
    if (!dlg.open) dlg.showModal();
    return;
  }
  if (m.mode === 'cmp') {
    const { a, b } = m,
      body = (a.body && b.body && a.hash !== b.hash) || (a.body && b.body && !a.hash),
      eq = a.hash && a.hash === b.hash,
      f = narrow.matches
        ? (x, y) => `<p>− only in ${esc(a.name)}<br>+ only in ${esc(b.name)}</p>${lines(x, y)}`
        : (x, y) => beside(x, y, a.name, b.name);
    $('dn').textContent = 'Compare';
    $('dt').innerHTML = '';
    $('db').innerHTML =
      (a.description !== b.description
        ? `<h3>Description</h3>${f(a.description, b.description)}`
        : '<p>The descriptions are the same.</p>') +
      `<h3>Text</h3>` +
      (eq
        ? '<p>The texts are identical.</p>'
        : body
          ? f(a.body, b.body)
          : "<p>The scan didn't bring the text of both pieces, so only the descriptions can be compared.</p>");
    $('df').innerHTML =
      [a, b]
        .map(
          (n, i) =>
            `${readable(n) ? `<button data-do="see" data-i="${i}">Read ${esc(n.name)}</button>` : ''}${disk(n).length ? `<button data-do="cut" data-i="${i}">Delete ${esc(n.name)}</button>` : ''}`,
        )
        .join('') +
      (live && G.token
        ? ''
        : '<p>To delete a copy, open the map on your computer with <code>--serve</code>.</p>');
  } else if (!m.disk && !m.text && !m.err) {
    $('dn').textContent = m.n.name;
    $('dt').innerHTML = chooser(m);
    $('df').innerHTML = '';
    $('db').innerHTML = m.wait
      ? '<p>Loading…</p>'
      : `<div class="txt"><p>${esc(m.n.description) || 'No description in the scan.'}</p><h4>Why there is no more text</h4><p>${m.miss ? esc(m.miss) : m.n.note === 'app' && m.n.type === 'agent' ? "This agent is built into the app. Its prompt is part of the program and doesn't exist as a file, so there is nothing to open, edit or delete." : NOTE[m.n.note] || (m.n.type === 'tool' ? 'Native tool: it is part of the app and has no file.' : m.n.type === 'mcp' && !m.n.paths.length ? NOTE.remote : '') || "The scan didn't bring this piece's text."}</p>${m.n.note === 'app' && m.n.type === 'agent' ? '<p>Your own agents, in <code>~/.claude/agents</code> or <code>.claude/agents</code>, and the ones from plugins open here with the full file.</p>' : ''}</div>`;
  } else {
    const isMd = !m.path || /\.mdx?$/.test(m.path);
    if (!isMd && m.mode === 'read') m.mode = 'raw';
    $('dn').textContent = m.n.name;
    $('dt').innerHTML =
      chooser(m) +
      [
        ...(isMd ? [['read', 'Formatted']] : []),
        ['raw', 'Original'],
        ...(m.edit ? [['edit', T('Edit')]] : []),
      ]
        .map(([k, l]) => `<button data-m="${k}" aria-pressed="${m.mode === k}">${l}</button>`)
        .join('') +
      '<button data-do="copy">Copy all</button>';
    const fm = m.text.match(/^---\s*\n[\s\S]*?\n---[ \t]*(?:\n|$)/)?.[0] || '';
    if (m.mode === 'edit') {
      $('db').innerHTML = '<textarea id="ed" spellcheck="false" aria-label="File contents"></textarea>';
      $('ed').value = m.draft ?? m.text;
    } else
      $('db').innerHTML =
        m.mode === 'raw'
          ? `<pre class="raw">${esc(m.text)}</pre>`
          : `<div class="txt">${fm ? `<pre><code>${esc(fm.trim())}</code></pre>` : ''}${md(m.text.slice(fm.length)) || '<p>Empty file.</p>'}</div>`;
    const say = m.err
      ? `<p class="bad" role="alert">${esc(m.err)}</p>`
      : m.ask
        ? `<p>Move ${m.count > 1 ? `the folder with ${nf(m.count)} ${T('files')}` : /\/[^/.]+$/.test(m.remove) ? 'the folder' : 'the file'} <code>${esc(m.remove)}</code> to <code>${esc(m.trash)}</code>?</p>`
        : m.go
          ? `<p>Move ${m.count > 1 ? `the folder with ${nf(m.count)} ${T('files')}` : 'the file'} to <code>${esc(m.dest)}</code>? ${m.scope === 'project' ? 'The piece will apply only to this project. If the project uses git, it shows up as a new file.' : "The piece will apply to all your projects and leave this one's folder."}</p>`
          : m.disk
            ? `<p>${m.note ? `<b>${esc(m.note)}</b> ${m.disable ? `To stop using it, disabling is better: <code>claude plugin disable ${esc(m.disable)}</code> ` : ''}` : ''}${m.edit ? '' : 'Server in read-only mode.'}${!m.note && m.edit ? `<code>${esc(m.path)}</code>` : ''}</p>`
            : `<p>${live ? '' : 'Read from the scan. '}Values that look like secrets show as [hidden].${live ? '' : ' To edit or delete, open the map on your computer with <code>--serve</code>.'}</p>`;
    $('df').innerHTML =
      say +
      (m.go
        ? '<button data-do="no">Cancel</button><button data-do="mv" class="pri">Move</button>'
        : m.ask
          ? '<button data-do="no">Cancel</button><button data-do="del" class="pri">Delete</button>'
          : m.quit
            ? '<button data-do="stay">Keep editing</button><button data-do="drop" class="pri">Discard changes</button>'
            : (m.stale ? '<button data-do="reload">Reload from disk</button>' : '') +
              (m.disable && !m.err ? `<button data-do="off">Copy command</button>` : '') +
              (m.dest && m.mode !== 'edit' ? `<button data-do="go">Move to ${SCOPE[m.scope]}</button>` : '') +
              (m.remove && m.mode !== 'edit' ? '<button data-do="ask">Delete</button>' : '') +
              (m.mode === 'edit' ? '<button data-do="save" class="pri">Save</button>' : ''));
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
    M.err = 'You have unsaved changes.';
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
    M.err = 'You have unsaved changes.';
    modal();
  } else f();
};
const act = {
  // in the artifact, the download goes through claude.ai itself; in the local file, through a plain link
  png: async () => {
    try {
      const d = await window.claude?.use('downloads');
      if (d) return void (await d.save({ filename: 'harness.png', data: png() }));
      const a = document.createElement('a');
      a.href = M.src;
      a.download = 'harness.png';
      a.click();
    } catch {
      toast('The image was not saved. Press and hold it to save.');
    }
  },
  share: async () => {
    try {
      const f = png();
      await navigator.share({ files: [f] });
    } catch (e) {
      if (e.name !== 'AbortError') toast("This browser didn't share it. Press and hold the image to save.");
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
      toast(j.backup ? `Saved. Previous version in ${j.backup}` : 'Nothing changed.');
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
      toast(`${m.n.called} now belongs to ${SCOPE[j.scope]}.`, async () => {
        try {
          await call('restore', { id: j.id });
          toast('It is back in place.');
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
      toast(`${m.n.called} went to the trash.`, async () => {
        try {
          await call('restore', { id: j.id });
          toast('Restored.');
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
      M.err = 'Save or discard before leaving the editor.';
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
