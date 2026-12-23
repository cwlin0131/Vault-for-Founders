/* Daily Log front end. Renders what the server parsed and sends edits back. No dependencies. */
'use strict';

const $ = (sel) => document.querySelector(sel);
const WD = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const PAGE = 30; // days drawn at first; the rest come with "Show earlier days"
const OPEN_KEY = 'daily-log-open';

// example.html carries its data inside the file and has no server: it shows the page, read-only.
const EXAMPLE = window.DAILY_LOG_EXAMPLE || null;

const S = { data: null, stamp: null, limit: PAGE, busy: false, loadedAt: '', fails: 0 };

// ---------- helpers ----------

function el(tag, cls, text) {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  if (text !== undefined) node.textContent = text;
  return node;
}

async function api(path, opts) {
  const res = await fetch(path, opts);
  const body = await res.json().catch(() => ({}));
  if (!res.ok) { const err = new Error(body.error || res.statusText); err.status = res.status; throw err; }
  return body;
}

function escapeHtml(s) {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

// Inline markdown only: `code`, **bold**, [text](https://link). Everything is escaped first.
function mdInline(s) {
  let t = escapeHtml(s);
  t = t.replace(/`([^`]+)`/g, '<code>$1</code>');
  t = t.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
  t = t.replace(/\[([^\]]+)\]\((https?:[^)\s]+)\)/g, '<a href="$2" target="_blank" rel="noopener">$1</a>');
  t = t.replace(/\[([^\]]+)\]\([^)]*\)/g, '$1');
  return t;
}
const plain = (s) => String(s).replace(/\*\*|`/g, '').replace(/\[([^\]]+)\]\([^)]*\)/g, '$1');

function dateOf(iso) { const [y, m, d] = iso.split('-').map(Number); return new Date(y, m - 1, d, 12); }
function dayLabel(iso, today) {
  const d = dateOf(iso);
  const md = `${MONTHS[d.getMonth()]} ${d.getDate()}`;
  const year = iso.slice(0, 4) === today.slice(0, 4) ? '' : `, ${d.getFullYear()}`;
  return (iso === today ? 'Today' : WD[d.getDay()]) + ' · ' + md + year;
}

function toast(title, lines) {
  const t = $('#toast');
  t.innerHTML = '';
  t.appendChild(el('b', '', title));
  (lines || []).forEach((l) => t.appendChild(el('div', 'toast-line', l)));
  t.classList.add('show');
  clearTimeout(t._timer);
  t._timer = setTimeout(() => t.classList.remove('show'), 6000);
  t.onclick = () => t.classList.remove('show');
}

// ---------- open / closed state ----------
// Kept per browser tab: a reload or an automatic refresh keeps what you opened; a new tab starts from the default.

function readOpen() { try { return JSON.parse(sessionStorage.getItem(OPEN_KEY) || 'null') || {}; } catch { return {}; } }
function saveOpen(map) { try { sessionStorage.setItem(OPEN_KEY, JSON.stringify(map)); } catch {} }
// ?open=2026-03-05,2026-03-09 opens exactly those days (used by the screenshot script and for sharing a view)
const FORCED_OPEN = (new URLSearchParams(location.search).get('open') || '').split(',').filter(Boolean);

// ---------- render ----------

function countLabel(items) {
  if (!items.length) return 'no items';
  const done = items.filter((x) => x.icon === '✅').length;
  return done === items.length ? `${done} done` : `${done}/${items.length} done`;
}

function moraleChip(m) {
  if (m == null) return el('span', 'lg-mor na', 'morale –');
  return el('span', 'lg-mor ' + (m >= 4 ? 'high' : m <= 2 ? 'low' : 'mid'), 'morale ' + m);
}

