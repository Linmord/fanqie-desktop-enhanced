import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  appendCommunityTopicSearchPage,
  communitySearchPath,
  communityTopicSearch,
  communityTopicSearchParams,
  hotSearchSearchPath,
  normalizeCommunityTopicSearch,
  normalizeHotSearchItem,
  parseHotSearchSchema,
} from '../src/services/communityApi.ts';
import {
  mergePagedData,
  normalizeFeedItem,
  normalizePostComment,
  postCommentAdd,
  postCommentAddParams,
  postCommentDelete,
  postCommentDeleteParams,
  postCommentLike,
  postCommentLikeParams,
  postCommentList,
  postCommentListParams,
  postCommentReplies,
  postCommentRepliesParams,
  postCommentReply,
  postCommentReplyParams,
  postLike,
  postLikeParams,
  userFollow,
  userFollowParams,
} from '../src/services/messagesApi.ts';
import {
  normalizeCircleFeed,
  circleFeedParams,
} from '../src/services/circlesApi.ts';
import {
  optimisticLikeToggle,
  resolveLikeToggle,
} from '../src/utils/interaction.ts';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');
const read = (rel) => readFileSync(path.join(root, rel), 'utf8');

const RAW_HOT_QUERY = '书荒.........荒....了....救.......救救我.....';

test('communityTopicSearch：query 原样透传（连续点号不 trim/不折叠），passback 翻页去重', async () => {
  assert.equal(RAW_HOT_QUERY.length, 37);
  assert.deepEqual(communityTopicSearchParams({ query: RAW_HOT_QUERY }), { query: RAW_HOT_QUERY });
  assert.deepEqual(
    communityTopicSearchParams({ query: RAW_HOT_QUERY, offset: 20, passback: 'pb-1' }),
    { query: RAW_HOT_QUERY, offset: 20, passback: 'pb-1' },
  );
  assert.deepEqual(communityTopicSearchParams({ query: '  ' }), { query: '  ' });

  const calls = [];
  const caller = async (method, params) => {
    calls.push([method, params]);
    return {
      query: params.query,
      items: [
        {
          type: 'community',
          id: 't-1',
          topicId: 't-1',
          title: '话题一',
          topicTitle: '话题一',
          highlightTitle: '书荒<em>荒</em>',
          highlightContent: '这里是<em>书荒</em>区',
          abstract: '这里是高级书荒区，新手误入',
          cover: 'https:\\/\\/img.example.test\\/topic.jpg',
          commentCount: 44049,
          visitCount: 386903486,
          withBookCount: 12,
          likedCount: 3,
          schema: 'dragon1967://topic?id=t-1',
        },
      ],
      total: 1,
      hasMore: true,
      nextOffset: 20,
      passback: 'pb-1',
    };
  };
  const page = await communityTopicSearch({ query: RAW_HOT_QUERY }, caller);
  assert.deepEqual(calls[0], ['communityTopicSearch', { query: RAW_HOT_QUERY }]);
  assert.equal(page.query, RAW_HOT_QUERY);
  assert.equal(page.items.length, 1);
  assert.equal(page.items[0].type, 'community');
  assert.equal(page.items[0].id, 't-1');
  assert.equal(page.items[0].topicId, 't-1');
  assert.equal(page.items[0].highlightTitle, '书荒<em>荒</em>');
  assert.equal(page.items[0].highlightContent, '这里是<em>书荒</em>区');
  assert.equal(page.items[0].cover, 'https://img.example.test/topic.jpg');
  assert.equal(page.items[0].commentCount, 44049);
  assert.equal(page.items[0].visitCount, 386903486);
  assert.equal(page.items[0].withBookCount, 12);
  assert.equal(page.items[0].likedCount, 3);
  assert.equal(page.passback, 'pb-1');
  assert.equal(page.hasMore, true);

  // 下一页去重合并：重复 t-1 + 新 t-2；cursor 前进
  const next = normalizeCommunityTopicSearch({
    items: [
      { type: 'community', id: 't-1', title: '话题一' },
      { type: 'community', id: 't-2', title: '话题二' },
    ],
    total: 2,
    hasMore: true,
    nextOffset: 40,
    passback: 'pb-2',
  }, RAW_HOT_QUERY);
  const merged = appendCommunityTopicSearchPage(page, next);
  assert.equal(merged.items.length, 2);
  assert.deepEqual(merged.items.map((item) => item.id), ['t-1', 't-2']);
  assert.equal(merged.hasMore, true);
  assert.equal(merged.passback, 'pb-2');
  assert.equal(merged.nextOffset, 40);
  assert.equal(merged.query, RAW_HOT_QUERY);

  // 空页 / 无游标前进时停止加载
  const stalled = normalizeCommunityTopicSearch({
    items: [{ type: 'community', id: 't-1', title: '话题一' }],
    hasMore: true,
    nextOffset: 20,
    passback: 'pb-1',
  }, RAW_HOT_QUERY);
  assert.equal(appendCommunityTopicSearchPage(page, stalled).hasMore, false);
});

