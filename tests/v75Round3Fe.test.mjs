import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  SEARCH_TAB_DEFS,
  filterSearchTabDisplayItems,
  formatCountText,
  isRemovedSearchTab,
  legacyBooksToTabItems,
  mergeSearchTabPage,
  normalizeSearchTabItem,
  normalizeSearchTabKey,
  normalizeSearchTabPage,
  normalizeSearchTabTabs,
  searchTabCommunityView,
  searchTabFulltextView,
  searchTabItemHref,
  searchTabItemKey,
  searchTabItemType,
  searchTabRowView,
  searchTabUserView,
} from '../src/utils/searchTypes.ts';
import {
  calcReviewDist,
  normalizeReviewSort,
  normalizeReviewSummary,
  reviewSortTabs,
} from '../src/utils/reviewFormat.ts';
import { isHomeRankTabBoard } from '../src/utils/audioZone.ts';
import {
  audioFeedItemHref,
  buildAudioFeedParams,
  filterProfileContentBySubTab,
  groupRankBoards,
  homeGroupTabLabel,
  mergeAudioFeedPage,
  mergeAuthorBooksPage,
  mergeHomeAudioBooks,
  mergeProfileContentPage,
  normalizeAudioFeedPage,
  normalizeAuthorProfilePage,
  normalizeProfileContentItem,
  normalizeRankItem,
  normalizeUserProfileTabPage,
  parseHighlight,
  profileCommentTypeLabel,
  rankBoardGroupKey,
  rankItemHref,
  rankItemKind,
  rankItemTitle,
} from '../src/utils/v75r3.ts';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => readFileSync(path.join(root, rel), 'utf8');

/* ------------------------------ 搜索 searchTab ------------------------------ */

test('searchTab：9 个分类顺序与 APP 一致，已移除买书 Tab，数字/别名归一', () => {
  assert.deepEqual(
    SEARCH_TAB_DEFS.map((t) => t.key),
    ['all', 'community', 'drama', 'manju', 'comic', 'audio', 'book', 'fulltext', 'user'],
  );
  assert.ok(!SEARCH_TAB_DEFS.some((t) => t.key === 'buybook' || t.label === '买书' || t.tabType === 13));
  assert.equal(normalizeSearchTabKey(1), 'all');
  assert.equal(normalizeSearchTabKey(4), 'community');
  assert.equal(normalizeSearchTabKey(11), 'drama');
  assert.equal(normalizeSearchTabKey(19), 'manju');
  assert.equal(normalizeSearchTabKey(8), 'comic');
  assert.equal(normalizeSearchTabKey(2), 'audio');
  assert.equal(normalizeSearchTabKey(3), 'book');
  assert.equal(normalizeSearchTabKey(13), 'all', '买书 tabType 回退综合');
  assert.equal(normalizeSearchTabKey('buybook'), 'all');
  assert.equal(normalizeSearchTabKey('买书'), 'all');
  assert.equal(normalizeSearchTabKey(5), 'fulltext');
  assert.equal(normalizeSearchTabKey(6), 'user');
  assert.equal(normalizeSearchTabKey('短剧'), 'drama');
  assert.equal(normalizeSearchTabKey('unknown'), 'all');
  assert.equal(isRemovedSearchTab({ tabType: 13 }), true);
  assert.equal(isRemovedSearchTab({ title: '买书' }), true);
  assert.equal(isRemovedSearchTab({ tabType: 1, title: '综合' }), false);
});

test('searchTab：响应 tabs 元数据决定顺序与标题，缺失分类自动补齐且过滤买书', () => {
  const tabs = normalizeSearchTabTabs([
    { tabType: 11, title: '短剧' },
    { tabType: 1, title: '综合' },
    { tabType: 19, title: '漫剧' },
    { tabType: 13, title: '买书' },
    { tabType: 99, title: '买书' },
  ]);
  assert.equal(tabs[0].key, 'drama');
  assert.equal(tabs[0].label, '短剧');
  assert.equal(tabs[1].key, 'all');
  assert.equal(tabs.length, 9);
  assert.equal(new Set(tabs.map((t) => t.key)).size, 9);
  assert.ok(!tabs.some((t) => t.key === 'buybook' || t.label === '买书'));
});

