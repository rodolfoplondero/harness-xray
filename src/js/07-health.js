/* ---- Saúde ---- */
const health = (ex = new Set()) => {
  // cada critério perde pontos por achado, até um teto; o que o scan não mediu sai da conta
  const N = G.nodes.filter(n => n.type !== 'core' && !n.off && !ex.has(n)),
    left = l => l.filter(n => !ex.has(n)).length > 1,
    sk = N.filter(n => /skill|agent|command/.test(n.type) && n.note !== 'subagente' && n.note !== 'sumido'),
    tk = N.reduce((t, n) => t + n.tokens, 0),
    hk = N.filter(n => /^P(re|ost)ToolUse$/.test(n.name) && n.type === 'hook' && n.handlers.length)
      .flatMap(n => n.handlers)
      .filter(h => !h.async);
  const use = N.filter(
      n => /skill|agent|command|mcp/.test(n.type) && n.note !== 'subagente' && n.note !== 'app',
    ),
    n1 = l => l.length,
    txt = sk.filter(n => n.type !== 'command'),
    busy = Math.max(
      0,
      ...['Bash', 'Read', 'Edit', 'Write', 'Grep', 'Glob', 'Agent'].map(
        t => hk.filter(h => matches(h.matcher, t)).length,
      ),
    );
  const L = [
    [
      'fix',
      'Declarações íntegras',
      20,
      1,
      4 * N.reduce((t, n) => t + n.issues.length, 0),
      '4 pontos por declaração quebrada',
    ],
    [
      'cost',
      'Custo fixo',
      20,
      tk > 0,
      Math.max(0, (tk / CTX) * 100 - 5) * 2,
      '2 pontos por 1% da janela de 200 mil tokens acima de 5%',
    ],
    [
      'dup',
      'Textos sem repetição',
      15,
      sk.some(n => n.hash),
      3 * (G.dup.same.filter(left).length + G.dup.near.filter(x => left(x.slice(0, 2))).length),
      '3 pontos por texto idêntico ou parecido',
    ],
    [
      'name',
      'Nomes sem conflito',
      10,
      !!G.clash,
      5 *
        n1(
          (G.clash || []).filter(
            x => x.kind !== 'app' && x.kind !== 'synced' && left(x.ids.map(i => byId.get(i))),
          ),
        ),
      '5 pontos por conflito de nome',
    ],
    [
      'mute',
      'Descrições suficientes',
      10,
      n1(txt),
      n1(txt) ? (20 * n1(txt.filter(n => n.description.length < 40))) / n1(txt) : 0,
      'proporcional às descrições vazias ou curtas',
    ],
    [
      'loud',
      'Descrições sem ordens',
      5,
      n1(sk),
      n1(sk.filter(n => LOUD.test(n.description))),
      '1 ponto por descrição com MUST, ALWAYS e afins',
    ],
    [
      'hook',
      'Hooks leves',
      10,
      1,
      2 * Math.max(0, busy - 2),
      '2 pontos por hook síncrono acima de 2 na mesma tool',
    ],
    [
      'idle',
      'Peças em uso',
      10,
      G.used,
      n1(use) ? (10 * n1(use.filter(n => !n.all))) / n1(use) : 0,
      'proporcional às peças sem nenhum uso no histórico',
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
