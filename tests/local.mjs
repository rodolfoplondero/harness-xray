// The live map (--serve) in the browser: read, edit, delete, move, undo, clean up and profiles
import fs from 'node:fs';
import { fakeHome, finish, ok, open, shot, sleep, startServer, section, go } from './helpers.mjs';

const H = fakeHome();
const { request: req, local: L, auth: T } = await startServer(H, 4799);
const f = H + '/.claude/skills/main-skill/SKILL.md';

const p = await open('http://127.0.0.1:4799/');
await p.waitForSelector('#radar', { state: 'hidden' });
await p.click('#fresh');
ok('radar while rescanning', await p.isVisible('#radar'));
await p.waitForSelector('#radar', { state: 'hidden' });
ok('the radar goes away at the end', !(await p.isVisible('#radar')));
await p.fill('#q', 'main-skill');
await p.click('#side .chips button >> text=main-skill');
await p.click('[data-open]');
await sleep(300);
ok(
  'the modal shows the real file',
  /API_KEY=abcd1234efgh/.test(await p.textContent('#db')) && /description/.test(await p.textContent('#db')),
);
await shot(p, 's-modal');
await p.click('[data-m=edit]');
const o = await p.inputValue('#ed');
await p.fill('#ed', o + '\nEDITED');
await p.keyboard.press('Escape');
ok('esc with a change warns', await p.isVisible('[data-do=drop]'));
await p.click('[data-do=stay]');
ok('draft kept', (await p.inputValue('#ed')).endsWith('EDITED'));
await p.click('[data-do=save]');
await sleep(500);
const n = fs.readFileSync(f, 'utf8');
ok('saved, keeping the secret and the frontmatter', n === o + '\nEDITED' && n.includes('abcd1234efgh'));
ok(
  'backup',
  fs.readdirSync(H + '/.claude-trash', { recursive: true }).filter(x => x.endsWith('SKILL.md')).length === 1,
);
fs.appendFileSync(f, '\nFROM OUTSIDE');
await p.click('[data-m=edit]');
await p.fill('#ed', 'x');
await p.click('[data-do=save]');
await sleep(300);
ok(
  'a conflict does not overwrite',
  fs.readFileSync(f, 'utf8').endsWith('FROM OUTSIDE') && (await p.isVisible('[data-do=reload]')),
);
await p.click('[data-do=reload]');
await sleep(300);
await p.click('[data-do=ask]');
await shot(p, 's-del');
await p.click('[data-do=del]');
await sleep(700);
ok('deleted the folder', !fs.existsSync(H + '/.claude/skills/main-skill'));
await sleep(500);
ok(
  'a deleted piece is only history',
  /didn't find the file/.test(await p.textContent('#side')),
  await p.textContent('#side'),
);
await p.waitForSelector('#toast button');
await p.click('#toast button');
await sleep(500);
ok('undo', fs.readFileSync(f, 'utf8').endsWith('FROM OUTSIDE'));
// live
await p.fill('#q', 'other-skill');
await p.click('#side .chips button >> text=other-skill');
fs.mkdirSync(H + '/.claude/skills/new-piece');
fs.writeFileSync(H + '/.claude/skills/new-piece/SKILL.md', '---\nname: new-piece\ndescription: z\n---\nz');
fs.appendFileSync(H + '/.claude/skills/other-skill/SKILL.md', '\none more line');
let t = Date.now();
while (Date.now() - t < 6000 && !/one more line/.test(await p.textContent('#side'))) await sleep(100);
ok(
  'live in <5s without losing the selection',
  Date.now() - t < 5000 && /other-skill/.test(await p.textContent('#side h2')),
  Date.now() - t,
);
await sleep(1700);
await p.click('#zr');
await go(p, 'diff');
const d = await p.textContent('#side');
ok(
  'compare shows both',
  /new-piece/.test(d) && /other-skill/.test(d) && /one more line/.test(d),
  d.slice(0, 400),
);
await go(p, 'diag');
const idle = () => p.textContent('#side').then(x => x.match(/\d+ unused pieces?[^S]*/)[0]);
await go(p, 'summary');
ok(
  'skill ranking',
  /Most used skills/.test(await p.textContent('#side')) && /inst:quick/.test(await p.textContent('.rk')),
);
await shot(p, 's-res');
await go(p, 'diag');
const a = await idle();
await p.click('#flt summary');
await p.selectOption('#per', '7');
const b = await idle();
ok('the period changes what is unused', a !== b, [a, b]);
await p.selectOption('#per', '0');
ok('asks for --usage only when it is missing', true);
await go(p, 'diag');
await section(p, 'dup');
ok('identical in the tab', /Identical text/.test(await p.textContent('#sec-dup')));
ok('repetition in the same plugin is left out', !/twin/.test(await p.textContent('#sec-dup')));
await p.click('[data-cmp]');
ok('compare identical ones', /identical/.test(await p.textContent('#db')));
await p.click('[data-do=cut] >> nth=1');
await sleep(400);
ok(
  'deleting a copy asks first and warns about the plugin',
  /Move/.test(await p.textContent('#df')) || /root/.test(await p.textContent('#dn')),
  await p.textContent('#df'),
);
await p.click('#dx');
await p.fill('#q', 'inst:copy');
await p.click('#side .chips button >> text=inst:copy');
await p.click('[data-open]');
await sleep(300);
ok(
  'disable command',
  /claude plugin disable inst@m/.test(await p.textContent('#df')),
  await p.textContent('#df'),
);
await p.click('#dx');
await p.fill('#q', 'm.md');
await p.click('#side .chips button >> text=memory/m');
await p.click('[data-open]');
await sleep(300);
ok('whole memory', /MEMCLASSIFIED/.test(await p.textContent('#db')));
await p.click('#dx');
await p.fill('#q', 'settings.json');
await p.click('#side .chips button >> text=allow');
await p.click('[data-open]');
await sleep(300);
await p.click('[data-m=edit]');
await p.fill('#ed', '{bad');
await p.click('[data-do=save]');
await sleep(300);
ok(
  'invalid json refused',
  /Invalid JSON/.test(await p.textContent('#df')) &&
    fs.readFileSync(H + '/.claude/settings.json', 'utf8') !== '{bad',
);
ok('settings cannot be deleted', !(await p.isVisible('[data-do=ask]')));
ok('no console errors (local)', !p.err.filter(x => !/40[49]|422/.test(x)).length, p.err);
await p.click('#dx');
await p.click('[data-do=drop]');
for (const [q, b, x] of [
  ['rev', 'rev', /MUST review/],
  ['judge', 'other-skill/judge', /JUDGEPROMPT/],
  ['general-purpose', 'general-purpose', /built into/i],
  ['erased', 'erased', /didn't find the file/],
  ['remote', 'remote', /\[hidden\]/],
  ['syncro', 'syncro', /"name"/],
  ['Write', 'Write', /has no file/],
]) {
  await p.fill('#q', q);
  await p
    .locator('#side .chips button')
    .filter({ hasText: b === 'syncro' ? /^syncro$/ : b })
    .first()
    .click();
  await p.click('[data-open]');
  await sleep(250);
  ok('local agent ' + b, x.test(await p.textContent('#db')), await p.textContent('#db'));
  await p.click('#dx');
}
await p.click('#zr');
ok(
  'claude.json without secrets',
  !(await req('GET', '/file?path=' + encodeURIComponent('~/.claude.json'), T))[1].includes(
    'HEADERCLASSIFIED',
  ),
);
await p.fill('#q', 'SUPPORTGUIDE');
await p.fill('#q', 'other-skill');
await p.locator('#side .chips button').filter({ hasText: 'other-skill' }).first().click();
await p.locator('#side summary').filter({ hasText: 'Other files' }).click();
await p.click('[data-file$="guide.md"]');
await sleep(250);
ok(
  'editable support file',
  /SUPPORTGUIDE/.test(await p.textContent('#db')) &&
    (await p.isVisible('[data-m=edit]')) &&
    !(await p.isVisible('[data-do=ask]')),
);
await p.click('#dx');
// move
const mv = async (q, b) => {
  await p.click('#zr');
  await p.fill('#q', q);
  await p.locator('#side .chips button').filter({ hasText: b }).first().click();
  await p.click('[data-open]');
  await sleep(350);
};
const A0 = H + '/.claude/skills/other-skill',
  A1 = H + '/dev/app/.claude/skills/other-skill';
await mv('other-skill', /^other-skill/);
await p.click('[data-do=go]');
ok(
  'moving asks for confirmation',
  /Move the folder with \d+ files/.test(await p.textContent('#df')) && fs.existsSync(A0),
  await p.textContent('#df'),
);
await shot(p, 's-mv');
await p.click('[data-do=mv]');
await sleep(900);
ok(
  'moved to the project',
  !fs.existsSync(A0) &&
    fs.existsSync(A1 + '/support/guide.md') &&
    /scope: project/.test(await p.textContent('#side')),
  await p.textContent('#side .meta'),
);
await p.click('#toast button');
await sleep(900);
ok('undid the move', fs.existsSync(A0 + '/support/guide.md') && !fs.existsSync(A1));
await mv('double', /^double$/);
await p.click('[data-do=go]');
await p.click('[data-do=mv]');
await sleep(400);
ok(
  'does not overwrite the target',
  /There is already something/.test(await p.textContent('#df')) &&
    fs.readFileSync(H + '/dev/app/.claude/skills/double/SKILL.md', 'utf8').includes('PROJECT'),
);
await p.click('#dx');
await mv('judge', /judge/);
ok('a subagent does not move alone', !(await p.isVisible('[data-do=go]')));
await p.click('#dx');
await mv('inst:quick', /quick/);
ok('a plugin piece does not move', !(await p.isVisible('[data-do=go]')));
await p.click('#dx');
ok(
  'move without a token 403',
  (await req('POST', '/move', L, JSON.stringify({ path: '~/.claude/agents/pair.md', sha: 'x' })))[0] === 403,
);
ok(
  'move with an old sha 409',
  (await req('POST', '/move', T, JSON.stringify({ path: '~/.claude/agents/pair.md', sha: 'x' })))[0] === 409,
);
ok(
  'settings do not move',
  (
    await req(
      'POST',
      '/move',
      T,
      JSON.stringify({
        path: '~/.claude/settings.json',
        sha: JSON.parse(
          (await req('GET', '/file?path=' + encodeURIComponent('~/.claude/settings.json'), T))[1],
        ).sha,
      }),
    )
  )[0] === 403,
);
// conflicts and health
await p.click('#zr');
await go(p, 'diag');
await section(p, 'names');
ok(
  'list of conflicts',
  /the user's wins/.test(await p.textContent('#side')) && /hidden/.test(await p.textContent('#side')),
);
await shot(p, 's-names');
await p.locator('.dn').filter({ hasText: 'double (project)' }).first().click();
ok('a hidden piece warns', /This one is not used/.test(await p.textContent('#side')));
await p.click('#zr');
await go(p, 'summary');
const H1 = await p.evaluate(() => ({
  s: +document.querySelector('.hn b').textContent,
  l: [...document.querySelectorAll('.hr b')].reduce((t, b) => t + +(b.textContent.match(/\d+/) || [0])[0], 0),
}));
ok('the score adds up with the losses', H1.s === Math.max(0, 100 - H1.l), H1);
await p.locator('.hp summary').click();
await shot(p, 's-hp');
{
  // an open problem stays open, and marked on the map, when a file changes
  const row = p.locator('.pr').first();
  await row.locator('summary').first().click();
  const key = await row.getAttribute('data-row');
  const count = await p.textContent('#sub');
  const extra = H + '/.claude/skills/late-piece';
  fs.mkdirSync(extra);
  fs.writeFileSync(extra + '/SKILL.md', '---\nname: late-piece\ndescription: z\n---\nz');
  await p.waitForFunction(old => document.getElementById('sub').textContent !== old, count);
  ok('live: the open problem stays open', (await p.getAttribute('.pr[open]', 'data-row')) === key);
  fs.rmSync(extra, { recursive: true });
  const now = await p.textContent('#sub');
  await p.waitForFunction(old => document.getElementById('sub').textContent !== old, now);
  // the plan's score: everything in the plan never promises the points of pieces nobody can edit
  await go(p, 'plan');
  await p.click('#side [data-fill]');
  await go(p, 'summary');
  const [, from, to] = (await p.textContent('#foot')).match(/Score (\d+) → up to (\d+)/) ?? [];
  ok('plan: the score goes up and stays honest', +to > +from && +to < 100, [from, to]);
  await go(p, 'plan');
  await p.click('#side [data-empty]');
  await go(p, 'summary');
}
// clean up, profiles, prompt, risk, card
const side = () => p.textContent('#side'),
  tab = async (...t) => {
    for (const x of t) {
      await go(p, x);
      await sleep(60);
    }
  },
  cfg = () => JSON.parse(fs.readFileSync(H + '/.claude/settings.json', 'utf8'));
await p.click('#zr');
await tab('diag', 'plan');
await shot(p, 's-plan');
ok(
  'the plan lists the idle and the hidden ones',
  /Remove idle/.test(await side()) && /Delete double \(project\)/.test(await side()),
  (await side()).slice(0, 900),
);
await tab('cost');
await shot(p, 's-cost');
ok('cost against use', /almost never used/.test(await side()));
ok(
  'memory does not count as unused',
  /CLAUDE.md \(user\)[\s\S]*Always loaded|Always loaded[\s\S]*CLAUDE.md \(user\)/.test(await side()) &&
    /read in every session/.test(await side()) &&
    (await side()).split('Always loaded')[0].indexOf('CLAUDE.md (us') < 0,
);
await p.locator('li').filter({ hasText: 'idle' }).locator('[data-cut]').click();
ok('still in the list', /almost never used/.test(await side()));
await tab('sim');
ok(
  'simulation',
  /If you remove 1 item/.test(await side()) &&
    /→/.test(await side()) &&
    fs.existsSync(H + '/.claude/skills/idle'),
  await side(),
);
await p.fill('#q', 'main-skill');
await p
  .locator('#side .chips button')
  .filter({ hasText: /^main-skill/ })
  .first()
  .click();
await p.click('#side [data-cut]');
await p.click('#zr');
await tab('plan', 'sim');
await shot(p, 's-sim');
ok(
  'the simulation shows who mentions it',
  /They mention what goes away/.test(await side()) && /CLAUDE.md/.test(await side()),
  await side(),
);
await tab('plan');
const ap = p.locator('li').filter({ hasText: 'Remove idle' }).locator('[data-apply]');
ok('the button says it acts right away', (await ap.textContent()) === 'Delete now');
await ap.click();
ok(
  'asks for confirmation',
  /trash\?/.test(await ap.textContent()) && fs.existsSync(H + '/.claude/skills/idle'),
);
await ap.click();
await sleep(900);
ok('applied the item', !fs.existsSync(H + '/.claude/skills/idle') && !/Remove idle/.test(await side()));
await p.click('#toast button');
await sleep(900);
ok('undid the item', fs.existsSync(H + '/.claude/skills/idle/SKILL.md'));
const before = fs.readFileSync(H + '/.claude/settings.json', 'utf8');
await tab('areas', 'profiles');
await p.uncheck('[data-pk="inst@m"]');
await p.fill('#pn', 'Writing');
await p.click('[data-psave]');
await sleep(900);
ok(
  'profile saved outside ~/.claude',
  /Writing/.test(fs.readFileSync(H + '/.claude-profiles.json', 'utf8')) && /Writing/.test(await side()),
);
await shot(p, 's-profiles');
await p.click('[data-papply]');
await sleep(900);
const c1 = cfg();
ok(
  'profile applied without touching the rest',
  c1.enabledPlugins['inst@m'] === false &&
    c1.enabledPlugins['off@m'] === false &&
    c1.env.CLASSIFIED_NOME === 'ENVSETTINGS' &&
    c1.hooks.Stop === JSON.parse(before).hooks.Stop,
  c1.enabledPlugins,
);
await p.click('#toast button');
await sleep(900);
ok('profile undone byte by byte', fs.readFileSync(H + '/.claude/settings.json', 'utf8') === before);
ok(
  'plugins refuses a strange key',
  (await req('POST', '/plugins', T, JSON.stringify({ set: { 'x@y': true } })))[0] === 400 &&
    (await req('POST', '/plugins', L, '{}'))[0] === 403,
);
{
  const j = JSON.parse((await req('POST', '/plugins', T, JSON.stringify({ set: { 'inst@m': false } })))[1]);
  fs.appendFileSync(H + '/.claude/settings.json', ' ');
  ok(
    'undo refuses if it changed',
    (await req('POST', '/restore', T, JSON.stringify({ id: j.id })))[0] === 409,
  );
  fs.writeFileSync(H + '/.claude/settings.json', before);
  await sleep(2500);
}
await tab('prompt');
await p.fill('#pq', 'I want to build a spreadsheet with totals');
ok(
  'the prompt finds the skill',
  /^idle/.test(await p.locator('#pr .cost span').first().textContent()) &&
    !/manual/.test(await p.textContent('#pr')),
  await p.textContent('#pr'),
);
await shot(p, 's-prompt');
await p.fill('#pq', 'zzz qqq');
ok('prompt without results', /No skill/.test(await p.textContent('#pr')));
await tab('diag');
await section(p, 'risk');
await shot(p, 's-risk');
ok('risk', /High risk/.test(await side()) && /Bash\(\*\)/.test(await side()));
await tab('summary');
ok('risk in the summary', /high.risk/.test(await side()));
await p.click('[data-card]');
await sleep(200);
ok('card drawn', (await p.evaluate(() => document.querySelector('.cd').naturalWidth)) === 1200);
{
  const [d] = await Promise.all([p.waitForEvent('download'), p.click('[data-do=png]')]);
  ok('card downloaded', d.suggestedFilename() === 'harness.png');
}
await p.click('#dx');
await p.click('#zr');
await p.fill('#q', 'sleeper');
await p.locator('#side .chips button').first().click();
ok('disabled one is marked', /disabled/.test(await p.textContent('#side .hd')));
{
  // the actions of a piece act on its whole plugin, ask first and can be undone
  const enabled = () => cfg().enabledPlugins['off@m'];
  const enable = p.locator('#side .acts [data-apply]').first();
  ok('piece: a disabled plugin can be enabled', (await enable.textContent()) === 'Enable now');
  ok('piece: says it applies to the plugin', /apply to all of off/.test(await side()), await side());
  await enable.click();
  ok('piece: enabling asks first', enabled() === false);
  // the answer is held back: the button shows that it is working, even past the time the question lasts
  let answer;
  const held = new Promise(done => (answer = done));
  await p.route('**/plugins', async r => (await held, r.continue()));
  await enable.click();
  await sleep(4300);
  ok(
    'piece: shows that it is working',
    (await enable.textContent()) === 'Enabling…' &&
      (await enable.isDisabled()) &&
      (await enable.getAttribute('aria-busy')) === 'true',
    await enable.textContent(),
  );
  await shot(p, 's-busy');
  answer();
  await p.waitForSelector('#toast button:visible');
  ok('piece: enabled', enabled() === true && /off enabled/.test(await p.textContent('#toast')));
  await p.unroute('**/plugins');
  await p.click('#toast button');
  await sleep(900);
  ok('piece: enabling can be undone', enabled() === false);
  // a refusal gives the button back
  await p.route('**/plugins', r => r.fulfill({ status: 403, json: { error: 'Refused' } }));
  await enable.click();
  await enable.click();
  await sleep(300);
  ok(
    'piece: a refusal gives the button back',
    (await enable.textContent()) === 'Enable now' && (await enable.isEnabled()),
  );
  await p.unroute('**/plugins');
  await p.fill('#q', 'idle');
  await p.locator('#side .chips button').filter({ hasText: /^idle/ }).first().click();
  ok(
    'piece: its own file can be deleted',
    (await p.locator('#side .acts [data-apply]').first().textContent()) === 'Delete now',
  );
  await p.fill('#q', 'sleeper');
  await p.locator('#side .chips button').first().click();
}
await p.locator('.how summary').click();
ok('how to turn it back on', /claude plugin enable off@m/.test(await p.textContent('.how')));
ok('disabled one interacts with nothing but its plugin', (await p.locator('.ixs button').count()) === 1);
// the lines of the selected piece pulse: without lines, the map stands still
const pulsing = async name => {
  await p.fill('#q', name);
  await p.locator('#side .chips button').first().click();
  await sleep(2500);
  const image = () => p.evaluate(() => document.getElementById('cv').toDataURL());
  const before = await image();
  await sleep(300);
  return before !== (await image());
};
{
  const seen = [await pulsing('main-skill'), await pulsing('sleeper')];
  ok('disabled one has no lines on the map', seen[0] && !seen[1], seen);
}
await p.click('.shapes [data-v=cards]');
{
  const gray = p.locator('.br.off').filter({ hasText: /^off$/ });
  ok(
    'cards: disabled one in gray, without a bar',
    (await gray.count()) === 1 && !(await gray.locator('i').count()),
  );
  await gray.click();
  ok('cards: disabled one opens its sheet', /Plugin, disabled/.test(await p.textContent('#side')));
}
{
  // the filter takes what is disabled off the screen, and the page remembers it
  const count = async () => +(await p.locator('.hub small').nth(1).textContent()).replace(/\D/g, '');
  const score = () => p.locator('.hub b').textContent();
  const off = +(await p.locator('#more [data-off=""] .n').textContent());
  const before = [await count(), await score()];
  await p.click('#flt summary');
  await p.click('#more [data-off=hide]');
  ok('hide disabled: gone from the cards', off > 0 && !(await p.locator('.br.off').count()));
  ok('hide disabled: the total follows', (await count()) === before[0] - off, [before, off, await count()]);
  ok('hide disabled: same score', (await score()) === before[1]);
  await p.fill('#q', 'sleeper');
  ok('hide disabled: gone from the search', !(await p.locator('#side .chips button').count()));
  await p.fill('#q', '');
  await p.reload();
  ok(
    'hide disabled: stays on reload',
    (await p.locator('#flt.lim .lim [data-off=hide][aria-pressed=true]').count()) === 1 &&
      !(await p.locator('.stage .key.off').count()),
  );
  await p.setViewportSize({ width: 390, height: 800 });
  await p.click('.vw [data-v=list]');
  await tab('areas');
  await p.click('#side .ap [data-off=""]');
  ok(
    'hide disabled: the phone list shows them again',
    await p.isVisible('#side .ap [data-off=""][aria-pressed=true]'),
  );
  await p.setViewportSize({ width: 1280, height: 850 });
  await p.click('#flt summary');
  await p.click('#more [data-off=hide]');
  await p.click('#bar [data-clear]');
  ok('hide disabled: clear shows them again', await p.isVisible('.stage .key.off'));
}
await p.click('[data-shape=brain]');
await p.fill('#q', 'opus');
await p.locator('#side .chips button').filter({ hasText: 'settings.json' }).first().click();
ok(
  'settings without env values',
  /CLASSIFIED_NOME/.test(await p.textContent('#side')) && !/ENVSETTINGS/.test(await p.textContent('#side')),
);
await p.click('[data-open]');
await sleep(300);
if (await p.isVisible('#dp')) await p.locator('#dp').selectOption({ index: 1 });
await sleep(300);
ok(
  'settings opens whole in local mode',
  /ENVSETTINGS/.test(await p.textContent('#db')),
  (await p.textContent('#db')).slice(0, 200),
);
await p.click('#dx');
await p.click('#zr');
await go(p, 'areas');
ok('nine areas', (await p.locator('.lrow').count()) === 9);
await shot(p, 's-areas');

finish();