test('searchTab：条目归一按 type 分发，缺 type 时按标记兜底', () => {
  assert.equal(searchTabItemType({ type: 'manju', id: '1' }), 'manju');
  assert.equal(searchTabItemType({ type: 'fulltext', id: '1' }), 'fulltext');
  assert.equal(searchTabItemType({ type: 'novel', id: '1' }), 'book');
  assert.equal(searchTabItemType({ id: '1', audio: true }), 'audio');
  assert.equal(searchTabItemType({ id: '1', comic: true }), 'comic');
  assert.equal(searchTabItemType({ id: '1', drama: true }), 'drama');
  assert.equal(searchTabItemType({ id: '1', manju: true }), 'manju');
  assert.equal(searchTabItemType({ id: '1' }), 'book');

  const user = normalizeSearchTabItem({ type: 'user', userId: 'u1', author: '作者甲', isAuthor: true, description: '简介' });
  assert.equal(user.type, 'user');
  assert.equal(user.id, 'u1');
  assert.equal(user.title, '作者甲');
  const video = normalizeSearchTabItem({ type: 'drama', seriesId: 's1', title: '序列', episodeCount: '268', playCount: 358256 });
  assert.equal(video.id, 's1');
  assert.equal(video.episodeCount, 268);
  assert.equal(video.playCount, 358256);
  assert.equal(normalizeSearchTabItem({ type: 'drama' }), null, '无 id/title 的脏条目丢弃');
});

test('searchTab：分页去重、hasMore 判停、href 路由', () => {
  const page1 = normalizeSearchTabPage({
    items: [
      { type: 'drama', id: '1', title: 'A' },
      { type: 'drama', id: '1', title: 'A' },
      { type: 'user', userId: 'u1', title: '用户' },
      { type: 'book', title: '相关搜索' },
    ],
    total: 3,
    hasMore: true,
    nextOffset: 2,
    passback: 'pb1',
    tabs: [{ tabType: 11, title: '短剧' }],
  });
  assert.equal(page1.items.length, 2);
  assert.equal(page1.nextOffset, 2);
  assert.equal(page1.passback, 'pb1');
  assert.equal(searchTabItemKey(page1.items[0]), 'drama:1');

  const merged = mergeSearchTabPage(page1.items, {
    items: [
      { type: 'drama', id: '1', title: 'A' },
      { type: 'drama', id: '2', title: 'B' },
    ],
    hasMore: true,
    nextOffset: 4,
    passback: 'pb2',
  }, 2);
  assert.equal(merged.items.length, 3);
  assert.equal(merged.added, 1);
  assert.equal(merged.hasMore, true);

  const stalled = mergeSearchTabPage(merged.items, {
    items: [{ type: 'drama', id: '1', title: 'A' }],
    hasMore: true,
    nextOffset: 4,
  }, 4);
  assert.equal(stalled.added, 0);
  assert.equal(stalled.hasMore, false, '没有新增条目时停止翻页，避免死循环');

  assert.equal(searchTabItemHref({ type: 'drama', id: '1', seriesId: 's9' }), '/drama/s9');
  assert.equal(searchTabItemHref({ type: 'manju', id: '2' }), '/drama/2');
  assert.equal(searchTabItemHref({ type: 'audio', id: 'a1', relatedNovelId: 'n1' }), '/reader/n1?listen=1');
  assert.equal(searchTabItemHref({ type: 'comic', id: 'c1' }), '/book/c1');
  assert.equal(searchTabItemHref({ type: 'user', id: 'u1' }), '/user/u1');
  assert.equal(searchTabItemHref({ type: 'community', id: 'p1', topicId: 't1' }), '/community/topic/t1');
  assert.equal(searchTabItemHref({ type: 'community', id: 'p1' }), '/community/post/p1');
  assert.equal(searchTabItemHref({ type: 'fulltext', id: 'f1' }), '/book/f1');
});

