// The page without a server, with a sample harness.json: read only, gestures, phone and XSS
import { copyFileSync, mkdirSync } from 'node:fs';
import { DIST, fakeHome, finish, ok, open, scan, serveFolder, shot, sleep, section, go } from './helpers.mjs';

const home = fakeHome();
const site = home + '/site';
mkdirSync(site);
copyFileSync(DIST + 'harness-xray.html', site + '/index.html');
copyFileSync(DIST + 'scan_harness.py', site + '/scan_harness.txt');
scan(home, site + '/session.json');
await serveFolder(site, 4801);
const U = 'http://example.test:4801/';
{
  const p = await open(U, { colorScheme: 'dark' });
  ok('wave while creating the map', await p.isVisible('#wave'));
  await p.waitForSelector('#wave', { state: 'hidden' });
  ok('session loaded', /[78]\d pieces/.test(await p.textContent('#sub')), await p.textContent('#sub'));
  await shot(p, 's-dark');
  // the button: light over a dark system, kept on reload; pressed again, it follows the system
  const paper = () => p.evaluate(() => getComputedStyle(document.body).backgroundColor);
  const dark = await paper();
  const map = () => p.evaluate(() => document.getElementById('cv').toDataURL());
  const night = await map();
  await p.click('#theme[aria-pressed=true]');
  await sleep(300);
  ok('light theme on a dark system', (await paper()) === 'rgb(255, 255, 255)', await paper());
  ok('the map follows the theme', night !== (await map()));
  await p.reload();
  await p.waitForSelector('#theme[aria-pressed=false]');
  ok('the theme stays on reload', (await paper()) === 'rgb(255, 255, 255)', await paper());
  await p.click('#theme');
  ok('back to the system theme', (await paper()) === dark, await paper());
  await p.emulateMedia({ colorScheme: 'light' });
  await p.waitForSelector('#theme[aria-pressed=false]');
  ok('theme without errors', !p.err.length, p.err);
  await p.context().close();
}
{
  // the wave repeats while the data does not arrive, climbs once more and stops; with reduced motion, only the notice
  for (const reducedMotion of ['no-preference', 'reduce']) {
    const p = await open(U, { reducedMotion });
    const image = () => p.evaluate(() => document.getElementById('cv').toDataURL());
    await p.waitForSelector('#wave', { state: 'hidden' });
    await p.route('**/session.json', async route => {
      await sleep(2000);
      await route.continue();
    });
    await p.reload();
    await sleep(1700);
    const waiting = await image();
    await sleep(100);
    const moved = waiting !== (await image());
    ok(`wave on the map: ${reducedMotion}`, moved === (reducedMotion !== 'reduce'));
    ok(`notice while waiting: ${reducedMotion}`, await p.isVisible('#wave b'));
    await p.waitForSelector('#wave', { state: 'hidden' });
    await sleep(900);
    const still = await image();
    await sleep(200);
    ok(`the wave stops: ${reducedMotion}`, still === (await image()) && still !== waiting);
    ok(`wave without errors: ${reducedMotion}`, !p.err.length, p.err);
    await p.context().close();
  }
}
{
  const p = await open(U);
  const drawn = () => p.evaluate(() => document.getElementById('cv').toDataURL());
  const brain = await drawn();
  await p.fill('#q', 'CLAUDE.md');
  await p.click('#side .chips button >> text=CLAUDE.md (user)');
  await p.click('[data-shape=wheel]');
  await sleep(900);
  ok('the wheel keeps the piece open', /CLAUDE\.md/.test(await p.textContent('#side h2')));
  ok('the wheel redraws the map', brain !== (await drawn()));
  await shot(p, 's-wheel');
  await p.reload();
  await p.waitForSelector('[data-shape=wheel][aria-pressed=true]');
  await p.click('[data-shape=brain]');
  await p.reload();
  await p.waitForSelector('[data-shape=brain][aria-pressed=true]');
  ok('shape without errors', !p.err.length, p.err);
  await p.context().close();
}
{
  // up close, each area in view keeps its name, whole inside the map
  const p = await open(U, { viewport: { width: 390, height: 800 }, isMobile: true });
  await p.click('.vw [data-v=map]');
  await p.evaluate(() => {
    const draw = CanvasRenderingContext2D.prototype.fillText;
    window.drawn = new Map();
    CanvasRenderingContext2D.prototype.fillText = function (text, x, y) {
      if (this.font.startsWith('800 14px')) window.drawn.set(text, [x, y]);
      return draw.call(this, text, x, y);
    };
  });
  for (const shape of ['brain', 'wheel']) {
    await p.click(`[data-shape=${shape}]`);
    for (let i = 0; i < 3; i++) await p.click('#zi');
    await sleep(700);
    const names = await p.evaluate(async () => {
      window.drawn.clear();
      document.getElementById('cv').dispatchEvent(new WheelEvent('wheel', { deltaY: -1, cancelable: true }));
      await new Promise(done => setTimeout(done, 300));
      return [...window.drawn];
    });
    ok(`area names up close: ${shape}`, names.length > 1, names);
    ok(
      `names inside the map: ${shape}`,
      names.every(([, [x, y]]) => x > 0 && x < 390 && y > 0),
      names,
    );
    await p.click('#zr');
  }
  ok('zoom without errors', !p.err.length, p.err);
  await p.context().close();
}
const p = await open(U);
await shot(p, 's-desk');
ok(
  'summary with strong and weak points',
  (await p.locator('.sum .pr').count()) > 3 &&
    (await p.locator('.sum .pt').count()) > 3 &&
    /What the scan doesn't see/.test(await p.textContent('#side')),
);
{
  const tops = await p
    .locator('#tabs button')
    .evaluateAll(l => new Set(l.map(b => b.getBoundingClientRect().top)).size);
  ok('the four tabs fit in one row', tops === 1 && (await p.locator('#tabs button').count()) === 4, tops);
  const drawn = () => p.evaluate(() => document.getElementById('cv').toDataURL());
  const every = await drawn();
  await p.click('#flt summary');
  await p.selectOption('#kinds', 'contains');
  await sleep(400);
  ok('the connection filter changes the map', (await drawn()) !== every);
  await p.selectOption('#kinds', '');
  await sleep(400);
}
{
  // a problem opens in place and marks its pieces on the map; another one closes it
  const drawn = () => p.evaluate(() => document.getElementById('cv').toDataURL());
  await p.mouse.move(5, 5);
  await sleep(600);
  const rest = await drawn();
  const rows = p.locator('.pr');
  await rows.nth(0).locator('summary').first().click();
  await sleep(700);
  const first = await drawn();
  ok('a problem opens its pieces', (await rows.nth(0).locator('.chips button').count()) > 0);
  ok('a problem stands out on the map', first !== rest);
  await shot(p, 's-problem');
  await rows.nth(1).locator('summary').first().click();
  await sleep(700);
  ok('one problem open at a time', (await p.locator('.pr[open]').count()) === 1);
  ok('the map follows the open problem', (await drawn()) !== first);
  // the tabs work with a piece or a search open
  await p.locator('.pr[open] .chips button').first().click();
  await p.fill('#q', 'main');
  await go(p, 'areas');
  ok(
    'a tab leaves the open piece and the search',
    (await p.locator('.lrow').count()) === 9 && (await p.inputValue('#q')) === '',
  );
  await go(p, 'summary');
  ok('a tab closes the problem', !(await p.locator('.pr[open]').count()));
  await p.locator('.rest0 summary').first().click();
  await p.locator('.rest0 .pt u').first().click();
  ok('a strong point opens pieces', (await p.locator('.rk .cost').count()) > 0);
  await p.click('#back');
}
await go(p, 'diag');
await section(p, 'dup');
await shot(p, 's-dup');
await p.click('li [data-cmp] >> nth=0');
await sleep(200);
await shot(p, 's-cmp');
ok('no delete on the hosted page', !(await p.isVisible('[data-do=cut]')));
await p.click('#dx');
await p.fill('#q', 'CLAUDE.md');
await p.click('#side .chips button >> text=CLAUDE.md (user)');
await p.click('[data-open]');
ok('readable instructions', /use main-skill/.test(await p.textContent('#db')));
ok('no edit on the hosted page', !(await p.isVisible('[data-m=edit]')));
await p.click('#dx');
await p.click('#zr');
for (const [q, b, x] of [
  ['PreToolUse', 'PreToolUse', /matcher/],
  ['other-skill', /^other-skill/, /SUPPORTGUIDE/],
  ['inst', /^inst$/, /./],
]) {
  await p.fill('#q', q);
  await p.locator('#side .chips button').filter({ hasText: b }).first().click();
  await p.click('[data-open]');
  await sleep(400);
  const o = await p.locator('#dp option').count(),
    z = [];
  for (let i = 0; i < Math.min(o, 12); i++) {
    await p.locator('#dp').selectOption({ index: i });
    await sleep(250);
    z.push((await p.textContent('#db')).length);
  }
  ok('files of ' + q, x.test(await p.textContent('#db')) && z.every(n => n > 0));
  if (q === 'PreToolUse') await shot(p, 's-hook');
  await p.click('#dx');
}
await p.click('#zr');
await go(p, 'areas');
await go(p, 'plug');
ok('plugin list', (await p.locator('.du>li').count()) === 3 && /syncro/.test(await p.textContent('#side')));
await p.locator('.du summary').first().click();
await shot(p, 's-plug');
await p.locator('.du .cost').first().click();
await p.click('#back');
ok('back to the plugin list', (await p.locator('.du>li').count()) === 3);
await go(p, 'summary');
// spring: let go and it returns; fps
const box = await p.locator('#cv').boundingBox();
const px = async () =>
  p.evaluate(() => {
    const c = document.getElementById('cv'),
      d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
    let h = 0;
    for (let i = 0; i < d.length; i += 97) h = (h * 31 + d[i]) | 0;
    return h;
  });
