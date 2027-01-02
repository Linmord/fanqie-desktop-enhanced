import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  appendPlazaPage,
  canLoadMoreItems,
  canLoadMorePlaza,
  cleanMediaUrl,
  clearPlazaFeedCache,
  errorText,
  feedItemKey,
  filterPlazaItems,
  flattenPlazaItems,
  isMeaningfulPlazaItem,
  formatRelativeTime,
  imGroups,
  imGroupsParams,
  imMediaView,
  imMessagePlaceholder,
  imMessages,
  imMessagesParams,
  mergeOlderData,
  mergePagedData,
  messageCenter,
  messageCenterParams,
  messageList,
  messageListParams,
  normalizeCommentList,
  normalizeFeedItem,
  normalizeImGroups,
  normalizeImMessage,
  normalizeImMessages,
  normalizeImShare,
  normalizeMessageCenter,
  normalizeMessageItem,
  normalizeMessageList,
  normalizePlazaFeed,
  normalizePostDetail,
  orderImMessages,
  PLAZA_FEED_CACHE_TTL_MS,
  plazaFeed,
  plazaFeedParams,
  plazaMore,
  plazaMoreParams,
  plazaStateFromFeed,
  postComments,
  postStats,
  shareTarget,
  postCommentsParams,
  postDetail,
  postDetailParams,
  readPlazaFeedCache,
  textCover,
  updatePlazaFeedCacheScroll,
  writePlazaFeedCache,
  unreadBadgeText,
} from '../src/services/messagesApi.ts';

/** 记录调用参数并返回固定响应的假 caller：不接触网络/WebSocket */
function makeCaller(response) {
  const calls = [];
  const caller = async (method, params) => {
    calls.push({ method, params });
    return typeof response === 'function' ? response(method, params) : response;
  };
  return { caller, calls };
}

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const readSource = (rel) => readFileSync(path.join(ROOT, rel), 'utf8');

// ===== 时间格式化 =====

test('formatRelativeTime：刚刚 / 分钟 / 小时 / 昨天 / 跨年', () => {
  const now = new Date(2026, 4, 20, 15, 30, 0).getTime();
  const at = (y, m, d, h, mi, s = 0) => Math.floor(new Date(y, m, d, h, mi, s).getTime() / 1000);

  assert.equal(formatRelativeTime(at(2026, 4, 20, 15, 29, 30), now), '刚刚');
  assert.equal(formatRelativeTime(at(2026, 4, 20, 15, 25), now), '5分钟前');
  assert.equal(formatRelativeTime(at(2026, 4, 20, 12, 0), now), '3小时前');
  assert.equal(formatRelativeTime(at(2026, 4, 19, 23, 59), now), '昨天');
  assert.equal(formatRelativeTime(at(2026, 3, 2, 10, 0), now), '04-02');
  assert.equal(formatRelativeTime(at(2025, 11, 31, 10, 0), now), '2025-12-31');
});

test('formatRelativeTime：0 / 负数 / 非法值返回空串', () => {
  const now = Date.now();
  assert.equal(formatRelativeTime(0, now), '');
  assert.equal(formatRelativeTime(-100, now), '');
  assert.equal(formatRelativeTime(Number.NaN, now), '');
});

test('unreadBadgeText：0 隐藏，超过 99 折叠为 99+', () => {
  assert.equal(unreadBadgeText(0), '');
  assert.equal(unreadBadgeText(-3), '');
  assert.equal(unreadBadgeText(Number.NaN), '');
  assert.equal(unreadBadgeText(5), '5');
  assert.equal(unreadBadgeText(99), '99');
  assert.equal(unreadBadgeText(100), '99+');
});

// ===== 归一化 =====

test('normalizeMessageCenter：缺失字段安全降级，未读分项自动汇总', () => {
  const center = normalizeMessageCenter({
    unread: { group: '3', comments: 2, topics: 1, likes: 4, fans: 0, notifications: 1 },
    groupsSummary: { title: '', summary: '群摘要', time: '1700', unread: true, count: 3, conversationId: 'c1', avatar: 'a' },
    notificationsSummary: null,
    fansSummary: { unread: false },
    ugc: { commentsUnread: 2, topicsUnread: 1, likesUnread: 4 },
  });
  assert.equal(center.unread.total, 11);
  assert.equal(center.unread.group, 3);
  assert.equal(center.notificationsSummary.title, '系统通知');
  assert.equal(center.notificationsSummary.unread, false);
  assert.equal(center.groupsSummary.title, '群聊');
  assert.equal(center.groupsSummary.conversationId, 'c1');
  assert.equal(center.groupsSummary.time, 1700);
  assert.equal(center.fansSummary.title, '粉丝');
  assert.equal(center.fansSummary.summary, '');
  assert.deepEqual(center.ugc, { commentsUnread: 2, topicsUnread: 1, likesUnread: 4 });
});

test('normalizeMessageCenter：显式 total 优先，null/空对象不抛错', () => {
  const explicit = normalizeMessageCenter({ unread: { total: 42, group: 1 } });
  assert.equal(explicit.unread.total, 42);
  assert.equal(explicit.unread.group, 1);
  assert.equal(explicit.unread.comments, 0);
  assert.equal(explicit.groupsSummary.conversationId, '');
  assert.equal(explicit.groupsSummary.avatar, '');

  const empty = normalizeMessageCenter(null);
  assert.equal(empty.unread.total, 0);
  assert.equal(empty.notificationsSummary.title, '系统通知');
  assert.equal(empty.groupsSummary.title, '群聊');
  assert.equal(empty.fansSummary.title, '粉丝');
  assert.deepEqual(empty.ugc, { commentsUnread: 0, topicsUnread: 0, likesUnread: 0 });
});

test('normalizeMessageCenter：缺少 unread 时用 summary / ugc 兜底汇总', () => {
  const center = normalizeMessageCenter({
    notificationsSummary: { unread: true, count: 4 },
    groupsSummary: { unread: true, count: 2 },
    fansSummary: { unread: true },
    ugc: { commentsUnread: '5', topicsUnread: 1, likesUnread: 2 },
  });
  assert.equal(center.unread.notifications, 4);
  assert.equal(center.unread.group, 2);
  assert.equal(center.unread.fans, 1);
  assert.equal(center.unread.comments, 5);
  assert.equal(center.unread.total, 15);
});

