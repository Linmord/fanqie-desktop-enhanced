import test from 'node:test';
import assert from 'node:assert/strict';
import {
  addSearchHistory,
  normalizeSearchQuery,
  readSearchHistory,
  removeSearchHistory,
  writeSearchHistory,
  SEARCH_HISTORY_KEY,
  SEARCH_HISTORY_LIMIT,
} from '../src/utils/searchHistory.ts';
import {
  buildRankId,
  DEFAULT_RANK_MOLD,
  pickDefaultCategory,
  RANK_MOLDS,
  sanitizeCategoryGroups,
} from '../src/utils/categoryRank.ts';
import {
  FALLBACK_PAGE_SIZE,
  mergeBookPage,
  mergeBooks,
  resolveHasMore,
} from '../src/utils/bookPaging.ts';
import {
  audioBoardRequest,
  audioBookMeta,
  audioBookTarget,
  selectAudioBoards,
} from '../src/utils/audioZone.ts';
import { bookStatBadges, formatReadCount } from '../src/utils/bookMeta.ts';

const book = (id, extra = {}) => ({
  id,
  title: `书 ${id}`,
  author: '作者',
  cover: '',
  description: '',
  category: '',
  wordCount: 0,
  status: '连载中',
  latestChapter: '',
  ...extra,
});

test('searchHistory: 规整空白、空词忽略、最新在前且去重', () => {
  assert.equal(normalizeSearchQuery('  斗罗   大陆  '), '斗罗 大陆');
  assert.equal(normalizeSearchQuery('   '), '');

  let history = [];
  history = addSearchHistory(history, '  斗罗大陆 ');
  assert.deepEqual(history, ['斗罗大陆']);
  history = addSearchHistory(history, '诡秘之主');
  assert.deepEqual(history, ['诡秘之主', '斗罗大陆']);
  // 重复搜索（忽略大小写与首尾空格）只移到最前，不新增一条
  history = addSearchHistory(history, '  诡秘之主  ');
  assert.deepEqual(history, ['诡秘之主', '斗罗大陆']);
  history = addSearchHistory(history, '   ');
  assert.deepEqual(history, ['诡秘之主', '斗罗大陆']);
});

test('searchHistory: 最多保留 12 条，remove 可删除指定词', () => {
  let history = [];
  for (let i = 0; i < SEARCH_HISTORY_LIMIT + 5; i++) {
    history = addSearchHistory(history, `词${i}`);
  }
  assert.equal(history.length, SEARCH_HISTORY_LIMIT);
  assert.equal(history[0], `词${SEARCH_HISTORY_LIMIT + 4}`);
  assert.equal(history.at(-1), `词${SEARCH_HISTORY_LIMIT + 4 - SEARCH_HISTORY_LIMIT + 1}`);

  assert.deepEqual(removeSearchHistory(['a', 'b', 'c'], 'B'), ['a', 'c']);
  assert.deepEqual(removeSearchHistory(['a', 'b'], '  '), ['a', 'b']);
});

test('searchHistory: localStorage 读写容错与坏数据过滤', () => {
  const map = new Map();
  const storage = {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v)),
  };
  writeSearchHistory(['  斗罗大陆 ', '诡秘之主', '斗罗大陆', ''], storage);
  assert.equal(map.has(SEARCH_HISTORY_KEY), true);
  assert.deepEqual(readSearchHistory(storage), ['斗罗大陆', '诡秘之主']);

  map.set(SEARCH_HISTORY_KEY, '{bad json');
  assert.deepEqual(readSearchHistory(storage), []);
  map.set(SEARCH_HISTORY_KEY, JSON.stringify(['ok', 123, null, '  ', 'OK', '另一条']));
  assert.deepEqual(readSearchHistory(storage), ['ok', '另一条']);

  const broken = {
    getItem: () => { throw new Error('denied'); },
    setItem: () => { throw new Error('denied'); },
  };
  assert.deepEqual(readSearchHistory(broken), []);
  assert.doesNotThrow(() => writeSearchHistory(['x'], broken));
  assert.deepEqual(readSearchHistory(null), []);
});

test('categoryRank: rankId 构造与默认分类', () => {
  assert.equal(buildRankId('1', '2', '1141'), '1_2_1141');
  assert.equal(buildRankId('0', '1', '1139'), '0_1_1139');
  assert.deepEqual(RANK_MOLDS.map((m) => m.id), ['2', '1']);
  assert.equal(DEFAULT_RANK_MOLD, '2');
  assert.equal(pickDefaultCategory({ id: '1', name: '男频', children: [{ id: '1141', name: '西方奇幻' }] }), '1141');
  assert.equal(pickDefaultCategory(null), '');
  assert.equal(pickDefaultCategory({ id: '1', name: '男频', children: [] }), '');
});

test('categoryRank: 非法分类数据被过滤', () => {
  const groups = sanitizeCategoryGroups([
    { id: '1', name: '男频', children: [{ id: '1141', name: '西方奇幻' }, { id: null, name: '坏' }] },
    { id: 0, name: '女频', children: [] },
    null,
    { id: '2' },
  ]);
  assert.deepEqual(groups, [
    { id: '1', name: '男频', children: [{ id: '1141', name: '西方奇幻' }] },
    { id: '0', name: '女频', children: [] },
  ]);
  assert.deepEqual(sanitizeCategoryGroups('bad'), []);
});

test('bookPaging: mergeBooks 按 id 去重并保留顺序', () => {
  const merged = mergeBooks([book('a'), book('b')], [book('b'), book('c'), book('a'), book('d')]);
  assert.deepEqual(merged.map((b) => b.id), ['a', 'b', 'c', 'd']);
  assert.deepEqual(mergeBooks([], []), []);
});

