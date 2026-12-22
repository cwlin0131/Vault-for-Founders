'use strict';
// Regenerates the two images in docs/ from the sample vault. Run it again whenever the layout changes:
//
//   node tools/screenshot.js
//
// docs/screenshot.png  full page, 1280 wide at 2x
// docs/social.png      1200x675 for LinkedIn and X, drawn larger so it reads on a phone
//
// No dependencies: it starts the dashboard on a free port, starts Chrome or Edge headless, and drives it
// over the DevTools protocol. Needs Node 22+ (built-in WebSocket). Set BROWSER_PATH if no browser is found.

const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');
const { createApp, HOST } = require('../server');

// node tools/screenshot.js --check   layout check instead: phone, small laptop and desktop widths,
//                                    written to a temp folder (path is printed), docs/ is left alone
const CHECK = process.argv.includes('--check');
const OUT = CHECK ? path.join(os.tmpdir(), 'daily-log-check') : path.join(__dirname, '..', 'docs');
const TODAY = '2026-03-09'; // the last day in the sample vault, so the page looks the same on every run
const SHOTS = CHECK ? [
  { file: 'phone-360.png', width: 360, scale: 2, open: ['2026-03-09'] },
  { file: 'phone-390.png', width: 390, scale: 2, open: ['2026-03-09', '2026-03-04'] },
  { file: 'phone-390-editor.png', width: 390, height: 780, scale: 2, open: [], hash: '#edit/2026-03-09' },
  { file: 'laptop-1024.png', width: 1024, scale: 1, open: ['2026-03-09'] },
  { file: 'desktop-1440.png', width: 1440, scale: 1, open: ['2026-03-09'] },
] : [
  { file: 'screenshot.png', width: 1280, scale: 2, open: ['2026-03-09', '2026-03-04'] },
  { file: 'social.png', width: 960, height: 540, scale: 1.25, open: ['2026-03-09'] },
  // A lighter JPEG of the same page, shown in the README section that agents read.
  { file: 'example.jpg', width: 1280, scale: 1.5, open: ['2026-03-09', '2026-03-04'] },
];

function findBrowser() {
  const pf = [process.env['PROGRAMFILES'], process.env['PROGRAMFILES(X86)'], process.env.LOCALAPPDATA].filter(Boolean);
  const candidates = [
    process.env.BROWSER_PATH,
    ...pf.flatMap((p) => [path.join(p, 'Google/Chrome/Application/chrome.exe'), path.join(p, 'Microsoft/Edge/Application/msedge.exe')]),
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
    '/Applications/Chromium.app/Contents/MacOS/Chromium',
    '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser', '/usr/bin/microsoft-edge',
  ].filter(Boolean);
  return candidates.find((p) => fs.existsSync(p));
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(fn, what, ms = 20000) {
  const t0 = Date.now();
  for (;;) {
    const v = await fn();
    if (v) return v;
    if (Date.now() - t0 > ms) throw new Error('Timed out waiting for ' + what);
    await sleep(100);
  }
}

async function main() {
  if (typeof WebSocket === 'undefined') throw new Error('This script needs Node 22 or newer.');
  const browserPath = findBrowser();
  if (!browserPath) throw new Error('No Chrome or Edge found. Set BROWSER_PATH to the browser executable.');

  const app = createApp({ vaultPath: path.join(__dirname, '..', 'sample-vault'), dailyDir: 'daily', today: TODAY });
  await new Promise((r) => app.listen(0, HOST, r));
  const base = `http://${HOST}:${app.address().port}`;

  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'daily-log-shot-'));
  const browser = spawn(browserPath, ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${profile}`,
    '--no-first-run', '--no-default-browser-check', '--hide-scrollbars', '--disable-gpu', 'about:blank'], { stdio: 'ignore' });

  try {
    const portFile = path.join(profile, 'DevToolsActivePort');
    const port = await until(() => fs.existsSync(portFile) && fs.readFileSync(portFile, 'utf8').split('\n')[0].trim(), 'the browser to start');
    const page = await until(async () => {
      try { return (await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()).find((t) => t.type === 'page'); } catch { return null; }
    }, 'a browser tab');

    const ws = new WebSocket(page.webSocketDebuggerUrl);
    await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = () => reject(new Error('Cannot connect to the browser')); });
    let seq = 0;
    const pending = new Map();
    ws.onmessage = (ev) => {
      const msg = JSON.parse(ev.data);
      if (!msg.id || !pending.has(msg.id)) return;
      const { resolve, reject } = pending.get(msg.id);
      pending.delete(msg.id);
      if (msg.error) reject(new Error(msg.error.message)); else resolve(msg.result);
    };
    const send = (method, params = {}) => new Promise((resolve, reject) => { const id = ++seq; pending.set(id, { resolve, reject }); ws.send(JSON.stringify({ id, method, params })); });
    const evaluate = async (expression) => (await send('Runtime.evaluate', { expression, returnByValue: true })).result.value;

    fs.mkdirSync(OUT, { recursive: true });
    if (CHECK) console.log('Writing layout check images to ' + OUT);
    for (const shot of SHOTS) {
      const metrics = { width: shot.width, height: shot.height || 900, deviceScaleFactor: shot.scale, mobile: false };
      await send('Emulation.setDeviceMetricsOverride', metrics);
      await send('Page.navigate', { url: `${base}/?open=${shot.open.join(',')}${shot.hash || ''}` });
      await until(() => evaluate("document.readyState === 'complete' && document.body.dataset.ready === '1' && document.fonts.status === 'loaded'"), 'the page to draw');
      if (shot.hash) await until(() => evaluate("!document.getElementById('editor-overlay').classList.contains('hidden')"), 'the editor to open');
      const height = shot.height || await evaluate('Math.ceil(document.getElementById("log").getBoundingClientRect().bottom) + 24');
      if (!shot.height) await send('Emulation.setDeviceMetricsOverride', { ...metrics, height });
      await sleep(300);
      const { data } = await send('Page.captureScreenshot', { ...(shot.file.endsWith('.jpg') ? { format: 'jpeg', quality: 88 } : { format: 'png' }), captureBeyondViewport: true, clip: { x: 0, y: 0, width: shot.width, height, scale: 1 } });
      const file = path.join(OUT, shot.file);
      fs.writeFileSync(file, Buffer.from(data, 'base64'));
      console.log(`${shot.file}  ${Math.round(shot.width * shot.scale)}x${Math.round(height * shot.scale)}  ${Math.round(fs.statSync(file).size / 1024)} KB`);
    }
    ws.close();
  } finally {
    browser.kill();
    app.close();
    await sleep(500);
    try { fs.rmSync(profile, { recursive: true, force: true }); } catch {}
  }
}

main().catch((e) => { console.error(e.message); process.exit(1); });