test('normalizeMessageItem / normalizeMessageList：过滤空记录，布尔和数字容错', () => {
  assert.equal(normalizeMessageItem(null), null);
  assert.equal(normalizeMessageItem({}), null);
  assert.equal(normalizeMessageItem({ id: null, text: '' }), null);

  const list = normalizeMessageList({
    items: [
      null,
      {},
      {
        id: 'm1',
        kind: 'comments',
        title: '标题',
        text: '内容',
        senderName: '用户A',
        senderAvatar: 'https://example.test/a.png',
        time: '1700',
        cover: '',
        images: ['https://example.test/1.png', '', null, 3],
        unread: '1',
        conversationId: '',
        groupId: '',
        schema: '',
      },
    ],
    cursor: 'next-1',
    hasMore: 'true',
    total: null,
  });
  assert.equal(list.items.length, 1);
  assert.equal(list.items[0].time, 1700);
  assert.equal(list.items[0].unread, true);
  assert.deepEqual(list.items[0].images, ['https://example.test/1.png', '3']);
  assert.equal(list.cursor, 'next-1');
  assert.equal(list.hasMore, true);
  assert.equal(list.total, 1);

  const empty = normalizeMessageList(null);
  assert.deepEqual(empty, { items: [], cursor: '', hasMore: false, total: 0 });
});

test('IM 归一化：群聊列表/消息字段缺失安全，未知类型归为 unknown', () => {
  assert.deepEqual(normalizeImGroups(null), { groups: [], cursor: '', hasMore: false });
  const groups = normalizeImGroups({
    groups: [
      null,
      {},
      {
        id: 'g1',
        name: '群A',
        avatar: 'https://example.test/g.png',
        summary: '最新消息',
        latestSender: '用户B',
        time: 1701,
        unread: '2',
        memberCount: '12',
      },
    ],
    cursor: 'c2',
    hasMore: 1,
  });
  assert.equal(groups.groups.length, 1);
  assert.equal(groups.groups[0].unread, 2);
  assert.equal(groups.groups[0].memberCount, 12);
  assert.equal(groups.hasMore, true);

  assert.equal(normalizeImMessage(null), null);
  const imageMsg = normalizeImMessage({ id: 'i1', type: 'image', image_url: 'https://example.test/p.jpg', time: '1702' });
  assert.equal(imageMsg.type, 'image');
  assert.equal(imageMsg.imageUrl, 'https://example.test/p.jpg');
  const unknownMsg = normalizeImMessage({ id: 'i2', type: 'video' });
  assert.equal(unknownMsg.type, 'unknown');
  assert.equal(unknownMsg.imageUrl, '');

  assert.deepEqual(normalizeImMessages(null), { messages: [], cursor: '', hasMore: false });
  const page = normalizeImMessages({ messages: [null, {}, { id: 'i3', type: 'sticker', imageUrl: 'x' }], cursor: 'k', hasMore: false });
  assert.equal(page.messages.length, 1);
  assert.equal(page.messages[0].type, 'sticker');
});

test('群聊归类：原始 JSON 书卡消息归一化为 share，不把 JSON 当正文', () => {
  const rawShareJson = '{"user_id":"u1","content":[{"tp":8,"item_info":{"abstract":"一段匿名简介","author":"作者甲","book_id":"b1","book_name":"测试书名","thumb_url":"https:\\/\\/example.test\\/cover.jpg"}}]}';
  const message = normalizeImMessage({
    id: 's1',
    senderId: 'u1',
    senderName: '',
    senderAvatar: 'https:\\/\\/example.test\\/avatar.png',
    type: 'unknown',
    text: rawShareJson,
    time: '1700',
  });
  assert.equal(message.type, 'share');
  assert.equal(message.share.bookName, '测试书名');
  assert.equal(message.share.title, '测试书名');
  assert.equal(message.share.author, '作者甲');
  assert.equal(message.share.abstract, '一段匿名简介');
  assert.equal(message.share.bookId, 'b1');
  assert.equal(message.share.coverUrl, 'https://example.test/cover.jpg');
  assert.ok(message.text.includes('测试书名'));
  assert.ok(!message.text.includes('{'));
  assert.equal(message.senderAvatar, 'https://example.test/avatar.png');

  // 后端结构化 share 字段（含字符串形式/空值容错）
  const structured = normalizeImMessage({
    id: 's2',
    type: 'share',
    text: '',
    share: '{"book_name":"另一本","author":"作者乙","abstract":"简介二","thumb_url":"https:\\/\\/example.test\\/c2.jpg"}',
    time: 1701,
  });
  assert.equal(structured.type, 'share');
  assert.equal(structured.share.bookName, '另一本');
  assert.ok(structured.text.includes('另一本'));
  assert.equal(normalizeImShare(null), null);
  assert.equal(normalizeImShare(''), null);
  assert.equal(normalizeImShare('{broken'), null);
  assert.ok(normalizeImShare({ book_name: '仅书名' }).bookName === '仅书名');

  // 无类型但残留未知 JSON：不输出原始 JSON
  const unknownJson = normalizeImMessage({ id: 'u1', text: '{"foo":"bar"}', time: 1702 });
  assert.ok(!unknownJson.text.includes('{'));
  assert.equal(unknownJson.type, 'unknown');
  assert.ok(unknownJson.text.length > 0);
});

test('群聊归类：原始 JSON 图片消息归一化为 image，转义 URL 还原', () => {
  const rawImageJson = '{"support_bot_tts":false,"user_id":"u2","_files":{"media":{"length":1234,"mime":"image\\/jpeg","remoteURL":"https:\\/\\/p3-imcloud-sign.byteimg.com\\/abc\\/img.jpg?x=1\\u0026y=2","preview_url":"https:\\/\\/example.test\\/p.jpg"}}}';
  const message = normalizeImMessage({ id: 'i9', text: rawImageJson, time: 1703 });
  assert.equal(message.type, 'image');
  assert.equal(message.imageUrl, 'https://p3-imcloud-sign.byteimg.com/abc/img.jpg?x=1&y=2');
  assert.ok(message.text.includes('图片'));
  assert.ok(!message.text.includes('{'));

  const direct = normalizeImMessage({
    id: 'i10',
    type: 'image',
    imageUrl: 'https:\\/\\/example.test\\/a.jpg',
    senderAvatar: '//example.test/u.png',
    time: 1704,
  });
  assert.equal(direct.imageUrl, 'https://example.test/a.jpg');
  assert.equal(direct.senderAvatar, 'https://example.test/u.png');
  assert.equal(cleanMediaUrl('https:\\/\\/example.test\\/p?a=1\\u0026b=2'), 'https://example.test/p?a=1&b=2');
  assert.equal(cleanMediaUrl('https://example.test/p?a=1&amp;b=2'), 'https://example.test/p?a=1&b=2');
});

