import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import {
  isHomeRankTabBoard,
  selectHomeAudioBoard,
} from '../src/utils/audioZone.ts';
import {
  HOT_REVIEW_PREVIEW_LIMIT,
  hotReviewPreviewItems,
  hotReviewTotalSuffix,
  reviewPreviewThumbnails,
  reviewStarCount,
} from '../src/utils/reviewPreview.ts';
import { plazaItemToCommunityCard } from '../src/utils/plazaPreview.ts';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => readFileSync(path.join(root, rel), 'utf8');

test('发现页听书榜：只取 audio_hot 一个榜单，未下发时返回 null 走真实空态', () => {
  const meta = { id: 'audio_hot', name: '听书榜', desc: '热度榜', group: 'audio' };
  assert.equal(selectHomeAudioBoard([{ id: 'audio', name: '听书推荐' }, meta]), meta);
  assert.equal(selectHomeAudioBoard([{ id: 'audio', name: '听书推荐' }]), null);
  assert.equal(selectHomeAudioBoard([]), null);
  assert.equal(selectHomeAudioBoard([null, undefined].filter(Boolean)), null);
});

test('发现页榜单 tab：放行听书榜 audio_hot，过滤 random/audio/audio_full_rank', () => {
  assert.equal(isHomeRankTabBoard('recommend'), true);
  assert.equal(isHomeRankTabBoard('drama'), true);
  assert.equal(isHomeRankTabBoard('random'), false);
  assert.equal(isHomeRankTabBoard('audio_hot'), true);
  assert.equal(isHomeRankTabBoard('audio'), false);
  assert.equal(isHomeRankTabBoard('audio_full_rank'), false);
  assert.equal(isHomeRankTabBoard(''), false);
});

test('热门书评预览纯函数：条数上限 3、星级归一化、40px 缩略图与总数小标', () => {
  assert.equal(HOT_REVIEW_PREVIEW_LIMIT, 3);
  assert.equal(reviewStarCount(4.6), 5);
  assert.equal(reviewStarCount(0), 0);
  assert.equal(reviewStarCount(9), 5);
  assert.equal(reviewStarCount(undefined), 0);
  assert.equal(reviewStarCount(Number.NaN), 0);

  const reviews = Array.from({ length: 6 }, (_, i) => ({
    id: `r${i}`,
    content: `第 ${i} 条书评`,
    images: ['', `https://example.com/${i}.jpg`],
    stars: 5,
  }));
  assert.deepEqual(hotReviewPreviewItems(reviews).map((r) => r.id), ['r0', 'r1', 'r2']);
  assert.deepEqual(hotReviewPreviewItems([], 3), []);
  assert.deepEqual(reviewPreviewThumbnails(reviews[0], 1), ['https://example.com/0.jpg']);
  assert.deepEqual(reviewPreviewThumbnails({ images: [] }, 1), []);
  assert.equal(hotReviewTotalSuffix(128), '（128）');
  assert.equal(hotReviewTotalSuffix(0), '');
  assert.equal(hotReviewTotalSuffix(null), '');

  const css = read('src/styles/discover.css');
  assert.ok(css.includes('.review-mini-content'));
  assert.ok(css.includes('white-space: nowrap'));
  assert.ok(css.includes('text-overflow: ellipsis'));
  assert.ok(css.includes('padding: 6px 2px'));
  assert.ok(css.includes('flex: 0 0 40px'));
});

test('广场映射社区卡片：复用社区广场版式且不丢书籍/统计字段', () => {
  const post = plazaItemToCommunityCard({
    type: 'post',
    id: 'p-1',
    title: '标题',
    text: '正文',
    authorName: '书友甲',
    authorAvatar: 'https://example.com/a.jpg',
    cover: 'https://example.com/c.jpg',
    replyCount: 3,
    diggCount: 8,
    createTime: 1700000000,
    images: ['https://example.com/1.jpg'],
    books: [],
    schema: '',
    forumId: 'f-1',
  });
  assert.equal(post.type, 'post');
  assert.equal(post.id, 'p-1');
  assert.equal(post.authorName, '书友甲');
  assert.equal(post.diggCount, 8);
  assert.equal(post.replyCount, 3);
  assert.equal(post.forumId, 'f-1');

  const topic = plazaItemToCommunityCard({
    type: 'booklist',
    id: 'b-1',
    title: '书单',
    text: '',
    authorName: '',
    authorAvatar: '',
    cover: '',
    replyCount: 0,
    diggCount: 1,
    createTime: 1,
    images: [],
    books: [{ id: 'book-1', title: '书一', author: '作者', cover: 'cov' }],
    schema: '',
    forumId: '',
  });
  assert.equal(topic.type, 'booklist');
  assert.deepEqual(topic.books[0], {
    id: 'book-1',
    title: '书一',
    author: '作者',
    cover: 'cov',
    score: 0,
    category: '',
    status: '',
    readCountText: '',
    abstract: '',
  });
});

