import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

import {
  DEFAULT_SEARCH_TYPE,
  SEARCH_TYPE_TABS,
  filterResultsByTab,
  groupSearchResults,
  normalizeSearchCache,
  normalizeSearchType,
  searchResultHref,
  searchResultMeta,
  searchResultType,
  searchTypeLabel,
} from '../src/utils/searchTypes.ts';
import {
  applyOptimisticReviewLike,
  applyReviewLikeResult,
  mergeReviewReplyPage,
  replyAuthorId,
  replyAuthorName,
  replyTargetText,
  replaceReviewById,
  reviewAuthorId,
  reviewDetailPath,
  userProfilePath,
} from '../src/utils/reviewInteractions.ts';
import {
  PROFILE_TABS,
  formatProfileReadSummary,
  mergeUserBookshelfPage,
  mergeUserReviewsPage,
  normalizeBookshelfFilters,
  normalizeUserBookshelf,
  normalizeUserProfile,
  normalizeUserReviews,
  profileStatCells,
  profileStatText,
} from '../src/utils/userProfile.ts';
import {
  mergeCircleSyncPage,
  normalizeCircleSync,
  syncedCircleMeta,
} from '../src/utils/circleSync.ts';
import {
  communitySearchParams,
  communitySearchPath,
  hotSearchSearchPath,
  normalizeCommunityCard,
  normalizeCommunityHotSearch,
  normalizeCommunityPost,
  normalizeCommunitySearch,
  parseHotSearchSchema,
} from '../src/services/communityApi.ts';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => readFileSync(path.join(root, rel), 'utf8');

// ---------- 意见 2：搜索类型 ----------

test('搜索类型 Tab：顺序与 key 对齐 Go search.type（all/novel/drama/comic/audio）', () => {
  assert.deepEqual(
    SEARCH_TYPE_TABS.map((tab) => [tab.key, tab.label]),
    [['all', '全部'], ['novel', '小说'], ['drama', '短剧'], ['comic', '漫画'], ['audio', '听书']],
  );
  assert.equal(DEFAULT_SEARCH_TYPE, 'all');
  assert.equal(normalizeSearchType('novel'), 'novel');
  assert.equal(normalizeSearchType('book'), 'novel');
  assert.equal(normalizeSearchType('shortplay'), 'drama');
  assert.equal(normalizeSearchType('manhua'), 'comic');
  assert.equal(normalizeSearchType('listen'), 'audio');
  assert.equal(normalizeSearchType('小说'), 'novel');
  assert.equal(normalizeSearchType('短剧'), 'drama');
  assert.equal(normalizeSearchType('漫画'), 'comic');
  assert.equal(normalizeSearchType('听书'), 'audio');
  assert.equal(normalizeSearchType('weird'), 'all');
  assert.equal(normalizeSearchType(''), 'all');
});

test('搜索结果类型识别与卡片文案：短剧标集数、漫画/听书/小说标类型与作者', () => {
  assert.equal(searchResultType({ drama: true }), 'drama');
  assert.equal(searchResultType({ audio: true }), 'audio');
  assert.equal(searchResultType({ comic: true }), 'comic');
  assert.equal(searchResultType({ type: 'audio' }), 'audio');
  assert.equal(searchResultType({ type: 'novel' }), 'novel');
  assert.equal(searchResultType({}), 'novel');
  assert.equal(searchTypeLabel('drama'), '短剧');
  assert.equal(searchTypeLabel('comic'), '漫画');
  assert.equal(searchTypeLabel('audio'), '听书');
  assert.equal(searchTypeLabel('novel'), '小说');

  assert.equal(
    searchResultMeta({ arts: 1, author: '编剧甲', drama: true, episodeCount: 88 }),
    '短剧 · 共 88 集',
  );
  assert.equal(searchResultMeta({ author: '编剧甲', drama: true }), '短剧 · 编剧甲');
  assert.equal(searchResultMeta({ author: '听书作者', audio: true }), '听书 · 听书作者');
  assert.equal(searchResultMeta({ author: '漫画作者', comic: true }), '漫画 · 漫画作者');
  assert.equal(searchResultMeta({ author: '普通作者' }), '普通作者');
});