test('群聊消息顺序：按时间升序稳定排序，同时间保持服务端顺序', () => {
  const ordered = orderImMessages([
    { id: 'b', time: 200 },
    { id: 'a', time: 100 },
    { id: 'c', time: 200 },
    { id: 'd', time: 200 },
  ]);
  assert.deepEqual(ordered.map((item) => item.id), ['a', 'b', 'c', 'd']);
  const sameTime = orderImMessages([
    { id: 'x', time: 0 },
    { id: 'y', time: 0 },
    { id: 'z', time: 0 },
  ]);
  assert.deepEqual(sameTime.map((item) => item.id), ['x', 'y', 'z']);
});

test('广场归一化：只保留 4 种卡片类型，过滤非法书条目与未知 cell', () => {
  assert.equal(normalizeFeedItem({ type: 'unknown', id: 'x' }), null);
  const post = normalizeFeedItem({
    type: 'post',
    id: 'p1',
    title: '标题',
    text: '正文',
    authorName: '作者',
    authorAvatar: 'ava',
    cover: 'cover',
    replyCount: '7',
    diggCount: 3,
    createTime: '1700',
    images: ['a', ''],
    schema: 'schema://post/1',
    forumId: 'f1',
  });
  assert.equal(post.replyCount, 7);
  assert.equal(post.createTime, 1700);
  assert.deepEqual(post.images, ['a']);
  assert.deepEqual(post.books, []);

  const feed = normalizePlazaFeed({
    sessionId: 's1',
    nextOffset: '20',
    hasMore: true,
    cells: [
      null,
      { name: '推荐', showType: 384, items: [{ type: 'unknown' }, { type: 'banner', id: 'b1', cover: 'https://example.test/b.jpg' }] },
      {
        name: '书单',
        showType: '385',
        items: [
          {
            type: 'booklist',
            id: 'bl1',
            title: '书单',
            books: [{ id: 'book1', title: '书', author: '作者', cover: 'c' }, { id: '', title: '' }, null],
          },
        ],
      },
    ],
  });
  assert.equal(feed.sessionId, 's1');
  assert.equal(feed.nextOffset, 20);
  assert.equal(feed.hasMore, true);
  assert.equal(feed.cells.length, 2);
  assert.equal(feed.cells[0].items.length, 1);
  assert.equal(feed.cells[1].showType, '385');
  assert.equal(feed.cells[1].items[0].books.length, 1);

  assert.deepEqual(normalizePlazaFeed(null), { sessionId: '', nextOffset: 0, hasMore: false, cells: [] });
});

test('帖子详情/评论归一化：post 缺失为 null，评论容错', () => {
  const empty = normalizePostDetail(null);
  assert.equal(empty.post, null);
  assert.deepEqual(empty.comments, { items: [], cursor: '', hasMore: false, total: 0 });

  const detail = normalizePostDetail({
    post: {
      type: 'post',
      id: 'p1',
      title: '标题',
      text: '正文',
      authorName: '作者',
      createTime: 1700,
      replyCount: 2,
      diggCount: 5,
      collectCount: 1,
      forumTitle: '论坛',
      forumId: 'f1',
      forumCover: 'fc',
      forumSchema: 'fs',
    },
    comments: {
      items: [null, { id: 'c1', text: '评论', authorName: '用户', time: 1701, likeCount: 2, replyCount: 0, images: [] }],
      cursor: 'cur',
      hasMore: true,
      total: 10,
    },
  });
  assert.equal(detail.post.collectCount, 1);
  assert.equal(detail.post.forumTitle, '论坛');
  assert.equal(detail.post.forumSchema, 'fs');
  assert.equal(detail.comments.items.length, 1);
  assert.equal(detail.comments.total, 10);
  assert.equal(detail.comments.cursor, 'cur');

  const comments = normalizeCommentList({ items: [{ id: 'c2', text: 'x' }] });
  assert.equal(comments.total, 1);
  assert.equal(comments.hasMore, false);
});

// ===== 参数构造 & WS 调用（假 caller） =====

test('参数构造：缺省字段不发送，默认值符合契约', () => {
  assert.deepEqual(messageCenterParams(), {});
  assert.deepEqual(messageCenterParams({ refresh: true }), { refresh: true });
  assert.deepEqual(messageListParams({ kind: 'topics' }), { kind: 'topics' });
  assert.deepEqual(messageListParams({ kind: 'likes', cursor: 'c1', count: 20, refresh: true }), {
    kind: 'likes', cursor: 'c1', count: 20, refresh: true,
  });
  assert.deepEqual(imGroupsParams({ limit: 20 }), { limit: 20 });
  assert.deepEqual(imGroupsParams(), {});
  assert.deepEqual(imMessagesParams({ conversationId: 'g1' }), { conversationId: 'g1', direction: 3, limit: 20 });
  assert.deepEqual(imMessagesParams({ conversationId: 'g1', direction: 1, limit: 30, cursor: 'p', conversationShortId: 's', conversationType: 2, anchorIndex: 5 }), {
    conversationId: 'g1', direction: 1, limit: 30, cursor: 'p', conversationShortId: 's', conversationType: 2, anchorIndex: 5,
  });
  assert.deepEqual(plazaFeedParams(), {});
  assert.deepEqual(plazaFeedParams({ refresh: true }), { refresh: true });
  assert.deepEqual(plazaMoreParams({ sessionId: 's1', nextOffset: 0, cellId: 'c', cellSubId: 'cs', limit: 10 }), {
    sessionId: 's1', nextOffset: 0, cellId: 'c', cellSubId: 'cs', limit: 10,
  });
  assert.deepEqual(plazaMoreParams({}), {});
  assert.deepEqual(postDetailParams({ postId: 'p1' }), { postId: 'p1' });
  assert.deepEqual(postCommentsParams({ postId: 'p1' }), { postId: 'p1' });
  assert.deepEqual(postCommentsParams({ postId: 'p1', cursor: 'c', count: 20 }), { postId: 'p1', cursor: 'c', count: 20 });
});

test('messageCenter / messageList 走 caller，返回归一化结果', async () => {
  const centerCall = makeCaller({ unread: { total: 2, group: 0, comments: 1, topics: 0, likes: 1, fans: 0, notifications: 0 } });
  const center = await messageCenter({ refresh: true }, centerCall.caller);
  assert.deepEqual(centerCall.calls, [{ method: 'messageCenter', params: { refresh: true } }]);
  assert.equal(center.unread.total, 2);

  const emptyListCall = makeCaller(null);
  const empty = await messageList({ kind: 'fans' }, emptyListCall.caller);
  assert.deepEqual(emptyListCall.calls, [{ method: 'messageList', params: { kind: 'fans' } }]);
  assert.equal(empty.items.length, 0);
  assert.equal(empty.hasMore, false);
  assert.equal(empty.total, 0);
});

