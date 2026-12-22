'use strict';
// Founder Dashboard: Daily Log. A local page that reads the daily files in your vault.
//
// - Node only, no dependencies, no build step
// - No LLM API. Thinking happens in your agent; it writes markdown, this page reads it
// - No database and no cache: every request reads the files again
// - The only thing it can write is <vault>/<dailyDir>/YYYY-MM-DD.md

const http = require('http');
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { isValidDate, parseDaily, dailyTemplate } = require('./lib/daily-parser');

const HOST = '127.0.0.1'; // local only, on purpose
const PUBLIC_DIR = path.join(__dirname, 'public');
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
};

// ---------- config ----------
// config.json (committed defaults) <- config.local.json (yours, git-ignored) <- environment variables

function readJson(file) {
  if (!fs.existsSync(file)) return {};
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); }
  catch (e) { throw new Error(`Cannot read ${path.basename(file)}: ${e.message}`); }
}

function loadConfig(overrides = {}) {
  const env = process.env;
  const raw = {
    vaultPath: './sample-vault',
    dailyDir: 'daily',
    dailyTemplate: '',
    port: 4400,
    ...readJson(path.join(__dirname, 'config.json')),
    ...readJson(env.DASHBOARD_CONFIG || path.join(__dirname, 'config.local.json')),
  };
  if (env.DASHBOARD_VAULT) raw.vaultPath = env.DASHBOARD_VAULT;
  if (env.DASHBOARD_DAILY_DIR) raw.dailyDir = env.DASHBOARD_DAILY_DIR;
  if (env.PORT) raw.port = Number(env.PORT);
  if (env.DASHBOARD_TODAY) raw.today = env.DASHBOARD_TODAY;
  Object.assign(raw, overrides);

  const expanded = String(raw.vaultPath).replace(/^~(?=$|[\\/])/, os.homedir());
  const vaultDir = path.resolve(__dirname, expanded);
  const dailyRel = String(raw.dailyDir).replace(/\\/g, '/').replace(/^\/+|\/+$/g, '');
  if (!dailyRel || dailyRel.split('/').includes('..')) throw new Error('dailyDir must be a folder inside the vault');
  if (raw.today && !isValidDate(raw.today)) throw new Error('DASHBOARD_TODAY must be YYYY-MM-DD');
  return {
    vaultDir,
    dailyRel,
    dailyDir: path.join(vaultDir, ...dailyRel.split('/')),
    // shown on the page: the vault folder's name only, never the full path on your disk
    label: `${path.basename(vaultDir)}/${dailyRel}`,
    templateRel: raw.dailyTemplate ? String(raw.dailyTemplate) : '',
    port: Number(raw.port) || 4400,
    today: raw.today || null, // fixed "today" for screenshots and tests
  };
}

// ---------- vault access ----------

function sha(content) {
  return crypto.createHash('sha256').update(content, 'utf8').digest('hex');
}

function localToday() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function listDailyFiles(cfg) {
  let names = [];
  try { names = fs.readdirSync(cfg.dailyDir); } catch { return []; }
  return names.filter((n) => n.endsWith('.md') && isValidDate(n.slice(0, -3))).sort();
}

// The write whitelist. A date is the only thing a request can name, and it maps to exactly one file.
function dailyPath(cfg, date) {
  if (!isValidDate(date)) return null;
  const fp = path.join(cfg.dailyDir, date + '.md');
  return path.dirname(fp) === cfg.dailyDir ? fp : null;
}

function readLog(cfg) {
  const days = [];
  for (const name of listDailyFiles(cfg)) {
    const date = name.slice(0, -3);
    try { days.push(parseDaily(fs.readFileSync(path.join(cfg.dailyDir, name), 'utf8'), date)); }
    catch (e) { days.push({ date, morale: null, focus: null, challenges: [], note: '', items: [], hasDaily: true, error: String(e.message || e) }); }
  }
  return days.sort((a, b) => (a.date < b.date ? 1 : -1));
}

// Change detection: name, modified time and size of every daily file. Cheap enough to ask every 30 seconds.
function vaultStamp(cfg) {
  const files = {};
  for (const name of listDailyFiles(cfg)) {
    try { const st = fs.statSync(path.join(cfg.dailyDir, name)); files[name] = `${Math.round(st.mtimeMs)}:${st.size}`; } catch {}
  }
  return { stamp: sha(JSON.stringify(files)).slice(0, 16), files };
}

function templateFor(cfg, date) {
  let custom = '';
  if (cfg.templateRel) {
    const fp = path.resolve(cfg.vaultDir, cfg.templateRel);
    if (fp.startsWith(cfg.vaultDir + path.sep) && fs.existsSync(fp)) custom = fs.readFileSync(fp, 'utf8');
  }
  return dailyTemplate(date, custom);
}

// Write to a temp file, then rename: a crash mid-write cannot leave half a daily file.
function writeDaily(fp, content) {
  fs.mkdirSync(path.dirname(fp), { recursive: true });
  const tmp = fp + '.' + process.pid + '.tmp';
  fs.writeFileSync(tmp, content, 'utf8');
  fs.renameSync(tmp, fp);
}

// ---------- http ----------

function json(res, code, obj) {
  res.writeHead(code, { 'Content-Type': MIME['.json'], 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(obj));
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let data = '';
    req.on('data', (c) => { data += c; if (data.length > 2_000_000) { reject(new Error('Request too large')); req.destroy(); } });
    req.on('end', () => { try { resolve(data ? JSON.parse(data) : {}); } catch { reject(new Error('Body must be JSON')); } });
    req.on('error', reject);
  });
}