test('searchTab：综合 Tab 过滤社区与用户条目，专属 Tab 保留', () => {
  const items = [
    { type: 'book', id: 'b1', title: '书' },
    { type: 'community', id: 'p1', title: '帖子' },
    { type: 'user', id: 'u1', title: '用户' },
    { type: 'drama', id: 'd1', title: '短剧' },
  ];
  const all = filterSearchTabDisplayItems(items, 'all');
  assert.deepEqual(all.map((i) => i.id), ['b1', 'd1']);
  assert.equal(filterSearchTabDisplayItems(items, 'community').length, 4, '社区 Tab 原样返回');
  assert.equal(filterSearchTabDisplayItems(items, 'user').length, 4, '用户 Tab 原样返回');
});

test('searchTab：社区/用户/全文卡片数据归一与跳转 id', () => {
  const community = searchTabCommunityView({
    type: 'community',
    id: 'p1',
    topicId: 't1',
    title: '求电视剧棋魂',
    highlightTitle: '<em>棋魂</em>讨论',
    highlightContent: '有人看过<em>棋魂</em>吗',
    cover: 'https://img/c.jpg',
    author: '书友甲',
    commentCount: 12345,
    visitCount: 358256,
    likedCount: 88,
    withBookCount: 3,
  });
  assert.equal(community.title, '求电视剧棋魂');
  assert.equal(community.excerpt, '有人看过<em>棋魂</em>吗');
  assert.equal(community.cover, 'https://img/c.jpg');
  assert.equal(community.href, '/community/topic/t1');
  assert.deepEqual(community.stats, ['1.2万个帖子', '35.8万书友在看', '点赞 88', '涉及 3 本书']);

  const user = searchTabUserView({
    type: 'user',
    userId: 'u9',
    title: '爱看书的猫',
    avatar: 'https://img/a.jpg',
    isAuthor: true,
    description: '写了很多故事',
  });
  assert.equal(user.name, '爱看书的猫');
  assert.equal(user.initial, '爱');
  assert.equal(user.avatar, 'https://img/a.jpg');
  assert.equal(user.isAuthor, true);
  assert.equal(user.userId, 'u9');
  assert.equal(user.href, '/user/u9');
  assert.equal(searchTabUserView({ type: 'user', title: '无id用户' }).href, '');
  assert.equal(searchTabUserView({ type: 'user', id: 'u2', title: '有id用户' }).href, '/user/u2');

  const fulltext = searchTabFulltextView({
    type: 'fulltext',
    id: 'f1',
    title: '序列',
    highlightContent: '正文<em>命中</em>片段',
    highlightAbstract: '备用摘要',
    author: '爱潜水的乌贼',
    category: '玄幻',
    creationStatus: '1',
    readCntText: '35.8万在读',
    score: 9.1,
  });
  assert.equal(fulltext.excerpt, '正文<em>命中</em>片段');
  assert.equal(fulltext.title, '序列');
  assert.equal(fulltext.scoreText, '9.1分');
  assert.equal(fulltext.href, '/book/f1');
  assert.deepEqual(fulltext.metaParts, ['爱潜水的乌贼', '玄幻', '连载中', '35.8万在读']);
});

test('searchTab：紧凑列表行数据（书籍/听书/短剧/漫画）', () => {
  const book = searchTabRowView({
    type: 'book', id: 'b1', title: '测试书', author: '作者甲', creationStatus: '0',
    wordCount: 120000, readCount: 358256, score: 5.9,
  });
  assert.equal(book.typeTag, '');
  assert.equal(book.authorText, '作者：作者甲');
  assert.equal(book.scoreText, '5.9分');
  assert.deepEqual(book.metaParts, ['已完结', '12万字', '35.8万在读']);

  const audio = searchTabRowView({ type: 'audio', id: 'a1', title: '有声书', author: '主播乙', listenCount: 120000, status: '1' });
  assert.equal(audio.typeTag, '听书');
  assert.equal(audio.authorText, '作者：主播乙');
  assert.deepEqual(audio.metaParts, ['连载中', '12万人在听']);

  const drama = searchTabRowView({ type: 'drama', id: 'd1', title: '短剧', episodeCount: 268, playCount: 358256 });
  assert.equal(drama.typeTag, '短剧');
  assert.deepEqual(drama.metaParts, ['共 268 集', '35.8万播放']);
  const comic = searchTabRowView({ type: 'comic', id: 'c1', title: '漫画', latestChapter: '第 10 话' });
  assert.equal(comic.typeTag, '漫画');
});

