'use strict';
// Daily file parser. Pure functions, no file access, so it can be tested on its own.
//
// Design rule: the vault is written for people and agents, not for this dashboard.
// When a way of writing does not read well, add a conversion here. Do not ask the vault to change.

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

function isValidDate(s) {
  if (typeof s !== 'string' || !DATE_RE.test(s)) return false;
  const [y, m, d] = s.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

function weekdayOf(date) {
  const [y, m, d] = date.split('-').map(Number);
  return WEEKDAYS[new Date(Date.UTC(y, m - 1, d)).getUTCDay()];
}

// Files may be CRLF (several tools write to a vault) and may start with a BOM.
function splitLines(text) {
  return String(text).replace(/^\uFEFF/, '').split('\n').map((l) => l.replace(/\r$/, ''));
}

// One frontmatter value: "quoted", 'quoted', or bare with an optional trailing "# comment".
function scalar(raw) {
  const v = String(raw).trim();
  const q = v[0];
  if (q === '"' || q === "'") {
    const end = v.indexOf(q, 1);
    return end > 0 ? v.slice(1, end).trim() : v.slice(1).trim();
  }
  if (v.startsWith('#')) return '';
  return v.replace(/\s+#.*$/, '').trim();
}

// ["a", "b, c", d] -> ['a', 'b, c', 'd']
function inlineList(v) {
  const inner = v.trim().replace(/^\[/, '').replace(/\]\s*(#.*)?$/, '');
  const out = [];
  let cur = '';
  let quote = null;
  for (const ch of inner) {
    if (quote) { if (ch === quote) quote = null; else cur += ch; continue; }
    if (ch === '"' || ch === "'") { quote = ch; continue; }
    if (ch === ',') { out.push(cur.trim()); cur = ''; continue; }
    cur += ch;
  }
  out.push(cur.trim());
  return out.filter(Boolean);
}

const TEXT_KEYS = /^(title|text|name):\s*(.*)$/;

// Reads the block between the two "---" lines. Only what the dashboard shows is interpreted;
// every other key is kept as a plain string and otherwise ignored.
function parseFrontmatter(lines) {
  if (!lines.length || lines[0].trim() !== '---') return { data: {}, bodyStart: 0 };
  let end = -1;
  for (let i = 1; i < lines.length; i++) if (lines[i].trim() === '---') { end = i; break; }
  if (end < 0) return { data: {}, bodyStart: 0 };

  const data = {};
  let key = null;
  let item = null; // current block-list item: { first, text }
  const closeItem = () => {
    if (!item || !key) return;
    const t = item.text != null ? item.text : item.first;
    if (t) data[key].push(t);
    item = null;
  };
  for (const line of lines.slice(1, end)) {
    const top = line.match(/^([A-Za-z_][\w-]*):\s*(.*)$/);
    if (top) {
      closeItem();
      key = top[1];
      const raw = top[2].trim();
      if (raw.startsWith('[')) { data[key] = inlineList(raw); key = null; }
      else if (scalar(raw) === '') data[key] = []; // may be followed by a block list
      else { data[key] = scalar(raw); key = null; }
      continue;
    }
    if (!key) continue;
    const li = line.match(/^\s*-\s*(.*)$/);
    if (li) {
      closeItem();
      const m = li[1].match(TEXT_KEYS);
      item = m ? { first: '', text: scalar(m[2]) } : { first: /^[A-Za-z_][\w-]*:\s/.test(li[1]) ? '' : scalar(li[1]), text: null };
      continue;
    }
    const sub = line.match(/^\s+(.*)$/);
    if (sub && item) {
      const m = sub[1].match(TEXT_KEYS);
      if (m && item.text == null) item.text = scalar(m[2]);
    }
  }
  closeItem();
  return { data, bodyStart: end + 1 };
}

// Tidy one bullet for display: drop trailing "→ [[link]]" pointers, show wiki links by their name.
function cleanItem(s) {
  return String(s)
    .replace(/\s*→\s*\[\[[^\]]+\]\](?:[,、，]\s*\[\[[^\]]+\]\])*/g, '')
    .replace(/\[\[([^\]|]+)\|([^\]]+)\]\]/g, '$2')
    .replace(/\[\[([^\]]+)\]\]/g, (m, a) => a.split('/').pop())
    .trim();
}

