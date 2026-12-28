// Codex and Copilot on the map, structure problems, what changed outside the map and a repository before installing
import { writeFileSync } from 'node:fs';
import { fakeHome, finish, ok, open, shot, sleep, startServer, section, go } from './helpers.mjs';

const home = fakeHome('fixture_apps.py');
await startServer(home, 4794);
const p = await open('http://127.0.0.1:4794/');
const side = () => p.textContent('#side');

ok('filter with the three apps', (await p.locator('#bar [data-app]').count()) === 4);
ok('says whose score it is', /are for Claude Code/.test(await side()));
await shot(p, 'a-all');
const total = await p.evaluate(() => document.getElementById('sub').textContent);
await p.click('[data-app=codex]');
ok('the filter changes the map', total !== (await p.textContent('#sub')));
ok('Codex score', !/are for Claude Code/.test(await side()) && (await p.isVisible('.hn b')));
await shot(p, 'a-codex');
await p.fill('#q', 'inspector');
await p.click('#side .chips button >> text=inspector (Codex)');
ok('a Codex piece shows the app', /Agent, Codex/.test(await side()), await side());
await p.click('#side [data-open]');
await sleep(300);
ok('opens the Codex file', /developer_instructions/.test(await p.textContent('#db')));
await p.click('#dx');
await p.fill('#q', '');
await p.click('[data-app=copilot]');
await go(p, 'diag');
ok('Copilot diagnosis', !p.err.length, p.err);
await p.click('[data-app=""]');

await go(p, 'diag');
await section(p, 'struct');
const found = await p.textContent('#sec-struct');
ok('broken delegation', /calls-nobody calls ghost/.test(found), found);
ok('circular delegation', /loop-(one|two) → loop-(one|two) → loop-/.test(found), found);
ok('a mention is not a loop', !/only-mentions/.test(found), found);
const cards = await p.locator('.fd').allTextContents();
const of = title => cards.find(x => x.startsWith(title)) || '';
ok('nobody can call it', /locked-up/.test(of('Nobody')), cards);
ok(
  'reviewer that writes',
  /code-reviewer/.test(of('Reviewer')) && !/safe-reviewer/.test(of('Reviewer')),
  of('Reviewer'),
);
ok(
  'orphan skill',
  /lost-one/.test(of('Orphan skill')) && !/loop/.test(of('Orphan skill')),
  of('Orphan skill'),
);
await shot(p, 'a-structure');

// a change made outside the map becomes an alert; one made by it does not
await go(p, 'diff');
ok('starts with no news', /Nothing changed outside this map/.test(await side()));
writeFileSync(home + '/hooks/ok.sh', 'echo other');
await p.waitForSelector('[data-seen]', { timeout: 15000 });
ok(
  'a changed hook asks for a check',
  /Check \(1\)[^]*PreToolUse[^]*command, script/.test(await side()),
  await side(),
);
await shot(p, 'a-changed');
await go(p, 'summary');
ok('alert in the summary', /1 change to check/.test(await p.textContent('.sum')));
await p.fill('#q', 'lost-one');
await p.click('#side .chips button >> text=lost-one');
await p.click('[data-open]');
await p.click('[data-m=edit]');
await p.fill('#ed', '---\nname: lost-one\ndescription: Does something new.\n---\nchanged\n');
await p.click('[data-do=save]');
await sleep(1200);
await p.click('#dx');
await p.fill('#q', '');
await go(p, 'diff');
ok(
  'an edit through the map does not become an alert',
  !/lost-one/.test((await side()).split('Compare two scans')[0].split('Mark')[0]),
);
await p.click('[data-seen]');
await p.waitForFunction(() => /Nothing changed outside/.test(document.getElementById('side').textContent));
ok('marking as seen clears the list', true);

