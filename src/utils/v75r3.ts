import type {
  AudioFeedResult,
  AuthorBook,
  AuthorProfileResult,
  Book,
  ProfileContentItem,
  ProfileContentTopic,
  ProfileContentUser,
  RankBoardItem,
  RankBoardMeta,
  UserProfile,
  UserProfileSubTab,
  UserProfileTabMeta,
  UserProfileTabResult,
} from '@/types';
import { normalizeUserProfile } from './userProfile.ts';

/* ------------------------------------------------------------------ */
/* 通用：高亮富文本安全解析（只认 <em>，其余标签剥离，不注入 HTML）      */
/* ------------------------------------------------------------------ */

export interface HighlightSegment {
  text: string;
  em: boolean;
}

function decodeHighlightEntities(text: string): string {
  return text
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&');
}

/** 把带 <em> 的高亮文本解析为纯文本片段，供 React 安全渲染成 <mark> */
export function parseHighlight(raw: unknown): HighlightSegment[] {
  const source = typeof raw === 'string' ? raw : '';
  if (!source) return [];
  // 仅保留 <em>/</em>，剥离其它任何标签（含脚本/事件属性残留）
  const cleaned = source.replace(/<\s*(?!\/?\s*em\s*>)[^>]*>/gi, '');
  const out: HighlightSegment[] = [];
  const parts = cleaned.split(/(<\s*\/?\s*em\s*>)/gi);
  let em = false;
  for (const part of parts) {
    if (!part) continue;
    const lower = part.toLowerCase();
    if (/^<\s*em\s*>$/.test(lower)) {
      em = true;
      continue;
    }
    if (/^<\s*\/\s*em\s*>$/.test(lower)) {
      em = false;
      continue;
    }
    const text = decodeHighlightEntities(part);
    if (text) out.push({ text, em });
  }
  return out;
}

/** 高亮文本转纯文本（用于 title 属性等） */
export function highlightPlainText(raw: unknown): string {
  return parseHighlight(raw).map((seg) => seg.text).join('');
}

/* ------------------------------------------------------------------ */
/* 作者主页                                                             */
/* ------------------------------------------------------------------ */

export const AUTHOR_PAGE_SIZE = 10;

function str(value: unknown): string {
  if (typeof value === 'string') return value.trim();
  if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  return '';
}

function num(value: unknown): number | undefined {
  if (typeof value === 'number') return Number.isFinite(value) ? value : undefined;
  if (typeof value === 'string' && value.trim() !== '') {
    const n = Number(value);
    return Number.isFinite(n) ? n : undefined;
  }
  return undefined;
}

function bool(value: unknown): boolean {
  if (typeof value === 'boolean') return value;
  if (typeof value === 'number') return value !== 0;
  if (typeof value === 'string') {
    const t = value.trim().toLowerCase();
    return t === 'true' || t === '1';
  }
  return false;
}

function count(value: unknown): number | null {
  const n = num(value);
  if (n === undefined || n < 0) return null;
  return Math.floor(n);
}

function stringList(value: unknown): string[] {
  if (Array.isArray(value)) {
    return value.map((item) => str(item)).filter(Boolean);
  }
  if (typeof value === 'string') {
    return value.split(/[,，]/).map((item) => item.trim()).filter(Boolean);
  }
  return [];
}

function statusText(src: Record<string, unknown>): string {
  const status = str(src.status);
  if (status === '0') return '已完结';
  if (status === '1') return '连载中';
  if (status) return status;
  const cs = src.creationStatus ?? src.creation_status;
  if (cs === undefined || cs === null || cs === '') return '';
  return String(cs) === '0' ? '已完结' : '连载中';
}

