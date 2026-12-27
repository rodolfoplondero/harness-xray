// The other agents on the map, with and without Claude Code on the machine
import { rmSync } from 'node:fs';
import { fakeHome, finish, ok, open, shot, startServer } from './helpers.mjs';

const home = fakeHome('fixture_agents.py');
await startServer(home, 4796, { project: 'dev/shop' });
const p = await open('http://127.0.0.1:4796/');
const side = () => p.textContent('#side');

ok('one option per agent, plus All', (await p.locator('#bar [data-apps] option').count()) === 9);
ok('on the desktop the filter is not repeated', !(await p.isVisible('#side [data-apps]')));
await shot(p, 'g-all');
await p.selectOption('#bar [data-apps]', 'cursor');
ok("the score becomes Cursor's", !/are for Claude Code/.test(await side()) && (await p.isVisible('.hn b')));
await shot(p, 'g-cursor');
await p.fill('#q', 'AGENTS.md');
await p.locator('#side .chips button', { hasText: 'AGENTS.md' }).first().click();
ok('a shared instruction shows every reader', /Cursor, OpenCode, .* and Qwen Code/.test(await side()));
await p.fill('#q', 'search');
await p.locator('#side .chips button', { hasText: 'search (Cursor)' }).first().click();
ok('how to remove an MCP', /Remove the entry search/.test(await side()), await side());
await p.fill('#q', '');
await p.selectOption('#bar [data-apps]', 'gemini');
await p.click('[data-tab=diag]');
ok('Gemini CLI hooks, with its own names', /write_file/.test(await side()), await side());
for (const app of ['opencode', 'devin', 'cline', 'qwen', 'new-agent']) {
  await p.selectOption('#bar [data-apps]', app);
  ok(`${app} opens without errors`, !p.err.length, p.err);
}

const bare = fakeHome('fixture_agents.py');
for (const name of ['.claude', '.claude.json']) rmSync(`${bare}/${name}`, { recursive: true, force: true });
await startServer(bare, 4797, { project: 'dev/shop' });
const phone = await open('http://127.0.0.1:4797/', { viewport: { width: 390, height: 844 } });
ok('without Claude Code, it does not show', !/Claude Code/.test(await phone.innerText('body')));
await phone.selectOption('#side [data-apps]', 'cline');
ok('on the phone the filter sits next to the tabs', !/findings are for/.test(await phone.innerText('#side')));
await shot(phone, 'g-phone');
ok('the page does not leave the screen', await phone.evaluate(() => document.body.scrollWidth <= innerWidth));
ok('no errors', !p.err.length && !phone.err.length, [p.err, phone.err]);
finish();
