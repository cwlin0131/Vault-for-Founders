'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { isValidDate, parseDaily, splitItem, dailyTemplate } = require('../lib/daily-parser');

test('isValidDate accepts real calendar dates only', () => {
  assert.equal(isValidDate('2026-03-09'), true);
  assert.equal(isValidDate('2024-02-29'), true);
  assert.equal(isValidDate('2026-02-30'), false);
  assert.equal(isValidDate('2026-13-01'), false);
  assert.equal(isValidDate('2026-3-9'), false);
  assert.equal(isValidDate('../2026-03-09'), false);
  assert.equal(isValidDate(null), false);
});

test('reads morale, focus, challenge and bullets', () => {
  const d = parseDaily([
    '---',
    'date: 2026-03-04',
    'morale: 2',
    'focus: "Decision call"',
    'challenge:',
    '  - "They said no"',
    '---',
    '',
    'Wednesday. Rough one.',
    '',
    '- **Call**: said no',
    '- Walked 40 minutes',
  ].join('\n'), '2026-03-04');
  assert.equal(d.morale, 2);
  assert.equal(d.focus, 'Decision call');
  assert.deepEqual(d.challenges, ['They said no']);
  assert.equal(d.note, 'Wednesday. Rough one.');
  assert.equal(d.items.length, 2);
  assert.deepEqual(d.items[0], { icon: '✅', star: false, item: 'Call', status: 'said no' });
  assert.deepEqual(d.items[1], { icon: '✅', star: false, item: 'Walked 40 minutes', status: '' });
});

test('an untouched template is an empty day, not a day with one blank item', () => {
  const d = parseDaily(dailyTemplate('2026-03-09'), '2026-03-09');
  assert.equal(d.morale, null);
  assert.equal(d.focus, null);
  assert.deepEqual(d.challenges, []);
  assert.deepEqual(d.items, []);
  assert.equal(d.note, 'Monday.');
});

test('challenge accepts every common way of writing it', () => {
  const fm = (c) => parseDaily(`---\n${c}\n---\n`, '2026-01-01').challenges;
  assert.deepEqual(fm('challenge: []'), []);
  assert.deepEqual(fm('challenge:'), []);
  assert.deepEqual(fm('challenge: "One thing"'), ['One thing']);
  assert.deepEqual(fm('challenge: ["A, with comma", B]'), ['A, with comma', 'B']);
  assert.deepEqual(fm('challenge:\n  - A\n  - "B"'), ['A', 'B']);
  assert.deepEqual(fm('challenge:\n  - title: "Named"\n    since: 2026-01-01\n  - since: 2026-01-02\n    title: Later key'), ['Named', 'Later key']);
});

test('frontmatter: comments, unquoted values, CRLF and BOM', () => {
  const d = parseDaily('\uFEFF---\r\nmorale: 4   # good day\r\nfocus: Ship the fix # today\r\n---\r\n\r\n- One\r\n', '2026-01-01');
  assert.equal(d.morale, 4);
  assert.equal(d.focus, 'Ship the fix');
  assert.equal(d.items.length, 1);
});

test('a file with no frontmatter still shows its bullets', () => {
  const d = parseDaily('# Notes\n\n- First\n- Second\n', '2026-01-01');
  assert.equal(d.morale, null);
  assert.equal(d.items.length, 2);
  assert.equal(d.note, '');
});

test('only top-level bullets count; code blocks and nested bullets are skipped', () => {
  const d = parseDaily('- Top\n  - detail\n    - deeper\n```\n- not an item\n```\n* Also top\n', '2026-01-01');
  assert.deepEqual(d.items.map((x) => x.item), ['Top', 'Also top']);
});

test('splitItem: icons, star, checkboxes', () => {
  assert.deepEqual(splitItem('⏳ **Pricing page**: draft done'), { icon: '⏳', star: false, item: 'Pricing page', status: 'draft done' });
  assert.deepEqual(splitItem('⭐ **Signed**: first annual contract'), { icon: '✅', star: true, item: 'Signed', status: 'first annual contract' });
  assert.deepEqual(splitItem('✅ ⭐ Closed the round'), { icon: '✅', star: true, item: 'Closed the round', status: '' });
  assert.equal(splitItem('[ ] Reply to investor').icon, '⬜');
  assert.equal(splitItem('[x] Reply to investor').icon, '✅');
  assert.equal(splitItem('❌ Deal: lost').icon, '❌');
});

test('splitItem: where the item ends and the status begins', () => {
  assert.deepEqual(splitItem('Investor update: sent to 14 angels'), { icon: '✅', star: false, item: 'Investor update', status: 'sent to 14 angels' });
  assert.equal(splitItem('Standup moved to 10:30').status, ''); // a time is not a separator
  assert.equal(splitItem('Read https://example.com/post').status, '');
  assert.equal(splitItem('**Bold only**').item, 'Bold only');
});

test('wiki links are shown by name and trailing pointers are dropped', () => {
  const d = parseDaily('- Met [[people/dana-lee|Dana]] about pricing → [[projects/pricing/README]]\n- Updated [[context/positioning]]\n', '2026-01-01');
  assert.equal(d.items[0].item, 'Met Dana about pricing');
  assert.equal(d.items[1].item, 'Updated positioning');
});

test('template fills in date and weekday, and a custom template works', () => {
  assert.match(dailyTemplate('2026-03-09'), /^---\ndate: 2026-03-09\n/);
  assert.match(dailyTemplate('2026-03-09'), /\nMonday\.\n/);
  assert.equal(dailyTemplate('2026-03-08', '# {{date}} ({{ weekday }})'), '# 2026-03-08 (Sunday)');
});

test('the sample vault parses: 8 days, two starred wins, one challenge day', () => {
  const dir = path.join(__dirname, '..', 'sample-vault', 'daily');
  const days = fs.readdirSync(dir).filter((f) => f.endsWith('.md')).map((f) => parseDaily(fs.readFileSync(path.join(dir, f), 'utf8'), f.slice(0, 10)));
  assert.equal(days.length, 8);
  for (const d of days) {
    assert.ok(d.morale >= 1 && d.morale <= 5, d.date + ' morale');
    assert.ok(d.focus, d.date + ' focus');
    assert.ok(d.items.length >= 3 && d.items.length <= 6, d.date + ' item count');
  }
  assert.equal(days.filter((d) => d.items.some((x) => x.star)).length, 2);
  assert.equal(days.filter((d) => d.challenges.length).length, 1);
});