/** 归一化 authorProfile.books 条目 */
export function normalizeAuthorBook(raw: unknown): AuthorBook | null {
  if (!raw || typeof raw !== 'object') return null;
  const src = raw as Record<string, unknown>;
  const id = str(src.id) || str(src.bookId) || str(src.book_id);
  const title = str(src.title) || str(src.name) || str(src.book_name);
  if (!id && !title) return null;
  const book: AuthorBook = { type: 'book', id, title };
  if (str(src.author)) book.author = str(src.author);
  if (str(src.cover)) book.cover = str(src.cover);
  if (str(src.description)) book.description = str(src.description);
  if (str(src.abstract)) book.description = book.description || str(src.abstract);
  if (str(src.category)) book.category = str(src.category);
  const tags = stringList(src.tags);
  if (tags.length > 0) book.tags = tags.join(',');
  if (str(src.latestChapter)) book.latestChapter = str(src.latestChapter);
  const score = num(src.score);
  if (score !== undefined) book.score = score;
  for (const key of ['wordCount', 'readCount', 'listenCount', 'serialCount'] as const) {
    const value = num(src[key]);
    if (value !== undefined && value > 0) book[key] = value;
  }
  if (str(src.readCntText)) book.readCntText = str(src.readCntText);
  if (str(src.bookType)) book.bookType = str(src.bookType);
  if (bool(src.audio) || str(src.bookType) === '1') book.audio = true;
  if (str(src.creationStatus)) book.creationStatus = str(src.creationStatus);
  const status = statusText(src);
  if (status) book.status = status;
  return book;
}

export interface AuthorProfileData {
  userId: string;
  profile: UserProfile | null;
  books: AuthorBook[];
  total: number | null;
  hasMore: boolean;
  nextOffset: number;
}

/** 归一化 authorProfile 响应；profile 复用 userProfile 归一化并补齐 userId */
export function normalizeAuthorProfilePage(raw: unknown): AuthorProfileData {
  if (!raw || typeof raw !== 'object') {
    return { userId: '', profile: null, books: [], total: null, hasMore: false, nextOffset: 0 };
  }
  const src = raw as AuthorProfileResult & Record<string, unknown>;
  const rawProfile = src.profile && typeof src.profile === 'object' ? (src.profile as unknown as Record<string, unknown>) : null;
  const userId = str(src.userId) || str(rawProfile?.userId) || str(rawProfile?.user_id);
  let profile: UserProfile | null = null;
  if (rawProfile) {
    profile = normalizeUserProfile({ ...rawProfile, userId: str(rawProfile.userId) || userId });
  }
  const rawBooks = Array.isArray(src.books)
    ? src.books
    : Array.isArray(src.items)
      ? src.items
      : [];
  const seen = new Set<string>();
  const books: AuthorBook[] = [];
  for (const item of rawBooks) {
    const book = normalizeAuthorBook(item);
    if (!book) continue;
    const key = book.id || book.title;
    if (seen.has(key)) continue;
    seen.add(key);
    books.push(book);
  }
  const offset = num(src.offset) ?? 0;
  const rawNext = num(src.nextOffset);
  const nextOffset = rawNext !== undefined && rawNext >= 0 ? Math.floor(rawNext) : Math.max(0, offset) + books.length;
  return {
    userId,
    profile,
    books,
    total: count(src.total),
    hasMore: bool(src.hasMore),
    nextOffset,
  };
}

export interface MergedAuthorBooks {
  books: AuthorBook[];
  added: number;
  hasMore: boolean;
  nextOffset: number;
  total: number | null;
  profile: UserProfile | null;
  userId: string;
}

/** 追加作者作品页：按 id 去重；空页/全重复/offset 不前进时判停 */
export function mergeAuthorBooksPage(
  existing: readonly AuthorBook[],
  raw: unknown,
  requestOffset = 0,
): MergedAuthorBooks {
  const page = normalizeAuthorProfilePage(raw);
  const base = Array.isArray(existing) ? [...existing] : [];
  const seen = new Set(base.map((book) => book.id || book.title));
  const books = [...base];
  let added = 0;
  for (const book of page.books) {
    const key = book.id || book.title;
    if (seen.has(key)) continue;
    seen.add(key);
    books.push(book);
    added += 1;
  }
  const hasMore = page.hasMore && page.books.length > 0 && added > 0 && page.nextOffset > requestOffset;
  return { books, added, hasMore, nextOffset: page.nextOffset, total: page.total, profile: page.profile, userId: page.userId };
}

export function authorProfilePath(userId: string): string {
  return `/author/${encodeURIComponent(String(userId || '').trim())}`;
}

