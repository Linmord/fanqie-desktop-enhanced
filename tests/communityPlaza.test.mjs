import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  appendCommunityFeedPage,
  appendCommunityTopicFeedPage,
  buildTopicRichContent,
  cleanCommunityText,
  COMMUNITY_HOT_SEARCH_PATH,
  COMMUNITY_SEARCH_PATH,
  communityFeed,
  communityFeedParams,
  communityForumPath,
  communityHotSearch,
  communityPostDetail,
  communityPostDetailParams,
  communityPostPath,
  communitySearchCue,
  communitySearchEmptyText,
  resolvePlazaSearchKeyword,
  communitySearchParams,
  communitySearchPath,
  communityTopicDetail,
  communityTopicDetailParams,
  communityTopicFeed,
  communityTopicFeedParams,
  communityTopicPath,
  DEFAULT_COMMUNITY_TABS,
  DEFAULT_TOPIC_TAGS,
  formatBookMeta,
  formatCommunityCount,
  formatHotSearchStats,
  hotTopicSearchQuery,
  isCommunityHotSearch,
  normalizeBookCard,
  normalizeCommunityCard,
  normalizeCommunityFeed,
  normalizeCommunityFeedCursor,
  normalizeCommunityHotSearch,
  normalizeCommunityPost,
  normalizeCommunityPostDetail,
  normalizeCommunitySearch,
  normalizeCommunitySearchCue,
  normalizeCommunityTopicDetail,
  normalizeCommunityTopicFeed,
  normalizeHotTopic,
  normalizeTabKey,
  sanitizeTopicHtml,
  searchCommunity,
} from '../src/services/communityApi.ts';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');
const read = (rel) => readFileSync(path.join(root, rel), 'utf8');

function sampleBook(overrides = {}) {
  return {
    id: '12345678901234567890',
    title: '书样本',
    author: '匿名作者',
    cover: 'https://img.example.test/c.jpg',
    score: 9.2,
    category: '都市',
    status: '连载中',
    readCountText: '12.3万人在读',
    abstract: '一段简介',
    ...overrides,
  };
}

function sampleCard(overrides = {}) {
  return {
    type: 'post',
    id: 'post-1',
    postType: 'book',
    title: '推书帖标题',
    text: '正文摘要',
    authorName: '读者甲',
    authorAvatar: 'https://img.example.test/a.png',
    cover: 'https://img.example.test/cover.jpg',
    images: [],
    replyCount: 5,
    diggCount: 10,
    collectCount: 3,
    time: 1_799_999_000,
    tags: ['都市', '推书'],
    books: [],
    forumId: '',
    forumTitle: '',
    schema: '',
    url: '',
    ...overrides,
  };
}

function sampleFeed(overrides = {}) {
  return {
    tab: 'common',
    tabType: '40',
    tabs: [
      { tab: 'common', title: '综合', tabType: '40' },
      { tab: 'topic', title: '书荒', tabType: '41' },
    ],
    hotTopics: [],
    items: [sampleCard()],
    cursor: {
      offset: 10,
      sessionId: 'sess-1',
      cellId: 'cell-1',
      cellSubId: '',
      versionTag: 'v1',
      algoType: '1',
      bookstoreId: '1',
    },
    hasMore: true,
    ...overrides,
  };
}

// ---- 参数与路由 ----

test('communityFeedParams / communityTopicFeedParams：缺省与非法参数安全处理', () => {
  assert.deepEqual(communityFeedParams(), { tab: 'common' });
  assert.deepEqual(
    communityFeedParams({ tab: 'topic', refresh: true }),
    { tab: 'topic', refresh: true },
  );
  const cursor = {
    offset: 10, sessionId: 's', cellId: 'c', cellSubId: '', versionTag: 'v', algoType: '1', bookstoreId: '1',
  };
  assert.deepEqual(
    communityFeedParams({ tab: 'creation', cursor, refresh: false }),
    { tab: 'creation', cursor },
  );
  assert.deepEqual(communityFeedParams({ tab: 'unknown' }), { tab: 'common' });
  assert.equal(normalizeTabKey('40'), 'common');
  assert.equal(normalizeTabKey('41'), 'topic');
  assert.equal(normalizeTabKey('42'), 'talk');
  assert.equal(normalizeTabKey('43'), 'creation');
  assert.equal(normalizeTabKey('bad'), 'common');

  assert.deepEqual(communityTopicFeedParams({ topicId: 't-1' }), { topicId: 't-1' });
  assert.deepEqual(
    communityTopicFeedParams({ topicId: 't-1', tagId: '2', offset: 20, sessionId: 'sess' }),
    { topicId: 't-1', tagId: '2', offset: 20, sessionId: 'sess' },
  );
  assert.deepEqual(
    communityTopicFeedParams({ topicId: 't-1', tagId: '  ', offset: Number.NaN }),
    { topicId: 't-1' },
  );
  assert.deepEqual(communityPostDetailParams({ postId: 'p1' }), { postId: 'p1' });
  assert.deepEqual(communityTopicDetailParams({ topicId: 't1' }), { topicId: 't1' });

  assert.equal(communityPostPath('a/b'), '/community/post/a%2Fb');
  assert.equal(communityTopicPath('t 1'), '/community/topic/t%201');
  assert.equal(COMMUNITY_HOT_SEARCH_PATH, '/community/hot-search');
});

// ---- 归一化：卡片 / 话题 / 书卡 ----

test('normalizeBookCard / normalizeHotTopic：缺失字段降级，大整数 ID 保持字符串', () => {
  const book = normalizeBookCard({
    book_id: '9007199254740993123',
    book_name: '书名',
    author: '作者',
    thumb_url: 'https:\\/\\/img.example.test\\/b.jpg',
    score: '8.8',
    complete_category: '悬疑',
    creation_status: '完结',
    read_cnt_short_sub_text: '3.4万在读',
    book_abstract_v2: '简介',
  });
  assert.equal(book.id, '9007199254740993123');
  assert.equal(book.title, '书名');
  assert.equal(book.author, '作者');
  assert.equal(book.cover, 'https://img.example.test/b.jpg');
  assert.equal(book.score, 8.8);
  assert.equal(book.category, '悬疑');
  assert.equal(book.status, '完结');
  assert.equal(book.readCountText, '3.4万在读');
  assert.equal(book.abstract, '简介');
  assert.deepEqual(
    normalizeBookCard({}),
    null,
  );
  assert.deepEqual(
    {
      ...normalizeBookCard({ id: 'b1' }),
    },
    {
      id: 'b1', title: '', author: '', cover: '', score: 0,
      category: '', status: '', readCountText: '', abstract: '',
    },
  );

  const topic = normalizeHotTopic({
    topic_id: '12345678901234567890',
    title: '热议话题',
    heat_text: '9.9万热度',
    topic_desc: { comment_count: 88 },
    label: '官方',
    url: '/topic/x',
    books: [sampleBook()],
  });
  assert.equal(topic.topicId, '12345678901234567890');
  assert.equal(topic.title, '热议话题');
  assert.equal(topic.heatText, '9.9万热度');
  assert.equal(topic.commentCount, 88);
  assert.equal(topic.label, '官方');
  assert.equal(topic.books.length, 1);
  assert.equal(normalizeHotTopic({}), null);
});

