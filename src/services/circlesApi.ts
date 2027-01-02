/**
 * 话题圈 / 圈子数据层（只读）。
 *
 * - WS 调用统一走 ws.ts 的 call()，支持注入 caller 供单测断言参数；
 * - 归一化对缺失/异常字段宽容：字符串缺失→''，数字缺失→0，数组缺失→[]；
 * - 分页在 hasMore=true 但 cursor 不前进时停止，避免死循环；
 * - 圈子发现页对已加载分类结果做 5 分钟内存缓存，切换分类不重复请求。
 */
import { call } from './ws.ts';
import {
  cleanMediaUrl,
  feedItemKey,
  filterPlazaItems,
  formatRelativeTime,
  normalizeFeedItem,
  type FeedItem,
  type MessageCaller,
  type PostItem,
} from './messagesApi.ts';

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

function toCount(value: unknown): number {
  const n = Math.floor(toNumber(value, 0));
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

export type CircleSort = 'recommend' | 'hot' | 'new';

export interface CircleCategory {
  id: string;
  title: string;
}

export interface CircleInfo {
  id: string;
  forumId?: string;
  name: string;
  avatar: string;
  description: string;
  memberCount: number;
  postCount: number;
  discussionCount: number;
  viewCount: number;
  updatedAt: number;
  schema: string;
}

export interface CircleListResult {
  categories: CircleCategory[];
  selectedCategory: string;
  circles: CircleInfo[];
  cursor: string;
  hasMore: boolean;
}

export interface CircleFeedResult {
  forum: CircleInfo | null;
  items: FeedItem[];
  sort: CircleSort;
  cursor: string;
  hasMore: boolean;
}

export interface CircleListParams {
  category?: string;
  cursor?: string;
  limit?: number;
  refresh?: boolean;
}

export interface CircleFeedParams {
  forumId: string;
  sort?: CircleSort;
  cursor?: string;
  limit?: number;
  refresh?: boolean;
}

export const CIRCLE_LIST_CACHE_TTL_MS = 5 * 60 * 1000;

export const FALLBACK_CIRCLE_CATEGORIES: CircleCategory[] = [
  { id: 'recommend', title: '推荐' },
];

const CIRCLE_SORTS: CircleSort[] = ['recommend', 'hot', 'new'];

// ---- 参数构造 ----

export function circleListParams(input: CircleListParams = {}): Record<string, unknown> {
  const params: Record<string, unknown> = {};
  if (input.category) params.category = input.category;
  if (input.cursor) params.cursor = input.cursor;
  if (input.limit !== undefined && Number.isFinite(input.limit)) params.limit = input.limit;
  if (input.refresh) params.refresh = true;
  return params;
}

export function circleFeedParams(input: CircleFeedParams): Record<string, unknown> {
  const params: Record<string, unknown> = {
    forumId: input.forumId,
    sort: CIRCLE_SORTS.includes(input.sort as CircleSort) ? input.sort : 'recommend',
  };
  if (input.cursor) params.cursor = input.cursor;
  if (input.limit !== undefined && Number.isFinite(input.limit)) params.limit = input.limit;
  if (input.refresh) params.refresh = true;
  return params;
}

// ---- 响应归一化 ----

export function normalizeCircleCategory(raw: unknown): CircleCategory | null {
  if (typeof raw === 'string') {
    const id = raw.trim();
    return id ? { id, title: id } : null;
  }
  const src = asRecord(raw);
  const id = toText(src.id);
  const title = toText(src.title) || toText(src.name);
  if (!id && !title) return null;
  return { id, title };
}

export function normalizeCircleInfo(raw: unknown): CircleInfo | null {
  const src = asRecord(raw);
  if (Object.keys(src).length === 0) return null;
  const id = toText(src.id) || toText(src.forumId ?? src.forum_id);
  const forumId = toText(src.forumId ?? src.forum_id) || id;
  const name = toText(src.name) || toText(src.title);
  if (!id && !name) return null;
  return {
    id,
    forumId,
    name,
    avatar: cleanMediaUrl(src.avatar ?? src.cover),
    description: toText(src.description) || toText(src.intro),
    memberCount: toCount(src.memberCount ?? src.member_count),
    postCount: toCount(src.postCount ?? src.post_count),
    discussionCount: toCount(src.discussionCount ?? src.discussion_count),
    viewCount: toCount(src.viewCount ?? src.view_count),
    updatedAt: toCount(src.updatedAt ?? src.updated_at),
    schema: toText(src.schema),
  };
}

export function normalizeCircleList(raw: unknown): CircleListResult {
  const src = asRecord(raw);
  const seenCategories = new Set<string>();
  const categories: CircleCategory[] = [];
  for (const entry of toRawList(src.categories)) {
    const category = normalizeCircleCategory(entry);
    if (!category) continue;
    const key = category.id || category.title;
    if (seenCategories.has(key)) continue;
    seenCategories.add(key);
    categories.push(category);
  }
  const rawCircles = toRawList(src.circles ?? src.items);
  const circles = rawCircles
    .map(normalizeCircleInfo)
    .filter((circle): circle is CircleInfo => !!circle);
  const cursor = toText(src.cursor);
  return {
    categories,
    selectedCategory: toText(src.selectedCategory ?? src.selected_category),
    circles,
    cursor,
    // 没有 cursor 或本页无有效圈子时强制停止，兼容旧后端缺失字段
    hasMore: toBool(src.hasMore) && circles.length > 0 && cursor !== '',
  };
}

export function normalizeCircleFeed(raw: unknown): CircleFeedResult {
  const src = asRecord(raw);
  const rawItems = toRawList(src.items)
    .map(normalizeFeedItem)
    .filter((item): item is FeedItem => !!item);
  const items = filterPlazaItems(rawItems);
  const sortRaw = toText(src.sort) as CircleSort;
  const sort = CIRCLE_SORTS.includes(sortRaw) ? sortRaw : 'recommend';
  const cursor = toText(src.cursor);
  return {
    forum: normalizeCircleInfo(src.forum),
    items,
    sort,
    cursor,
    hasMore: toBool(src.hasMore) && items.length > 0 && cursor !== '',
  };
}

// ---- 分页合并（防重复、防 cursor 不前进） ----

function circleKey(circle: CircleInfo): string {
  return circle.id || circle.name;
}

export function appendCircleListPage(
  previous: CircleListResult,
  next: CircleListResult,
): CircleListResult {
  const categories = next.categories.length > 0 ? next.categories : previous.categories;
  const selectedCategory = next.selectedCategory || previous.selectedCategory;
  const seen = new Set(previous.circles.map(circleKey).filter(Boolean));
  const appended: CircleInfo[] = [];
  for (const circle of next.circles) {
    const key = circleKey(circle);
    if (key && seen.has(key)) continue;
    if (key) seen.add(key);
    appended.push(circle);
  }
  const cursorAdvanced = next.cursor !== '' && next.cursor !== previous.cursor;
  return {
    categories,
    selectedCategory,
    circles: [...previous.circles, ...appended],
    cursor: next.cursor || previous.cursor,
    hasMore:
      next.hasMore
      && next.circles.length > 0
      && appended.length > 0
      && cursorAdvanced,
  };
}

export function appendCircleFeedPage(
  previous: CircleFeedResult,
  next: CircleFeedResult,
): CircleFeedResult {
  const seen = new Set(previous.items.map(feedItemKey));
  const appended: FeedItem[] = [];
  for (const item of next.items) {
    const key = feedItemKey(item);
    if (seen.has(key)) continue;
    seen.add(key);
    appended.push(item);
  }
  const cursorAdvanced = next.cursor !== '' && next.cursor !== previous.cursor;
  return {
    forum: next.forum || previous.forum,
    items: [...previous.items, ...appended],
    sort: next.sort || previous.sort,
    cursor: next.cursor || previous.cursor,
    hasMore:
      next.hasMore
      && next.items.length > 0
      && appended.length > 0
      && cursorAdvanced,
  };
}

// ---- 圈子发现页分类缓存（5 分钟，进程内） ----

interface CircleListCacheEntry {
  result: CircleListResult;
  savedAt: number;
}

const circleListCache = new Map<string, CircleListCacheEntry>();

function cacheKey(category: string): string {
  return category || '__default__';
}

export function readCircleListCache(
  category = '',
  now = Date.now(),
): CircleListResult | null {
  const key = cacheKey(category);
  const entry = circleListCache.get(key);
  if (!entry) return null;
  if (now - entry.savedAt > CIRCLE_LIST_CACHE_TTL_MS || now < entry.savedAt) {
    circleListCache.delete(key);
    return null;
  }
  return {
    ...entry.result,
    categories: [...entry.result.categories],
    circles: [...entry.result.circles],
  };
}

export function writeCircleListCache(
  category: string,
  result: CircleListResult,
  now = Date.now(),
): CircleListResult {
  const copy: CircleListResult = {
    ...result,
    categories: [...result.categories],
    circles: [...result.circles],
  };
  circleListCache.set(cacheKey(category), { result: copy, savedAt: now });
  return copy;
}

export function clearCircleListCache(): void {
  circleListCache.clear();
}

// ---- 展示辅助函数 ----

/** 圈子名：空名回退「圈子」，未带「圈」时补上后缀 */
export function circleDisplayName(name: string): string {
  const text = String(name || '').trim();
  if (!text) return '圈子';
  return text.endsWith('圈') ? text : `${text}圈`;
}

/** 大数格式化：10000 → 1万，12500 → 1.3万 */
export function formatCompactCount(value: number): string {
  const n = toCount(value);
  if (n < 10000) return String(n);
  const w = n / 10000;
  const fixed = w >= 100 ? String(Math.round(w)) : w.toFixed(1).replace(/\.0$/, '');
  return `${fixed}万`;
}

/** 圈子页顶部统计行：有值才显示，0/空省略该项 */
export function circleStatsLine(
  info: Pick<CircleInfo, 'viewCount' | 'discussionCount' | 'updatedAt'>,
  nowMs = Date.now(),
): string {
  const parts: string[] = [];
  const view = toCount(info?.viewCount);
  if (view > 0) parts.push(`${view} 浏览`);
  const discussion = toCount(info?.discussionCount);
  if (discussion > 0) parts.push(`${discussion} 讨论`);
  const updated = formatRelativeTime(toCount(info?.updatedAt), nowMs);
  if (updated) parts.push(`${updated}更新`);
  return parts.join(' · ');
}

/** 发现页圈子列表副标题：讨论数（≥1万缩写）+ 更新时间；都为空时回退成员数 */
export function circleDiscoveryMeta(
  info: Pick<CircleInfo, 'discussionCount' | 'updatedAt' | 'memberCount'>,
  nowMs = Date.now(),
): string {
  const parts: string[] = [];
  const discussion = toCount(info?.discussionCount);
  if (discussion > 0) parts.push(`${formatCompactCount(discussion)}讨论`);
  const updated = formatRelativeTime(toCount(info?.updatedAt), nowMs);
  if (updated) parts.push(`${updated}更新`);
  if (parts.length === 0) {
    const members = toCount(info?.memberCount);
    if (members > 0) parts.push(`${formatCompactCount(members)}成员`);
  }
  return parts.join(' · ');
}

/** 帖子详情圈子卡片统计：缺失/非法按 0，0 也显示 */
export function forumStatsText(
  post: Partial<Pick<PostItem, 'forumLikeCount' | 'forumReplyCount' | 'forumCollectCount'>> | null | undefined,
): string {
  const like = toCount(post?.forumLikeCount);
  const reply = toCount(post?.forumReplyCount);
  const collect = toCount(post?.forumCollectCount);
  return `${like} 赞 · ${reply} 评论 · ${collect} 收藏`;
}

/** 从帖子详情已拿到的 forum 字段构造圈子预览，经 router state 传给圈子页避免首屏空白 */
export function forumPreviewFromPost(
  post: Pick<
    PostItem,
    'forumId' | 'forumTitle' | 'forumCover' | 'forumSchema'
    | 'forumViewCount' | 'forumDiscussionCount' | 'forumUpdatedAt'
  >,
): CircleInfo {
  return {
    id: post.forumId,
    name: post.forumTitle,
    avatar: cleanMediaUrl(post.forumCover),
    description: '',
    memberCount: 0,
    postCount: 0,
    discussionCount: toCount(post.forumDiscussionCount),
    viewCount: toCount(post.forumViewCount),
    updatedAt: toCount(post.forumUpdatedAt),
    schema: post.forumSchema,
  };
}

export function circlePath(forumId: string): string {
  return `/circle/${encodeURIComponent(String(forumId || '').trim())}`;
}

// ---- WS 调用（统一走 call()） ----

export async function circleList(
  params: CircleListParams = {},
  caller: MessageCaller = call,
): Promise<CircleListResult> {
  const raw = await caller<unknown>('circleList', circleListParams(params));
  return normalizeCircleList(raw);
}

export async function circleFeed(
  params: CircleFeedParams,
  caller: MessageCaller = call,
): Promise<CircleFeedResult> {
  const raw = await caller<unknown>('circleFeed', circleFeedParams(params));
  return normalizeCircleFeed(raw);
}
