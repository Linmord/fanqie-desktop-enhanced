import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  appendCircleFeedPage,
  appendCircleListPage,
  circleDiscoveryMeta,
  circleDisplayName,
  circleFeed,
  circleFeedParams,
  circleList,
  circleListParams,
  circlePath,
  circleStatsLine,
  clearCircleListCache,
  CIRCLE_LIST_CACHE_TTL_MS,
  FALLBACK_CIRCLE_CATEGORIES,
  formatCompactCount,
  forumPreviewFromPost,
  forumStatsText,
  normalizeCircleCategory,
  normalizeCircleFeed,
  normalizeCircleInfo,
  normalizeCircleList,
  readCircleListCache,
  writeCircleListCache,
} from '../src/services/circlesApi.ts';
import { normalizePostDetail } from '../src/services/messagesApi.ts';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');
const read = (rel) => readFileSync(path.join(root, rel), 'utf8');

const NOW = 1_800_000_000_000;

function sampleCircle(overrides = {}) {
  return {
    id: 'anon-circle',
    name: '示例',
    avatar: 'https://img.example.test/a.png',
    description: '匿名描述',
    memberCount: 12,
    postCount: 3,
    discussionCount: 4,
    viewCount: 5,
    updatedAt: 1_799_999_900,
    schema: 'circle',
    ...overrides,
  };
}

function sampleList(overrides = {}) {
  return {
    categories: [{ id: 'recommend', title: '推荐' }],
    selectedCategory: 'recommend',
    circles: [sampleCircle()],
    cursor: 'cursor-1',
    hasMore: false,
    ...overrides,
  };
}

function sampleFeed(overrides = {}) {
  return {
    forum: sampleCircle(),
    items: [{ type: 'post', id: 'post-1', title: '匿名帖子', text: '正文' }],
    sort: 'recommend',
    cursor: 'feed-cursor-1',
    hasMore: false,
    ...overrides,
  };
}

test('circleListParams / circleFeedParams：缺省不发送，合法 sort 透传，非法 sort 回退推荐', () => {
  assert.deepEqual(circleListParams(), {});
  assert.deepEqual(
    circleListParams({ category: 'cat-1', cursor: 'c1', limit: 20, refresh: true }),
    { category: 'cat-1', cursor: 'c1', limit: 20, refresh: true },
  );
  assert.deepEqual(circleListParams({ limit: Number.NaN, refresh: false }), {});
  assert.deepEqual(circleFeedParams({ forumId: 'f1' }), { forumId: 'f1', sort: 'recommend' });
  assert.deepEqual(
    circleFeedParams({ forumId: 'f1', sort: 'hot', cursor: 'c1', limit: 10, refresh: true }),
    { forumId: 'f1', sort: 'hot', cursor: 'c1', limit: 10, refresh: true },
  );
  assert.deepEqual(
    circleFeedParams({ forumId: 'f1', sort: 'bad' }),
    { forumId: 'f1', sort: 'recommend' },
  );
});

test('normalizeCircleCategory / normalizeCircleInfo：缺失字段安全降级，兼容 snake_case 与转义头像', () => {
  assert.deepEqual(normalizeCircleCategory(' 推荐 '), { id: '推荐', title: '推荐' });
  assert.deepEqual(normalizeCircleCategory('recommend'), { id: 'recommend', title: 'recommend' });
  assert.deepEqual(normalizeCircleCategory({ id: 'cat', title: '分类' }), { id: 'cat', title: '分类' });
  assert.deepEqual(normalizeCircleCategory({ id: 'cat', name: '别名' }), { id: 'cat', title: '别名' });
  assert.equal(normalizeCircleCategory({}), null);

  assert.equal(normalizeCircleInfo(null), null);
  assert.equal(normalizeCircleInfo({}), null);
  const info = normalizeCircleInfo({
    id: 'f1',
    name: '圈名',
    cover: 'https:\\/\\/img.example.test\\/a.png?x=1\\u0026y=2',
    intro: '简介',
    member_count: '7',
    post_count: 2,
    discussion_count: -1,
    view_count: '30',
    updated_at: 12345,
  });
  assert.deepEqual(info, {
    id: 'f1',
    forumId: 'f1',
    name: '圈名',
    avatar: 'https://img.example.test/a.png?x=1&y=2',
    description: '简介',
    memberCount: 7,
    postCount: 2,
    discussionCount: 0,
    viewCount: 30,
    updatedAt: 12345,
    schema: '',
  });
  const empty = normalizeCircleInfo({ id: 'f2' });
  assert.equal(empty.name, '');
  assert.equal(empty.avatar, '');
  assert.equal(empty.description, '');
  assert.equal(empty.memberCount, 0);
  assert.equal(empty.postCount, 0);
  assert.equal(empty.discussionCount, 0);
  assert.equal(empty.viewCount, 0);
  assert.equal(empty.updatedAt, 0);
});