test('bookPaging: hasMore 优先用后端字段，其次 total，最后按页大小兜底', () => {
  assert.equal(resolveHasMore({ hasMore: false, total: 100 }, 10, 30), false);
  assert.equal(resolveHasMore({ hasMore: true, total: 5 }, 5, 5), true);
  assert.equal(resolveHasMore({ total: 100 }, 30, 30), true);
  assert.equal(resolveHasMore({ total: 100 }, 100, 30), false);
  assert.equal(resolveHasMore({}, 0, FALLBACK_PAGE_SIZE - 1), false);
  assert.equal(resolveHasMore({}, 0, FALLBACK_PAGE_SIZE), true);
  assert.equal(resolveHasMore({}, 0, 0), false);
});

test('bookPaging: 分页合并去重；空页或整页重复立即判停', () => {
  const first = mergeBookPage([], [book('a'), book('b')], { hasMore: true, total: 4 });
  assert.deepEqual(first.books.map((b) => b.id), ['a', 'b']);
  assert.equal(first.added, 2);
  assert.equal(first.hasMore, true);

  const second = mergeBookPage(first.books, [book('b'), book('c')], { hasMore: true, total: 4 });
  assert.deepEqual(second.books.map((b) => b.id), ['a', 'b', 'c']);
  assert.equal(second.added, 1);
  assert.equal(second.hasMore, true);

  // 后端忽略 page 返回同一批：没有新增就停，避免无限加载更多
  const dup = mergeBookPage(second.books, [book('a'), book('b'), book('c')], { hasMore: true });
  assert.equal(dup.added, 0);
  assert.equal(dup.hasMore, false);

  const empty = mergeBookPage(second.books, [], { hasMore: true });
  assert.equal(empty.added, 0);
  assert.equal(empty.hasMore, false);

  // 无 hasMore 时按本页条数兜底
  const shortPage = mergeBookPage([], [book('x')], {});
  assert.equal(shortPage.hasMore, false);
  const fullPage = mergeBookPage([], Array.from({ length: 20 }, (_, i) => book(`p${i}`)), {});
  assert.equal(fullPage.hasMore, true);
});

test('audioZone: 只挑选听书榜与听书推荐并保持顺序', () => {
  const metas = [
    { id: 'recommend', name: '推荐榜', desc: '', group: 'main' },
    { id: 'audio', name: '听书', desc: '推荐', group: 'main' },
    { id: 'audio_hot', name: '听书榜', desc: '热度', group: 'main' },
  ];
  assert.deepEqual(selectAudioBoards(metas).map((m) => m.id), ['audio_hot', 'audio']);
  assert.deepEqual(selectAudioBoards([{ id: 'recommend', name: '推荐', desc: '', group: 'main' }]), []);
  assert.deepEqual(selectAudioBoards([]), []);
  assert.equal(audioBoardRequest('audio'), 24);
  assert.equal(audioBoardRequest('audio_hot'), 0);
});

test('audioZone: 卡片跳转与首页听书榜一致', () => {
  assert.deepEqual(audioBookTarget({ id: 'n1', audio: true, novelId: 'novel1' }), {
    path: 'reader',
    href: '/reader/novel1?listen=1',
  });
  assert.deepEqual(audioBookTarget({ id: 'a1', audio: true }), {
    path: 'reader',
    href: '/reader/a1?listen=1',
  });
  assert.deepEqual(audioBookTarget({ id: 'a2', audio: true, novelId: 'a2' }), {
    path: 'reader',
    href: '/reader/a2?listen=1',
  });
  assert.deepEqual(audioBookTarget({ id: 'b1' }), { path: 'book', href: '/book/b1' });
  assert.deepEqual(audioBookTarget({ id: 's1', drama: true, seriesId: 's1' }), {
    path: 'drama',
    href: '/drama/s1',
  });
});

test('audioZone: 卡片副标题不伪造数据', () => {
  assert.equal(audioBookMeta({ rankScore: '2529.4万热度', readCntText: '6027人在听', readCount: 6027 }, true), '2529.4万热度');
  assert.equal(audioBookMeta({ rankScore: '2529.4万热度', readCntText: '6027人在听' }, false), '6027人在听');
  assert.equal(audioBookMeta({ readCount: 12000 }, false), '1.2 万人在听');
  assert.equal(audioBookMeta({ readCount: 900 }, false), '900 人在听');
  assert.equal(audioBookMeta({}, false), '');
});

test('bookMeta: 详情统计只展示已有字段', () => {
  assert.equal(formatReadCount(120000000), '1.2 亿人在读');
  assert.equal(formatReadCount(25000), '2.5 万人在读');
  assert.equal(formatReadCount(320), '320 人在读');
  assert.equal(formatReadCount(undefined), '');

  assert.deepEqual(bookStatBadges({}), []);
  assert.deepEqual(
    bookStatBadges({ score: '8.2', readCount: 25000, shelfCount: 12000 }),
    [
      { key: 'score', text: '评分 8.2' },
      { key: 'reading', text: '2.5 万人在读' },
      { key: 'shelf', text: '1.2万 人在书架' },
    ],
  );
  // readCntText 优先于 readCount
  assert.deepEqual(bookStatBadges({ readCntText: '6027人在读', readCount: 9999 }), [
    { key: 'reading', text: '6027人在读' },
  ]);
  assert.deepEqual(bookStatBadges({ shelfCount: 0 }), []);
});