test('v7.5.1 R2 源码接线：侧栏入口去重、左下去头像、旧路由重定向、听书榜与广场并入发现', () => {
  const layout = read('src/components/Layout/index.tsx');
  assert.ok(!layout.includes("to: '/audio'"), '侧栏不再有 /audio 听书入口');
  assert.ok(!layout.includes("to: '/downloads'"), '侧栏不再有 /downloads 下载入口');
  assert.ok(!layout.includes("to: '/plaza'"), '侧栏不再有 /plaza 入口');
  assert.equal((layout.match(/label: '社区广场'/g) || []).length, 1, '只保留一个「社区广场」入口');
  assert.ok(layout.includes('<DownloadTasks'), '左下下载面板保留');
  assert.ok(layout.includes('title="切换账号"'), '切换账号按钮带 tooltip');
  assert.ok(layout.includes('className="account-switch-icon"'));

  const accountStart = layout.indexOf('<div className="sidebar-account">');
  const toolsStart = layout.indexOf('<div className="sidebar-account-tools">', accountStart);
  assert.ok(accountStart >= 0 && toolsStart > accountStart);
  const accountSwitchArea = layout.slice(accountStart, toolsStart);
  assert.ok(!accountSwitchArea.includes('<Avatar'), '左下切换用户区域任何宽度都不显示头像');

  const app = read('src/App.tsx');
  assert.match(app, /path="\/audio"\s+element=\{<Navigate to="\/#audio" replace \/>\}/);
  assert.match(app, /path="\/plaza"\s+element=\{<Navigate to="\/#plaza" replace \/>\}/);
  assert.match(app, /path="\/downloads"/);

  const downloadsPanel = read('src/components/DownloadTasks/index.tsx');
  assert.ok(downloadsPanel.includes("nav('/downloads')"), '下载面板保留「打开下载页」跳转');

  const home = read('src/pages/Home/index.tsx');
  assert.ok(home.includes('<PlazaSection embedded compact />'), '广场收进榜单集合内容区并启用紧凑卡片');
  assert.ok(!home.includes('<AudioRankSection'), '首页不再渲染独立听书区块组件');
  assert.ok(!home.includes('<PlazaSection />'), '页面底部不再有独立广场块');
  assert.ok(!home.includes("data-rank-group=\"audio\""), '听书不再是一级分类 chip');
  assert.ok(home.includes("data-rank-group=\"plaza\""), '一级分类保留广场 chip');
  assert.ok(home.includes("active !== 'audio_hot' && !plazaOpen"), '听书榜/广场时隐藏换一批');
  assert.ok(!home.includes('rank-group-count'), '一级分类 chip 不再显示数字');
  assert.ok(home.includes('点击重试'), '榜单加载失败提供点击重试而非无限转圈');

  const audioSection = read('src/pages/Home/AudioRankSection.tsx');
  assert.ok(audioSection.includes('点击重试'));
  assert.ok(audioSection.includes("api.rankBoard('audio_hot', 0)"), '听书区块首屏直接拉 audio_hot 榜');
  assert.ok(audioSection.includes('mergeHomeAudioBooks'), '听书榜与听书频道合并为统一列表');
  assert.ok(!audioSection.includes('selectAudioBoards'), '听书榜区块不再拉听书推荐凑数');

  const detail = read('src/pages/BookDetail/index.tsx');
  assert.ok(detail.includes('展开全部书评'));
  assert.ok(detail.includes('review-mini-list'));
  assert.ok(!detail.includes('<ReviewCard'), '详情页预览不再渲染大卡片 ReviewCard');
  assert.ok(detail.includes('/reviews'));
});
