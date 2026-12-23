'use strict';
// Builds dashboard/example.html: the Daily Log page with the sample vault baked in.
// It is one file with no server behind it, so anyone can download it and open it with a double click.
// Read-only: there is nothing to save to. Run again after changing the page or the sample vault:
//
//   node tools/build-example.js
//
const fs = require('fs');
const path = require('path');
const { parseDaily } = require('../lib/daily-parser');

const ROOT = path.join(__dirname, '..');
const DAILY = path.join(ROOT, 'sample-vault', 'daily');
const OUT = path.join(ROOT, 'example.html');

function build() {
  const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8').replace(/\r\n/g, '\n');
  const days = fs.readdirSync(DAILY).filter((n) => /^\d{4}-\d{2}-\d{2}\.md$/.test(n)).sort().reverse()
    .map((n) => parseDaily(fs.readFileSync(path.join(DAILY, n), 'utf8'), n.slice(0, -3)));
  // "Today" is the last sample day, so the top card has something in it.
  const data = { today: days[0].date, source: 'sample-vault/daily', vaultFound: true, vaultDirFound: true, days, stamp: null };
  const json = JSON.stringify(data).replace(/</g, '\\u003c');

  let html = read('public/index.html');
  const swap = (from, to) => { if (!html.includes(from)) throw new Error('index.html no longer contains: ' + from); html = html.replace(from, () => to); };
  swap('<title>Daily Log</title>', '<title>Daily Log (example)</title>');
  swap('<link rel="stylesheet" href="style.css">', '<style>\n' + read('public/style.css') + '</style>');
  swap('<script src="app.js"></script>', '<script>window.DAILY_LOG_EXAMPLE = ' + json + ';</script>\n<script>\n' + read('public/app.js') + '</script>');
  return html;
}

if (require.main === module) {
  fs.writeFileSync(OUT, build(), 'utf8');
  console.log('example.html  ' + Math.round(fs.statSync(OUT).size / 1024) + ' KB');
}

module.exports = { build, OUT };