test('normalizeCircleList：数组缺失按空，非法项过滤，hasMore 在无 cursor/空页时停止', () => {
  const empty = normalizeCircleList(null);
  assert.deepEqual(empty, {
    categories: [],
    selectedCategory: '',
    circles: [],
    cursor: '',
    hasMore: false,
  });

  const list = normalizeCircleList({
    categories: ['recommend', { id: 'hot', title: '最热' }, { id: 'hot', title: '重复' }, null, {}],
    selected_category: 'hot',
    items: [
      { id: 'c1', name: '甲' },
      { id: '', name: '' },
      { id: 'c2', title: '乙', member_count: '9' },
    ],
    cursor: 'next-1',
    hasMore: true,
  });
  assert.deepEqual(list.categories, [
    { id: 'recommend', title: 'recommend' },
    { id: 'hot', title: '最热' },
  ]);
  assert.equal(list.selectedCategory, 'hot');
  assert.equal(list.circles.length, 2);
  assert.equal(list.circles[1].name, '乙');
  assert.equal(list.circles[1].memberCount, 9);
  assert.equal(list.cursor, 'next-1');
  assert.equal(list.hasMore, true);

  const noCursor = normalizeCircleList({ circles: [{ id: 'c1', name: '甲' }], cursor: '', hasMore: true });
  assert.equal(noCursor.hasMore, false);
  const emptyPage = normalizeCircleList({ circles: [], cursor: 'c1', hasMore: true });
  assert.equal(emptyPage.hasMore, false);
});

test('normalizeCircleFeed：复用广场过滤（banner/空书单），sort 非法回退推荐，hasMore 守卫', () => {
  const empty = normalizeCircleFeed(undefined);
  assert.deepEqual(empty, {
    forum: null,
    items: [],
    sort: 'recommend',
    cursor: '',
    hasMore: false,
  });

  const feed = normalizeCircleFeed({
    forum: { id: 'f1', name: '匿名圈' },
    sort: 'hot',
    cursor: 'next-feed',
    hasMore: true,
    items: [
      { type: 'banner', id: 'b1', title: '活动', cover: 'https://img.example.test/b.png' },
      { type: 'booklist', id: 'bl1', title: '空书单', books: [] },
      { type: 'post', id: 'p1', title: '帖子一', text: '正文', images: ['https://img.example.test/p.png'] },
      { type: 'topic', id: 't1', title: '真实话题', text: '话题描述' },
      { type: 'nonsense', id: 'x1' },
    ],
  });
  assert.equal(feed.forum.id, 'f1');
  assert.equal(feed.sort, 'hot');
  assert.equal(feed.cursor, 'next-feed');
  assert.equal(feed.hasMore, true);
  assert.deepEqual(feed.items.map((item) => item.id), ['p1', 't1']);

  const badSort = normalizeCircleFeed({ sort: 'weird', items: [], hasMore: true, cursor: 'c' });
  assert.equal(badSort.sort, 'recommend');
  assert.equal(badSort.hasMore, false);
  const noCursor = normalizeCircleFeed({
    items: [{ type: 'post', id: 'p1', title: '帖子' }],
    hasMore: true,
    cursor: '',
  });
  assert.equal(noCursor.hasMore, false);
});

