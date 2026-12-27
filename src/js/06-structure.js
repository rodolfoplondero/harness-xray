/* ---- Estrutura: delegação quebrada ou circular, peça órfã e revisor que escreve. São heurísticas sobre o texto ---- */
const listOf = value => (value || '').match(/[\w:*-]+(?:\([^)]*\))?/g) || [];
const CANWRITE = /^(\*|all|write|edit|multiedit|notebookedit|create|apply_patch|write_file|replace)$/i;
const REVIEWER = /review|revis|audit|critique/i;
// pode alterar arquivos? No Codex decide o sandbox; nos demais, a lista de tools, e sem lista o agente herda todas
const writes = n => {
  const f = fields(n.front),
    banned = listOf(f.disallowedTools);
  if (!n.apps.includes('claude') && n.apps.includes('codex')) return f.sandbox_mode !== 'read-only';
  if (f.readonly === 'true') return false;
  if (f.permissionMode === 'plan' || ['Write', 'Edit'].every(t => banned.includes(t))) return false;
  return !f.tools || listOf(f.tools).some(t => CANWRITE.test(t));
};
const SAMPLE = /^(name|type|skill|agent|skill-name|agent-name|your-.*|my-.*|example.*|nome|x+)$/i;
// o que uma peça declara que vai chamar: [tipo ou vazio, nome]
const targets = n => {
  const f = fields(n.front),
    out = [
      ...listOf(f.skills).map(x => ['skill', x]),
      ...(f.agent ? [['agent', f.agent]] : []),
      ...[...(f.tools || '').matchAll(/\bAgent\(([^)]*)\)/g)].flatMap(m =>
        listOf(m[1]).map(x => ['agent', x]),
      ),
      ...[...n.body.matchAll(/\bsubagent_type["']?\s*[:=]\s*["']([\w:-]+)["']/g)].map(m => ['agent', m[1]]),
      ...[...n.body.matchAll(/\bSkill\(\s*(?:skill\s*[:=]\s*)?["']([\w:-]+)["']/g)].map(m => ['skill', m[1]]),
      ...[...n.body.matchAll(/[`"'/*]([\w-]+:[\w-]+)(?=[`"'*\s])/g)].map(m => ['', m[1]]),
    ];
  return [...new Map(out.map(x => [x.join(), x])).values()].filter(
    ([, name]) => !SAMPLE.test(name.split(':').pop()),
  );
};
// chamada de verdade, e não só menção: um verbo de ação antes do nome, na mesma frase
const ORDER =
  '\\b(?:use|using|invoke|call|dispatch|launch|spawn|run|delegate|sub-skill|chame|invoque|acione|delegue|dispare)\\b[^.\\n]{0,60}';
const delegates = e =>
  quotes(e.a, e.b).some(q =>
    q.text
      .split('\n')
      .some(l => new RegExp(ORDER + q.rule, 'i').test(l) && !/\b(not|never|instead|não|nunca)\b/i.test(l)),
  );
// o menor caminho de volta à própria peça
const loops = next => {
  const out = new Map();
  for (const start of next.keys()) {
    const from = new Map(),
      queue = [start];
    for (const n of queue)
      for (const o of next.get(n) || []) {
        if (o === start) {
          const way = [n];
          while (way[0] !== start) way.unshift(from.get(way[0]));
          const id = way
            .map(x => x.id)
            .sort()
            .join();
          if (!out.has(id)) out.set(id, way);
          queue.length = 0;
          break;
        }
        if (!from.has(o)) {
          from.set(o, n);
          queue.push(o);
        }
      }
  }
  return [...out.values()];
};
const structure = () => {
  if (G.struct) return G.struct;
  const N = G.main.filter(n => SHEET.test(n.type) && !n.off && n.note !== 'app' && n.note !== 'sumido'),
    all = G.main.filter(n => SHEET.test(n.type)),
    names = new Map(),
    plugins = new Set(G.main.filter(n => n.type === 'plugin').map(n => n.plain));
  for (const n of all)
    for (const name of [n.plain, n.plain.split(':').pop()])
      (names.get(name) || names.set(name, []).get(name)).push(n);
  const broken = [];
  for (const n of N)
    for (const [type, name] of targets(n)) {
      if (!type && !plugins.has(name.split(':')[0])) continue;
      const found = (names.get(name) || []).filter(o => !type || o.type === type);
      if (!found.length) broken.push([n, name, `${n.name} chama ${name}, que não está no mapa.`]);
      else if (found.every(o => o.off))
        broken.push([n, name, `${n.name} chama ${name}, que está desativada.`]);
    }
  const next = new Map();
  for (const e of G.edges)
    if (e.kind === 'references' && N.includes(e.a) && N.includes(e.b) && delegates(e))
      (next.get(e.a) || next.set(e.a, []).get(e.a)).push(e.b);
  const cites = n =>
      n.links.some(
        e => e.kind === 'references' && e.b === n && (SHEET.test(e.a.type) || e.a.type === 'memory'),
      ),
    own = N.filter(n => n.type === 'skill' && !NOTED.test(n.note)),
    locked = own.filter(n => n.manual && fields(n.front)['user-invocable'] === 'false'),
    orphan = own.filter(
      n => !locked.includes(n) && !cites(n) && !n.all && (n.manual ? G.used : !n.description || silent(n)),
    ),
    reviewer = N.filter(
      n =>
        n.type === 'agent' &&
        !n.note &&
        (REVIEWER.test(n.plain.split(/[:/]/).pop()) ||
          /^(reviews?|audits?|revisa|audita)\b/i.test(n.description)) &&
        writes(n),
    );
  return (G.struct = { broken, loops: loops(next), locked, orphan, reviewer });
};
const faults = () => {
  const s = structure();
  return s.broken.length + s.loops.length + s.locked.length + s.orphan.length + s.reviewer.length;
};
const structTab = () => {
  groups = [];
  const s = structure(),
    out = [];
  if (s.broken.length)
    out.push(
      item(
        `Delegação quebrada (${s.broken.length})`,
        'A peça manda chamar outra que não existe ou está desligada.',
        [...new Set(s.broken.map(x => x[0]))],
        `<ul>${s.broken.map(x => `<li>${esc(x[2])}</li>`).join('')}</ul>`,
        having('broken'),
      ),
    );
  if (s.locked.length)
    out.push(
      item(
        `Ninguém consegue chamar (${s.locked.length})`,
        'O modelo não pode chamar a skill, e ela também não aparece para você.',
        s.locked,
        '',
        having('locked'),
      ),
    );
  if (s.loops.length)
    out.push(
      item(
        `Delegação circular (${s.loops.length})`,
        'Uma chama a outra e o caminho volta ao começo. Confira se há uma condição para parar.',
        [...new Set(s.loops.flat())],
        `<ul>${s.loops.map(l => `<li>${[...l, l[0]].map(n => esc(n.label)).join(' → ')}</li>`).join('')}</ul>`,
        having('loop'),
      ),
    );
  if (s.reviewer.length)
    out.push(
      item(
        `Revisor que pode escrever (${s.reviewer.length})`,
        'Quem só revisa não precisa alterar arquivos. Limite as tools dele à leitura.',
        s.reviewer,
        '',
        having('reviewer'),
      ),
    );
  if (s.orphan.length)
    out.push(
      item(
        `Skill órfã (${s.orphan.length})`,
        'Nenhuma peça a cita, não há uso registrado e a descrição não diz quando ela entra.',
        s.orphan,
        '',
        having('orphan'),
      ),
    );
  return `<div class="det">${out.join('') || '<p><b>Nenhum erro de estrutura encontrado.</b></p>'}<p class="meta">A análise lê o texto das peças e procura nomes e verbos. É uma heurística: confira antes de mudar. Não entra na nota.</p></div>`;
};
