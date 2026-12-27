/* ---- Connections: the original passage that links one piece to another. The rules are the scanner's ---- */
const literal = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
// how piece n may be mentioned in the text of another; from the clearest sign to the weakest
const citedAs = n => {
  const name = literal(n.plain),
    last = n.plain.split(/[:/]/).pop();
  if (n.type === 'mcp') return [`mcp__${name}__[\\w-]*`, `(?<![\\w-])${name}(?![\\w-])`];
  if (n.type === 'tool') return [`\`${name}\``, `\\b${name}(?= tool\\b|\\()`, `\\b${name}\\b`];
  if (!SHEET.test(n.type)) return [`(?<![\\w-])${name}(?![\\w-])`];
  // a one-word name, without the plugin prefix, would give false positives
  return [
    `(?<![\\w:-])${name}(?![\\w-])`,
    last.includes('-') ? `(?<![\\w-])${literal(last)}(?![\\w-])` : `(?<![\\w-])${literal(last)}\\.md\\b`,
  ];
};
// splits the text into paragraphs, items, table rows and code, each with the heading above it
const blocks = text => {
  const out = [];
  let title = '',
    open = null,
    fence = '';
  const add = (line, code) => {
    if (!open) out.push((open = { title, code, lines: [] }));
    open.lines.push(line);
  };
  for (const line of text.split('\n')) {
    const mark = line.match(/^\s*(`{3,}|~{3,})/)?.[1];
    if (fence) {
      if (mark?.startsWith(fence)) fence = open = null;
      else add(line, true);
    } else if (mark) {
      fence = mark;
      open = null;
    } else if (/^#{1,6}\s/.test(line)) {
      open = null;
      title = line.replace(/^#+\s+/, '');
      add(line);
      open = null;
    } else if (!line.trim()) open = null;
    else {
      if (/^\s*([-*+]|\d+[.)]|\|)\s?/.test(line)) open = null;
      add(line);
    }
  }
  return out;
};
const AROUND = 3; // lines of code around the mention
const quotes = (from, to) => {
  for (const text of [from.body, from.front || from.description]) {
    if (!text) continue;
    const all = blocks(text);
    for (const source of citedAs(to)) {
      const rule = new RegExp(source),
        found = [];
      for (const b of all) {
        const at = b.lines.findIndex(l => rule.test(l));
        if (at < 0) continue;
        const lines = b.code ? b.lines.slice(Math.max(0, at - AROUND), at + AROUND + 1) : b.lines;
        found.push({ from, title: b.title, code: b.code, text: lines.join('\n'), rule: source });
      }
      if (found.length) return found;
    }
  }
  return [];
};
// hooks: the command of each block, with the owner and the matcher noted by the scan
const handlers = (hook, fits) =>
  hook.body
    .split(/^(?=### )/m)
    .map(part => ({ part, info: part.match(/^### (.+?), matcher: (.*?)(?: \([^()]*\))?$/m) }))
    .filter(({ info }) => info && fits(info[1], info[2]))
    .map(({ part, info }) => ({
      from: hook,
      title: `matcher: ${info[2]}`,
      code: true,
      text: part
        .split('\n')
        .slice(1)
        .filter(l => !l.startsWith('```'))
        .join('\n')
        .trim(),
    }));
const proof = e => {
  const { a, b, kind } = e;
  if (kind === 'triggers') return handlers(a, (_, on) => on.split(/[|,]/).some(x => x.trim() === b.plain));
  if (b.type === 'hook') {
    const own = handlers(b, who => who === (kind === 'declares' ? 'settings.json' : a.plain));
    return own.length || kind !== 'declares' ? own : handlers(b, () => true);
  }
  return kind === 'contains' || kind === 'usage' ? [] : quotes(a, b);
};
const missing = ({ a, b }) =>
  a.note === 'app' || a.type === 'tool'
    ? 'The link is part of the app. There is no file to quote.'
    : a.body
      ? `The scanned text does not mention ${b.label} by name. The link may come from a script or another file in the folder.`
      : "The scan did not bring this piece's text, so there is no passage to show.";
let cited = []; // passages on screen, to open the file at the right spot
const quote = q => {
  const marked = q.rule ? q.text.replace(new RegExp(q.rule, 'g'), '\ue000$&\ue001') : q.text,
    html = (q.code ? esc(marked) : inline(marked)).replace(/\ue000/g, '<mark>').replace(/\ue001/g, '</mark>');
  return `<button class="qt${q.code ? ' code' : ''}" data-cite="${cited.push(q) - 1}">${q.title && !q.text.startsWith('#') ? `<small>${esc(q.title)}</small>` : ''}<span>${html}</span></button>`;
};
const FIRST = 4;
const interaction = (o, e) => {
  const found = proof(e),
    [first, ...rest] = found;
  return `<div class="ix">${btn(o)}${first ? quote(first) : `<p class="meta">${esc(missing(e))}</p>`}${
    rest.length
      ? `<details><summary>${pl(rest.length, 'more passage', 'more passages')}</summary>${rest.map(quote).join('')}</details>`
      : ''
  }</div>`;
};
const REVERSE = {
  contains: 'part of',
  references: 'used by',
  triggers: 'triggered by',
  governs: 'governed by',
  declares: 'declared in',
  usage: 'preceded by',
};
// one group per kind and direction; folder and usage sequence have no text, so only the names remain
const interactions = n => {
  cited = [];
  const groups = new Map();
  for (const e of n.links) {
    // a disabled plugin still lists what it holds
    if (e.kind === 'core' || !(e.kind === 'contains' ? inKind : shown)(e)) continue;
    const out = e.a === n,
      plain = e.kind === 'usage' || (e.kind === 'contains' && e.b.type !== 'hook'),
      key = `${plain ? 1 : 0}${e.kind}${out}`;
    if (!groups.has(key))
      groups.set(key, { key, plain, title: out ? KIND[e.kind] : REVERSE[e.kind], list: [] });
    groups.get(key).list.push([out ? e.b : e.a, e]);
  }
  if (!groups.size) return '';
  return `<section class="ixs"><h2 class="sec">How it interacts</h2>${[...groups.values()].some(g => !g.plain) ? '<p class="meta">Tap a passage to open the full text there.</p>' : ''}${[
    ...groups.values(),
  ]
    .sort((x, y) => x.plain - y.plain)
    .map(({ title, plain, list }) => {
      const head = `${title[0].toUpperCase() + title.slice(1)} (${nf(list.length)})`;
      list.sort((x, y) => y[1].weight - x[1].weight);
      if (plain) {
        const chips = `<div class="chips">${list.map(([o, e]) => btn(o, e.weight > 1 ? ` ×${e.weight}` : '')).join('')}</div>`;
        return list.length > FIRST
          ? `<details><summary>${head}</summary>${chips}</details>`
          : `<h3>${head}</h3>${chips}`;
      }
      const cards = list.map(([o, e]) => interaction(o, e));
      return `<h3>${head}</h3>${cards.slice(0, FIRST).join('')}${
        cards.length > FIRST
          ? `<details><summary>Show more ${nf(cards.length - FIRST)}</summary>${cards.slice(FIRST).join('')}</details>`
          : ''
      }`;
    })
    .join('')}</section>`;
};
// opens the full text and scrolls to the passage
const bare = s => s.replace(/[\s`*_#>|[\]()-]/g, '');
const openAt = async q => {
  await openDoc(q.from);
  const probe = bare(q.text).slice(0, 40),
    at = [...$('db').querySelectorAll('p, li, h4, pre')].find(el => bare(el.textContent).includes(probe));
  if (!at) return;
  at.classList.add('here');
  const box = $('db'),
    text = at.textContent,
    line = text.slice(0, Math.max(0, text.indexOf(q.text.split('\n')[0]))).split('\n').length - 1,
    within = at.tagName === 'PRE' ? (line / text.split('\n').length) * at.offsetHeight : 0;
  box.scrollTop += at.getBoundingClientRect().top - box.getBoundingClientRect().top + within - 60;
};
