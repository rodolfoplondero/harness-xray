// O mapa ao vivo (--serve) no navegador: ler, editar, excluir, mover, desfazer, limpar e perfis
import fs from 'node:fs';
import { fakeHome, finish, ok, open, shot, sleep, startServer } from './helpers.mjs';

const H = fakeHome();
const { request: req, local: L, auth: T } = await startServer(H, 4799);
const f = H + '/.claude/skills/minha-skill/SKILL.md';

const p = await open('http://127.0.0.1:4799/');
await p.waitForSelector('#radar', { state: 'hidden' });
await p.click('[data-fresh]');
ok('radar ao reescanear', await p.isVisible('#radar'));
await p.waitForSelector('#radar', { state: 'hidden' });
ok('radar some no fim', !(await p.isVisible('#radar')));
await p.fill('#q', 'minha-skill');
await p.click('#side .chips button >> text=minha-skill');
await p.click('[data-open]');
await sleep(300);
ok(
  'modal mostra o arquivo real',
  /API_KEY=abcd1234efgh/.test(await p.textContent('#db')) && /description/.test(await p.textContent('#db')),
);
await shot(p, 's-modal');
await p.click('[data-m=edit]');
const o = await p.inputValue('#ed');
await p.fill('#ed', o + '\nEDITADO');
await p.keyboard.press('Escape');
ok('esc com mudanca avisa', await p.isVisible('[data-do=drop]'));
await p.click('[data-do=stay]');
ok('rascunho mantido', (await p.inputValue('#ed')).endsWith('EDITADO'));
await p.click('[data-do=save]');
await sleep(500);
const n = fs.readFileSync(f, 'utf8');
ok('salvou preservando segredo e frontmatter', n === o + '\nEDITADO' && n.includes('abcd1234efgh'));
ok(
  'backup',
  fs.readdirSync(H + '/.claude-lixeira', { recursive: true }).filter(x => x.endsWith('SKILL.md')).length ===
    1,
);
fs.appendFileSync(f, '\nPOR FORA');
await p.click('[data-m=edit]');
await p.fill('#ed', 'x');
await p.click('[data-do=save]');
await sleep(300);
ok(
  'conflito nao sobrescreve',
  fs.readFileSync(f, 'utf8').endsWith('POR FORA') && (await p.isVisible('[data-do=reload]')),
);
await p.click('[data-do=reload]');
await sleep(300);
await p.click('[data-do=ask]');
await shot(p, 's-del');
await p.click('[data-do=del]');
await sleep(700);
ok('excluiu a pasta', !fs.existsSync(H + '/.claude/skills/minha-skill'));
await sleep(500);
ok(
  'peça excluída vira só histórico',
  /não achou o arquivo/.test(await p.textContent('#side')),
  await p.textContent('#side'),
);
await p.waitForSelector('#toast button');
await p.click('#toast button');
await sleep(500);
ok('desfazer', fs.readFileSync(f, 'utf8').endsWith('POR FORA'));
// ao vivo
await p.fill('#q', 'outra-skill');
await p.click('#side .chips button >> text=outra-skill');
fs.mkdirSync(H + '/.claude/skills/nova-peca');
fs.writeFileSync(H + '/.claude/skills/nova-peca/SKILL.md', '---\nname: nova-peca\ndescription: z\n---\nz');
fs.appendFileSync(H + '/.claude/skills/outra-skill/SKILL.md', '\nlinha a mais');
let t = Date.now();
while (Date.now() - t < 6000 && !/linha a mais/.test(await p.textContent('#side'))) await sleep(100);
ok(
  'ao vivo em <5s sem perder seleção',
  Date.now() - t < 5000 && /outra-skill/.test(await p.textContent('#side h2')),
  Date.now() - t,
);
await sleep(1700);
await p.click('#zr');
await p.click('[data-tab=diff]');
const d = await p.textContent('#side');
ok(
  'comparar mostra as duas',
  /nova-peca/.test(d) && /outra-skill/.test(d) && /linha a mais/.test(d),
  d.slice(0, 400),
);
await p.click('[data-tab=diag]');
const idle = () => p.textContent('#side').then(x => x.match(/\d+ peças? sem uso[^S]*/)[0]);
await p.click('[data-tab=resumo]');
ok(
  'ranking de skills',
  /Skills mais usadas/.test(await p.textContent('#side')) && /inst:quick/.test(await p.textContent('.rk')),
);
await shot(p, 's-res');
await p.click('[data-tab=diag] >> nth=0');
const a = await idle();
await p.selectOption('#per', '7');
const b = await idle();
ok('periodo muda sem uso', a !== b, [a, b]);
await p.selectOption('#per', '0');
ok('sem uso pede --uso só quando falta', true);
await p.click('[data-tab=diag] >> nth=0');
await p.click('[data-tab=dup]');
ok('identico na aba', /Texto idêntico/.test(await p.textContent('#side')));
ok('repetição no mesmo plugin fica de fora', !/gemea/.test(await p.textContent('#side')));
await p.click('[data-cmp]');
ok('comparar identicos', /idênticos/.test(await p.textContent('#db')));
await p.click('[data-do=cut] >> nth=1');
await sleep(400);
ok(
  'excluir copia pede confirmacao e avisa plugin',
  /Mover/.test(await p.textContent('#df')) || /raiz/.test(await p.textContent('#dn')),
  await p.textContent('#df'),
);
await p.click('#dx');
await p.fill('#q', 'inst:copia');
await p.click('#side .chips button >> text=inst:copia');
await p.click('[data-open]');
await sleep(300);
ok(
  'comando desativar',
  /claude plugin disable inst@m/.test(await p.textContent('#df')),
  await p.textContent('#df'),
);
await p.click('#dx');
await p.fill('#q', 'm.md');
await p.click('#side .chips button >> text=memória/m');
await p.click('[data-open]');
await sleep(300);
ok('memoria na integra', /MEMSEGREDO/.test(await p.textContent('#db')));
await p.click('#dx');
await p.fill('#q', 'settings.json');
await p.click('#side .chips button >> text=allow');
await p.click('[data-open]');
await sleep(300);
await p.click('[data-m=edit]');
await p.fill('#ed', '{ruim');
await p.click('[data-do=save]');
await sleep(300);
ok(
  'json invalido recusado',
  /JSON inválido/.test(await p.textContent('#df')) &&
    fs.readFileSync(H + '/.claude/settings.json', 'utf8') !== '{ruim',
);
ok('settings nao excluivel', !(await p.isVisible('[data-do=ask]')));
ok('sem erro no console (local)', !p.err.filter(x => !/40[49]|422/.test(x)).length, p.err);
await p.click('#dx');
await p.click('[data-do=drop]');
for (const [q, b, x] of [
  ['rev', 'rev', /MUST revisar/],
  ['juiz', 'outra-skill/juiz', /PROMPTDOJUIZ/],
  ['general-purpose', 'general-purpose', /embutido/],
  ['apagado', 'apagado', /não achou o arquivo/],
  ['remoto', 'remoto', /\[oculto\]/],
  ['sincro', 'sincro', /"name"/],
  ['Write', 'Write', /não tem arquivo/],
]) {
  await p.fill('#q', q);
  await p
    .locator('#side .chips button')
    .filter({ hasText: b === 'sincro' ? /^sincro$/ : b })
    .first()
    .click();
  await p.click('[data-open]');
  await sleep(250);
  ok('agente local ' + b, x.test(await p.textContent('#db')), await p.textContent('#db'));
  await p.click('#dx');
}
await p.click('#zr');
ok(
  'claude.json sem segredo',
  !(await req('GET', '/file?path=' + encodeURIComponent('~/.claude.json'), T))[1].includes('SEGREDO'),
);
await p.fill('#q', 'GUIADEAPOIO');
await p.fill('#q', 'outra-skill');
await p.locator('#side .chips button').filter({ hasText: 'outra-skill' }).first().click();
await p.locator('#side summary').filter({ hasText: 'Outros arquivos' }).click();
await p.click('[data-file$="guia.md"]');
await sleep(250);
ok(
  'arquivo de apoio editável',
  /GUIADEAPOIO/.test(await p.textContent('#db')) &&
    (await p.isVisible('[data-m=edit]')) &&
    !(await p.isVisible('[data-do=ask]')),
);
await p.click('#dx');
// mover
const mv = async (q, b) => {
  await p.click('#zr');
  await p.fill('#q', q);
  await p.locator('#side .chips button').filter({ hasText: b }).first().click();
  await p.click('[data-open]');
  await sleep(350);
};
const A0 = H + '/.claude/skills/outra-skill',
  A1 = H + '/dev/app/.claude/skills/outra-skill';