test('搜索结果落点：短剧进播放页、听书进正文听书、小说/漫画进详情', () => {
  assert.equal(searchResultHref({ id: 'b1' }), '/book/b1');
  assert.equal(searchResultHref({ id: 's1', drama: true, seriesId: 'series-9' }), '/drama/series-9');
  assert.equal(searchResultHref({ id: 'a1', audio: true }), '/reader/a1?listen=1');
  assert.equal(
    searchResultHref({ id: 'a2', audio: true, novelId: 'novel-2' }),
    '/reader/novel-2?listen=1',
  );
  assert.equal(searchResultHref({ id: 'c1', comic: true }), '/book/c1');
});

test('搜索分组与按 tab 过滤；缓存归一化兼容旧版无 type', () => {
  const books = [
    { id: 'n1', title: '小说', type: 'novel' },
    { id: 'd1', title: '短剧', type: 'drama', drama: true },
    { id: 'c1', title: '漫画', type: 'comic', comic: true },
    { id: 'a1', title: '听书', type: 'audio', audio: true },
    { id: 'n2', title: '小说2' },
  ];
  const groups = groupSearchResults(books);
  assert.deepEqual(groups.map((g) => g.key), ['drama', 'audio', 'comic', 'novel']);
  assert.equal(groups[3].items.length, 2);
  assert.equal(filterResultsByTab(books, 'all').length, 5);
  assert.deepEqual(filterResultsByTab(books, 'comic').map((b) => b.id), ['c1']);
  assert.deepEqual(filterResultsByTab(books, 'novel').map((b) => b.id), ['n1', 'n2']);

  const legacy = normalizeSearchCache({ query: '剑来', books: books.slice(0, 2), page: 2, hasMore: true });
  assert.equal(legacy.type, 'all');
  assert.equal(legacy.page, 2);
  assert.equal(legacy.books.length, 2);
  const typed = normalizeSearchCache({ query: '穿越', books: [], page: 0, hasMore: false, type: 'drama' });
  assert.equal(typed.type, 'drama');
  assert.deepEqual(normalizeSearchCache(null), { query: '', books: [], page: 0, hasMore: false, type: 'all' });
});

// ---------- 意见 4：书评点赞 / 详情评论区 ----------

test('书评点赞乐观更新：点赞 +1、取消 -1 且不低于 0；后端结果校准', () => {
  const base = { id: 'r1', content: '好', liked: false, likedCount: 5 };
  assert.deepEqual(applyOptimisticReviewLike(base, true), {
    id: 'r1', content: '好', liked: true, likedCount: 6,
  });
  assert.deepEqual(applyOptimisticReviewLike({ ...base, liked: true }, false), {
    id: 'r1', content: '好', liked: false, likedCount: 4,
  });
  assert.deepEqual(applyOptimisticReviewLike({ ...base, liked: true, likedCount: 0 }, false).likedCount, 0);
  // 重复点赞不重复 +1
  assert.equal(applyOptimisticReviewLike({ ...base, liked: true }, true).likedCount, 5);
  // 缺失 likedCount 时按 0/1
  assert.equal(applyOptimisticReviewLike({ id: 'r2', content: '' }, true).likedCount, 1);

  const calibrated = applyReviewLikeResult(base, { liked: true, likedCount: 61, status: 'liked' }, true);
  assert.equal(calibrated.liked, true);
  assert.equal(calibrated.likedCount, 61);
  const fallback = applyReviewLikeResult(base, null, true);
  assert.equal(fallback.liked, true);
  assert.equal(fallback.likedCount, 5);
});

test('书评工具：列表替换、作者 id、详情与用户主页路径', () => {
  const list = [
    { id: 'r1', liked: false, likedCount: 1 },
    { id: 'r2', liked: false, likedCount: 2 },
  ];
  const next = replaceReviewById(list, { id: 'r2', liked: true, likedCount: 3 });
  assert.equal(next[0], list[0]);
  assert.equal(next[1].liked, true);
  assert.equal(next[1].likedCount, 3);
  assert.equal(reviewAuthorId({ userId: 'u1', user: { userId: 'u2' } }), 'u1');
  assert.equal(reviewAuthorId({ user: { userId: 'u2' } }), 'u2');
  assert.equal(reviewAuthorId({}), '');
  assert.equal(reviewDetailPath('b1', 'r1'), '/book/b1/review/r1');
  assert.equal(userProfilePath('750332637612441'), '/user/750332637612441');
  assert.equal(userProfilePath(''), '/user');
  assert.equal(userProfilePath(null), '/user');
});