test('normalizeCommunityCard：post / booklist / topic 三种类型与缺字段默认值', () => {
  const post = normalizeCommunityCard({
    type: 'post',
    id: '12345678901234567890',
    title: '帖子',
    text: '内容',
    author: { nickname: '嵌套作者', avatar: 'https://img.example.test/u.png' },
    reply_count: '7',
    digg_count: 3,
    collect_count: 2,
    create_time: 1_700_000_000,
    tags: [{ name: '标签A' }, '标签B'],
    images: [{ url: 'https://img.example.test/1.jpg' }],
    forum_id: 'f1',
    forum_title: '圈子名',
  });
  assert.equal(post.type, 'post');
  assert.equal(post.id, '12345678901234567890');
  assert.equal(post.authorName, '嵌套作者');
  assert.equal(post.authorAvatar, 'https://img.example.test/u.png');
  assert.equal(post.replyCount, 7);
  assert.equal(post.diggCount, 3);
  assert.equal(post.collectCount, 2);
  assert.equal(post.time, 1_700_000_000);
  assert.deepEqual(post.tags, ['标签A', '标签B']);
  assert.deepEqual(post.images, ['https://img.example.test/1.jpg']);
  assert.equal(post.forumId, 'f1');
  assert.equal(post.forumTitle, '圈子名');

  const booklist = normalizeCommunityCard({
    type: 'booklist',
    id: 'bl-1',
    title: '精选书单',
    text: '书单描述',
    cover: 'https://img.example.test/bl.jpg',
    books: [sampleBook(), { book_id: 'b2', book_name: '第二本' }],
  });
  assert.equal(booklist.type, 'booklist');
  assert.equal(booklist.title, '精选书单');
  assert.equal(booklist.text, '书单描述');
  assert.equal(booklist.books.length, 2);
  assert.equal(booklist.books[0].id, '12345678901234567890');
  assert.equal(booklist.books[1].title, '第二本');

  const topic = normalizeCommunityCard({
    type: 'topic',
    id: 't-9',
    title: '话题名称',
    replyCount: 4,
    diggCount: 1234,
    cover: 'https://img.example.test/t.jpg',
  });
  assert.equal(topic.type, 'topic');
  assert.equal(topic.id, 't-9');
  assert.equal(topic.title, '话题名称');
  assert.equal(topic.diggCount, 1234);
  assert.equal(topic.replyCount, 4);
  assert.deepEqual(topic.tags, []);
  assert.deepEqual(topic.books, []);

  // 完全空对象被过滤
  assert.equal(normalizeCommunityCard({}), null);
  assert.equal(communityForumPath('f-1'), '/circle/f-1');
  assert.equal(communitySearchPath('我的 话题'), `/community/search?q=${encodeURIComponent('我的 话题')}`);
  assert.equal(communitySearchPath('  '), COMMUNITY_SEARCH_PATH);
  assert.equal(normalizeCommunityCard(null), null);

  // 空壳卡：只有 id / 作者 / 计数，没有任何真实内容 → 过滤掉，不渲染占位卡
  assert.equal(normalizeCommunityCard({ type: 'post', id: 'p-min' }), null);
  assert.equal(normalizeCommunityCard({ type: 'post', id: 'p-min', authorName: '有人' }), null);
  assert.equal(normalizeCommunityCard({ type: 'booklist', id: 'bl-empty' }), null);
  assert.equal(normalizeCommunityCard({ type: 'topic', id: 't-empty', replyCount: 10 }), null);

  // 允许缺标题，但有真实图片/封面/书卡/正文的卡片保留
  const imageOnly = normalizeCommunityCard({
    type: 'post',
    id: 'p-img',
    images: ['https://img.example.test/only.jpg'],
  });
  assert.equal(imageOnly.title, '');
  assert.equal(imageOnly.images.length, 1);
  const textOnly = normalizeCommunityCard({ type: 'post', id: 'p-text', text: '只有正文' });
  assert.equal(textOnly.title, '');
  assert.equal(textOnly.text, '只有正文');
  const coverOnly = normalizeCommunityCard({ type: 'topic', id: 't-cover', cover: 'https://img.example.test/t.jpg' });
  assert.equal(coverOnly.type, 'topic');

  // 话题卡：上游默认橙色 # 占位图不能当封面，真实封面取 rectangle_cover_url
  const placeholderCover = 'https://lf3-reading.fqnovelstatic.com/obj/novel-common/img_unlimited_topic_v1.png';
  const realTopicCover = 'https://p3-reading-sign.fqnovelpic.com/tos-cn-i-1yzifmftcy/real~tplv-snk2bdmkp8-super-reso-double-5.heic?lk3s=1';
  const realTopic = normalizeCommunityCard({
    type: 'topic',
    id: 't-real',
    title: '书荒话题',
    cover: placeholderCover,
    rectangle_cover_url: realTopicCover,
  });
  assert.equal(realTopic.cover, realTopicCover);

  const placeholderOnlyTopic = normalizeCommunityCard({
    type: 'topic',
    id: 't-placeholder-only',
    title: '只有占位图的话题',
    cover: placeholderCover,
    images: [placeholderCover],
  });
  assert.equal(placeholderOnlyTopic.cover, '');
  assert.deepEqual(placeholderOnlyTopic.images, []);

  const placeholderPost = normalizeCommunityCard({
    type: 'post',
    id: 'p-placeholder',
    title: '占位图帖子',
    images: [placeholderCover, 'https://img.example.test/real.jpg'],
  });
  assert.deepEqual(placeholderPost.images, ['https://img.example.test/real.jpg']);

  // 默认值：图片卡其余字段仍安全降级
  assert.equal(imageOnly.cover, '');
  assert.equal(imageOnly.authorName, '');
  assert.equal(imageOnly.replyCount, 0);

  // 搜索返回的圈子卡 type=forum，保留 forumId/forumTitle
  const forum = normalizeCommunityCard({
    type: 'forum',
    id: 'f-100',
    forumId: 'f-100',
    forumTitle: '圈子标题',
    cover: 'https://img.example.test/forum.jpg',
    authorName: '圈主',
  });
  assert.equal(forum.type, 'forum');
  assert.equal(forum.id, 'f-100');
  assert.equal(forum.forumId, 'f-100');
  assert.equal(forum.title, '圈子标题');
  assert.equal(forum.forumTitle, '圈子标题');
});

test('normalizeCommunityFeed：tabs 优先取后端，hotTopics / items / cursor 归一化，空 cursor 停止 hasMore', () => {
  const raw = {
    tab: 'common',
    tabType: '40',
    tabs: [
      { tab: 'common', title: '推荐', tabType: 40 },
      { tab: 'topic', title: '书荒', tabType: 41 },
      { tab: 'talk', title: '讨论', tabType: 42 },
      { tab: 'creation', title: '创作', tabType: 43 },
    ],
    hotTopics: [
      {
        topicId: '12345678901234567890',
        title: '话题一',
        heatText: '1.2万热度',
        commentCount: 30,
        label: '热',
        url: '/topic/1',
        books: [sampleBook()],
      },
      {},
    ],
    items: [
      sampleCard(),
      {
        type: 'booklist',
        id: 'bl-1',
        title: '书单',
        books: [{ id: 'b1', title: '书1' }],
      },
      { type: 'topic', id: 't-1', title: '话题', diggCount: 20, replyCount: 2 },
      {},
    ],
    cursor: {
      offset: '10',
      session_id: 'sess',
      cell_id: 'cell',
      version_tag: 'vt',
      algo_type: '2',
      bookstore_id: '12345678901234567890',
    },
    hasMore: true,
  };
  const feed = normalizeCommunityFeed(raw);
  assert.equal(feed.tab, 'common');
  assert.equal(feed.tabType, '40');
  assert.equal(feed.tabs.length, 4);
  assert.equal(feed.tabs[0].title, '推荐');
  assert.equal(feed.tabs[0].tabType, '40');
  assert.equal(feed.hotTopics.length, 1);
  assert.equal(feed.hotTopics[0].topicId, '12345678901234567890');
  assert.equal(feed.hotTopics[0].heatText, '1.2万热度');
  assert.equal(feed.items.length, 3);
  assert.deepEqual(feed.items.map((item) => item.type), ['post', 'booklist', 'topic']);
  assert.equal(feed.cursor.offset, 10);
  assert.equal(feed.cursor.sessionId, 'sess');
  assert.equal(feed.cursor.cellId, 'cell');
  assert.equal(feed.cursor.versionTag, 'vt');
  assert.equal(feed.cursor.bookstoreId, '12345678901234567890');
  assert.equal(feed.hasMore, true);

  // 后端 tabs 缺失回退默认 4 个
  const fallback = normalizeCommunityFeed({ items: [sampleCard()], cursor: { offset: 0, sessionId: 's' }, hasMore: true }, 'talk');
  assert.equal(fallback.tab, 'talk');
  assert.deepEqual(fallback.tabs.map((t) => t.tab), DEFAULT_COMMUNITY_TABS.map((t) => t.tab));
  assert.deepEqual(fallback.tabs.map((t) => t.title), ['综合', '书荒', '讨论', '创作']);

  // 无有效 cursor 信号：停止加载更多
  const noCursor = normalizeCommunityFeed({ items: [sampleCard()], cursor: {}, hasMore: true });
  assert.equal(noCursor.hasMore, false);
  // 空 items：停止加载更多
  const empty = normalizeCommunityFeed({ items: [], cursor: { offset: 10, sessionId: 's' }, hasMore: true });
  assert.equal(empty.hasMore, false);

  assert.deepEqual(normalizeCommunityFeedCursor(null), {
    offset: 0, sessionId: '', cellId: '', cellSubId: '', versionTag: '', algoType: '', bookstoreId: '',
  });
});

