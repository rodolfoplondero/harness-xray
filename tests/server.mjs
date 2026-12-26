// Sem navegador: o sentido dos pulsos e as defesas do servidor local: Host, Origin, token, versão do arquivo e modo somente leitura
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { DIST, fakeHome, finish, ok, startServer } from './helpers.mjs';

const home = fakeHome();
// nomes que a versão 1.1 usava: o perfil salvo e a lixeira passam para os nomes novos
mkdirSync(home + '/.claude-lixeira/antiga', { recursive: true });
writeFileSync(home + '/.claude-perfis.json', '{"perfis": []}');
const { request, local, auth } = await startServer(home, 4791);
ok(
  'lixeira e perfis antigos mudam de nome',
  existsSync(home + '/.claude-trash/antiga') &&
    existsSync(home + '/.claude-profiles.json') &&
    !existsSync(home + '/.claude-lixeira') &&
    !existsSync(home + '/.claude-perfis.json'),
);
const status = async (...args) => (await request(...args))[0];
const skill = '~/.claude/skills/minha-skill/SKILL.md';
const file = path => '/file?path=' + encodeURIComponent(path);
const json = JSON.stringify;

ok('Host externo recebe 403', (await status('GET', '/harness.json', { Host: 'evil.example' })) === 403);
ok('ler arquivo sem token recebe 403', (await status('GET', file(skill), local)) === 403);
for (const path of ['/save', '/delete', '/move', '/restore', '/plugins', '/profiles', '/seen', '/repo']) {
  ok(`POST ${path} sem token recebe 403`, (await status('POST', path, local, '{}')) === 403);
  const foreign = { ...auth, Origin: 'https://evil.example' };
  ok(`POST ${path} de outra origem recebe 403`, (await status('POST', path, foreign, '{}')) === 403);
}
ok('arquivo fora do mapa recebe 404', (await status('GET', file('/etc/passwd'), auth)) === 404);
ok('subir pastas não escapa do mapa', (await status('GET', file('~/.claude/../.ssh/id_rsa'), auth)) === 404);
ok(
  '.claude.json não é gravável',
  (await status('POST', '/save', auth, json({ path: '~/.claude.json', sha: '', text: '{}' }))) === 403,
);
ok(
  'versão velha recebe 409',
  (await status('POST', '/save', auth, json({ path: skill, sha: 'x', text: 'a' }))) === 409,
);
for (const repo of ['../x', 'https://exemplo.dev/a/b', '--serve/x', 'a/b;id'])
  ok(
    `repositório inválido recebe 400: ${repo}`,
    (await status('POST', '/repo', auth, json({ repo }))) === 400,
  );
ok('corpo inválido recebe 400', (await status('POST', '/save', auth, '[1]')) === 400);
ok('sem CORS', !/access-control/i.test(readFileSync(DIST + 'scan_harness.py', 'utf8')));

const readonly = await startServer(home, 4792, { options: ['--read-only'] });
const { sha } = JSON.parse((await readonly.request('GET', file(skill), readonly.auth))[1]);
const refused = await readonly.request('POST', '/delete', readonly.auth, json({ path: skill, sha }));
ok('somente leitura não exclui', refused[0] === 403 && existsSync(home + '/.claude/skills/minha-skill'));
const plugins = await readonly.request('POST', '/plugins', readonly.auth, json({ set: { 'inst@m': false } }));
ok('somente leitura não desliga plugin', plugins[0] === 403);
// toda conexão tem um sentido: de quem chama para quem é chamado, ou de quem age para quem recebe
const course = runInNewContext(
  readFileSync(new URL('../src/js/02-pulse.js', import.meta.url), 'utf8') + ';course',
);
const path = (kind, a, b) =>
  course({ kind, a: { type: a }, b: { type: b } })
    .map(n => n.type)
    .join(' > ');
ok('pulso: skill chama MCP', path('references', 'skill', 'mcp') === 'skill > mcp');
ok('pulso: modelo chama tool', path('core', 'core', 'tool') === 'core > tool');
ok('pulso: tool chama hook', path('triggers', 'hook', 'tool') === 'tool > hook');
ok('pulso: memória chega ao modelo', path('core', 'core', 'memory') === 'memory > core');
ok('pulso: permissão regula tool', path('governs', 'permission', 'tool') === 'permission > tool');
ok('pulso: configuração declara hook', path('declares', 'config', 'hook') === 'config > hook');