test('热搜 query 原样：schema 解析、热搜项归一与搜索路径都不 trim/不截断', () => {
  const schema = `dragon1967://search?directQueryWord=${encodeURIComponent(RAW_HOT_QUERY)}&directTabType=4&search_source=rank_list`;
  const parsed = parseHotSearchSchema(schema);
  assert.equal(parsed.query, RAW_HOT_QUERY);

  const item = normalizeHotSearchItem({
    rank: 1,
    title: '书荒',
    query: RAW_HOT_QUERY,
    tabType: 4,
    searchSource: 'rank_list',
    source: 59,
  });
  assert.equal(item.query, RAW_HOT_QUERY);
  assert.equal(item.tabType, 4);

  assert.equal(
    hotSearchSearchPath(item),
    `/community/search?q=${encodeURIComponent(RAW_HOT_QUERY)}&searchSource=rank_list&tabType=4&source=59`,
  );
  assert.equal(
    communitySearchPath(RAW_HOT_QUERY),
    `/community/search?q=${encodeURIComponent(RAW_HOT_QUERY)}`,
  );
  // 仅纯空白视为空路径；非空白 query 原样保留
  assert.equal(communitySearchPath('  '), '/community/search');
});

test('r4 圈子 Feed 归一：保留 postId/topicId/author/likedCount/commentCount/forumBookId', () => {
  assert.deepEqual(
    circleFeedParams({ forumId: '7459684836924576574', sort: 'hot', limit: 20, cursor: 'c1' }),
    { forumId: '7459684836924576574', sort: 'hot', limit: 20, cursor: 'c1' },
  );
  const feed = normalizeCircleFeed({
    forum: { id: '7459684836924576574', name: '圈子一', avatar: 'https://img.example.test/avatar.png' },
    sort: 'hot',
    items: [
      {
        type: 'post',
        kind: 'post',
        id: '7531038549907505689',
        postId: '7531038549907505689',
        title: '帖子标题',
        text: '帖子正文',
        author: { userId: '4178594747919848', nickname: '作者甲', avatar: 'https://img.example.test/a.png' },
        authorId: '4178594747919848',
        authorName: '作者甲',
        authorAvatar: 'https://img.example.test/a.png',
        likedCount: 51,
        commentCount: 3,
        isLiked: true,
        forumId: '7459684836924576574',
        forumBookId: '7448581895861849112',
        images: ['https://img.example.test/1.jpg'],
      },
    ],
    cursor: 'next-cursor',
    hasMore: true,
  });
  assert.equal(feed.forum.id, '7459684836924576574');
  assert.equal(feed.forum.forumId, '7459684836924576574');
  assert.equal(feed.sort, 'hot');
  assert.equal(feed.items.length, 1);
  const item = feed.items[0];
  assert.equal(item.postId, '7531038549907505689');
  assert.equal(item.authorId, '4178594747919848');
  assert.equal(item.authorName, '作者甲');
  assert.equal(item.likedCount, 51);
  assert.equal(item.diggCount, 51);
  assert.equal(item.commentCount, 3);
  assert.equal(item.replyCount, 3);
  assert.equal(item.isLiked, true);
  assert.equal(item.forumBookId, '7448581895861849112');
  assert.equal(item.images.length, 1);
});

test('r4 帖子评论归一与分页合并：user/userId/replies/replyTo/likedCount', () => {
  const comment = normalizePostComment({
    id: 'c-1',
    commentId: 'c-1',
    userId: 'u-1',
    user: { userId: 'u-1', nickname: '皖溪', avatar: 'https://img.example.test/u.png' },
    text: '评论正文',
    likedCount: 21,
    isLiked: false,
    replyCount: 1,
    time: 1753546379,
    replies: [
      {
        id: 'r-1',
        userId: 'u-2',
        nickname: '回复者',
        text: '回复正文',
        replyTo: { commentId: 'c-1', replyId: 'r-1', userId: 'u-1', nickname: '皖溪' },
        likedCount: 2,
        isLiked: true,
      },
    ],
  });
  assert.equal(comment.id, 'c-1');
  assert.equal(comment.userId, 'u-1');
  assert.equal(comment.authorName, '皖溪');
  assert.equal(comment.likedCount, 21);
  assert.equal(comment.likeCount, 21);
  assert.equal(comment.isLiked, false);
  assert.equal(comment.replies.length, 1);
  assert.equal(comment.replies[0].userId, 'u-2');
  assert.equal(comment.replies[0].replyTo.commentId, 'c-1');
  assert.equal(comment.replies[0].isLiked, true);

  const page1 = { items: [comment], cursor: 'cur-1', hasMore: true, total: 2 };
  const page2 = {
    items: [comment, normalizePostComment({ id: 'c-2', text: '第二条', userId: 'u-3', nickname: '乙' })],
    cursor: 'cur-2',
    hasMore: false,
    total: 2,
  };
  const merged = mergePagedData(page1, page2, (item) => item.id);
  assert.deepEqual(merged.items.map((item) => item.id), ['c-1', 'c-2']);
  assert.equal(merged.hasMore, false);
  assert.equal(merged.cursor, 'cur-2');
});