test('appendCircleListPage：去重追加，cursor 不前进/重复页/空页停止加载', () => {
  clearCircleListCache();
  const first = normalizeCircleList(sampleList());
  const appended = appendCircleListPage(first, normalizeCircleList({
    categories: [],
    selectedCategory: '',
    circles: [
      { id: 'anon-circle', name: '示例' },
      { id: 'anon-circle-2', name: '示例二' },
    ],
    cursor: 'cursor-2',
    hasMore: true,
  }));
  assert.deepEqual(appended.circles.map((item) => item.id), ['anon-circle', 'anon-circle-2']);
  assert.equal(appended.cursor, 'cursor-2');
  assert.equal(appended.hasMore, true);
  assert.deepEqual(appended.categories, first.categories);
  assert.equal(appended.selectedCategory, 'recommend');

  const sameCursor = appendCircleListPage(appended, normalizeCircleList({
    circles: [{ id: 'anon-circle-3', name: '示例三' }],
    cursor: 'cursor-2',
    hasMore: true,
  }));
  assert.equal(sameCursor.hasMore, false);
  assert.equal(sameCursor.cursor, 'cursor-2');
  assert.equal(sameCursor.circles.length, 3);

  const duplicateOnly = appendCircleListPage(appended, normalizeCircleList({
    circles: [{ id: 'anon-circle', name: '示例' }],
    cursor: 'cursor-3',
    hasMore: true,
  }));
  assert.equal(duplicateOnly.hasMore, false);
  assert.equal(duplicateOnly.circles.length, 2);

  const emptyPage = appendCircleListPage(appended, normalizeCircleList({
    circles: [],
    cursor: 'cursor-4',
    hasMore: true,
  }));
  assert.equal(emptyPage.hasMore, false);
  assert.equal(emptyPage.circles.length, 2);
});

test('appendCircleFeedPage：去重追加，保留旧列表与 forum，重复/空页/无 cursor 停止', () => {
  const first = normalizeCircleFeed(sampleFeed({ cursor: 'c1', hasMore: true }));
  const next = normalizeCircleFeed({
    forum: null,
    items: [
      { type: 'post', id: 'post-1', title: '重复' },
      { type: 'post', id: 'post-2', title: '新帖' },
    ],
    sort: 'recommend',
    cursor: 'c2',
    hasMore: true,
  });
  const merged = appendCircleFeedPage(first, next);
  assert.deepEqual(merged.items.map((item) => item.id), ['post-1', 'post-2']);
  assert.equal(merged.forum.id, 'anon-circle');
  assert.equal(merged.cursor, 'c2');
  assert.equal(merged.sort, 'recommend');
  assert.equal(merged.hasMore, true);

  const staleCursor = appendCircleFeedPage(first, normalizeCircleFeed({
    items: [{ type: 'post', id: 'post-3', title: '新帖三' }],
    cursor: 'c1',
    hasMore: true,
  }));
  assert.equal(staleCursor.hasMore, false);
  assert.equal(staleCursor.items.length, 2);

  const duplicateOnly = appendCircleFeedPage(first, normalizeCircleFeed({
    items: [{ type: 'post', id: 'post-1', title: '重复' }],
    cursor: 'c3',
    hasMore: true,
  }));
  assert.equal(duplicateOnly.hasMore, false);
  assert.equal(duplicateOnly.items.length, 1);

  const filteredEmpty = appendCircleFeedPage(first, normalizeCircleFeed({
    items: [{ type: 'banner', id: 'b1', title: 'banner' }],
    cursor: 'c4',
    hasMore: true,
  }));
  assert.equal(filteredEmpty.hasMore, false);
  assert.equal(filteredEmpty.items.length, 1);
});

test('圈子列表缓存：读写、TTL 过期、时钟倒退与清空', () => {
  clearCircleListCache();
  const result = normalizeCircleList(sampleList());
  assert.equal(readCircleListCache('', NOW), null);
  writeCircleListCache('', result, NOW);
  const cached = readCircleListCache('', NOW + 1000);
  assert.equal(cached.circles.length, 1);
  assert.equal(cached.selectedCategory, 'recommend');
  assert.notEqual(cached.circles, result.circles);
  assert.ok(readCircleListCache('', NOW + CIRCLE_LIST_CACHE_TTL_MS));
  assert.equal(readCircleListCache('', NOW + CIRCLE_LIST_CACHE_TTL_MS + 1), null);

  writeCircleListCache('cat-1', result, NOW);
  assert.equal(readCircleListCache('cat-1', NOW + 10)?.selectedCategory, 'recommend');
  assert.equal(readCircleListCache('cat-1', NOW - 1), null);
  clearCircleListCache();
  assert.equal(readCircleListCache('cat-1', NOW + 10), null);
  assert.deepEqual(FALLBACK_CIRCLE_CATEGORIES, [{ id: 'recommend', title: '推荐' }]);
});