// ícones: o nome decide; sem regra, vale o tipo
const icons = runInNewContext(
  readFileSync(new URL('../src/js/01-icons.js', import.meta.url), 'utf8') + ';({ ICON, NAMED, iconOf })',
);
const named = (type, name) => icons.iconOf({ type, name });
ok('ícone: Gmail', named('mcp', 'Gmail') === 'mail');
ok('ícone: revisor mostra o assunto', named('agent', 'superpowers:task-reviewer') === 'check');
ok('ícone: skill de revisão', named('skill', 'code-review') === 'eye');
ok('ícone: "driven" não é Drive', named('skill', 'subagent-driven-development') === 'code');
ok('ícone: sem regra, vale o tipo', named('agent', 'zzz') === 'agent' && named('plugin', 'zzz') === 'plugin');
ok(
  'ícone: toda regra tem desenho',
  icons.NAMED.every(([, name]) => icons.ICON[name]),
);
// ficha: cada frase da descrição vai para a parte certa
const { roles, silent } = runInNewContext(
  readFileSync(new URL('../src/js/04-sheet.js', import.meta.url), 'utf8') + ';({ roles, silent })',
);
const described = (description, more) => ({
  type: 'skill',
  description,
  front: '',
  note: '',
  vis: '',
  ...more,
});
const coach = roles(described('Coaches a team, e.g. Ops. Use when a plan is late. Do NOT use for audits.'));
ok('ficha: o que faz', coach.does.join() === 'Coaches a team, e.g. Ops.', coach);
ok('ficha: quando entra', coach.when.join() === 'Use when a plan is late.', coach);
ok('ficha: quando não entra', coach.not.join() === 'Do NOT use for audits.', coach);
ok(
  'ficha: when_to_use conta',
  !silent(described('Coaches a team.', { front: '---\nwhen_to_use: When a plan is late\n---' })),
);
ok('ficha: aponta quem não diz quando', silent(described('Coaches a team.')));
ok('ficha: não cobra peça só sua', !silent(described('Coaches a team.', { manual: true })));

// cartões: áreas vizinhas, da mais ligada para a menos
const nearby = runInNewContext(
  readFileSync(new URL('../src/js/14-board.js', import.meta.url), 'utf8').match(
    /const nearby = [^]*?\n};/,
  )[0] + 'nearby',
);
const [planner, connector, helper] = ['frontal', 'parietal', 'occipital'].map(lobe => ({ lobe, links: [] }));
const join = (a, b) => [a, b].forEach(n => n.links.push({ a, b, weight: 1 }));
join(planner, helper);
join(planner, connector);
join(connector, planner);
join(planner, { lobe: 'frontal', links: [] });
ok(
  'cartões: vizinhas nos dois sentidos, sem a própria área',
  JSON.stringify(nearby([planner])) === '[["parietal",2],["occipital",1]]',
  nearby([planner]),
);
// conexões: o trecho original que cria a ligação
const links = runInNewContext(
  'const SHEET = /^(skill|agent|command)$/;' +
    readFileSync(new URL('../src/js/04-links.js', import.meta.url), 'utf8') +
    ';({ quotes, proof })',
);
const doc = { type: 'skill', name: 'plan', front: '', description: '' };
const asks = (body, type, name) => links.quotes({ ...doc, body }, { type, name, plain: name });
const [step] = asks('# Plan\n\n## Finish\n\n1. Read it.\n2. Use ops:ship-it now.\n', 'skill', 'ops:ship-it');
ok(
  'trecho: item inteiro, com o título acima',
  step.text === '2. Use ops:ship-it now.' && step.title === 'Finish',
  step,
);
ok(
  'trecho: parágrafo sai na íntegra',
  asks('One\ntwo `Bash`\nthree', 'tool', 'Bash')[0].text === 'One\ntwo `Bash`\nthree',
);
ok('trecho: nome dentro de outro não conta', !asks('Use ship-it-fast.', 'skill', 'ops:ship-it').length);
ok('trecho: nome comum exige o prefixo', !asks('A quick look.', 'skill', 'ops:quick').length);
const guard = {
  type: 'hook',
  name: 'PreToolUse',
  body: '### ops, matcher: Read|Edit (timeout 5s)\n```\ncheck.sh\n```\n\n### ops, matcher: Bash\n```\nbash.sh\n```',
};
const fires = links.proof({ kind: 'triggers', a: guard, b: { type: 'tool', plain: 'Edit' } });
ok(
  'trecho: hook mostra só o comando daquela tool',
  fires.length === 1 && fires[0].text === 'check.sh',
  fires,
);
finish();
