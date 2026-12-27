/* ---- Clean up: simulate, cost against use and plan ---- */
let cut = new Set(); // ids of the pieces marked for the simulation
const owner = n => n.links.find(e => e.kind === 'contains' && e.b === n)?.a;
const loosePlug = p => /anthropic-skills/.test(p.name); // the account's skills turn on and off one by one
const unit = n => {
  // the smallest unit that can be removed: a plugin piece only leaves with the plugin
  const o = n.type === 'plugin' ? null : owner(n);
  if (o && !(o.type === 'plugin' && loosePlug(o))) return unit(o);
  return (/^(plugin|skill|agent|command|mcp|style|workflow)$/.test(n.type) &&
    !/^(app|missing)$/.test(n.note)) ||
    (n.type === 'memory' && n.note !== 'memory' && n.paths.length)
    ? n
    : null;
};
const members = u => {
  const o = new Set([u]);
  for (const n of o)
    for (const e of n.links)
      if (
        e.kind === 'contains' &&
        e.a === n &&
        (e.b.type !== 'hook' ||
          e.b.links.filter(x => x.kind === 'contains' || x.kind === 'declares').length < 2)
      )
        o.add(e.b);
  return o;
};
const all = us => new Set([...us].flatMap(u => [...members(u)]));
const weigh = l => [...l].reduce((t, n) => t + (n.off ? 0 : n.tokens), 0);
const act1 = u => {
  // what can be done with the piece: disable, delete or only advise
  if (u.type === 'plugin')
    return u.key
      ? { k: 'off', label: 'Disable plugin', cmd: `claude plugin disable ${u.key}` }
      : { k: 'how', label: 'How to remove' };
  if (u.type === 'mcp')
    return u.paths.length && !owner(u) && u.apps.includes('claude')
      ? { k: 'cmd', cmd: `claude mcp remove ${u.called}` }
      : { k: 'how', label: 'How to remove' };
  return isFile(u, u.paths[0] || '') && !owner(u)
    ? { k: 'del', label: 'Delete' }
    : { k: 'how', label: 'How to remove' };
};
const can = () => live && G.token && !G.readonly;
const doBtns = u => {
  const a = act1(u);
  return `<button data-cut="${esc(u.id)}" aria-pressed="${cut.has(u.id)}">${cut.has(u.id) ? 'Remove from simulation' : 'Simulate'}</button>${can() && /off|del/.test(a.k) ? `<button data-apply="${esc(u.id)}">${a.label}</button>` : a.cmd ? `<button data-cp="${esc(a.cmd)}">Copy command</button>` : `<button data-id="${esc(u.id)}">How to remove</button>`}`;
};
const outcome = ex => {
  const a = health(),
    b = health(ex),
    row = (t, x, y, f = nf) => `<div class="hr"><span>${t}</span><b>${f(x)} → ${f(y)}</b></div>`;
  return (
    row('Fixed tokens per session', a.tk, b.tk) +
    row('Health score', a.score, b.score) +
    row('Active pieces', a.n, b.n)
  );
};
const simTab = () => {
  const U = [...cut].map(i => byId.get(i)).filter(Boolean),
    ex = all(U);
  if (!U.length)
    return '<div class="det"><p><b>Nothing marked yet.</b></p><p>Mark pieces in Plan, in Cost and use or in a piece\'s panel. Here you see what changes before you touch any file.</p></div>';
  const cites = [
      ...new Set(
        G.edges
          .filter(
            e =>
              e.kind === 'references' &&
              ex.has(e.b) &&
              !ex.has(e.a) &&
              /skill|agent|command|memory/.test(e.a.type),
          )
          .map(e => e.a),
      ),
    ],
    heirs = (G.clash || [])
      .filter(x => x.win && ex.has(byId.get(x.win)))
      .flatMap(x => x.ids.map(i => byId.get(i)).filter(n => !ex.has(n))),
    hooks = [
      ...new Set(
        U.filter(u => u.type === 'plugin').flatMap(u =>
          u.links.filter(e => e.kind === 'contains' && e.a === u && e.b.type === 'hook').map(e => e.b),
        ),
      ),
    ],
    used = [...ex].filter(n => n.all),
    kids = [...ex].filter(n => !U.includes(n));
  groups = [[...ex]];
  const part = (t, x, l) =>
    l.length ? `<h3>${t} (${l.length})</h3><p class="meta">${x}</p>${chips(l)}` : '';
  return `<div class="det"><h2 class="sec">If you remove ${pl(U.length, 'item', 'items')}</h2>${outcome(ex)}
 ${part('They mention what goes away', 'The text of these pieces mentions something you marked. Review them after removing it.', cites)}
 ${part('They take over', 'They were hidden by the repeated name.', heirs)}
 ${part('Hooks that stop', 'They ran without anyone calling them.', hooks)}
 ${part('Used in the history', 'Confirm you no longer need them.', used)}
 ${kids.length ? `<details><summary>They go along (${kids.length})</summary>${chips(kids)}</details>` : ''}
 <h2 class="sec">Marked</h2><ul class="du">${U.map(u => `<li><p><b>${esc(u.name)}</b> <span>${TYPE[u.type]}, ~${nf(weigh(members(u)))} tokens</span></p><div class="da">${doBtns(u)}</div></li>`).join('')}</ul>
 <div class="acts"><button data-mark="0">Show on map</button> <button data-cut="">Clear the simulation</button></div>
 <p class="meta">The simulation changes nothing. It only sees mentions written in the text of the pieces.</p></div>`;
};
const weeks = () =>
  Math.max(
    1,
    G.first
      ? (Date.parse((G.at || new Date().toISOString()).slice(0, 10)) - Date.parse(G.first)) / 6048e5
      : 1,
  );