test('发现页听书：榜单与频道合并去重，榜单在前且限制条数', () => {
  const primary = [
    { id: 'b1', title: '榜一' },
    { id: 'b2', title: '榜二' },
    { id: 'b3', title: '榜三' },
  ];
  const secondary = [
    { id: 'b2', title: '重复' },
    { id: 'f1', title: '频道一' },
    { id: 'f1', title: '频道重复' },
    { id: 'f2', title: '频道二' },
  ];
  const merged = mergeHomeAudioBooks(primary, secondary, 2);
  assert.deepEqual(merged.map((b) => b.id), ['b1', 'b2', 'f1', 'f2']);
  assert.equal(mergeHomeAudioBooks([], secondary, 2).length, 3);
});

test('searchTab：数量格式化与旧搜索回退转换', () => {
  assert.equal(formatCountText(358256), '35.8万');
  assert.equal(formatCountText(120000000), '1.2亿');
  assert.equal(formatCountText(999), '999');
  assert.equal(formatCountText(0), '');
  const legacy = legacyBooksToTabItems([
    { id: 'b1', title: '书一', author: '甲', cover: '', description: '摘要', drama: true, seriesId: 's1', type: 'drama' },
    { id: 'b2', title: '书二', author: '乙', cover: '', description: '', type: 'novel' },
  ]);
  assert.equal(legacy.length, 2);
  assert.equal(legacy[0].type, 'drama');
  assert.equal(legacy[1].type, 'book');
  assert.equal(searchTabItemHref(legacy[0]), '/drama/s1');
});

/* ------------------------------ 书评排序 / 分布 ------------------------------ */

test('书评排序：数字旧参数与别名兼容，summary.sorts 优先、本地兜底', () => {
  assert.equal(normalizeReviewSort(3), 'latest');
  assert.equal(normalizeReviewSort('最新'), 'latest');
  assert.equal(normalizeReviewSort('likes'), 'likes');
  assert.equal(normalizeReviewSort('长评'), 'long');
  assert.equal(normalizeReviewSort(''), 'all');
  assert.equal(normalizeReviewSort('bogus'), 'all');

  const summary = normalizeReviewSummary({
    score: '5.9',
    total: 694,
    dist: [],
    distAvailable: false,
    distNote: 'APP 7.5.1 只提供总分与点评数，未发现评分分布接口',
    sorts: [
      { key: 'all', name: '全部' },
      { key: 'latest', name: '最新' },
      { key: 'likes', name: '最多赞' },
      { key: 'long', name: '长评' },
    ],
  });
  assert.equal(summary.distNote, 'APP 7.5.1 只提供总分与点评数，未发现评分分布接口');
  assert.equal(calcReviewDist(summary.dist, summary.distAvailable), null, 'distAvailable=false 时绝不生成假分布');
  assert.deepEqual(reviewSortTabs(summary).map((t) => t.key), ['all', 'latest', 'likes', 'long']);
  assert.deepEqual(reviewSortTabs(null).map((t) => t.key), ['all', 'latest', 'likes', 'long']);
  const fallback = reviewSortTabs({ sorts: [{ key: 'likes', name: '最受欢迎' }, { key: 'bad', name: 'X' }] });
  assert.deepEqual(fallback.map((t) => t.key), ['likes']);
  assert.equal(fallback[0].label, '最受欢迎');
});

/* ------------------------------ 高亮安全渲染 ------------------------------ */

test('高亮：只保留 em 标记，剥离其它标签，输出纯文本片段', () => {
  const segments = parseHighlight('<em>序列</em>：我一人<script>alert(1)</script><b>议会</b>');
  assert.ok(segments.some((s) => s.text === '序列' && s.em));
  const plain = segments.map((s) => s.text).join('');
  assert.ok(!plain.includes('<'), '输出不含任何 HTML 标签');
  assert.ok(plain.includes('序列'));
  assert.ok(plain.includes('议会'));
});

