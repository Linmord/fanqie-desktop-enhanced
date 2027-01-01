import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_REVIEW_SORT,
  REVIEW_SORT_TABS,
  calcReviewDist,
  formatDurationText,
  formatReviewCount,
  formatReviewDurationTags,
  formatReviewTime,
  mergeReviewPage,
  normalizeReviewDist,
  normalizeReviewPage,
  normalizeReviewSort,
  normalizeReviewSummary,
  pickReviewScore,
  reviewCountOf,
  summaryScoreText,
} from '../src/utils/reviewFormat.ts';

test('formatReviewTime formats seconds and milliseconds as YYYY-MM-DD', () => {
  const noon = new Date(2024, 0, 2, 12, 0, 0).getTime();
  assert.equal(formatReviewTime(noon / 1000), '2024-01-02');
  assert.equal(formatReviewTime(noon), '2024-01-02');
  assert.equal(formatReviewTime(0), '');
  assert.equal(formatReviewTime(-10), '');
  assert.equal(formatReviewTime(NaN), '');
  assert.equal(formatReviewTime(undefined), '');
  assert.equal(formatReviewTime('bad'), '');
});

test('formatDurationText converts seconds into readable Chinese durations', () => {
  assert.equal(formatDurationText(45), '45 秒');
  assert.equal(formatDurationText(60), '1 分钟');
  assert.equal(formatDurationText(125), '2 分钟');
  assert.equal(formatDurationText(3600), '1 小时');
  assert.equal(formatDurationText(5400), '1.5 小时');
  assert.equal(formatDurationText(7200), '2 小时');
  assert.equal(formatDurationText(0), '');
  assert.equal(formatDurationText(-5), '');
  assert.equal(formatDurationText(NaN), '');
  assert.equal(formatDurationText(null), '');
});

test('formatReviewDurationTags only uses real read/listen durations', () => {
  assert.deepEqual(formatReviewDurationTags({}), []);
  assert.deepEqual(formatReviewDurationTags(null), []);
  assert.deepEqual(formatReviewDurationTags({ readDuration: 43200 }), ['阅读 12 小时后点评']);
  assert.deepEqual(formatReviewDurationTags({ listenDuration: 5400 }), ['听书 1.5 小时']);
  assert.deepEqual(
    formatReviewDurationTags({ readDuration: 3600, listenDuration: 120 }),
    ['阅读 1 小时后点评', '听书 2 分钟'],
  );
  assert.deepEqual(formatReviewDurationTags({ readDuration: -1, listenDuration: 0 }), []);
});

test('normalizeReviewDist validates five non-negative buckets', () => {
  assert.deepEqual(normalizeReviewDist([10, 0, 5, 5, 0], true), [10, 0, 5, 5, 0]);
  assert.deepEqual(normalizeReviewDist(['10', '0', 5, '5', 0], true), [10, 0, 5, 5, 0]);
  assert.equal(normalizeReviewDist([1, 2, 3], true), null);
  assert.equal(normalizeReviewDist([1, 2, 3, 4, -1], true), null);
  assert.equal(normalizeReviewDist([1, 2, 3, 4, NaN], true), null);
  assert.equal(normalizeReviewDist(null, true), null);
  assert.equal(normalizeReviewDist([1, 2, 3, 4, 5], false), null);
});

test('calcReviewDist requires distAvailable and computes 5-to-1 star percentages', () => {
  assert.equal(calcReviewDist([10, 0, 5, 5, 0], false), null);
  assert.equal(calcReviewDist([10, 0, 5, 5, 0], undefined), null);
  assert.equal(calcReviewDist([0, 0, 0, 0, 0], true), null);
  assert.equal(calcReviewDist([1, 2, 3], true), null);
  const rows = calcReviewDist([10, 0, 5, 5, 0], true);
  assert.deepEqual(rows, [
    { star: 5, count: 10, percent: 50 },
    { star: 4, count: 0, percent: 0 },
    { star: 3, count: 5, percent: 25 },
    { star: 2, count: 5, percent: 25 },
    { star: 1, count: 0, percent: 0 },
  ]);
  const thirds = calcReviewDist([1, 1, 1, 0, 0], true);
  assert.equal(thirds[0].percent, 33);
  assert.equal(thirds[1].percent, 33);
  assert.equal(thirds[2].percent, 33);
});

test('normalizeReviewSummary keeps only valid fields and marks unavailable dist', () => {
  assert.equal(normalizeReviewSummary(null), null);
  assert.equal(normalizeReviewSummary('bad'), null);
  assert.equal(normalizeReviewSummary({}), null);
  assert.deepEqual(normalizeReviewSummary({ score: '8.6', count: 12, total: 20 }), {
    score: '8.6',
    count: 12,
    total: 20,
    distAvailable: false,
  });
  const withDist = normalizeReviewSummary({
    score: 9.1,
    total: 30,
    dist: [20, 5, 3, 1, 1],
    distAvailable: true,
  });
  assert.deepEqual(withDist, {
    score: 9.1,
    total: 30,
    dist: [20, 5, 3, 1, 1],
    distAvailable: true,
  });
  const unavailable = normalizeReviewSummary({ score: '7.0', distAvailable: false, dist: [1, 2, 3, 4, 5] });
  assert.equal(unavailable.distAvailable, false);
  assert.equal(unavailable.dist, undefined);
});