test('appendCommunityFeedPage：cursor 不前进 / 空页 / 全重复时停止 hasMore；有新增且 cursor 前进才继续', () => {
  const prev = normalizeCommunityFeed(sampleFeed());
  assert.equal(prev.hasMore, true);

  const sameCursor = normalizeCommunityFeed(sampleFeed({
    items: [sampleCard({ id: 'post-2' })],
    hasMore: true,
  }));
  const stopped = appendCommunityFeedPage(prev, sameCursor);
  assert.equal(stopped.items.length, 2);
  assert.equal(stopped.hasMore, false);

  const advanced = normalizeCommunityFeed(sampleFeed({
    items: [sampleCard({ id: 'post-2' })],
    cursor: { ...sampleFeed().cursor, offset: 20 },
    hasMore: true,
  }));
  const merged = appendCommunityFeedPage(prev, advanced);
  assert.equal(merged.items.length, 2);
  assert.equal(merged.hasMore, true);
  assert.equal(merged.cursor.offset, 20);
  // 保留第一页热议话题
  assert.deepEqual(merged.hotTopics, prev.hotTopics);

  const duplicateOnly = normalizeCommunityFeed(sampleFeed({
    items: [sampleCard()],
    cursor: { ...sampleFeed().cursor, offset: 20 },
    hasMore: true,
  }));
  const dupMerged = appendCommunityFeedPage(prev, duplicateOnly);
  assert.equal(dupMerged.items.length, 1);
  assert.equal(dupMerged.hasMore, false);

  const emptyNext = normalizeCommunityFeed(sampleFeed({
    items: [],
    cursor: { ...sampleFeed().cursor, offset: 30 },
    hasMore: true,
  }));
  assert.equal(appendCommunityFeedPage(prev, emptyNext).hasMore, false);

  // 下一页 hasMore=false 时也停止
  const lastPage = normalizeCommunityFeed(sampleFeed({
    items: [sampleCard({ id: 'post-3' })],
    cursor: { ...sampleFeed().cursor, offset: 30 },
    hasMore: false,
  }));
  assert.equal(appendCommunityFeedPage(prev, lastPage).hasMore, false);
});

// ---- 帖子详情 ----

test('normalizeCommunityPostDetail：post.books / forum / topic / tags / comments 归一化', () => {
  const detail = normalizeCommunityPostDetail({
    post: {
      id: '12345678901234567890',
      title: '推书帖',
      text: '正文',
      pureContent: '纯文本',
      post_type: 'book',
      author_name: '作者',
      author_avatar: 'https://img.example.test/av.png',
      time: 1_750_000_000,
      reply_count: 11,
      digg_count: 22,
      collect_count: 33,
      forward_count: 44,
      images: ['https://img.example.test/1.jpg'],
      books: [sampleBook(), {}],
      forum: {
        id: 'f-1',
        title: '圈子',
        avatar: 'https://img.example.test/f.png',
        cover: 'https://img.example.test/fc.png',
        view_count: 100,
        join_count: 20,
        discussion_count: 5,
        updated_at: 1_750_000_500,
      },
      topic: { id: 't-1', title: '话题', comment_count: 9 },
      tags: ['推书', { name: '书荒' }],
    },
    comments: {
      items: [
        {
          id: 'c-1', text: '评论', authorName: '读者', authorAvatar: 'https://img.example.test/c.png',
          time: 1_750_000_100, likeCount: 2, replyCount: 1, images: [],
        },
      ],
      cursor: 'cur-1',
      hasMore: true,
      total: 15,
    },
  });
  const post = detail.post;
  assert.equal(post.id, '12345678901234567890');
  assert.equal(post.postType, 'book');
  assert.equal(post.text, '正文');
  assert.equal(post.pureContent, '纯文本');
  assert.equal(post.replyCount, 11);
  assert.equal(post.diggCount, 22);
  assert.equal(post.collectCount, 33);
  assert.equal(post.forwardCount, 44);
  assert.equal(post.books.length, 1);
  assert.equal(post.books[0].id, '12345678901234567890');
  assert.equal(post.forum.id, 'f-1');
  assert.equal(post.forum.title, '圈子');
  assert.equal(post.forum.viewCount, 100);
  assert.equal(post.forum.joinCount, 20);
  assert.equal(post.forum.discussionCount, 5);
  assert.equal(post.forum.updatedAt, 1_750_000_500);
  assert.equal(post.topic.id, 't-1');
  assert.equal(post.topic.title, '话题');
  assert.equal(post.topic.commentCount, 9);
  assert.deepEqual(post.tags, ['推书', '书荒']);
  assert.equal(detail.comments.items.length, 1);
  assert.equal(detail.comments.total, 15);
  assert.equal(detail.comments.hasMore, true);
  assert.equal(detail.comments.cursor, 'cur-1');

  // 缺字段给默认值
  const empty = normalizeCommunityPostDetail({ post: { id: 'p1' } });
  assert.equal(empty.post.title, '');
  assert.equal(empty.post.books.length, 0);
  assert.equal(empty.post.forum, null);
  assert.equal(empty.post.topic, null);
  assert.equal(empty.post.tags.length, 0);
  assert.equal(empty.post.images.length, 0);
  assert.equal(empty.post.replyCount, 0);
  assert.deepEqual(empty.comments.items, []);
  assert.equal(empty.comments.hasMore, false);
  assert.equal(empty.comments.total, 0);
  assert.equal(normalizeCommunityPostDetail({}).post, null);
  assert.equal(normalizeCommunityPost({}), null);
});

// ---- 话题详情与话题 feed ----

test('normalizeCommunityTopicDetail：topic / forum / highlightTags / rankBooks / feed 归一化', () => {
  const detail = normalizeCommunityTopicDetail({
    topic: {
      id: 't-123',
      title: '书荒话题',
      content: '话题内容',
      cover: 'https://img.example.test/topic.jpg',
      commentCount: 50,
      diggCount: 80,
      postCount: 12,
      forum: { id: 'f-2', title: '书荒圈', viewCount: 300, discussionCount: 7, updatedAt: 1_750_000_000 },
      tags: ['书荒'],
      highlightTags: [
        { tagId: '1', tagName: '全部', totalCount: 12 },
        { tagId: '2', tagName: '最新', totalCount: 3 },
      ],
    },
    rankBooks: {
      show: true,
      books: [sampleBook(), sampleBook({ id: 'b2', title: '第二本' }), sampleBook({ id: 'b3' }), sampleBook({ id: 'b4' }), sampleBook({ id: 'b5' })],
    },
    feed: {
      items: [sampleCard()],
      cursor: { offset: 0, sessionId: 'topic-sess' },
      hasMore: true,
      total: 12,
      activeTagId: '1',
    },
  });
  const topic = detail.topic;
  assert.equal(topic.id, 't-123');
  assert.equal(topic.title, '书荒话题');
  assert.equal(topic.content, '话题内容');
  assert.equal(topic.cover, 'https://img.example.test/topic.jpg');
  assert.equal(topic.commentCount, 50);
  assert.equal(topic.postCount, 12);
  assert.equal(topic.forum.id, 'f-2');
  assert.equal(topic.forum.title, '书荒圈');
  assert.deepEqual(topic.highlightTags.map((t) => t.tagId), ['1', '2']);
  assert.equal(topic.highlightTags[0].totalCount, 12);
  assert.equal(detail.rankBooks.show, true);
  assert.equal(detail.rankBooks.books.length, 5);
  assert.equal(detail.feed.items.length, 1);
  assert.equal(detail.feed.hasMore, true);
  assert.equal(detail.feed.total, 12);
  assert.equal(detail.feed.activeTagId, '1');

  // 缺省：highlightTags 为空时 UI 使用默认全部/最新；rankBooks show 由 books 推导
  const minimal = normalizeCommunityTopicDetail({
    topic: { id: 't-2', title: '空话题' },
    rankBooks: { books: [sampleBook()] },
    feed: { items: [], cursor: { offset: 0, sessionId: 's' }, hasMore: false },
  });
  assert.deepEqual(minimal.topic.highlightTags, []);
  assert.equal(minimal.rankBooks.show, true);
  assert.equal(minimal.feed.activeTagId, '1');
  assert.equal(DEFAULT_TOPIC_TAGS[0].tagId, '1');
  assert.equal(DEFAULT_TOPIC_TAGS[1].tagId, '2');
  assert.equal(normalizeCommunityTopicDetail({}).topic, null);
});