test('圈子展示辅助：名称补圈、讨论数缩写、统计行省略空值、帖子圈子统计文案', () => {
  assert.equal(circleDisplayName(''), '圈子');
  assert.equal(circleDisplayName('  阅读  '), '阅读圈');
  assert.equal(circleDisplayName('阅读圈'), '阅读圈');
  assert.equal(formatCompactCount(0), '0');
  assert.equal(formatCompactCount(9999), '9999');
  assert.equal(formatCompactCount(10000), '1万');
  assert.equal(formatCompactCount(12500), '1.3万');
  assert.equal(formatCompactCount(1000000), '100万');

  assert.equal(circleStatsLine({ viewCount: 0, discussionCount: 0, updatedAt: 0 }, NOW), '');
  assert.equal(
    circleStatsLine({ viewCount: 120, discussionCount: 9, updatedAt: NOW / 1000 - 5 * 60 }, NOW),
    '120 浏览 · 9 讨论 · 5分钟前更新',
  );
  assert.equal(
    circleDiscoveryMeta({ discussionCount: 12500, updatedAt: NOW / 1000 - 2 * 3600, memberCount: 8 }, NOW),
    '1.3万讨论 · 2小时前更新',
  );
  assert.equal(
    circleDiscoveryMeta({ discussionCount: 0, updatedAt: 0, memberCount: 8 }, NOW),
    '8成员',
  );
  assert.equal(
    forumStatsText({ forumLikeCount: 83, forumReplyCount: 39, forumCollectCount: 0 }),
    '83 赞 · 39 评论 · 0 收藏',
  );
  assert.equal(forumStatsText(null), '0 赞 · 0 评论 · 0 收藏');
  assert.equal(
    forumStatsText({ forumLikeCount: -1, forumReplyCount: Number.NaN, forumCollectCount: 2 }),
    '0 赞 · 0 评论 · 2 收藏',
  );

  const preview = forumPreviewFromPost({
    forumId: 'f1',
    forumTitle: '匿名圈',
    forumCover: 'https:\\/\\/img.example.test\\/cover.png',
    forumSchema: 'circle',
    forumViewCount: 30,
    forumDiscussionCount: 6,
    forumUpdatedAt: 123,
  });
  assert.equal(preview.id, 'f1');
  assert.equal(preview.name, '匿名圈');
  assert.equal(preview.avatar, 'https://img.example.test/cover.png');
  assert.equal(preview.viewCount, 30);
  assert.equal(preview.discussionCount, 6);
  assert.equal(preview.updatedAt, 123);
  assert.equal(preview.memberCount, 0);
  assert.equal(circlePath('f1'), '/circle/f1');
  assert.equal(circlePath('a/b c'), '/circle/a%2Fb%20c');
  assert.equal(circlePath(''), '/circle/');
});

test('帖子详情圈子统计字段：缺失按 0，兼容 snake_case 与旧后端', () => {
  const detail = normalizePostDetail({
    post: {
      type: 'post',
      id: 'p1',
      title: '匿名帖子',
      text: '正文',
      forumId: 'f1',
      forumTitle: '匿名圈',
      forum_like_count: '83',
      forum_reply_count: 39,
      forum_collect_count: 0,
      forum_view_count: '1200',
      forum_discussion_count: 12,
      forum_updated_at: '123456',
    },
  });
  assert.ok(detail.post);
  assert.equal(detail.post.forumLikeCount, 83);
  assert.equal(detail.post.forumReplyCount, 39);
  assert.equal(detail.post.forumCollectCount, 0);
  assert.equal(detail.post.forumViewCount, 1200);
  assert.equal(detail.post.forumDiscussionCount, 12);
  assert.equal(detail.post.forumUpdatedAt, 123456);

  const legacy = normalizePostDetail({ post: { type: 'post', id: 'p2', title: '旧帖子' } });
  assert.ok(legacy.post);
  assert.equal(legacy.post.forumLikeCount, 0);
  assert.equal(legacy.post.forumReplyCount, 0);
  assert.equal(legacy.post.forumCollectCount, 0);
  assert.equal(legacy.post.forumViewCount, 0);
  assert.equal(legacy.post.forumDiscussionCount, 0);
  assert.equal(legacy.post.forumUpdatedAt, 0);
});