test('书评回复分页：按 id 去重、cursor 不前进或空页停止、回复对象文案', () => {
  const first = mergeReviewReplyPage([], {
    items: [
      { id: 'p1', content: '有女主吗？', user: { name: '甲' } },
      { id: 'p2', content: '有', replyTo: { userId: 'u1', nickname: '甲' } },
    ],
    cursor: '2',
    hasMore: true,
    total: 5,
  });
  assert.deepEqual(first.items.map((r) => r.id), ['p1', 'p2']);
  assert.equal(first.cursor, '2');
  assert.equal(first.hasMore, true);
  assert.equal(first.total, 5);

  const second = mergeReviewReplyPage(first.items, {
    items: [{ id: 'p2', content: '重复' }, { id: 'p3', content: '第三' }],
    cursor: '4',
    hasMore: true,
    total: 5,
  }, '2');
  assert.deepEqual(second.items.map((r) => r.id), ['p1', 'p2', 'p3']);
  assert.equal(second.cursor, '4');
  assert.equal(second.hasMore, true);

  // cursor 不前进 / 全重复 / 空页 → 停止加载
  const stuck = mergeReviewReplyPage(second.items, {
    items: [{ id: 'p4', content: '新' }],
    cursor: '4',
    hasMore: true,
    total: 5,
  }, '4');
  assert.equal(stuck.hasMore, false);
  const dupOnly = mergeReviewReplyPage(second.items, {
    items: [{ id: 'p1', content: '重复' }],
    cursor: '6',
    hasMore: true,
  }, '4');
  assert.equal(dupOnly.hasMore, false);
  const empty = mergeReviewReplyPage(second.items, { items: [], cursor: '', hasMore: false }, '4');
  assert.equal(empty.hasMore, false);
  assert.equal(empty.cursor, '4');

  assert.equal(replyTargetText({ replyTo: { nickname: '甲' } }), '回复 @甲');
  assert.equal(replyTargetText({}), '');
  assert.equal(replyAuthorName({ user: { nickname: '乙' } }), '乙');
  assert.equal(replyAuthorName({}), '匿名用户');
  assert.equal(replyAuthorId({ userId: 'u1', user: { userId: 'u2' } }), 'u1');
  assert.equal(replyAuthorId({ user: { userId: 'u2' } }), 'u2');
});

// ---------- 意见 5：用户主页 ----------

test('用户资料归一化：字段缺失不伪造，阅读统计只拼真实字段', () => {
  const empty = normalizeUserProfile(null);
  assert.equal(empty, null);
  assert.equal(normalizeUserProfile({}), null);

  const self = normalizeUserProfile({
    userId: '3559568165576938',
    isSelf: true,
    nickname: '喜欢姜藕的季浩全',
    readBookCount: 463,
    readDuration: 5665700000,
    readDurationText: '157小时25分钟',
    followingCount: 1,
    followerCount: 0,
    likedCount: 0,
    isVip: false,
  });
  assert.equal(self.userId, '3559568165576938');
  assert.equal(self.isSelf, true);
  assert.equal(self.nickname, '喜欢姜藕的季浩全');
  assert.equal(formatProfileReadSummary(self), '阅读 463 本书 · 157小时25分钟');
  assert.equal(self.bookshelfCount, undefined);

  const other = normalizeUserProfile({
    userId: '750332637612441',
    nickname: '灵翎铃凌',
    isAuthor: true,
    signature: '吃呀吃呀吃呀',
    readBookCount: 3696,
    readDurationText: '4348小时43分钟',
    followingCount: 27,
    followerCount: 25,
    likedCount: 11065,
    ugcSaviorCount: 3,
  });
  assert.equal(other.isSelf, false);
  assert.equal(other.signature, '吃呀吃呀吃呀');
  assert.equal(other.isAuthor, true);
  assert.equal(formatProfileReadSummary(other), '阅读 3696 本书 · 4348小时43分钟');

  assert.equal(formatProfileReadSummary(null), '');
  assert.equal(formatProfileReadSummary({ readBookCount: 0, readDurationText: '' }), '阅读 0 本书');
});