test('messageList：透传 cursor/count/refresh 并保留响应字段', async () => {
  const { caller, calls } = makeCaller({
    items: [{ id: 'm1', kind: 'comments', senderName: '用户', text: '评论', time: 1700, unread: true }],
    cursor: 'next',
    hasMore: true,
    total: 21,
  });
  const page = await messageList({ kind: 'comments', cursor: 'c0', count: 20, refresh: true }, caller);
  assert.deepEqual(calls[0], {
    method: 'messageList',
    params: { kind: 'comments', cursor: 'c0', count: 20, refresh: true },
  });
  assert.equal(page.items.length, 1);
  assert.equal(page.cursor, 'next');
  assert.equal(page.hasMore, true);
  assert.equal(page.total, 21);
});

test('imGroups / imMessages 走 caller 并透传分页参数', async () => {
  const groupsCall = makeCaller({ groups: [{ id: 'g1', name: '群' }], cursor: 'gc', hasMore: true });
  const groups = await imGroups({ cursor: 'g0', limit: 20, refresh: true }, groupsCall.caller);
  assert.deepEqual(groupsCall.calls[0], { method: 'imGroups', params: { cursor: 'g0', limit: 20, refresh: true } });
  assert.equal(groups.groups[0].id, 'g1');
  assert.equal(groups.hasMore, true);

  const olderCall = makeCaller({ messages: [{ id: 'm1', type: 'text', text: 'hi', time: 1700 }], cursor: 'mc', hasMore: true });
  const older = await imMessages({ conversationId: 'g1', direction: 1, cursor: 'old', limit: 20 }, olderCall.caller);
  assert.deepEqual(olderCall.calls[0], {
    method: 'imMessages',
    params: { conversationId: 'g1', direction: 1, limit: 20, cursor: 'old' },
  });
  assert.equal(older.messages[0].text, 'hi');
  assert.equal(older.hasMore, true);

  const latestCall = makeCaller(null);
  const latest = await imMessages({ conversationId: 'g1' }, latestCall.caller);
  assert.deepEqual(latestCall.calls[0], {
    method: 'imMessages',
    params: { conversationId: 'g1', direction: 3, limit: 20 },
  });
  assert.deepEqual(latest.messages, []);
  assert.equal(latest.hasMore, false);
});

test('plazaFeed / plazaMore 走 caller，plazaMore 透传 sessionId 与 nextOffset（含 0）', async () => {
  const feedCall = makeCaller({
    sessionId: 's1',
    nextOffset: 20,
    hasMore: true,
    cells: [{ name: '推荐', showType: 384, items: [{ type: 'post', id: 'p1', title: '标题' }] }],
  });
  const feed = await plazaFeed({ refresh: true }, feedCall.caller);
  assert.deepEqual(feedCall.calls[0], { method: 'plazaFeed', params: { refresh: true } });
  assert.equal(feed.sessionId, 's1');
  assert.equal(feed.cells[0].items[0].id, 'p1');

  const moreCall = makeCaller({ sessionId: 's1', nextOffset: 0, hasMore: false, cells: [] });
  const more = await plazaMore({ sessionId: 's1', nextOffset: 0, cellId: 'cell', cellSubId: 'sub', limit: 10 }, moreCall.caller);
  assert.deepEqual(moreCall.calls[0], {
    method: 'plazaMore',
    params: { sessionId: 's1', nextOffset: 0, cellId: 'cell', cellSubId: 'sub', limit: 10 },
  });
  assert.equal(more.hasMore, false);
  assert.deepEqual(more.cells, []);

  const emptyMore = makeCaller(null);
  const moreEmpty = await plazaMore({ sessionId: 's1' }, emptyMore.caller);
  assert.deepEqual(emptyMore.calls[0], { method: 'plazaMore', params: { sessionId: 's1' } });
  assert.deepEqual(moreEmpty, { sessionId: '', nextOffset: 0, hasMore: false, cells: [] });
});

test('postDetail / postComments 走 caller 并归一化', async () => {
  const detailCall = makeCaller({
    post: { type: 'post', id: 'p1', title: '帖子', replyCount: 3, diggCount: 4, collectCount: 5, forumTitle: '论坛' },
    comments: { items: [{ id: 'c1', text: '评论' }], cursor: 'cc', hasMore: true, total: 2 },
  });
  const detail = await postDetail({ postId: 'p1' }, detailCall.caller);
  assert.deepEqual(detailCall.calls[0], { method: 'postDetail', params: { postId: 'p1' } });
  assert.equal(detail.post.title, '帖子');
  assert.equal(detail.post.collectCount, 5);
  assert.equal(detail.comments.cursor, 'cc');

  const commentsCall = makeCaller({ items: [{ id: 'c2', text: '更多' }], cursor: 'c2', hasMore: true, total: 2 });
  const comments = await postComments({ postId: 'p1', cursor: 'cc', count: 20 }, commentsCall.caller);
  assert.deepEqual(commentsCall.calls[0], {
    method: 'postComments',
    params: { postId: 'p1', cursor: 'cc', count: 20 },
  });
  assert.equal(comments.items[0].id, 'c2');
  assert.equal(comments.hasMore, true);

  const emptyDetailCall = makeCaller(null);
  const emptyDetail = await postDetail({ postId: 'missing' }, emptyDetailCall.caller);
  assert.equal(emptyDetail.post, null);
  assert.equal(emptyDetail.comments.items.length, 0);
});

// ===== 分页守卫 / 合并 =====

test('mergePagedData：hasMore 但 items 为空时停止加载，不会重复请求', () => {
  const previous = {
    items: [{ id: 'a' }],
    cursor: 'c1',
    hasMore: true,
    total: 5,
  };
  const emptyPage = { items: [], cursor: 'c2', hasMore: true, total: 5 };
  const merged = mergePagedData(previous, emptyPage, (item) => item.id);
  assert.deepEqual(merged.items, [{ id: 'a' }]);
  assert.equal(merged.hasMore, false);
  assert.equal(merged.cursor, 'c2');
  assert.equal(merged.total, 5);
  assert.equal(canLoadMoreItems(merged), false);
  // 旧对象不被修改
  assert.equal(previous.hasMore, true);

  const duplicatePage = { items: [{ id: 'a' }], cursor: 'c3', hasMore: true, total: 5 };
  const deduped = mergePagedData(previous, duplicatePage, (item) => item.id);
  assert.equal(deduped.hasMore, false);
  assert.equal(deduped.items.length, 1);
});

