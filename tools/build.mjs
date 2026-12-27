// Builds plugin/skills/harness-xray/en and plugin/skills/harness-xray/pt from src/. The source is in English; i18n/pt.json holds the Portuguese translation.
// Usage: node tools/build.mjs [--check]   (--check fails if plugin/ is out of date or a translation is missing)
import { parse } from 'acorn';
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const read = path => readFileSync(root + path, 'utf8').replaceAll('\r\n', '\n');
const check = process.argv.includes('--check');
const pt = JSON.parse(read('i18n/pt.json'));
const missing = new Set();
const unused = new Set(Object.keys(pt));

// Interface text has two words in a row or starts with a capital letter. What only looks like it goes in "keep".
const isText = text => /[A-Za-z]{2,} [a-z]|^\W*[A-Z][a-z]{2,}/.test(text);
// The words in "keep" are also code, such as "user" and "Read": they are only translated in HTML, pl() and T()
const keep = new Set(JSON.parse(read('i18n/keep.json')));

// T('All', 'scope') looks up "All|scope", for words that need more than one translation
const translate = (text, shown = false, context = '') => {
  const [, before, core, after] = text.match(/^(\s*)([\s\S]*?)(\s*)$/);
  if (keep.has(core) && !shown) return text;
  const key = context ? `${core}|${context}` : core;
  if (!Object.hasOwn(pt, key)) {
    if (shown || isText(core)) missing.add(key);
    return text;
  }
  unused.delete(key);
  return before + pt[key] + after;
};

// In HTML, only the text between tags and the attributes a person reads or hears
const translateHtml = html =>
  /[<>]/.test(html)
    ? html.replace(
        /(?<=^|>)[^<>]+(?=<|$)|(?<=(?:alt|aria-label|content|placeholder|title)=")[^"<>]+(?=")/g,
        text => translate(text, keep.has(text.trim()) && Object.hasOwn(pt, text.trim())),
      )
    : translate(html);

// Changes only the content of strings and templates, at the positions the parser gives
const translateScript = code => {
  const edits = [];
  const visit = node => {
    if (Array.isArray(node)) return node.forEach(visit);
    if (!node || typeof node !== 'object') return;
    if (node.type === 'CallExpression' && node.callee.name === 'T') {
      const [text, context] = node.arguments;
      edits.push([text.start, text.end, JSON.stringify(translate(text.value, true, context?.value))]);
      return;
    }
    if (node.type === 'CallExpression' && node.callee.name === 'pl')
      for (const { value, start, end } of node.arguments.slice(1))
        if (keep.has(value)) edits.push([start, end, JSON.stringify(translate(value, true))]);
    if (node.type === 'Literal' && typeof node.value === 'string') {
      const text = translateHtml(node.value);
      if (text !== node.value) edits.push([node.start, node.end, JSON.stringify(text)]);
    }
    if (node.type === 'TemplateElement') {
      const text = translateHtml(node.value.raw);
      if (text !== node.value.raw) edits.push([node.start, node.end, text]);
    }
    Object.values(node).forEach(visit);
  };
  visit(parse(code, { ecmaVersion: 'latest' }));
  for (const [start, end, text] of edits.sort((a, b) => b[0] - a[0]))
    code = code.slice(0, start) + text + code.slice(end);
  return code;
};

const translatePage = html => translateHtml(html.replace('lang="en"', 'lang="pt-BR"'));

const parts = read('src/js/order.txt').trim().split('\n');
if (parts.length !== readdirSync(root + 'src/js').filter(name => name.endsWith('.js')).length)
  throw new Error('src/js/order.txt does not list every file.');
const script = parts.map(name => read(`src/js/${name}`)).join('\n');
const template = read('src/page.html');
const style = tag => `<style>\n${tag}</style>`;
const assemble = (page, code) =>
  page
    .replace('<!-- css -->', () => style(read('src/style.css')))
    .replace('<!-- fonts -->', () => style(read('src/fonts.css')))
    .replace('<!-- js -->', () => `<script>\n{\n${code}}\n</script>`);

const scanner = read('src/scan_harness.py');
const python = process.platform === 'win32' ? 'python' : 'python3';
const literals = JSON.parse(
  execFileSync(python, [root + 'tools/literals.py', root + 'src/scan_harness.py'], { encoding: 'utf8' }),
);
const lines = scanner.split('\n');
for (const { line, column, endLine, endColumn, text, marked, context } of literals.reverse()) {
  const cut = (row, bytes) => Buffer.from(lines[row]).subarray(0, bytes).toString().length;
  const head = lines[line].slice(0, cut(line, column));
  const tail = lines[endLine].slice(cut(endLine, endColumn));
  lines.splice(line, endLine - line + 1, ...(head + translate(text, marked, context) + tail).split('\n'));
}

const files = {
  'plugin/skills/harness-xray/en/harness-xray.html': assemble(template, script),
  'plugin/skills/harness-xray/en/scan_harness.py': scanner,
  'plugin/skills/harness-xray/pt/harness-xray.html': assemble(
    translatePage(template),
    translateScript(script),
  ),
  'plugin/skills/harness-xray/pt/scan_harness.py': lines.join('\n'),
};

const target = process.argv.indexOf('--script'); // writes only the assembled script, for the linter
if (target > 0) {
  mkdirSync(root + 'build', { recursive: true });
  writeFileSync(root + process.argv[target + 1], `{\n${script}}\n`);
} else if (process.argv.includes('--list')) console.log(JSON.stringify([...missing], null, 1));
else {
  for (const text of missing) console.error('missing translation:', text);
  for (const text of unused) console.error('unused translation:', text);
  let stale = false;
  for (const [path, text] of Object.entries(files)) {
    if (!check) {
      mkdirSync(root + path.replace(/\/[^/]+$/, ''), { recursive: true });
      writeFileSync(root + path, text);
    } else if (read(path) !== text) {
      stale = true;
      console.error('out of date:', path);
    }
  }
  if (missing.size || unused.size || stale) process.exitCode = 1;
}
