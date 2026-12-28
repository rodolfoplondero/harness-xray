// The Portuguese version: opens live, goes through the tabs and shows no English text
import { fakeHome, finish, ok, open, shot, sleep, startServer, go } from './helpers.mjs';

const home = fakeHome();
await startServer(home, 4793, {
  dist: new URL('../skills/harness-xray/pt/', import.meta.url).pathname,
});
const page = await open('http://127.0.0.1:4793/', { locale: 'pt-BR' });
const graph = await page.evaluate(() => fetch('harness.json').then(r => r.text()));
ok(
  'secret hidden in Portuguese',
  graph.includes('[oculto]') && !graph.includes('[hidden]'),
  graph.slice(0, 200),
);
ok('lang', (await page.getAttribute('html', 'lang')) === 'pt-BR');
// The pieces of the fake HOME have names and texts in English: what they bring is left out of the search
const interfaceText = () =>
  page.evaluate(() => {
    const copy = document.getElementById('side').cloneNode(true);
    copy
      .querySelectorAll('.chips button, .cost span:first-child, code, .txt, small.wh')
      .forEach(x => x.remove());
    return copy.textContent;
  });
const english =
  /\b(the|and|of|with|without|you|your|not|this|that|from|pieces?|none|days|calls?|session|cost|files?|project|user|is|are|it)\b/i;
const tabs = ['summary', 'diag', 'plan', 'cost', 'sim', 'prompt', 'areas', 'plug', 'profiles', 'diff'];
for (const tab of tabs) {
  await go(page, tab);
  await sleep(80);
  const text = await interfaceText();
  ok(
    `tab ${tab} in Portuguese`,
    !english.test(text),
    text.match(english) && text.slice(Math.max(0, text.search(english) - 80), text.search(english) + 80),
  );
  await shot(page, `pt-${tab}`);
}
ok(
  'page in Portuguese',
  !english.test(
    await page.evaluate(() =>
      [
        ...document.querySelectorAll(
          '.imp p, .imp h2, .imp button, .imp summary, .top :is(button, select), .under :is(button, summary), #foot',
        ),
      ]
        .map(x => x.textContent)
        .join(' '),
    ),
  ),
  (
    await page.evaluate(() =>
      [
        ...document.querySelectorAll(
          '.imp p, .imp h2, .imp button, .imp summary, .top :is(button, select), .under :is(button, summary), #foot',
        ),
      ]
        .map(x => x.textContent)
        .join(' '),
    )
  ).match(english),
);
await page.fill('#q', 'main-skill');
await page.click('#side .chips button >> text=main-skill');
await page.click('[data-open]');
await sleep(300);
ok(
  'modal in Portuguese',
  /Editar/.test(await page.textContent('#dt')) && !english.test(await page.textContent('#df')),
  await page.textContent('#df'),
);
await page.click('#dx');
await page.keyboard.press('Escape');
await go(page, 'plan');
await page.click('[data-fill]');
const prompt = await page.textContent('.ap0');
ok(
  'clean-up plan in Portuguese',
  /^Corrija os problemas/.test(prompt) && !/Rules|At the end|Command:|from the plugin/.test(prompt),
  prompt.match(/.{30}(Rules|At the end|Command:|from the plugin).{30}/),
);
ok('no console errors', !page.err.length, page.err);
finish();
