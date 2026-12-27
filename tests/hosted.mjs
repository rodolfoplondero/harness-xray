// A página sem servidor, com um harness.json de exemplo: só leitura, gestos, celular e XSS
import { copyFileSync, mkdirSync } from 'node:fs';
import { DIST, fakeHome, finish, ok, open, scan, serveFolder, shot, sleep } from './helpers.mjs';

const home = fakeHome();
const site = home + '/site';
mkdirSync(site);
copyFileSync(DIST + 'harness-xray.html', site + '/index.html');
copyFileSync(DIST + 'scan_harness.py', site + '/scan_harness.txt');
scan(home, site + '/sessao.json');
await serveFolder(site, 4801);
const U = 'http://example.test:4801/';
{
  const p = await open(U, { colorScheme: 'dark' });
  ok('radar ao gerar o mapa', await p.isVisible('#radar'));
  await p.waitForSelector('#radar', { state: 'hidden' });
  ok('sessao carregada', /[67]\d peças/.test(await p.textContent('#sub')), await p.textContent('#sub'));
  await shot(p, 's-dark');
  await p.context().close();
}
{
  const p = await open(U);
  const drawn = () => p.evaluate(() => document.getElementById('cv').toDataURL());
  const brain = await drawn();
  await p.fill('#q', 'CLAUDE.md');
  await p.click('#side .chips button >> text=CLAUDE.md (usuário)');
  await p.click('[data-shape=wheel]');
  await sleep(900);
  ok('roda mantém a peça aberta', /CLAUDE\.md/.test(await p.textContent('#side h2')));
  ok('roda redesenha o mapa', brain !== (await drawn()));
  await shot(p, 's-wheel');
  await p.reload();
  await p.waitForSelector('[data-shape=wheel][aria-pressed=true]');
  await p.click('[data-shape=brain]');
  await p.reload();
  await p.waitForSelector('[data-shape=brain][aria-pressed=true]');
  ok('formato sem erro', !p.err.length, p.err);
  await p.context().close();
}
{
  // de perto, cada área à vista continua com o nome, inteiro dentro do mapa
  const p = await open(U, { viewport: { width: 390, height: 800 }, isMobile: true });
  await p.click('[data-v=mapa]');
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
    ok(`nomes das áreas de perto: ${shape}`, names.length > 1, names);
    ok(
      `nomes dentro do mapa: ${shape}`,
      names.every(([, [x, y]]) => x > 0 && x < 390 && y > 0),
      names,
    );
    await p.click('#zr');
  }
  ok('zoom sem erro', !p.err.length, p.err);
  await p.context().close();
}
const p = await open(U);
await shot(p, 's-desk');
ok(
  'resumo com fortes e fracos',
  (await p.locator('.sum .pt').count()) > 6 && /Sem dados/.test(await p.textContent('#side')),
);
await p.click('[data-pt] >> nth=0');
ok('ponto abre peças', (await p.locator('.rk .cost').count()) > 0);
await p.click('#back');
await p.click('[data-tab=diag]');
await p.click('[data-tab=dup]');
await shot(p, 's-dup');
await p.click('li [data-cmp] >> nth=0');
await sleep(200);
await shot(p, 's-cmp');
ok('sem excluir na hospedada', !(await p.isVisible('[data-do=cut]')));
await p.click('#dx');
await p.fill('#q', 'CLAUDE.md');
await p.click('#side .chips button >> text=CLAUDE.md (usuário)');
await p.click('[data-open]');
ok('instruções legíveis', /use minha-skill/.test(await p.textContent('#db')));
ok('sem editar na hospedada', !(await p.isVisible('[data-m=edit]')));
await p.click('#dx');
await p.click('#zr');
for (const [q, b, x] of [
  ['PreToolUse', 'PreToolUse', /matcher/],
  ['outra-skill', /^outra-skill/, /GUIADEAPOIO/],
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
  ok('arquivos de ' + q, x.test(await p.textContent('#db')) && z.every(n => n > 0));
  if (q === 'PreToolUse') await shot(p, 's-hook');
  await p.click('#dx');
}
await p.click('#zr');
await p.click('[data-tab=lobos]');
await p.click('[data-tab=plug]');
ok(
  'lista de plugins',
  (await p.locator('.du>li').count()) === 3 && /sincro/.test(await p.textContent('#side')),
);
await p.locator('.du summary').first().click();
await shot(p, 's-plug');
await p.locator('.du .cost').first().click();
await p.click('#back');
ok('volta à lista de plugins', (await p.locator('.du>li').count()) === 3);
await p.click('[data-tab=resumo]');
// elastico: solta e volta; fps
const box = await p.locator('#cv').boundingBox();
const px = async () =>
  p.evaluate(() => {
    const c = document.getElementById('cv'),
      d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
    let h = 0;
    for (let i = 0; i < d.length; i += 97) h = (h * 31 + d[i]) | 0;
    return h;
  });
// pulsos: correm na seleção, param sozinhos e não existem com movimento reduzido
const lobe = p.locator('[data-lobe=frontal]');
await p.click('[data-tab=lobos]');
await sleep(2500);
await lobe.click();
await sleep(900);
const flow = [await px()];
await shot(p, 's-pulsos');
await sleep(200);
flow.push(await px());
ok('pulsos correm na seleção', flow[0] !== flow[1]);
await sleep(7000);
flow.push(await px());
await sleep(300);
ok('pulsos param sozinhos', flow[2] === (await px()));
await p.click('#zr');
await p.click('[data-tab=resumo]');
{
  const still = await open(U, { reducedMotion: 'reduce' });
  await still.click('[data-tab=lobos]');
  await still.click('[data-lobe=frontal]');
  await sleep(300);
  const image = () => still.evaluate(() => document.getElementById('cv').toDataURL());
  const first = await image();
  await sleep(300);
  ok('sem pulsos com movimento reduzido', first === (await image()));
  await still.click('[data-v=cartoes]');
  ok(
    'cartões: sem pulsos com movimento reduzido',
    !(await still.locator('#wires .head').first().isVisible()),
  );
  await still.context().close();
}
await p.mouse.move(5, 5);
await sleep(900);
// o nome que aparece depende de quem já estava à vista: uma busca vazia recomeça a escolha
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
// acha um nó pelo cursor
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
ok('nó solto volta', h0 !== h1 && h0 === h2, [h0, h1, h2]);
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
console.log('fps zoom (CPU, sem GPU)', fps);
await p.keyboard.press('Escape');
await p.click('[data-tab=lobos]');
await p.click('[data-tab=agt]');
await shot(p, 's-agentes');
ok('galeria: um robô por agente', (await p.locator('.gal .bot').count()) > 1);
await p.locator('.gal button').first().click();
ok('ficha abre pela galeria', (await p.textContent('.sheet')).includes('O que faz'));
{
  // a primeira peça que cita outra mostra o trecho, e o toque nele abre o arquivo no ponto certo
  await p.keyboard.press('Escape');
  await p.click('[data-tab=lobos]');
  await p.click('[data-tab=lobos][aria-pressed]');
  await p.click('#side [data-lobe=frontal]');
  const names = await p.locator('#side .chips button').count();
  for (let i = 0; i < names && !(await p.locator('.qt mark:visible').count()); i++) {
    if (i) await p.click('#back');
    await p.locator('#side .chips button').nth(i).click();
  }
  const passage = p.locator('.qt:has(mark):visible').first();
  ok('conexão: mostra o trecho com o nome marcado', (await passage.count()) === 1);
  await shot(p, 's-trecho');
  await passage.click();
  await p.waitForSelector('#db .here');
  ok('conexão: abre o texto completo no trecho', await p.isVisible('#db .here'));
  await p.click('#dx');
}
await shot(p, 's-ficha');
await p.keyboard.press('Escape');
{
  // plano de ação: o problema entra pelo botão, vira prompt, resiste à recarga e sai
  await p.click('[data-tab=resumo]');
  const add = p.locator('.sum [data-todo]').first();
  await add.click();
  ok('plano: o botão mostra que entrou', (await add.getAttribute('aria-pressed')) === 'true');
  await p.reload();
  await p.click('[data-tab=resumo]');
  await p.locator('.sum [data-tab=acao]').first().click();
  const some = await p.textContent('.ap0');
  ok('plano: continua depois de recarregar', /^Corrija os problemas/.test(some) && some.includes('## 1. '));
  await p.click('[data-fill]');
  const every = await p.textContent('.ap0');
  ok('plano: aceita todos', every.length > some.length && !(await p.locator('[data-fill]').count()));
  ok(
    'plano: sem dado secreto no prompt',
    !/SEGRED|SENHA|ghp_|undefined|\[object/.test(every),
    every.match(/.{40}(SEGRED|SENHA|ghp_|undefined|\[object)/),
  );
  await shot(p, 's-plano-acao');
  await p.locator('[data-drop]').first().click();
  ok('plano: tira um', (await p.locator('[data-fill]').count()) === 1);
  await p.click('[data-empty]');
  ok('plano: esvazia', !(await p.locator('.ap0').count()));
}
await p.click('[data-v=cartoes]');
await sleep(300);
await shot(p, 's-cartoes');
ok('cartões: um por área', (await p.locator('.tile').count()) === 9);
ok('cartões: um fio por área', (await p.locator('#wires circle').count()) === 9);
ok(
  'cartões: todo fio pulsa',
  (await p.locator('#wires .head').count()) === 9 && (await p.locator('#wires.live').count()) === 1,
);
ok(
  'cartões: avisos antes da lista, com total no centro',
  (await p.locator('.tw ~ .br').count()) > 0 && /^\d+ para revisar$/.test(await p.textContent('.hub em')),
);
{
  // sem toque nem rolagem, os pulsos continuam depois do limite que vale para o mapa
  const head = () =>
    p
      .locator('#wires .head')
      .first()
      .evaluate(el => [getComputedStyle(el).opacity, getComputedStyle(el).strokeDashoffset]);
  await sleep(9000);
  const a = await head();
  await sleep(130);
  const b = await head();
  ok('cartões: pulsos não param sozinhos', a[0] > 0 && b[0] > 0 && a[1] !== b[1], [a, b]);
  // em qualquer instante, todos andaram a mesma fração do fio
  const parts = await p.evaluate(() =>
    [...document.querySelectorAll('#wires .head')].map(el => {
      const { strokeDasharray, strokeDashoffset } = getComputedStyle(el);
      const [dash, gap] = strokeDasharray.split(', ').map(parseFloat);
      return [(dash - parseFloat(strokeDashoffset)) / (dash + gap), (dash + gap) / el.getTotalLength()];
    }),
  );
  ok(
    'cartões: todos os pulsos saem e chegam juntos',
    parts.every(([went, whole]) => Math.abs(went - parts[0][0]) < 0.01 && Math.abs(whole - 1 / 3) < 0.01),
    parts,
  );
}
ok('cartões no lugar do mapa', !(await p.isVisible('#cv')));
const name = (await p.locator('.br span').first().textContent()).trim();
await p.locator('.br').first().click();
ok('cartões: peça abre ao lado', (await p.textContent('#side h2')).includes(name), name);
await p.click('[data-map]');
ok(
  'cartões: volta ao mapa na peça',
  (await p.isVisible('#cv')) && (await p.textContent('#side h2')).includes(name),
);
ok('desktop sem erro', !p.err.length, p.err);
await p.context().close();
// celular
const m = await open(U, {
  viewport: { width: 390, height: 800 },
  isMobile: true,
  hasTouch: true,
  deviceScaleFactor: 2,
});
const near = (a, b) => Math.abs(a - b) < 3;
const wide = () => m.evaluate(() => document.documentElement.scrollWidth);
ok('390 sem rolagem', (await wide()) === 390, await wide());
await shot(m, 'm-lista');
ok('abre na lista', !(await m.isVisible('#cv')));
await shot(m, 'm-lista', { fullPage: true });
await m.tap('[data-tab=diag]');
await m.tap('[data-tab=dup]');
await sleep(100);
await shot(m, 'm-dup');
await m.tap('[data-tab=lobos]');
await m.tap('[data-tab=plug]');
await shot(m, 'm-plug');
await m.tap('[data-tab=diag]');
await m.tap('[data-tab=dup]');
await m.locator('.du .dn').first().tap();
await sleep(150);
ok('lista abre no modal', (await m.textContent('#db')).length > 20);
await m.tap('#dx');
await m.tap('[data-tab=diag] >> nth=0');
await m.evaluate(() => scrollTo(0, 900));
await m.locator('#side .chips button').nth(4).tap();
await sleep(200);
await shot(m, 'm-peca');
await m.tap('#back');
await sleep(200);
ok('volta ao mesmo ponto da lista', (await m.evaluate(() => scrollY)) > 400, await m.evaluate(() => scrollY));
await m.tap('[data-tab=diag] >> nth=0');
await m.tap('[data-tab=dup]');
await m.locator('[data-cmp]').nth(0).tap();
await sleep(200);
await shot(m, 'm-cmp');
await m.tap('#dx');
await m.locator('[data-mark]').first().tap();
await sleep(900);
await shot(m, 'm-mapa');
ok('ver no mapa abre o mapa', await m.isVisible('#cv'));
ok('390 mapa', (await wide()) === 390, await wide());
await m.tap('[data-v=cartoes]');
await sleep(300);
await shot(m, 'm-cartoes');
ok('390 cartões', (await wide()) === 390, await wide());
{
  // cada trilho pulsa em um só sentido: um leva do centro às áreas chamadas, o outro traz de quem age
  const ways = await m.evaluate(() => {
    const out = {};
    for (const d of document.querySelectorAll('#wires .head')) {
      const line = d
        .getAttribute('d')
        .slice(1)
        .split('L')
        .map(p => p.split(' ').map(Number));
      line.slice(1).forEach(([x, y], i) => {
        if (x === line[i][0]) (out[Math.round(x)] ??= []).push(y > line[i][1] ? 'desce' : 'sobe');
      });
    }
    return Object.values(out).map(l => [...new Set(l)].join());
  });
  ok('cartões: um sentido por trilho', ways.sort().join('|') === 'desce|sobe', ways);
}
await m.tap('[data-lobe=frontal]');
ok('cartões: área abre na página', await m.locator('#side').getByText('Skills e comandos').isVisible());
ok('cartões: detalhe toma o lugar dos cartões', !(await m.isVisible('#board')));
await m.tap('#back');
ok('cartões: detalhe fecha', !(await m.isVisible('#side')));
await m.tap('[data-v=lista]');
await m.tap('[data-tab=lobos]');
await m.tap('#side [data-lobe=occipital]');
await shot(m, 'm-ag');
for (const [b, x] of [
  ['juiz', /PROMPTDOJUIZ/],
  [/^Plan/, /embutido/],
]) {
  await m.locator('#side :is(.chips, .gal) button').filter({ hasText: b }).first().tap();
  await m.tap('[data-open]');
  await sleep(150);
  await shot(m, `m-ag-${String(b).length}`);
  ok('agente hospedado ' + b, x.test(await m.textContent('#db')));
  await m.tap('#dx');
  await m.tap('#back');
}
await m.fill('#q', 'parada');
await m.locator('#side .chips button').first().tap();
await m.tap('[data-map]');
await sleep(900);
await shot(m, 'm-no');
{
  const map = await m.locator('.stage').boundingBox(),
    detail = await m.locator('#side').boundingBox();
  ok('celular: detalhe fica abaixo do mapa', near(detail.y, map.y + map.height), [map, detail]);
  // o dedo sobre o mapa inteiro rola a página
  const touch = await m.context().newCDPSession(m),
    send = (type, y) =>
      touch.send('Input.dispatchTouchEvent', { type, touchPoints: y ? [{ x: 200, y }] : [] }),
    before = await m.evaluate(() => scrollY);
  await send('touchStart', 300);
  for (let y = 280; y >= 60; y -= 20) await send('touchMove', y);
  await send('touchEnd');
  await sleep(400);
  const after = await m.evaluate(() => scrollY);
  ok('celular: arrastar no mapa rola a página', after - before > 100, [before, after]);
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
await m.tap('[data-v=lista]');
ok('importar: começa recolhido', !(await m.isVisible('#paste')));
await m.tap('.imp > summary');
await m.fill('#paste', JSON.stringify(g));
await m.tap('#load');
await sleep(300);
for (const t of [
  'resumo',
  'diag',
  'dup',
  'risco',
  'plano',
  'custo',
  'sim',
  'prompt',
  'lobos',
  'plug',
  'diff',
]) {
  await m.locator(`[data-tab=${t}]`).first().tap();
  await sleep(80);
  if (t === 'diff') await m.tap('[data-base]');
}
await m.locator('[data-tab=diag]').first().tap();
await m.tap('[data-tab=dup]');
await m.locator('[data-cmp]').first().tap();
await m.tap('#dx');
await m.locator('#side [data-doc]').first().tap();
await m.tap('#dx');
await m.locator('.dn[data-file]').first().tap();
await sleep(100);
await m.tap('#dx');
await m.tap('[data-tab=lobos]');
await m.tap('[data-lobe=frontal]');
await m.locator('#side [data-id="a\\""], #side [data-id^="a"]').first().tap();
await m.locator('#side summary').filter({ hasText: 'Outros arquivos' }).tap();
await m.locator('.chips [data-file]').first().tap();
await sleep(100);
await m.tap('#dx');
await m.tap('[data-open]');
await m.tap('[data-m=raw]');
await sleep(300);
ok('sem XSS', !(await m.evaluate(() => window.PWN)));
ok('celular sem erro', !m.err.length, m.err);
finish();
