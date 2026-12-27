// Codex e Copilot no mapa, erros de estrutura, o que mudou fora do mapa e o repositório antes de instalar
import { writeFileSync } from 'node:fs';
import { fakeHome, finish, ok, open, shot, sleep, startServer } from './helpers.mjs';

const home = fakeHome('fixture_apps.py');
await startServer(home, 4794);
const p = await open('http://127.0.0.1:4794/');
const side = () => p.textContent('#side');

ok('filtro com os três apps', (await p.locator('#bar [data-app]').count()) === 4);
ok('avisa de quem é a nota', /são do Claude Code/.test(await side()));
await shot(p, 'a-todos');
const total = await p.evaluate(() => document.getElementById('sub').textContent);
await p.click('[data-app=codex]');
ok('filtro troca o mapa', total !== (await p.textContent('#sub')));
ok('nota do Codex', !/são do Claude Code/.test(await side()) && (await p.isVisible('.hn b')));
await shot(p, 'a-codex');
await p.fill('#q', 'revisor');
await p.click('#side .chips button >> text=revisor (Codex)');
ok('peça do Codex mostra o app', /Agente, Codex/.test(await side()), await side());
await p.click('#side [data-open]');
await sleep(300);
ok('abre o arquivo do Codex', /developer_instructions/.test(await p.textContent('#db')));
await p.click('#dx');
await p.fill('#q', '');
await p.click('[data-app=copilot]');
await p.click('[data-tab=diag]');
ok('diagnóstico do Copilot', !p.err.length, p.err);
await p.click('[data-app=""]');

await p.click('[data-tab=diag]');
await p.click('[data-tab=estr]');
const found = await side();
ok('delegação quebrada', /chama-ninguem chama fantasma/.test(found), found);
ok('delegação circular', /ciclo-(um|dois) → ciclo-(um|dois) → ciclo-/.test(found), found);
ok('só citar não é ciclo', !/so-cita/.test(found), found);
const cards = await p.locator('.fd').allTextContents();
const of = title => cards.find(x => x.startsWith(title)) || '';
ok('ninguém consegue chamar', /trancada/.test(of('Ninguém')), cards);
ok(
  'revisor que escreve',
  /code-reviewer/.test(of('Revisor')) && !/safe-reviewer/.test(of('Revisor')),
  of('Revisor'),
);
ok('skill órfã', /perdida/.test(of('Skill órfã')) && !/ciclo/.test(of('Skill órfã')), of('Skill órfã'));
await shot(p, 'a-estrutura');

// uma mudança feita fora do mapa vira alerta; a feita por ele, não
await p.click('[data-tab=diff]');
ok('começa sem novidade', /Nada mudou fora deste mapa/.test(await side()));
writeFileSync(home + '/hooks/ok.sh', 'echo outro');
await p.waitForSelector('[data-seen]', { timeout: 15000 });
ok(
  'hook alterado pede conferência',
  /Confira \(1\)[^]*PreToolUse[^]*comando, script/.test(await side()),
  await side(),
);
await shot(p, 'a-mudou');
await p.click('[data-tab=resumo]');
ok('alerta no resumo', /1 mudança para conferir/.test(await p.textContent('.pt >> nth=0')));
await p.fill('#q', 'perdida');
await p.click('#side .chips button >> text=perdida');
await p.click('[data-open]');
await p.click('[data-m=edit]');
await p.fill('#ed', '---\nname: perdida\ndescription: Faz algo novo.\n---\nmudei\n');
await p.click('[data-do=save]');
await sleep(1200);
await p.click('#dx');
await p.fill('#q', '');
await p.click('[data-tab=diff]');
ok(
  'edição pelo mapa não vira alerta',
  !/perdida/.test((await side()).split('Comparar dois scans')[0].split('Marcar')[0]),
);
await p.click('[data-seen]');
await p.waitForFunction(() => /Nada mudou fora/.test(document.getElementById('side').textContent));
ok('marcar como visto limpa a lista', true);