// pulses: they run on selection, stop by themselves and do not exist with reduced motion
const lobe = p.locator('[data-lobe=frontal]');
await go(p, 'areas');
await sleep(2500);
await lobe.click();
await sleep(900);
const flow = [await px()];
await shot(p, 's-pulses');
await sleep(200);
flow.push(await px());
ok('pulses run on selection', flow[0] !== flow[1]);
await sleep(7000);
flow.push(await px());
await sleep(300);
ok('pulses stop by themselves', flow[2] === (await px()));
await p.click('#zr');
await go(p, 'summary');
{
  const still = await open(U, { reducedMotion: 'reduce' });
  await go(still, 'areas');
  await still.click('[data-lobe=frontal]');
  await sleep(300);
  const image = () => still.evaluate(() => document.getElementById('cv').toDataURL());
  const first = await image();
  await sleep(300);
  ok('no pulses with reduced motion', first === (await image()));
  await still.click('.shapes [data-v=cards]');
  ok('cards: no pulses with reduced motion', !(await still.locator('#wires .head').first().isVisible()));
  await still.context().close();
}
await p.mouse.move(5, 5);
await sleep(900);
// the name shown depends on what was already in view: an empty search starts the choice again
const relabel = async () => {
  await p.fill('#q', 'zzzz');
  await sleep(900);
  await p.fill('#q', '');
  await sleep(1500);
};
await relabel();
const h0 = await px();
const cx = box.x + box.width / 2,
  cy = box.y + box.height / 2;
