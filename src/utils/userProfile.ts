import type {
  BookReview,
  UserBookshelfFilter,
  UserBookshelfItem,
  UserBookshelfResult,
  UserProfile,
  UserReviewsResult,
} from '@/types';

export type ProfileTabKey = 'shelf' | 'reviews' | 'creation' | 'discussion';

/** 用户主页 Tabs（创作/讨论后端暂无 RPC，点击显示真实暂未开放态） */
export const PROFILE_TABS: { key: ProfileTabKey; label: string }[] = [
  { key: 'shelf', label: '书架' },
  { key: 'reviews', label: '点评' },
  { key: 'creation', label: '创作' },
  { key: 'discussion', label: '讨论' },
];

export const PROFILE_SHELF_PAGE_SIZE = 20;
export const PROFILE_REVIEWS_PAGE_SIZE = 20;

function toText(value: unknown): string {
  if (typeof value === 'string') return value;
  if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  return '';
}

function toOptionalNumber(value: unknown): number | null {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value === 'string' && value.trim() !== '') {
    const n = Number(value);
    return Number.isFinite(n) ? n : null;
  }
  return null;
}

function toCount(value: unknown): number | null {
  const n = toOptionalNumber(value);
  if (n === null || n < 0) return null;
  return Math.floor(n);
}

function toBool(value: unknown): boolean {
  if (typeof value === 'boolean') return value;
  if (typeof value === 'number') return value !== 0;
  if (typeof value === 'string') {
    const t = value.trim().toLowerCase();
    return t === 'true' || t === '1' || t === 'yes';
  }
  return false;
}

/** 归一化 userProfile 返回；缺字段不伪造，数字缺失为 null */
export function normalizeUserProfile(raw: unknown): UserProfile | null {
  if (!raw || typeof raw !== 'object') return null;
  const src = raw as Record<string, unknown>;
  const userId = toText(src.userId ?? src.user_id ?? src.id).trim();
  const nickname = toText(src.nickname ?? src.name ?? src.user_name).trim();
  if (!userId && !nickname) return null;
  return {
    userId,
    isSelf: toBool(src.isSelf ?? src.is_self),
    nickname: nickname || '番茄用户',
    avatar: toText(src.avatar ?? src.user_avatar).trim(),
    signature: toText(src.signature ?? src.description).trim(),
    gender: toOptionalNumber(src.gender) ?? undefined,
    isAuthor: toBool(src.isAuthor ?? src.is_author),
    isVip: toBool(src.isVip ?? src.is_vip),
    isOfficialCert: toBool(src.isOfficialCert ?? src.is_official_cert),
    hasMedal: toBool(src.hasMedal ?? src.has_medal),
    readBookCount: toCount(src.readBookCount ?? src.read_book_count) ?? undefined,
    readDuration: toCount(src.readDuration ?? src.read_duration) ?? undefined,
    readDurationText: toText(src.readDurationText ?? src.read_duration_text).trim(),
    followingCount: toCount(src.followingCount ?? src.following_count) ?? undefined,
    followerCount: toCount(src.followerCount ?? src.follower_count) ?? undefined,
    likedCount: toCount(src.likedCount ?? src.liked_count) ?? undefined,
    ugcReadCount: toCount(src.ugcReadCount ?? src.ugc_read_count) ?? undefined,
    ugcSaviorCount: toCount(src.ugcSaviorCount ?? src.ugc_savior_count) ?? undefined,
    relationType: toOptionalNumber(src.relationType ?? src.relation_type) ?? undefined,
    canFollow: toBool(src.canFollow ?? src.can_follow),
    userType: toOptionalNumber(src.userType ?? src.user_type) ?? undefined,
    authorDesc: toText(src.authorDesc ?? src.author_desc).trim(),
  };
}

/** 资料统计行：阅读 X 本书 · 时长（仅用真实字段拼装，缺失省略） */
export function formatProfileReadSummary(
  profile: Pick<UserProfile, 'readBookCount' | 'readDurationText'> | null | undefined,
): string {
  if (!profile) return '';
  const parts: string[] = [];
  if (typeof profile.readBookCount === 'number' && Number.isFinite(profile.readBookCount)) {
    parts.push(`阅读 ${Math.max(0, Math.floor(profile.readBookCount))} 本书`);
  }
  const duration = String(profile.readDurationText || '').trim();
  if (duration && duration !== '0分钟' && duration !== '0秒') parts.push(duration);
  return parts.join(' · ');
}

