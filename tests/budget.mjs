// Size and time limits. With a made-up harness of 800 skills, the map still has to open and answer fast.
import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DIST, finish, ok, open, serveFolder } from './helpers.mjs';

// The scanner went from 125 to 155 KB when it learned to read Cursor, Gemini CLI, OpenCode, Devin, Cline and the other agents
const LIMITS = { pageKB: 375, scannerKB: 155, scanMs: 5000, openMs: 3000, tabMs: 800, frameMs: 100 };
const within = (name, value, limit) => {
  console.log(`${name}: ${Math.round(value)} (limit ${limit})`);
  ok(name, value <= limit, value);
};

within('page, KB', statSync(DIST + 'harness-xray.html').size / 1024, LIMITS.pageKB);
within('scanner, KB', statSync(DIST + 'scan_harness.py').size / 1024, LIMITS.scannerKB);

const home = mkdtempSync(join(tmpdir(), 'brain-budget-'));
process.on('exit', () => rmSync(home, { recursive: true, force: true }));
execFileSync('python3', [fileURLToPath(new URL('demo.py', import.meta.url)), home, '100']);
mkdirSync(home + '/site');
copyFileSync(DIST + 'harness-xray.html', home + '/site/index.html');
let start = performance.now();
execFileSync(
  'python3',
  [DIST + 'scan_harness.py', '--usage', '--project', home + '/dev/shop', '-o', home + '/site/session.json'],
  { env: { ...process.env, HOME: home, CLAUDE_CONFIG_DIR: home + '/.claude' }, stdio: 'pipe' },
);
within('scan, ms', performance.now() - start, LIMITS.scanMs);

await serveFolder(home + '/site', 4802);
const page = await open('about:blank');
start = performance.now();
await page.goto('http://127.0.0.1:4802/');
await page.waitForSelector('.hn b');
within('open the page, ms', performance.now() - start, LIMITS.openMs);
// each one leaves from the tab that shows its button
for (const [from, tab] of [
  ['summary', 'diag'],
  ['summary', 'plan'],
  ['areas', 'cost'],
  ['prompt', 'summary'],
]) {
  await page.click(`#tabs [data-tab=${from}]`);
  const time = await page.evaluate(name => {
    const before = performance.now();
    document.querySelector(`#side .sg [data-tab=${name}], #tabs [data-tab=${name}]`).click();
    return performance.now() - before;
  }, tab);
  within(`tab ${tab}, ms`, time, LIMITS.tabMs);
}
const frame = await page.evaluate(
  () =>
    new Promise(done => {
      const canvas = document.getElementById('cv');
      const box = canvas.getBoundingClientRect();
      const began = performance.now();
      let frames = 0;
      const step = () => {
        const zoom = {
          deltaY: frames++ % 60 < 30 ? -40 : 40,
          clientX: box.x + box.width / 2,
          clientY: box.y + 200,
        };
        canvas.dispatchEvent(new WheelEvent('wheel', { ...zoom, cancelable: true }));
        if (frames < 60) requestAnimationFrame(step);
        else done((performance.now() - began) / frames);
      };
      requestAnimationFrame(step);
    }),
);
within('frame during zoom, ms', frame, LIMITS.frameMs);
finish();