// the repository comes ready from the server; here the answer is made up
const node = (type, name, more) => ({ id: `${type}:${name}`, type, name, description: '', ...more });
const answer = {
  version: 2,
  audit: true,
  title: 'owner/name',
  repo: { name: 'owner/name', ref: '', plugins: 1, outside: ['<img src=x onerror=alert(1)>'] },
  nodes: [
    node('plugin', 'fresh', { paths: ['owner/name'] }),
    node('skill', 'fresh:main-skill', { tokens: 40, body: '<script>window.hole=1</script>' }),
    node('hook', 'Stop', { risks: [{ level: 'high', text: 'downloads a script' }], handlers: [{}] }),
  ],
  edges: [{ source: 'plugin:fresh', target: 'skill:fresh:main-skill', kind: 'contains' }],
  conflicts: [],
};
await p.route('**/repo', r => r.fulfill({ json: answer }));
await go(p, 'prompt');
await go(p, 'repo');
await p.fill('#rp', 'owner');
await p.click('[data-repo]');
ok('an incomplete name does not leave the page', /Write owner\/name/.test(await p.textContent('#rm')));
await p.fill('#rp', 'owner/name');
await p.click('[data-repo]');
await p.waitForSelector('[data-mine]');
const shown = await side();
ok('cost and risk of the repository', /~40 tokens/.test(shown) && /1 high risk sign/.test(shown), shown);
ok('name that already exists', /1 name you already have/.test(shown), shown);
ok(
  "the repository's text does not become HTML",
  !(await p.evaluate(() => window.hole || document.querySelector('#side img'))),
);
await shot(p, 'a-repo');
writeFileSync(home + '/hooks/ok.sh', 'echo one more');
await sleep(3500);
ok("a change on disk does not replace the repository's map", await p.isVisible('[data-mine]'));
await p.click('[data-mine]');
await p.waitForFunction(() => !document.querySelector('[data-mine]'));
ok('back to my map', (await p.locator('#bar [data-app]').count()) === 4);
ok('no errors', !p.err.length, p.err);
{
  const phone = await open('http://127.0.0.1:4794/', {
    viewport: { width: 390, height: 800 },
    isMobile: true,
  });
  await phone.click('.ap [data-app=codex]');
  ok(
    'on the phone, the filter sits next to the tabs',
    /for Codex|Codex/.test(await phone.textContent('.ap [aria-pressed=true]')),
  );
  const wide = await phone.evaluate(() => document.documentElement.scrollWidth);
  ok('on the phone, nothing exceeds the width', wide <= 390, wide);
  await shot(phone, 'a-phone');
  ok('phone without errors', !phone.err.length, phone.err);
}
{
  // what belongs to the project apart from what belongs to the user
  const page = await open('http://127.0.0.1:4794/');
  const read = () => page.textContent('#tiles');
  await page.click('.shapes [data-v=cards]');
  const [every, user, project] = (await page.locator('#bar [data-reach]').allTextContents()).map(
    x => +x.replace(/\D/g, ''),
  );
  ok('scope: three filters with counts', every > user + project && user && project, [every, user, project]);
  ok('scope: the legend explains the mark', await page.isVisible('#board .legend .key.pj'));
  await page.click('#bar [data-reach=project]');
  ok(
    'scope: cards of the project only',
    new RegExp(`${project} pieces? from the project`).test(await read()),
    await read(),
  );
  const rows = page.locator('#tiles .br');
  ok(
    'scope: every row belongs to the project',
    (await rows.count()) && (await rows.count()) === (await page.locator('#tiles .br .pj').count()),
  );
  await go(page, 'areas');
  const counts = await page.locator('.lrow b:last-child').allTextContents();
  ok('scope: filtered list of pieces', counts.reduce((t, x) => t + (+x || 0), 0) === project, counts);
  await page.fill('#q', 'config.toml');
  ok(
    'scope: searches only the project',
    /project/.test(await page.textContent('#side')) &&
      !/\(user\)/.test(await page.textContent('#side .chips')),
    await page.textContent('#side'),
  );
  await page.locator('#side .chips button').first().click();
  ok('scope: the sheet says whose it is', /scope: project/.test(await page.textContent('#side .meta')));
  await page.fill('#q', '');
  await page.click('#bar [data-reach=user]');
  ok('scope: nothing from the project under user', !(await page.locator('#tiles .br .pj').count()));
  await page.click('#bar [data-reach=""]');
  ok('scope: everything comes back', new RegExp(`${every} pieces<`).test(await page.innerHTML('#tiles')));
  ok('scope: no errors', !page.err.length, page.err);
}
{
  // the map gives the whole area to the pieces of the chosen scope, instead of only hiding the others
  const page = await open('http://127.0.0.1:4794/', { reducedMotion: 'reduce' });
  await page.evaluate(() => {
    const arc = CanvasRenderingContext2D.prototype.arc;
    window.drawn = new Set();
    CanvasRenderingContext2D.prototype.arc = function (x, y, ...more) {
      if (this.canvas.id === 'cv') window.drawn.add(`${x.toFixed(1)},${y.toFixed(1)}`);
      return arc.call(this, x, y, ...more);
    };
  });
  // where the circles are once the map is still
  const places = async k => {
    await page.click(`#bar [data-reach="${k}"]`);
    // at rest, the page stops drawing
    for (let tries = 0, moving = true; moving && tries < 40; tries++) {
      await page.evaluate(() => window.drawn.clear());
      await sleep(200);
      moving = await page.evaluate(() => window.drawn.size > 0);
    }
    await page.click('#zr');
    await sleep(200);
    return page.evaluate(() => [...window.drawn]);
  };
  for (const shape of ['brain', 'wheel']) {
    await page.click(`[data-shape=${shape}]`);
    const every = await places('');
    for (const k of ['user', 'project']) {
      const now = await places(k);
      const moved = now.filter(at => !every.includes(at));
      ok(`scope: the ${shape} lays out the ${k} pieces again`, moved.length > now.length / 2, [
        moved.length,
        now.length,
      ]);
      await shot(page, `a-${shape}-${k}`);
    }
    const back = await places('');
    ok(`scope: the ${shape} comes back the same`, back.sort().join() === every.sort().join());
    await shot(page, `a-${shape}-all`);
  }
  ok('scope: layout without errors', !page.err.length, page.err);
}
{
  // the score, the weak points and the findings follow the scope; the clean-up plan doesn't
  const page = await open('http://127.0.0.1:4794/');
  const text = () => page.textContent('#side');
  const read = async k => {
    await page.click(`#bar [data-reach="${k}"]`);
    await go(page, 'summary');
    const score = await page.textContent('.hn b'),
      points = await text();
    const lost = (await page.locator('.hr b').allTextContents()).reduce(
      (t, x) => t + (+x.replace(/\D/g, '') || 0),
      0,
    );
    await page.click('.shapes [data-v=cards]');
    const card = await page.textContent('.hub b');
    await page.click('[data-shape=brain]');
    await go(page, 'diag');
    const findings = await text();
    // a scope with no duplicates leaves the section out
    const has = (await page.locator('#sec-dup').count()) > 0;
    if (has) await section(page, 'dup');
    const label = has ? +(await page.textContent('#sec-dup > summary')).replace(/\D/g, '') : 0;
    const listed = await page.locator('#sec-dup .du > li').count();
    await go(page, 'plan');
    return {
      score,
      points,
      lost,
      card,
      findings,
      label,
      listed,
      plan: await page.locator('#side .du > li').count(),
    };
  };
  const all = await read(''),
    user = await read('user'),
    project = await read('project');
  const seen = [all, user, project];
  ok(
    'scope: the score changes',
    new Set(seen.map(x => x.score)).size > 1,
    seen.map(x => x.score),
  );
  ok(
    'scope: the score is 100 minus what is listed',
    seen.every(x => +x.score === Math.max(0, 100 - x.lost)),
    seen.map(x => [x.score, x.lost]),
  );
  ok(
    'scope: the cards show the same score',
    seen.every(x => x.score === x.card),
    seen.map(x => [x.score, x.card]),
  );
  ok('scope: the weak points change', new Set(seen.map(x => x.points)).size === 3);
  ok('scope: the findings change', new Set(seen.map(x => x.findings)).size === 3);
  ok(
    'scope: the duplicates match their label',
    seen.every(x => x.label === x.listed) && project.label < all.label,
    seen.map(x => [x.label, x.listed]),
  );
  ok(
    'scope: the clean-up plan stays whole',
    all.plan > 0 && seen.every(x => x.plan === all.plan),
    seen.map(x => x.plan),
  );
  ok('scope: score without errors', !page.err.length, page.err);
}
{
  // the filter bar: connections with counts, one button that clears everything, nothing cut off
  const page = await open('http://127.0.0.1:4794/');
  const clear = page.locator('#bar [data-clear]');
  const cut = p =>
    p.evaluate(() =>
      Math.max(
        ...[...document.querySelectorAll('.top *, .under *, #foot *')].map(
          x => x.getBoundingClientRect().right,
        ),
      ),
    );
  ok('bar: nothing to clear at first', !(await clear.count()) && !(await page.locator('#bar .lim').count()));
  ok('bar: the legend is on the map', await page.isVisible('.stage .legend .key.pj'));
  const kinds = await page.locator('#kinds option').allTextContents();
  ok(
    'bar: every kind of connection has a count',
    kinds.length > 2 && kinds.slice(1).every(x => /\(\d+\)$/.test(x)),
    kinds,
  );
  await page.click('#flt summary');
  await page.focus('#kinds');
  await page.selectOption('#kinds', 'triggers');
  ok('bar: the keyboard stays on the menu', await page.evaluate(() => document.activeElement.id === 'kinds'));
  ok('bar: a filter in use is marked', (await page.locator('#flt.lim .lim #kinds').count()) === 1);
  await page.click('.shapes [data-v=cards]');
  ok(
    'bar: no connection filter on the cards',
    !(await page.isVisible('#kinds')) && !(await clear.isVisible()),
  );
  await page.click('[data-shape=brain]');
  await page.click('#bar [data-reach=user]');
  await page.click('#bar [data-app=claude]');
  await page.click('#flt summary');
  await page.selectOption('#per', '7');
  await clear.click();
  ok(
    'bar: clear resets the three filters and keeps the period',
    !(await clear.count()) &&
      (await page
        .locator('#bar [data-app=""][aria-pressed=true], #bar [data-reach=""][aria-pressed=true]')
        .count()) === 2 &&
      (await page.inputValue('#kinds')) === '' &&
      (await page.inputValue('#per')) === '7',
  );
  for (const width of [390, 700, 1000]) {
    await page.setViewportSize({ width, height: 800 });
    if (width <= 860) await page.click('.vw [data-v=map]');
    ok(`bar: nothing cut off at ${width}`, (await cut(page)) <= width, await cut(page));
  }
  ok('bar: no errors', !page.err.length, page.err);
}
finish();
