'use strict';
// Runs the real server against a throwaway copy of the sample vault.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const { createApp, HOST } = require('../server');

let app, base, vault;
const daily = (name) => path.join(vault, 'daily', name);

test.before(async () => {
  vault = fs.mkdtempSync(path.join(os.tmpdir(), 'daily-log-test-'));
  fs.cpSync(path.join(__dirname, '..', 'sample-vault'), vault, { recursive: true });
  app = createApp({ vaultPath: vault, dailyDir: 'daily', today: '2026-03-10' });
  await new Promise((r) => app.listen(0, HOST, r));
  base = `http://${HOST}:${app.address().port}`;
});
test.after(() => { app.close(); fs.rmSync(vault, { recursive: true, force: true }); });

const get = async (p) => { const r = await fetch(base + p); return { status: r.status, body: await r.json() }; };
const post = async (p, body, headers = {}) => {
  const r = await fetch(base + p, { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body) });
  return { status: r.status, body: await r.json() };
};

test('GET /api/log returns the days, newest first', async () => {
  const { status, body } = await get('/api/log');
  assert.equal(status, 200);
  assert.equal(body.today, '2026-03-10');
  assert.equal(body.days.length, 8);
  assert.equal(body.days[0].date, '2026-03-09');
  assert.equal(body.vaultFound, true);
  assert.ok(!JSON.stringify(body).includes(vault), 'the absolute vault path is not sent to the page');
});

test('a day with no file opens with the template and creates nothing', async () => {
  const { body } = await get('/api/daily?date=2026-03-10');
  assert.equal(body.isNew, true);
  assert.match(body.content, /date: 2026-03-10/);
  assert.equal(fs.existsSync(daily('2026-03-10.md')), false);
});

test('save creates the file; the next save needs the new sha', async () => {
  const opened = (await get('/api/daily?date=2026-03-10')).body;
  const saved = await post('/api/daily', { date: '2026-03-10', content: opened.content + '- First item\n', baseSha: opened.sha });
  assert.equal(saved.status, 200);
  assert.match(fs.readFileSync(daily('2026-03-10.md'), 'utf8'), /- First item/);

  const stale = await post('/api/daily', { date: '2026-03-10', content: 'overwrite', baseSha: opened.sha });
  assert.equal(stale.status, 409);
  assert.equal(stale.body.conflict, true);
  assert.match(fs.readFileSync(daily('2026-03-10.md'), 'utf8'), /- First item/, 'the file on disk is untouched');
});

test('conflict: a change made outside the dashboard blocks the save', async () => {
  const opened = (await get('/api/daily?date=2026-03-05')).body;
  fs.appendFileSync(daily('2026-03-05.md'), '- Added by an agent\n');
  const res = await post('/api/daily', { date: '2026-03-05', content: 'mine', baseSha: opened.sha });
  assert.equal(res.status, 409);
  assert.match(fs.readFileSync(daily('2026-03-05.md'), 'utf8'), /Added by an agent/);
});

test('the stamp changes when a daily file changes', async () => {
  const a = (await get('/api/stamp')).body;
  const b = (await get('/api/stamp')).body;
  assert.equal(a.stamp, b.stamp);
  fs.appendFileSync(daily('2026-03-06.md'), '- One more\n');
  const c = (await get('/api/stamp')).body;
  assert.notEqual(a.stamp, c.stamp);
  assert.notEqual(a.files['2026-03-06.md'], c.files['2026-03-06.md']);
});

test('write whitelist: only a real date reaches a file', async () => {
  for (const date of ['../../README', '2026-03-10/../../x', '2026-02-30', 'README', '', null, '2026-03-10.md']) {
    const res = await post('/api/daily', { date, content: 'x', baseSha: 'x' });
    assert.equal(res.status, 400, String(date));
  }
  assert.equal((await get('/api/daily?date=..%2F..%2Fpackage')).status, 400);
  assert.deepEqual(fs.readdirSync(vault).sort(), ['README.md', 'daily']);
});

test('writes from another website are refused', async () => {
  const opened = (await get('/api/daily?date=2026-03-02')).body;
  const res = await post('/api/daily', { date: '2026-03-02', content: 'x', baseSha: opened.sha }, { Origin: 'https://example.com' });
  assert.equal(res.status, 403);
});

test('line endings of an existing file are kept', async () => {
  fs.writeFileSync(daily('2026-03-01.md'), '---\r\nmorale: 3\r\n---\r\n\r\n- Old\r\n');
  const opened = (await get('/api/daily?date=2026-03-01')).body;
  await post('/api/daily', { date: '2026-03-01', content: '---\nmorale: 3\n---\n\n- Old\n- New\n', baseSha: opened.sha });
  assert.equal(fs.readFileSync(daily('2026-03-01.md'), 'utf8'), '---\r\nmorale: 3\r\n---\r\n\r\n- Old\r\n- New\r\n');
});

test('static files are served and nothing outside public/ is', async () => {
  assert.equal((await fetch(base + '/')).status, 200);
  assert.equal((await fetch(base + '/app.js')).status, 200);
  assert.equal((await fetch(base + '/..%2Fserver.js')).status, 404);
  assert.equal((await fetch(base + '/%2e%2e/config.json')).status, 404);
});

test('a request addressed to another host name is refused', async () => {
  const status = await new Promise((resolve, reject) => {
    const req = http.request({ host: HOST, port: app.address().port, path: '/api/log', headers: { Host: 'evil.example' } }, (res) => { res.resume(); resolve(res.statusCode); });
    req.on('error', reject);
    req.end();
  });
  assert.equal(status, 403);
});

test('a missing vault folder is reported apart from a missing daily folder', async () => {
  const gone = createApp({ vaultPath: path.join(vault, 'no-such-vault'), dailyDir: 'daily', today: '2026-03-10' });
  await new Promise((r) => gone.listen(0, HOST, r));
  try {
    const url = `http://${HOST}:${gone.address().port}`;
    const log = await (await fetch(url + '/api/log')).json();
    assert.equal(log.vaultFound, false);
    assert.equal(log.vaultDirFound, false);
    const r = await fetch(url + '/api/daily', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ date: '2026-03-10', content: 'x', baseSha: 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855' }) });
    assert.equal(r.status, 404);
  } finally { gone.close(); }
});

test('example.html is up to date with the page and the sample vault', () => {
  const { build, OUT } = require('../tools/build-example');
  const onDisk = fs.readFileSync(OUT, 'utf8').replace(/\r\n/g, '\n');
  assert.equal(onDisk, build(), 'run: npm run example');
  assert.ok(!/\bsrc="app\.js"|href="style\.css"/.test(onDisk), 'the example is one self-contained file');
});