test('circleList / circleFeed 走 caller 并归一化，透传分页与刷新参数', async () => {
  const calls = [];
  const caller = async (method, params) => {
    calls.push({ method, params });
    if (method === 'circleList') {
      return { categories: [{ id: 'recommend', title: '推荐' }], circles: [{ id: 'c1', name: '匿名圈' }], cursor: 'n1', hasMore: true };
    }
    return { forum: { id: 'f1', name: '匿名圈' }, items: [{ type: 'post', id: 'p1', title: '匿名帖子' }], cursor: 'f-next', hasMore: true };
  };
  const list = await circleList({ category: 'cat-1', limit: 20, refresh: true }, caller);
  assert.deepEqual(calls[0], {
    method: 'circleList',
    params: { category: 'cat-1', limit: 20, refresh: true },
  });
  assert.equal(list.circles.length, 1);
  assert.equal(list.hasMore, true);

  const feed = await circleFeed({ forumId: 'f1', cursor: 'f-old', limit: 10 }, caller);
  assert.deepEqual(calls[1], {
    method: 'circleFeed',
    params: { forumId: 'f1', sort: 'recommend', cursor: 'f-old', limit: 10 },
  });
  assert.equal(feed.items[0].id, 'p1');
  assert.equal(feed.hasMore, true);
});

test('圈子前端源码冒烟：路由、入口、详情圈子卡片、排序与只读提示', () => {
  const app = read('src/App.tsx');
  const layout = read('src/components/Layout/index.tsx');
  const bookshelf = read('src/pages/Bookshelf/index.tsx');
  const postDetail = read('src/pages/Plaza/PostDetail.tsx');
  const circle = read('src/pages/Circles/Circle.tsx');
  const circles = read('src/pages/Circles/index.tsx');
  const css = read('src/styles/circles.css');
  const main = read('src/main.tsx');
  const api = read('src/services/circlesApi.ts');

  assert.match(app, /const Circles = lazy\(\(\) => import\('\.\/pages\/Circles'\)\)/);
  assert.match(app, /path="\/circles"/);
  assert.match(app, /path="\/circle\/:forumId"/);

  // 侧栏不再单列圈子入口；圈子合并进书架页「圈子」Tab
  assert.ok(!layout.includes("to: '/circles'"), '侧栏不再单列 /circles 圈子入口');
  assert.match(bookshelf, /CirclesTab/);
  assert.match(bookshelf, /onClick=\{\(\) => setTab\('circle'\)\}/);
  const circlesTab = read('src/pages/Bookshelf/CirclesTab.tsx');
  assert.match(circlesTab, /api\.circleSync\(/);
  assert.match(circlesTab, /暂未加入圈子/);
  assert.match(circlesTab, /shelf-circle-more-tile/);
  assert.match(circlesTab, /nav\('\/circles'\)/);
  assert.match(circlesTab, /circleFeed\(/);

  assert.match(postDetail, /forumStatsText\(post\)/);
  assert.match(postDetail, /circlePath\(post\.forumId\)/);
  assert.match(postDetail, /forum: forumPreviewFromPost\(post\)/);
  assert.match(postDetail, /fromCircle/);
  assert.match(postDetail, /nav\(-1\)/);

  assert.match(circle, /circleFeed\(/);
  assert.match(circle, /appendCircleFeedPage/);
  assert.match(circle, /circleStatsLine/);
  assert.match(circle, /fromCircle: true/);
  assert.match(circle, /value: 'recommend'/);
  assert.match(circle, /value: 'hot'/);
  assert.match(circle, /value: 'new'/);
  assert.match(circle, /当前仅支持浏览，暂不支持发帖、订阅或点赞/);
  assert.doesNotMatch(circle, /<textarea/);
  assert.doesNotMatch(circle, /window\.open/);

  assert.match(circles, /circleList\(/);
  assert.match(circles, /readCircleListCache/);
  assert.match(circles, /writeCircleListCache/);
  assert.match(circles, /circleCardMeta/);
  assert.match(circles, /circlePath/);
  assert.match(circles, /我订阅的/);
  assert.match(circles, /暂不支持订阅/);
  assert.match(circles, /FALLBACK_CIRCLE_CATEGORIES/);
  assert.match(circles, /aria-pressed=\{active\}/);

  assert.match(api, /caller(?:<[^>]+>)?\('circleList'/);
  assert.match(api, /caller(?:<[^>]+>)?\('circleFeed'/);
  assert.match(main, /import '\.\/styles\/circles\.css'/);
  assert.match(css, /\.circle-layout/);
  assert.match(css, /\.circle-categories/);
  assert.match(css, /\.circle-list-item/);
  assert.match(css, /\.circle-sort-tab/);
  assert.match(css, /@media \(max-width: 760px\)/);
  assert.match(css, /overflow-x: auto/);
  assert.match(css, /button\.pl-forum-card\.clickable/);
});
