// Test support: fake HOME, scanner server, hosted page and browser
import { execFileSync, spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import http from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const root = fileURLToPath(new URL('..', import.meta.url));
export const DIST = root + 'skills/harness-xray/en/';
// opens a closed list of the Diagnosis tab, such as "dup"; an open one stays open
export const section = async (page, key, how = 'click') => {
  if (!(await page.locator(`#sec-${key}[open]`).count())) await page[how](`#sec-${key} > summary`);
};
// opens a tab: the four main ones are in the header and the others are inside them, in the panel
const INSIDE = {
  ...{ diag: 'summary', plan: 'summary' },
  ...{ plug: 'areas', agt: 'areas', cost: 'areas', sim: 'areas', profiles: 'areas' },
  repo: 'prompt',
};
export const go = async (page, tab, how = 'click') => {
  await page[how](`#tabs [data-tab=${INSIDE[tab] ?? tab}]`);
  if (INSIDE[tab]) await page[how](`#side .sg [data-tab=${tab}]`);
};
export const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

let failures = 0;
export const ok = (name, passed, detail = '') => {
  if (!passed) failures++;
  console.log(passed ? 'ok   ' : 'FAIL', name, passed ? '' : JSON.stringify(detail).slice(0, 600));
};
export const finish = () => {
  console.log(failures, 'failures');
  process.exit(failures ? 1 : 0);
};

const temporary = [];
process.on('exit', () => temporary.forEach(path => rmSync(path, { recursive: true, force: true })));
export const fakeHome = (...more) => {
  const home = mkdtempSync(join(tmpdir(), 'harness-xray-'));
  temporary.push(home);
  for (const name of ['fixture.py', ...more]) execFileSync('python3', [root + 'tests/' + name, home]);
  return home;
};
const environment = home => {
  const env = { ...process.env, HOME: home };
  delete env.CLAUDE_CONFIG_DIR;
  return env;
};

export const scan = (home, output, dist = DIST) =>
  execFileSync(
    'python3',
    [dist + 'scan_harness.py', '--usage', '--files', '--project', home + '/dev/app', '-o', output],
    { env: environment(home), stdio: 'pipe' },
  );

// Starts scan_harness.py --serve and returns an HTTP client with the page's token
export const startServer = async (home, port, { dist = DIST, project = 'dev/app', options = [] } = {}) => {
  const args = [
    '--serve',
    '--usage',
    '--no-browser',
    '--port',
    port,
    '--project',
    `${home}/${project}`,
    ...options,
  ];
  const server = spawn('python3', [dist + 'scan_harness.py', ...args.map(String)], {
    env: environment(home),
  });
  process.on('exit', () => server.kill());
  const request = (method, path, headers = {}, body) =>
    new Promise((resolve, reject) => {
      const length = body ? { 'Content-Length': Buffer.byteLength(body) } : {};
      const call = http.request({ port, method, path, headers: { ...length, ...headers } }, response => {
        let text = '';
        response.on('data', data => (text += data)).on('end', () => resolve([response.statusCode, text]));
      });
      call.on('error', reject).end(body);
    });
  const local = { Host: `127.0.0.1:${port}` };
  for (let tries = 0; ; tries++) {
    try {
      const { token } = JSON.parse((await request('GET', '/harness.json', local))[1]);
      return { request, local, auth: { ...local, 'X-Token': token } };
    } catch (error) {
      if (tries > 60) throw error;
      await sleep(100);
    }
  }
};

export const serveFolder = (folder, port) =>
  new Promise(resolve => {
    const server = http.createServer((request, response) => {
      const path = folder + (request.url === '/' ? '/index.html' : request.url);
      if (!existsSync(path)) return response.writeHead(404).end();
      response.setHeader('Content-Type', path.endsWith('html') ? 'text/html' : 'text/plain');
      response.end(readFileSync(path));
    });
    server.listen(port, () => resolve(server));
  });

const browser = await chromium.launch({
  executablePath: process.env.CHROME || undefined,
  args: ['--host-resolver-rules=MAP example.test 127.0.0.1', ...(process.getuid?.() ? [] : ['--no-sandbox'])],
});
// Opens the page and keeps in page.err every error and every request that leaves the machine
export const open = async (url, options = {}) => {
  const context = await browser.newContext({ viewport: { width: 1280, height: 850 }, ...options });
  const page = await context.newPage();
  page.setDefaultTimeout(5000);
  page.err = [];
  page.on('pageerror', error => page.err.push(String(error)));
  page.on(
    'console',
    message => message.type() === 'error' && page.err.push(message.text() + ' ' + message.location().url),
  );
  page.on('request', request => {
    if (!/^(data|blob):|\/\/(127\.0\.0\.1|localhost|example\.test)[:/]/.test(request.url()))
      page.err.push('external ' + request.url());
  });
  await page.goto(url);
  await sleep(900);
  return page;
};

// Screenshots only when SHOTS points to a folder
export const shot = async (page, name, options = {}) => {
  if (!process.env.SHOTS) return;
  mkdirSync(process.env.SHOTS, { recursive: true });
  await page.screenshot({ path: `${process.env.SHOTS}/${name}.png`, ...options });
};