function dayCard(d, today, open) {
  const isToday = d.date === today;
  const ordered = [...d.items.filter((x) => x.star), ...d.items.filter((x) => !x.star)];
  const sec = el('section', 'lg-day' + (isToday ? ' is-today' : '') + (open ? ' is-open' : ''));
  sec.dataset.day = d.date;

  const head = el('div', 'lg-head');
  head.setAttribute('role', 'button');
  head.tabIndex = 0;
  head.setAttribute('aria-expanded', String(open));
  head.appendChild(el('span', 'lg-caret', open ? '▾' : '▸'));
  head.appendChild(el('h2', 'lg-date', dayLabel(d.date, today)));
  head.appendChild(moraleChip(d.morale));
  head.appendChild(el('span', 'lg-count' + (d.items.length ? '' : ' na'), countLabel(d.items)));

  // Summary: the day's focus if written; otherwise the first item titles, shown muted.
  const hasStar = ordered.some((x) => x.star);
  const focus = el('span', 'lg-focus' + (d.focus ? '' : ' is-auto'));
  if (d.focus) focus.innerHTML = '🎯 ' + (hasStar && !/^⭐/.test(d.focus) ? '⭐ ' : '') + mdInline(d.focus);
  else if (ordered.length) {
    focus.textContent = ordered.slice(0, 3).map((x) => (x.star ? '⭐ ' : '') + plain(x.item)).join(' · ') + (ordered.length > 3 ? ` · +${ordered.length - 3} more` : '');
  }
  head.appendChild(focus);

  if (!EXAMPLE) {
    const btn = el('button', 'btn btn-sm lg-edit', d.hasDaily ? 'Edit' : 'Write daily');
    btn.onclick = (ev) => { ev.stopPropagation(); openEditor(d.date); };
    btn.onkeydown = (ev) => ev.stopPropagation();
    head.appendChild(btn);
  }
  sec.appendChild(head);

  const body = el('div', 'lg-body');
  if (d.error) body.appendChild(el('div', 'lg-empty', 'Could not read this file: ' + d.error));
  if (d.note) { const n = el('div', 'lg-note'); n.innerHTML = mdInline(d.note); body.appendChild(n); }
  if (ordered.length || d.challenges.length) {
    const table = el('table', 'lg-tbl');
    table.innerHTML = '<thead><tr><th class="lg-c1">Item</th><th>Status</th></tr></thead>';
    const tb = el('tbody');
    ordered.forEach((x) => {
      const tr = el('tr', x.star ? 'is-star' : '');
      const a = el('td', 'lg-item'); a.innerHTML = mdInline(x.item);
      const b = el('td', 'lg-status');
      b.innerHTML = `<div class="lg-st"><span class="lg-icon">${x.star ? '⭐' : x.icon}</span><span>${x.status ? mdInline(x.status) : ''}</span></div>`;
      tr.append(a, b); tb.appendChild(tr);
    });
    d.challenges.forEach((c) => {
      const tr = el('tr', 'is-ch');
      const a = el('td', 'lg-item', 'Challenge');
      const b = el('td', 'lg-status');
      b.innerHTML = `<div class="lg-st"><span class="lg-icon">⚡</span><span>${mdInline(c)}</span></div>`;
      tr.append(a, b); tb.appendChild(tr);
    });
    table.appendChild(tb);
    body.appendChild(table);
  } else if (!d.error && !d.note) {
    body.appendChild(el('div', 'lg-empty', d.hasDaily ? 'Nothing logged for this day.' : 'No daily file for today yet.'));
  }
  sec.appendChild(body);

  const toggle = () => {
    const now = !sec.classList.contains('is-open');
    sec.classList.toggle('is-open', now);
    head.setAttribute('aria-expanded', String(now));
    head.querySelector('.lg-caret').textContent = now ? '▾' : '▸';
    const map = readOpen(); map[d.date] = now; saveOpen(map);
  };
  head.onclick = toggle;
  head.onkeydown = (ev) => { if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); toggle(); } };
  return sec;
}

function render() {
  const { today, days, source, vaultFound, vaultDirFound } = S.data;
  const list = [...days];
  if (!list.some((d) => d.date === today)) list.push({ date: today, morale: null, focus: null, challenges: [], note: '', items: [], hasDaily: false });
  list.sort((a, b) => (a.date < b.date ? 1 : -1));

  $('#source').textContent = `${source} · ${days.length} ${days.length === 1 ? 'day' : 'days'}`;
  const notice = $('#notice');
  notice.classList.toggle('hidden', vaultFound);
  if (!vaultFound) {
    notice.textContent = vaultDirFound
      ? `Daily folder not found: ${source}. Saving a daily here creates it. If your daily notes live somewhere else, set dailyDir in config.local.json and restart.`
      : `Vault folder not found: ${source}. Nothing can be saved yet. Set vaultPath in config.local.json to your vault, then restart.`;
  }

  // Default: open the most recent day that has something in it (today, once today has items).
  const hasRows = (d) => d.items.length || d.challenges.length;
  const map = readOpen();
  const latest = list.find(hasRows);
  if (latest && !(latest.date in map)) { map[latest.date] = true; saveOpen(map); }
  const isOpen = (date) => (FORCED_OPEN.length ? FORCED_OPEN.includes(date) : !!map[date]);

  const box = $('#log');
  const y = window.scrollY;
  box.innerHTML = '';
  list.slice(0, S.limit).forEach((d) => box.appendChild(dayCard(d, today, isOpen(d.date))));
  if (list.length > S.limit) {
    const more = el('button', 'btn lg-more', `Show earlier days (${list.length - S.limit})`);
    more.onclick = () => { S.limit += PAGE; render(); };
    box.appendChild(more);
  }
  window.scrollTo(0, y);
}