test('appendCommunityTopicFeedPage：topic feed cursor 不前进时停止 hasMore，空页/重复页停止', () => {
  const prev = normalizeCommunityTopicFeed({
    items: [sampleCard({ id: 'p1' })],
    cursor: { offset: 10, sessionId: 's1' },
    hasMore: true,
    total: 30,
    activeTagId: '1',
  });
  assert.equal(prev.hasMore, true);

  // cursor 不前进
  const sameCursor = normalizeCommunityTopicFeed({
    items: [sampleCard({ id: 'p2' })],
    cursor: { offset: 10, sessionId: 's1' },
    hasMore: true,
    total: 30,
    activeTagId: '1',
  });
  const stopped = appendCommunityTopicFeedPage(prev, sameCursor);
  assert.equal(stopped.items.length, 2);
  assert.equal(stopped.hasMore, false);

  // cursor 前进 + 新条目
  const next = normalizeCommunityTopicFeed({
    items: [sampleCard({ id: 'p2' })],
    cursor: { offset: 20, sessionId: 's1' },
    hasMore: true,
    total: 30,
    activeTagId: '1',
  });
  const merged = appendCommunityTopicFeedPage(prev, next);
  assert.equal(merged.items.length, 2);
  assert.equal(merged.hasMore, true);
  assert.equal(merged.cursor.offset, 20);

  // 全是重复项
  const dup = normalizeCommunityTopicFeed({
    items: [sampleCard({ id: 'p1' })],
    cursor: { offset: 20, sessionId: 's1' },
    hasMore: true,
    total: 30,
    activeTagId: '1',
  });
  assert.equal(appendCommunityTopicFeedPage(prev, dup).hasMore, false);

  // 空 items
  const emptyNext = normalizeCommunityTopicFeed({
    items: [],
    cursor: { offset: 30, sessionId: 's2' },
    hasMore: true,
    total: 30,
    activeTagId: '1',
  });
  assert.equal(appendCommunityTopicFeedPage(prev, emptyNext).hasMore, false);

  // 初始 cursor 无信号：hasMore 直接停止
  const noSignal = normalizeCommunityTopicFeed({
    items: [sampleCard()],
    cursor: { offset: 0, sessionId: '' },
    hasMore: true,
  });
  assert.equal(noSignal.hasMore, false);

  // activeTagId / total 缺省回退
  const fallback = normalizeCommunityTopicFeed({ items: [], hasMore: false }, '2');
  assert.equal(fallback.activeTagId, '2');
  assert.equal(fallback.total, 0);
});

// ---- 热搜榜与搜索 cue ----

test('normalizeCommunityHotSearch：available=false 保留空态信号，available=true 归一化榜单字段', () => {
  const unavailable = normalizeCommunityHotSearch({
    available: false,
    updateDate: '2026-01-01',
    message: '接口待确认',
  });
  assert.equal(unavailable.available, false);
  assert.deepEqual(unavailable.items, []);
  assert.equal(unavailable.updateDate, '2026-01-01');
  assert.equal(unavailable.message, '接口待确认');

  const available = normalizeCommunityHotSearch({
    available: true,
    updateDate: '2026-01-02',
    items: [
      {
        rank: '1', title: '热搜一', heat_value: 123456, discuss_count: '88',
        is_official: true, schema: 'app://hot/1',
      },
      { rank: 2, title: '热搜二', heatValue: '9.9万', discussCount: 6, isOfficial: false },
      { rank: 3, title: '' },
    ],
  });
  assert.equal(available.available, true);
  assert.equal(available.items.length, 2);
  assert.equal(available.items[0].rank, 1);
  assert.equal(available.items[0].title, '热搜一');
  assert.equal(available.items[0].heatValue, '123456');
  assert.equal(available.items[0].discussCount, 88);
  assert.equal(available.items[0].isOfficial, true);
  assert.equal(available.items[0].schema, 'app://hot/1');
  assert.equal(available.items[1].title, '热搜二');
  assert.equal(available.items[1].isOfficial, false);

  // 缺字段不伪造
  const empty = normalizeCommunityHotSearch({});
  assert.equal(empty.available, false);
  assert.deepEqual(empty.items, []);
  assert.equal(empty.updateDate, '');
  assert.equal(empty.message, '');
});

test('normalizeCommunitySearchCue / communitySearchCue：轮播词归一化，失败静默返回空', async () => {
  const cue = normalizeCommunitySearchCue({
    cues: ['词一', { display_text: '词二' }, { text: '词一' }, '', null],
    rotateIntervalMs: '3000',
  });
  assert.deepEqual(cue.cues, ['词一', '词二', '词一']);
  assert.equal(cue.rotateIntervalMs, 3000);
  assert.deepEqual(normalizeCommunitySearchCue({}), { cues: [], rotateIntervalMs: 0 });

  const silent = await communitySearchCue({}, async () => {
    throw new Error('method not found');
  });
  assert.deepEqual(silent, { cues: [], rotateIntervalMs: 0 });

  const ok = await communitySearchCue({ login: true }, async (method, params) => {
    assert.equal(method, 'communitySearchCue');
    assert.deepEqual(params, { login: true });
    return { cues: ['搜索词'], rotateIntervalMs: 2500 };
  });
  assert.deepEqual(ok, { cues: ['搜索词'], rotateIntervalMs: 2500 });
});

test('resolvePlazaSearchKeyword：空输入用当前默认推荐词，手动输入优先，无默认词返回空', () => {
  const cue = '男主是个小孩子，穿女装';
  // 空输入 + 有默认词（点击搜索 / 回车提交共用表单 submit）：搜当前展示词
  assert.equal(resolvePlazaSearchKeyword('', cue), cue);
  assert.equal(resolvePlazaSearchKeyword('   ', cue), cue);
  assert.equal(resolvePlazaSearchKeyword('', `  ${cue}  `), cue);
  // 有手动输入：永远手动输入优先（trim 后）
  assert.equal(resolvePlazaSearchKeyword('  诡舍  ', cue), '诡舍');
  assert.equal(resolvePlazaSearchKeyword('女装', cue), '女装');
  // 空输入 + 无默认词（接口失败/无 cue，兜底占位不是推荐词）
  assert.equal(resolvePlazaSearchKeyword('', ''), '');
  assert.equal(resolvePlazaSearchKeyword('   ', ''), '');
  assert.equal(resolvePlazaSearchKeyword('', '   '), '');

  // 广场页把同一个 activeCue 同时用于 placeholder 与提交词，回车走 form onSubmit
  const page = read('src/pages/Community/index.tsx');
  assert.match(page, /const activeCue = cues\.length > 0[\s\S]*?\.trim\(\)/);
  assert.match(page, /const placeholder = activeCue \|\| FALLBACK_SEARCH_PLACEHOLDER/);
  assert.match(page, /resolvePlazaSearchKeyword\(keyword, activeCue\)/);
  assert.match(page, /<form className="cm-search cm-plaza-search" role="search" onSubmit=\{submitSearch\}>/);
  assert.match(page, /<button type="submit" className="cm-search-btn">搜索<\/button>/);
});