test('用户主页数字栏：关注/粉丝/获赞；拯救书荒仅有真实正值时展示；大数缩写', () => {
  const cells = profileStatCells({ followingCount: 27, followerCount: 25, likedCount: 11065 });
  assert.deepEqual(cells.map((c) => [c.key, c.label, c.value]), [
    ['following', '关注', 27],
    ['follower', '粉丝', 25],
    ['liked', '获赞', 11065],
  ]);
  assert.equal(profileStatCells({}).length, 3);
  const withSavior = profileStatCells({ ugcSaviorCount: 2 });
  assert.equal(withSavior.length, 4);
  assert.equal(withSavior[3].label, '拯救书荒');
  assert.equal(profileStatCells({ ugcSaviorCount: 0 }).length, 3);
  assert.equal(profileStatText(12345), '1.2万');
  assert.equal(profileStatText(0), '0');
  assert.equal(profileStatText(null), '—');
  assert.equal(profileStatText(undefined), '—');

  assert.deepEqual(PROFILE_TABS.map((t) => [t.key, t.label]), [
    ['shelf', '书架'],
    ['reviews', '点评'],
    ['creation', '创作'],
    ['discussion', '讨论'],
  ]);
});

test('用户书架归一化与分页合并：filters、空态 reason、去重、cursor 不前进停止', () => {
  assert.deepEqual(normalizeBookshelfFilters([{ name: '读完', count: 1 }, { name: '读完', count: 2 }, { name: '' }]), [
    { name: '读完', count: 1 },
  ]);
  const res = normalizeUserBookshelf({
    items: [
      { bookId: '7691699160998743064', title: '穿成暴君他妹', author: '秋拂衣', cover: 'c', score: 9.4, type: 'novel' },
      { bookId: 'b2', title: '冷战天幕' },
      { title: '' },
    ],
    filters: [{ name: '读完', count: 1 }, { name: '都市脑洞', count: 3 }],
    total: 24,
    cursor: 'eyJvZmZzZXQiOjV9',
    hasMore: true,
    userId: 'u1',
    isSelf: true,
  });
  assert.equal(res.items.length, 2);
  assert.equal(res.items[0].title, '穿成暴君他妹');
  assert.equal(res.items[0].bookId, '7691699160998743064');
  assert.equal(res.filters.length, 2);
  assert.equal(res.total, 24);
  assert.equal(res.hasMore, true);

  const merged = mergeUserBookshelfPage(res.items, {
    items: [{ bookId: 'b2', title: '重复' }, { bookId: 'b3', title: '第三本' }],
    cursor: 'c2',
    hasMore: true,
    total: 24,
    filters: [],
  });
  assert.deepEqual(merged.items.map((i) => i.bookId), ['7691699160998743064', 'b2', 'b3']);
  assert.equal(merged.hasMore, true);
  assert.equal(merged.total, 24);

  // cursor 不前进：hasMore 由页面按 cursor 比较兜底；纯函数保持 hasMore 供页面判定
  const noCursor = normalizeUserBookshelf({ items: [{ bookId: 'b1', title: 'A' }], cursor: '', hasMore: true });
  assert.equal(noCursor.hasMore, false);

  const privateShelf = normalizeUserBookshelf({ items: [], total: 0, hasMore: false, reason: '对方未公开书架或书架为空' });
  assert.equal(privateShelf.items.length, 0);
  assert.equal(privateShelf.reason, '对方未公开书架或书架为空');
});

test('用户点评归一化与分页合并：复用书评结构并保留书籍信息/评分', () => {
  const res = normalizeUserReviews({
    items: [
      {
        id: '7715373473527153470',
        user: { name: '灵翎铃凌', avatar: 'a', userId: '750332637612441' },
        userId: '750332637612441',
        bookId: '7625275608922082329',
        bookTitle: '霍格沃茨刷词条，我真不是黑魔王',
        bookAuthor: '风烟落墨',
        bookCover: 'cover',
        content: '哦，梅林的广式煲仔饭啊...',
        images: [],
        timestamp: 1796380537,
        rating: 4,
        liked: false,
        likedCount: 0,
        replyCount: 0,
      },
      { id: '' },
    ],
    cursor: 'next',
    hasMore: true,
    total: 20,
  });
  assert.equal(res.items.length, 1);
  const item = res.items[0];
  assert.equal(item.id, '7715373473527153470');
  assert.equal(item.userId, '750332637612441');
  assert.equal(item.bookId, '7625275608922082329');
  assert.equal(item.bookTitle, '霍格沃茨刷词条，我真不是黑魔王');
  assert.equal(item.stars, 4);
  assert.equal(item.rating, 4);
  assert.equal(res.hasMore, true);
  assert.equal(res.total, 20);

  const merged = mergeUserReviewsPage(res.items, {
    items: [{ ...item, content: '重复' }, { id: 'r2', content: '第二条', bookId: 'b2', bookTitle: '书二' }],
    cursor: 'next2',
    hasMore: true,
    total: 20,
  }, 'next');
  assert.deepEqual(merged.items.map((r) => r.id), ['7715373473527153470', 'r2']);
  assert.equal(merged.hasMore, true);

  const stuck = mergeUserReviewsPage(merged.items, {
    items: [{ id: 'r3', content: '三' }],
    cursor: 'next2',
    hasMore: true,
    total: 20,
  }, 'next2');
  assert.equal(stuck.hasMore, false);
});