async function load() {
  S.data = EXAMPLE || await api('/api/log');
  S.stamp = S.data.stamp;
  render();
  document.body.classList.remove('is-loading');
  document.body.dataset.ready = '1';
  if (EXAMPLE) {
    document.body.classList.add('is-example');
    $('#reload-btn').classList.add('hidden');
    $('#loaded-at').textContent = 'Example with made-up data. Read-only.';
    return;
  }
  S.loadedAt = new Date().toLocaleTimeString([], { hour12: false });
  serverOk();
}

// The page keeps showing the last data when the server stops, so say so where the load time is.
function serverOk() {
  S.fails = 0;
  const at = $('#loaded-at');
  at.classList.remove('is-bad');
  at.textContent = 'Loaded ' + S.loadedAt;
}
function serverDown() {
  S.fails += 1;
  if (S.fails < 2) return; // one missed check can be a laptop waking up
  const at = $('#loaded-at');
  at.classList.add('is-bad');
  at.textContent = `Server not reachable. Showing data from ${S.loadedAt}.`;
}

// ---------- change detection ----------
// Every 30 seconds, and when you come back to this tab, ask the server whether any daily file changed.
// Only a real change redraws the page, and never while the editor is open.

function changedFiles(before, after) {
  const names = new Set([...Object.keys(before || {}), ...Object.keys(after || {})]);
  return [...names].filter((n) => (before || {})[n] !== (after || {})[n]).sort().reverse();
}

async function checkVault(auto) {
  if (EXAMPLE || S.busy || !S.data) return;
  S.busy = true;
  const btn = $('#reload-btn');
  if (!auto) btn.disabled = true;
  try {
    const next = await api('/api/stamp');
    const changed = changedFiles(S.stamp && S.stamp.files, next.files);
    if (auto && next.stamp === S.stamp.stamp) return serverOk();
    await load();
    if (changed.length) toast(auto ? 'Vault changed. Page updated.' : 'Reloaded from vault.', changed.slice(0, 5).concat(changed.length > 5 ? [`and ${changed.length - 5} more`] : []));
    else if (!auto) toast('Reloaded from vault.', ['No files changed since the last load.']);
  } catch (e) {
    if (!auto) { S.fails += 1; toast('Could not reach the dashboard server.', [e.message]); }
    serverDown();
  } finally {
    S.busy = false;
    btn.disabled = false;
  }
}

const editorOpen = () => !$('#editor-overlay').classList.contains('hidden');
$('#reload-btn').onclick = () => checkVault(false);
setInterval(() => { if (!document.hidden && !editorOpen()) checkVault(true); }, 30000);
document.addEventListener('visibilitychange', () => { if (!document.hidden && !editorOpen()) checkVault(true); });

// ---------- editor ----------
// Opens one daily file as plain text. Saving sends the hash of what was opened; if the file on disk
// no longer matches (Obsidian or an agent changed it), the server refuses and nothing is overwritten.

const E = { date: null, sha: null, original: '', mode: 'edit' };
const norm = (s) => s.replace(/\r\n/g, '\n');
const dirty = () => norm($('#editor-text').value) !== E.original;

function setMode(mode, message) {
  E.mode = mode;
  const msg = $('#editor-msg');
  msg.textContent = message || '';
  msg.className = 'editor-msg' + (mode === 'conflict' || mode === 'error' ? ' is-bad' : mode === 'confirm' ? ' is-warn' : '');
  const box = $('#editor-actions');
  box.innerHTML = '';
  const add = (label, cls, fn) => { const b = el('button', 'btn ' + cls, label); b.onclick = fn; box.appendChild(b); return b; };
  if (mode === 'confirm') {
    add('Keep editing', '', () => { setMode('edit'); $('#editor-text').focus(); });
    add('Discard changes', 'btn-danger', () => closeEditor(true));
  } else if (mode === 'conflict') {
    add('Cancel', '', () => requestClose());
    add('Load latest version', 'btn-primary', () => fillEditor(E.date));
  } else {
    add('Cancel', '', () => requestClose());
    add('Save to vault', 'btn-primary', saveEditor);
  }
}