// ---- WS 调用方法与参数 ----
// ---- WS 调用方法与参数 ----

test('communityApi 调用方法名与参数正确，并归一化返回值', async () => {
  const calls = [];
  const caller = async (method, params) => {
    calls.push([method, params]);
    if (method === 'communityFeed') {
      return sampleFeed({ hotTopics: [{ topicId: 't-1', title: '热议' }] });
    }
    if (method === 'communityPostDetail') {
      return { post: { id: 'p-1', title: '帖子' }, comments: { items: [], hasMore: false, total: 0 } };
    }
    if (method === 'communityTopicDetail') {
      return { topic: { id: 't-1', title: '话题' }, rankBooks: { show: false, books: [] }, feed: { items: [], cursor: { offset: 0, sessionId: '' }, hasMore: false } };
    }
    if (method === 'communityTopicFeed') {
      return { items: [sampleCard()], cursor: { offset: 10, sessionId: 's' }, hasMore: true, total: 1, activeTagId: '2' };
    }
    if (method === 'communityHotSearch') {
      return { available: false };
    }
    throw new Error(`unexpected method ${method}`);
  };

  const feed = await communityFeed({ tab: 'topic' }, caller);
  assert.equal(feed.tab, 'topic');
  assert.equal(feed.items.length, 1);
  assert.equal(feed.hotTopics.length, 1);

  const postDetail = await communityPostDetail({ postId: 'p-1' }, caller);
  assert.equal(postDetail.post.title, '帖子');

  const topicDetail = await communityTopicDetail({ topicId: 't-1' }, caller);
  assert.equal(topicDetail.topic.title, '话题');

  const topicFeed = await communityTopicFeed({ topicId: 't-1', tagId: '2', offset: 10, sessionId: 's' }, caller);
  assert.equal(topicFeed.activeTagId, '2');
  assert.equal(topicFeed.hasMore, true);

  const hot = await communityHotSearch(caller);
  assert.equal(hot.available, false);

  assert.deepEqual(calls.map(([method]) => method), [
    'communityFeed', 'communityPostDetail', 'communityTopicDetail', 'communityTopicFeed', 'communityHotSearch',
  ]);
  assert.deepEqual(calls[0][1], { tab: 'topic' });
  assert.deepEqual(calls[1][1], { postId: 'p-1' });
  assert.deepEqual(calls[2][1], { topicId: 't-1' });
  assert.deepEqual(calls[3][1], { topicId: 't-1', tagId: '2', offset: 10, sessionId: 's' });
  assert.deepEqual(calls[4][1], {});
});

// ---- 页面接线 ----

test('路由与入口接线：/community 五个路由、侧栏只保留一个社区广场，旧 /plaza 保留路由并重定向', () => {
  const app = read('src/App.tsx');
  assert.match(app, /path="\/community"/);
  assert.match(app, /path="\/community\/post\/:postId"/);
  assert.match(app, /path="\/community\/topic\/:topicId"/);
  assert.match(app, /path="\/community\/hot-search"/);
  assert.match(app, /path="\/community\/search"/);
  assert.match(app, /pages\/Community\/CommunitySearch/);
  assert.match(app, /path="\/plaza"/);
  assert.match(app, /path="\/plaza\/post\/:postId"/);

  const layout = read('src/components/Layout/index.tsx');
  assert.match(layout, /to: '\/community'/);
  assert.ok(!layout.includes("to: '/plaza'"), '侧栏不再单列 /plaza 广场入口');
  assert.match(layout, /label: '社区广场'/);
  assert.ok(!layout.includes("label: '广场'"), '侧栏不再单列 label 为「广场」的入口');

  const bookshelf = read('src/pages/Bookshelf/index.tsx');
  assert.match(bookshelf, /shelf-community-card/);
  assert.match(bookshelf, /nav\('\/community'\)/);

  const hotPage = read('src/pages/Community/HotSearch.tsx');
  assert.match(hotPage, /isCommunityHotSearch/);
  assert.match(hotPage, /社区热搜榜暂不可用/);
  const postPage = read('src/pages/Community/PostDetail.tsx');
  assert.match(postPage, /cm-follow-btn/);
  assert.ok(!postPage.includes('社区作者'));
  assert.ok(!postPage.includes('当前仅支持浏览，不支持点赞/评论/发帖'));
  const indexPage = read('src/pages/Community/index.tsx');
  assert.match(indexPage, /搜索社区内容/);
  assert.match(indexPage, /communitySearchPath\(query\)/);
  assert.match(indexPage, /openHotTopic/);
  assert.ok(!indexPage.includes('社区动态'), '不应再用假文案填空白卡片');

  const card = read('src/components/CommunityCard.tsx');
  assert.ok(!card.includes('社区动态'));
  assert.ok(!card.includes('书单推荐'));
  assert.match(card, /cm-card-forum/);

  const searchPage = read('src/pages/Community/CommunitySearch.tsx');
  assert.match(searchPage, /communityTopicSearch/);
  assert.match(searchPage, /SearchTabCard/);
  assert.match(searchPage, /search-tab-grid is-community/);
  assert.match(searchPage, /社区搜索/);

  const topicPage = read('src/pages/Community/TopicDetail.tsx');
  assert.match(topicPage, /richContent/);
  assert.match(topicPage, /dangerouslySetInnerHTML/);
  assert.match(topicPage, /communitySearchPath\(searchQuery\)/);
  assert.match(topicPage, /暂无内容，去看看相关搜索/);
  assert.ok(!topicPage.includes('pl-readonly-note'));

  const postDetail = read('src/pages/Community/PostDetail.tsx');
  assert.match(postDetail, /cm-gallery/);
  assert.match(postDetail, /formatBookMeta/);
  assert.ok(!postDetail.includes('pl-readonly-note'));

  assert.match(hotPage, /formatHotSearchStats/);
  assert.match(hotPage, /communitySearchPath/);
  assert.ok(!hotPage.includes('pl-readonly-note'));
  assert.ok(!hotPage.includes('cm-hotsearch-head'));
});

// ---- 重构新增：统计格式化、富文本清洗、搜索与热搜字段展示 ----

test('统计/书卡元信息：3.2万格式化、0 值与数字状态码过滤', () => {
  assert.equal(formatCommunityCount(31547), '3.2万');
  assert.equal(formatCommunityCount(10000), '1万');
  assert.equal(formatCommunityCount(120000000), '1.2亿');
  assert.equal(formatCommunityCount(9999), '9999');
  assert.equal(formatCommunityCount('abc'), '0');

  const meta = formatBookMeta({
    title: '罪名不朽',
    score: 9,
    category: '悬疑脑洞,穿越',
    status: '1',
    readCountText: '',
  });
  assert.equal(meta.scoreText, '9.0');
  assert.equal(meta.category, '悬疑脑洞,穿越');
  assert.equal(meta.status, '连载中');
  assert.equal(meta.readCountText, '');

  const zeroMeta = formatBookMeta({
    title: '零值书',
    score: 0,
    category: '都市·0',
    status: '0',
    readCountText: '0',
  });
  assert.equal(zeroMeta.scoreText, '');
  assert.equal(zeroMeta.category, '都市');
  assert.equal(zeroMeta.status, '');
  assert.equal(zeroMeta.readCountText, '');

  assert.equal(formatBookMeta({ title: '完结书', score: 8.5, category: '', status: '2', readCountText: '3.4万在读' }).status, '已完结');
  assert.equal(formatBookMeta({ title: '原样状态', status: '完结' }).status, '完结');

  // 热搜统计：空/0 一律隐藏，不显示「0 讨论」「0 热度」
  const emptyStats = formatHotSearchStats({ heatValue: '', discussCount: 0 });
  assert.equal(emptyStats.hasStats, false);
  assert.equal(emptyStats.heatText, '');
  assert.equal(emptyStats.discussText, '');
  assert.equal(formatHotSearchStats({ heatValue: '0', discussCount: 0 }).hasStats, false);
  assert.equal(formatHotSearchStats({ heatValue: '0热度', discussCount: 0 }).hasStats, false);
  const realStats = formatHotSearchStats({ heatValue: '12.3万', discussCount: 32 });
  assert.equal(realStats.hasStats, true);
  assert.equal(realStats.heatText, '热度 12.3万');
  assert.equal(realStats.discussText, '32 讨论');
});