export interface ProfileStatCell {
  key: string;
  label: string;
  value: number | null;
}

/** 关注/粉丝/获赞 数字栏；拯救书荒有真实数值（>0）时追加 */
export function profileStatCells(profile: UserProfile | null | undefined): ProfileStatCell[] {
  if (!profile) return [];
  const cells: ProfileStatCell[] = [
    { key: 'following', label: '关注', value: profile.followingCount ?? null },
    { key: 'follower', label: '粉丝', value: profile.followerCount ?? null },
    { key: 'liked', label: '获赞', value: profile.likedCount ?? null },
  ];
  if (typeof profile.ugcSaviorCount === 'number' && profile.ugcSaviorCount > 0) {
    cells.push({ key: 'savior', label: '拯救书荒', value: profile.ugcSaviorCount });
  }
  return cells;
}

export function profileStatText(value: number | null | undefined): string {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) return '—';
  const n = Math.floor(value);
  if (n >= 10000) {
    const w = n / 10000;
    const fixed = w >= 100 ? String(Math.round(w)) : w.toFixed(1).replace(/\.0$/, '');
    return `${fixed}万`;
  }
  return String(n);
}

/** 归一化书架 filters；首个固定为「全部」（name 为空表示不过滤） */
export function normalizeBookshelfFilters(raw: unknown): UserBookshelfFilter[] {
  if (!Array.isArray(raw)) return [];
  const out: UserBookshelfFilter[] = [];
  const seen = new Set<string>();
  for (const entry of raw) {
    if (!entry || typeof entry !== 'object') continue;
    const src = entry as Record<string, unknown>;
    const name = toText(src.name ?? src.title).trim();
    if (!name || seen.has(name)) continue;
    seen.add(name);
    out.push({ name, count: toCount(src.count) ?? 0 });
  }
  return out;
}

function normalizeBookshelfItem(raw: unknown): UserBookshelfItem | null {
  if (!raw || typeof raw !== 'object') return null;
  const src = raw as Record<string, unknown>;
  const bookId = toText(src.bookId ?? src.book_id ?? src.id).trim();
  const title = toText(src.title ?? src.name).trim();
  if (!bookId && !title) return null;
  return {
    bookId: bookId || title,
    id: bookId || title,
    title: title || '未命名书籍',
    author: toText(src.author ?? src.authorName).trim(),
    cover: toText(src.cover ?? src.coverUrl).trim(),
    abstract: toText(src.abstract ?? src.description).trim(),
    category: toText(src.category).trim(),
    status: toText(src.status).trim(),
    wordCount: toCount(src.wordCount ?? src.word_count) ?? undefined,
    readCount: toCount(src.readCount ?? src.read_count) ?? undefined,
    score: toOptionalNumber(src.score) ?? undefined,
    type: (toText(src.type).trim() || undefined) as UserBookshelfItem['type'],
    relativeType: toOptionalNumber(src.relativeType) ?? undefined,
  };
}

export function normalizeUserBookshelf(raw: unknown): UserBookshelfResult {
  const src = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const items = (Array.isArray(src.items) ? src.items : [])
    .map(normalizeBookshelfItem)
    .filter((item): item is UserBookshelfItem => !!item);
  const cursor = toText(src.cursor);
  return {
    items,
    filters: normalizeBookshelfFilters(src.filters),
    total: toCount(src.total) ?? items.length,
    cursor,
    hasMore: toBool(src.hasMore ?? src.has_more) && items.length > 0 && cursor !== '',
    userId: toText(src.userId ?? src.user_id) || undefined,
    isSelf: toBool(src.isSelf ?? src.is_self),
    selected: toText(src.selected) || '',
    reason: toText(src.reason).trim() || undefined,
  };
}

