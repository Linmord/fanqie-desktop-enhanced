import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  appendCommunityFeedPage,
  appendCommunityTopicFeedPage,
  COMMUNITY_HOT_SEARCH_PATH,
  communityFeed,
  communityFeedParams,
  communityHotSearch,
  communityPostDetail,
  communityPostDetailParams,
  communityPostPath,
  communitySearchCue,
  communityTopicDetail,
  communityTopicDetailParams,
  communityTopicFeed,
  communityTopicFeedParams,
  communityTopicPath,
  DEFAULT_COMMUNITY_TABS,
  DEFAULT_TOPIC_TAGS,
  normalizeBookCard,
  normalizeCommunityCard,
  normalizeCommunityFeed,
  normalizeCommunityFeedCursor,
  normalizeCommunityHotSearch,
  normalizeCommunityPost,
  normalizeCommunityPostDetail,
  normalizeCommunitySearchCue,
  normalizeCommunityTopicDetail,
  normalizeCommunityTopicFeed,
  normalizeHotTopic,
  normalizeTabKey,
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
  assert.equal(normalizeCommunityCard(null), null);

  // 默认值：仅 id 的卡片不抛错
  const minimal = normalizeCommunityCard({ type: 'post', id: 'p-min' });
  assert.equal(minimal.title, '');
  assert.equal(minimal.text, '');
  assert.equal(minimal.cover, '');
  assert.equal(minimal.images.length, 0);
  assert.equal(minimal.authorName, '');
  assert.equal(minimal.replyCount, 0);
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

test('路由与入口接线：/community 四个路由、侧栏与书架入口存在，旧 /plaza 未删除', () => {
  const app = read('src/App.tsx');
  assert.match(app, /path="\/community"/);
  assert.match(app, /path="\/community\/post\/:postId"/);
  assert.match(app, /path="\/community\/topic\/:topicId"/);
  assert.match(app, /path="\/community\/hot-search"/);
  assert.match(app, /path="\/plaza"/);
  assert.match(app, /path="\/plaza\/post\/:postId"/);

  const layout = read('src/components/Layout/index.tsx');
  assert.match(layout, /to: '\/community'/);
  assert.match(layout, /to: '\/plaza'/);

  const bookshelf = read('src/pages/Bookshelf/index.tsx');
  assert.match(bookshelf, /shelf-community-card/);
  assert.match(bookshelf, /nav\('\/community'\)/);

  const hotPage = read('src/pages/Community/HotSearch.tsx');
  assert.match(hotPage, /社区热搜榜接口待确认，接入真实数据后显示/);
  const postPage = read('src/pages/Community/PostDetail.tsx');
  assert.match(postPage, /当前仅支持浏览，不支持点赞\/评论\/发帖/);
  const indexPage = read('src/pages/Community/index.tsx');
  assert.match(indexPage, /搜索社区内容/);
});