// o repositório chega pronto do servidor; aqui a resposta é inventada
const node = (type, name, more) => ({ id: `${type}:${name}`, type, name, description: '', ...more });
const answer = {
  version: 2,
  audit: true,
  title: 'dono/nome',
  repo: { name: 'dono/nome', ref: '', plugins: 1, outside: ['<img src=x onerror=alert(1)>'] },
  nodes: [
    node('plugin', 'novo', { paths: ['dono/nome'] }),
    node('skill', 'novo:minha-skill', { tokens: 40, body: '<script>window.furo=1</script>' }),
    node('hook', 'Stop', { risks: [{ level: 'high', text: 'baixa um script' }], handlers: [{}] }),
  ],
  edges: [{ source: 'plugin:novo', target: 'skill:novo:minha-skill', kind: 'contains' }],
  conflicts: [],
};
await p.route('**/repo', r => r.fulfill({ json: answer }));
await p.click('[data-tab=prompt]');
await p.click('[data-tab=repo]');
await p.fill('#rp', 'dono');
await p.click('[data-repo]');
ok('nome incompleto não sai da página', /Escreva dono\/nome/.test(await p.textContent('#rm')));
await p.fill('#rp', 'dono/nome');
await p.click('[data-repo]');
await p.waitForSelector('[data-mine]');
const shown = await side();
ok('custo e risco do repositório', /~40 tokens/.test(shown) && /1 sinal de risco alto/.test(shown), shown);
ok('nome que já existe', /1 nome que você já tem/.test(shown), shown);
ok(
  'texto do repositório não vira HTML',
  !(await p.evaluate(() => window.furo || document.querySelector('#side img'))),
);
await shot(p, 'a-repo');
writeFileSync(home + '/hooks/ok.sh', 'echo mais um');
await sleep(3500);
ok('mudança no disco não troca o mapa do repositório', await p.isVisible('[data-mine]'));
await p.click('[data-mine]');
await p.waitForFunction(() => !document.querySelector('[data-mine]'));
ok('volta ao meu mapa', (await p.locator('#bar [data-app]').count()) === 4);
ok('sem erro', !p.err.length, p.err);
{
  const phone = await open('http://127.0.0.1:4794/', {
    viewport: { width: 390, height: 800 },
    isMobile: true,
  });
  await phone.click('.ap [data-app=codex]');
  ok(
    'no celular, o filtro fica junto das abas',
    /do Codex|Codex/.test(await phone.textContent('.ap [aria-pressed=true]')),
  );
  const wide = await phone.evaluate(() => document.documentElement.scrollWidth);
  ok('no celular, nada passa da largura', wide <= 390, wide);
  await shot(phone, 'a-celular');
  ok('celular sem erro', !phone.err.length, phone.err);
}
{
  // o que é do projeto separado do que é do usuário
  const page = await open('http://127.0.0.1:4794/');
  const read = () => page.textContent('#tiles');
  await page.click('[data-v=cartoes]');
  const [every, user, project] = (await page.locator('#bar [data-reach]').allTextContents()).map(
    x => +x.replace(/\D/g, ''),
  );
  ok('escopo: três filtros com contagem', every > user + project && user && project, [every, user, project]);
  ok('escopo: a legenda explica a marca', await page.isVisible('#bar .key.pj'));
  await page.click('#bar [data-reach=project]');
  ok(
    'escopo: cartões só do projeto',
    new RegExp(`${project} peças do projeto`).test(await read()),
    await read(),
  );
  const rows = page.locator('#tiles .br');
  ok(
    'escopo: toda linha é do projeto',
    (await rows.count()) && (await rows.count()) === (await page.locator('#tiles .br .pj').count()),
  );
  await page.click('[data-tab=lobos]');
  const counts = await page.locator('.lrow b:last-child').allTextContents();
  ok('escopo: lista de peças filtrada', counts.reduce((t, x) => t + (+x || 0), 0) === project, counts);
  await page.fill('#q', 'config.toml');
  ok(
    'escopo: busca só no projeto',
    /projeto/.test(await page.textContent('#side')) &&
      !/\(usuário\)/.test(await page.textContent('#side .chips')),
    await page.textContent('#side'),
  );
  await page.locator('#side .chips button').first().click();
  ok('escopo: ficha diz de quem é', /escopo: projeto/.test(await page.textContent('#side .meta')));
  await page.fill('#q', '');
  await page.click('#bar [data-reach=user]');
  ok('escopo: nada do projeto no usuário', !(await page.locator('#tiles .br .pj').count()));
  await page.click('#bar [data-reach=""]');
  ok('escopo: tudo volta', new RegExp(`${every} peças<`).test(await page.innerHTML('#tiles')));
  ok('escopo: sem erro', !page.err.length, page.err);
}
finish();