/** 书架分页合并：按 bookId 去重，cursor 不前进或空页时停止 */
export function mergeUserBookshelfPage(
  prevItems: readonly UserBookshelfItem[],
  res: UserBookshelfResult,
): { items: UserBookshelfItem[]; cursor: string; hasMore: boolean; total: number } {
  const seen = new Set(prevItems.map((item) => String(item.bookId || item.id || '')));
  const appended: UserBookshelfItem[] = [];
  for (const item of res.items) {
    const key = String(item.bookId || item.id || '');
    if (key && seen.has(key)) continue;
    if (key) seen.add(key);
    appended.push(item);
  }
  return {
    items: [...prevItems, ...appended],
    cursor: res.cursor,
    hasMore: res.hasMore && res.items.length > 0 && appended.length > 0,
    total: Math.max(res.total || 0, prevItems.length + appended.length),
  };
}

function normalizeReviewItem(raw: unknown): BookReview | null {
  if (!raw || typeof raw !== 'object') return null;
  const src = raw as Record<string, unknown>;
  const id = toText(src.id ?? src.commentId ?? src.comment_id).trim();
  if (!id) return null;
  const userRaw = src.user && typeof src.user === 'object' ? (src.user as Record<string, unknown>) : {};
  const name = toText(userRaw.name ?? userRaw.nickname ?? src.userName ?? src.authorName).trim();
  const avatar = toText(userRaw.avatar ?? src.userAvatar ?? src.authorAvatar).trim();
  const userId = toText(src.userId ?? src.user_id ?? userRaw.userId ?? userRaw.user_id ?? userRaw.id).trim();
  const ratingNum = toOptionalNumber(src.rating ?? src.stars);
  return {
    id,
    user: { name, avatar, userId: userId || undefined },
    userId: userId || undefined,
    content: toText(src.content ?? src.text).trim(),
    images: Array.isArray(src.images) ? (src.images as unknown[]).map(toText).filter(Boolean) : [],
    timestamp: toOptionalNumber(src.timestamp ?? src.time ?? src.createTime) ?? undefined,
    liked: src.liked === true,
    likedCount: toCount(src.likedCount ?? src.liked_count ?? src.diggCount) ?? undefined,
    replyCount: toCount(src.replyCount ?? src.reply_count ?? src.commentCount) ?? undefined,
    stars: typeof ratingNum === 'number' && ratingNum > 0
      ? Math.max(1, Math.min(5, Math.round(ratingNum > 5 ? ratingNum / 2 : ratingNum)))
      : (typeof toOptionalNumber(src.stars) === 'number' ? Math.max(0, Math.min(5, Math.round(toOptionalNumber(src.stars) as number))) : undefined),
    rating: typeof ratingNum === 'number' ? ratingNum : undefined,
    bookId: toText(src.bookId ?? src.book_id).trim() || undefined,
    bookTitle: toText(src.bookTitle ?? src.book_title).trim() || undefined,
    bookAuthor: toText(src.bookAuthor ?? src.book_author).trim() || undefined,
    bookCover: toText(src.bookCover ?? src.book_cover).trim() || undefined,
  };
}

export function normalizeUserReviews(raw: unknown): UserReviewsResult {
  const src = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const items = (Array.isArray(src.items) ? src.items : [])
    .map(normalizeReviewItem)
    .filter((item): item is BookReview => !!item);
  const cursor = toText(src.cursor);
  return {
    items,
    cursor,
    hasMore: toBool(src.hasMore ?? src.has_more) && items.length > 0 && cursor !== '',
    total: toCount(src.total) ?? items.length,
  };
}

/** 用户点评分页合并 */
export function mergeUserReviewsPage(
  prevItems: readonly BookReview[],
  res: UserReviewsResult,
  prevCursor = '',
): { items: BookReview[]; cursor: string; hasMore: boolean; total: number } {
  const incoming = Array.isArray(res.items) ? res.items.filter((item) => item && item.id) : [];
  const seen = new Set(prevItems.map((item) => item.id));
  const appended: BookReview[] = [];
  for (const item of incoming) {
    if (seen.has(item.id)) continue;
    seen.add(item.id);
    appended.push(item);
  }
  const cursor = String(res.cursor || '');
  const advanced = cursor !== '' && cursor !== prevCursor;
  return {
    items: [...prevItems, ...appended],
    cursor: cursor || prevCursor,
    hasMore: res.hasMore === true && incoming.length > 0 && appended.length > 0 && advanced,
    total: Math.max(res.total || 0, prevItems.length + appended.length),
  };
}