test('r4 互动写接口：参数与方法正确，响应归一（含删除 isReply / 点赞 / 关注）', async () => {
  const calls = [];
  const caller = async (method, params) => {
    calls.push([method, params]);
    switch (method) {
      case 'postCommentList':
        return { items: [{ id: 'c-1', text: '评论', userId: 'u-1', nickname: '甲' }], cursor: 'cur-2', hasMore: true, total: 5 };
      case 'postCommentReplies':
        return { items: [{ id: 'r-1', text: '回复', userId: 'u-2', nickname: '乙' }], cursor: '', hasMore: false, total: 1 };
      case 'postCommentAdd':
        return {
          ok: true,
          commentId: 'c-new',
          comment: { id: 'c-new', text: '确实不错，码住看看', userId: 'u-me', user: { userId: 'u-me', nickname: '我' }, likedCount: 0, replyCount: 0 },
        };
      case 'postCommentReply':
        return {
          ok: true,
          commentId: 'c-1',
          replyId: 'r-new',
          reply: { id: 'r-new', text: '同感，码住看看', userId: 'u-me', replyTo: { commentId: 'c-1', userId: 'u-1', nickname: '甲' } },
        };
      case 'postCommentDelete':
        return { ok: true, deleted: true, commentId: params.commentId, isReply: params.isReply };
      case 'postLike':
        return { ok: true, liked: true, likeCount: 52 };
      case 'postCommentLike':
        return { ok: true, liked: false };
      case 'userFollow':
        return { ok: true, followed: true };
      default:
        return {};
    }
  };

  assert.deepEqual(postCommentListParams({ postId: 'p-1', bookId: 'b-1', cursor: 'cur-1', count: 20 }), {
    postId: 'p-1', bookId: 'b-1', cursor: 'cur-1', count: 20,
  });
  assert.deepEqual(postCommentRepliesParams({ postId: 'p-1', commentId: 'c-1', bookId: 'b-1', cursor: 'r-cur', count: 20 }), {
    postId: 'p-1', commentId: 'c-1', bookId: 'b-1', cursor: 'r-cur', count: 20,
  });
  assert.deepEqual(postCommentAddParams({ postId: 'p-1', bookId: 'b-1', text: '  你好  ' }), {
    postId: 'p-1', bookId: 'b-1', text: '  你好  ',
  });
  assert.deepEqual(postCommentReplyParams({ postId: 'p-1', commentId: 'c-1', userId: 'u-1', text: '回复', replyId: 'r-1', bookId: 'b-1' }), {
    postId: 'p-1', commentId: 'c-1', userId: 'u-1', text: '回复', replyId: 'r-1', bookId: 'b-1',
  });
  assert.deepEqual(postCommentDeleteParams({ commentId: 'c-1', isReply: true }), { commentId: 'c-1', isReply: true });
  assert.deepEqual(postLikeParams({ postId: 'p-1', like: true }), { postId: 'p-1', like: true });
  assert.deepEqual(postCommentLikeParams({ commentId: 'c-1', like: false }), { commentId: 'c-1', like: false });
  assert.deepEqual(userFollowParams({ userId: '4178594747919848', follow: true }), { userId: '4178594747919848', follow: true });

  const comments = await postCommentList({ postId: 'p-1', bookId: 'b-1', cursor: 'cur-1', count: 20 }, caller);
  assert.equal(comments.items[0].userId, 'u-1');
  assert.equal(comments.hasMore, true);

  const replies = await postCommentReplies({ postId: 'p-1', commentId: 'c-1', bookId: 'b-1', count: 20 }, caller);
  assert.equal(replies.items[0].id, 'r-1');
  assert.equal(replies.hasMore, false);

  const added = await postCommentAdd({ postId: 'p-1', bookId: 'b-1', text: '确实不错，码住看看' }, caller);
  assert.equal(added.ok, true);
  assert.equal(added.commentId, 'c-new');
  assert.equal(added.comment.authorName, '我');

  const replied = await postCommentReply({ postId: 'p-1', commentId: 'c-1', userId: 'u-1', text: '同感，码住看看' }, caller);
  assert.equal(replied.replyId, 'r-new');
  assert.equal(replied.commentId, 'c-1');
  assert.equal(replied.reply.replyTo.nickname, '甲');

  const deleted = await postCommentDelete({ commentId: 'c-new', isReply: false }, caller);
  assert.equal(deleted.deleted, true);
  assert.equal(deleted.commentId, 'c-new');
  assert.equal(deleted.isReply, false);

  const liked = await postLike({ postId: 'p-1', like: true }, caller);
  assert.deepEqual(liked, { liked: true, likeCount: 52 });

  const commentLiked = await postCommentLike({ commentId: 'c-1', like: false }, caller);
  assert.deepEqual(commentLiked, { liked: false });

  const followed = await userFollow({ userId: '4178594747919848', follow: true }, caller);
  assert.deepEqual(followed, { followed: true });

  assert.deepEqual(calls.map(([method]) => method), [
    'postCommentList',
    'postCommentReplies',
    'postCommentAdd',
    'postCommentReply',
    'postCommentDelete',
    'postLike',
    'postCommentLike',
    'userFollow',
  ]);
});