const units = () =>
  [
    ...new Set(
      G.main
        .filter(n => !n.off && n.type !== 'core')
        .map(unit)
        .filter(u => u && !(u.type === 'plugin' && loosePlug(u))),
    ),
  ].map(u => {
    const m = [...members(u)];
    return {
      u,
      m,
      tk: weigh(m),
      us: m.reduce((t, n) => t + n.all, 0),
      hook: m.some(n => n.type === 'hook') || u.links.some(e => e.kind === 'contains' && e.b.type === 'hook'),
    };
  });
const costTab = () => {
  const L = units()
      .filter(x => x.tk)
      .sort((a, b) => b.tk - a.tk),
    sum = L.reduce((t, x) => t + x.tk, 0);
  if (!L.length) return '<div class="det"><p>The scan brought no tokens.</p></div>';
  let acc = 0;
  const w = weeks(),
    mx = L[0].tk;
  for (const x of L) {
    x.big = acc < sum * 0.8;
    acc += x.tk;
    x.call = /plugin|skill|agent|command|mcp/.test(x.u.type);
    x.rare = G.used && x.call && x.us < w;
  }
  const row = x =>
    `<li><button class="cost" data-id="${esc(x.u.id)}"><span>${esc(x.u.name)}</span><b>~${nf(x.tk)}</b><i style="width:${(x.tk / mx) * 100}%"></i></button><p><span>${TYPE[x.u.type]}, ${Math.round((x.tk / sum) * 100)}% of the fixed cost${!x.call ? ', read in every session' : G.used ? `, ${x.us ? pl(x.us, 'call', 'calls') : 'no calls'}` : ''}${x.hook ? ', has hooks that run on their own' : ''}</span></p><div class="da">${doBtns(x.u)}</div></li>`;
  const sec = (t, d, l) =>
    l.length
      ? `<h2 class="sec">${t}</h2><p class="meta">${d}</p><ul class="du">${l.slice(0, 12).map(row).join('')}</ul>${l.length > 12 ? `<p class="meta">and more: ${l.length - 12}, with ~${nf(l.slice(12).reduce((t, x) => t + x.tk, 0))} tokens</p>` : ''}`
      : '';
  return `<div class="det">${
    G.used
      ? sec(
          'Heavy and almost never used',
          `They are among the ones that make up 80% of the cost and had less than one call a week, over ${pl(Math.round(w), 'week', 'weeks')} of history.`,
          L.filter(x => x.big && x.rare),
        ) +
        sec(
          'Heavy and used',
          'The cost pays off in use.',
          L.filter(x => x.big && x.call && !x.rare),
        ) +
        sec(
          'Always loaded',
          "These are instructions, not pieces that get called. Shorten what doesn't change behavior.",
          L.filter(x => x.big && !x.call),
        ) +
        sec(
          'Light',
          'Together, they are the last 20% of the cost.',
          L.filter(x => !x.big),
        )
      : `<p><b>This scan didn't count calls.</b> The list shows only the cost. Scan with <code>--usage</code> to cross it with use.</p>` +
        sec('Fixed cost', 'Tokens that enter every session.', L)
  }<p class="meta">Tokens estimated from the length of the descriptions. MCP schemas are not included.</p></div>`;
};
const plan = () => {
  // each item: what to do, why and how much it saves
  const out = [],
    fix = [],
    got = new Set(),
    h0 = health(),
    add = (k, u, title, why) => {
      if (!u || got.has(u)) return;
      got.add(u);
      const m = members(u);
      out.push({ k, u, title, why, tk: weigh(m), up: health(m).score - h0.score });
    };
  for (const n of G.main)
    if (n.hid && unit(n) === n)
      add('hid', n, `Delete ${n.name}`, 'Another piece with the same name already wins over it.');
  for (const g of G.dup.same) {
    const own = g.filter(n => unit(n) === n && n.type !== 'mcp'),
      keep = [...g].sort((a, b) => b.all - a.all || own.includes(a) - own.includes(b))[0],
      drop = own.filter(n => n !== keep);
    if (drop.length)
      for (const n of drop)
        add('dup', n, `Delete ${n.name}`, `The text is identical to ${keep.name}, which stays.`);
    else
      fix.push({
        t: `${g[0].label}: identical copies inside plugins`,
        w: 'Each copy only goes away with the whole plugin. Compare them and decide which plugin to keep.',
        l: g,
        cmp: g,
      });
  }
  if (G.used)
    for (const x of units())
      if (
        !x.us &&
        !x.hook &&
        (x.tk || x.u.type === 'mcp') &&
        /plugin|skill|agent|command|mcp/.test(x.u.type) &&
        !loosePlug(x.u)
      )
        add(
          'idle',
          x.u,
          `${x.u.type === 'plugin' ? 'Disable' : 'Remove'} ${x.u.name}`,
          `No calls in ${pl(Math.round(weeks()), 'week', 'weeks')} of history.`,
        );
  out.sort((a, b) => b.tk - a.tk || b.up - a.up);
  for (const [a, b, p] of G.dup.near)
    if (!got.has(unit(a)) && !got.has(unit(b)))
      fix.push({
        t: `${a.label} and ${b.label}: ${Math.round(p * 100)}${T('% equal', 'plural')}`,
        w: 'Compare them. If they do the same thing, keep one.',
        l: [a, b],
        cmp: [a, b],
      });
  const iss = G.main.filter(n => !n.off && n.issues.length && !got.has(unit(n)));
  for (const n of iss)
    fix.unshift({
      t: `${n.name}: ${pl(n.issues.length, 'broken declaration', 'broken declarations')}`,
      w: n.issues.join('; '),
      l: [n],
    });
  const txt = G.main.filter(
      n => !n.off && /skill|agent/.test(n.type) && !/subagent|missing/.test(n.note) && !got.has(unit(n)),
    ),
    mute = txt.filter(n => n.description.length < 40),
    loud = txt.filter(n => LOUD.test(n.description));
  if (mute.length)
    fix.push({
      t: pl(mute.length, 'empty or short description', 'empty or short descriptions'),
      w: 'Write down when to use the piece. The model decides by the description alone.',
      l: mute,
    });
  if (loud.length)
    fix.push({
      t: pl(loud.length, 'description with orders', 'descriptions with orders'),
      w: 'Replace MUST and ALWAYS with the situation where the piece helps.',
      l: loud,
    });
  return { out, fix };
};
const planTab = () => {
  const { out, fix } = plan(),
    ex = all(out.map(x => x.u));
  groups = [];
  return `<div class="det">${
    out.length
      ? `<h2 class="sec">Remove, from largest to smallest gain</h2>${outcome(ex)}<p class="meta">Result if you do ${out.length > 1 ? `${T('all', 'masculine')} ${out.length}` : 'this one'}. ${can() ? 'Every action can be undone.' : 'To apply from here, open the map on your computer with --serve.'}</p>${out.length > 1 ? '<button data-cutall>Simulate all</button>' : ''}
 <ul class="du">${out.map(x => `<li><p><b>${esc(x.title)}</b></p><p><span>${esc(x.why)}</span></p><p>${[x.tk && `−${nf(x.tk)} tokens`, x.up > 0 && `+${x.up} on the score`].filter(Boolean).join(', ') || 'No gain in tokens or score, just fewer pieces'}</p><div class="da">${doBtns(x.u)}</div>${todo(having(`cut:${x.k}:${x.u.id}`))}</li>`).join('')}</ul>`
      : `<p><b>Nothing I would recommend removing with the data in this scan.</b></p>`
  }
 ${G.used ? '' : '<p class="meta">Without usage counts, the plan can\'t point out idle pieces. Scan with <code>--usage</code> to complete the list.</p>'}
 ${fix.length ? `<h2 class="sec">Fix or compare</h2><ul class="du">${fix.map(x => `<li><p><b>${esc(x.t)}</b></p><p><span>${esc(x.w)}</span></p>${chips(x.l)}${x.cmp ? `<div class="da"><button data-cmp="${esc(x.cmp[0].id)}" data-with="${esc(x.cmp[1].id)}">Compare</button></div>` : ''}</li>`).join('')}</ul>` : ''}</div>`;
};
const png = () =>
  new File([Uint8Array.from(atob(M.src.split(',')[1]), x => x.charCodeAt())], 'harness.png', {
    type: 'image/png',
  });
let armed = '';
const apply = async (u, b) => {
  const a = act1(u);
  if (armed !== u.id) {
    armed = u.id;
    const t = b.textContent;
    b.textContent = a.k === 'del' ? 'Move to trash?' : 'Confirm?';
    b.classList.add('pri');
    setTimeout(() => {
      if (armed === u.id) armed = '';
      if (b.isConnected) {
        b.textContent = t;
        b.classList.remove('pri');
      }
    }, 4000);
    return;
  }
  armed = '';
  b.disabled = true;
  try {
    let j;
    if (a.k === 'off') j = await call('plugins', { set: { [u.key]: false } });
    else {
      const p = u.paths[0],
        f = await call('file?path=' + encodeURIComponent(p));
      if (!f.remove) throw Error("This file can't be deleted from here.");
      j = await call('delete', { path: p, sha: f.sha });
    }
    cut.delete(u.id);
    await sync();
    done(
      a.k === 'off'
        ? `${u.name} disabled. It applies from the next session.`
        : `${u.called} went to the trash.`,
      j.id,
    );
  } catch (e) {
    toast(e.message);
    b.disabled = false;
  }
};
const done = (x, id) =>
  toast(x, async () => {
    try {
      await call('restore', { id });
      await sync();
      toast('Undone.');
    } catch (e) {
      toast(e.message);
    }
  });
