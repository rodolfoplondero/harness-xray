// Limites de tamanho e de tempo. Com um harness inventado de 800 skills, o mapa ainda precisa abrir e responder rápido.
import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DIST, finish, ok, open, serveFolder } from './helpers.mjs';

// O scanner subiu de 125 para 155 KB com a leitura de Cursor, Gemini CLI, OpenCode, Devin, Cline e dos demais agentes
const LIMITS = { pageKB: 360, scannerKB: 155, scanMs: 5000, openMs: 3000, tabMs: 800, frameMs: 100 };
const within = (name, value, limit) => {
  console.log(`${name}: ${Math.round(value)} (limite ${limit})`);
  ok(name, value <= limit, value);
};

within('página, KB', statSync(DIST + 'harness-xray.html').size / 1024, LIMITS.pageKB);
within('scanner, KB', statSync(DIST + 'scan_harness.py').size / 1024, LIMITS.scannerKB);

const home = mkdtempSync(join(tmpdir(), 'brain-budget-'));
process.on('exit', () => rmSync(home, { recursive: true, force: true }));
execFileSync('python3', [fileURLToPath(new URL('demo.py', import.meta.url)), home, '100']);
mkdirSync(home + '/site');
copyFileSync(DIST + 'harness-xray.html', home + '/site/index.html');
let start = performance.now();
execFileSync(
  'python3',
  [DIST + 'scan_harness.py', '--usage', '--project', home + '/dev/shop', '-o', home + '/site/sessao.json'],
  { env: { ...process.env, HOME: home, CLAUDE_CONFIG_DIR: home + '/.claude' }, stdio: 'pipe' },
);
within('scan, ms', performance.now() - start, LIMITS.scanMs);

await serveFolder(home + '/site', 4802);
const page = await open('about:blank');
start = performance.now();
await page.goto('http://127.0.0.1:4802/');
await page.waitForSelector('.hn b');
within('abrir a página, ms', performance.now() - start, LIMITS.openMs);
for (const tab of ['diag', 'dup', 'plano', 'custo', 'resumo']) {
  const time = await page.evaluate(name => {
    const before = performance.now();
    document.querySelector(`[data-tab=${name}]`).click();
    return performance.now() - before;
  }, tab);
  within(`aba ${tab}, ms`, time, LIMITS.tabMs);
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
within('quadro durante o zoom, ms', frame, LIMITS.frameMs);
finish();
