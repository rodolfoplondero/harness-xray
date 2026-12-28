/* ---- Summary: strong and weak points ---- */
const CTX = 200000;
let points = [],
  weak = new Map(); // pieces of each problem in the list
// the clean-up plan problems that solve each weak point
const SOLVES = {
  cost: ['cost'],
  fix: ['issue'],
  dup: ['dup:same', 'dup:near'],
  mute: ['desc:mute'],
  vague: ['desc:vague'],
  loud: ['desc:loud'],
  name: ['clash'],
  hook: ['hook'],
  idle: ['cut:idle'],
  risk: ['risk:high'],
  struct: ['broken', 'loop', 'locked'],
  news: ['news'],
};
// the problems as a list or as a table that shows what each correction brings
const LOOK_KEY = 'harness-problems-v1';
let asTable = false;
try {
  asTable = localStorage.getItem(LOOK_KEY) === 'table';
} catch {}
const setTable = on => {
  asTable = on;
  row = '';
  mark = null;
  try {
    localStorage.setItem(LOOK_KEY, on ? 'table' : 'list');
  } catch {}
  focus();
  panel();
  $('side')
    .querySelector(`[data-as="${on ? 'table' : 'list'}"]`)
    .focus();
};
// in the table, the map marks the pieces of the problems in the plan
const chosen = () => {
  const l = new Set([...weak.values()].filter(x => x.on).flatMap(x => [...x]));
  return l.size ? l : null;
};
const less = (a, b) => (a > b ? `−${nf(a - b)}` : '0');
const gain = up => (up > 0 ? `<td class="up">+${up}</td>` : '<td>0</td>');
const table = bad => {
  const line = ([t, x, go, , k]) => {
    const l = having(...(SOLVES[k] || [])),
      list = piecesOf(go, l),
      on = l.length > 0 && l.every(y => picked.has(y.id)),
      [a, b] = forecast(l),
      areas = [...new Set([...list].map(n => n.lobe))].filter(q => LOBES[q]);
    list.on = on;
    weak.set(k || 'own', list);
    const id = `ck-${k || 'own'}`;
    return `<tr${on ? ' class="on"' : ''}><td><input type="checkbox" id="${id}" data-tick="${todos.push(l) - 1}"${on ? ' checked' : ''}${l.length ? '' : ' disabled'}></td><th scope="row"><label for="${id}"><b>${esc(t)}</b><small>${esc(x)}</small></label></th><td class="ar">${areas.map(q => `<span><i style="background:var(--${q})"></i>${LOBES[q].what}</span>`).join('')}</td><td>${nf(list.size)}</td>${gain(b.score - a.score)}<td>${less(a.tk, b.tk)}</td></tr>`;
  };
  const rows = bad.map(line).join(''),
    [a, b] = forecast(),
    n = [...weak.values()].filter(x => x.on).length;
  return `<table class="tbl"><thead><tr><th scope="col">Plan</th><th scope="col">Problem</th><th scope="col" class="ar">Areas</th><th scope="col">Pieces</th><th scope="col">Score</th><th scope="col">Tokens</th></tr></thead><tbody>${rows}</tbody><tfoot><tr><td></td><th scope="row">In the plan: ${n} of ${bad.length}</th><td class="ar"></td><td>${nf(chosen()?.size ?? 0)}</td>${gain(b.score - a.score)}<td>${less(a.tk, b.tk)}</td></tr></tfoot></table><p class="meta">What each correction brings by itself, at most. The last row counts the whole plan.</p>`;
};
const piecesOf = (go, l) => new Set(go.list || l.flatMap(x => x.list));
$('side').addEventListener('change', e => {
  const { tick } = e.target.dataset;
  if (!tick) return;
  const { id, checked } = e.target,
    y = place();
  toggleTask(todos[tick], checked);
  panel();
  putBack(y);
  $(id).focus({ preventScroll: true });
});
const rank = (n, m) =>
  `<button class="cost" data-id="${esc(n.id)}"><span>${icon(n)}${esc(n.name)}</span><b>${G.used && m ? nf(n.uses) : n.tokens ? `~${nf(n.tokens)}` : ''}</b>${G.used && m ? `<i style="width:${(n.uses / m) * 100}%"></i>` : ''}</button>`;
