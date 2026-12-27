// A versão em inglês: abre ao vivo, passa pelas abas e não mostra texto em português
import { fakeHome, finish, ok, open, shot, sleep, startServer } from './helpers.mjs';

const home = fakeHome();
await startServer(home, 4793, {
  dist: new URL('../plugin/skills/harness-xray/en/', import.meta.url).pathname,
});
const page = await open('http://127.0.0.1:4793/', { locale: 'en-US' });
const graph = await page.evaluate(() => fetch('harness.json').then(r => r.text()));
ok(
  'segredo escondido em inglês',
  graph.includes('[hidden]') && !graph.includes('[oculto]'),
  graph.slice(0, 200),
);
ok('lang', (await page.getAttribute('html', 'lang')) === 'en');
// As peças do HOME falso têm nomes e textos em português: o que elas trazem fica fora da procura
const interfaceText = () =>
  page.evaluate(() => {
    const copy = document.getElementById('side').cloneNode(true);
    copy
      .querySelectorAll('.chips button, .cost span:first-child, code, .txt, small.wh')
      .forEach(x => x.remove());
    return copy.textContent;
  });
const portuguese =
  /\b(não|você|peças?|nenhuma?|sem|para|uma?|dias|chamadas?|sessão|custo|arquivos?|projeto|usuário|de|em|com|e)\b/i;
const tabs = [
  'resumo',
  'diag',
  'acao',
  'dup',
  'nome',
  'risco',
  'plano',
  'custo',
  'sim',
  'prompt',
  'lobos',
  'plug',
  'perfil',
  'diff',
];
for (const tab of tabs) {
  await page.locator(`[data-tab=${tab}]`).first().click();
  await sleep(80);
  const text = await interfaceText();
  ok(
    `aba ${tab} em inglês`,
    !portuguese.test(text),
    text.match(portuguese) &&
      text.slice(Math.max(0, text.search(portuguese) - 80), text.search(portuguese) + 80),
  );
  await shot(page, `en-${tab}`);
}
ok(
  'página em inglês',
  !portuguese.test(
    await page.evaluate(() =>
      [...document.querySelectorAll('.imp p, .imp h2, .imp button, .imp summary')]
        .map(x => x.textContent)
        .join(' '),
    ),
  ),
  (
    await page.evaluate(() =>
      [...document.querySelectorAll('.imp p, .imp h2, .imp button, .imp summary')]
        .map(x => x.textContent)
        .join(' '),
    )
  ).match(portuguese),
);
await page.fill('#q', 'minha-skill');
await page.click('#side .chips button >> text=minha-skill');
await page.click('[data-open]');
await sleep(300);
ok(
  'modal em inglês',
  /Edit/.test(await page.textContent('#dt')) && !portuguese.test(await page.textContent('#df')),
  await page.textContent('#df'),
);
await page.click('#dx');
await page.keyboard.press('Escape');
await page.click('[data-tab=diag]');
await page.click('[data-tab=acao]');
await page.click('[data-fill]');
const prompt = await page.textContent('.ap0');
ok(
  'plano de ação em inglês',
  /^Fix the problems/.test(prompt) && !/Regras|No fim|Comando:|do plugin|usuário/.test(prompt),
  prompt.match(/.{30}(Regras|No fim|Comando:|do plugin|usuário).{30}/),
);
ok('sem erro no console', !page.err.length, page.err);
finish();