/* ------------------------------------------------------------------ */
/* 用户主页内容 tab（创作 / 讨论 / 作者有话说）                          */
/* ------------------------------------------------------------------ */

export const PROFILE_CONTENT_PAGE_SIZE = 20;

function normalizeTopic(raw: unknown): ProfileContentTopic | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const src = raw as Record<string, unknown>;
  const topic: ProfileContentTopic = {};
  if (str(src.id)) topic.id = str(src.id);
  if (str(src.title)) topic.title = str(src.title);
  if (str(src.content)) topic.content = str(src.content);
  if (str(src.cover)) topic.cover = str(src.cover);
  for (const key of ['timestamp', 'commentCount', 'likedCount', 'postCount'] as const) {
    const value = num(src[key]);
    if (value !== undefined) topic[key] = value;
  }
  return Object.keys(topic).length > 0 ? topic : undefined;
}

function normalizeUser(raw: unknown): ProfileContentUser | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const src = raw as Record<string, unknown>;
  const user: ProfileContentUser = {};
  if (str(src.name) || str(src.nickname)) user.name = str(src.name) || str(src.nickname);
  if (str(src.avatar)) user.avatar = str(src.avatar);
  if (str(src.userId) || str(src.user_id)) user.userId = str(src.userId) || str(src.user_id);
  return Object.keys(user).length > 0 ? user : undefined;
}

function profileItemFallbackId(type: string, src: Record<string, unknown>, content: string): string {
  const ts = str(src.timestamp);
  let hash = 0;
  for (let i = 0; i < content.length; i += 1) hash = (hash * 31 + content.charCodeAt(i)) | 0;
  return `${type}:${ts}:${Math.abs(hash).toString(36)}`;
}

/** 归一化 userProfileTab 单条内容（creation/discussion/author_post/review 共用） */
export function normalizeProfileContentItem(raw: unknown, fallbackType = 'creation'): ProfileContentItem | null {
  if (!raw || typeof raw !== 'object') return null;
  const src = raw as Record<string, unknown>;
  const declared = str(src.type).toLowerCase();
  const type = declared || fallbackType || 'creation';
  const content = str(src.content) || str(src.text);
  const id = str(src.id) || str(src.commentId) || str(src.postId) || profileItemFallbackId(type, src, content);
  if (!id && !content && !str(src.title)) return null;
  const item: ProfileContentItem = { type, id, content };
  if (str(src.title)) item.title = str(src.title);
  if (str(src.text)) item.text = str(src.text);
  const images = Array.isArray(src.images) ? src.images.map((img) => str(img)).filter(Boolean) : [];
  if (images.length > 0) item.images = images;
  const timestamp = num(src.timestamp);
  if (timestamp !== undefined) item.timestamp = timestamp;
  if (str(src.userId) || src.user_id !== undefined) item.userId = str(src.userId) || str(src.user_id);
  if (src.commentType !== undefined && src.commentType !== null && src.commentType !== '') {
    item.commentType = typeof src.commentType === 'number' ? src.commentType : str(src.commentType);
  }
  if (typeof src.liked === 'boolean') item.liked = src.liked;
  if (typeof src.authorLiked === 'boolean') item.authorLiked = src.authorLiked;
  for (const key of ['likedCount', 'replyCount', 'dataType', 'postType', 'score', 'readDuration', 'listenDuration', 'readBookCount', 'stars', 'serviceId', 'rating'] as const) {
    const value = num(src[key]);
    if (value !== undefined) item[key] = value;
  }
  const user = normalizeUser(src.user);
  if (user) item.user = user;
  const topic = normalizeTopic(src.topic);
  if (topic) item.topic = topic;
  if (str(src.groupId)) item.groupId = str(src.groupId);
  for (const key of ['bookId', 'bookTitle', 'bookAuthor', 'bookCover', 'chapterTitle'] as const) {
    const value = str(src[key]);
    if (value) item[key] = value;
  }
  const tags = stringList(src.tags);
  if (tags.length > 0) item.tags = tags;
  return item;
}

export interface NormalizedProfileSubTab extends UserProfileSubTab {
  name: string;
}