// ---------- 意见 10：圈子同步 ----------

test('circleSync 归一化与分页：空列表走真实空态，去重、cursor 不前进停止', () => {
  const empty = normalizeCircleSync({ items: [], cursor: '', hasMore: false, total: 0 });
  assert.deepEqual(empty.items, []);
  assert.equal(empty.hasMore, false);

  const one = normalizeCircleSync({
    items: [{
      id: '7459684836924576574',
      name: '车越粉人越狠这榜一我当定了',
      avatar: 'https://p3-reading-sign.fqnovelpic.com/x',
      memberCount: 83627,
      discussionCount: 103356,
      viewCount: 1214754,
      updatedAt: 1798835637,
    }],
    cursor: '',
    hasMore: false,
    total: 1,
  });
  assert.equal(one.items.length, 1);
  assert.equal(one.items[0].name, '车越粉人越狠这榜一我当定了');
  assert.equal(one.items[0].memberCount, 83627);
  assert.equal(syncedCircleMeta(one.items[0]), '8.4万成员 · 10.3万讨论');

  const page1 = normalizeCircleSync({
    items: [{ id: 'c1', name: '甲' }, { id: 'c2', name: '乙' }],
    cursor: 'c1',
    hasMore: true,
    total: 3,
  });
  const merged = mergeCircleSyncPage(page1.items, 'c1', {
    items: [{ id: 'c2', name: '重复' }, { id: 'c3', name: '丙' }],
    cursor: 'c2',
    hasMore: true,
    total: 3,
  });
  assert.deepEqual(merged.items.map((c) => c.id), ['c1', 'c2', 'c3']);
  assert.equal(merged.hasMore, true);
  const stuck = mergeCircleSyncPage(merged.items, 'c2', {
    items: [{ id: 'c4', name: '丁' }],
    cursor: 'c2',
    hasMore: true,
    total: 4,
  });
  assert.equal(stuck.hasMore, false);
});

// ---------- 意见 7：社区热搜 ----------

test('社区热搜 schema 解析与条目归一化：query/tabType/searchSource/source 透传', () => {
  const schema = 'dragon1967://search?directQueryWord=我的年度故事有点东西&directTabType=4&search_source=rank_list&source=59&x=1';
  assert.deepEqual(parseHotSearchSchema(schema), {
    query: '我的年度故事有点东西',
    tabType: 4,
    searchSource: 'rank_list',
    source: 59,
  });
  assert.deepEqual(parseHotSearchSchema(''), { query: '', tabType: 0, searchSource: '', source: 0 });

  const hot = normalizeCommunityHotSearch({
    available: true,
    kind: 'community',
    items: [{ rank: 1, title: '我的年度故事有点东西', schema, heatValue: '12.3万', discussCount: 32 }],
  });
  assert.equal(hot.items.length, 1);
  const item = hot.items[0];
  assert.equal(item.query, '我的年度故事有点东西');
  assert.equal(item.tabType, 4);
  assert.equal(item.searchSource, 'rank_list');
  assert.equal(item.source, 59);

  // 后端已显式给 query 时优先沿用
  const explicit = normalizeCommunityHotSearch({
    available: true,
    items: [{ title: 'A', query: 'B', tabType: 4, searchSource: 'rank_list', source: 59 }],
  });
  assert.equal(explicit.items[0].query, 'B');
  // 缺 schema/字段时回退默认上下文
  const minimal = normalizeCommunityHotSearch({ available: true, items: [{ title: '只有标题' }] });
  assert.equal(minimal.items[0].query, '只有标题');
  assert.equal(minimal.items[0].tabType, 4);
  assert.equal(minimal.items[0].searchSource, 'rank_list');
  assert.equal(minimal.items[0].source, 59);
});