test('mergePagedData：正常追加去重、保留 cursor / total', () => {
  const previous = { items: [{ id: 'a' }], cursor: 'c1', hasMore: true, total: 0 };
  const incoming = {
    items: [{ id: 'a' }, { id: 'b' }, { id: 'c' }],
    cursor: 'c2',
    hasMore: true,
    total: 3,
  };
  const merged = mergePagedData(previous, incoming, (item) => item.id);
  assert.deepEqual(merged.items.map((item) => item.id), ['a', 'b', 'c']);
  assert.equal(merged.hasMore, true);
  assert.equal(merged.cursor, 'c2');
  assert.equal(merged.total, 3);
  assert.equal(canLoadMoreItems(merged), true);
  assert.equal(
    mergePagedData(previous, { items: [], cursor: '', hasMore: true, total: 0 }, (item) => item.id).cursor,
    'c1',
  );
  assert.equal(canLoadMoreItems({ items: [], hasMore: true }), false);
  assert.equal(canLoadMoreItems(null), false);
});

test('mergeOlderData：更早消息前置去重，空页/全重复强制停止', () => {
  const previous = { items: [{ id: 'm2' }, { id: 'm3' }], cursor: 'newer', hasMore: true, total: 2 };
  const incoming = { items: [{ id: 'm1' }, { id: 'm2' }, { id: 'm0' }], cursor: 'older', hasMore: true, total: 0 };
  const merged = mergeOlderData(previous, incoming, (item) => item.id);
  assert.deepEqual(merged.items.map((item) => item.id), ['m1', 'm0', 'm2', 'm3']);
  assert.equal(merged.hasMore, true);
  assert.equal(merged.cursor, 'older');

  const stalled = mergeOlderData(previous, { items: [], cursor: 'x', hasMore: true, total: 0 }, (item) => item.id);
  assert.equal(stalled.hasMore, false);
  assert.equal(stalled.items.length, 2);
  assert.equal(stalled.cursor, 'x');

  const repeated = mergeOlderData(previous, { items: [{ id: 'm3' }], hasMore: true }, (item) => item.id);
  assert.equal(repeated.hasMore, false);
});

// ===== 广场分页状态 =====

test('flattenPlazaItems / feedItemKey：展开 cells、丢弃无封面 banner', () => {
  const items = flattenPlazaItems([
    {
      name: '推荐',
      showType: 384,
      items: [
        { type: 'banner', id: 'b1', title: '', text: '', authorName: '', authorAvatar: '', cover: '', replyCount: 0, diggCount: 0, createTime: 0, images: [], books: [], schema: '', forumId: '' },
        { type: 'banner', id: 'b2', title: '', text: '', authorName: '', authorAvatar: '', cover: 'img', replyCount: 0, diggCount: 0, createTime: 0, images: [], books: [], schema: '', forumId: '' },
        { type: 'post', id: 'p1', title: '帖子', text: '', authorName: '', authorAvatar: '', cover: '', replyCount: 0, diggCount: 0, createTime: 0, images: [], books: [], schema: '', forumId: '' },
      ],
    },
    { name: '空', showType: '100', items: [] },
  ]);
  assert.deepEqual(items.map((item) => item.id), ['b2', 'p1']);
  assert.equal(feedItemKey(items[1]), 'post:p1');
  assert.equal(
    feedItemKey({ type: 'topic', id: '', title: '话题', text: '', authorName: '', authorAvatar: '', cover: '', replyCount: 0, diggCount: 0, createTime: 0, images: [], books: [], schema: '', forumId: '' }),
    'topic:话题',
  );
});

test('plazaStateFromFeed / appendPlazaPage：hasMore 且 items 非空才可继续，空页停止', () => {
  const post = (id) => ({ type: 'post', id, title: '', text: '', authorName: '', authorAvatar: '', cover: '', replyCount: 0, diggCount: 0, createTime: 0, images: [], books: [], schema: '', forumId: '' });
  const cell = (items) => ({ name: '推荐', showType: 384, items });

  const emptyFeed = plazaStateFromFeed({ sessionId: 's0', nextOffset: 0, hasMore: true, cells: [{ name: '推荐', showType: 384, items: [] }] });
  assert.equal(emptyFeed.hasMore, false);
  assert.equal(canLoadMorePlaza(emptyFeed), false);

  const feed = plazaStateFromFeed({
    sessionId: 's1',
    nextOffset: 20,
    hasMore: true,
    cells: [cell([post('p1'), post('p1'), post('p2')])],
  });
  assert.deepEqual(feed.items.map((item) => item.id), ['p1', 'p1', 'p2']);
  assert.equal(feed.hasMore, true);
  assert.equal(canLoadMorePlaza(feed), true);

  const next = appendPlazaPage(feed, {
    sessionId: '',
    nextOffset: 0,
    hasMore: true,
    cells: [cell([post('p2'), post('p3')])],
  });
  assert.deepEqual(next.items.map((item) => item.id), ['p1', 'p1', 'p2', 'p3']);
  assert.equal(next.sessionId, 's1');
  assert.equal(next.nextOffset, 20);
  assert.equal(next.hasMore, true);

  const emptyPage = appendPlazaPage(next, { sessionId: 's2', nextOffset: 40, hasMore: true, cells: [cell([])] });
  assert.equal(emptyPage.hasMore, false);
  assert.equal(canLoadMorePlaza(emptyPage), false);
  assert.equal(emptyPage.sessionId, 's2');
  assert.equal(emptyPage.nextOffset, 40);

  const duplicatePage = appendPlazaPage(next, { sessionId: 's3', nextOffset: 60, hasMore: true, cells: [cell([post('p3')])] });
  assert.equal(duplicatePage.hasMore, false);
  assert.equal(canLoadMorePlaza(duplicatePage), false);
  assert.equal(canLoadMorePlaza(null), false);
});

test('广场翻页：保留 cellId/cellSubId 供 plazaMore 续拉下一页', () => {
  const post = (id) => ({ type: 'post', id, title: '', text: '', authorName: '', authorAvatar: '', cover: '', replyCount: 0, diggCount: 0, createTime: 0, images: [], books: [], schema: '', forumId: '' });
  const feed = normalizePlazaFeed({
    sessionId: 's1',
    nextOffset: 12,
    hasMore: true,
    cells: [
      { name: '猜你喜欢', showType: '339', cellId: 'c1', cellSubId: '0', items: [post('p1')] },
      { name: 'banner', showType: '100', cellId: 'c-banner', items: [] },
    ],
  });
  assert.equal(feed.cells[0].cellId, 'c1');
  assert.equal(feed.cells[0].cellSubId, '0');
  const state = plazaStateFromFeed(feed);
  assert.equal(state.cellId, 'c1');
  assert.equal(state.cellSubId, '0');
  const next = appendPlazaPage(state, {
    sessionId: '',
    nextOffset: 24,
    hasMore: true,
    cells: [{ name: '猜你喜欢', showType: '339', cellId: 'c1', cellSubId: '0', items: [post('p2')] }],
  });
  assert.equal(next.cellId, 'c1');
  assert.equal(next.cellSubId, '0');
  assert.deepEqual(
    plazaMoreParams({ sessionId: state.sessionId, nextOffset: state.nextOffset, cellId: state.cellId, cellSubId: state.cellSubId }),
    { sessionId: 's1', nextOffset: 12, cellId: 'c1', cellSubId: '0' },
  );
});

