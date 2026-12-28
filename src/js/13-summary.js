/* ---- Summary: strong and weak points ---- */
const CTX = 200000;
let points = [];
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
const rank = (n, m) =>
  `<button class="cost" data-id="${esc(n.id)}"><span>${icon(n)}${esc(n.name)}</span><b>${G.used && m ? nf(n.uses) : n.tokens ? `~${nf(n.tokens)}` : ''}</b>${G.used && m ? `<i style="width:${(n.uses / m) * 100}%"></i>` : ''}</button>`;
const summary = () => {
  // each point comes from a fact in the scan; what the scan does not measure goes to "No data", not into the score
  points = [];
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
  const row = ([t, x, go, lost, k]) => {
    const i = go ? points.push({ title: t, text: x, ...go }) - 1 : -1,
      h = `<b>${esc(t)}${lost ? ` <em>−${pl(lost, T('point'), T('points'))}</em>` : ''}</b><span>${esc(x)}</span>`;
    return `<div class="pr">${
      go
        ? `<button class="pt" data-pt="${i}">${h} <u>View ${go.tab ? 'the list' : pl(go.list.length, 'piece', 'pieces')}</u></button>`
        : `<div class="pt">${h}</div>`
    }${k ? todo(having(...(SOLVES[k] || []))) : ''}</div>`;
  };
  // three weak points in view; the rest and the strong points one tap away
  const fold = (l, t) =>
    l.length ? `<details class="more"><summary>${t}</summary>${l.join('')}</details>` : '';
  const top = used.length
    ? `<h2>Most used skills</h2><p class="meta">Calls ${span}, by the model or with /command.</p><div class="rk">${used
        .slice(0, 5)
        .map(n => rank(n, used[0].uses))
        .join(
          '',
        )}</div><button data-pt="${points.push({ title: 'Most used skills', text: `Calls ${span}.`, list: used, max: used[0].uses }) - 1}">View ${used.length > 5 ? `all ${used.length}` : 'as a list'}</button>`
    : G.used
      ? `<h2>Most used skills</h2><p class="meta">No skill was called ${span}.</p>`
      : '';
  const weak = bad.map(row);
  return `<div class="det sum">${gauge(hp, appNote() + reachNote())}<h2 class="bad">Weak points${weak.length ? ` (${weak.length})` : ''}</h2>${weak.slice(0, 3).join('') || '<p class="meta">None found.</p>'}${fold(weak.slice(3), `${pl(weak.length - 3, 'more weak point', 'more weak points')}`)}${good.length ? `<h2 class="good">Strong points (${good.length})</h2>${fold(good.map(row), `View ${pl(good.length, 'strong point', 'strong points')}`)}` : ''}${top}${fold(
    none.map(x => `<p class="meta">${esc(x)}</p>`),
    "What the scan doesn't see",
  )}</div>`;
};