/* ------------------------------ 作者主页 ------------------------------ */

test('作者主页：资料与作品归一，翻页去重且 offset 不前进时判停', () => {
  const page = normalizeAuthorProfilePage({
    userId: '111436241080',
    profile: { userId: '111436241080', nickname: '天人境界', isAuthor: true, followerCount: '12' },
    books: [
      { id: 'b1', title: '书一', status: '0', score: 5.9 },
      { id: 'b1', title: '书一' },
      { id: 'b2', title: '书二' },
    ],
    total: 11,
    hasMore: true,
    nextOffset: 2,
  });
  assert.equal(page.userId, '111436241080');
  assert.equal(page.profile?.nickname, '天人境界');
  assert.equal(page.profile?.isAuthor, true);
  assert.equal(page.books.length, 2);
  assert.equal(page.books[0].status, '已完结');

  const merged = mergeAuthorBooksPage(page.books, {
    books: [
      { id: 'b1', title: '书一' },
      { id: 'b3', title: '书三' },
    ],
    hasMore: true,
    nextOffset: 4,
  }, 2);
  assert.equal(merged.books.length, 3);
  assert.equal(merged.added, 1);
  assert.equal(merged.hasMore, true);

  const stalled = mergeAuthorBooksPage(merged.books, {
    books: [{ id: 'b1', title: '书一' }],
    hasMore: true,
    nextOffset: 4,
  }, 4);
  assert.equal(stalled.hasMore, false, '没有新增作品即判停');
});

/* ------------------------------ 用户主页创作/讨论 ------------------------------ */

test('用户主页内容：creation/discussion 归一、cursor 翻页与防死循环', () => {
  const page = normalizeUserProfileTabPage({
    userId: 'u1',
    tab: 'creation',
    items: [
      { type: 'creation', id: 'c1', content: '推书', userId: 'u1', topic: { id: 't1', title: '话题' }, likedCount: 3 },
      { type: 'creation', id: 'c2', content: '日常' },
    ],
    cursor: 'cursor-2',
    hasMore: true,
    total: 13,
    subTabs: [{ name: '话题', tabType: 'topic' }],
  }, 'creation');
  assert.equal(page.tab, 'creation');
  assert.equal(page.items.length, 2);
  assert.equal(page.hasMore, true);
  assert.equal(page.subTabs[0].name, '话题');

  const merged = mergeProfileContentPage(page.items, {
    items: [
      { type: 'creation', id: 'c1', content: '推书' },
      { type: 'creation', id: 'c3', content: '新内容' },
    ],
    cursor: 'cursor-3',
    hasMore: true,
  }, 'cursor-2', 'creation');
  assert.equal(merged.items.length, 3);
  assert.equal(merged.added, 1);
  assert.equal(merged.hasMore, true);

  const repeated = mergeProfileContentPage(merged.items, {
    items: [{ type: 'creation', id: 'c3', content: '新内容' }],
    cursor: 'cursor-3',
    hasMore: true,
  }, 'cursor-3', 'creation');
  assert.equal(repeated.added, 0);
  assert.equal(repeated.hasMore, false);
  assert.equal(repeated.cursor, 'cursor-3', '游标不前进时判停');
});