// finds a node by the cursor
let hit = null;
for (let y = box.y + 80; y < box.y + box.height - 60 && !hit; y += 9)
  for (let x = box.x + 150; x < box.x + box.width - 150; x += 9) {
    await p.mouse.move(x, y);
    if ((await p.evaluate(() => document.getElementById('cv').style.cursor)) === 'pointer') {
      hit = [x, y];
      break;
    }
  }
await p.mouse.down();
await p.mouse.move(hit[0] + 70, hit[1] + 50, { steps: 6 });
await sleep(250);
const h1 = await px();
await p.mouse.up();
await p.mouse.move(5, 5);
await sleep(3000);
await relabel();
const h2 = await px();
ok('a released node returns', h0 !== h1 && h0 === h2, [h0, h1, h2]);
const fps = await p.evaluate(
  ([x, y]) =>
    new Promise(r => {
      const c = document.getElementById('cv'),
        t0 = performance.now();
      let n = 0,
        i = 0;
      const w = setInterval(
        () =>
          c.dispatchEvent(
            new WheelEvent('wheel', {
              deltaY: i++ % 60 < 30 ? -40 : 40,
              clientX: x,
              clientY: y,
              cancelable: true,
            }),
          ),
        16,
      );
      const f = () => {
        n++;
        performance.now() - t0 < 2000 ? requestAnimationFrame(f) : (clearInterval(w), r(n / 2));
      };
      f();
    }),
  [cx, cy],
);
console.log('fps zoom (CPU, no GPU)', fps);
await p.keyboard.press('Escape');
await go(p, 'areas');
await go(p, 'agt');
await shot(p, 's-agents');
ok('gallery: one robot per agent', (await p.locator('.gal .bot').count()) > 1);
await p.locator('.gal button').first().click();
ok('the sheet opens from the gallery', (await p.textContent('.sheet')).includes('What it does'));
{
  // the first piece that mentions another shows the passage, and a tap on it opens the file at the right spot
  await p.keyboard.press('Escape');
  await go(p, 'areas');
  await p.click('#side [data-tab=areas]');
  await p.click('#side [data-lobe=frontal]');
  const names = await p.locator('#side .chips button').count();
  for (let i = 0; i < names && !(await p.locator('.qt mark:visible').count()); i++) {
    if (i) await p.click('#back');
    await p.locator('#side .chips button').nth(i).click();
  }
  const passage = p.locator('.qt:has(mark):visible').first();
  ok('connection: shows the passage with the name marked', (await passage.count()) === 1);
  await shot(p, 's-passage');
  await passage.click();
  await p.waitForSelector('#db .here');
  ok('connection: opens the full text at the passage', await p.isVisible('#db .here'));
  await p.click('#dx');
}
await shot(p, 's-sheet');
await p.keyboard.press('Escape');
{
  // the same problems as a table: tick to plan, with the total at the foot; the choice stays on reload
  await go(p, 'summary');
  const problems = await p.locator('.pr').count();
  await p.click('[data-as=table]');
  const rows = p.locator('.tbl tbody tr');
  ok('table: one row per problem', (await rows.count()) === problems && !(await p.locator('.pr').count()));
  const still = () => p.evaluate(() => document.getElementById('cv').toDataURL());
  await p.mouse.move(5, 5);
  await sleep(700);
  const rest = await still();
  const box = p.locator('.tbl [data-tick]:enabled').first();
  await box.focus();
  await p.keyboard.press('Space');
  await sleep(700);
  ok('table: the plan shows on the map', rest !== (await still()));
  ok(
    'table: the keyboard stays on the box',
    await box.evaluate(el => el.checked && el === document.activeElement),
  );
  const foot = await p.textContent('.tbl tfoot');
  ok('table: the foot counts the plan', new RegExp(`In the plan: 1 of ${problems}`).test(foot), foot);
  // the foot, the bar and the score agree
  const bar = await p.textContent('#foot'),
    [now, then] = bar.match(/Score (\d+)(?: → up to (\d+))?/).slice(1);
  ok(
    'table: the foot and the bar bring the same gain',
    +(await p.locator('.tbl tfoot td').nth(3).textContent()) === (then ? then - now : 0),
    [foot, bar],
  );
  await shot(p, 's-table');
  await p.reload();
  ok('table: the choice stays on reload', await p.isVisible('.tbl'));
  await p.click(`#${await p.getAttribute('.tbl [data-tick]:checked', 'id')}`);
  ok('table: unticking empties the plan', !(await p.locator('#foot [data-prompt]').count()));
  await p.click('[data-as=list]');
  ok('table: back to the list', (await p.locator('.pr').count()) === problems);
}
{
  // clean-up plan: the problem goes in with the button, becomes a prompt, survives a reload and goes out
  await go(p, 'summary');
  ok('plan: nothing to copy while empty', !(await p.locator('#foot [data-prompt]').count()));
  await p.locator('.pr:has([data-todo]) > summary').first().click();
  const add = p.locator('.pr[open] [data-todo]');
  await add.click();
  ok('plan: the button shows it went in', (await add.getAttribute('aria-pressed')) === 'true');
  await p.reload();
  await go(p, 'summary');
  ok('plan: the bar counts it', /^Plan: \d+ correction/.test(await p.textContent('#foot b')));
  await p.click('#foot [data-see]');
  const some = await p.textContent('.ap0');
  ok('plan: still there after a reload', /^Fix the problems/.test(some) && some.includes('## 1. '));
  await p.click('#side [data-fill]');
  const every = await p.textContent('.ap0');
  ok('plan: accepts all', every.length > some.length && !(await p.locator('[data-fill]').count()));
  ok(
    'plan: no secret data in the prompt',
    !/CLASSIFIED|PASSPHRASE|ghp_|undefined|\[object/.test(every),
    every.match(/.{40}(CLASSIFIED|PASSPHRASE|ghp_|undefined|\[object)/),
  );
  await shot(p, 's-action-plan');
  await p.locator('[data-drop]').first().click();
  ok('plan: removes one', (await p.locator('[data-fill]').count()) === 1);
  await p.click('[data-empty]');
  ok('plan: empties', !(await p.locator('.ap0').count()));
}
await p.click('.shapes [data-v=cards]');
await sleep(300);
await shot(p, 's-cards');
ok('cards: one per area', (await p.locator('.tile').count()) === 9);
ok('cards: one wire per area', (await p.locator('#wires circle').count()) === 9);
ok(
  'cards: every wire pulses',
  (await p.locator('#wires .head').count()) === 9 && (await p.locator('#wires.live').count()) === 1,
);
ok(
  'cards: warnings before the list, with the total in the center',
  (await p.locator('.tw ~ .br').count()) > 0 && /^\d+ to review$/.test(await p.textContent('.hub em')),
);
{
  // without touch or scroll, the pulses go on past the limit that applies to the map
  const head = () =>
    p
      .locator('#wires .head')
      .first()
      .evaluate(el => [getComputedStyle(el).opacity, getComputedStyle(el).strokeDashoffset]);
  await sleep(9000);
  const a = await head();
  await sleep(130);
  const b = await head();
  ok('cards: pulses do not stop by themselves', a[0] > 0 && b[0] > 0 && a[1] !== b[1], [a, b]);
  // at any moment, all have covered the same fraction of the wire
  const parts = await p.evaluate(() =>
    [...document.querySelectorAll('#wires .head')].map(el => {
      const { strokeDasharray, strokeDashoffset } = getComputedStyle(el);
      const [dash, gap] = strokeDasharray.split(', ').map(parseFloat);
      return [(dash - parseFloat(strokeDashoffset)) / (dash + gap), (dash + gap) / el.getTotalLength()];
    }),
  );
  ok(
    'cards: all pulses leave and arrive together',
    parts.every(([went, whole]) => Math.abs(went - parts[0][0]) < 0.01 && Math.abs(whole - 1 / 3) < 0.01),
    parts,
  );
}
ok('cards in place of the map', !(await p.isVisible('#cv')));
const name = (await p.locator('.br span').first().textContent()).trim();
await p.locator('.br').first().click();
ok('cards: a piece opens beside them', (await p.textContent('#side h2')).includes(name), name);
await p.click('[data-map]');
ok(
  'cards: back to the map at the piece',
  (await p.isVisible('#cv')) && (await p.textContent('#side h2')).includes(name),
);
ok('desktop without errors', !p.err.length, p.err);
await p.context().close();
// phone
const m = await open(U, {
  viewport: { width: 390, height: 800 },
  isMobile: true,
  hasTouch: true,
  deviceScaleFactor: 2,
});
const near = (a, b) => Math.abs(a - b) < 3;
const wide = () => m.evaluate(() => document.documentElement.scrollWidth);
ok('390 without scrolling', (await wide()) === 390, await wide());
await shot(m, 'm-list');
ok('opens on the list', !(await m.isVisible('#cv')));
await shot(m, 'm-list', { fullPage: true });
await go(m, 'diag', 'tap');
await section(m, 'dup', 'tap');
await sleep(100);
await shot(m, 'm-dup');
await go(m, 'areas', 'tap');
await go(m, 'plug', 'tap');
await shot(m, 'm-plug');
await go(m, 'diag', 'tap');
await section(m, 'dup', 'tap');
await m.locator('.du .dn').first().tap();
await sleep(150);
ok('the list opens in the modal', (await m.textContent('#db')).length > 20);
await m.tap('#dx');
await go(m, 'diag', 'tap');
await m.evaluate(() => scrollTo(0, 900));
await m.locator('#side .chips button:visible').last().tap();
await sleep(200);
await shot(m, 'm-piece');
await m.tap('#back');
await sleep(200);
ok(
  'back to the same spot in the list',
  (await m.evaluate(() => scrollY)) > 400,
  await m.evaluate(() => scrollY),
);
await go(m, 'diag', 'tap');
await section(m, 'dup', 'tap');
await m.locator('[data-cmp]').nth(0).tap();
await sleep(200);
await shot(m, 'm-cmp');
await m.tap('#dx');
await m.locator('[data-mark]').first().tap();
await sleep(900);
await shot(m, 'm-map');
ok('view on map opens the map', await m.isVisible('#cv'));
ok('390 map', (await wide()) === 390, await wide());
await m.tap('.vw [data-v=cards]');
await sleep(300);
await shot(m, 'm-cards');
ok('390 cards', (await wide()) === 390, await wide());
{
  // each rail pulses in one direction only: one goes from the center to the called areas, the other comes from the ones that act
  const ways = await m.evaluate(() => {
    const out = {};
    for (const d of document.querySelectorAll('#wires .head')) {
      const line = d
        .getAttribute('d')
        .slice(1)
        .split('L')
        .map(p => p.split(' ').map(Number));
      line.slice(1).forEach(([x, y], i) => {
        if (x === line[i][0]) (out[Math.round(x)] ??= []).push(y > line[i][1] ? 'down' : 'up');
      });
    }
    return Object.values(out).map(l => [...new Set(l)].join());
  });
  ok('cards: one direction per rail', ways.sort().join('|') === 'down|up', ways);
}
await m.tap('[data-lobe=frontal]');
ok('cards: an area opens in the page', await m.locator('#side').getByText('Skills and commands').isVisible());
ok('cards: the details take the place of the cards', !(await m.isVisible('#board')));
await m.tap('#back');
ok('cards: the details close', !(await m.isVisible('#side')));
await m.tap('.vw [data-v=list]');
await go(m, 'areas', 'tap');
await m.tap('#side [data-lobe=occipital]');
await shot(m, 'm-ag');
for (const [b, x] of [
  ['judge', /JUDGEPROMPT/],
  [/^Plan/, /built into/i],
]) {
  await m.locator('#side :is(.chips, .gal) button').filter({ hasText: b }).first().tap();
  await m.tap('[data-open]');
  await sleep(150);
  await shot(m, `m-ag-${String(b).length}`);
  ok('hosted agent ' + b, x.test(await m.textContent('#db')));
  await m.tap('#dx');
  await m.tap('#back');
}
await m.fill('#q', 'idle');
await m.locator('#side .chips button').first().tap();
await m.tap('[data-map]');
await sleep(900);
await shot(m, 'm-node');
{
  const map = await m.locator('.stage').boundingBox(),
    under = await m.locator('.under').boundingBox(),
    detail = await m.locator('#side').boundingBox();
  ok(
    'phone: the details sit below the map and its buttons',
    near(under.y, map.y + map.height) && near(detail.y, under.y + under.height),
    [map, under, detail],
  );
  // a finger on the whole map scrolls the page
  const touch = await m.context().newCDPSession(m),
    send = (type, y) =>
      touch.send('Input.dispatchTouchEvent', { type, touchPoints: y ? [{ x: 200, y }] : [] }),
    before = await m.evaluate(() => scrollY);
  await send('touchStart', 300);
  for (let y = 280; y >= 60; y -= 20) await send('touchMove', y);
  await send('touchEnd');
  await sleep(400);
  const after = await m.evaluate(() => scrollY);
  ok('phone: dragging on the map scrolls the page', after - before > 100, [before, after]);
}
await m.tap('[data-open]');
await sleep(200);
await shot(m, 'm-modal');
await m.tap('#dx');
// XSS
const X = '<img src=x onerror="window.PWN=1">',
  g = {
    audit: true,
    sameFiles: [['f/' + X + '.md', 'g/' + X + '.md']],
    title: X,
    generatedAt: X,
    nodes: [
      {
        id: 'a"' + X,
        type: 'skill',
        name: X,
        description: X,
        body: X + '\n# ' + X + '\n`' + X + '`',
        front: X,
        hash: 'h',
        files: ['f/' + X + '.md', 'g/' + X + '.md'],
        paths: ['~/' + X, 'b' + X, 'c'],
        issues: [X],
        mcps: [X],
        days: { [X]: 1, '2026-01-01': 2 },
        uses: 2,
        risks: [{ level: 'high', text: X, path: X }],
        handlers: [{ matcher: X, owner: X }],
      },
      { id: 'b', type: 'plugin', name: X, mcps: [X], hash: 'h' },
      { id: 'c', type: 'skill', name: 'q:' + X, description: X, body: 'z', hash: 'h' },
    ],
    edges: [],
  };
await m.tap('.vw [data-v=list]');
ok('import: starts collapsed', !(await m.isVisible('#paste')));
await m.tap('#mine');
await m.fill('#paste', JSON.stringify(g));
await m.tap('#load');
await sleep(300);
ok('import: closes when it works', !(await m.isVisible('#own')));
for (const t of ['summary', 'diag', 'plan', 'cost', 'sim', 'prompt', 'areas', 'plug', 'diff']) {
  await go(m, t, 'tap');
  await sleep(80);
  if (t === 'diff') await m.tap('[data-base]');
}
await go(m, 'diag', 'tap');
await section(m, 'dup', 'tap');
await m.locator('[data-cmp]').first().tap();
await m.tap('#dx');
await m.locator('#side [data-doc]').first().tap();
await m.tap('#dx');
await m.locator('.dn[data-file]').first().tap();
await sleep(100);
await m.tap('#dx');
await go(m, 'areas', 'tap');
await m.tap('[data-lobe=frontal]');
await m.locator('#side [data-id="a\\""], #side [data-id^="a"]').first().tap();
await m.locator('#side summary').filter({ hasText: 'Other files' }).tap();
await m.locator('.chips [data-file]').first().tap();
await sleep(100);
await m.tap('#dx');
await m.tap('[data-open]');
await m.tap('[data-m=raw]');
await sleep(300);
ok('no XSS', !(await m.evaluate(() => window.PWN)));
ok('phone without errors', !m.err.length, m.err);
finish();