test('点赞乐观更新与回滚/校正：帖子与评论共用纯逻辑', () => {
  assert.deepEqual(optimisticLikeToggle({ liked: false, count: 5 }), { liked: true, count: 6 });
  assert.deepEqual(optimisticLikeToggle({ liked: true, count: 0 }), { liked: false, count: 0 });
  assert.deepEqual(
    resolveLikeToggle({ liked: false, count: 5 }, { liked: true, likeCount: 99 }),
    { liked: true, count: 99 },
  );
  assert.deepEqual(
    resolveLikeToggle({ liked: false, count: 5 }, { liked: true }),
    { liked: true, count: 6 },
  );
  assert.deepEqual(
    resolveLikeToggle({ liked: true, count: 6 }, { liked: false }),
    { liked: false, count: 5 },
  );
  // 状态未变化时计数不漂移
  assert.deepEqual(
    resolveLikeToggle({ liked: true, count: 6 }, { liked: true }),
    { liked: true, count: 6 },
  );
  assert.deepEqual(
    resolveLikeToggle({ liked: false, count: 0 }, { liked: false }),
    { liked: false, count: 0 },
  );

  // 页面确实按「先乐观更新，失败回滚」接线
  const post = read('src/pages/Community/PostDetail.tsx');
  assert.match(post, /optimisticLikeToggle/);
  assert.match(post, /resolveLikeToggle/);
  assert.match(post, /Number\(profile\.relationType\) >= 2/);
  assert.match(post, /setPostLiked\(previous\.liked\)/);
  assert.match(post, /setPostLikeCount\(previous\.count\)/);
  assert.match(post, /applyCommentLike\(id, previous\.liked, previous\.count\)/);
  assert.match(post, /postCommentAdd\(/);
  assert.match(post, /postCommentReply\(/);
  assert.match(post, /postCommentReplies\(/);
  assert.match(post, /postCommentLike\(/);
  assert.match(post, /userFollow\(/);
  assert.match(post, /encodeURIComponent\(uid\)/);
});

test('页面接线：社区搜索走 communityTopicSearch + 社区卡；书架圈子 feed 与更多页可用', () => {
  const search = read('src/pages/Community/CommunitySearch.tsx');
  assert.match(search, /communityTopicSearch\(/);
  assert.match(search, /search-tab-grid is-community/);
  assert.match(search, /SearchTabCard/);
  assert.match(search, /passback/);
  assert.ok(!search.includes('searchCommunity('));

  const circlesTab = read('src/pages/Bookshelf/CirclesTab.tsx');
  assert.match(circlesTab, /circleFeed\(/);
  assert.match(circlesTab, /shelf-circle-more-tile/);
  assert.match(circlesTab, /communityPostPath/);
  assert.match(circlesTab, /appendCircleFeedPage/);

  const circlePage = read('src/pages/Circles/Circle.tsx');
  assert.match(circlePage, /communityPostPath/);
  assert.match(circlePage, /communityTopicPath/);

  const circlesIndex = read('src/pages/Circles/index.tsx');
  assert.match(circlesIndex, /useState\('mine'\)/);
  assert.match(circlesIndex, /circleCardMeta/);
  assert.match(circlesIndex, /circlePath\(forumId\)/);
});
