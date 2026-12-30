import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  communityCommentDetail,
  communityCommentDetailParams,
  communityCommentPath,
  communityPostDetailParams,
  communityTopicDetailParams,
  communityTopicFeedParams,
  communityTopicPath,
  buildTopicRichContent,
  hasVisibleRichHtml,
  normalizeCommunityCard,
  normalizeCommunitySearch,
  normalizeCommunityTopic,
  normalizeCommunityTopicFeed,
} from '../src/services/communityApi.ts';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');
const read = (rel) => readFileSync(path.join(root, rel), 'utf8');

test('Item134 评论 holder 卡：保留 type=post 兼容旧逻辑，但 kind=comment 且携带评论详情参数', () => {
  const card = normalizeCommunityCard({
    type: 'post',
    kind: 'comment',
    id: '7706472220546532158',
    groupId: '7705101091821830681',
    serviceId: 6,
    bookId: '11111',
    title: '书荒严重，啥都看不下去',
    text: '这本不错',
    authorName: '用户名3680200',
  });
  assert.equal(card.type, 'post');
  assert.equal(card.kind, 'comment');
  assert.equal(card.id, '7706472220546532158');
  assert.equal(card.groupId, '7705101091821830681');
  assert.equal(card.serviceId, 6);
  assert.equal(card.bookId, '11111');
  assert.equal(card.text, '这本不错');
});

test('Item134 评论卡点击路由：kind=comment + topicId/bookId/serviceId 透传，避免误走帖子详情', () => {
  const pathname = communityCommentPath({
    id: '7706472220546532158',
    groupId: '7705101091821830681',
    bookId: '11111',
    serviceId: 6,
  });
  assert.equal(
    pathname,
    '/community/post/7706472220546532158?kind=comment&topicId=7705101091821830681&bookId=11111&serviceId=6',
  );
  assert.deepEqual(communityCommentDetailParams({
    commentId: '7706472220546532158',
    groupId: '7705101091821830681',
    bookId: '11111',
    serviceId: '6',
  }), {
    commentId: '7706472220546532158',
    groupId: '7705101091821830681',
    bookId: '11111',
    serviceId: '6',
  });
  assert.deepEqual(communityCommentDetailParams({ commentId: 'c1' }), { commentId: 'c1' });
  // 普通帖子详情参数不受影响
  assert.deepEqual(communityPostDetailParams({ postId: 'p1' }), { postId: 'p1' });
});

test('Item134 搜索 ## 话题/标签卡：解析 kind=tag、tagName、topicType，与普通讨论话题区分', () => {
  const tagCard = normalizeCommunityCard({
    type: 'topic',
    topic_id: '7229843471819883063',
    title: '这有一些题都没说，比如男主的女装和孩子们幼儿园',
    tag_topic_id: '7229843471819883063',
    tag_topic_tag: '这有一些题都没说，比如男主的女装和孩子们幼儿园',
    topic_type: 16,
    comment_count: 0,
    card_tips: '0个帖子',
    cover: 'https://p6-novel.byteimg.com/origin/cover.jpeg',
  });
  const oldTopic = normalizeCommunityCard({
    type: 'topic',
    topic_id: '7705101091821830681',
    title: '书荒有什么好看的互推一下，我先来',
    topic_type: 9,
    comment_count: 276,
  });
  assert.equal(tagCard.type, 'topic');
  assert.equal(tagCard.kind, 'tag');
  assert.equal(tagCard.tagName, '这有一些题都没说，比如男主的女装和孩子们幼儿园');
  assert.equal(tagCard.topicType, 16);
  assert.equal(tagCard.discussCount, 0);
  assert.equal(oldTopic.kind, 'topic');
  assert.equal(oldTopic.tagName, '');

  // 后端已归一化的搜索结果为 items 数组，tag 卡的 kind 字段原样保留
  const res = normalizeCommunitySearch({
    query: '男主是个小孩子，穿女装',
    items: [{ ...tagCard }],
    hasMore: false,
    nextOffset: 0,
  });
  assert.equal(res.items.length, 1);
  assert.equal(res.items[0].kind, 'tag');
});

test('Item134 话题/标签详情与 feed 参数透传：普通调用保持原样，tag 调用带 hint', () => {
  assert.deepEqual(communityTopicDetailParams({ topicId: 't1' }), { topicId: 't1' });
  assert.deepEqual(communityTopicDetailParams({
    topicId: '7229843471819883063',
    kind: 'tag',
    tagName: '标签词',
    topicType: 16,
  }), {
    topicId: '7229843471819883063',
    kind: 'tag',
    tagName: '标签词',
    topicType: 16,
  });
  assert.deepEqual(communityTopicFeedParams({ topicId: 't1' }), { topicId: 't1' });
  assert.deepEqual(communityTopicFeedParams({ topicId: 't1', kind: 'tag', tagName: '标签词', topicType: 16 }), {
    topicId: 't1',
    kind: 'tag',
    tagName: '标签词',
    topicType: 16,
  });
  assert.equal(communityTopicPath('t1'), '/community/topic/t1');
});

