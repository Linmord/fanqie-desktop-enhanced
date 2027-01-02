import type {
  BookReview,
  BookReviewSort,
  BookReviewSummary,
  BookReviewsResult,
} from '@/types';

/** 书评排序 tab（与 Go RPC sort 入参一一对应） */
export const REVIEW_SORT_TABS: { key: BookReviewSort; label: string }[] = [
  { key: 'all', label: '全部' },
  { key: 'latest', label: '最新' },
  { key: 'likes', label: '最多赞' },
  { key: 'long', label: '长评' },
];

export const DEFAULT_REVIEW_SORT: BookReviewSort = 'all';
export const REVIEW_PAGE_SIZE = 20;

export function normalizeReviewSort(value: unknown): BookReviewSort {
  const raw = String(value ?? '').trim().toLowerCase();
  if (raw === 'latest' || raw === '3' || raw === 'new' || raw === '最新') return 'latest';
  if (raw === 'likes' || raw === 'likes_desc' || raw === 'hot' || raw === '最多赞' || raw === '最多点赞') return 'likes';
  if (raw === 'long' || raw === 'long_review' || raw === '长评') return 'long';
  if (raw === 'all' || raw === '0' || raw === '全部') return 'all';
  return DEFAULT_REVIEW_SORT;
}

/**
 * 排序 tab：优先使用 bookReviewSummary.sorts（真实上游元数据），
 * 仅在已知 key 上过滤；缺失/无效时回退本地四项。
 */
export function reviewSortTabs(summary: unknown): { key: BookReviewSort; label: string }[] {
  if (summary && typeof summary === 'object') {
    const rawSorts = (summary as { sorts?: unknown }).sorts;
    if (Array.isArray(rawSorts)) {
      const out: { key: BookReviewSort; label: string }[] = [];
      const seen = new Set<BookReviewSort>();
      for (const raw of rawSorts) {
        if (!raw || typeof raw !== 'object') continue;
        const src = raw as { key?: unknown; name?: unknown };
        const rawKey = String(src.key ?? '').trim().toLowerCase();
        if (rawKey !== 'all' && rawKey !== 'latest' && rawKey !== 'likes' && rawKey !== 'long') continue;
        const key = rawKey as BookReviewSort;
        if (seen.has(key)) continue;
        seen.add(key);
        const fallbackLabel = REVIEW_SORT_TABS.find((tab) => tab.key === key)?.label || key;
        const label = typeof src.name === 'string' && src.name.trim() ? src.name.trim() : fallbackLabel;
        out.push({ key, label });
      }
      if (out.length > 0) return out;
    }
  }
  return REVIEW_SORT_TABS.map((tab) => ({ ...tab }));
}

function toCount(value: unknown): number | null {
  if (typeof value === 'number') {
    return Number.isFinite(value) && value >= 0 ? Math.floor(value) : null;
  }
  if (typeof value === 'string' && value.trim() !== '') {
    const n = Number(value);
    return Number.isFinite(n) && n >= 0 ? Math.floor(n) : null;
  }
  return null;
}

function toOptionalNumber(value: unknown): number | undefined {
  if (typeof value === 'number') return Number.isFinite(value) ? value : undefined;
  if (typeof value === 'string' && value.trim() !== '') {
    const n = Number(value);
    return Number.isFinite(n) ? n : undefined;
  }
  return undefined;
}

function pad2(value: number): string {
  return String(value).padStart(2, '0');
}

/** 时间戳（秒；防御性兼容毫秒）格式化为 YYYY-MM-DD；非法/缺失返回空串 */
export function formatReviewTime(timestamp: unknown): string {
  const raw = toOptionalNumber(timestamp);
  if (raw === undefined || raw <= 0) return '';
  const ms = raw > 1e12 ? raw : raw * 1000;
  const date = new Date(ms);
  if (Number.isNaN(date.getTime())) return '';
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
}

/** 秒 → 中文时长（小时保留 1 位小数）；<=0 或非法返回空串 */
export function formatDurationText(seconds: unknown): string {
  const n = toOptionalNumber(seconds);
  if (n === undefined || n <= 0) return '';
  if (n >= 3600) {
    const rounded = Math.round((n / 3600) * 10) / 10;
    return `${Number.isInteger(rounded) ? rounded : rounded.toFixed(1)} 小时`;
  }
  if (n >= 60) return `${Math.floor(n / 60)} 分钟`;
  return `${Math.max(1, Math.round(n))} 秒`;
}

/** 书评的阅读/听书时长标签，只根据真实字段生成，不编造 */
export function formatReviewDurationTags(
  review: Pick<BookReview, 'readDuration' | 'listenDuration'> | null | undefined,
): string[] {
  if (!review) return [];
  const tags: string[] = [];
  const read = formatDurationText(review.readDuration);
  if (read) tags.push(`阅读 ${read}后点评`);
  const listen = formatDurationText(review.listenDuration);
  if (listen) tags.push(`听书 ${listen}`);
  return tags;
}

