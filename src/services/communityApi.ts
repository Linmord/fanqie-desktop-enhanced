/**
 * 社区广场（APP 书架推荐入口）只读数据层。
 *
 * - WS 调用统一走 ws.ts 的 call()，方法名与 fanqie-server 契约一致，支持注入 caller 单测；
 * - 归一化对缺失/异常字段宽容：字符串缺失→''，数字缺失→0，数组缺失→[]；
 * - 大整数 ID 一律保持字符串，避免 JS Number 精度丢失；
 * - 分页在 hasMore=true 但 cursor 不前进 / 空页 / 全是重复项时停止，避免死循环；
 * - 热搜榜与搜索框 cue 允许不可用/缺失：不伪造任何数据。
 */
import { call } from './ws.ts';
import { imageSrc } from '../utils/image.ts';
import {
  cleanMediaUrl,
  normalizeCommentList,
  type CommentListResult,
  type MessageCaller,
} from './messagesApi.ts';
import type { SearchTabItem } from '../types/index.ts';

type Raw = Record<string, unknown>;

function asRecord(value: unknown): Raw {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Raw) : {};
}

function toText(value: unknown): string {
  if (typeof value === 'string') return value;
  if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  return '';
}

function toNumber(value: unknown, fallback = 0): number {
  if (typeof value === 'number') return Number.isFinite(value) ? value : fallback;
  if (typeof value === 'string' && value.trim() !== '') {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : fallback;
  }
  return fallback;
}

function toCount(value: unknown, fallback = 0): number {
  const n = Math.floor(toNumber(value, fallback));
  return n > 0 ? n : 0;
}

function toBool(value: unknown): boolean {
  if (typeof value === 'boolean') return value;
  if (typeof value === 'number') return value !== 0;
  if (typeof value === 'string') {
    const text = value.trim().toLowerCase();
    return text === 'true' || text === '1' || text === 'yes';
  }
  return false;
}

function toRawList(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

function pickText(src: Raw, keys: string[]): string {
  for (const key of keys) {
    const value = toText(src[key]).trim();
    if (value) return value;
  }
  return '';
}

function pickAny(src: Raw, keys: string[]): unknown {
  for (const key of keys) {
    if (src[key] !== undefined && src[key] !== null) return src[key];
  }
  return undefined;
}

function toStringList(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const out: string[] = [];
  for (const entry of value) {
    const text = typeof entry === 'string' || typeof entry === 'number'
      ? toText(entry).trim()
      : pickText(asRecord(entry), ['name', 'title', 'text', 'url', 'imageUrl', 'image_url', 'src']);
    if (text) out.push(text);
  }
  return out;
}

// 上游话题卡默认封面（橙色 # 占位图）不是真实封面，不能当封面渲染；
// 遇到时视为无封面，让卡片回退到文字封面 / 书封。
const COMMUNITY_PLACEHOLDER_MEDIA_MARKERS = ['img_unlimited_topic_v1', 'img_unlimited_topic'];

export function isPlaceholderCommunityMedia(url: string): boolean {
  const lower = String(url || '').toLowerCase();
  return COMMUNITY_PLACEHOLDER_MEDIA_MARKERS.some((marker) => lower.includes(marker));
}

function cleanRealMedia(raw: unknown): string {
  const url = cleanMediaUrl(raw);
  if (!url || isPlaceholderCommunityMedia(url)) return '';
  return url;
}

function pickRealMediaUrl(src: Raw, keys: string[]): string {
  for (const key of keys) {
    const url = cleanRealMedia(src[key]);
    if (url) return url;
  }
  return '';
}

function toMediaList(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const out: string[] = [];
  for (const entry of value) {
    const raw = typeof entry === 'string' || typeof entry === 'number'
      ? toText(entry)
      : pickText(asRecord(entry), ['url', 'imageUrl', 'image_url', 'src', 'thumb', 'cover']);
    const url = cleanRealMedia(raw);
    if (url) out.push(url);
  }
  return out;
}

function normalizeTags(value: unknown): string[] {
  if (Array.isArray(value)) return toStringList(value);
  if (typeof value === 'string') {
    return value.split(/[,\s，]/).map((tag) => tag.trim()).filter(Boolean);
  }
  return [];
}

function nestedAuthor(src: Raw): Raw {
  const nested = pickAny(src, ['userInfo', 'user_info', 'author', 'authorInfo', 'author_info']);
  return asRecord(nested);
}

// ---- 展示格式化 / 空值过滤 ----

const ZERO_STAT_RE = /^0+(?:\.0+)?\s*(?:万|亿|人|次|热度|讨论|浏览|在读|阅读|读过)?$/i;

export function communityForumPath(forumId: string): string {
  return `/circle/${encodeURIComponent(String(forumId || '').trim())}`;
}

export function isZeroStatText(value: unknown): boolean {
  const text = toText(value).trim();
  return !text || ZERO_STAT_RE.test(text);
}

/** 统计数字缩写：1200 → 1200，31547 → 3.2万，120000000 → 1.2亿 */
export function formatCommunityCount(value: unknown): string {
  const n = toCount(value);
  if (n < 10000) return String(n);
  if (n < 100000000) {
    const w = n / 10000;
    const text = w >= 100 ? String(Math.round(w)) : String(Math.round(w * 10) / 10);
    return `${text.replace(/\.0$/, '')}万`;
  }
  const y = n / 100000000;
  const text = y >= 100 ? String(Math.round(y)) : String(Math.round(y * 10) / 10);
  return `${text.replace(/\.0$/, '')}亿`;
}

export function normalizeBookStatus(value: unknown): string {
  const text = toText(value).trim();
  if (!text || text === '0') return '';
  if (text === '1') return '连载中';
  if (text === '2') return '已完结';
  // 未确认含义的数字状态码宁可不展示，避免拼接出无意义数字
  if (/^\d+$/.test(text)) return '';
  return text;
}

export interface BookMetaParts {
  scoreText: string;
  category: string;
  status: string;
  readCountText: string;
}

function cleanBookMetaText(value: unknown): string {
  const text = toText(value).trim();
  if (isZeroStatText(text)) return '';
  return text.replace(/\s*[·・]\s*0+(?:\.0+)?\s*$/, '').trim();
}

/** 推书书卡用：把评分 / 分类 / 状态 / 在读文案里的 0 值与空值过滤掉 */
export function formatBookMeta(book: BookCard): BookMetaParts {
  const score = Number.isFinite(book.score) ? book.score : 0;
  return {
    scoreText: score > 0 ? score.toFixed(1) : '',
    category: cleanBookMetaText(book.category),
    status: cleanBookMetaText(normalizeBookStatus(book.status)),
    readCountText: cleanBookMetaText(book.readCountText),
  };
}

export interface HotSearchStatsDisplay {
  heatText: string;
  discussText: string;
  hasStats: boolean;
}

function cleanHeatText(value: unknown): string {
  const text = toText(value).trim();
  if (isZeroStatText(text)) return '';
  if (/^0+(?:\.0+)?\s*(?:万|亿)?\s*热度$/.test(text)) return '';
  return /热度/.test(text) ? text : `热度 ${text}`;
}

/** 热搜条目只展示非 0 的热度/讨论统计；上游缺失时二者都为空 */
export function formatHotSearchStats(
  item: Pick<HotSearchItem, 'heatValue' | 'discussCount'>,
): HotSearchStatsDisplay {
  const heatText = cleanHeatText(item.heatValue);
  const discussText = item.discussCount > 0 ? `${formatCommunityCount(item.discussCount)} 讨论` : '';
  return { heatText, discussText, hasStats: !!(heatText || discussText) };
}

// ---- 话题富文本：解析 + 白名单清洗 ----

const ALLOWED_RICH_TAGS = new Set([
  'div', 'span', 'p', 'br', 'strong', 'b', 'em', 'i', 'u', 's',
  'ul', 'ol', 'li', 'blockquote', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6',
]);
const DROP_WITH_CONTENT_TAGS = [
  'script', 'style', 'iframe', 'object', 'embed', 'noscript', 'template',
  'svg', 'math', 'form', 'textarea', 'select', 'button', 'canvas', 'audio', 'video',
];

function decodeBasicEntities(text: string): string {
  return text
    .replace(/&nbsp;/gi, ' ')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&amp;/gi, '&');
}