test('filterPlazaItems：丢弃 banner、空书单/空占位话题，保留帖子与有书书单', () => {
  const base = {
    title: '', text: '', authorName: '', authorAvatar: '', cover: '',
    replyCount: 0, diggCount: 0, createTime: 0, images: [], books: [], schema: '', forumId: '',
  };
  const make = (overrides) => ({ ...base, ...overrides });
  const items = [
    make({ type: 'banner', id: 'b1', title: '活动', cover: 'https://example.test/b.jpg' }),
    make({ type: 'booklist', id: 'bl-empty', title: '书单', text: '暂无关联书籍' }),
    make({ type: 'booklist', id: 'bl-empty-with-cover', title: '书单', cover: 'https://example.test/c.jpg' }),
    make({
      type: 'booklist',
      id: 'bl-ok',
      title: '书单',
      books: [{ id: 'book1', title: '书', author: '作者', cover: '' }],
    }),
    make({ type: 'topic', id: 'tp-placeholder', title: '书单', text: '暂无关联书籍' }),
    make({ type: 'topic', id: 'tp-all-empty' }),
    make({ type: 'topic', id: 'tp-ok', title: '真实话题', text: '讨论内容' }),
    make({
      type: 'topic',
      id: 'tp-books',
      title: '有书话题',
      books: [{ id: 'book2', title: '书', author: '作者', cover: '' }],
    }),
    make({ type: 'post', id: 'p1', title: '帖子' }),
  ];
  assert.equal(isMeaningfulPlazaItem(items[0]), false);
  assert.deepEqual(
    filterPlazaItems(items).map((item) => item.id),
    ['bl-ok', 'tp-ok', 'tp-books', 'p1'],
  );
});

test('plazaStateFromFeed / appendPlazaPage：整页过滤为空时保留 hasMore 供自动续拉', () => {
  const base = {
    title: '', text: '', authorName: '', authorAvatar: '', cover: '',
    replyCount: 0, diggCount: 0, createTime: 0, images: [], books: [], schema: '', forumId: '',
  };
  const make = (overrides) => ({ ...base, ...overrides });
  const cell = (items) => ({ name: '推荐', showType: 384, items });
  const banner = make({ type: 'banner', id: 'b1', cover: 'https://example.test/b.jpg' });
  const emptyBooklist = make({ type: 'booklist', id: 'bl-empty', title: '书单', text: '暂无关联书籍' });

  const filteredPage = plazaStateFromFeed({
    sessionId: 's1',
    nextOffset: 20,
    hasMore: true,
    cells: [cell([banner, emptyBooklist])],
  });
  assert.equal(filteredPage.items.length, 0);
  assert.equal(filteredPage.hasMore, true);
  assert.equal(canLoadMorePlaza(filteredPage), false);

  const next = appendPlazaPage(filteredPage, {
    sessionId: '',
    nextOffset: 40,
    hasMore: true,
    cells: [cell([make({ type: 'post', id: 'p1', title: '帖子' }), banner])],
  });
  assert.deepEqual(next.items.map((item) => item.id), ['p1']);
  assert.equal(next.sessionId, 's1');
  assert.equal(next.nextOffset, 40);
  assert.equal(next.hasMore, true);
  assert.equal(canLoadMorePlaza(next), true);
});

test('plazaFeedCache：保存列表与滚动位置、5 分钟过期、清空', () => {
  const post = {
    type: 'post', id: 'p1', title: '帖子', text: '', authorName: '', authorAvatar: '', cover: '',
    replyCount: 0, diggCount: 0, createTime: 0, images: [], books: [], schema: '', forumId: '',
  };
  const state = { sessionId: 's1', nextOffset: 20, hasMore: true, items: [post] };
  clearPlazaFeedCache();
  assert.equal(readPlazaFeedCache(1000), null);

  writePlazaFeedCache(state, 240, 1000);
  const hit = readPlazaFeedCache(1000 + PLAZA_FEED_CACHE_TTL_MS);
  assert.ok(hit);
  assert.equal(hit.state.sessionId, 's1');
  assert.equal(hit.state.nextOffset, 20);
  assert.equal(hit.state.hasMore, true);
  assert.deepEqual(hit.state.items.map((item) => item.id), ['p1']);
  assert.equal(hit.scrollTop, 240);

  updatePlazaFeedCacheScroll(360);
  assert.equal(readPlazaFeedCache(2000).scrollTop, 360);
  assert.equal(readPlazaFeedCache(1000 + PLAZA_FEED_CACHE_TTL_MS + 1), null);
  assert.equal(readPlazaFeedCache(2000), null);

  writePlazaFeedCache(state, -5, 3000);
  assert.equal(readPlazaFeedCache(3000).scrollTop, 0);
  clearPlazaFeedCache();
  assert.equal(readPlazaFeedCache(3000), null);
});

// ===== 图片/表情辅助 =====

test('imMediaView：图片/贴纸返回媒体标记与兜底文案，无 url 用占位', () => {
  assert.equal(imMessagePlaceholder('image'), '[图片]');
  assert.equal(imMessagePlaceholder('sticker'), '[表情]');
  assert.equal(imMessagePlaceholder('text'), '');
  assert.equal(imMessagePlaceholder('unknown'), '');

  assert.deepEqual(
    imMediaView({ type: 'image', text: 'ignored', imageUrl: '  https://example.test/a.jpg  ' }),
    { isMedia: true, imageSrc: 'https://example.test/a.jpg', fallbackText: '[图片]' },
  );
  assert.deepEqual(
    imMediaView({ type: 'sticker', text: '', imageUrl: '' }),
    { isMedia: true, imageSrc: '', fallbackText: '[表情]' },
  );
  assert.deepEqual(
    imMediaView({ type: 'image', text: '', imageUrl: null }),
    { isMedia: true, imageSrc: '', fallbackText: '[图片]' },
  );
  assert.deepEqual(
    imMediaView({ type: 'text', text: '你好', imageUrl: 'https://example.test/ignored.jpg' }),
    { isMedia: false, imageSrc: '', fallbackText: '你好' },
  );
  assert.deepEqual(
    imMediaView({ type: 'system', text: '系统消息', imageUrl: '' }),
    { isMedia: false, imageSrc: '', fallbackText: '系统消息' },
  );
});