/**
 * 校验评分分布数组：必须是 5 个非负数字（允许数字字符串）。
 * 约定 dist 顺序为 5→1 星（index 0 为 5 星，index 4 为 1 星）。
 */
export function normalizeReviewDist(dist: unknown, distAvailable?: unknown): number[] | null {
  if (distAvailable === false) return null;
  if (!Array.isArray(dist) || dist.length !== 5) return null;
  const out: number[] = [];
  for (const item of dist) {
    const n = toCount(item);
    if (n === null) return null;
    out.push(n);
  }
  return out;
}

export interface ReviewDistRow {
  star: number;
  count: number;
  percent: number;
}

/**
 * 仅在 distAvailable === true 且 dist 为 5 个有效数字时计算 5→1 星分布；
 * 总数为 0 或数据不可用时返回 null（页面不画分布模块）。
 */
export function calcReviewDist(dist: unknown, distAvailable?: unknown): ReviewDistRow[] | null {
  if (distAvailable !== true) return null;
  const counts = normalizeReviewDist(dist, distAvailable);
  if (!counts) return null;
  const total = counts.reduce((sum, n) => sum + n, 0);
  if (total <= 0) return null;
  return counts.map((count, index) => ({
    star: 5 - index,
    count,
    percent: Math.round((count / total) * 100),
  }));
}

/** 规范化评分摘要；无有效字段返回 null */
export function normalizeReviewSummary(raw: unknown): BookReviewSummary | null {
  if (!raw || typeof raw !== 'object') return null;
  const src = raw as Record<string, unknown>;
  const out: BookReviewSummary = {};
  let hasData = false;
  if (typeof src.score === 'number' && Number.isFinite(src.score)) {
    out.score = src.score;
    hasData = true;
  } else if (typeof src.score === 'string' && src.score.trim()) {
    out.score = src.score.trim();
    hasData = true;
  }
  const count = toCount(src.count);
  if (count !== null) {
    out.count = count;
    hasData = true;
  }
  const total = toCount(src.total);
  if (total !== null) {
    out.total = total;
    hasData = true;
  }
  const dist = normalizeReviewDist(src.dist, src.distAvailable);
  if (dist && src.distAvailable === true) {
    out.dist = dist;
    out.distAvailable = true;
    hasData = true;
  }
  if (Array.isArray(src.sorts)) {
    const sorts: { key: string; name: string }[] = [];
    for (const raw of src.sorts) {
      if (!raw || typeof raw !== 'object') continue;
      const item = raw as { key?: unknown; name?: unknown };
      const key = typeof item.key === 'string' ? item.key.trim() : '';
      const name = typeof item.name === 'string' ? item.name.trim() : '';
      if (!key || !name) continue;
      sorts.push({ key, name });
    }
    if (sorts.length > 0) {
      out.sorts = sorts;
      hasData = true;
    }
  }
  if (typeof src.distNote === 'string' && src.distNote.trim()) {
    out.distNote = src.distNote.trim();
    hasData = true;
  }
  if (!hasData) return null;
  if (!out.dist) out.distAvailable = false;
  return out;
}

/** 评分展示文本：只接受大于 0 的有效分数，其余返回空串 */
export function summaryScoreText(summary: unknown): string {
  if (!summary || typeof summary !== 'object') return '';
  const raw = (summary as { score?: unknown }).score;
  if (typeof raw === 'number') {
    return Number.isFinite(raw) && raw > 0 ? String(Math.round(raw * 10) / 10) : '';
  }
  if (typeof raw === 'string') {
    const text = raw.trim();
    if (!text) return '';
    const n = Number(text);
    if (Number.isFinite(n)) return n > 0 ? text : '';
    return text;
  }
  return '';
}

/** 优先书籍详情里的 score，其次评分摘要里的 score；都没有返回空串 */
export function pickReviewScore(bookScore: unknown, summary: unknown): string {
  const fromBook =
    typeof bookScore === 'number'
      ? Number.isFinite(bookScore) && bookScore > 0
        ? String(Math.round(bookScore * 10) / 10)
        : ''
      : typeof bookScore === 'string'
        ? summaryScoreText({ score: bookScore })
        : '';
  return fromBook || summaryScoreText(summary);
}

/** 取评分人数：count 优先，其次 total；无效返回 null */
export function reviewCountOf(summary: unknown): number | null {
  if (!summary || typeof summary !== 'object') return null;
  const src = summary as { count?: unknown; total?: unknown };
  return toCount(src.count) ?? toCount(src.total);
}

export function formatReviewCount(count: unknown): string {
  const n = toCount(count);
  return n !== null && n > 0 ? `${n} 人点评` : '';
}