test('score and count helpers never fabricate missing data', () => {
  assert.equal(summaryScoreText({ score: '8.2' }), '8.2');
  assert.equal(summaryScoreText({ score: 8.25 }), '8.3');
  assert.equal(summaryScoreText({ score: '0' }), '');
  assert.equal(summaryScoreText({ score: 0 }), '');
  assert.equal(summaryScoreText({ score: '' }), '');
  assert.equal(summaryScoreText(null), '');
  assert.equal(pickReviewScore('9.0', { score: '8.0' }), '9.0');
  assert.equal(pickReviewScore('', { score: '8.0' }), '8.0');
  assert.equal(pickReviewScore(undefined, { score: 7.5 }), '7.5');
  assert.equal(pickReviewScore(undefined, null), '');
  assert.equal(reviewCountOf({ count: 5, total: 99 }), 5);
  assert.equal(reviewCountOf({ total: 99 }), 99);
  assert.equal(reviewCountOf({ count: '12' }), 12);
  assert.equal(reviewCountOf({}), null);
  assert.equal(formatReviewCount(0), '');
  assert.equal(formatReviewCount(3), '3 人点评');
  assert.equal(formatReviewCount(null), '');
});

test('review sort mapping and tab list stay in sync', () => {
  assert.deepEqual(REVIEW_SORT_TABS.map((t) => t.key), ['all', 'latest', 'likes', 'long']);
  assert.equal(DEFAULT_REVIEW_SORT, 'all');
  assert.equal(normalizeReviewSort('likes'), 'likes');
  assert.equal(normalizeReviewSort('latest'), 'latest');
  assert.equal(normalizeReviewSort('long'), 'long');
  assert.equal(normalizeReviewSort('all'), 'all');
  assert.equal(normalizeReviewSort('unknown'), 'all');
  assert.equal(normalizeReviewSort(null), 'all');
});

test('normalizeReviewPage drops malformed items and dedupes by id', () => {
  assert.deepEqual(normalizeReviewPage(null), { items: [], cursor: '', hasMore: false, total: null });
  const page = normalizeReviewPage({
    items: [
      null,
      { content: 'no id' },
      {
        id: 101,
        user: { name: ' 小明 ', avatar: ' https://a/b.png ' },
        content: '很好看',
        images: [' https://a/1.png ', '', 3],
        timestamp: 1700000000,
        readDuration: 3600,
        authorLiked: true,
        liked: true,
        likedCount: 8,
        replyCount: 2,
        stars: 5,
      },
      { id: '101', content: 'duplicate' },
      { id: '102', content: 123 },
    ],
    cursor: 'next-cursor',
    total: '2',
  });
  assert.equal(page.items.length, 2);
  assert.equal(page.items[0].id, '101');
  assert.deepEqual(page.items[0].user, { name: '小明', avatar: 'https://a/b.png' });
  assert.deepEqual(page.items[0].images, ['https://a/1.png']);
  assert.equal(page.items[0].content, '很好看');
  assert.equal(page.items[0].likedCount, 8);
  assert.equal(page.items[1].content, '');
  assert.equal(page.cursor, 'next-cursor');
  assert.equal(page.hasMore, true);
  assert.equal(page.total, 2);
});

test('normalizeReviewPage hasMore falls back to cursor presence', () => {
  assert.equal(normalizeReviewPage({ items: [], cursor: 'c1' }).hasMore, true);
  assert.equal(normalizeReviewPage({ items: [], cursor: '' }).hasMore, false);
  assert.equal(normalizeReviewPage({ items: [], cursor: 'c1', hasMore: false }).hasMore, false);
  assert.equal(normalizeReviewPage({ items: [], cursor: '', hasMore: true }).hasMore, true);
});

test('mergeReviewPage appends deduped items and stops on empty/duplicate pages', () => {
  const existing = [
    { id: 'a', content: 'one' },
    { id: 'b', content: 'two' },
  ];
  const merged = mergeReviewPage(existing, {
    items: [
      { id: 'b', content: 'two-again' },
      { id: 'c', content: 'three' },
      { id: 'd', content: 'four' },
    ],
    cursor: 'c2',
    hasMore: true,
    total: 10,
  });
  assert.deepEqual(merged.items.map((r) => r.id), ['a', 'b', 'c', 'd']);
  assert.equal(merged.added, 2);
  assert.equal(merged.hasMore, true);
  assert.equal(merged.cursor, 'c2');
  assert.equal(merged.total, 10);

  const duplicateOnly = mergeReviewPage(existing, {
    items: [{ id: 'a', content: 'dup' }],
    cursor: 'c3',
    hasMore: true,
  });
  assert.equal(duplicateOnly.added, 0);
  assert.equal(duplicateOnly.hasMore, false);
  assert.equal(duplicateOnly.items.length, 2);

  const emptyPage = mergeReviewPage(existing, { items: [], cursor: 'c4', hasMore: true });
  assert.equal(emptyPage.added, 0);
  assert.equal(emptyPage.hasMore, false);

  const noCursor = mergeReviewPage(existing, {
    items: [{ id: 'e', content: 'five' }],
    cursor: '',
    hasMore: true,
  });
  assert.equal(noCursor.added, 1);
  assert.equal(noCursor.hasMore, false);

  const lastPage = mergeReviewPage(existing, {
    items: [{ id: 'e', content: 'five' }],
    cursor: 'c5',
    hasMore: false,
  });
  assert.equal(lastPage.hasMore, false);
});