test('imMediaView：残留原始 JSON 的兜底不输出 { 原文，能提取图片/分享', () => {
  const rawShare = '{"user_id":"u1","content":[{"tp":8,"item_info":{"abstract":"简介","author":"作者","book_name":"书卡名","thumb_url":"https:\\/\\/example.test\\/c.jpg"}}]}';
  const shareView = imMediaView({ type: 'text', text: rawShare, imageUrl: '' });
  assert.equal(shareView.isMedia, false);
  assert.ok(shareView.fallbackText.includes('书卡名'));
  assert.ok(!shareView.fallbackText.includes('{'));
  assert.ok(!shareView.fallbackText.includes('item_info'));

  const rawImage = '{"user_id":"u2","_files":{"media":{"remoteURL":"https:\\/\\/example.test\\/img.jpg\\u0026x=1","preview_url":"https:\\/\\/example.test\\/p.jpg"}}}';
  const imageView = imMediaView({ type: 'text', text: rawImage, imageUrl: '' });
  assert.equal(imageView.isMedia, true);
  assert.equal(imageView.imageSrc, 'https://example.test/img.jpg&x=1');
  assert.ok(!imageView.fallbackText.includes('{'));

  const failedJson = imMediaView({ type: 'text', text: '{"broken":', imageUrl: '' });
  assert.equal(failedJson.isMedia, false);
  assert.ok(failedJson.fallbackText.length > 0);
  assert.ok(!failedJson.fallbackText.includes('{'));

  const unknownJson = imMediaView({ type: 'unknown', text: '{"foo":1}', imageUrl: '' });
  assert.ok(!unknownJson.fallbackText.includes('{'));

  const shareWithStructured = imMediaView({
    type: 'share',
    text: '',
    imageUrl: '',
    share: { title: '书名', bookName: '书名', abstract: '', author: '作者', bookId: '', coverUrl: '', url: '' },
  });
  assert.equal(shareWithStructured.isMedia, false);
  assert.ok(shareWithStructured.fallbackText.includes('书名'));
});

test('errorText：优先 Error.message 与字符串，空值回退默认文案', () => {
  assert.equal(errorText(new Error('群聊加载失败')), '群聊加载失败');
  assert.equal(errorText('  网络异常  '), '网络异常');
  assert.equal(errorText(null, '加载失败'), '加载失败');
  assert.equal(errorText('', '重试'), '重试');
  assert.equal(errorText({}, '加载失败'), '加载失败');
});

// ===== 书卡跳转 / 广场视觉辅助函数 =====

test('normalizeImShare：解析 itemId 与 chapterTitle（对象/嵌套/字符串/数字）', () => {
  const direct = normalizeImShare({
    book_name: '示例书',
    book_id: 'b1',
    item_id: 88,
    chapter_title: '第一章',
  });
  assert.ok(direct);
  assert.equal(direct.bookId, 'b1');
  assert.equal(direct.itemId, '88');
  assert.equal(direct.chapterTitle, '第一章');

  const nested = normalizeImShare({
    item_info: { bookName: '示例书', bookId: 'b2', chapterId: 'c2', chapterTitle: '第二章' },
  });
  assert.ok(nested);
  assert.equal(nested.itemId, 'c2');
  assert.equal(nested.chapterTitle, '第二章');

  const fromString = normalizeImShare('{"book_id":"b3","itemId":"c3"}');
  assert.ok(fromString);
  assert.equal(fromString.itemId, 'c3');
  assert.equal(fromString.chapterTitle, '');

  const missing = normalizeImShare({ bookName: '无章节' });
  assert.ok(missing);
  assert.equal(missing.itemId, '');
  assert.equal(missing.chapterTitle, '');
  assert.equal(normalizeImShare(''), null);
  assert.equal(normalizeImShare('{bad json'), null);
});

test('normalizeImMessage：原始 JSON 书卡提取 itemId/chapterTitle 且不露原文', () => {
  const raw = JSON.stringify({
    user_id: 'u1',
    content: [{
      tp: 8,
      item_info: {
        abstract: '匿名简介',
        author: '匿名作者',
        book_id: 'b1',
        item_id: 'c1',
        chapter_title: '第一章',
        book_name: '匿名书卡',
        thumb_url: 'https:\\/\\/example.test\\/c.jpg',
      },
    }],
  });
  const msg = normalizeImMessage({ type: 'text', text: raw, time: 100 });
  assert.ok(msg);
  assert.equal(msg.type, 'share');
  assert.ok(msg.share);
  assert.equal(msg.share.bookId, 'b1');
  assert.equal(msg.share.itemId, 'c1');
  assert.equal(msg.share.chapterTitle, '第一章');
  assert.ok(msg.text.includes('匿名书卡'));
  assert.ok(!msg.text.includes('{'));
});

test('shareTarget：章节直达 / 书详情 / 安全外链 / 空与危险协议', () => {
  assert.deepEqual(
    shareTarget({ bookId: 'b/1', itemId: 'c 1' }),
    { kind: 'reader', path: '/reader/b%2F1/c%201' },
  );
  assert.deepEqual(
    shareTarget({ bookId: 'b1' }),
    { kind: 'book', path: '/book/b1' },
  );
  assert.deepEqual(
    shareTarget({ url: 'https://example.test/share?x=1' }),
    { kind: 'external', url: 'https://example.test/share?x=1' },
  );
  assert.deepEqual(
    shareTarget({ url: 'http://example.test/share' }),
    { kind: 'external', url: 'http://example.test/share' },
  );
  // bookId 优先于 url；itemId 缺 bookId 时退回 url / null
  assert.deepEqual(shareTarget({ bookId: 'b1', url: 'https://example.test/x' }), { kind: 'book', path: '/book/b1' });
  assert.deepEqual(shareTarget({ itemId: 'c1', url: 'https://example.test/x' }), { kind: 'external', url: 'https://example.test/x' });
  assert.equal(shareTarget({ itemId: 'c1' }), null);
  assert.equal(shareTarget({ url: 'javascript:alert(1)' }), null);
  assert.equal(shareTarget({ url: 'JavaScript:alert(1)' }), null);
  assert.equal(shareTarget({ url: 'data:text/html,hi' }), null);
  assert.equal(shareTarget({ url: '//example.test/x' }), null);
  assert.equal(shareTarget({ url: 'not a url' }), null);
  assert.equal(shareTarget({}), null);
  assert.equal(shareTarget(null), null);
  assert.equal(shareTarget(undefined), null);
});