test('用户主页内容：子分类 chips 本地过滤不发假请求，commentType 标签', () => {
  const items = [
    normalizeProfileContentItem({ type: 'creation', id: 'c1', content: '有话题', topic: { id: 't1', title: '话题' } }, 'creation'),
    normalizeProfileContentItem({ type: 'creation', id: 'c2', content: '纯帖子' }, 'creation'),
    normalizeProfileContentItem({ type: 'discussion', id: 'd1', content: '段评', commentType: 1, bookTitle: '书' }, 'discussion'),
    normalizeProfileContentItem({ type: 'discussion', id: 'd2', content: '章评', commentType: 2, bookTitle: '书', bookId: 'b1' }, 'discussion'),
  ];
  assert.equal(items[2].commentType, 1);
  assert.equal(items[3].bookId, 'b1');
  assert.equal(filterProfileContentBySubTab(items.slice(0, 2), { name: '话题', tabType: 'x' }).length, 1);
  assert.equal(filterProfileContentBySubTab(items.slice(0, 2), { name: '全部', tabType: '' }).length, 2);
  assert.deepEqual(filterProfileContentBySubTab(items.slice(2), { name: '段评', tabType: '' }).map((i) => i.id), ['d1']);
  assert.deepEqual(filterProfileContentBySubTab(items.slice(2), { name: '章评', tabType: '' }).map((i) => i.id), ['d2']);
  assert.equal(filterProfileContentBySubTab(items.slice(2), { name: '未知子类', tabType: '' }).length, 2);
  assert.equal(profileCommentTypeLabel(1), '段评');
  assert.equal(profileCommentTypeLabel(4), '求书');
});

/* ------------------------------ 听书 feed ------------------------------ */

test('听书 feed：首屏 offset=0，翻页必须带上一页 cellId/planId/sessionId/algoType', () => {
  const first = buildAudioFeedParams(null, 0, true);
  assert.deepEqual(first, { offset: 0 });

  const page = normalizeAudioFeedPage({
    items: [
      { id: 'a1', title: '听书一', author: '主播', audio: true, listenCount: 12000 },
      { id: 'a1', title: '听书一' },
      { id: 'a2', title: '听书二', novelId: 'n2' },
    ],
    total: 100,
    offset: 0,
    nextOffset: 12,
    hasMore: true,
    cellId: 'cell-1',
    planId: 'plan-1',
    sessionId: 'sess-1',
    algoType: 167,
  });
  assert.equal(page.items.length, 2);
  assert.equal(page.items[0].type, 'audio');
  assert.equal(page.items[0].audio, true);
  assert.equal(page.items[1].novelId, 'n2');
  assert.equal(page.cursor.cellId, 'cell-1');

  const params = buildAudioFeedParams(page.cursor, page.nextOffset, false);
  assert.deepEqual(params, {
    offset: 12,
    cellId: 'cell-1',
    planId: 'plan-1',
    sessionId: 'sess-1',
    algoType: 167,
  });
  assert.deepEqual(buildAudioFeedParams({ cellId: '', planId: '', sessionId: '', algoType: 0 }, 12, false), { offset: 0 });

  const merged = mergeAudioFeedPage(page.items, {
    items: [
      { id: 'a2', title: '听书二' },
      { id: 'a3', title: '听书三' },
    ],
    nextOffset: 24,
    hasMore: true,
    cellId: 'cell-2',
  }, 12, page.cursor);
  assert.equal(merged.items.length, 3);
  assert.equal(merged.added, 1);
  assert.equal(merged.hasMore, true);
  assert.equal(merged.cursor.cellId, 'cell-2');
  assert.equal(merged.cursor.planId, 'plan-1', '上一页 planId 兜底');

  const noNew = mergeAudioFeedPage(merged.items, {
    items: [{ id: 'a1', title: '听书一' }],
    nextOffset: 24,
    hasMore: true,
    cellId: 'cell-2',
  }, 24, merged.cursor);
  assert.equal(noNew.hasMore, false);
  assert.equal(audioFeedItemHref({ id: 'a1' }), '/reader/a1?listen=1');
});

/* ------------------------------ 榜单 v75 ------------------------------ */

