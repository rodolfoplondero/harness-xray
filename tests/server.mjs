// Without a browser: the direction of the pulses and the defenses of the local server: Host, Origin, token, file version and read-only mode
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { DIST, fakeHome, finish, ok, startServer } from './helpers.mjs';

const home = fakeHome();
// names that version 1.1 used: the saved profile and the trash move to the new names
mkdirSync(home + '/.claude-lixeira/old', { recursive: true });
writeFileSync(home + '/.claude-perfis.json', '{"perfis": []}');
const { request, local, auth } = await startServer(home, 4791);
ok(
  'old trash and profiles are renamed',
  existsSync(home + '/.claude-trash/old') &&
    existsSync(home + '/.claude-profiles.json') &&
    !existsSync(home + '/.claude-lixeira') &&
    !existsSync(home + '/.claude-perfis.json'),
);
const status = async (...args) => (await request(...args))[0];
const skill = '~/.claude/skills/main-skill/SKILL.md';
const file = path => '/file?path=' + encodeURIComponent(path);
const json = JSON.stringify;

ok('outside Host gets 403', (await status('GET', '/harness.json', { Host: 'evil.example' })) === 403);
ok('reading a file without a token gets 403', (await status('GET', file(skill), local)) === 403);
for (const path of ['/save', '/delete', '/move', '/restore', '/plugins', '/profiles', '/seen', '/repo']) {
  ok(`POST ${path} without a token gets 403`, (await status('POST', path, local, '{}')) === 403);
  const foreign = { ...auth, Origin: 'https://evil.example' };
  ok(`POST ${path} from another origin gets 403`, (await status('POST', path, foreign, '{}')) === 403);
}
ok('a file outside the map gets 404', (await status('GET', file('/etc/passwd'), auth)) === 404);
ok(
  'going up folders does not escape the map',
  (await status('GET', file('~/.claude/../.ssh/id_rsa'), auth)) === 404,
);
ok(
  '.claude.json is not writable',
  (await status('POST', '/save', auth, json({ path: '~/.claude.json', sha: '', text: '{}' }))) === 403,
);
ok(
  'an old version gets 409',
  (await status('POST', '/save', auth, json({ path: skill, sha: 'x', text: 'a' }))) === 409,
);
for (const repo of ['../x', 'https://example.dev/a/b', '--serve/x', 'a/b;id'])
  ok(
    `an invalid repository gets 400: ${repo}`,
    (await status('POST', '/repo', auth, json({ repo }))) === 400,
  );
ok('an invalid body gets 400', (await status('POST', '/save', auth, '[1]')) === 400);
ok('no CORS', !/access-control/i.test(readFileSync(DIST + 'scan_harness.py', 'utf8')));

const readonly = await startServer(home, 4792, { options: ['--read-only'] });
const { sha } = JSON.parse((await readonly.request('GET', file(skill), readonly.auth))[1]);
const refused = await readonly.request('POST', '/delete', readonly.auth, json({ path: skill, sha }));
ok('read-only does not delete', refused[0] === 403 && existsSync(home + '/.claude/skills/main-skill'));
const plugins = await readonly.request('POST', '/plugins', readonly.auth, json({ set: { 'inst@m': false } }));
ok('read-only does not turn a plugin off', plugins[0] === 403);
// every connection has one direction: from the caller to the called, or from the one that acts to the one that receives
const course = runInNewContext(
  readFileSync(new URL('../src/js/02-pulse.js', import.meta.url), 'utf8') + ';course',
);
const path = (kind, a, b) =>
  course({ kind, a: { type: a }, b: { type: b } })
    .map(n => n.type)
    .join(' > ');
ok('pulse: a skill calls an MCP', path('references', 'skill', 'mcp') === 'skill > mcp');
ok('pulse: the model calls a tool', path('core', 'core', 'tool') === 'core > tool');
ok('pulse: a tool calls a hook', path('triggers', 'hook', 'tool') === 'tool > hook');
ok('pulse: memory reaches the model', path('core', 'core', 'memory') === 'memory > core');
ok('pulse: a permission governs a tool', path('governs', 'permission', 'tool') === 'permission > tool');
ok('pulse: a setting declares a hook', path('declares', 'config', 'hook') === 'config > hook');