function createApp(overrides) {
  const cfg = loadConfig(overrides);

  const server = http.createServer(async (req, res) => {
    const port = server.address().port;
    const url = new URL(req.url, `http://${HOST}:${port}`);
    try {
      // Local only: a request must address this server by its own local name. This stops another
      // website from pointing its own domain at 127.0.0.1 and reading your daily notes through the browser.
      const host = String(req.headers.host || '').toLowerCase();
      if (![`127.0.0.1:${port}`, `localhost:${port}`, `[::1]:${port}`].includes(host)) {
        res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
        return res.end('Forbidden: open the dashboard at http://127.0.0.1:' + port);
      }

      // Writes are accepted from this page only. Another website open in your browser cannot post to 127.0.0.1.
      if (req.method !== 'GET' && req.method !== 'HEAD') {
        const origin = req.headers.origin;
        const ok = !origin || [`http://127.0.0.1:${port}`, `http://localhost:${port}`].includes(origin);
        if (!ok || req.headers['sec-fetch-site'] === 'cross-site') return json(res, 403, { error: 'Cross-site request refused' });
      }

      if (url.pathname === '/api/log' && req.method === 'GET') {
        return json(res, 200, {
          today: cfg.today || localToday(),
          source: cfg.label,
          vaultFound: fs.existsSync(cfg.dailyDir),
          vaultDirFound: fs.existsSync(cfg.vaultDir),
          days: readLog(cfg),
          stamp: vaultStamp(cfg),
        });
      }

      if (url.pathname === '/api/stamp' && req.method === 'GET') return json(res, 200, vaultStamp(cfg));

      if (url.pathname === '/api/daily' && req.method === 'GET') {
        const date = url.searchParams.get('date');
        const fp = dailyPath(cfg, date);
        if (!fp) return json(res, 400, { error: 'date must be YYYY-MM-DD' });
        const file = `${cfg.dailyRel}/${date}.md`;
        // No file yet: hand out the template. Nothing is created until the first save.
        if (!fs.existsSync(fp)) return json(res, 200, { date, file, content: templateFor(cfg, date), sha: sha(''), isNew: true });
        const content = fs.readFileSync(fp, 'utf8');
        return json(res, 200, { date, file, content, sha: sha(content), isNew: false });
      }

      if (url.pathname === '/api/daily' && req.method === 'POST') {
        const body = await readBody(req);
        const fp = dailyPath(cfg, body.date);
        if (!fp) return json(res, 400, { error: 'date must be YYYY-MM-DD' });
        if (typeof body.content !== 'string' || typeof body.baseSha !== 'string') return json(res, 400, { error: 'content and baseSha are required' });
        if (!fs.existsSync(cfg.vaultDir)) return json(res, 404, { error: 'Vault folder not found. Check vaultPath in the config.' });
        // Conflict check: the file must still be what the editor opened. If Obsidian or an agent
        // changed it in the meantime, refuse and keep both versions safe.
        const current = fs.existsSync(fp) ? fs.readFileSync(fp, 'utf8') : '';
        if (body.baseSha !== sha(current)) {
          return json(res, 409, { error: 'This file was changed somewhere else after you opened it.', conflict: true });
        }
        // Keep the file's own line endings, so a save does not turn into a whole-file diff.
        let content = body.content.replace(/\r\n/g, '\n');
        if (/\r\n/.test(current)) content = content.replace(/\n/g, '\r\n');
        writeDaily(fp, content);
        return json(res, 200, { ok: true, sha: sha(content), stamp: vaultStamp(cfg) });
      }

      if (url.pathname.startsWith('/api/')) return json(res, 404, { error: 'Unknown endpoint' });
      if (req.method !== 'GET' && req.method !== 'HEAD') { res.writeHead(405); return res.end('method not allowed'); }

      const rel = url.pathname === '/' ? 'index.html' : decodeURIComponent(url.pathname).replace(/^\/+/, '');
      const fp = path.join(PUBLIC_DIR, path.normalize(rel));
      if (!fp.startsWith(PUBLIC_DIR + path.sep) || !fs.existsSync(fp) || !fs.statSync(fp).isFile()) { res.writeHead(404); return res.end('not found'); }
      res.writeHead(200, { 'Content-Type': MIME[path.extname(fp).toLowerCase()] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
      return res.end(fs.readFileSync(fp));
    } catch (err) {
      return json(res, 500, { error: String(err.message || err) });
    }
  });

  server.config = cfg;
  return server;
}

if (require.main === module) {
  let app;
  try { app = createApp(); } catch (e) { console.error(e.message); process.exit(1); }
  const cfg = app.config;
  app.on('error', (e) => {
    console.error(e.code === 'EADDRINUSE' ? `Port ${cfg.port} is already in use. Set another "port" in config.local.json.` : e.message);
    process.exit(1);
  });
  app.listen(cfg.port, HOST, () => {
    console.log(`Daily Log  →  http://${HOST}:${cfg.port}`);
    console.log(`reading    →  ${cfg.dailyDir}`);
    if (!fs.existsSync(cfg.vaultDir)) console.log('             (vault folder not found; set vaultPath in config.local.json)');
    else if (!fs.existsSync(cfg.dailyDir)) console.log('             (daily folder not found yet; it is created on the first save)');
  });
}

module.exports = { createApp, loadConfig, HOST };
