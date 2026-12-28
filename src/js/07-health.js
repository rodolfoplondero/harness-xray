/* ---- Health ---- */
// the summary passes the scope; the plans weigh the whole harness
// fixed: ids of the problems taken as solved
const health = (ex = new Set(), own = () => true, fixed = new Set()) => {
  // each criterion loses points per finding, up to a cap; what the scan did not measure is left out
  const N = G.main.filter(n => n.type !== 'core' && !n.off && !ex.has(n) && own(n)),
    open = (k, l) => !fixed.has(`${k}:${l.map(n => n.id).join()}`),
    left = l => l.some(own) && l.filter(n => !ex.has(n)).length > 1,
    sk = N.filter(n => /skill|agent|command/.test(n.type) && n.note !== 'subagent' && n.note !== 'missing'),
    tk = N.reduce((t, n) => t + n.tokens, 0),
    hk = N.filter(onTool)
      .flatMap(n => n.handlers)
      .filter(h => !h.async);
  const use = N.filter(
      n => /skill|agent|command|mcp/.test(n.type) && n.note !== 'subagent' && n.note !== 'app',
    ),
    n1 = l => l.length,
    txt = sk.filter(n => n.type !== 'command'),
    busy = Math.max(0, ...watchedTools().map(t => hk.filter(h => matches(h.matcher, t)).length));
  const L = [
    [
      'fix',
      'Sound declarations',
      20,
      1,
      4 * N.filter(n => open('issue', [n])).reduce((t, n) => t + n.issues.length, 0),
      '4 points per broken declaration',
    ],
    [
      'cost',
      'Fixed cost',
      20,
      tk > 0,
      Math.max(0, (tk / CTX) * 100 - 5) * 2,
      '2 points per 1% of the 200k token window above 5%',
    ],
    [
      'dup',
      'No repeated texts',
      15,
      sk.some(n => n.hash),
      3 *
        (G.dup.same.filter(l => left(l) && open('dup:same', l)).length +
          G.dup.near.map(x => x.slice(0, 2)).filter(l => left(l) && open('dup:near', l)).length),
      '3 points per identical or similar text',
    ],
    [
      'name',
      'No name conflicts',
      10,
      !!G.clash,
      5 *
        n1(
          (G.clash || []).filter(
            x =>
              x.kind !== 'app' &&
              x.kind !== 'synced' &&
              left(x.ids.map(i => byId.get(i))) &&
              !fixed.has(`clash:${x.name}:${x.ids.join()}`),
          ),
        ),
      '5 points per name conflict',
    ],
    [
      'mute',
      'Sufficient descriptions',
      10,
      n1(txt),
      n1(txt) ? (20 * n1(txt.filter(n => n.description.length < 40 && open('desc:mute', [n])))) / n1(txt) : 0,
      'in proportion to empty or short descriptions',
    ],
    [
      'loud',
      'Descriptions without orders',
      5,
      n1(sk),
      n1(sk.filter(n => LOUD.test(n.description) && open('desc:loud', [n]))),
      '1 point per description with MUST, ALWAYS and the like',
    ],
    [
      'hook',
      'Light hooks',
      10,
      1,
      fixed.has('hook') ? 0 : 2 * Math.max(0, busy - 2),
      '2 points per synchronous hook above 2 on the same tool',
    ],
    [
      'idle',
      'Pieces in use',
      10,
      G.used,
      n1(use) ? (10 * n1(use.filter(n => !n.all))) / n1(use) : 0,
      'in proportion to pieces with no use in the history',
    ],
  ];
  const on = L.filter(x => x[3]),
    full = on.reduce((t, x) => t + x[2], 0),
    rows = on.map(([k, t, max, , lost, why]) => ({
      k,
      t,
      why,
      max: (max * 100) / full,
      lost: lost > 0 ? Math.max(1, Math.round((Math.min(max, lost) * 100) / full)) : 0,
    }));
  return {
    rows,
    tk,
    n: N.length,
    score: Math.max(0, 100 - rows.reduce((t, x) => t + x.lost, 0)),
    out: L.filter(x => !x[3]).map(x => x[1]),
  };
};
const LOUD = /\b(MUST|ALWAYS|NEVER|MANDATORY|REQUIRED|before ANY)\b/;