test('textCover / postStats：文字封面截断与只读统计归一化', () => {
  assert.equal(textCover('  标题  ', '正文'), '标题');
  assert.equal(textCover('', '第一行\n  第二行  '), '第一行 第二行');
  assert.equal(textCover('', ''), '');
  const long = textCover('这是一个很长的标题用于测试截断效果', '', 2, 5);
  assert.equal(long.length, 10);
  assert.ok(long.endsWith('…'));

  assert.deepEqual(postStats({ diggCount: 12, replyCount: 3 }), {
    diggCount: 12,
    replyCount: 3,
    collectCount: 0,
    hasEngagement: true,
  });
  assert.deepEqual(postStats({ diggCount: 0, replyCount: 0, collectCount: 2 }), {
    diggCount: 0,
    replyCount: 0,
    collectCount: 2,
    hasEngagement: true,
  });
  assert.deepEqual(postStats({ diggCount: -1, replyCount: 0 }), {
    diggCount: 0,
    replyCount: 0,
    collectCount: 0,
    hasEngagement: false,
  });
});

test('广场/详情 APP 风格源码冒烟：双列瀑布流、文字封面、全部评论与只读提示条', () => {
  const plaza = readSource('src/pages/Plaza/index.tsx');
  assert.ok(plaza.includes('pl-feed'));
  assert.ok(plaza.includes('pl-text-cover'));
  assert.ok(plaza.includes('textCover('));
  assert.ok(plaza.includes('postStats('));
  assert.ok(!plaza.includes('pl-banner-card'));
  assert.ok(!plaza.includes('pl-banners'));
  assert.ok(plaza.includes('readPlazaFeedCache('));
  assert.ok(plaza.includes('writePlazaFeedCache('));
  assert.ok(plaza.includes('fromPlaza: true'));
  assert.ok(plaza.includes("closest<HTMLElement>('.content')"));
  assert.ok(plaza.includes('pendingScrollRef'));
  assert.ok(plaza.includes('pl-group-badge'));
  assert.ok(plaza.includes('pl-post-engage'));

  const detail = readSource('src/pages/Plaza/PostDetail.tsx');
  assert.ok(detail.includes('pl-detail-card'));
  assert.ok(detail.includes('pl-forum-card'));
  assert.ok(detail.includes('全部评论'));
  assert.ok(detail.includes('pl-readonly-note'));
  assert.ok(detail.includes('当前仅支持浏览，暂不支持评论或点赞'));
  assert.ok(detail.includes('fromPlaza'));
  assert.ok(detail.includes("nav('/plaza')"));
  assert.ok(detail.includes('nav(-1)'));

  const css = readSource('src/styles/messages-plaza.css');
  assert.ok(css.includes('.pl-feed'));
  assert.ok(css.includes('column-count: 2'));
  assert.ok(css.includes('max-width: 720px'));
  assert.ok(css.includes('break-inside: avoid'));
  assert.ok(css.includes('.pl-text-cover'));
  assert.ok(css.includes('.pl-detail-card'));
  assert.ok(css.includes('.pl-readonly-note'));
  assert.ok(css.includes('.mp-chat-share-card.clickable'));
});

// ===== 页面/路由只读约束（源码级冒烟） =====

test('路由与导航接线：/messages 与 /plaza 子路由、Layout 入口与未读角标', () => {
  const app = readSource('src/App.tsx');
  for (const route of [
    'path="/messages"',
    'path="/messages/notifications"',
    'path="/messages/groups"',
    'path="/messages/groups/:conversationId"',
    'path="/plaza"',
    'path="/plaza/post/:postId"',
  ]) {
    assert.ok(app.includes(route), `App.tsx 应注册路由 ${route}`);
  }
  assert.ok(app.includes('to="/#plaza"'), '旧 /plaza 路由重定向到发现页广场区块');
  const layout = readSource('src/components/Layout/index.tsx');
  assert.ok(layout.includes("to: '/messages'"));
  assert.ok(!layout.includes("to: '/plaza'"), '侧栏已去掉 /plaza 单列入口，广场并入发现页');
  assert.ok(layout.includes('sidebar-item-badge'));
  assert.ok(layout.includes('messageCenter'));
  assert.ok(layout.includes('30000'));

  const main = readSource('src/main.tsx');
  assert.ok(main.includes("import './styles/messages-plaza.css'"));
});

test('只读约束：页面不渲染发送框，不直接调用写操作', () => {
  const files = [
    'src/pages/Messages/index.tsx',
    'src/pages/Messages/Notifications.tsx',
    'src/pages/Messages/Groups.tsx',
    'src/pages/Messages/GroupChat.tsx',
    'src/pages/Plaza/index.tsx',
    'src/pages/Plaza/PostDetail.tsx',
  ];
  for (const file of files) {
    const source = readSource(file);
    assert.ok(source.includes('当前仅支持浏览'), `${file} 应包含只读提示`);
    assert.ok(!/<textarea\b/i.test(source), `${file} 不应包含输入框`);
    assert.ok(!/<input\b/i.test(source), `${file} 不应包含输入控件`);
    if (file !== 'src/pages/Messages/GroupChat.tsx') {
      assert.ok(!/window\.open\s*\(/.test(source), `${file} 不应打开外链`);
    }
  }
  const groupChat = readSource('src/pages/Messages/GroupChat.tsx');
  assert.ok(groupChat.includes("window.open(target.url, '_blank', 'noopener,noreferrer')"));
  assert.ok(!groupChat.includes('window.open(share.url'));
  assert.ok(groupChat.includes('shareTarget(share)') || groupChat.includes('shareTarget('));
  assert.ok(groupChat.includes('当前仅支持浏览，暂不支持发送消息'));
  assert.ok(groupChat.includes('direction: 3'));
  assert.ok(groupChat.includes('direction: 1'));
  assert.ok(groupChat.includes('scrollTop'));
  assert.ok(groupChat.includes('scrollHeight'));
  assert.ok(groupChat.includes('mp-chat-share-card'));
  assert.ok(groupChat.includes('图片加载失败'));
  assert.ok(groupChat.includes("message.senderName || '群成员'"));
  const chatCss = readSource('src/styles/messages-plaza.css');
  assert.ok(chatCss.includes('.mp-page.mp-chat-page'));
  assert.ok(chatCss.includes('.mp-chat-list'));
  assert.ok(chatCss.includes('overflow-y: auto'));
  assert.ok(chatCss.includes('min-height: 0'));
  assert.ok(groupChat.includes('imGroups({ limit: 20 })'));
  assert.ok(!groupChat.includes('imGroups({ limit: 100 })'));
});