test('话题富文本：解析 skeleton/materials、search_link 高亮、cc_material 图片替换与 XSS 清洗', () => {
  const content = JSON.stringify({
    materials: [
      { type: 'img', data: { web_url: 'https://img.example.test/m0.jpg' } },
      { type: 'img', data: { web_url: 'javascript:alert(1)' } },
    ],
    skeleton: {
      type: 'html',
      data: '<div class="dragon-editor-non-mixed"><span data-type="rec-book">想看类似<search_link onclick="alert(1)">《书名》</search_link>的内容。</span><div><cc_material_0 data-type="img"></cc_material_0></div><script>alert(1)</script><iframe src="https://evil.example">frame</iframe><style>body{display:none}</style><img src="x" onerror="alert(2)"><a href="javascript:alert(3)">危险链接</a></div>',
    },
  });
  const rich = buildTopicRichContent(content);
  assert.match(rich.html, /cm-search-link/);
  assert.match(rich.html, /《书名》/);
  assert.match(rich.html, /class="cm-rich-img" src="https:\/\/img\.example\.test\/m0\.jpg"/);
  assert.match(rich.html, /loading="lazy"/);
  assert.match(rich.html, /referrerpolicy="no-referrer"/);
  assert.equal(rich.images.length, 1);
  assert.deepEqual(rich.images, ['https://img.example.test/m0.jpg']);
  assert.doesNotMatch(rich.html, /<script|<iframe|<style|onerror|onclick|javascript:/i);
  assert.doesNotMatch(rich.html, /cc_material|data-type|class="dragon/);
  assert.ok(rich.html.includes('危险链接'));

  // 直接清洗：属性全剥离、危险协议图片丢弃
  const sanitized = sanitizeTopicHtml('<div onclick="x" style="color:red">安全</div><img src="data:image/png;base64,xx"><a href="javascript:alert(1)">文本</a>', []);
  assert.equal(sanitized.html, '<div>安全</div>文本');

  // 空 skeleton/materials 不显示占位 JSON；坏 JSON 不回显
  assert.equal(buildTopicRichContent(JSON.stringify({ materials: [], skeleton: { data: '', type: 'html' } })).html, '');
  assert.equal(buildTopicRichContent('{bad json').html, '');

  // 只有 materials 没有 skeleton 时生成图片区
  const imagesOnly = buildTopicRichContent(JSON.stringify({
    materials: [{ data: { web_url: 'https://img.example.test/only.jpg' } }],
    skeleton: { data: '' },
  }));
  assert.match(imagesOnly.html, /cm-rich-images/);
  assert.deepEqual(imagesOnly.images, ['https://img.example.test/only.jpg']);

  // 后端新增 richContent 优先，同样经过安全清洗
  const fromBackend = buildTopicRichContent('ignored', {
    html: '<p onclick="x">后端富文本<search_link>高亮</search_link></p>',
    images: ['https://img.example.test/rich.jpg'],
  });
  assert.match(fromBackend.html, /后端富文本/);
  assert.match(fromBackend.html, /cm-search-link/);
  assert.match(fromBackend.html, /rich\.jpg/);
  assert.doesNotMatch(fromBackend.html, /onclick/);
});

test('社区搜索：forum 卡归一化、参数与降级空结果', async () => {
  assert.deepEqual(communitySearchParams({ query: '  我的年度故事  ', offset: 20, limit: 20 }), {
    query: '我的年度故事',
    offset: 20,
    limit: 20,
  });
  assert.deepEqual(communitySearchParams({ query: '词' }), { query: '词' });

  const normalized = normalizeCommunitySearch({
    query: '我的年度故事',
    items: [
      { type: 'forum', id: 'f-1', forumId: 'f-1', forumTitle: '圈子一', title: '圈子一', cover: 'https://img.example.test/f.jpg', schema: 'sslocal://forum' },
      { type: 'post', id: 'p-1', title: '帖子一', text: '内容' },
      { type: 'booklist', id: 'stub' },
      { type: 'forum', forumId: 'f-2', title: '只有 forumId 的圈子', cover: 'https://img.example.test/f2.jpg' },
    ],
    hasMore: true,
    nextOffset: 20,
    message: '',
  }, 'fallback');
  assert.equal(normalized.query, '我的年度故事');
  assert.deepEqual(normalized.items.map((item) => item.type), ['forum', 'post', 'forum']);
  assert.equal(normalized.items[0].forumId, 'f-1');
  assert.equal(normalized.items[0].forumTitle, '圈子一');
  assert.equal(normalized.items[2].forumId, 'f-2');
  assert.equal(normalized.hasMore, true);
  assert.equal(normalized.nextOffset, 20);
  assert.equal(normalized.total, 3);

  // hasMore=true 但 nextOffset 不前进/为空 → 停止加载更多
  assert.equal(normalizeCommunitySearch({ items: [sampleCard()], hasMore: true, nextOffset: 0 }).hasMore, false);
  // 降级 message 保留
  const degraded = normalizeCommunitySearch({ query: '词', items: [], hasMore: false, nextOffset: 0, message: '社区搜索暂不可用' });
  assert.equal(degraded.items.length, 0);
  assert.equal(degraded.message, '社区搜索暂不可用');
  assert.equal(communitySearchEmptyText('未知方法: communitySearch'), '搜索服务暂未接入，请稍后再试');
  assert.equal(communitySearchEmptyText(''), '没找到相关内容');

  const calls = [];
  const caller = async (method, params) => {
    calls.push([method, params]);
    return {
      query: params.query,
      items: [{ type: 'forum', id: 'f-1', forumId: 'f-1', title: '圈子', cover: 'https://img.example.test/f.jpg' }],
      hasMore: true,
      nextOffset: 20,
    };
  };
  const result = await searchCommunity({ query: '圈子', offset: 0, limit: 20 }, caller);
  assert.equal(result.items.length, 1);
  assert.equal(result.items[0].type, 'forum');
  assert.deepEqual(calls[0], ['communitySearch', { query: '圈子', offset: 0, limit: 20 }]);

  // 方法不存在/抛错：返回空 items + 友好 message，不向外抛错
  const failingCaller = async () => { throw new Error('未知方法: communitySearch'); };
  const failed = await searchCommunity({ query: '圈子' }, failingCaller);
  assert.deepEqual(failed.items, []);
  assert.equal(failed.hasMore, false);
  assert.equal(communitySearchEmptyText(failed.message), '搜索服务暂未接入，请稍后再试');
  assert.equal(communitySearchEmptyText('社区搜索暂不可用'), '社区搜索暂不可用');

  // 空 query 不发请求
  let called = false;
  const noCall = async () => { called = true; return {}; };
  const emptyQuery = await searchCommunity({ query: '   ' }, noCall);
  assert.equal(emptyQuery.items.length, 0);
  assert.equal(called, false);
});

test('热搜字段：isHot/label 归一化，空统计隐藏且不伪造', () => {
  const hot = normalizeCommunityHotSearch({
    available: true,
    updateDate: '2026-12-28',
    items: [
      { rank: 1, title: '我的年度故事', heatValue: '', discussCount: 0, is_hot: 1, label: '热' },
      { rank: 2, title: '真实统计', heatValue: '12.3万', discussCount: 32 },
    ],
  });
  assert.equal(hot.items.length, 2);
  assert.equal(hot.items[0].isHot, true);
  assert.equal(hot.items[0].label, '热');
  assert.equal(formatHotSearchStats(hot.items[0]).hasStats, false);
  assert.equal(formatHotSearchStats(hot.items[1]).hasStats, true);
  assert.equal(formatHotSearchStats(hot.items[1]).discussText, '32 讨论');
  assert.equal(normalizeCommunityHotSearch({ available: false }).available, false);
});

test('热议话题跳搜索：解析 directQueryWord，缺失时回退标题', () => {
  assert.equal(
    hotTopicSearchQuery({
      title: '我的年度故事有点东西',
      label: '',
      url: 'dragon1967://search?source=55&directQueryWord=%E6%88%91%E7%9A%84%E5%B9%B4%E5%BA%A6%E6%95%85%E4%BA%8B%E6%9C%89%E7%82%B9%E4%B8%9C%E8%A5%BF&directTabType=4',
    }),
    '我的年度故事有点东西',
  );
  assert.equal(
    hotTopicSearchQuery({ title: '你的镇架之书', label: '', url: 'dragon1967://search?directQueryWord=%E4%BD%A0%E7%9A%84%E9%95%87%E6%9E%B6%E4%B9%8B%E4%B9%A6' }),
    '你的镇架之书',
  );
  assert.equal(hotTopicSearchQuery({ title: '回退标题', label: '', url: 'dragon1967://search?source=55' }), '回退标题');
});

test('社区热搜真假榜判断：泛书榜单 / 无热度讨论数据不当作社区榜', () => {
  assert.equal(isCommunityHotSearch(normalizeCommunityHotSearch({ available: false })), false);
  assert.equal(isCommunityHotSearch(null), false);
  const generic = normalizeCommunityHotSearch({
    available: true,
    kind: 'book',
    items: [{ rank: 1, title: '绝世武魂', heatValue: '100万', discussCount: 100 }],
  });
  assert.equal(isCommunityHotSearch(generic), false);
  const noStats = normalizeCommunityHotSearch({
    available: true,
    items: [{ rank: 1, title: '2020我的番茄阅读故事' }],
  });
  assert.equal(isCommunityHotSearch(noStats), false);
  const real = normalizeCommunityHotSearch({
    available: true,
    kind: 'community',
    updateDate: '2026-12-28',
    items: [
      { rank: 1, title: '我的年度故事', heatValue: '102.7万', discussCount: 8463, isOfficial: true, description: '解锁年度报告' },
    ],
  });
  assert.equal(isCommunityHotSearch(real), true);
  assert.equal(real.items[0].description, '解锁年度报告');
  assert.equal(real.kind, 'community');
  assert.equal(real.updateDate, '2026-12-28');
});

test('搜索卡映射：topic 统计、空值隐藏与卡片内容最终防线', () => {
  const topic = normalizeCommunityCard({
    type: 'topic',
    topicId: '7684645444282024473',
    title: '求推荐震撼人心的神作',
    cover: 'https://img.example.test/topic.jpg',
    postCount: 31547,
    discussCount: 12000,
    replyCount: 99,
  });
  assert.equal(topic.type, 'topic');
  assert.equal(topic.id, '7684645444282024473');
  assert.equal(topic.postCount, 31547);
  assert.equal(topic.discussCount, 12000);
  assert.equal(topic.cover, 'https://img.example.test/topic.jpg');

  const postNoTitle = normalizeCommunityCard({
    type: 'post',
    id: '7716789869384614424',
    images: ['https://img.example.test/a.jpg'],
    authorName: '作者',
    diggCount: 12,
  });
  assert.equal(postNoTitle.title, '');
  assert.equal(postNoTitle.images.length, 1);
  assert.equal(postNoTitle.diggCount, 12);

  assert.equal(normalizeCommunityCard({ type: 'booklist', id: 'stub' }), null);
  assert.equal(normalizeCommunityCard({ type: 'topic', id: 'stub', commentCount: 0, diggCount: 0 }), null);
  assert.equal(normalizeCommunityCard({ type: 'post', id: 'stub', authorName: '只有作者' }), null);

  const forum = normalizeCommunityCard({
    type: 'forum',
    forumId: '12345678901234567890',
    forumTitle: '诡舍圈',
    cover: 'https://img.example.test/forum.jpg',
  });
  assert.equal(forum.type, 'forum');
  assert.equal(forum.id, '12345678901234567890');
  assert.equal(forum.forumId, '12345678901234567890');
  assert.equal(forum.title, '诡舍圈');

  const card = read('src/components/CommunityCard.tsx');
  assert.match(card, /cm-text-card/);
  assert.match(card, /cm-highlight/);
  assert.match(card, /cm-topic-search-stats/);
  assert.match(card, /HeartOutlined/);
  assert.ok(!card.includes('社区动态'));
  assert.ok(!card.includes('书单推荐'));
  const hotPage = read('src/pages/Community/HotSearch.tsx');
  assert.ok(!hotPage.includes('社区热搜榜接口待确认，接入真实数据后显示'));
  assert.ok(!hotPage.includes('榜单词来自番茄热搜'));
});

test('搜索 topic 卡：空 JSON 文本过滤、封面固定比例、帖子/讨论统计不兜底', () => {
  assert.equal(cleanCommunityText('{"materials":[],"skeleton":{"data":"","type":"html"}}'), '');
  assert.equal(cleanCommunityText('  {"skeleton":{"data":"","type":"html"},"materials":[]}  '), '');
  assert.equal(cleanCommunityText('{"materials":[{"type":"img"}],"skeleton":{"data":"<div></div>","type":"html"}}'), '');
  assert.equal(cleanCommunityText('真实的帖子摘要'), '真实的帖子摘要');
  assert.equal(cleanCommunityText(''), '');

  const topic = normalizeCommunityCard({
    type: 'topic',
    topicId: '7684645444282024473',
    title: '求推荐震撼人心的神作',
    text: '{"materials":[],"skeleton":{"data":"","type":"html"}}',
    cover: 'https://img.example.test/topic.jpg',
    postCount: 1187,
    replyCount: 1187,
  });
  assert.equal(topic.type, 'topic');
  assert.equal(topic.text, '');
  assert.equal(topic.postCount, 1187);
  assert.equal(topic.discussCount, 0);
  assert.equal(topic.replyCount, 1187);

  const withDiscuss = normalizeCommunityCard({
    type: 'topic',
    topicId: '7684645444282024474',
    title: '有讨论的话题',
    postCount: 20,
    discussCount: 5,
  });
  assert.equal(withDiscuss.postCount, 20);
  assert.equal(withDiscuss.discussCount, 5);

  const cardSource = read('src/components/CommunityCard.tsx');
  assert.match(cardSource, /function topicPostCount[\s\S]*?item\.postCount > 0 \? item\.postCount : 0/);
  assert.match(cardSource, /function topicDiscussCount[\s\S]*?item\.discussCount > 0 \? item\.discussCount : 0/);
  assert.match(cardSource, /discuss !== posts/);
  assert.match(cardSource, /cleanCommunityText/);

  const css = read('src/styles/community.css');
  assert.match(css, /\.cm-group-hero[\s\S]*?aspect-ratio: 3 \/ 4/);
  assert.match(css, /\.cm-group-hero-img[\s\S]*?height: 100%[\s\S]*?object-fit: cover/);
});

test('Item 135：小红书式紧凑卡片栅格、3:4 封面与全屏图片约束', () => {
  const css = read('src/styles/community.css');
  const card = read('src/components/CommunityCard.tsx');
  const safeImage = read('src/components/SafeImage.tsx');
  // 多列响应式栅格与居中的三档容器宽度（1280→4 列、1920→5 列、2850→6 列）
  assert.match(css, /\.cm-feed[\s\S]*?display:\s*grid/);
  assert.match(css, /grid-template-columns:\s*repeat\(auto-fill,\s*minmax\(214px,\s*1fr\)\)/);
  assert.match(css, /column-gap:\s*14px/);
  assert.match(css, /\.mp-page\.pl-page\.cm-page[\s\S]*?max-width:\s*1000px/);
  assert.match(css, /@media \(min-width: 1600px\)[\s\S]*?max-width:\s*1250px/);
  assert.match(css, /@media \(min-width: 2200px\)[\s\S]*?max-width:\s*1500px/);
  // 单卡无边框/无底板/无重阴影，封面 3:4 圆角
  assert.match(css, /\.pl-card\.cm-card[\s\S]*?border:\s*0[\s\S]*?background:\s*transparent[\s\S]*?box-shadow:\s*none/);
  assert.match(css, /\.cm-card \.cm-group-hero[\s\S]*?aspect-ratio:\s*3 \/ 4[\s\S]*?border-radius:\s*12px/);
  // 标题 14px / 行高 1.35 / 最多 2 行
  assert.match(css, /\.cm-card \.pl-post-title[\s\S]*?font-size:\s*14px[\s\S]*?line-height:\s*1\.35[\s\S]*?-webkit-line-clamp:\s*2/);
  // 类型角标为封面左上角小半透明胶囊；作者头像 18px
  assert.match(css, /\.cm-card \.cm-kind-badge[\s\S]*?border-radius:\s*999px/);
  assert.match(css, /\.cm-card \.pl-post-author \.mp-avatar[\s\S]*?width:\s*18px/);
  // 热议话题收紧视觉权重
  assert.match(css, /\.cm-page \.cm-hot-topics[\s\S]*?border-radius:\s*12px/);
  // 低分辨率图不放大 + lightbox 尺寸约束
  assert.match(css, /data-low-res='true'[\s\S]*?object-fit:\s*contain/);
  assert.match(css, /\.cm-lightbox-img[\s\S]*?max-width:\s*100vw[\s\S]*?max-height:\s*100vh[\s\S]*?object-fit:\s*contain/);
  assert.match(card, /preventUpscale/);
  assert.match(card, /size=\{18\}/);
  assert.match(card, /cm-kind-badge/);
  assert.match(safeImage, /preventUpscale/);
  assert.match(safeImage, /data-low-res/);
});

test('话题详情 feed：占位封面帖子保留、字段层级解析与空/分页状态', () => {
  const placeholder = 'https://p3-reading-sign.fqnovelpic.com/tos-cn-i-1yzifmftcy/img_unlimited_topic_v1.png';
  const feed = normalizeCommunityTopicFeed({
    items: [
      {
        type: 'post',
        id: '7723078669249511961',
        title: '只有占位封面的帖子',
        text: '正文仍在，不应因为封面是占位图而消失',
        cover: placeholder,
        images: [placeholder],
        authorName: '番茄小说团队',
        replyCount: 1436,
        diggCount: 4423,
      },
      {
        type: 'post',
        id: '7723744705988559422',
        title: '真实封面帖子',
        cover: 'https://img.example.test/real-cover.jpg',
      },
    ],
    cursor: { offset: 20, sessionId: 'sess-tag' },
    hasMore: true,
    total: 40062,
    active_tag_id: '1',
  });
  assert.equal(feed.items.length, 2);
  assert.equal(feed.items[0].id, '7723078669249511961');
  assert.equal(feed.items[0].cover, '');
  assert.deepEqual(feed.items[0].images, []);
  assert.equal(feed.items[0].authorName, '番茄小说团队');
  assert.equal(feed.items[1].cover, 'https://img.example.test/real-cover.jpg');
  assert.equal(feed.cursor.offset, 20);
  assert.equal(feed.cursor.sessionId, 'sess-tag');
  assert.equal(feed.hasMore, true);
  assert.equal(feed.total, 40062);

  const detail = normalizeCommunityTopicDetail({
    topic: {
      topic_id: '7719440360980038195',
      title: '我的年度故事有点东西',
      cover: placeholder,
      comment_count: 40062,
      highlight_tags: null,
      tags: ['年度报告'],
    },
    rankBooks: { show: false, books: [] },
    feed: {
      items: [{ type: 'post', id: 'p-detail-1', title: '详情首屏帖子' }],
      cursor: { offset: 20, sessionId: 'sess-detail' },
      hasMore: true,
      total: 40062,
      activeTagId: '1',
    },
  });
  assert.equal(detail.topic.id, '7719440360980038195');
  assert.equal(detail.topic.title, '我的年度故事有点东西');
  assert.equal(detail.topic.cover, '');
  assert.equal(detail.topic.commentCount, 40062);
  assert.deepEqual(detail.topic.highlightTags, []);
  assert.equal(detail.feed.items.length, 1);
  assert.equal(detail.feed.items[0].id, 'p-detail-1');
  assert.equal(detail.feed.cursor.offset, 20);
  assert.equal(detail.feed.hasMore, true);

  const empty = normalizeCommunityTopicFeed({
    items: [],
    cursor: { offset: 20, sessionId: 'sess-empty' },
    hasMore: true,
    total: 0,
    activeTagId: '2',
  }, '2');
  assert.equal(empty.items.length, 0);
  assert.equal(empty.hasMore, false);
  assert.equal(empty.activeTagId, '2');

  const page2 = normalizeCommunityTopicFeed({
    items: [{ type: 'post', id: 'p-page-2', title: '第二页帖子' }],
    cursor: { offset: 40, sessionId: 'sess-tag' },
    hasMore: true,
    total: 40062,
    activeTagId: '1',
  });
  const merged = appendCommunityTopicFeedPage(feed, page2);
  assert.equal(merged.items.length, 3);
  assert.equal(merged.cursor.offset, 40);
  assert.equal(merged.hasMore, true);

  const duplicate = appendCommunityTopicFeedPage(feed, normalizeCommunityTopicFeed({
    items: [{ type: 'post', id: '7723078669249511961', title: '重复' }],
    cursor: { offset: 20, sessionId: 'sess-tag' },
    hasMore: true,
    total: 40062,
  }));
  assert.equal(duplicate.items.length, 2);
  assert.equal(duplicate.hasMore, false);

  const topicPage = read('src/pages/Community/TopicDetail.tsx');
  assert.match(topicPage, /cm-topic-hero-thumb[\s\S]*?topic\.cover \?[\s\S]*?pl-image-fallback/);
});

test('主题强调文字 --accent-text 对比度 >= 4.5 且 community.css 小字已切换', () => {
  const indexCss = read('src/styles/index.css');
  const communityCss = read('src/styles/community.css');
  const luminance = (hex) => {
    const channels = hex.replace('#', '').match(/../g).map((part) => parseInt(part, 16) / 255);
    const linear = channels.map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
    return 0.2126 * linear[0] + 0.7152 * linear[1] + 0.0722 * linear[2];
  };
  const contrast = (a, b) => {
    const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
    return (hi + 0.05) / (lo + 0.05);
  };
  const themes = [
    ['#8F3F26', ['#FAF9F5', '#F0EEE6', '#E8E6DC']],
    ['#F08A6C', ['#262624', '#1F1E1D', '#30302E']],
    ['#7A451F', ['#F4ECD8', '#EADFC6', '#E2D5B8']],
    ['#1F5630', ['#CCE8CF', '#BCDCC0', '#B0D2B4']],
    ['#234B73', ['#DCE4EC', '#CED8E2', '#C2CDD9']],
    ['#A9C4E0', ['#000000', '#0D0D0D', '#1A1A1A']],
  ];
  for (const [fg, backgrounds] of themes) {
    assert.ok(indexCss.includes(`--accent-text: ${fg};`), `missing --accent-text: ${fg}`);
    for (const bg of backgrounds) {
      assert.ok(contrast(fg, bg) >= 4.5, `${fg} on ${bg} contrast ${contrast(fg, bg).toFixed(2)} < 4.5`);
    }
  }
  assert.ok(!/(^|[^-])color:\s*var\(--accent\);/.test(communityCss), 'community.css small text still uses --accent');
  assert.ok(communityCss.includes('color: var(--accent-text);'));
  assert.match(communityCss, /border-color:\s*var\(--accent\)/);
  assert.match(communityCss, /background:[^;]*var\(--accent-soft\)/);
});