test('榜单：分组（书城首页置顶/经典/小说/出版/短剧/漫剧/听书/短篇）与条目类型', () => {
  const boards = [
    { id: 'recommend', name: '推荐榜', desc: '' },
    { id: 'audio_hot', name: '听书榜', desc: '' },
    { id: 'novel_finish', name: '小说完结榜', desc: '', group: 'v75' },
    { id: 'publish_rank', name: '出版榜', desc: '', group: 'v75' },
    { id: 'drama_hot', name: '短剧热榜', desc: '', group: 'v75' },
    { id: 'manju_hot', name: '漫剧热榜', desc: '', group: 'v75' },
    { id: 'audio_full_rank', name: '听书完整榜', desc: '', group: 'v75' },
    { id: 'short_story_rank', name: '短篇榜', desc: '', group: 'v75' },
    { id: 'home_new', name: '书城新书', desc: '', group: 'v75' },
  ];
  assert.equal(rankBoardGroupKey(boards[0]), 'classic');
  assert.equal(rankBoardGroupKey(boards[1]), 'novel');
  assert.equal(rankBoardGroupKey(boards[2]), 'novel');
  const groups = groupRankBoards(boards);
  assert.deepEqual(groups.map((g) => g.key), ['home', 'classic', 'novel', 'publish', 'drama', 'manju', 'audio', 'short']);
  assert.equal(groups[0].label, '首页');
  assert.deepEqual(
    groups.find((g) => g.key === 'novel').boards.map((b) => b.id),
    ['novel_finish', 'audio_hot'],
    '听书榜排在小说组最后',
  );

  const author = normalizeRankItem({ type: 'author', id: '111436241080', title: '三九音域', bookTitle: '我不是戏神', tags: ['大神'], isAuthor: true });
  assert.equal(author.type, 'author');
  assert.equal(rankItemKind(author), 'author');
  assert.equal(rankItemTitle(author), '三九音域');
  assert.equal(rankItemHref(author), '/author/111436241080');

  const drama = normalizeRankItem({ type: 'drama', seriesId: 's1', vid: 'v1', title: '序列', episodeCount: 268, playCount: 358256, score: '8.1' });
  assert.equal(rankItemKind(drama), 'drama');
  assert.equal(rankItemHref(drama), '/drama/s1');
  assert.equal(drama.episodeCount, 268);

  const manju = normalizeRankItem({ type: 'manju', id: 'm1', title: '漫剧一' });
  assert.equal(rankItemKind(manju), 'manju');
  assert.equal(rankItemHref(manju), '/drama/m1');

  const book = normalizeRankItem({ id: 'b1', name: '书一', cover: 'c.jpg', readCount: 1000 });
  assert.equal(rankItemKind(book), 'book');
  assert.equal(rankItemHref(book), '/book/b1');
  assert.equal(rankItemTitle(book), '书一');
});

test('榜单：首页筛选后听书榜在小说组末尾、无独立听书组、书城首页置顶；首页 tab 去「首页」前缀和「榜」字', () => {
  const metas = [
    { id: 'recommend', name: '推荐榜', desc: '', group: 'main' },
    { id: 'audio_hot', name: '听书榜', desc: '', group: 'main' },
    { id: 'audio', name: '听书推荐', desc: '', group: 'main' },
    { id: 'audio_full_rank', name: '听书完整榜', desc: '', group: 'v75' },
    { id: 'novel_recommend', name: '小说推荐榜', desc: '', group: 'v75' },
    { id: 'home_finish', name: '首页完本榜', desc: '', group: 'v75' },
    { id: 'home_peak', name: '首页巅峰榜', desc: '', group: 'v75' },
    { id: 'home_new', name: '首页新书榜', desc: '', group: 'v75' },
    { id: 'home_manju', name: '首页漫剧榜', desc: '', group: 'v75' },
    { id: 'home_drama', name: '首页短剧榜', desc: '', group: 'v75' },
  ];
  const tabs = metas.filter((b) => isHomeRankTabBoard(b.id));
  const groups = groupRankBoards(tabs);
  assert.deepEqual(groups.map((g) => g.key), ['home', 'classic', 'novel']);
  assert.deepEqual(groups.find((g) => g.key === 'home').boards.map((b) => b.id), [
    'home_finish',
    'home_peak',
    'home_new',
    'home_manju',
    'home_drama',
  ]);
  assert.deepEqual(groups.find((g) => g.key === 'novel').boards.map((b) => b.id), [
    'novel_recommend',
    'audio_hot',
  ]);
  assert.deepEqual(
    groups.find((g) => g.key === 'home').boards.map((b) => homeGroupTabLabel(b)),
    ['完本', '巅峰', '新书', '漫剧', '短剧'],
  );
  assert.equal(homeGroupTabLabel({ id: 'novel_finish', name: '小说完本榜' }), '小说完本榜', '只改书城首页组名称');
  assert.equal(homeGroupTabLabel({ id: 'home_peak', name: '书城高峰' }), '巅峰', '按 id 映射兜底');
});