export function normalizeReviewItem(raw: unknown): BookReview | null {
  if (!raw || typeof raw !== 'object') return null;
  const src = raw as Record<string, unknown>;
  const id =
    typeof src.id === 'string'
      ? src.id.trim()
      : typeof src.id === 'number' && Number.isFinite(src.id)
        ? String(src.id)
        : '';
  if (!id) return null;

  const item: BookReview = {
    id,
    content: typeof src.content === 'string' ? src.content : '',
  };
  if (src.user && typeof src.user === 'object') {
    const u = src.user as Record<string, unknown>;
    const name = typeof u.name === 'string' ? u.name.trim() : '';
    const avatar = typeof u.avatar === 'string' ? u.avatar.trim() : '';
    if (name || avatar) item.user = { ...(name ? { name } : {}), ...(avatar ? { avatar } : {}) };
  }
  if (Array.isArray(src.images)) {
    const images = src.images
      .map((img) => (typeof img === 'string' ? img.trim() : ''))
      .filter((img): img is string => img !== '');
    if (images.length > 0) item.images = images;
  }
  const timestamp = toOptionalNumber(src.timestamp);
  if (timestamp !== undefined) item.timestamp = timestamp;
  const readDuration = toOptionalNumber(src.readDuration);
  if (readDuration !== undefined) item.readDuration = readDuration;
  const listenDuration = toOptionalNumber(src.listenDuration);
  if (listenDuration !== undefined) item.listenDuration = listenDuration;
  const readBookCount = toCount(src.readBookCount);
  if (readBookCount !== null) item.readBookCount = readBookCount;
  if (typeof src.authorLiked === 'boolean') item.authorLiked = src.authorLiked;
  if (typeof src.liked === 'boolean') item.liked = src.liked;
  const likedCount = toCount(src.likedCount);
  if (likedCount !== null) item.likedCount = likedCount;
  const replyCount = toCount(src.replyCount);
  if (replyCount !== null) item.replyCount = replyCount;
  const stars = toOptionalNumber(src.stars);
  if (stars !== undefined) item.stars = stars;
  const userId = typeof src.userId === 'string' ? src.userId.trim() : '';
  if (userId) item.userId = userId;
  if (item.user && userId && !item.user.userId) item.user = { ...item.user, userId };
  const serviceId = toOptionalNumber(src.serviceId);
  if (serviceId !== undefined) item.serviceId = serviceId;
  const bookId = typeof src.bookId === 'string' ? src.bookId.trim() : '';
  if (bookId) item.bookId = bookId;
  const rating = toOptionalNumber(src.rating);
  if (rating !== undefined) item.rating = rating;
  for (const key of ['bookTitle', 'bookAuthor', 'bookCover'] as const) {
    const value = typeof src[key] === 'string' ? (src[key] as string).trim() : '';
    if (value) item[key] = value;
  }
  return item;
}

export interface NormalizedReviewPage {
  items: BookReview[];
  cursor: string;
  hasMore: boolean;
  total: number | null;
}

/** 防御性解析 bookReviews 返回值；无效条目/重复 id 直接丢弃 */
export function normalizeReviewPage(result: unknown): NormalizedReviewPage {
  if (!result || typeof result !== 'object') {
    return { items: [], cursor: '', hasMore: false, total: null };
  }
  const src = result as Record<string, unknown>;
  const rawItems = Array.isArray(src.items) ? src.items : [];
  const seen = new Set<string>();
  const items: BookReview[] = [];
  for (const raw of rawItems) {
    const item = normalizeReviewItem(raw);
    if (!item || seen.has(item.id)) continue;
    seen.add(item.id);
    items.push(item);
  }
  const cursor = typeof src.cursor === 'string' ? src.cursor : '';
  const hasMore =
    typeof src.hasMore === 'boolean' ? src.hasMore : Boolean(cursor);
  const total = toCount(src.total);
  return { items, cursor, hasMore, total };
}

/**
 * 追加一页书评：按 id 去重保序；空页 / 整页重复 / 无 cursor 时判停，
 * 避免后端忽略 cursor 时无限「加载更多」。
 */
export function mergeReviewPage(
  existing: BookReview[],
  result: unknown,
): NormalizedReviewPage & { added: number } {
  const base = Array.isArray(existing) ? existing : [];
  const page = normalizeReviewPage(result);
  const seen = new Set(base.map((item) => item.id));
  const items = [...base];
  let added = 0;
  for (const item of page.items) {
    if (seen.has(item.id)) continue;
    seen.add(item.id);
    items.push(item);
    added += 1;
  }
  const hasMore =
    page.hasMore && page.items.length > 0 && added > 0 && page.cursor !== '';
  return {
    items,
    added,
    cursor: page.cursor,
    hasMore,
    total: page.total,
  };
}

export type { BookReview, BookReviewSort, BookReviewSummary, BookReviewsResult };
