// Monta plugin/skills/harness-xray/pt e plugin/skills/harness-xray/en a partir de src/. O código-fonte é em português; i18n/en.json traz a tradução.
// Uso: node tools/build.mjs [--check]   (--check falha se plugin/ estiver desatualizado ou faltar tradução)
import { parse } from 'acorn';
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const read = path => readFileSync(root + path, 'utf8').replaceAll('\r\n', '\n');
const check = process.argv.includes('--check');
const en = JSON.parse(read('i18n/en.json'));
const missing = new Set();
const unused = new Set(Object.keys(en));

// Texto de interface: tem acento, duas palavras seguidas ou começa com maiúscula. O que não for texto entra em "keep".
const keep = new Set(JSON.parse(read('i18n/keep.json')));
const isText = text => /[à-ÿÀ-ß]|[A-Za-z]{2,} [a-z]|^\W*[A-Z][a-z]{2,}/.test(text) && !keep.has(text);

const extra = new Set(JSON.parse(read('i18n/words.json'))); // palavras soltas que a regra acima não reconhece
const translate = text => {
  const [, before, core, after] = text.match(/^(\s*)([\s\S]*?)(\s*)$/);
  if (!isText(core) && !extra.has(core)) return text;
  unused.delete(core);
  if (!Object.hasOwn(en, core)) missing.add(core);
  return before + (en[core] ?? core) + after;
};

// Em HTML, só o texto entre tags e os atributos que a pessoa lê ou ouve
const translateHtml = html =>
  /[<>]/.test(html)
    ? html.replace(
        /(?<=^|>)[^<>]+(?=<|$)|(?<=(?:alt|aria-label|content|placeholder|title)=")[^"<>]+(?=")/g,
        translate,
      )
    : translate(html);

// Troca só o conteúdo de strings e templates, nas posições que o parser aponta
const translateScript = code => {
  const edits = [];
  const visit = node => {
    if (Array.isArray(node)) return node.forEach(visit);
    if (!node || typeof node !== 'object') return;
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

const translatePage = html => translateHtml(html.replace('lang="pt-BR"', 'lang="en"'));

const parts = read('src/js/order.txt').trim().split('\n');
if (parts.length !== readdirSync(root + 'src/js').filter(name => name.endsWith('.js')).length)
  throw new Error('src/js/order.txt não lista todos os arquivos.');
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
for (const { line, column, endLine, endColumn, text } of literals.reverse()) {
  const cut = (row, bytes) => Buffer.from(lines[row]).subarray(0, bytes).toString().length;
  const head = lines[line].slice(0, cut(line, column));
  const tail = lines[endLine].slice(cut(endLine, endColumn));
  lines.splice(line, endLine - line + 1, ...(head + translate(text) + tail).split('\n'));
}

const files = {
  'plugin/skills/harness-xray/pt/harness-xray.html': assemble(template, script),
  'plugin/skills/harness-xray/pt/scan_harness.py': scanner,
  'plugin/skills/harness-xray/en/harness-xray.html': assemble(
    translatePage(template),
    translateScript(script),
  ),
  'plugin/skills/harness-xray/en/scan_harness.py': lines.join('\n'),
};

const target = process.argv.indexOf('--script'); // grava só o script montado, para o lint
if (target > 0) {
  mkdirSync(root + 'build', { recursive: true });
  writeFileSync(root + process.argv[target + 1], `{\n${script}}\n`);
} else if (process.argv.includes('--list')) console.log(JSON.stringify([...missing], null, 1));
else {
  for (const text of missing) console.error('sem tradução:', text);
  for (const text of unused) console.error('tradução sem uso:', text);
  let stale = false;
  for (const [path, text] of Object.entries(files)) {
    if (!check) {
      mkdirSync(root + path.replace(/\/[^/]+$/, ''), { recursive: true });
      writeFileSync(root + path, text);
    } else if (read(path) !== text) {
      stale = true;
      console.error('desatualizado:', path);
    }
  }
  if (missing.size || unused.size || stale) process.exitCode = 1;
}
