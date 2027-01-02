import test from 'node:test';
import assert from 'node:assert/strict';

import {
  HOT_SEARCH_LIMIT,
  isHotSearchVisible,
  normalizeHotSearchWords,
} from '../src/utils/searchHot.ts';
import {
  ME_VERSION_NOTE,
  buildMeEntries,
  formatCountText,
  formatUnreadText,
  formatVersionLabel,
  normalizeCount,
  resolveUnreadTotal,
} from '../src/utils/mePage.ts';

test('searchHot: only available===true with items array produces words', () => {
  assert.deepEqual(normalizeHotSearchWords(null), []);
  assert.deepEqual(normalizeHotSearchWords({ available: false, items: [{ title: 'A' }] }), []);
  assert.deepEqual(normalizeHotSearchWords({ available: 'true', items: [{ title: 'A' }] }), []);
  assert.deepEqual(normalizeHotSearchWords({ available: true, items: null }), []);
  assert.deepEqual(normalizeHotSearchWords({ available: true, items: [] }), []);
  assert.equal(isHotSearchVisible({ available: false, items: [{ title: 'A' }] }), false);
  assert.equal(isHotSearchVisible({ available: true, items: [] }), false);
  assert.equal(isHotSearchVisible({ available: true, items: [{ title: 'A' }] }), true);
});

test('searchHot: trims, drops blanks/invalid, dedupes case-insensitively and caps limit', () => {
  const words = normalizeHotSearchWords(
    {
      available: true,
      items: [
        { title: '  十日终焉  ' },
        { title: '' },
        { title: '   ' },
        { title: 123 },
        null,
        { title: '十日终焉' },
        { title: '剑来' },
        { title: '剑来' },
        { title: '诡秘之主' },
      ],
    },
    3,
  );
  assert.deepEqual(words, ['十日终焉', '剑来', '诡秘之主']);
  assert.equal(normalizeHotSearchWords({ available: true, items: [{ title: 'A' }] }, 0).length, 0);
  assert.equal(normalizeHotSearchWords({ available: true, items: [{ title: 'A' }] }, -1).length, 0);
});

test('searchHot: default limit keeps order and does not require heat/discuss fields', () => {
  const items = Array.from({ length: HOT_SEARCH_LIMIT + 5 }, (_, i) => ({ title: `词${i}` }));
  const words = normalizeHotSearchWords({ available: true, items });
  assert.equal(words.length, HOT_SEARCH_LIMIT);
  assert.equal(words[0], '词0');
  assert.equal(words[HOT_SEARCH_LIMIT - 1], `词${HOT_SEARCH_LIMIT - 1}`);
});

test('mePage: normalizeCount accepts non-negative finite numbers/strings only', () => {
  assert.equal(normalizeCount(0), 0);
  assert.equal(normalizeCount(12.9), 12);
  assert.equal(normalizeCount('7'), 7);
  assert.equal(normalizeCount(-1), null);
  assert.equal(normalizeCount(Number.NaN), null);
  assert.equal(normalizeCount(Number.POSITIVE_INFINITY), null);
  assert.equal(normalizeCount(''), null);
  assert.equal(normalizeCount(null), null);
  assert.equal(normalizeCount(undefined), null);
  assert.equal(normalizeCount('abc'), null);
});

test('mePage: count formatting never fabricates a missing number', () => {
  assert.equal(formatCountText(null, '条'), '—');
  assert.equal(formatCountText(undefined, '本'), '—');
  assert.equal(formatCountText(0, '条'), '0 条');
  assert.equal(formatCountText(3, '本'), '3 本');
  assert.equal(formatCountText('5', '条'), '5 条');
});

test('mePage: unread text handles missing, zero, normal and overflow values', () => {
  assert.equal(formatUnreadText(null), '—');
  assert.equal(formatUnreadText(0), '暂无未读');
  assert.equal(formatUnreadText(5), '5 条未读');
  assert.equal(formatUnreadText(99), '99 条未读');
  assert.equal(formatUnreadText(120), '99+ 条未读');
});

test('mePage: resolveUnreadTotal reads real messageCenter unread.total only', () => {
  assert.equal(resolveUnreadTotal({ unread: { total: 8 } }), 8);
  assert.equal(resolveUnreadTotal({ unread: { total: 0 } }), 0);
  assert.equal(resolveUnreadTotal({ unread: {} }), null);
  assert.equal(resolveUnreadTotal({}), null);
  assert.equal(resolveUnreadTotal(null), null);
  assert.equal(resolveUnreadTotal({ unread: { total: '12' } }), 12);
});

test('mePage: version label matches package version style', () => {
  assert.equal(formatVersionLabel('7.5.1'), 'v7.5.1');
  assert.equal(formatVersionLabel(''), '—');
  assert.equal(formatVersionLabel('  '), '—');
  assert.equal(ME_VERSION_NOTE, '对齐番茄 APP Ver 7.5.1');
});

test('mePage: entry list contains only real pages and formats real counts', () => {
  const entries = buildMeEntries({ history: 4, bookshelf: 2, unread: 7 });
  assert.deepEqual(
    entries.map((entry) => entry.key),
    ['messages', 'history', 'bookshelf', 'downloads', 'community', 'settings'],
  );
  assert.deepEqual(
    entries.map((entry) => entry.to),
    ['/messages', '/history', '/bookshelf', '/downloads', '/community', '/settings'],
  );
  assert.equal(entries.find((entry) => entry.key === 'messages').countText, '7 条未读');
  assert.equal(entries.find((entry) => entry.key === 'history').countText, '4 条');
  assert.equal(entries.find((entry) => entry.key === 'bookshelf').countText, '2 本');
  assert.equal(entries.find((entry) => entry.key === 'downloads').countText, '');

  const labels = entries.map((entry) => entry.label).join(' ');
  for (const forbidden of ['金币', '余额', '商城', '福利']) {
    assert.equal(labels.includes(forbidden), false);
  }
});

test('mePage: missing counts fall back to em dash and zero unread to 暂无未读', () => {
  const entries = buildMeEntries({ unread: 0 });
  assert.equal(entries.find((entry) => entry.key === 'messages').countText, '暂无未读');
  assert.equal(entries.find((entry) => entry.key === 'history').countText, '—');
  assert.equal(entries.find((entry) => entry.key === 'bookshelf').countText, '—');
});