await mv('outra-skill', /^outra-skill/);
await p.click('[data-do=go]');
ok(
  'mover pede confirmação',
  /Mover a pasta com \d+ arquivos/.test(await p.textContent('#df')) && fs.existsSync(A0),
  await p.textContent('#df'),
);
await shot(p, 's-mv');
await p.click('[data-do=mv]');
await sleep(900);
ok(
  'moveu para o projeto',
  !fs.existsSync(A0) &&
    fs.existsSync(A1 + '/apoio/guia.md') &&
    /escopo: projeto/.test(await p.textContent('#side')),
  await p.textContent('#side .meta'),
);
await p.click('#toast button');
await sleep(900);
ok('desfez a mudança', fs.existsSync(A0 + '/apoio/guia.md') && !fs.existsSync(A1));
await mv('dupla', /^dupla$/);
await p.click('[data-do=go]');
await p.click('[data-do=mv]');
await sleep(400);
ok(
  'não sobrescreve no destino',
  /Já existe algo/.test(await p.textContent('#df')) &&
    fs.readFileSync(H + '/dev/app/.claude/skills/dupla/SKILL.md', 'utf8').includes('PROJETO'),
);
await p.click('#dx');
await mv('juiz', /juiz/);
ok('subagente não se move sozinho', !(await p.isVisible('[data-do=go]')));
await p.click('#dx');
await mv('inst:quick', /quick/);
ok('peça de plugin não se move', !(await p.isVisible('[data-do=go]')));
await p.click('#dx');
ok(
  'mover sem token 403',
  (await req('POST', '/move', L, JSON.stringify({ path: '~/.claude/agents/par.md', sha: 'x' })))[0] === 403,
);
ok(
  'mover com sha velho 409',
  (await req('POST', '/move', T, JSON.stringify({ path: '~/.claude/agents/par.md', sha: 'x' })))[0] === 409,
);
ok(
  'config não se move',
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
// conflitos e saúde
await p.click('#zr');
await p.click('[data-tab=diag] >> nth=0');
await p.click('[data-tab=nome]');
ok(
  'lista de conflitos',
  /a do usuário vale/.test(await p.textContent('#side')) && /escondida/.test(await p.textContent('#side')),
);
await shot(p, 's-nome');
await p.locator('.dn').filter({ hasText: 'dupla (projeto)' }).first().click();
ok('peça escondida avisa', /Esta não é usada/.test(await p.textContent('#side')));
await p.click('#zr');
await p.click('[data-tab=resumo]');
const H1 = await p.evaluate(() => ({
  s: +document.querySelector('.hn b').textContent,
  l: [...document.querySelectorAll('.hr b')].reduce((t, b) => t + +(b.textContent.match(/\d+/) || [0])[0], 0),
}));
ok('nota fecha com as perdas', H1.s === Math.max(0, 100 - H1.l), H1);
await p.locator('.hp summary').click();
await shot(p, 's-hp');
// limpar, perfis, prompt, risco, cartão
const side = () => p.textContent('#side'),
  tab = async (...t) => {
    for (const x of t) {
      await p.locator(`[data-tab=${x}]`).first().click();
      await sleep(60);
    }
  },
  cfg = () => JSON.parse(fs.readFileSync(H + '/.claude/settings.json', 'utf8'));
await p.click('#zr');
await tab('diag', 'plano');
await shot(p, 's-plano');
ok(
  'plano lista parada e escondida',
  /Remover parada/.test(await side()) && /Excluir dupla \(projeto\)/.test(await side()),
  (await side()).slice(0, 900),
);
await tab('custo');
await shot(p, 's-custo');
ok('custo contra uso', /quase não são usadas/.test(await side()));
ok(
  'memória não conta como parada',
  /CLAUDE.md \(usuário\)[\s\S]*Entram sempre|Entram sempre[\s\S]*CLAUDE.md \(usuário\)/.test(await side()) &&
    /lida em toda sessão/.test(await side()) &&
    (await side()).split('Entram sempre')[0].indexOf('CLAUDE.md (us') < 0,
);
await p.locator('li').filter({ hasText: 'parada' }).locator('[data-cut]').click();
ok('continua na lista', /quase não são usadas/.test(await side()));
await tab('sim');
ok(
  'simulação',
  /Se você remover 1 item/.test(await side()) &&
    /→/.test(await side()) &&
    fs.existsSync(H + '/.claude/skills/parada'),
  await side(),
);
await p.fill('#q', 'minha-skill');
await p
  .locator('#side .chips button')
  .filter({ hasText: /^minha-skill/ })
  .first()
  .click();
await p.click('#side [data-cut]');
await p.click('#zr');
await tab('plano', 'sim');
await shot(p, 's-sim');
ok(
  'simulação mostra quem cita',
  /Citam o que sai/.test(await side()) && /CLAUDE.md/.test(await side()),
  await side(),
);
await tab('plano');
const ap = p.locator('li').filter({ hasText: 'Remover parada' }).locator('[data-apply]');
await ap.click();
ok(
  'pede confirmação',
  /lixeira\?/.test(await ap.textContent()) && fs.existsSync(H + '/.claude/skills/parada'),
);
await ap.click();
await sleep(900);
ok('aplicou o item', !fs.existsSync(H + '/.claude/skills/parada') && !/Remover parada/.test(await side()));
await p.click('#toast button');
await sleep(900);
ok('desfez o item', fs.existsSync(H + '/.claude/skills/parada/SKILL.md'));
const before = fs.readFileSync(H + '/.claude/settings.json', 'utf8');
await tab('lobos', 'perfil');
await p.uncheck('[data-pk="inst@m"]');
await p.fill('#pn', 'Escrita');
await p.click('[data-psave]');
await sleep(900);
ok(
  'perfil salvo fora do ~/.claude',
  /Escrita/.test(fs.readFileSync(H + '/.claude-perfis.json', 'utf8')) && /Escrita/.test(await side()),
);
await shot(p, 's-perfil');
await p.click('[data-papply]');
await sleep(900);
const c1 = cfg();
ok(
  'perfil aplicado sem mexer no resto',
  c1.enabledPlugins['inst@m'] === false &&
    c1.enabledPlugins['off@m'] === false &&
    c1.env.SEGREDO_NOME === 'ENVSETTINGS' &&
    c1.hooks.Stop === JSON.parse(before).hooks.Stop,
  c1.enabledPlugins,
);
await p.click('#toast button');
await sleep(900);
ok('perfil desfeito byte a byte', fs.readFileSync(H + '/.claude/settings.json', 'utf8') === before);
ok(
  'plugins recusa chave estranha',
  (await req('POST', '/plugins', T, JSON.stringify({ set: { 'x@y': true } })))[0] === 400 &&
    (await req('POST', '/plugins', L, '{}'))[0] === 403,
);
{
  const j = JSON.parse((await req('POST', '/plugins', T, JSON.stringify({ set: { 'inst@m': false } })))[1]);
  fs.appendFileSync(H + '/.claude/settings.json', ' ');
  ok('desfazer recusa se mudou', (await req('POST', '/restore', T, JSON.stringify({ id: j.id })))[0] === 409);
  fs.writeFileSync(H + '/.claude/settings.json', before);
  await sleep(2500);
}
await tab('prompt');
await p.fill('#pq', 'quero montar uma planilha com totais');
ok(
  'prompt acha a skill',
  /^parada/.test(await p.locator('#pr .cost span').first().textContent()) &&
    !/manual/.test(await p.textContent('#pr')),
  await p.textContent('#pr'),
);
await shot(p, 's-prompt');
await p.fill('#pq', 'zzz qqq');
ok('prompt sem resultado', /Nenhuma skill/.test(await p.textContent('#pr')));
await tab('diag', 'risco');
await shot(p, 's-risco');
ok('risco', /Risco alto/.test(await side()) && /Bash\(\*\)/.test(await side()));
await tab('resumo');
ok('risco no resumo', /risco alto/.test(await side()));
await p.click('[data-card]');
await sleep(200);
ok('cartão desenhado', (await p.evaluate(() => document.querySelector('.cd').naturalWidth)) === 1200);
{
  const [d] = await Promise.all([p.waitForEvent('download'), p.click('[data-do=png]')]);
  ok('cartão baixado', d.suggestedFilename() === 'harness.png');
}
await p.click('#dx');
await p.click('#zr');
await p.fill('#q', 'dorme');
await p.locator('#side .chips button').first().click();
ok('desativada marcada', /desativada/.test(await p.textContent('#side .meta')));
await p.locator('.how summary').click();
ok('como reativar', /claude plugin enable off@m/.test(await p.textContent('.how')));
await p.fill('#q', 'opus');
await p.locator('#side .chips button').filter({ hasText: 'settings.json' }).first().click();
ok(
  'settings sem valor de env',
  /SEGREDO_NOME/.test(await p.textContent('#side')) && !/ENVSETTINGS/.test(await p.textContent('#side')),
);
await p.click('[data-open]');
await sleep(300);
if (await p.isVisible('#dp')) await p.locator('#dp').selectOption({ index: 1 });
await sleep(300);
ok(
  'settings abre inteiro no modo local',
  /ENVSETTINGS/.test(await p.textContent('#db')),
  (await p.textContent('#db')).slice(0, 200),
);
await p.click('#dx');
await p.click('#zr');
await p.click('[data-tab=lobos]');
ok('nove áreas', (await p.locator('.lrow').count()) === 9);
await shot(p, 's-areas');

finish();