test('社区搜索参数与路径：热搜上下文透传，不影响旧调用参数', () => {
  assert.deepEqual(communitySearchParams({ query: '词' }), { query: '词' });
  assert.deepEqual(
    communitySearchParams({ query: '词', offset: 0, limit: 20, source: '59', searchSource: 'rank_list', tabType: '4' }),
    { query: '词', offset: 0, limit: 20, source: 59, searchSource: 'rank_list', tabType: 4 },
  );
  assert.equal(
    hotSearchSearchPath({ title: '我的年度故事', query: '年度', tabType: 4, searchSource: 'rank_list', source: 59 }),
    '/community/search?q=%E5%B9%B4%E5%BA%A6&searchSource=rank_list&tabType=4&source=59',
  );
  assert.equal(
    communitySearchPath('热搜词', { searchSource: 'rank_list', tabType: 4, source: 59 }),
    '/community/search?q=%E7%83%AD%E6%90%9C%E8%AF%8D&searchSource=rank_list&tabType=4&source=59',
  );
  assert.equal(communitySearchPath('  '), '/community/search');

  const res = normalizeCommunitySearch({
    query: '我的年度故事',
    source: 'community',
    searchSource: 'rank_list',
    tabType: 4,
    items: [{ type: 'post', id: 'p1', title: '帖子', authorId: 'u-9', authorName: '作者' }],
    hasMore: false,
    nextOffset: 0,
  });
  assert.equal(res.source, 'community');
  assert.equal(res.searchSource, 'rank_list');
  assert.equal(res.tabType, 4);
  assert.equal(res.items[0].authorId, 'u-9');
  assert.equal(res.items[0].userId, 'u-9');
});

test('社区卡片/帖子作者 userId：顶层与嵌套 author 都能解析', () => {
  const card = normalizeCommunityCard({
    type: 'post',
    id: 'p1',
    title: '帖子',
    author: { nickname: '甲', userId: 'u-1' },
  });
  assert.equal(card.authorId, 'u-1');
  assert.equal(card.userId, 'u-1');
  const top = normalizeCommunityCard({ type: 'post', id: 'p2', title: '帖', userId: 'u-2' });
  assert.equal(top.authorId, 'u-2');
  const post = normalizeCommunityPost({ id: 'p3', title: '详情', author: { name: '乙', user_id: 'u-3' } });
  assert.equal(post.authorId, 'u-3');
  assert.equal(post.userId, 'u-3');
});

// ---------- 页面接线源码断言 ----------