/* ------------------------------ 页面/服务接线 ------------------------------ */

test('页面接线：新 RPC 方法、路由、安全渲染与占位清除', () => {
  const ws = read('src/services/ws.ts');
  assert.match(ws, /'searchTab'/);
  assert.match(ws, /'authorProfile'/);
  assert.match(ws, /'userProfileTab'/);
  assert.match(ws, /'userCreation'/);
  assert.match(ws, /'userDiscussion'/);
  assert.match(ws, /'audioFeed'/);

  const apiSrc = read('src/services/api.ts');
  for (const name of ['searchTab', 'authorProfile', 'userProfileTab', 'userCreation', 'userDiscussion', 'audioFeed']) {
    assert.match(apiSrc, new RegExp(`export const ${name}\\b`), `api.ts 导出 ${name}`);
  }

  const app = read('src/App.tsx');
  assert.match(app, /const AuthorProfile = lazy\(\(\) => import\('\.\/pages\/AuthorProfile'\)\)/);
  assert.match(app, /path="\/author\/:userId" element=\{<Page><AuthorProfile \/><\/Page>\}/);

  const searchCard = read('src/components/SearchTabCard.tsx');
  assert.ok(!/dangerouslySetInnerHTML\s*=/.test(searchCard), '搜索卡片高亮禁止危险 HTML 注入');
  assert.match(searchCard, /parseHighlight/);

  const searchPage = read('src/pages/Search/index.tsx');
  assert.ok(!searchPage.includes('暂无买书结果'), '买书空态已移除');
  assert.ok(!/tab === 'buybook'/.test(searchPage));
  assert.match(searchPage, /filterSearchTabDisplayItems/);
  assert.match(searchPage, /scrollIntoView/);

  const reviews = read('src/pages/BookReviews/index.tsx');
  assert.match(reviews, /reviewSortTabs\(summary\)/);
  assert.match(reviews, /reviews-dist-note/);
  assert.match(reviews, /distAvailable/);

  const detail = read('src/pages/BookDetail/index.tsx');
  assert.match(detail, /reviewDistNote/);
  assert.match(detail, /detail-score-note reviews-dist-note/);

  const authorPage = read('src/pages/AuthorProfile/index.tsx');
  assert.match(authorPage, /api\.authorProfile\(/);
  assert.match(authorPage, /mergeAuthorBooksPage/);

  const userPage = read('src/pages/UserProfile/index.tsx');
  assert.match(userPage, /api\.userProfileTab\(/);
  assert.match(userPage, /normalizeUserProfileTabPage/);
  assert.match(userPage, /mergeProfileContentPage/);
  assert.match(userPage, /ProfileContentCard/);
  assert.ok(!userPage.includes('暂未开放'));

  const audio = read('src/pages/Home/AudioRankSection.tsx');
  assert.match(audio, /api\.audioFeed\(/);
  assert.match(audio, /api\.rankBoard\('audio_hot'/);
  assert.match(audio, /buildAudioFeedParams/);
  assert.match(audio, /mergeAudioFeedPage/);
  assert.match(audio, /mergeHomeAudioBooks/);
  assert.ok(!audio.includes('>听书频道<'), '独立听书频道标题已合并');
  assert.ok(!audio.includes('>听书榜<'), '独立听书榜标题已合并');
  assert.ok(!audio.includes('home-audio-feed-title'), '旧独立 feed 标题已删除');
  assert.ok(!audio.includes('AudioChannelFeed'), '旧双区块组件已删除');
  assert.equal((audio.match(/<h2\b/g) || []).length, 1, '听书区块只有一个标题');

  const home = read('src/pages/Home/index.tsx');
  assert.match(home, /groupRankBoards/);
  assert.match(home, /rankItemKind/);
  assert.match(home, /rankItemHref/);
  assert.match(home, /rank-group-chip/);
  assert.match(home, /data-rank-kind/);
});