function escapeHtmlText(text: string): string {
  return decodeBasicEntities(text)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function escapeHtmlAttr(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function safeRichImageUrl(value: unknown): string {
  const url = toText(value).trim();
  if (!url || /[\u0000-\u001f"'<>]/.test(url)) return '';
  if (!/^https?:\/\//i.test(url) && !/^\/(?!\/)/.test(url)) return '';
  // 与缩略图/预览保持同一可靠地址（.heic 经 /heic-img 代理转码），避免富文本图片裂图后只剩空白简介框
  return imageSrc(url);
}

function attrValue(attrs: string, name: string): string {
  const re = new RegExp(`\\b${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i');
  const match = re.exec(attrs);
  if (!match) return '';
  return decodeBasicEntities(match[1] ?? match[2] ?? match[3] ?? '').trim();
}

function materialImageUrl(entry: unknown): string {
  if (typeof entry === 'string') return safeRichImageUrl(entry);
  const rec = asRecord(entry);
  const data = asRecord(rec.data ?? rec.data_json ?? rec.dataJson ?? rec);
  const candidates = [
    pickAny(data, ['web_url', 'webUrl', 'origin_url', 'originUrl', 'url', 'image_url', 'imageUrl', 'src', 'thumb']),
    pickAny(rec, ['web_url', 'webUrl', 'origin_url', 'originUrl', 'url', 'image_url', 'imageUrl', 'src']),
  ];
  for (const candidate of candidates) {
    const url = safeRichImageUrl(candidate);
    if (url) return url;
  }
  return '';
}

function renderRichImage(url: string, extraClass = ''): string {
  const cls = extraClass ? `cm-rich-img ${extraClass}` : 'cm-rich-img';
  return `<img class="${cls}" src="${escapeHtmlAttr(url)}" alt="" loading="lazy" referrerpolicy="no-referrer" />`;
}

/**
 * 白名单清洗话题富文本：
 * - 删除 script/style/iframe 等危险标签及其内容；
 * - 仅保留白名单排版标签且不保留任何属性（on* / style / javascript: 全部丢弃）；
 * - <search_link> 转成高亮 span；<cc_material_N> 替换为 materials[N] 图片；
 * - 其它未知标签只剥标签、保留安全文本。
 */
export function sanitizeTopicHtml(
  html: unknown,
  materialImages: string[] = [],
): { html: string; usedMaterials: number[] } {
  let input = toText(html);
  if (!input.trim()) return { html: '', usedMaterials: [] };
  input = input.replace(/<!--[\s\S]*?-->/g, '');
  for (const tag of DROP_WITH_CONTENT_TAGS) {
    input = input.replace(new RegExp(`<${tag}\\b[^>]*>[\\s\\S]*?<\\/${tag}\\s*>`, 'gi'), '');
    input = input.replace(new RegExp(`<${tag}\\b[^>]*\\/?>`, 'gi'), '');
    input = input.replace(new RegExp(`<\\/${tag}\\s*>`, 'gi'), '');
  }

  const used = new Set<number>();
  const out: string[] = [];
  const tagRe = /<\/?([a-zA-Z][a-zA-Z0-9_-]*)([^>]*)>/g;
  let last = 0;
  let match: RegExpExecArray | null;
  while ((match = tagRe.exec(input))) {
    out.push(escapeHtmlText(input.slice(last, match.index)));
    const raw = match[0];
    const tagName = match[1].toLowerCase();
    const attrs = match[2] || '';
    const closing = /^<\s*\//.test(raw);
    const materialMatch = /^cc_material_(\d+)$/.exec(tagName);
    if (materialMatch) {
      if (!closing) {
        const index = Number(materialMatch[1]);
        const url = materialImages[index];
        if (url) {
          used.add(index);
          out.push(renderRichImage(url));
        }
      }
    } else if (tagName === 'search_link' || tagName === 'search-link') {
      out.push(closing ? '</span>' : '<span class="cm-search-link">');
    } else if (tagName === 'img') {
      if (!closing) {
        const url = safeRichImageUrl(attrValue(attrs, 'src'));
        if (url) out.push(renderRichImage(url));
      }
    } else if (tagName === 'br') {
      if (!closing) out.push('<br />');
    } else if (ALLOWED_RICH_TAGS.has(tagName)) {
      if (tagName === 'br') {
        if (!closing) out.push('<br />');
      } else {
        out.push(closing ? `</${tagName}>` : `<${tagName}>`);
      }
    }
    last = tagRe.lastIndex;
  }
  out.push(escapeHtmlText(input.slice(last)));

  let result = out.join('');
  const unused: string[] = [];
  materialImages.forEach((url, index) => {
    if (url && !used.has(index)) unused.push(renderRichImage(url, 'cm-rich-img-extra'));
  });
  if (unused.length > 0) {
    result += `<div class="cm-rich-images">${unused.join('')}</div>`;
  }
  return { html: result, usedMaterials: [...used] };
}

/**
 * 解析 topic.content（JSON 字符串 / 对象 / 纯 HTML / 纯文本），或优先使用后端 richContent。
 * 空 skeleton + 空 materials、或无法识别的 JSON 不会回显原始 JSON。
 */
export function buildTopicRichContent(
  content: unknown,
  richContent?: unknown,
): TopicRichContent {
  const richSrc = asRecord(richContent);
  const richHtml = pickText(richSrc, ['html', 'content']);
  const richImages = toMediaList(pickAny(richSrc, ['images', 'imageList', 'image_list']))
    .map((url) => safeRichImageUrl(url))
    .filter(Boolean);
  if (richHtml || richImages.length > 0) {
    if (!richHtml) {
      return {
        html: `<div class="cm-rich-images">${richImages.map((url) => renderRichImage(url)).join('')}</div>`,
        images: richImages,
      };
    }
    const sanitized = sanitizeTopicHtml(richHtml, richImages);
    return { html: sanitized.html, images: richImages };
  }

  let parsed: unknown = content;
  if (typeof content === 'string') {
    const text = content.trim();
    if (!text) return { html: '', images: [] };
    if (text.startsWith('{') || text.startsWith('[')) {
      try {
        parsed = JSON.parse(text);
      } catch {
        // 看起来是 JSON 但解析失败：不回显原始 JSON
        return { html: '', images: [] };
      }
    } else if (/<[a-zA-Z][^>]*>/.test(text)) {
      const sanitized = sanitizeTopicHtml(text);
      return { html: sanitized.html, images: [] };
    } else {
      return { html: escapeHtmlText(text).replace(/\n/g, '<br />'), images: [] };
    }
  }
  if (parsed === null || parsed === undefined) return { html: '', images: [] };
  if (typeof parsed !== 'object') {
    const text = toText(parsed);
    return text.trim() ? { html: escapeHtmlText(text).replace(/\n/g, '<br />'), images: [] } : { html: '', images: [] };
  }

  const src = asRecord(parsed);
  const materials = toRawList(pickAny(src, ['materials', 'material_list', 'materialList']));
  const materialImages = materials.map(materialImageUrl);
  const images = materialImages.filter(Boolean);
  const skeleton = asRecord(pickAny(src, ['skeleton', 'skeletonData', 'skeleton_data']));
  const skeletonHtml = pickText(skeleton, ['data', 'html']) || pickText(src, ['html']);
  if (!skeletonHtml.trim()) {
    if (images.length > 0) {
      return {
        html: `<div class="cm-rich-images">${images.map((url) => renderRichImage(url)).join('')}</div>`,
        images,
      };
    }
    return { html: '', images: [] };
  }
  const sanitized = sanitizeTopicHtml(skeletonHtml, materialImages);
  return { html: sanitized.html, images };
}

// ---- 类型 ----

export type CommunityTabKey = 'common' | 'topic' | 'talk' | 'creation';
export type CommunityCardType = 'post' | 'booklist' | 'topic' | 'forum';

export interface CommunityTab {
  tab: CommunityTabKey;
  title: string;
  tabType: string;
}

export interface BookCard {
  id: string;
  title: string;
  author: string;
  cover: string;
  score: number;
  category: string;
  status: string;
  readCountText: string;
  abstract: string;
}

export interface HotTopic {
  topicId: string;
  title: string;
  heatText: string;
  commentCount: number;
  label: string;
  url: string;
  books: BookCard[];
}

export interface CommunityFeedCursor {
  offset: number;
  sessionId: string;
  cellId: string;
  cellSubId: string;
  versionTag: string;
  algoType: string;
  bookstoreId: string;
}

export interface CommunityCard {
  type: CommunityCardType;
  id: string;
  postType: string;
  title: string;
  text: string;
  authorName: string;
  authorAvatar: string;
  /** 作者 userId（r2 后端曝光，用于跳转 /user/:userId） */
  authorId: string;
  userId: string;
  cover: string;
  images: string[];
  replyCount: number;
  diggCount: number;
  collectCount: number;
  postCount: number;
  discussCount: number;
  time: number;
  tags: string[];
  books: BookCard[];
  forumId: string;
  forumTitle: string;
  schema: string;
  url: string;
  /** 真实详情类型：post/comment/topic/tag/forum/booklist；comment 必须走评论详情 RPC */
  kind: string;
  topicType: number;
  tagName: string;
  groupId: string;
  serviceId: number;
  bookId: string;
}

export interface CommunityHotSearchEntry {
  title: string;
  subtitle: string;
  available?: boolean;
}

export interface CommunityFeedResult {
  tab: CommunityTabKey;
  tabType: string;
  tabs: CommunityTab[];
  hotTopics: HotTopic[];
  hotSearch: CommunityHotSearchEntry;
  items: CommunityCard[];
  cursor: CommunityFeedCursor;
  hasMore: boolean;
}

export interface CommunityForum {
  id: string;
  title: string;
  avatar: string;
  cover: string;
  viewCount: number;
  joinCount: number;
  discussionCount: number;
  updatedAt: number;
}

export interface CommunityTopicRef {
  id: string;
  title: string;
  commentCount: number;
}

export interface CommunityPost {
  id: string;
  title: string;
  text: string;
  pureContent: string;
  postType: string;
  authorName: string;
  authorAvatar: string;
  /** 作者 userId（r2 后端曝光） */
  authorId: string;
  userId: string;
  time: number;
  replyCount: number;
  diggCount: number;
  /** r4 互动字段 */
  likedCount: number;
  likeCount: number;
  isLiked: boolean;
  liked: boolean;
  collectCount: number;
  forwardCount: number;
  images: string[];
  books: BookCard[];
  forum: CommunityForum | null;
  topic: CommunityTopicRef | null;
  tags: string[];
  forumBookId: string;
  groupId: string;
  relativeId: string;
  relativeType: string;
  serviceId: string;
  sourceType: string;
}

export interface CommunityPostDetailResult {
  post: CommunityPost | null;
  comments: CommentListResult;
}

export interface CommunityHighlightTag {
  tagId: string;
  tagName: string;
  totalCount: number;
}

export interface TopicRichContent {
  html: string;
  images: string[];
}

export interface CommunityTopic {
  id: string;
  title: string;
  content: string;
  richContent: TopicRichContent;
  cover: string;
  commentCount: number;
  diggCount: number;
  postCount: number;
  forum: CommunityForum | null;
  tags: string[];
  highlightTags: CommunityHighlightTag[];
  kind: string;
  topicType: number;
  tagName: string;
}

export interface CommunityTopicCursor {
  offset: number;
  sessionId: string;
}

export interface CommunityTopicFeedResult {
  items: CommunityCard[];
  cursor: CommunityTopicCursor;
  hasMore: boolean;
  total: number;
  activeTagId: string;
  /** 标签话题上游 0 帖时返回的真实相关话题（与帖子列表分开渲染） */
  related: CommunityCard[];
  kind: string;
  tagName: string;
}

export interface CommunityRankBooks {
  show: boolean;
  books: BookCard[];
}

export interface CommunityTopicDetailResult {
  topic: CommunityTopic | null;
  rankBooks: CommunityRankBooks;
  feed: CommunityTopicFeedResult;
}

export interface HotSearchItem {
  rank: number;
  title: string;
  description: string;
  heatValue: string;
  discussCount: number;
  isOfficial: boolean;
  isHot: boolean;
  label: string;
  schema: string;
  /** r2 后端从 schema 解析出的社区热搜搜索上下文 */
  query: string;
  tabType: number;
  searchSource: string;
  source: number;
  topicId: string;
}

export interface CommunitySearchResult {
  query: string;
  items: CommunityCard[];
  hasMore: boolean;
  nextOffset: number;
  total: number;
  message: string;
  source?: string;
  searchSource?: string;
  tabType?: number;
}

export interface CommunityHotSearchResult {
  available: boolean;
  kind: string;
  items: HotSearchItem[];
  updateDate: string;
  message: string;
}

export interface CommunityTopicSearchResult {
  query: string;
  items: SearchTabItem[];
  hasMore: boolean;
  nextOffset: number;
  passback: string;
  total: number;
  searchId: string;
  source: string;
  message: string;
}

export interface CommunitySearchCueResult {
  cues: string[];
  rotateIntervalMs: number;
}

export const COMMUNITY_TAB_KEYS: CommunityTabKey[] = ['common', 'topic', 'talk', 'creation'];

export const DEFAULT_COMMUNITY_TABS: CommunityTab[] = [
  { tab: 'common', title: '综合', tabType: '' },
  { tab: 'topic', title: '书荒', tabType: '' },
  { tab: 'talk', title: '讨论', tabType: '' },
  { tab: 'creation', title: '创作', tabType: '' },
];

export const DEFAULT_TOPIC_TAGS: CommunityHighlightTag[] = [
  { tagId: '1', tagName: '全部', totalCount: 0 },
  { tagId: '2', tagName: '最新', totalCount: 0 },
];

const TAB_TYPE_BY_KEY: Record<CommunityTabKey, string> = {
  common: '40',
  topic: '41',
  talk: '42',
  creation: '43',
};

/** tab 值归一化：兼容 common/topic/talk/creation、40~43 数值与未知值（回退 common） */
export function normalizeTabKey(value: unknown): CommunityTabKey {
  const text = toText(value).trim().toLowerCase();
  if ((COMMUNITY_TAB_KEYS as string[]).includes(text)) return text as CommunityTabKey;
  if (text === '40') return 'common';
  if (text === '41') return 'topic';
  if (text === '42') return 'talk';
  if (text === '43') return 'creation';
  return 'common';
}

// ---- 基础归一化 ----

export function normalizeBookCard(raw: unknown): BookCard | null {
  const src = asRecord(raw);
  if (Object.keys(src).length === 0) return null;
  const id = pickText(src, ['id', 'bookId', 'book_id', 'bookID']);
  const title = pickText(src, ['title', 'bookName', 'book_name', 'name']);
  const author = pickText(src, ['author', 'authorName', 'author_name']);
  if (!id && !title) return null;
  return {
    id,
    title,
    author,
    cover: cleanMediaUrl(pickAny(src, [
      'cover', 'thumb', 'thumb_url', 'thumbUrl', 'coverUrl', 'cover_url',
      'avatar_url', 'imageUrl', 'image_url',
    ])),
    score: toNumber(pickAny(src, ['score', 'rank_score', 'rankScore']), 0),
    category: pickText(src, ['category', 'complete_category', 'completeCategory', 'categoryName']),
    status: normalizeBookStatus(pickAny(src, ['status', 'creation_status', 'creationStatus', 'tomato_book_status', 'tomatoBookStatus'])),
    readCountText: pickText(src, [
      'readCountText', 'readCountSubText', 'readCountShortSubText',
      'read_cnt_short_sub_text', 'read_cnt_sub_text', 'read_cnt_fallback_text', 'read_cnt_v2',
    ]),
    abstract: pickText(src, ['abstract', 'bookAbstractV2', 'book_abstract_v2', 'description', 'intro']),
  };
}

function normalizeBooks(value: unknown): BookCard[] {
  return toRawList(value)
    .map(normalizeBookCard)
    .filter((book): book is BookCard => !!book);
}

export function normalizeCommunityForum(raw: unknown): CommunityForum | null {
  const src = asRecord(raw);
  if (Object.keys(src).length === 0) return null;
  const id = pickText(src, ['id', 'forumId', 'forum_id']);
  const title = pickText(src, ['title', 'name', 'forumName', 'forum_name']);
  const cover = cleanMediaUrl(pickAny(src, ['cover', 'forumCover', 'forum_cover', 'avatar']));
  if (!id && !title && !cover) return null;
  return {
    id,
    title,
    avatar: cleanMediaUrl(pickAny(src, ['avatar', 'forumAvatar', 'forum_avatar', 'icon'])) || cover,
    cover,
    viewCount: toCount(pickAny(src, ['viewCount', 'view_count', 'showPv', 'show_pv', 'readUv', 'read_uv'])),
    joinCount: toCount(pickAny(src, ['joinCount', 'join_count', 'memberCount', 'member_count'])),
    discussionCount: toCount(pickAny(src, [
      'discussionCount', 'discussion_count', 'commentCount', 'comment_count', 'replyCount', 'reply_count',
    ])),
    updatedAt: toCount(pickAny(src, ['updatedAt', 'updated_at', 'lastUpdateTime', 'last_update_time'])),
  };
}

export function normalizeCommunityTopicRef(raw: unknown): CommunityTopicRef | null {
  const src = asRecord(raw);
  if (Object.keys(src).length === 0) return null;
  const id = pickText(src, ['id', 'topicId', 'topic_id']);
  const title = pickText(src, ['title', 'name', 'topicTitle', 'topic_title']);
  if (!id && !title) return null;
  return {
    id,
    title,
    commentCount: toCount(pickAny(src, ['commentCount', 'comment_count', 'discussCount', 'discuss_count'])),
  };
}

export function normalizeHighlightTag(raw: unknown): CommunityHighlightTag | null {
  const src = asRecord(raw);
  if (Object.keys(src).length === 0) return null;
  const tagId = pickText(src, ['tagId', 'tag_id', 'id']);
  const tagName = pickText(src, ['tagName', 'tag_name', 'name', 'title']);
  if (!tagId && !tagName) return null;
  return {
    tagId,
    tagName,
    totalCount: toCount(pickAny(src, ['totalCount', 'total_count', 'count'])),
  };
}

function normalizeCardType(value: unknown): CommunityCardType {
  const text = toText(value).trim().toLowerCase();
  if (text === 'booklist' || text === 'book_list' || text === 'bookgroup' || text === 'book_group' || text === '643') {
    return 'booklist';
  }
  if (text === 'topic' || text === 'hottopic' || text === 'hot_topic' || text === '642') {
    return 'topic';
  }
  if (text === 'forum' || text === 'circle' || text === 'forumcard' || text === 'forum_card' || text === '645') {
    return 'forum';
  }
  return 'post';
}

/** 社区卡片 text/desc 清洗：隐藏空的 topic JSON（{"materials":[],"skeleton":{"data":"","type":"html"}} 等），不展示原始 JSON */
export function cleanCommunityText(value: unknown): string {
  const text = toText(value).trim();
  if (!text) return '';
  const compact = text.replace(/\s+/g, '');
  if (compact.startsWith('{"materials"') || compact.startsWith('{"skeleton"')) {
    try {
      const parsed = JSON.parse(text) as Record<string, unknown>;
      if (parsed && typeof parsed === 'object') {
        const materials = Array.isArray(parsed.materials) ? parsed.materials : [];
        const skeleton = parsed.skeleton;
        const data = skeleton && typeof skeleton === 'object'
          ? toText((skeleton as Record<string, unknown>).data).trim()
          : '';
        // 结构化话题内容不直接作为卡片摘要展示；空 skeleton / 空 materials 一律隐藏
        if (!materials.length && !data) return '';
        return '';
      }
    } catch {
      return '';
    }
    return '';
  }
  return text;
}

export function normalizeCommunityCard(raw: unknown): CommunityCard | null {
  const src = asRecord(raw);
  if (Object.keys(src).length === 0) return null;
  const type = normalizeCardType(pickAny(src, ['type', 'cardType', 'card_type']));
  const books = normalizeBooks(pickAny(src, ['books', 'bookList', 'book_list', 'bookCards', 'book_cards', 'book_card']));
  const author = nestedAuthor(src);
  const id = pickText(src, [
    'id', 'postId', 'post_id', 'booklistId', 'booklist_id', 'bookGroupId', 'book_group_id',
    'topicId', 'topic_id', 'forumId', 'forum_id',
  ]);
  const forumTitle = pickText(src, ['forumTitle', 'forum_title', 'forumName', 'forum_name']);
  const title = pickText(src, ['title', 'name', 'booklistName', 'booklist_name', 'topicTitle', 'topic_title'])
    || (type === 'forum' ? forumTitle : '');
  const text = cleanCommunityText(pickText(src, ['text', 'abstract', 'summary', 'content', 'desc', 'description']));
  const cover = pickRealMediaUrl(src, [
    'cover', 'coverUrl', 'cover_url',
    'rectangle_cover_url', 'rectangleCoverUrl', 'topicCover', 'topic_cover', 'image', 'thumb',
  ]);
  const images = toMediaList(pickAny(src, ['images', 'imageList', 'image_list', 'pictures']));
  // 最终防线：过滤只有 id / 计数的空壳卡片，不把空白占位渲染成卡片。
  // post 至少要标题/正文/封面/图片/书卡之一；booklist / topic 还要求真实内容。
  const hasContent = !!(title || text || cover || images.length > 0 || books.length > 0);
  if (!id && !hasContent) return null;
  if (!hasContent) return null;
  if (type === 'booklist' && !title && !text && !cover && books.length === 0) return null;
  const topicType = toCount(pickAny(src, ['topicType', 'topic_type']));
  const tagName = pickText(src, ['tagName', 'tag_name', 'tag_topic_tag', 'tagTopicTag']);
  const explicitKind = pickText(src, ['kind', 'detailType', 'detail_type']);
  const kind = explicitKind || (type === 'topic' ? ((topicType === 16 || tagName) ? 'tag' : 'topic') : type);
  const authorId = pickText(src, ['authorId', 'author_id', 'userId', 'user_id'])
    || pickText(author, ['userId', 'user_id', 'id']);
  return {
    type,
    id,
    kind,
    authorId,
    userId: authorId,
    topicType,
    tagName,
    groupId: pickText(src, ['groupId', 'group_id', 'topicId', 'topic_id']),
    serviceId: toCount(pickAny(src, ['serviceId', 'service_id'])),
    bookId: pickText(src, ['bookId', 'book_id']),
    postType: pickText(src, ['postType', 'post_type']),
    title,
    text,
    authorName: pickText(src, ['authorName', 'author_name']) || pickText(author, ['nickname', 'nickName', 'name', 'userName', 'user_name']),
    authorAvatar: cleanMediaUrl(pickText(src, ['authorAvatar', 'author_avatar']) || pickText(author, ['avatar', 'avatarUrl', 'avatar_url', 'thumb'])),
    cover,
    images,
    replyCount: toCount(pickAny(src, ['replyCount', 'reply_count', 'commentCount', 'comment_count'])),
    diggCount: toCount(pickAny(src, ['diggCount', 'digg_count', 'likeCount', 'like_count'])),
    collectCount: toCount(pickAny(src, ['collectCount', 'collect_count', 'favoriteCount', 'favorite_count'])),
    postCount: toCount(pickAny(src, ['postCount', 'post_count', 'topicPostCount', 'topic_post_count'])),
    discussCount: toCount(pickAny(src, ['discussCount', 'discuss_count', 'commentCount', 'comment_count'])),
    time: toCount(pickAny(src, ['time', 'createTime', 'create_time', 'publishTime', 'publish_time'])),
    tags: normalizeTags(pickAny(src, ['tags', 'topicTags', 'topic_tags'])),
    books,
    forumId: pickText(src, ['forumId', 'forum_id']) || (type === 'forum' ? id : ''),
    forumTitle,
    schema: pickText(src, ['schema']),
    url: pickText(src, ['url', 'cellUrl', 'cell_url', 'jumpUrl', 'jump_url']),
  };
}

export function normalizeHotTopic(raw: unknown): HotTopic | null {
  const src = asRecord(raw);
  if (Object.keys(src).length === 0) return null;
  const desc = asRecord(src.topicDesc ?? src.topic_desc ?? src.topic);
  const topicId = pickText(src, ['topicId', 'topic_id', 'id']) || pickText(desc, ['topicId', 'topic_id', 'id']);
  const title = pickText(src, ['title', 'name']) || pickText(desc, ['title', 'name']);
  if (!topicId && !title) return null;
  return {
    topicId,
    title,
    heatText: pickText(src, ['heatText', 'heat_text', 'heatValue', 'heat_value'])
      || pickText(desc, ['heatText', 'heat_text']),
    commentCount: toCount(pickAny(src, ['commentCount', 'comment_count', 'discussCount', 'discuss_count']))
      || toCount(pickAny(desc, ['commentCount', 'comment_count'])),
    label: pickText(src, ['label', 'labelText', 'label_text', 'labelName']),
    url: pickText(src, ['url', 'jumpUrl', 'jump_url', 'schema']),
    books: normalizeBooks(pickAny(src, ['books', 'bookRankList', 'book_rank_list'])),
  };
}

export function normalizeCommunityTab(raw: unknown): CommunityTab | null {
  if (typeof raw === 'string') {
    const key = normalizeTabKey(raw);
    const title = (DEFAULT_COMMUNITY_TABS.find((tab) => tab.tab === key) || DEFAULT_COMMUNITY_TABS[0]).title;
    return { tab: key, title, tabType: '' };
  }
  const src = asRecord(raw);
  if (Object.keys(src).length === 0) return null;
  const tabType = toText(pickAny(src, ['tabType', 'tab_type', 'type']));
  const tabRaw = pickAny(src, ['tab', 'key', 'id']);
  const tab = tabRaw !== undefined ? normalizeTabKey(tabRaw) : normalizeTabKey(tabType);
  const title = pickText(src, ['title', 'name', 'label']) || (DEFAULT_COMMUNITY_TABS.find((t) => t.tab === tab) || DEFAULT_COMMUNITY_TABS[0]).title;
  return { tab, title, tabType: tabType || TAB_TYPE_BY_KEY[tab] };
}

export function normalizeCommunityFeedCursor(raw: unknown): CommunityFeedCursor {
  if (typeof raw === 'number' || typeof raw === 'string') {
    const num = toNumber(raw, 0);
    return {
      offset: num > 0 ? Math.floor(num) : 0,
      sessionId: '',
      cellId: '',
      cellSubId: '',
      versionTag: '',
      algoType: '',
      bookstoreId: '',
    };
  }
  const src = asRecord(raw);
  return {
    offset: toCount(pickAny(src, ['offset', 'nextOffset', 'next_offset'])),
    sessionId: pickText(src, ['sessionId', 'session_id']),
    cellId: pickText(src, ['cellId', 'cell_id']),
    cellSubId: pickText(src, ['cellSubId', 'cell_sub_id']),
    versionTag: pickText(src, ['versionTag', 'version_tag']),
    algoType: pickText(src, ['algoType', 'algo_type']),
    bookstoreId: pickText(src, ['bookstoreId', 'bookstore_id']),
  };
}

export function feedCursorHasSignal(cursor: CommunityFeedCursor): boolean {
  return cursor.offset > 0
    || cursor.sessionId !== ''
    || cursor.cellId !== ''
    || cursor.cellSubId !== ''
    || cursor.versionTag !== ''
    || cursor.bookstoreId !== '';
}

export function sameFeedCursor(a: CommunityFeedCursor, b: CommunityFeedCursor): boolean {
  return a.offset === b.offset
    && a.sessionId === b.sessionId
    && a.cellId === b.cellId
    && a.cellSubId === b.cellSubId
    && a.versionTag === b.versionTag
    && a.algoType === b.algoType
    && a.bookstoreId === b.bookstoreId;
}

export function normalizeHotSearchEntry(raw: unknown): CommunityHotSearchEntry {
  const fallback: CommunityHotSearchEntry = { title: '社区热搜榜', subtitle: '看看书友都在搜什么' };
  if (typeof raw === 'boolean') return { ...fallback, available: raw };
  if (typeof raw === 'string' && raw.trim()) return { ...fallback, title: raw.trim() };
  const src = asRecord(raw);
  if (Object.keys(src).length === 0) return fallback;
  const title = pickText(src, ['title', 'name']) || fallback.title;
  const subtitle = pickText(src, ['subtitle', 'subTitle', 'sub_title', 'desc', 'description']) || fallback.subtitle;
  const availableRaw = pickAny(src, ['available', 'enabled', 'show']);
  return {
    title,
    subtitle,
    ...(availableRaw !== undefined ? { available: toBool(availableRaw) } : {}),
  };
}

export function normalizeCommunityFeed(raw: unknown, requestedTab: CommunityTabKey = 'common'): CommunityFeedResult {
  const src0 = asRecord(raw);
  const hotSearch = normalizeHotSearchEntry(pickAny(src0, ['hotSearch', 'hot_search', 'hotSearchEntry', 'hot_search_entry']));
  return normalizeCommunityFeedCore(raw, requestedTab, hotSearch);
}

function normalizeCommunityFeedCore(raw: unknown, requestedTab: CommunityTabKey, hotSearch: CommunityHotSearchEntry): CommunityFeedResult {
  const src = asRecord(raw);
  const rawTabs = toRawList(src.tabs)
    .map(normalizeCommunityTab)
    .filter((tab): tab is CommunityTab => !!tab);
  const seenTabs = new Set<CommunityTabKey>();
  const tabs: CommunityTab[] = [];
  for (const tab of rawTabs) {
    if (seenTabs.has(tab.tab)) continue;
    seenTabs.add(tab.tab);
    tabs.push(tab);
  }
  const finalTabs = tabs.length > 0 ? tabs : DEFAULT_COMMUNITY_TABS.map((tab) => ({ ...tab }));
  const tabRaw = pickAny(src, ['tab', 'tabKey', 'tab_key']);
  const tab = tabRaw !== undefined ? normalizeTabKey(tabRaw) : requestedTab;
  const tabType = toText(pickAny(src, ['tabType', 'tab_type']))
    || (finalTabs.find((entry) => entry.tab === tab)?.tabType ?? '');
  const hotTopics = toRawList(pickAny(src, ['hotTopics', 'hot_topics']))
    .map(normalizeHotTopic)
    .filter((topic): topic is HotTopic => !!topic);
  const items = toRawList(src.items)
    .map(normalizeCommunityCard)
    .filter((item): item is CommunityCard => !!item);
  const cursor = normalizeCommunityFeedCursor(pickAny(src, ['cursor']));
  return {
    tab,
    tabType,
    tabs: finalTabs,
    hotTopics,
    hotSearch,
    items,
    cursor,
    hasMore: toBool(src.hasMore) && items.length > 0 && feedCursorHasSignal(cursor),
  };
}

function cardKey(card: CommunityCard): string {
  return `${card.type}:${card.id || card.title || card.time}`;
}

export function appendCommunityFeedPage(
  previous: CommunityFeedResult,
  next: CommunityFeedResult,
): CommunityFeedResult {
  const seen = new Set(previous.items.map(cardKey));
  const appended: CommunityCard[] = [];
  for (const item of next.items) {
    const key = cardKey(item);
    if (key && seen.has(key)) continue;
    if (key) seen.add(key);
    appended.push(item);
  }
  const cursorAdvanced = !sameFeedCursor(previous.cursor, next.cursor);
  return {
    tab: previous.tab,
    tabType: next.tabType || previous.tabType,
    tabs: next.tabs.length > 0 && next.tabs !== DEFAULT_COMMUNITY_TABS ? next.tabs : previous.tabs,
    hotTopics: next.hotTopics.length > 0 ? next.hotTopics : previous.hotTopics,
    hotSearch: next.hotSearch || previous.hotSearch,
    items: [...previous.items, ...appended],
    cursor: feedCursorHasSignal(next.cursor) ? next.cursor : previous.cursor,
    hasMore:
      next.hasMore
      && next.items.length > 0
      && appended.length > 0
      && cursorAdvanced,
  };
}

export function normalizeCommunityPost(raw: unknown): CommunityPost | null {
  const src = asRecord(raw);
  if (Object.keys(src).length === 0) return null;
  const id = pickText(src, ['id', 'postId', 'post_id']);
  const title = pickText(src, ['title', 'postTitle', 'post_title']);
  const text = pickText(src, ['text', 'content', 'postAbstract', 'post_abstract']);
  const pureContent = pickText(src, ['pureContent', 'pure_content']);
  const images = toMediaList(pickAny(src, ['images', 'imageList', 'image_list', 'pictures']));
  const books = normalizeBooks(pickAny(src, ['books', 'bookCard', 'book_card', 'bookCards', 'book_cards', 'book_card_list']));
  const forum = normalizeCommunityForum(pickAny(src, ['forum', 'forumInfo', 'forum_info']));
  let topic = normalizeCommunityTopicRef(pickAny(src, ['topic', 'topicInfo', 'topic_info']));
  if (!topic) {
    const topicId = pickText(src, ['topicId', 'topic_id']);
    if (topicId) {
      topic = {
        id: topicId,
        title: pickText(src, ['topicTitle', 'topic_title']),
        commentCount: 0,
      };
    }
  }
  const author = nestedAuthor(src);
  if (!id && !title && !text && !pureContent && images.length === 0 && books.length === 0) {
    return null;
  }
  const postAuthorId = pickText(src, ['authorId', 'author_id', 'userId', 'user_id'])
    || pickText(author, ['userId', 'user_id', 'id']);
  return {
    id,
    title,
    text,
    pureContent,
    postType: pickText(src, ['postType', 'post_type']),
    authorName: pickText(src, ['authorName', 'author_name']) || pickText(author, ['nickname', 'nickName', 'name', 'userName', 'user_name']),
    authorAvatar: cleanMediaUrl(pickText(src, ['authorAvatar', 'author_avatar']) || pickText(author, ['avatar', 'avatarUrl', 'avatar_url', 'thumb'])),
    authorId: postAuthorId,
    userId: postAuthorId,
    time: toCount(pickAny(src, ['time', 'createTime', 'create_time', 'publishTime', 'publish_time'])),
    replyCount: toCount(pickAny(src, ['replyCount', 'reply_count', 'commentCount', 'comment_count'])),
    diggCount: toCount(pickAny(src, ['diggCount', 'digg_count', 'likeCount', 'like_count', 'likedCount', 'liked_count'])),
    likedCount: toCount(pickAny(src, ['likedCount', 'liked_count', 'likeCount', 'like_count', 'diggCount', 'digg_count'])),
    likeCount: toCount(pickAny(src, ['likeCount', 'like_count', 'likedCount', 'liked_count', 'diggCount', 'digg_count'])),
    isLiked: toBool(pickAny(src, ['isLiked', 'is_liked', 'liked'])),
    liked: toBool(pickAny(src, ['liked', 'isLiked', 'is_liked'])),
    collectCount: toCount(pickAny(src, ['collectCount', 'collect_count', 'favoriteCount', 'favorite_count'])),
    forwardCount: toCount(pickAny(src, ['forwardCount', 'forward_count', 'shareCount', 'share_count'])),
    images,
    books,
    forum,
    topic,
    tags: normalizeTags(pickAny(src, ['tags', 'topicTags', 'topic_tags'])),
    forumBookId: pickText(src, ['forumBookId', 'forum_book_id', 'bookId', 'book_id']),
    groupId: pickText(src, ['groupId', 'group_id']),
    relativeId: pickText(src, ['relativeId', 'relative_id']),
    relativeType: pickText(src, ['relativeType', 'relative_type']),
    serviceId: pickText(src, ['serviceId', 'service_id']),
    sourceType: pickText(src, ['sourceType', 'source_type']),
  };
}

export function normalizeCommunityPostDetail(raw: unknown): CommunityPostDetailResult {
  const src = asRecord(raw);
  const post = normalizeCommunityPost(src.post);
  return {
    post,
    comments: normalizeCommentList(src.comments),
  };
}

export function normalizeCommunityTopic(raw: unknown): CommunityTopic | null {
  const src = asRecord(raw);
  if (Object.keys(src).length === 0) return null;
  const id = pickText(src, ['id', 'topicId', 'topic_id']);
  const title = pickText(src, ['title', 'name']);
  const content = pickText(src, ['content', 'pureContent', 'pure_content']);
  const cover = pickRealMediaUrl(src, [
    'cover', 'coverUrl', 'cover_url', 'rectangle_cover_url', 'rectangleCoverUrl', 'topicCover', 'topic_cover',
  ]);
  if (!id && !title && !content && !cover) return null;
  const highlightTags = toRawList(pickAny(src, ['highlightTags', 'highlight_tags']))
    .map(normalizeHighlightTag)
    .filter((tag): tag is CommunityHighlightTag => !!tag);
  const richContent = buildTopicRichContent(content, pickAny(src, ['richContent', 'rich_content']));
  return {
    id,
    title,
    content,
    richContent,
    cover,
    commentCount: toCount(pickAny(src, ['commentCount', 'comment_count'])),
    diggCount: toCount(pickAny(src, ['diggCount', 'digg_count'])),
    postCount: toCount(pickAny(src, ['postCount', 'post_count'])),
    forum: normalizeCommunityForum(pickAny(src, ['forum', 'forumInfo', 'forum_info'])),
    tags: normalizeTags(pickAny(src, ['tags', 'topicTags', 'topic_tags'])),
    highlightTags,
    kind: pickText(src, ['kind', 'detailType', 'detail_type']) || (toCount(pickAny(src, ['topicType', 'topic_type'])) === 16 ? 'tag' : 'topic'),
    topicType: toCount(pickAny(src, ['topicType', 'topic_type'])),
    tagName: pickText(src, ['tagName', 'tag_name', 'tag_topic_tag']),
  };
}

export function normalizeCommunityTopicCursor(raw: unknown): CommunityTopicCursor {
  if (typeof raw === 'number' || typeof raw === 'string') {
    return { offset: toCount(raw), sessionId: '' };
  }
  const src = asRecord(raw);
  return {
    offset: toCount(pickAny(src, ['offset', 'nextOffset', 'next_offset'])),
    sessionId: pickText(src, ['sessionId', 'session_id']),
  };
}

function topicFeedKey(card: CommunityCard): string {
  return `${card.type}:${card.id || card.title || card.time}`;
}

function sameTopicCursor(a: CommunityTopicCursor, b: CommunityTopicCursor): boolean {
  return a.offset === b.offset && a.sessionId === b.sessionId;
}

export function normalizeCommunityTopicFeed(raw: unknown, fallbackTagId = '1'): CommunityTopicFeedResult {
  const src = asRecord(raw);
  const items = toRawList(src.items)
    .map(normalizeCommunityCard)
    .filter((item): item is CommunityCard => !!item);
  const cursor = normalizeCommunityTopicCursor(pickAny(src, ['cursor']));
  const activeTagId = pickText(src, ['activeTagId', 'active_tag_id']) || fallbackTagId;
  const related = toRawList(src.related)
    .map(normalizeCommunityCard)
    .filter((item): item is CommunityCard => !!item);
  return {
    items,
    cursor,
    hasMore: toBool(src.hasMore) && items.length > 0 && (cursor.offset > 0 || cursor.sessionId !== ''),
    total: toCount(src.total),
    activeTagId,
    related,
    kind: pickText(src, ['kind']),
    tagName: pickText(src, ['tagName', 'tag_name']),
  };
}

export function appendCommunityTopicFeedPage(
  previous: CommunityTopicFeedResult,
  next: CommunityTopicFeedResult,
): CommunityTopicFeedResult {
  const seen = new Set(previous.items.map(topicFeedKey));
  const appended: CommunityCard[] = [];
  for (const item of next.items) {
    const key = topicFeedKey(item);
    if (key && seen.has(key)) continue;
    if (key) seen.add(key);
    appended.push(item);
  }
  const cursorAdvanced = !sameTopicCursor(previous.cursor, next.cursor);
  return {
    items: [...previous.items, ...appended],
    cursor: cursorAdvanced ? next.cursor : previous.cursor,
    hasMore:
      next.hasMore
      && next.items.length > 0
      && appended.length > 0
      && cursorAdvanced,
    total: next.total || previous.total,
    activeTagId: next.activeTagId || previous.activeTagId,
    related: next.related.length > 0 ? next.related : previous.related,
    kind: next.kind || previous.kind,
    tagName: next.tagName || previous.tagName,
  };
}

export function normalizeCommunityTopicDetail(raw: unknown): CommunityTopicDetailResult {
  const src = asRecord(raw);
  const topic = normalizeCommunityTopic(src.topic);
  const rankSrc = asRecord(pickAny(src, ['rankBooks', 'rank_books']));
  const books = normalizeBooks(pickAny(rankSrc, ['books', 'bookList', 'book_list']));
  const showRaw = pickAny(rankSrc, ['show', 'showRankBook', 'show_rank_book']);
  const fallbackTagId = topic?.highlightTags[0]?.tagId || '1';
  return {
    topic,
    rankBooks: {
      show: showRaw === undefined ? books.length > 0 : toBool(showRaw),
      books,
    },
    feed: normalizeCommunityTopicFeed(src.feed, fallbackTagId),
  };
}

/** 从热搜条目 schema（dragon1967://search?directQueryWord=...&directTabType=4&search_source=rank_list&source=59）解析社区搜索上下文 */
export function parseHotSearchSchema(schema: unknown): {
  query: string;
  tabType: number;
  searchSource: string;
  source: number;
} {
  const text = toText(schema).trim();
  const out = { query: '', tabType: 0, searchSource: '', source: 0 };
  const idx = text.indexOf('?');
  if (idx < 0) return out;
  const qs = text.slice(idx + 1).split('#')[0];
  try {
    const params = new URLSearchParams(qs);
    // query 必须逐字符原样透传（热搜词可能含连续点号），不能 trim/截断
    out.query = params.get('directQueryWord') || params.get('query') || params.get('q') || '';
    out.tabType = toCount(params.get('directTabType') || params.get('tabType') || '');
    out.searchSource = (params.get('search_source') || params.get('searchSource') || '').trim();
    out.source = toCount(params.get('source') || '');
  } catch {
    /* 非法 query 忽略，回退标题 */
  }
  return out;
}

export function normalizeHotSearchItem(raw: unknown): HotSearchItem | null {
  const src = asRecord(raw);
  if (Object.keys(src).length === 0) return null;
  const title = pickText(src, ['title', 'keyword', 'word', 'name', 'tag_title', 'tagTitle']);
  if (!title) return null;
  const schema = pickText(src, ['schema', 'url', 'jumpUrl', 'jump_url']);
  const parsed = parseHotSearchSchema(schema);
  let rawQuery = '';
  for (const key of ['query', 'directQueryWord']) {
    const value = toText(src[key]);
    if (value !== '') {
      rawQuery = value;
      break;
    }
  }
  return {
    rank: toCount(pickAny(src, ['rank', 'index', 'position'])),
    title,
    description: pickText(src, ['description', 'desc', 'summary', 'intro', 'subtitle', 'subTitle']),
    heatValue: toText(pickAny(src, ['heatValue', 'heat_value', 'heat', 'heatText', 'heat_text'])),
    discussCount: toCount(pickAny(src, ['discussCount', 'discuss_count', 'commentCount', 'comment_count'])),
    isOfficial: toBool(pickAny(src, ['isOfficial', 'is_official', 'official'])),
    isHot: toBool(pickAny(src, ['isHot', 'is_hot', 'hot'])),
    label: pickText(src, ['label', 'labelText', 'label_text', 'labelName', 'tag']),
    schema,
    query: rawQuery || parsed.query || title,
    tabType: toCount(pickAny(src, ['tabType', 'tab_type'])) || parsed.tabType || 4,
    searchSource: pickText(src, ['searchSource', 'search_source']) || parsed.searchSource || 'rank_list',
    source: toCount(pickAny(src, ['source'])) || parsed.source || 59,
    topicId: pickText(src, ['topicId', 'topic_id']),
  };
}

export function normalizeCommunityHotSearch(raw: unknown): CommunityHotSearchResult {
  const src = asRecord(raw);
  const items = toRawList(src.items)
    .map(normalizeHotSearchItem)
    .filter((item): item is HotSearchItem => !!item);
  return {
    available: toBool(src.available),
    kind: pickText(src, ['kind', 'scene', 'source', 'type']),
    items,
    updateDate: toText(pickAny(src, ['updateDate', 'update_date', 'date'])),
    message: toText(src.message),
  };
}

/** 是否为可展示的真实社区热搜榜单：泛书热搜或缺少热度/讨论数据的旧数据一律不展示 */
export function isCommunityHotSearch(result: CommunityHotSearchResult | null | undefined): boolean {
  if (!result || !result.available || result.items.length === 0) return false;
  const kind = result.kind.trim().toLowerCase();
  if (['book', 'books', 'booksearch', 'book_search', 'generic'].includes(kind)) return false;
  return result.items.some((item) => {
    const heat = toText(item.heatValue).trim();
    return (heat !== '' && !isZeroStatText(heat)) || item.discussCount > 0;
  });
}

/** 从热议话题 url 的 directQueryWord 解析搜索词，缺失时回退标题 */
export function hotTopicSearchQuery(topic: Pick<HotTopic, 'url' | 'title' | 'label'>): string {
  const url = toText(topic.url).trim();
  const queryIndex = url.indexOf('?');
  if (queryIndex >= 0) {
    const queryString = url.slice(queryIndex + 1).split('#')[0];
    try {
      const params = new URLSearchParams(queryString);
      const direct = (params.get('directQueryWord') || params.get('query') || params.get('q') || '').trim();
      if (direct) return direct;
    } catch {
      // 非法 query 字符串时回退标题
    }
  }
  return toText(topic.title || topic.label).trim();
}

export function normalizeCommunitySearch(raw: unknown, fallbackQuery = ''): CommunitySearchResult {
  const src = asRecord(raw);
  const items = toRawList(pickAny(src, ['items', 'data', 'list', 'results']))
    .map(normalizeCommunityCard)
    .filter((item): item is CommunityCard => !!item);
  const query = pickText(src, ['query', 'keyword', 'q']) || toText(fallbackQuery).trim();
  const nextOffsetRaw = pickAny(src, ['nextOffset', 'next_offset', 'offset']);
  const nextOffset = nextOffsetRaw !== undefined ? toCount(nextOffsetRaw) : 0;
  const total = toCount(pickAny(src, ['total', 'totalCount', 'total_count']));
  const tabTypeRaw = pickAny(src, ['tabType', 'tab_type']);
  return {
    query,
    items,
    hasMore: toBool(pickAny(src, ['hasMore', 'has_more'])) && items.length > 0 && nextOffset > 0,
    nextOffset,
    total: total > 0 ? total : items.length,
    message: pickText(src, ['message', 'msg', 'error', 'errorMessage', 'error_message']),
    source: pickText(src, ['source']) || undefined,
    searchSource: pickText(src, ['searchSource', 'search_source']) || undefined,
    tabType: tabTypeRaw !== undefined && tabTypeRaw !== '' ? toCount(tabTypeRaw) : undefined,
  };
}

export function normalizeCommunityTopicSearchItem(raw: unknown): SearchTabItem | null {
  const src = asRecord(raw);
  if (Object.keys(src).length === 0) return null;
  const id = pickText(src, ['topicId', 'topic_id', 'id', 'recommendGroupId', 'recommend_group_id']);
  const title = pickText(src, ['topicTitle', 'topic_title', 'title']);
  if (!id && !title) return null;
  const abstract = pickText(src, ['abstract', 'content', 'topicContent', 'topic_content']);
  const rawHighlightTitle = toText(src.highlightTitle ?? src.highlight_title);
  const rawHighlightContent = toText(
    src.highlightContent ?? src.highlight_content ?? src.highlightAbstract ?? src.highlight_abstract,
  );
  const item: SearchTabItem = {
    type: 'community',
    id,
    topicId: id,
    recommendGroupId: pickText(src, ['recommendGroupId', 'recommend_group_id']) || id,
    title,
    cover: pickRealMediaUrl(src, ['cover', 'topicCover', 'topic_cover', 'coverUrl', 'cover_url']),
    abstract,
    highlightTitle: rawHighlightTitle || undefined,
    highlightContent: rawHighlightContent || abstract || undefined,
    highlightAbstract: rawHighlightContent || undefined,
    commentCount: toCount(pickAny(src, ['commentCount', 'comment_count'])),
    visitCount: toCount(pickAny(src, ['visitCount', 'visit_count'])),
    likedCount: toCount(pickAny(src, ['likedCount', 'liked_count', 'diggCount', 'digg_count'])),
    schema: pickText(src, ['schema']),
  };
  const withBookCount = toCount(pickAny(src, ['withBookCount', 'with_book_count']));
  if (withBookCount > 0) item.withBookCount = withBookCount;
  const userId = pickText(src, ['userId', 'user_id']);
  if (userId) item.userId = userId;
  // 契约：仅当上游明确提供昵称时输出，不拿示例评论者冒充作者
  const userName = pickText(src, ['userName', 'user_name', 'authorName', 'author_name', 'nickname']);
  if (userName) item.userName = userName;
  return item;
}

export function normalizeCommunityTopicSearch(raw: unknown, fallbackQuery = ''): CommunityTopicSearchResult {
  const src = asRecord(raw);
  const items = toRawList(pickAny(src, ['items', 'data', 'list', 'results']))
    .map(normalizeCommunityTopicSearchItem)
    .filter((item): item is SearchTabItem => !!item);
  const nextOffsetRaw = pickAny(src, ['nextOffset', 'next_offset', 'offset']);
  const nextOffset = nextOffsetRaw !== undefined ? toCount(nextOffsetRaw) : 0;
  const passback = toText(pickAny(src, ['passback', 'cursor']));
  const rawQuery = toText(src.query);
  const query = rawQuery !== '' ? rawQuery : toText(fallbackQuery);
  const total = toCount(pickAny(src, ['total', 'totalCount', 'total_count']));
  return {
    query,
    items,
    hasMore: toBool(pickAny(src, ['hasMore', 'has_more'])) && items.length > 0 && (passback !== '' || nextOffset > 0),
    nextOffset,
    passback,
    total: total > 0 ? total : items.length,
    searchId: pickText(src, ['searchId', 'search_id']),
    source: pickText(src, ['source']),
    message: pickText(src, ['message', 'msg', 'error', 'errorMessage', 'error_message']),
  };
}

export function appendCommunityTopicSearchPage(
  previous: CommunityTopicSearchResult,
  next: CommunityTopicSearchResult,
): CommunityTopicSearchResult {
  const seen = new Set(previous.items.map((item) => `${item.type || ''}:${item.id || item.title || ''}`));
  const appended: SearchTabItem[] = [];
  for (const item of next.items) {
    const key = `${item.type || ''}:${item.id || item.title || ''}`;
    if (seen.has(key)) continue;
    seen.add(key);
    appended.push(item);
  }
  const cursorAdvanced = next.nextOffset > previous.nextOffset
    || (next.passback !== '' && next.passback !== previous.passback);
  const items = [...previous.items, ...appended];
  return {
    ...previous,
    query: next.query || previous.query,
    items,
    hasMore: next.hasMore && next.items.length > 0 && appended.length > 0 && cursorAdvanced,
    nextOffset: cursorAdvanced ? next.nextOffset : previous.nextOffset,
    passback: cursorAdvanced && next.passback !== '' ? next.passback : previous.passback,
    total: Math.max(next.total || 0, previous.total || 0, items.length),
    searchId: next.searchId || previous.searchId,
    source: next.source || previous.source,
  };
}

export function normalizeCommunitySearchCue(raw: unknown): CommunitySearchCueResult {
  const src = asRecord(raw);
  const cues: string[] = [];
  for (const entry of toRawList(src.cues)) {
    const text = typeof entry === 'string' || typeof entry === 'number'
      ? toText(entry).trim()
      : pickText(asRecord(entry), ['displayText', 'display_text', 'text', 'word', 'query']);
    if (text) cues.push(text);
  }
  return {
    cues,
    rotateIntervalMs: toCount(pickAny(src, ['rotateIntervalMs', 'rotate_interval_ms'])),
  };
}

/** 富文本清洗后仍可能只剩空白标签（如 <p><br /></p>、&nbsp;）；此时不应渲染简介容器 */
export function hasVisibleRichHtml(html: unknown): boolean {
  const text = toText(html).trim();
  if (!text) return false;
  if (/<img\b/i.test(text)) return true;
  const stripped = text
    .replace(/<br\s*\/?>/gi, ' ')
    .replace(/<[^>]*>/g, '')
    .replace(/&nbsp;|&#160;|&#xA0;|&#xa0;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/[\s\u00a0\u3000]+/g, '');
  return stripped.length > 0;
}

// ---- 参数构造 ----

export interface CommunityFeedParams {
  tab?: CommunityTabKey;
  cursor?: CommunityFeedCursor;
  refresh?: boolean;
}

export interface CommunityPostDetailParams {
  postId: string;
  kind?: string;
  groupId?: string;
  bookId?: string;
  serviceId?: string;
  forumBookId?: string;
  relativeId?: string;
  relativeType?: string;
  sourceType?: string;
}

export interface CommunityCommentDetailParams {
  commentId: string;
  groupId?: string;
  bookId?: string;
  serviceId?: string;
  sourceType?: string;
}

export interface CommunityTopicDetailParams {
  topicId: string;
  kind?: string;
  tagName?: string;
  topicType?: number;
}

export interface CommunityTopicFeedParams {
  topicId: string;
  tagId?: string;
  offset?: number;
  sessionId?: string;
  kind?: string;
  tagName?: string;
  topicType?: number;
}

export interface CommunitySearchCueParams {
  login?: boolean;
}

export interface CommunitySearchParams {
  query: string;
  offset?: number;
  limit?: number;
  /** 社区热搜点入上下文（communityHotSearch 条目透传） */
  source?: string | number;
  searchSource?: string;
  tabType?: string | number;
}

export interface CommunityTopicSearchParams {
  query: string;
  offset?: number;
  passback?: string;
}

export function communityFeedParams(input: CommunityFeedParams = {}): Record<string, unknown> {
  const params: Record<string, unknown> = { tab: normalizeTabKey(input.tab ?? 'common') };
  if (input.cursor) params.cursor = { ...input.cursor };
  if (input.refresh) params.refresh = true;
  return params;
}

export function communityPostDetailParams(input: CommunityPostDetailParams): Record<string, unknown> {
  const params: Record<string, unknown> = { postId: toText(input.postId) };
  if (input.kind) params.kind = toText(input.kind);
  if (input.groupId) params.groupId = toText(input.groupId);
  if (input.bookId) params.bookId = toText(input.bookId);
  if (input.forumBookId) params.forumBookId = toText(input.forumBookId);
  if (input.serviceId) params.serviceId = toText(input.serviceId);
  if (input.relativeId) params.relativeId = toText(input.relativeId);
  if (input.relativeType) params.relativeType = toText(input.relativeType);
  if (input.sourceType) params.sourceType = toText(input.sourceType);
  return params;
}

export function communityCommentDetailParams(input: CommunityCommentDetailParams): Record<string, unknown> {
  const params: Record<string, unknown> = { commentId: toText(input.commentId) };
  if (input.groupId) params.groupId = toText(input.groupId);
  if (input.bookId) params.bookId = toText(input.bookId);
  if (input.serviceId) params.serviceId = toText(input.serviceId);
  if (input.sourceType) params.sourceType = toText(input.sourceType);
  return params;
}

export function communityTopicDetailParams(input: CommunityTopicDetailParams): Record<string, unknown> {
  const params: Record<string, unknown> = { topicId: toText(input.topicId) };
  if (input.kind) params.kind = toText(input.kind);
  if (input.tagName) params.tagName = toText(input.tagName);
  if (input.topicType) params.topicType = Math.floor(input.topicType);
  return params;
}

export function communitySearchParams(input: CommunitySearchParams): Record<string, unknown> {
  // 旧 communitySearch 兼容入口保持历史 trim 行为；热搜/社区搜索走 communityTopicSearchParams（原样 query）
  const params: Record<string, unknown> = { query: toText(input.query).trim() };
  if (input.offset !== undefined && Number.isFinite(input.offset) && input.offset >= 0) {
    params.offset = Math.floor(input.offset);
  }
  if (input.limit !== undefined && Number.isFinite(input.limit) && input.limit > 0) {
    params.limit = Math.floor(input.limit);
  }
  if (input.source !== undefined && input.source !== '') {
    const n = Number(input.source);
    params.source = Number.isFinite(n) && String(input.source).trim() !== '' ? n : input.source;
  }
  if (input.searchSource) params.searchSource = toText(input.searchSource).trim();
  if (input.tabType !== undefined && input.tabType !== '') {
    const n = Number(input.tabType);
    params.tabType = Number.isFinite(n) && String(input.tabType).trim() !== '' ? n : input.tabType;
  }
  return params;
}

export function communityTopicSearchParams(input: CommunityTopicSearchParams): Record<string, unknown> {
  // query 原样透传：不 trim、不折叠点号、不加省略号
  const params: Record<string, unknown> = { query: toText(input.query) };
  if (input.offset !== undefined && Number.isFinite(input.offset) && input.offset >= 0) {
    params.offset = Math.floor(input.offset);
  }
  if (input.passback !== undefined && input.passback !== '') {
    params.passback = toText(input.passback);
  }
  return params;
}

export function communityTopicFeedParams(input: CommunityTopicFeedParams): Record<string, unknown> {
  const params: Record<string, unknown> = { topicId: toText(input.topicId) };
  if (input.tagId !== undefined && input.tagId !== null && String(input.tagId).trim() !== '') {
    params.tagId = String(input.tagId).trim();
  }
  if (input.offset !== undefined && Number.isFinite(input.offset) && input.offset >= 0) {
    params.offset = Math.floor(input.offset);
  }
  if (input.sessionId) params.sessionId = input.sessionId;
  if (input.kind) params.kind = toText(input.kind);
  if (input.tagName) params.tagName = toText(input.tagName);
  if (input.topicType) params.topicType = Math.floor(input.topicType);
  return params;
}

// ---- 路由辅助 ----

export function communityPostPath(postId: string): string {
  return `/community/post/${encodeURIComponent(String(postId || '').trim())}`;
}

export function communityTopicPath(topicId: string): string {
  return `/community/topic/${encodeURIComponent(String(topicId || '').trim())}`;
}

/** 评论/书评 holder 卡片（ID 是 comment_id）的详情路由，必须带 kind=comment 走评论详情 RPC */
export function communityCommentPath(input: {
  id: string;
  groupId?: string;
  bookId?: string;
  serviceId?: number | string;
}): string {
  const params = new URLSearchParams();
  params.set('kind', 'comment');
  if (input.groupId) params.set('topicId', String(input.groupId).trim());
  if (input.bookId) params.set('bookId', String(input.bookId).trim());
  if (input.serviceId) params.set('serviceId', String(input.serviceId));
  return `${communityPostPath(input.id)}?${params.toString()}`;
}

export const COMMUNITY_HOT_SEARCH_PATH = '/community/hot-search';
export const COMMUNITY_SEARCH_PATH = '/community/search';

export interface CommunitySearchPathOptions {
  source?: string | number;
  searchSource?: string;
  tabType?: string | number;
}

export function communitySearchPath(query: string, options: CommunitySearchPathOptions = {}): string {
  // 非空白 query 必须逐字符原样保留（连续点号不折叠）；仅纯空白视为空
  const text = toText(query);
  const parts: string[] = [];
  if (text.trim()) parts.push(`q=${encodeURIComponent(text)}`);
  if (options.searchSource) parts.push(`searchSource=${encodeURIComponent(String(options.searchSource))}`);
  if (options.tabType !== undefined && options.tabType !== '') {
    parts.push(`tabType=${encodeURIComponent(String(options.tabType))}`);
  }
  if (options.source !== undefined && options.source !== '') {
    parts.push(`source=${encodeURIComponent(String(options.source))}`);
  }
  return parts.length > 0 ? `${COMMUNITY_SEARCH_PATH}?${parts.join('&')}` : COMMUNITY_SEARCH_PATH;
}

/** 社区热搜条目点击落点：带 query 与 tabType/searchSource/source 上下文进社区搜索（不走小说搜索） */
export function hotSearchSearchPath(
  item: Pick<HotSearchItem, 'title'> & Partial<Pick<HotSearchItem, 'query' | 'tabType' | 'searchSource' | 'source'>>,
): string {
  const query = toText(item.query) || toText(item.title);
  return communitySearchPath(query, {
    ...(item.searchSource ? { searchSource: item.searchSource } : {}),
    ...(item.tabType ? { tabType: item.tabType } : {}),
    ...(item.source !== undefined && item.source !== 0 ? { source: item.source } : {}),
  });
}

/** 广场搜索提交词：手动输入优先；空输入时回退到当前展示的默认推荐词 */
export function resolvePlazaSearchKeyword(input: string, defaultKeyword = ''): string {
  const manual = toText(input).trim();
  if (manual) return manual;
  return toText(defaultKeyword).trim();
}

/** 搜索空态文案：协议/方法未接入时给出友好说明，不直接把原始错误抛给用户 */
export function communitySearchEmptyText(message: string): string {
  const raw = toText(message).trim();
  if (!raw) return '没找到相关内容';
  if (/未知方法|unknown method|not found|not implemented|未实现|不支持/i.test(raw)) {
    return '搜索服务暂未接入，请稍后再试';
  }
  return raw;
}

// ---- WS 调用（统一走 call()） ----

export async function communityFeed(
  params: CommunityFeedParams = {},
  caller: MessageCaller = call,
): Promise<CommunityFeedResult> {
  const requestedTab = normalizeTabKey(params.tab ?? 'common');
  const raw = await caller<unknown>('communityFeed', communityFeedParams({ ...params, tab: requestedTab }));
  return { ...normalizeCommunityFeed(raw, requestedTab), tab: requestedTab };
}

export async function communityPostDetail(
  params: CommunityPostDetailParams,
  caller: MessageCaller = call,
): Promise<CommunityPostDetailResult> {
  const raw = await caller<unknown>('communityPostDetail', communityPostDetailParams(params));
  return normalizeCommunityPostDetail(raw);
}

export async function communityCommentDetail(
  params: CommunityCommentDetailParams,
  caller: MessageCaller = call,
): Promise<CommunityPostDetailResult> {
  const raw = await caller<unknown>('communityCommentDetail', communityCommentDetailParams(params));
  return normalizeCommunityPostDetail(raw);
}

export async function communityTopicDetail(
  params: CommunityTopicDetailParams,
  caller: MessageCaller = call,
): Promise<CommunityTopicDetailResult> {
  const raw = await caller<unknown>('communityTopicDetail', communityTopicDetailParams(params));
  return normalizeCommunityTopicDetail(raw);
}

export async function communityTopicFeed(
  params: CommunityTopicFeedParams,
  caller: MessageCaller = call,
): Promise<CommunityTopicFeedResult> {
  const raw = await caller<unknown>('communityTopicFeed', communityTopicFeedParams(params));
  return normalizeCommunityTopicFeed(raw, params.tagId || '1');
}

export async function communityTopicSearch(
  params: CommunityTopicSearchParams,
  caller: MessageCaller = call,
): Promise<CommunityTopicSearchResult> {
  const query = toText(params.query);
  if (query === '') {
    return { query: '', items: [], hasMore: false, nextOffset: 0, passback: '', total: 0, searchId: '', source: '', message: '' };
  }
  const raw = await caller<unknown>('communityTopicSearch', communityTopicSearchParams(params));
  return normalizeCommunityTopicSearch(raw, query);
}

export async function searchCommunity(
  params: CommunitySearchParams,
  caller: MessageCaller = call,
): Promise<CommunitySearchResult> {
  const query = toText(params.query).trim();
  if (!query) {
    return { query: '', items: [], hasMore: false, nextOffset: 0, total: 0, message: '' };
  }
  try {
    const raw = await caller<unknown>('communitySearch', communitySearchParams({ ...params, query }));
    return normalizeCommunitySearch(raw, query);
  } catch (err) {
    const message = err instanceof Error ? err.message : toText(err);
    return {
      query,
      items: [],
      hasMore: false,
      nextOffset: 0,
      total: 0,
      message: message || '搜索暂不可用',
    };
  }
}

export async function communityHotSearch(
  caller: MessageCaller = call,
): Promise<CommunityHotSearchResult> {
  const raw = await caller<unknown>('communityHotSearch', {});
  return normalizeCommunityHotSearch(raw);
}

/** 搜索框轮播词：接口不存在/失败时静默返回空，不影响页面 */
export async function communitySearchCue(
  params: CommunitySearchCueParams = {},
  caller: MessageCaller = call,
): Promise<CommunitySearchCueResult> {
  try {
    const raw = await caller<unknown>('communitySearchCue', params.login ? { login: true } : {});
    return normalizeCommunitySearchCue(raw);
  } catch {
    return { cues: [], rotateIntervalMs: 0 };
  }
}
