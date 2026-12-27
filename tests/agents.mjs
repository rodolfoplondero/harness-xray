// Os demais agentes no mapa, com e sem Claude Code na máquina
import { rmSync } from 'node:fs';
import { fakeHome, finish, ok, open, shot, startServer } from './helpers.mjs';

const home = fakeHome('fixture_agents.py');
await startServer(home, 4796, { project: 'dev/loja' });
const p = await open('http://127.0.0.1:4796/');
const side = () => p.textContent('#side');

ok('uma opção por agente, mais Todos', (await p.locator('#bar [data-apps] option').count()) === 9);
ok('no computador o filtro não se repete', !(await p.isVisible('#side [data-apps]')));
await shot(p, 'g-todos');
await p.selectOption('#bar [data-apps]', 'cursor');
ok('a nota passa a ser do Cursor', !/são do Claude Code/.test(await side()) && (await p.isVisible('.hn b')));
await shot(p, 'g-cursor');
await p.fill('#q', 'AGENTS.md');
await p.locator('#side .chips button', { hasText: 'AGENTS.md' }).first().click();
ok('instrução comum mostra todos os leitores', /Cursor, OpenCode, .* e Qwen Code/.test(await side()));
await p.fill('#q', 'busca');
await p.locator('#side .chips button', { hasText: 'busca (Cursor)' }).first().click();
ok('como remover um MCP', /Tire a entrada busca/.test(await side()), await side());
await p.fill('#q', '');
await p.selectOption('#bar [data-apps]', 'gemini');
await p.click('[data-tab=diag]');
ok('hooks do Gemini CLI, com os nomes dele', /write_file/.test(await side()), await side());
for (const app of ['opencode', 'devin', 'cline', 'qwen', 'novo-agente']) {
  await p.selectOption('#bar [data-apps]', app);
  ok(`${app} abre sem erro`, !p.err.length, p.err);
}

const bare = fakeHome('fixture_agents.py');
for (const name of ['.claude', '.claude.json']) rmSync(`${bare}/${name}`, { recursive: true, force: true });
await startServer(bare, 4797, { project: 'dev/loja' });
const phone = await open('http://127.0.0.1:4797/', { viewport: { width: 390, height: 844 } });
ok('sem Claude Code, ele não aparece', !/Claude Code/.test(await phone.innerText('body')));
await phone.selectOption('#side [data-apps]', 'cline');
ok('no celular o filtro fica junto das abas', !/achados são do/.test(await phone.innerText('#side')));
await shot(phone, 'g-celular');
ok('a página não sai da tela', await phone.evaluate(() => document.body.scrollWidth <= innerWidth));
ok('nenhum erro', !p.err.length && !phone.err.length, [p.err, phone.err]);
finish();