test('Item134 话题详情归一化：kind/tagName 透传；空标签 related 相关话题单独保留', () => {
  const topic = normalizeCommunityTopic({
    topic_id: '7229843471819883063',
    title: '标签话题',
    tag_topic_tag: '标签话题',
    topic_type: 16,
    content: '{"materials":[],"skeleton":{"data":"","type":"html"}}',
    comment_count: 0,
  });
  assert.equal(topic.kind, 'tag');
  assert.equal(topic.topicType, 16);
  assert.equal(topic.tagName, '标签话题');
  assert.equal(topic.richContent.html, '');

  const feed = normalizeCommunityTopicFeed({
    items: [],
    has_more: false,
    total: 0,
    kind: 'tag',
    tagName: '标签话题',
    related: [{
      type: 'topic',
      kind: 'tag',
      id: 't2',
      title: '相关话题',
      tag_name: '相关话题',
      topic_type: 16,
      cover: 'https://p6-novel.byteimg.com/origin/cover.jpeg',
    }],
  }, '1');
  assert.equal(feed.items.length, 0);
  assert.equal(feed.kind, 'tag');
  assert.equal(feed.tagName, '标签话题');
  assert.equal(feed.related.length, 1);
  assert.equal(feed.related[0].id, 't2');
  assert.equal(feed.related[0].kind, 'tag');
});

test('Item134 空简介判定：空白富文本不渲染，真实文字或图片才渲染', () => {
  assert.equal(hasVisibleRichHtml(''), false);
  assert.equal(hasVisibleRichHtml('   \n\t '), false);
  assert.equal(hasVisibleRichHtml('<p><br /></p>'), false);
  assert.equal(hasVisibleRichHtml('<p>&nbsp; &nbsp;</p>'), false);
  assert.equal(hasVisibleRichHtml('<p><span></span></p>'), false);
  assert.equal(hasVisibleRichHtml('<p>真实的简介内容</p>'), true);
  assert.equal(hasVisibleRichHtml('<p>文字</p><p><br /></p>'), true);
  assert.equal(hasVisibleRichHtml('<p><img src="https://example.com/a.jpg" /></p>'), true);
});

test('Item134 渲染守卫：TopicDetail 空简介不渲染、评论按 kind 分流、空标签显示相关话题；PostDetail 预览走 imageSrc 且带 onError', () => {
  const topicDetail = read('src/pages/Community/TopicDetail.tsx');
  assert.match(topicDetail, /hasVisibleRichHtml/);
  assert.match(topicDetail, /\{showRichContent && \(/);
  assert.match(topicDetail, /item\.kind === 'comment'/);
  assert.match(topicDetail, /communityCommentPath\(/);
  assert.match(topicDetail, /feed\.related\.length > 0/);
  assert.match(topicDetail, /该标签下暂无帖子/);

  const postDetail = read('src/pages/Community/PostDetail.tsx');
  assert.match(postDetail, /src=\{previewUrl\}/);
  assert.match(postDetail, /imageSrc\(images\[safeIndex\]/);
  assert.match(postDetail, /onError=\{\(\) => setPreviewFailed\(true\)\}/);
  assert.match(postDetail, /detailKind === 'comment'/);
  assert.match(postDetail, /communityCommentDetail\(/);

  const css = read('src/styles/community.css');
  assert.match(css, /\.cm-rank-section \.cm-rank-book \.cm-rank-cover \{[\s\S]*height: auto;[\s\S]*aspect-ratio: 3 \/ 4;/);
  assert.match(css, /object-position: center top;/);
  assert.match(css, /\.cm-rank-section \.cm-rank-scroll \{[\s\S]*display: flex;[\s\S]*overflow-x: auto;/);
});

test('Item134 富文本简介图片：.heic 走 /heic-img 转码代理，不再裂图留空白框', () => {
  const heic = 'https://p3-reading-sign.fqnovelpic.com/tos-cn-i-1yzifmftcy/abc~tplv-s85hriknmn-jpeg-v1:300:0.heic?lk3s=afabcc2b&x-expires=1';
  const built = buildTopicRichContent('', {
    html: `<p><img src="${heic}" /></p>`,
    images: [],
  });
  assert.match(built.html, /src="\/heic-img\?url=/);
  assert.ok(!built.html.includes('src="https://p3-reading-sign.fqnovelpic.com'));
  assert.equal(hasVisibleRichHtml(built.html), true);
});