async function fillEditor(date) {
  const file = await api('/api/daily?date=' + encodeURIComponent(date));
  E.date = file.date;
  E.sha = file.sha;
  E.original = norm(file.content);
  $('#editor-title').textContent = dayLabel(file.date, S.data.today);
  $('#editor-file').textContent = file.file;
  $('#editor-new').classList.toggle('hidden', !file.isNew);
  $('#editor-text').value = E.original;
  setMode('edit');
}

async function openEditor(date, fromLink) {
  try { await fillEditor(date); } catch (e) { toast('Could not open this day.', [e.message]); return; }
  $('#editor-overlay').classList.remove('hidden');
  document.body.classList.add('modal-open');
  // The editor has its own address, so the browser's Back button closes it.
  if (!fromLink) history.pushState({ editor: date }, '', '#edit/' + date);
  const ta = $('#editor-text');
  ta.focus();
  // New file: put the cursor on the first empty bullet.
  const at = ta.value.lastIndexOf('- ');
  if (at >= 0 && ta.value.slice(at + 2).trim() === '') ta.setSelectionRange(at + 2, at + 2);
}

// Give the keyboard focus back to the card the editor was opened from. Called again after a save redraws the page.
function focusBack(date) {
  if (!date || editorOpen()) return;
  const btn = document.querySelector(`.lg-day[data-day="${date}"] .lg-edit`);
  if (btn) btn.focus({ preventScroll: true });
}

function closeEditor(viaUi) {
  $('#editor-overlay').classList.add('hidden');
  document.body.classList.remove('modal-open');
  S.refocus = E.date;
  E.date = null;
  setTimeout(() => focusBack(S.refocus), 0);
  if (!viaUi || !location.hash.startsWith('#edit/')) return;
  if (history.state && history.state.editor) history.back(); // remove the entry openEditor added
  else history.replaceState(null, '', location.pathname + location.search); // opened from a link
}

function requestClose() {
  if (dirty() && E.mode !== 'confirm') return setMode('confirm', 'You have unsaved changes.');
  closeEditor(true);
}

async function saveEditor() {
  const date = E.date;
  try {
    await api('/api/daily', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ date, content: $('#editor-text').value, baseSha: E.sha }),
    });
  } catch (e) {
    if (e.status === 409) return setMode('conflict', 'This file was changed somewhere else after you opened it. Nothing was overwritten. Copy anything you want to keep, then load the latest version.');
    return setMode('error', 'Not saved: ' + e.message);
  }
  const file = $('#editor-file').textContent;
  closeEditor(true);
  await load();
  focusBack(date);
  toast('Saved to vault.', [file]);
}

$('#editor-overlay').addEventListener('mousedown', (ev) => { if (ev.target === $('#editor-overlay')) requestClose(); });
document.addEventListener('keydown', (ev) => {
  if (!editorOpen()) return;
  if (ev.key === 'Escape') { ev.preventDefault(); requestClose(); }
  // Keep Tab inside the dialog.
  if (ev.key === 'Tab') {
    const stops = [$('#editor-text'), ...$('#editor-actions').querySelectorAll('button')];
    const i = stops.indexOf(document.activeElement);
    ev.preventDefault();
    stops[(i + (ev.shiftKey ? -1 : 1) + stops.length) % stops.length].focus();
  }
  if ((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === 's') { ev.preventDefault(); if (E.mode === 'edit' || E.mode === 'error') saveEditor(); }
});
// Back button while the editor is open: close it, unless there is unsaved text (then stay and ask).
window.addEventListener('popstate', () => {
  const m = location.hash.match(/^#edit\/(\d{4}-\d{2}-\d{2})$/);
  if (m && !editorOpen() && !EXAMPLE) return openEditor(m[1], true);
  if (!m && editorOpen()) {
    if (dirty()) { history.pushState({ editor: E.date }, '', '#edit/' + E.date); return setMode('confirm', 'You have unsaved changes.'); }
    closeEditor(false);
  }
});
window.addEventListener('beforeunload', (ev) => { if (editorOpen() && dirty()) ev.preventDefault(); });

// ---------- start ----------

load().then(() => {
  const m = location.hash.match(/^#edit\/(\d{4}-\d{2}-\d{2})$/);
  if (m && !EXAMPLE) openEditor(m[1], true);
}).catch((e) => {
  document.body.classList.remove('is-loading');
  $('#log').innerHTML = '';
  $('#log').appendChild(el('div', 'lg-empty', 'Could not load the log: ' + e.message));
});