// icons: the name decides; with no rule, the type
const icons = runInNewContext(
  readFileSync(new URL('../src/js/01-icons.js', import.meta.url), 'utf8') + ';({ ICON, NAMED, iconOf })',
);
const named = (type, name) => icons.iconOf({ type, name });
ok('icon: Gmail', named('mcp', 'Gmail') === 'mail');
ok('icon: a reviewer shows the subject', named('agent', 'superpowers:task-reviewer') === 'check');
ok('icon: review skill', named('skill', 'code-review') === 'eye');
ok('icon: "driven" is not Drive', named('skill', 'subagent-driven-development') === 'code');
ok('icon: with no rule, the type', named('agent', 'zzz') === 'agent' && named('plugin', 'zzz') === 'plugin');
ok(
  'icon: every rule has a drawing',
  icons.NAMED.every(([, name]) => icons.ICON[name]),
);
// sheet: each sentence of the description goes to the right part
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
ok('sheet: what it does', coach.does.join() === 'Coaches a team, e.g. Ops.', coach);
ok('sheet: when it applies', coach.when.join() === 'Use when a plan is late.', coach);
ok('sheet: when it does not', coach.not.join() === 'Do NOT use for audits.', coach);
ok(
  'sheet: when_to_use counts',
  !silent(described('Coaches a team.', { front: '---\nwhen_to_use: When a plan is late\n---' })),
);
const notes = roles(described('Escreve notas. Use quando pedirem. Não use para código.'));
ok(
  'sheet: also reads a description in Portuguese',
  notes.when.join() === 'Use quando pedirem.' && notes.not.join() === 'Não use para código.',
  notes,
);
ok('sheet: points out a piece that does not say when', silent(described('Coaches a team.')));
ok('sheet: asks nothing of a piece only you call', !silent(described('Coaches a team.', { manual: true })));

// cards: neighboring areas, from the most linked to the least
const nearby = runInNewContext(
  readFileSync(new URL('../src/js/01-graph.js', import.meta.url), 'utf8').match(/const connects = .*/)[0] +
    readFileSync(new URL('../src/js/14-board.js', import.meta.url), 'utf8').match(
      /const nearby = [^]*?\n};/,
    )[0] +
    'nearby',
);
const [planner, connector, helper] = ['frontal', 'parietal', 'occipital'].map(lobe => ({ lobe, links: [] }));
const join = (a, b) => [a, b].forEach(n => n.links.push({ a, b, weight: 1 }));
join(planner, helper);
join(planner, connector);
join(connector, planner);
join(planner, { lobe: 'frontal', links: [] });
join(planner, { lobe: 'brainstem', links: [], off: true });
ok(
  'cards: neighbors in both directions, without the area itself or what is disabled',
  JSON.stringify(nearby([planner])) === '[["parietal",2],["occipital",1]]',
  nearby([planner]),
);
// connections: the original passage that creates the link
const links = runInNewContext(
  'const SHEET = /^(skill|agent|command)$/;' +
    readFileSync(new URL('../src/js/04-links.js', import.meta.url), 'utf8') +
    ';({ quotes, proof })',
);
const doc = { type: 'skill', name: 'plan', front: '', description: '' };
const asks = (body, type, name) => links.quotes({ ...doc, body }, { type, name, plain: name });
const [step] = asks('# Plan\n\n## Finish\n\n1. Read it.\n2. Use ops:ship-it now.\n', 'skill', 'ops:ship-it');
ok(
  'passage: whole item, with the heading above',
  step.text === '2. Use ops:ship-it now.' && step.title === 'Finish',
  step,
);
ok(
  'passage: the paragraph comes out whole',
  asks('One\ntwo `Bash`\nthree', 'tool', 'Bash')[0].text === 'One\ntwo `Bash`\nthree',
);
ok(
  'passage: a name inside another does not count',
  !asks('Use ship-it-fast.', 'skill', 'ops:ship-it').length,
);
ok('passage: a common name needs the prefix', !asks('A quick look.', 'skill', 'ops:quick').length);
const guard = {
  type: 'hook',
  name: 'PreToolUse',
  body: '### ops, matcher: Read|Edit (timeout 5s)\n```\ncheck.sh\n```\n\n### ops, matcher: Bash\n```\nbash.sh\n```',
};
const fires = links.proof({ kind: 'triggers', a: guard, b: { type: 'tool', plain: 'Edit' } });
ok(
  "passage: a hook shows only that tool's command",
  fires.length === 1 && fires[0].text === 'check.sh',
  fires,
);
finish();