export function normalizeProfileSubTabs(raw: unknown): NormalizedProfileSubTab[] {
  if (!Array.isArray(raw)) return [];
  const out: NormalizedProfileSubTab[] = [];
  const seen = new Set<string>();
  for (const entry of raw) {
    if (!entry || typeof entry !== 'object') continue;
    const src = entry as Record<string, unknown>;
    const name = str(src.name);
    if (!name) continue;
    const tabType = num(src.tabType ?? src.tab_type);
    const total = count(src.total);
    const key = `${name}:${tabType ?? ''}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const tab: NormalizedProfileSubTab = { name };
    if (tabType !== undefined) tab.tabType = tabType;
    if (total !== null) tab.total = total;
    out.push(tab);
  }
  return out;
}

function normalizeProfileTabs(raw: unknown): UserProfileTabMeta[] {
  if (!Array.isArray(raw)) return [];
  const out: UserProfileTabMeta[] = [];
  for (const entry of raw) {
    if (!entry || typeof entry !== 'object') continue;
    const src = entry as Record<string, unknown>;
    const meta: UserProfileTabMeta = {};
    if (str(src.name)) meta.name = str(src.name);
    const tabType = num(src.tabType ?? src.tab_type);
    if (tabType !== undefined) meta.tabType = tabType;
    const total = count(src.total);
    if (total !== null) meta.total = total;
    const subs = normalizeProfileSubTabs(src.subTabs ?? src.sub_tabs);
    if (subs.length > 0) meta.subTabs = subs;
    if (Object.keys(meta).length > 0) out.push(meta);
  }
  return out;
}

export interface NormalizedProfileTabPage {
  userId: string;
  tab: string;
  tabType: number;
  items: ProfileContentItem[];
  cursor: string;
  hasMore: boolean;
  total: number | null;
  subTabs: NormalizedProfileSubTab[];
  tabs: UserProfileTabMeta[];
}

/** 归一化 userProfileTab 响应；cursor 缺失/空时 hasMore 不成立，防止死循环 */
export function normalizeUserProfileTabPage(raw: unknown, fallbackTab = 'creation'): NormalizedProfileTabPage {
  if (!raw || typeof raw !== 'object') {
    return { userId: '', tab: fallbackTab, tabType: 0, items: [], cursor: '', hasMore: false, total: null, subTabs: [], tabs: [] };
  }
  const src = raw as UserProfileTabResult & Record<string, unknown>;
  const tab = str(src.tab) || fallbackTab;
  const rawItems = Array.isArray(src.items) ? src.items : [];
  const seen = new Set<string>();
  const items: ProfileContentItem[] = [];
  for (const entry of rawItems) {
    const item = normalizeProfileContentItem(entry, tab === 'creation' ? 'creation' : tab === 'discussion' ? 'discussion' : 'author_post');
    if (!item) continue;
    const key = `${item.type}:${item.id}`;
    if (seen.has(key)) continue;
    seen.add(key);
    items.push(item);
  }
  const cursor = typeof src.cursor === 'string' ? src.cursor : '';
  const subTabs = normalizeProfileSubTabs(src.subTabs ?? src.sub_tabs);
  return {
    userId: str(src.userId),
    tab,
    tabType: num(src.tabType) ?? 0,
    items,
    cursor,
    hasMore: src.hasMore === true && cursor !== '' && items.length > 0,
    total: count(src.total),
    subTabs,
    tabs: normalizeProfileTabs(src.tabs),
  };
}

export interface MergedProfileContentPage extends NormalizedProfileTabPage {
  added: number;
}

/** 追加一页用户主页内容：按 type+id 去重；空页/全重复/cursor 不前进时判停 */
export function mergeProfileContentPage(
  existing: readonly ProfileContentItem[],
  raw: unknown,
  requestCursor = '',
  fallbackTab = 'creation',
): MergedProfileContentPage {
  const page = normalizeUserProfileTabPage(raw, fallbackTab);
  const base = Array.isArray(existing) ? [...existing] : [];
  const seen = new Set(base.map((item) => `${item.type}:${item.id}`));
  const items = [...base];
  let added = 0;
  for (const item of page.items) {
    const key = `${item.type}:${item.id}`;
    if (seen.has(key)) continue;
    seen.add(key);
    items.push(item);
    added += 1;
  }
  const advanced = page.cursor !== '' && page.cursor !== requestCursor;
  const hasMore = page.hasMore && added > 0 && advanced;
  return { ...page, items, added, hasMore };
}

/** creation 的帖子/书圈内容是否带话题 */
export function profileCommentTypeLabel(value: unknown): string {
  const raw = value === null || value === undefined ? '' : String(value).trim();
  if (!raw) return '';
  const map: Record<string, string> = {
    '1': '段评',
    '2': '章评',
    '3': '书评',
    '4': '求书',
  };
  return map[raw] || raw;
}

export function isTopicItem(item: ProfileContentItem): boolean {
  return !!(item.topic && (item.topic.id || item.topic.title || item.topic.content));
}

/**
 * 本地子分类 chips 过滤：上游子 chip 无独立请求，只按 item 的 commentType /
 * topic / type 做本地过滤；无法判断时展示全部（不伪造子分类请求）。
 */
export function filterProfileContentBySubTab(
  items: readonly ProfileContentItem[],
  subTab: NormalizedProfileSubTab | null | undefined,
): ProfileContentItem[] {
  const list = Array.isArray(items) ? [...items] : [];
  if (!subTab || !subTab.name) return list;
  const name = subTab.name.trim();
  if (!name || /全部|所有/.test(name)) return list;
  if (/话题|帖子|推书/.test(name) && !/段评|章评/.test(name)) {
    const topicItems = list.filter((item) => isTopicItem(item) || item.type === 'author_post');
    return topicItems.length > 0 ? topicItems : list;
  }
  if (subTab.tabType !== undefined) {
    const target = String(subTab.tabType);
    const matched = list.filter((item) => item.commentType !== undefined && String(item.commentType) === target);
    if (matched.length > 0) return matched;
  }
  if (/段评/.test(name)) {
    const matched = list.filter((item) => item.commentType !== undefined && String(item.commentType) === '1');
    if (matched.length > 0) return matched;
  }
  if (/章评|书评|点评/.test(name)) {
    const matched = list.filter((item) => item.commentType !== undefined && String(item.commentType) !== '1');
    if (matched.length > 0) return matched;
  }
  return list;
}

/* ------------------------------------------------------------------ */
/* 听书频道 feed（audioFeed）                                            */
/* ------------------------------------------------------------------ */

export const AUDIO_FEED_PAGE_SIZE = 12;

export interface AudioFeedCursor {
  cellId: string;
  planId: string;
  sessionId: string;
  algoType: number;
}

export interface AudioFeedParams {
  offset: number;
  cellId?: string;
  planId?: string;
  sessionId?: string;
  algoType?: number;
}

/** 归一化听书 feed 条目（复用书卡字段，type=audio） */
export function normalizeAudioFeedBook(raw: unknown): Book | null {
  if (!raw || typeof raw !== 'object') return null;
  const src = raw as Record<string, unknown>;
  const id = str(src.id) || str(src.bookId) || str(src.book_id) || str(src.audioBookId) || str(src.abookId);
  const title = str(src.title) || str(src.name) || str(src.book_name);
  if (!id && !title) return null;
  const rawStatus = str(src.status);
  const book: Book = {
    id,
    title,
    author: str(src.author) || str(src.authorName),
    cover: str(src.cover) || str(src.thumb_url) || str(src.audio_thumb_uri),
    description: str(src.description) || str(src.abstract),
    category: str(src.category),
    wordCount: num(src.wordCount) ?? 0,
    status: (rawStatus === '已完结' ? '已完结' : rawStatus === '连载中' ? '连载中' : '') as Book['status'],
    latestChapter: str(src.latestChapter),
  };
  book.type = 'audio';
  book.audio = true;
  const novelId = str(src.relatedNovelId) || str(src.related_novel_bookid) || str(src.novelId);
  if (novelId && novelId !== '0' && novelId !== id) book.novelId = novelId;
  if (str(src.bookType)) book.bookType = str(src.bookType);
  const score = num(src.score);
  if (score !== undefined) book.score = String(score);
  const readCount = num(src.readCount);
  if (readCount !== undefined) book.readCount = readCount;
  const listenCount = num(src.listenCount);
  if (listenCount !== undefined) book.listenCount = listenCount;
  if (str(src.readCntText)) book.readCntText = str(src.readCntText);
  const rawBookName = str(src.rawBookName);
  if (rawBookName) book.title = book.title || rawBookName;
  return book;
}

export interface NormalizedAudioFeedPage {
  items: Book[];
  total: number | null;
  offset: number;
  nextOffset: number;
  hasMore: boolean;
  cursor: AudioFeedCursor;
}

export function normalizeAudioFeedPage(raw: unknown): NormalizedAudioFeedPage {
  const emptyCursor: AudioFeedCursor = { cellId: '', planId: '', sessionId: '', algoType: 0 };
  if (!raw || typeof raw !== 'object') {
    return { items: [], total: null, offset: 0, nextOffset: 0, hasMore: false, cursor: emptyCursor };
  }
  const src = raw as AudioFeedResult & Record<string, unknown>;
  const rawItems = Array.isArray(src.items)
    ? src.items
    : Array.isArray(src.books)
      ? src.books
      : [];
  const seen = new Set<string>();
  const items: Book[] = [];
  for (const entry of rawItems) {
    const book = normalizeAudioFeedBook(entry);
    if (!book) continue;
    const key = book.id || book.title;
    if (seen.has(key)) continue;
    seen.add(key);
    items.push(book);
  }
  const offset = Math.max(0, Math.floor(num(src.offset) ?? 0));
  const nextRaw = num(src.nextOffset);
  const nextOffset = nextRaw !== undefined && nextRaw >= 0 ? Math.floor(nextRaw) : offset + items.length;
  const cursor: AudioFeedCursor = {
    cellId: str(src.cellId),
    planId: str(src.planId),
    sessionId: str(src.sessionId),
    algoType: Math.floor(num(src.algoType) ?? 0),
  };
  return {
    items,
    total: count(src.total),
    offset,
    nextOffset,
    hasMore: bool(src.hasMore),
    cursor,
  };
}

/** 翻页请求参数：首屏 offset=0 且不带 cellId；下一页必须带上一页返回的 cellId 等 */
export function buildAudioFeedParams(
  cursor: AudioFeedCursor | null | undefined,
  nextOffset: number,
  isFirstPage = false,
): AudioFeedParams {
  if (isFirstPage || !cursor || !cursor.cellId) {
    return { offset: 0 };
  }
  const offset = Number.isFinite(nextOffset) && nextOffset > 0 ? Math.floor(nextOffset) : 0;
  const params: AudioFeedParams = { offset, cellId: cursor.cellId };
  if (cursor.planId) params.planId = cursor.planId;
  if (cursor.sessionId) params.sessionId = cursor.sessionId;
  if (Number.isFinite(cursor.algoType) && cursor.algoType > 0) params.algoType = cursor.algoType;
  return params;
}

export interface MergedAudioFeedPage extends NormalizedAudioFeedPage {
  added: number;
}

/** 追加听书 feed 一页：按 id 去重；无 cellId / 空页 / 全重复 / offset 不前进时判停 */
export function mergeAudioFeedPage(
  existing: readonly Book[],
  raw: unknown,
  requestOffset = 0,
  prevCursor?: AudioFeedCursor | null,
): MergedAudioFeedPage {
  const page = normalizeAudioFeedPage(raw);
  const base = Array.isArray(existing) ? [...existing] : [];
  const seen = new Set(base.map((book) => book.id || book.title));
  const items = [...base];
  let added = 0;
  for (const book of page.items) {
    const key = book.id || book.title;
    if (seen.has(key)) continue;
    seen.add(key);
    items.push(book);
    added += 1;
  }
  const cursor: AudioFeedCursor = {
    cellId: page.cursor.cellId || str(prevCursor?.cellId),
    planId: page.cursor.planId || str(prevCursor?.planId),
    sessionId: page.cursor.sessionId || str(prevCursor?.sessionId),
    algoType: page.cursor.algoType || (Number.isFinite(prevCursor?.algoType) ? Number(prevCursor?.algoType) : 0),
  };
  const advanced = page.nextOffset > requestOffset;
  const hasMore = page.hasMore && page.items.length > 0 && added > 0 && advanced && cursor.cellId !== '';
  return {
    items,
    added,
    total: page.total,
    offset: page.offset,
    nextOffset: page.nextOffset,
    hasMore,
    cursor,
  };
}

export function audioFeedItemHref(book: Pick<Book, 'id' | 'novelId'>): string {
  const id = book.id || book.novelId || '';
  return `/reader/${encodeURIComponent(id)}?listen=1`;
}

/**
 * 发现页听书区块：听书榜（主）与听书频道 feed（补充）合并去重。
 * 榜单项在前（最多 primaryLimit 条），频道补充项在后；按 id/title 去重。
 */
export function mergeHomeAudioBooks(
  primary: readonly Book[],
  secondary: readonly Book[],
  primaryLimit = 8,
): Book[] {
  const out: Book[] = [];
  const seen = new Set<string>();
  const push = (book: Book | null | undefined) => {
    if (!book) return;
    const key = String(book.id || book.title || '').trim();
    if (!key || seen.has(key)) return;
    seen.add(key);
    out.push(book);
  };
  const limit = Number.isFinite(primaryLimit) && primaryLimit > 0 ? Math.floor(primaryLimit) : 0;
  for (const book of primary.slice(0, limit)) push(book);
  for (const book of secondary) push(book);
  return out;
}

/* ------------------------------------------------------------------ */
/* 榜单：v75 新榜单分组 + 条目类型归一                                    */
/* ------------------------------------------------------------------ */

export type RankItemKind = 'book' | 'drama' | 'manju' | 'author';

export function rankItemKind(item: unknown): RankItemKind {
  if (!item || typeof item !== 'object') return 'book';
  const src = item as Record<string, unknown>;
  const raw = str(src.type).toLowerCase();
  if (raw === 'author' || raw === 'drama' || raw === 'manju' || raw === 'book') {
    return raw as RankItemKind;
  }
  if (bool(src.isAuthor) || str(src.authorId)) return 'author';
  if (bool(src.manju)) return 'manju';
  if (bool(src.drama) || str(src.seriesId)) return 'drama';
  return 'book';
}

export function rankItemTitle(item: unknown): string {
  if (!item || typeof item !== 'object') return '';
  const src = item as Record<string, unknown>;
  return str(src.title) || str(src.name) || str(src.bookTitle) || str(src.author);
}

export function rankItemCover(item: unknown): string {
  if (!item || typeof item !== 'object') return '';
  const src = item as Record<string, unknown>;
  return str(src.cover) || str(src.avatar) || str(src.coverUrl);
}

export function rankItemTags(item: unknown): string[] {
  if (!item || typeof item !== 'object') return [];
  return stringList((item as Record<string, unknown>).tags);
}

export function rankItemHref(item: unknown): string {
  if (!item || typeof item !== 'object') return '/';
  const src = item as Record<string, unknown>;
  const kind = rankItemKind(src);
  if (kind === 'author') {
    const id = str(src.authorId) || str(src.id);
    return `/author/${encodeURIComponent(id)}`;
  }
  if (kind === 'drama' || kind === 'manju') {
    const id = str(src.seriesId) || str(src.vid) || str(src.id);
    return `/drama/${encodeURIComponent(id)}`;
  }
  return `/book/${encodeURIComponent(str(src.id))}`;
}

export type RankBoardGroupKey = 'classic' | 'novel' | 'publish' | 'drama' | 'manju' | 'audio' | 'short' | 'home' | 'other';

export interface RankBoardGroup {
  key: RankBoardGroupKey;
  label: string;
  boards: RankBoardMeta[];
}

export function rankBoardGroupKey(meta: Pick<RankBoardMeta, 'id' | 'group'>): RankBoardGroupKey {
  const id = String(meta.id || '').trim().toLowerCase();
  const group = String(meta.group || '').trim().toLowerCase();
  // 听书榜并进「小说」组，作为小说组二级 tab 的最后一项
  if (id === 'audio_hot') return 'novel';
  if (group === 'v75') {
    if (id.startsWith('novel_')) return 'novel';
    if (id.startsWith('publish')) return 'publish';
    if (id.startsWith('drama_')) return 'drama';
    if (id.startsWith('manju_')) return 'manju';
    if (id.startsWith('audio')) return 'audio';
    if (id.startsWith('short_story')) return 'short';
    if (id.startsWith('home_')) return 'home';
    return 'other';
  }
  return 'classic';
}

const RANK_GROUP_LABELS: Record<RankBoardGroupKey, string> = {
  classic: '经典榜单',
  novel: '小说',
  publish: '出版',
  drama: '短剧',
  manju: '漫剧',
  audio: '听书',
  short: '短篇',
  home: '书城首页',
  other: '其他',
};

const RANK_GROUP_ORDER: RankBoardGroupKey[] = ['home', 'classic', 'novel', 'publish', 'drama', 'manju', 'audio', 'short', 'other'];

const HOME_GROUP_TAB_LABELS: Record<string, string> = {
  home_finish: '完本',
  home_peak: '巅峰',
  home_new: '新书',
  home_manju: '漫剧',
  home_drama: '短剧',
};

/** 书城首页组二级 tab 名称：去掉「首页」前缀和末尾「榜」字，其它组保持原名 */
export function homeGroupTabLabel(board: Pick<RankBoardMeta, 'id' | 'name'>): string {
  const id = String(board.id || '').trim().toLowerCase();
  if (HOME_GROUP_TAB_LABELS[id]) return HOME_GROUP_TAB_LABELS[id];
  const name = String(board.name || '').trim();
  if (name.startsWith('首页')) {
    const stripped = name.replace(/^首页/, '').replace(/榜$/, '').trim();
    if (stripped) return stripped;
  }
  return name;
}

/** 把 rankBoards 按书城首页/经典/小说/出版/短剧/漫剧/听书/短篇分组（空组不返回；小说组里听书榜排最后） */
export function groupRankBoards(boards: readonly RankBoardMeta[]): RankBoardGroup[] {
  const buckets = new Map<RankBoardGroupKey, RankBoardMeta[]>();
  for (const meta of Array.isArray(boards) ? boards : []) {
    if (!meta || !str(meta.id)) continue;
    const key = rankBoardGroupKey(meta);
    const list = buckets.get(key) || [];
    list.push(meta);
    buckets.set(key, list);
  }
  return RANK_GROUP_ORDER.filter((key) => (buckets.get(key)?.length || 0) > 0).map((key) => {
    const list = buckets.get(key) || [];
    if (key === 'novel') {
      return {
        key,
        label: RANK_GROUP_LABELS[key],
        boards: [...list.filter((b) => b.id !== 'audio_hot'), ...list.filter((b) => b.id === 'audio_hot')],
      };
    }
    return { key, label: RANK_GROUP_LABELS[key], boards: list };
  });
}

/** 归一化 rankBoard 返回的条目（保留 Book 兼容字段，补 author 字段） */
export function normalizeRankItem(raw: unknown): RankBoardItem | null {
  if (!raw || typeof raw !== 'object') return null;
  const src = raw as Record<string, unknown>;
  const kind = rankItemKind(src);
  const id = str(src.id) || str(src.authorId) || str(src.seriesId) || str(src.vid);
  const title = rankItemTitle(src);
  if (!id && !title) return null;
  const item: RankBoardItem = {
    ...(src as unknown as RankBoardItem),
    id,
    title,
    type: kind as unknown as RankBoardItem['type'],
  };
  if (str(src.author)) item.author = str(src.author);
  if (str(src.cover)) item.cover = str(src.cover);
  if (str(src.avatar)) item.avatar = str(src.avatar);
  if (str(src.bookTitle)) item.bookTitle = str(src.bookTitle);
  if (str(src.authorId)) item.authorId = str(src.authorId);
  const tags = stringList(src.tags);
  if (tags.length > 0) item.tags = tags;
  if (str(src.description)) item.description = str(src.description);
  const playCount = num(src.playCount);
  if (playCount !== undefined) item.playCount = playCount;
  const episodeCount = num(src.episodeCount);
  if (episodeCount !== undefined) item.episodeCount = episodeCount;
  return item;
}