const summary = () => {
  // each point comes from a fact in the scan; what the scan does not measure goes to "No data", not into the score
  points = [];
  weak = new Map();
  const N = G.main.filter(n => n.type !== 'core' && !n.off && inReach(n)),
    offs = G.main.filter(n => inReach(n) && n.off && !n.hid),
    good = [],
    bad = [],
    none = [],
    sum = (l, k) => l.reduce((t, n) => t + n[k], 0),
    pct = x =>
      x < 0.1 ? (x * 100).toLocaleString('en-US', { maximumFractionDigits: 1 }) : Math.round(x * 100);
  const hp = health(undefined, inReach),
    lose = k => hp.rows.find(x => x.k === k)?.lost || 0,
    add = (l, title, text, go, k) =>
      l.push([title, text, go, l === bad && k ? lose(k) : 0, l === bad ? k : '']),
    span = period ? `in ${period} days` : 'in the history';
  const sk = N.filter(
      n => /skill|agent|command/.test(n.type) && n.note !== 'subagent' && n.note !== 'missing',
    ),
    tk = sum(N, 'tokens');
  if (tk) {
    const p = tk / CTX,
      l = N.filter(n => n.tokens).sort((a, b) => b.tokens - a.tokens);
    add(
      p <= 0.05 ? good : bad,
      p <= 0.05 ? 'Low fixed cost' : 'High fixed cost',
      `~${nf(tk)} tokens in every session, ${pct(p)}% of a 200k window.`,
      { list: l },
      'cost',
    );
    const own = N.filter(n => n.type === 'plugin')
      .map(q => [q, q.links.filter(e => e.kind === 'contains' && e.a === q).map(e => e.b)])
      .map(([q, k]) => [q, k, sum(k, 'tokens')])
      .sort((a, b) => b[2] - a[2])[0];
    if (own && own[2] / tk > 0.4)
      add(
        bad,
        `${own[0].name} dominates the cost`,
        `${pct(own[2] / tk)}% of the fixed tokens come from ${own[1].length} pieces in this group.`,
        { list: own[1].filter(n => n.tokens).sort((a, b) => b.tokens - a.tokens) },
      );
  } else if (!reach) none.push('Fixed cost: the scan brought no tokens.');
  const iss = N.filter(n => n.issues.length),
    ni = iss.reduce((t, n) => t + n.issues.length, 0);
  iss.length
    ? add(
        bad,
        pl(ni, 'broken declaration', 'broken declarations'),
        [...new Set(iss.flatMap(n => n.issues))][0] + (ni > 1 ? '…' : ''),
        { list: iss },
        'fix',
      )
    : add(good, 'No broken declarations', 'Every MCP has an address and every hook script exists on disk.');
  const same = G.dup.same.filter(touches).length,
    near = G.dup.near.filter(x => touches(x.slice(0, 2))).length,
    twin = same + near;
  if (sk.some(n => n.hash))
    twin
      ? add(
          bad,
          pl(twin, 'repeated or similar text', 'repeated or similar texts'),
          [
            same && pl(same, 'identical', T('identical', 'plural')),
            near && pl(near, 'similar pair', 'similar pairs'),
          ]
            .filter(Boolean)
            .join(' and ') + '. They compete for the same requests.',
          { tab: 'dup' },
          'dup',
        )
      : add(good, 'No repeated texts', "No skill, agent or command repeats another's text.");
  const mute = sk.filter(n => n.type !== 'command' && n.description.length < 40);
  if (sk.length)
    mute.length
      ? add(
          bad,
          `${pl(mute.length, 'empty or short description', 'empty or short descriptions')}`,
          'Under 40 characters, the model has little to choose by.',
          { list: mute },
          'mute',
        )
      : add(good, 'Every piece has a description', 'The model can decide when to use each skill and agent.');
  const vague = sk.filter(n => silent(n) && n.description.length >= 40);
  if (vague.length)
    add(
      bad,
      pl(vague.length, "piece doesn't say when to step in", "pieces don't say when to step in"),
      'They say what they do, not when. A keyword estimate.',
      { list: vague },
      'vague',
    );
  const loud = sk.filter(n => LOUD.test(n.description));
  if (loud.length)
    add(
      bad,
      pl(loud.length, 'description that gives orders', 'descriptions that give orders'),
      'MUST, ALWAYS and the like compete with your instructions.',
      { list: loud },
      'loud',
    );
  const cl = clashes().filter(x => x.kind !== 'app' && x.kind !== 'synced');
  if (cl.length)
    add(
      bad,
      pl(cl.length, 'name conflict', 'name conflicts'),
      'Same name: one may hide the other.',
      { tab: 'names' },
      'name',
    );
  else if (G.clash) add(good, 'No name conflicts', 'None of your pieces hides another with the same name.');
  const cited = N.filter(n => /skill|agent|command/.test(n.type))
    .map(n => [
      n,
      new Set(
        n.links
          .filter(e => e.kind === 'references' && e.b === n && /skill|agent|command/.test(e.a.type))
          .map(e => e.a),
      ).size,
    ])
    .filter(x => x[1])
    .sort((a, b) => b[1] - a[1]);
  if (cited.length > 2)
    add(
      good,
      'Pieces that support each other',
      `${cited.length} are mentioned by others. The most mentioned is ${cited[0][0].name}, by ${cited[0][1]}.`,
      { list: cited.map(x => x[0]) },
    );
  const hk = N.filter(onTool);
  if (hk.length) {
    const w = watchedTools()
      .map(t => [t, hk.flatMap(n => n.handlers).filter(h => !h.async && matches(h.matcher, t)).length])
      .sort((a, b) => b[1] - a[1])[0];
    w[1] > 2
      ? add(
          bad,
          `Hooks hold up ${w[0]}`,
          `${w[1]} synchronous hooks run on every call to ${w[0]}.`,
          { list: hk },
          'hook',
        )
      : add(
          good,
          'Light hooks',
          w[1]
            ? `At most ${pl(w[1], 'synchronous hook', 'synchronous hooks')} per tool call.`
            : 'No synchronous hook holds up the tools.',
          { list: hk },
        );
  }
  const deny = N.find(n => n.type === 'permission' && n.name === 'deny');
  if (deny)
    add(good, 'Limits declared', `${pl(deny.count, 'rule', 'rules')} that block in deny.`, {
      list: [deny],
    });
  const mem = N.filter(n => n.type === 'memory' && n.body);
  if (mem.length)
    add(
      good,
      'Written instructions',
      `${pl(mem.length, 'file', 'files')} of memory and preferences with text in the scan.`,
      { list: mem },
    );
  if (offs.length)
    add(
      good,
      pl(offs.length, 'disabled piece', 'disabled pieces'),
      "They are on disk, but don't load or take any context.",
      { list: offs },
    );
  const cfgs = N.filter(n => n.type === 'config' && /settings|\.json/.test(n.name) && n.paths.length);
  if (!reach && !cfgs.length) none.push('Settings: this scan brought no settings.json.');
  none.push(
    "Out of the scan's reach: organization policies sent by MDM, memory kept in claude.ai and each app's internal prompt.",
  );
  const used = sk.filter(n => n.type === 'skill' && n.uses).sort((a, b) => b.uses - a.uses);
  if (G.used) {
    const idle = unused(N);
    if (idle.length)
      add(
        bad,
        `${pl(idle.length, 'unused piece', 'unused pieces')} ${span}`,
        `They add up to ~${nf(sum(idle, 'tokens'))} fixed tokens.`,
        { list: idle.sort((a, b) => b.tokens - a.tokens) },
        'idle',
      );
  } else if (G.app === 'claude' && !G.repo)
    none.push(
      "Use: this scan didn't count calls. Scan with --usage to see the most used skills and the idle pieces.",
    );
  const hi = G.audit ? audits().filter(x => x.level === 'high') : [];
  if (hi.length)
    add(bad, pl(hi.length, 'high risk sign', 'high risk signs'), hi[0].text, { tab: 'risk' }, 'risk');
  const { broken, loops, locked } = cracks(),
    errors = broken.length + loops.length + locked.length;
  if (errors)
    add(
      bad,
      pl(errors, 'delegation error', 'delegation errors'),
      'Calls to what is missing, loops, or pieces nobody can call.',
      { tab: 'struct' },
      'struct',
    );
  const moved = alarms(),
    here = reach && moved.map(x => byId.get(x.id)).filter(n => n && inReach(n)),
    odd = (here || moved).length;
  if (odd)
    add(
      bad,
      pl(odd, 'change to check', 'changes to check'),
      'Hooks, MCPs or plugin pieces changed outside this map.',
      here ? { list: here } : { tab: 'diff' },
      'news',
    );
  // the biggest loss first; what costs no points goes last
  bad.sort((a, b) => b[3] - a[3]);
  const strong = ([t, x, go]) => {
    const h = `<b>${esc(t)}</b><span>${esc(x)}</span>`;
    if (!go) return `<div class="pt">${h}</div>`;
    return `<button class="pt" data-pt="${points.push({ title: t, text: x, ...go }) - 1}">${h} <u>View ${pl(go.list.length, 'piece', 'pieces')}</u></button>`;
  };
  // a problem opens in place, with its pieces, and marks them on the map
  const problem = ([t, x, go, lost, k]) => {
    const l = having(...(SOLVES[k] || [])),
      list = [...piecesOf(go, l)],
      key = k || 'own',
      say = !G.repo && l.length && TASK[l[0].id.split(':')[0]][1];
    weak.set(key, new Set(list));
    return `<details class="pr" name="pr" data-row="${key}"${row === key ? ' open' : ''}><summary><em>${lost ? `−${lost}` : ''}</em><b>${esc(t)}</b><small>✓ In plan</small></summary><div><p>${esc(x)}</p>${list.length ? chips(list) : ''}${say ? `<p class="meta"><b>Instruction to the agent:</b> ${esc(say)}</p>` : ''}${todo(l)}${go.tab ? `<button data-tab="${go.tab}">View details</button>` : ''}${list.length ? `<button class="gomap" data-mark="${groups.push(list) - 1}">Show on map</button>` : ''}</div></details>`;
  };
  const fold = (l, t) =>
    l.length ? `<details class="more"><summary>${t}</summary>${l.join('')}</details>` : '';
  const top = used.length
    ? `<details class="more"><summary>Most used skills</summary><p class="meta">Calls ${span}, by the model or with /command.</p><div class="rk">${used
        .slice(0, 5)
        .map(n => rank(n, used[0].uses))
        .join(
          '',
        )}</div><button data-pt="${points.push({ title: 'Most used skills', text: `Calls ${span}.`, list: used, max: used[0].uses }) - 1}">View ${used.length > 5 ? `all ${used.length}` : 'as a list'}</button></details>`
    : G.used
      ? `<details class="more"><summary>Most used skills</summary><p class="meta">No skill was called ${span}.</p></details>`
      : '';
  const part = (title, l) => (l.length ? `<h3>${title}</h3>${l.map(problem).join('')}` : ''),
    ways = `<div class="fl" role="group" aria-label="Show problems as">${[
      ['list', T('List', 'problems')],
      ['table', 'Table'],
    ]
      .map(([k, t]) => `<button data-as="${k}" aria-pressed="${asTable === (k === 'table')}">${t}</button>`)
      .join('')}</div>`,
    list = !bad.length
      ? ''
      : ways +
        (asTable
          ? table(bad)
          : part(
              'They lower the score',
              bad.filter(x => x[3]),
            ) +
            part(
              'Warnings, no points lost',
              bad.filter(x => !x[3]),
            ));
  if (!weak.has(row)) row = '';
  return `<div class="det sum">${gauge(hp, bad.length)}${list}<div class="rest0">${fold(good.map(strong), pl(good.length, 'strong point', 'strong points'))}${top}${fold(
    none.map(x => `<p class="meta">${esc(x)}</p>`),
    "What the scan doesn't see",
  )}${scoring(hp, appNote() + reachNote())}</div></div>`;
};