const ICONS = /^(✅|⏳|⬜|❌|🟡|🔴)\uFE0F?\s*/u;
const STAR = /^⭐\uFE0F?\s*/u;

// One bullet -> { icon, star, item, status }.
//   leading ✅ ⏳ ⬜ ❌ 🟡 🔴 is the status icon (none written = ✅ done)
//   "- [ ] text" and "- [x] text" checkboxes count as ⬜ and ✅
//   ⭐ marks the win of the day, before or after the icon
//   "**Item**: status" or "Item: status" fills the two columns; otherwise the whole line is the item
function splitItem(text) {
  let t = String(text || '').trim();
  let icon = '✅';
  const box = t.match(/^\[( |x|X)\]\s+/);
  if (box) { icon = box[1] === ' ' ? '⬜' : '✅'; t = t.slice(box[0].length); }
  let star = false;
  if (STAR.test(t)) { star = true; t = t.replace(STAR, ''); }
  const ic = t.match(ICONS);
  if (ic) { icon = ic[1]; t = t.slice(ic[0].length); }
  if (STAR.test(t)) { star = true; t = t.replace(STAR, ''); }

  let item = t;
  let status = '';
  const bold = t.match(/^\*\*([^*]+)\*\*\s*[:：]?\s*(.*)$/s);
  if (bold) { item = bold[1]; status = bold[2]; }
  else {
    const cut = t.search(/: |：/);
    if (cut > 0 && cut <= 60 && !/https?$/.test(t.slice(0, cut))) { item = t.slice(0, cut); status = t.slice(cut + 1); }
  }
  return { icon, star, item: item.trim(), status: status.trim() };
}

function parseMorale(v) {
  if (Array.isArray(v) || v == null) return null;
  const m = String(v).match(/^(\d+(?:\.\d+)?)/);
  return m ? Number(m[1]) : null;
}

function parseDaily(text, date) {
  const lines = splitLines(text);
  const { data, bodyStart } = parseFrontmatter(lines);
  const challenge = data.challenge;
  const challenges = Array.isArray(challenge) ? challenge : challenge ? [challenge] : [];
  const focus = Array.isArray(data.focus) ? '' : data.focus || '';

  const items = [];
  let note = '';
  let fenced = false;
  for (let i = bodyStart; i < lines.length; i++) {
    const line = lines[i];
    const t = line.trim();
    if (/^(```|~~~)/.test(t)) { fenced = !fenced; continue; }
    if (fenced || !t) continue;
    const bullet = line.match(/^ ?[-*+]\s+(.*)$/); // top level only; nested bullets are detail
    if (bullet) {
      const cleaned = cleanItem(bullet[1]);
      if (cleaned && !/^\[( |x|X)\]$/.test(cleaned)) items.push(splitItem(cleaned));
      continue;
    }
    if (/^\s+[-*+]\s/.test(line)) continue;
    if (!note && !/^(#|>|\||<!--)/.test(t)) note = cleanItem(t);
  }
  return {
    date,
    morale: parseMorale(data.morale),
    focus: focus || null,
    challenges,
    note,
    items,
    hasDaily: true,
  };
}

// What the editor opens with when the day has no file yet. {{date}} and {{weekday}} are filled in.
const DEFAULT_TEMPLATE = [
  '---',
  'date: {{date}}',
  'morale:            # 1-5',
  'focus: ""          # the one thing that matters most today',
  'challenge: []      # e.g. ["Lost the pilot we were counting on"]',
  '---',
  '',
  '{{weekday}}.',
  '',
  '- ',
  '',
].join('\n');

function dailyTemplate(date, template) {
  return String(template || DEFAULT_TEMPLATE)
    .replace(/\{\{\s*date\s*\}\}/g, date)
    .replace(/\{\{\s*weekday\s*\}\}/g, weekdayOf(date));
}

module.exports = { isValidDate, weekdayOf, splitLines, parseFrontmatter, cleanItem, splitItem, parseDaily, dailyTemplate, DEFAULT_TEMPLATE };
