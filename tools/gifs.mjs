// Refaz as animações do README com o harness inventado de tests/demo.py. Precisa do ffmpeg.
// O relógio da página anda quadro a quadro: o resultado não depende da velocidade da máquina.
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { open, sleep, startServer } from '../tests/helpers.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const temporary = mkdtempSync(join(tmpdir(), 'xray-gifs-'));
process.on('exit', () => rmSync(temporary, { recursive: true, force: true }));
const only = process.argv.slice(2); // nomes a refazer; vazio refaz todos
const STEP = 80; // ms por quadro

const encode = (folder, name, rate) =>
  execFileSync('ffmpeg', [
    ...['-y', '-loglevel', 'error', '-framerate', String(rate), '-i', `${folder}/%04d.png`],
    '-vf',
    'split[a][b];[a]palettegen=max_colors=128:stats_mode=full[p];[b][p]paletteuse=dither=none:diff_mode=rectangle',
    `${root}docs/${name}.gif`,
  ]);

const STORIES = {
  // o cérebro: três peças, uma por vez, com quem as chama e quem elas chamam
  brain: async (page, run) => {
    await run(800);
    for (const name of ['deploy', 'issues', 'Bash']) {
      await choose(page, name);
      await run(2400);
    }
    await tap(page, '#zr');
    await run(900);
  },
  // as conexões de perto
  connections: async (page, run) => {
    await run(500);
    await tap(page, '#zi');
    await run(1000);
    await choose(page, 'code-review');
    await run(4800);
    await tap(page, '#zr');
    await run(1200);
  },
  // o mesmo harness em roda
  wheel: async (page, run) => {
    await run(600);
    await tap(page, '[data-shape=wheel]');
    await run(1800);
    await choose(page, 'ops');
    await run(4800);
    await tap(page, '#zr');
    await tap(page, '[data-shape=brain]');
    await run(1500);
  },
};
const tap = (page, selector) => page.evaluate(q => document.querySelector(q).click(), selector);
const choose = (page, name) =>
  page.evaluate(text => {
    const q = document.getElementById('q');
    q.value = text;
    q.oninput();
    [...document.querySelectorAll('#side .chips [data-id]')]
      .find(
        b =>
          b.textContent
            .replace(/ ×\d+$/, '')
            .split(':')
            .pop()
            .trim() === text,
      )
      .click();
  }, name);

const story = async (name, lang, port) => {
  const page = await open(`http://127.0.0.1:${port}/`, { viewport: { width: 1260, height: 830 } });
  await sleep(1500);
  await page.clock.install();
  await page.clock.pauseAt(Date.now() + 1000);
  await page.addStyleTag({ content: '.stage button { visibility: hidden }' }); // só o mapa entra na gravação
  const area = await page.locator('.stage').boundingBox();
  const folder = `${temporary}/${name}-${lang}`;
  mkdirSync(folder);
  let frame = 0;
  await STORIES[name](page, async ms => {
    for (let t = 0; t < ms; t += STEP) {
      await page.screenshot({ path: `${folder}/${String(frame++).padStart(4, '0')}.png`, clip: area });
      await page.clock.runFor(STEP);
    }
  });
  await page.context().close();
  encode(folder, `${name}-${lang}`, 1000 / STEP);
};
// os cartões repetem a cada 2,4 s: uma onda basta para um laço sem emenda
const cards = async (lang, port) => {
  const page = await open(`http://127.0.0.1:${port}/`, { viewport: { width: 1260, height: 1400 } });
  await page.click('[data-v=cartoes]');
  await sleep(1500);
  const area = await page.locator('#board').boundingBox();
  const folder = `${temporary}/cards-${lang}`;
  mkdirSync(folder);
  for (let i = 0; i < 48; i++) {
    await page.evaluate(ms => {
      for (const a of document.querySelector('#wires').getAnimations({ subtree: true })) {
        a.pause();
        a.currentTime = ms;
      }
    }, i * 50);
    await page.screenshot({ path: `${folder}/${String(i).padStart(4, '0')}.png`, clip: area });
  }
  await page.context().close();
  encode(folder, `cards-${lang}`, 20);
};

await Promise.all(
  [
    ['en', 4796],
    ['pt', 4797],
  ].map(async ([lang, port]) => {
    const home = `${temporary}/home-${lang}`;
    mkdirSync(home);
    execFileSync('python3', [root + 'tests/demo.py', home]);
    await startServer(home, port, {
      dist: `${root}plugin/skills/harness-xray/${lang}/`,
      project: 'dev/shop',
    });
    const wanted = name => !only.length || only.includes(name);
    await Promise.all([
      ...Object.keys(STORIES)
        .filter(wanted)
        .map(name => story(name, lang, port)),
      ...(wanted('cards') ? [cards(lang, port)] : []),
    ]);
  }),
);
process.exit();