test('页面接线：搜索 v3 走 searchTab 真分类 Tab，旧 search 保留兼容回退', () => {
  const search = read('src/pages/Search/index.tsx');
  assert.match(search, /api\.searchTab\(/);
  assert.match(search, /normalizeSearchTabTabs/);
  assert.match(search, /normalizeSearchTabPage/);
  assert.match(search, /mergeSearchTabPage/);
  assert.match(search, /SearchTabCard/);
  assert.match(search, /runLegacy/);
  assert.match(search, /search-tab-tabs/);
  assert.match(search, /search-from-history|search-history|搜索历史/);
  const card = read('src/components/SearchResultCard.tsx');
  assert.match(card, /searchResultHref/);
  assert.match(card, /searchTypeLabel/);
  const ws = read('src/services/ws.ts');
  assert.match(ws, /call<SearchResult>\('search', t && t !== 'all' \? \{ query, page, type: t \} : \{ query, page \}\)/);
  assert.match(ws, /call<SearchTabResult>\('searchTab'/);
});

test('页面接线：书评列表点赞 + 详情评论区 + 路由', () => {
  const reviews = read('src/pages/BookReviews/index.tsx');
  assert.match(reviews, /bookReviewLike/);
  assert.match(reviews, /applyOptimisticReviewLike/);
  assert.match(reviews, /toastError/);
  assert.match(reviews, /reviewDetailPath/);
  assert.match(reviews, /onLike=/);
  assert.match(reviews, /onOpen=/);

  const card = read('src/components/ReviewCard.tsx');
  assert.match(card, /review-like-btn/);
  assert.match(card, /review-reply-btn/);
  assert.match(card, /userProfilePath/);

  const detail = read('src/pages/BookReviewDetail/index.tsx');
  assert.match(detail, /bookReviewReplies/);
  assert.match(detail, /mergeReviewReplyPage/);
  assert.match(detail, /暂无评论/);
  assert.match(detail, /加载更多评论/);
  assert.match(detail, /bookReviewLike/);
  assert.match(detail, /replyTargetText/);

  const app = read('src/App.tsx');
  assert.match(app, /path="\/book\/:bookId\/review\/:reviewId"/);
  assert.match(app, /BookReviewDetail/);
});

test('页面接线：用户主页路由通用 /user/:userId，/me 重定向，旧聚合页已删除', () => {
  const app = read('src/App.tsx');
  assert.match(app, /path="\/me" element=\{<Navigate to="\/user" replace \/>\}/);
  assert.match(app, /path="\/user" element=\{<Page><UserProfile \/><\/Page>\}/);
  assert.match(app, /path="\/user\/:userId" element=\{<Page><UserProfile \/><\/Page>\}/);

  const layout = read('src/components/Layout/index.tsx');
  assert.match(layout, /to: '\/user'[\s\S]*?label: '我的'/);
  assert.ok(!layout.includes("to: '/me'"));

  const page = read('src/pages/UserProfile/index.tsx');
  assert.match(page, /Promise\.allSettled\(\[/);
  assert.match(page, /api\.userProfile\(targetId\)/);
  assert.match(page, /api\.userBookshelf\(targetId, '', PROFILE_SHELF_PAGE_SIZE, ''\)/);
  assert.match(page, /api\.userReviews\(targetId/);
  assert.match(page, /PROFILE_TABS\.map/);
  assert.match(page, /profile-shelf-chips/);
  assert.match(page, /ReviewCard/);
  assert.match(page, /api\.userProfileTab\(/);
  assert.match(page, /ProfileContentCard/);
  assert.ok(!page.includes('暂未开放'), '创作/讨论已接真实 userProfileTab，不再出现暂未开放占位');
  // 旧慢聚合页的 4 并发加载逻辑已彻底移除
  assert.equal(existsSync(path.join(root, 'src/pages/Me/index.tsx')), false);
});

test('页面接线：社区热搜走社区搜索并带上下文；作者可跳用户主页；书架圈子 Tab 无侧栏入口', () => {
  const hot = read('src/pages/Community/HotSearch.tsx');
  assert.match(hot, /communitySearchPath\(item\.query \|\| item\.title/);
  assert.match(hot, /searchSource: item\.searchSource/);
  assert.match(hot, /tabType: item\.tabType/);

  const search = read('src/pages/Community/CommunitySearch.tsx');
  assert.match(search, /searchParams\.get\('searchSource'\)/);
  assert.match(search, /searchParams\.get\('tabType'\)/);
  assert.match(search, /\.\.\.searchContext/);
  assert.match(search, /pl-feed cm-feed/);
  assert.match(search, /communityCommentPath/);

  const card = read('src/components/CommunityCard.tsx');
  assert.match(card, /userProfilePath\(authorId\)/);
  const post = read('src/pages/Community/PostDetail.tsx');
  assert.match(post, /post\.userId \|\| post\.authorId/);

  const layout = read('src/components/Layout/index.tsx');
  assert.ok(!layout.includes("to: '/circles'"));
  const shelf = read('src/pages/Bookshelf/index.tsx');
  assert.match(shelf, /Circ \w*Tab|CirclesTab/);
  assert.match(shelf, /setTab\('circle'\)/);
  assert.ok(!shelf.includes("nav('/circles')"), '书架页不再跳独立圈子页');
  const circleTab = read('src/pages/Bookshelf/CirclesTab.tsx');
  assert.match(circleTab, /api\.circleSync\(/);
  assert.match(circleTab, /暂未加入圈子/);
  assert.match(circleTab, /shelf-circles-more/);
  assert.ok(!circleTab.includes('暂时无法支持订阅'));
  assert.match(circleTab, /circlePath\(circle\.id\)/);

  const ws = read('src/services/ws.ts');
  for (const method of ['bookReviewLike', 'bookReviewReplies', 'userProfile', 'userBookshelf', 'userReviews', 'circleSync']) {
    assert.ok(ws.includes(`'${method}'`), `ws.ts 应注册 ${method}`);
  }
});
