// Refaz as imagens do README com o harness inventado de tests/demo.py
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { open, sleep, startServer } from '../tests/helpers.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
for (const [lang, port] of [
  ['en', 4794],
  ['pt', 4795],
]) {
  const home = mkdtempSync(join(tmpdir(), 'brain-demo-'));
  process.on('exit', () => rmSync(home, { recursive: true, force: true }));
  execFileSync('python3', [root + 'tests/demo.py', home]);
  await startServer(home, port, { dist: `${root}plugin/${lang}/`, project: 'dev/shop' });
  const page = await open(`http://127.0.0.1:${port}/`, { viewport: { width: 1360, height: 860 } });
  await sleep(2400);
  const save = name => page.screenshot({ path: `${root}docs/${name}-${lang}.png` });
  await page.click('[data-shape=wheel]');
  await sleep(1500);
  await save('wheel');
  await page.click('[data-shape=brain]');
  await sleep(1500);
  await save('map');
  await page.locator('[data-tab=plano]').first().click();
  await sleep(200);
  await save('clean-up');
  await page.click('[data-tab=resumo]');
  await page.click('[data-v=cartoes]');
  await sleep(800);
  await save('cards');
}
process.exit();
