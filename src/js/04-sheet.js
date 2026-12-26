/* ---- Ficha: o que a peça faz, quando entra e quando não entra, com o texto do próprio arquivo ---- */
// campos simples do frontmatter; listas em YAML viram texto separado por vírgula
const fields = front => {
  const all = {};
  let key = '';
  for (const line of front.split('\n')) {
    const pair = line.match(/^([\w-]+):\s*(.*)$/);
    if (pair) all[(key = pair[1])] = pair[2].replace(/^[|>][+-]?$|^["']|["']$/g, '');
    else if (key && line.trim())
      all[key] += (/^\s*- /.test(line) ? ', ' : ' ') + line.trim().replace(/^- /, '');
  }
  for (const k in all) all[k] = all[k].replace(/^, |^ /, '');
  return all;
};
const LIMIT =
  /^(do not|don['’]t|never|not (for|if|when|a)\b|skip\b|avoid\b|however\b.*\b(instead|do not|don['’]t)|não\b|nunca\b)/i;
const ENTRY =
  /^(when|whenever|quando|sempre que|triggers?\b|acion)|\b(also |always |must )?use (only|this|it|when|whenever|for|if|after|before|proactively|any time)\b|\buse (quando|para|sempre|ao)\b|\b(trigger (with|on|when|especially)|read this (skill )?(before|first)|before (any|the first)|when (the user|they|you|asked|building|creating|working)|antes de)\b/i;
// cada frase da descrição vai para uma das três partes; a separação é por palavras-chave
const roles = n => {
  const out = { does: [], when: [], not: [] },
    text =
      n.note === 'subagente' ? '' : [n.description, fields(n.front).when_to_use].filter(Boolean).join('\n');
  if (!text) out.does.push(n.description);
  for (const raw of text.split(/(?<=[.!?])(?<!\b(?:e\.g|i\.e|vs|etc|ex)\.)\s+(?=[A-ZÀ-Ý"“(])|\n+/)) {
    const s = raw.trim();
    if (s) out[LIMIT.test(s) ? 'not' : ENTRY.test(s) ? 'when' : 'does'].push(s);
  }
  return out;
};
const SHEET = /^(skill|agent|command)$/;
const NOTED = /^(app|subagente|sumido|remoto)$/; // o texto destas é do scanner, não de um arquivo: nada a cobrar
const judged = n => SHEET.test(n.type) && n.description && !NOTED.test(n.note);
const silent = n =>
  judged(n) && n.type !== 'command' && n.vis !== 'user-invocable-only' && !n.manual && !roles(n).when.length;
const sheet = n => {
  const p = roles(n),
    f = fields(n.front),
    row = (title, html) => (html ? `<div><dt>${title}</dt><dd>${html}</dd></div>` : ''),
    none = why => `<b class="no">Não declara.</b> ${why}`,
    text = list => list.map(esc).join(' '),
    by = n.manual || n.vis === 'user-invocable-only' || n.type === 'command',
    uses = n.links.filter(e => e.kind === 'references' && e.a === n).map(e => e.b);
  return `<dl class="sheet">${row('O que faz', text(p.does))}${row(
    'Quando entra',
    text(p.when) ||
      (judged(n) &&
        (by
          ? 'Quando você chama, por /comando.'
          : none('O modelo decide pela descrição. Sem isto, ele pode não chamar a peça.'))),
  )}${row('Quando não entra', text(p.not) || (judged(n) && !by && none('Sem limite, ela pode entrar em pedidos de outra peça.')))}${
    n.type === 'agent'
      ? row('Só pode usar', esc(f.tools || ''))
      : row('Usa sem pedir permissão', esc(f['allowed-tools'] || ''))
  }${row('Não pode usar', esc(f.disallowedTools || f['disallowed-tools'] || ''))}${row('Modelo', esc(f.model || ''))}${row(
    'Usa',
    uses.length &&
      `<div class="chips">${uses
        .slice(0, 8)
        .map(x => btn(x))
        .join('')}</div>`,
  )}</dl>`;
};

/* ---- Galeria: um robô por agente. O acessório diz o assunto, a cor diz a família e os óculos marcam quem revisa ---- */
const reviews = n => /review|critique|audit/.test(n.name.split(/[:/]/).pop());
const hueOf = n => {
  if (reviews(n)) return 'occipital';
  const hues = Object.keys(LOBES).filter(k => k !== 'occipital'),
    family = n.name.replace(/\/[^/]*$/, '');
  return hues[[...family].reduce((h, x) => (h * 31 + x.charCodeAt()) % 997, 7) % hues.length];
};
const FACE = {
  ears: 'M8 33V45M56 33V45M4 39H8M56 39H60',
  head: 'M21 25H43A11 11 0 0 1 54 36V48A11 11 0 0 1 43 59H21A11 11 0 0 1 10 48V36A11 11 0 0 1 21 25Z',
  screen: 'M23 33H41A6 6 0 0 1 47 39V44A6 6 0 0 1 41 50H23A6 6 0 0 1 17 44V39A6 6 0 0 1 23 33Z',
  eyes: 'M26 39V44M38 39V44',
  glasses:
    'M20.9 41.5A4.6 4.6 0 1 0 30.1 41.5A4.6 4.6 0 1 0 20.9 41.5M33.9 41.5A4.6 4.6 0 1 0 43.1 41.5A4.6 4.6 0 1 0 33.9 41.5M30.1 41.5H33.9',
};
const topOf = n => (n.icon === 'agent' ? 'M12 12V22M9 9A3 3 0 1 0 15 9A3 3 0 1 0 9 9' : ICON[n.icon]);
const robot = n =>
  `<svg class="bot" viewBox="0 0 64 62" aria-hidden="true"><path d="${topOf(n)}" transform="translate(21.5 1) scale(.875)"/><path d="${FACE.ears}"/><path d="${FACE.head}" fill="var(--${hueOf(n)})"/><path class="scr" d="${FACE.screen}"/><path class="eye" d="${reviews(n) ? FACE.glasses : FACE.eyes}"/></svg>`;
const gallery = list =>
  `<div class="gal">${list
    .map(n => {
      const from = n.note === 'subagente' && n.name.replace(/\/[^/]*$/, ''),
        line = from
          ? `Subagente de ${esc(from.split(':').pop())}`
          : esc(roles(n).does[0] || n.description || '');
      return `<button data-id="${esc(n.id)}">${robot(n)}<b>${esc(n.label.replace(/-prompt$/, ''))}</b><span>${line}</span></button>`;
    })
    .join('')}</div>`;
const agentTab = () => {
  const list = G.nodes.filter(n => n.type === 'agent').sort((a, b) => b.uses - a.uses);
  return `<div class="det"><h2 class="sec">${pl(list.length, 'agente', 'agentes')}</h2><p class="meta">O acessório mostra o assunto, a cor mostra a família, e os óculos marcam quem revisa.</p>${gallery(list)}</div>`;
};
