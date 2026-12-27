/**
 * 消息中心 / 社区广场的只读数据层。
 *
 * - 所有真实请求都走 ws.ts 的 call()（可注入 caller 供单测断言参数）；
 * - 归一化、时间格式化与分页合并都是纯函数，不依赖 DOM / 网络，供页面与
 *   `node --test` 直接复用；
 * - 所有接口返回都按「缺失/ null / 空数组也安全」处理，页面不会因为字段缺失白屏。
 */
import { call } from './ws.ts';

export type MessageCaller = <T>(method: string, params?: Record<string, unknown>) => Promise<T>;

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

function optCount(value: unknown): number | undefined {
  if (value === undefined || value === null || value === '') return undefined;
  return toCount(value, 0);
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

function toStringList(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.map((entry) => toText(entry).trim()).filter(Boolean);
}

function toRawList(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

// ---- 类型 ----

export interface UnreadCounts {
  total: number;
  group: number;
  comments: number;
  topics: number;
  likes: number;
  fans: number;
  notifications: number;
}

export interface MessageSummary {
  title: string;
  summary: string;
  time: number;
  unread: boolean;
  count: number;
}

export interface GroupsSummary extends MessageSummary {
  conversationId: string;
  avatar: string;
}

export interface FansSummary {
  title: string;
  summary: string;
  time: number;
  unread: boolean;
}

export interface UgcUnread {
  commentsUnread: number;
  topicsUnread: number;
  likesUnread: number;
}

export interface MessageCenterData {
  unread: UnreadCounts;
  notificationsSummary: MessageSummary;
  groupsSummary: GroupsSummary;
  fansSummary: FansSummary;
  ugc: UgcUnread;
}

export type MessageKind = 'notifications' | 'comments' | 'topics' | 'likes' | 'fans' | 'groups';

export interface MessageItem {
  id: string;
  kind: string;
  title: string;
  text: string;
  senderName: string;
  senderAvatar: string;
  time: number;
  cover: string;
  images: string[];
  unread: boolean;
  conversationId: string;
  groupId: string;
  schema: string;
}

export interface MessageListResult {
  items: MessageItem[];
  cursor: string;
  hasMore: boolean;
  total: number;
}

export interface ImGroup {
  id: string;
  name: string;
  avatar: string;
  summary: string;
  latestSender: string;
  time: number;
  unread: number;
  memberCount: number;
}

export interface ImGroupsResult {
  groups: ImGroup[];
  cursor: string;
  hasMore: boolean;
}

export type ImMessageType = 'text' | 'image' | 'sticker' | 'system' | 'unknown';

export interface ImMessage {
  id: string;
  senderId: string;
  senderName: string;
  senderAvatar: string;
  text: string;
  type: ImMessageType;
  imageUrl: string;
  time: number;
}

export interface ImMessagesResult {
  messages: ImMessage[];
  cursor: string;
  hasMore: boolean;
}

export type FeedItemType = 'post' | 'topic' | 'booklist' | 'banner';

export interface FeedBook {
  id: string;
  title: string;
  author: string;
  cover: string;
}

export interface FeedItem {
  type: FeedItemType;
  id: string;
  title: string;
  text: string;
  authorName: string;
  authorAvatar: string;
  cover: string;
  replyCount: number;
  diggCount: number;
  createTime: number;
  images: string[];
  books: FeedBook[];
  schema: string;
  forumId: string;
}

export interface PostItem extends FeedItem {
  collectCount: number;
  forumTitle: string;
  forumCover: string;
  forumSchema: string;
}

export interface PlazaCell {
  name: string;
  showType: string;
  items: FeedItem[];
}

export interface PlazaFeedResult {
  sessionId: string;
  nextOffset: number;
  hasMore: boolean;
  cells: PlazaCell[];
}

export interface PostComment {
  id: string;
  text: string;
  authorName: string;
  authorAvatar: string;
  time: number;
  likeCount: number;
  replyCount: number;
  images: string[];
}

export interface CommentListResult {
  items: PostComment[];
  cursor: string;
  hasMore: boolean;
  total: number;
}

export interface PostDetailData {
  post: PostItem | null;
  comments: CommentListResult;
}

export interface PagedData<T> {
  items: T[];
  cursor: string;
  hasMore: boolean;
  total: number;
}

export interface PlazaFeedState {
  sessionId: string;
  nextOffset: number;
  hasMore: boolean;
  items: FeedItem[];
}

export interface ImMediaView {
  /** 是图片/贴纸消息（含缺少 url 的情况） */
  isMedia: boolean;
  /** 非空时调用方应渲染图片；空表示使用 fallbackText 占位 */
  imageSrc: string;
  /** 图片占位文本（[图片]/[表情]）或普通消息正文 */
  fallbackText: string;
}

// ---- 参数构造 ----

export interface MessageCenterParams {
  refresh?: boolean;
}

export interface MessageListParams {
  kind: MessageKind;
  cursor?: string;
  count?: number;
  refresh?: boolean;
}

export interface ImGroupsParams {
  cursor?: string;
  limit?: number;
  refresh?: boolean;
}

export interface ImMessagesParams {
  conversationId: string;
  conversationShortId?: string;
  conversationType?: number;
  direction?: number;
  anchorIndex?: number;
  limit?: number;
  cursor?: string;
}

export interface PlazaFeedParams {
  refresh?: boolean;
}

export interface PlazaMoreParams {
  sessionId?: string;
  nextOffset?: number;
  cellId?: string;
  cellSubId?: string;
  limit?: number;
}

export interface PostDetailParams {
  postId: string;
}

export interface PostCommentsParams {
  postId: string;
  cursor?: string;
  count?: number;
}

export function messageCenterParams(input: MessageCenterParams = {}): Record<string, unknown> {
  return input.refresh ? { refresh: true } : {};
}

export function messageListParams(input: MessageListParams): Record<string, unknown> {
  const params: Record<string, unknown> = { kind: input.kind };
  if (input.cursor) params.cursor = input.cursor;
  if (input.count !== undefined && Number.isFinite(input.count)) params.count = input.count;
  if (input.refresh) params.refresh = true;
  return params;
}

export function imGroupsParams(input: ImGroupsParams = {}): Record<string, unknown> {
  const params: Record<string, unknown> = {};
  if (input.cursor) params.cursor = input.cursor;
  if (input.limit !== undefined && Number.isFinite(input.limit)) params.limit = input.limit;
  if (input.refresh) params.refresh = true;
  return params;
}

export function imMessagesParams(input: ImMessagesParams): Record<string, unknown> {
  const params: Record<string, unknown> = {
    conversationId: input.conversationId,
    direction: input.direction ?? 3,
    limit: input.limit ?? 20,
  };
  if (input.conversationShortId) params.conversationShortId = input.conversationShortId;
  if (input.conversationType !== undefined && Number.isFinite(input.conversationType)) {
    params.conversationType = input.conversationType;
  }
  if (input.anchorIndex !== undefined && Number.isFinite(input.anchorIndex)) {
    params.anchorIndex = input.anchorIndex;
  }
  if (input.cursor) params.cursor = input.cursor;
  return params;
}

export function plazaFeedParams(input: PlazaFeedParams = {}): Record<string, unknown> {
  return input.refresh ? { refresh: true } : {};
}

export function plazaMoreParams(input: PlazaMoreParams = {}): Record<string, unknown> {
  const params: Record<string, unknown> = {};
  if (input.sessionId) params.sessionId = input.sessionId;
  if (input.nextOffset !== undefined && Number.isFinite(input.nextOffset)) params.nextOffset = input.nextOffset;
  if (input.cellId) params.cellId = input.cellId;
  if (input.cellSubId) params.cellSubId = input.cellSubId;
  if (input.limit !== undefined && Number.isFinite(input.limit)) params.limit = input.limit;
  return params;
}

export function postDetailParams(input: PostDetailParams): Record<string, unknown> {
  return { postId: input.postId };
}

export function postCommentsParams(input: PostCommentsParams): Record<string, unknown> {
  const params: Record<string, unknown> = { postId: input.postId };
  if (input.cursor) params.cursor = input.cursor;
  if (input.count !== undefined && Number.isFinite(input.count)) params.count = input.count;
  return params;
}

// ---- 响应归一化 ----

export function normalizeMessageCenter(raw: unknown): MessageCenterData {
  const src = asRecord(raw);
  const unreadRaw = asRecord(src.unread);

  const notificationsSummary: MessageSummary = normalizeSummary(src.notificationsSummary, '系统通知');
  const groupsRaw = asRecord(src.groupsSummary);
  const groupsBase = normalizeSummary(groupsRaw, '群聊');
  const groupsSummary: GroupsSummary = {
    ...groupsBase,
    conversationId: toText(groupsRaw.conversationId),
    avatar: toText(groupsRaw.avatar),
  };
  const fansBase = normalizeSummary(src.fansSummary, '粉丝');
  const fansSummary: FansSummary = {
    title: fansBase.title,
    summary: fansBase.summary,
    time: fansBase.time,
    unread: fansBase.unread,
  };
  const ugcRaw = asRecord(src.ugc);

  const notifications = optCount(unreadRaw.notifications)
    ?? (notificationsSummary.unread ? Math.max(1, notificationsSummary.count) : 0);
  const group = optCount(unreadRaw.group)
    ?? (groupsSummary.unread ? Math.max(1, groupsSummary.count) : 0);
  const comments = optCount(unreadRaw.comments) ?? toCount(ugcRaw.commentsUnread);
  const topics = optCount(unreadRaw.topics) ?? toCount(ugcRaw.topicsUnread);
  const likes = optCount(unreadRaw.likes) ?? toCount(ugcRaw.likesUnread);
  const fans = optCount(unreadRaw.fans) ?? (fansSummary.unread ? 1 : 0);
  const explicitTotal = optCount(unreadRaw.total);
  const sum = group + comments + topics + likes + fans + notifications;
  const total = explicitTotal !== undefined && explicitTotal > 0 ? explicitTotal : sum;

  return {
    unread: { total, group, comments, topics, likes, fans, notifications },
    notificationsSummary,
    groupsSummary,
    fansSummary,
    ugc: {
      commentsUnread: optCount(ugcRaw.commentsUnread) ?? comments,
      topicsUnread: optCount(ugcRaw.topicsUnread) ?? topics,
      likesUnread: optCount(ugcRaw.likesUnread) ?? likes,
    },
  };
}

function normalizeSummary(raw: unknown, titleFallback: string): MessageSummary {
  const src = asRecord(raw);
  const count = toCount(src.count);
  const unread = toBool(src.unread) || (src.unread === undefined && count > 0);
  return {
    title: toText(src.title).trim() || titleFallback,
    summary: toText(src.summary),
    time: toCount(src.time),
    unread,
    count,
  };
}

export function normalizeMessageItem(raw: unknown): MessageItem | null {
  const src = asRecord(raw);
  if (Object.keys(src).length === 0) return null;
  const meaningful = Object.values(src).some((value) => value !== null && value !== undefined && value !== '');
  if (!meaningful) return null;
  return {
    id: toText(src.id),
    kind: toText(src.kind),
    title: toText(src.title),
    text: toText(src.text),
    senderName: toText(src.senderName),
    senderAvatar: toText(src.senderAvatar),
    time: toCount(src.time),
    cover: toText(src.cover),
    images: toStringList(src.images),
    unread: toBool(src.unread),
    conversationId: toText(src.conversationId),
    groupId: toText(src.groupId),
    schema: toText(src.schema),
  };
}

export function normalizeMessageList(raw: unknown): MessageListResult {
  const src = asRecord(raw);
  const items = toRawList(src.items)
    .map(normalizeMessageItem)
    .filter((item): item is MessageItem => !!item);
  return {
    items,
    cursor: toText(src.cursor),
    hasMore: toBool(src.hasMore),
    total: src.total === undefined || src.total === null ? items.length : toCount(src.total),
  };
}

export function normalizeImGroup(raw: unknown): ImGroup | null {
  const src = asRecord(raw);
  if (Object.keys(src).length === 0) return null;
  return {
    id: toText(src.id),
    name: toText(src.name),
    avatar: toText(src.avatar),
    summary: toText(src.summary),
    latestSender: toText(src.latestSender),
    time: toCount(src.time),
    unread: toCount(src.unread),
    memberCount: toCount(src.memberCount),
  };
}

export function normalizeImGroups(raw: unknown): ImGroupsResult {
  const src = asRecord(raw);
  const groups = toRawList(src.groups)
    .map(normalizeImGroup)
    .filter((group): group is ImGroup => !!group);
  return {
    groups,
    cursor: toText(src.cursor),
    hasMore: toBool(src.hasMore),
  };
}

const IM_MESSAGE_TYPES: ImMessageType[] = ['text', 'image', 'sticker', 'system', 'unknown'];

export function normalizeImMessage(raw: unknown): ImMessage | null {
  const src = asRecord(raw);
  if (Object.keys(src).length === 0) return null;
  const rawType = toText(src.type) as ImMessageType;
  const type = IM_MESSAGE_TYPES.includes(rawType) ? rawType : 'unknown';
  return {
    id: toText(src.id),
    senderId: toText(src.senderId),
    senderName: toText(src.senderName),
    senderAvatar: toText(src.senderAvatar),
    text: toText(src.text),
    type,
    imageUrl: toText(src.imageUrl) || toText(src.image_url),
    time: toCount(src.time),
  };
}

export function normalizeImMessages(raw: unknown): ImMessagesResult {
  const src = asRecord(raw);
  const messages = toRawList(src.messages)
    .map(normalizeImMessage)
    .filter((message): message is ImMessage => !!message);
  return {
    messages,
    cursor: toText(src.cursor),
    hasMore: toBool(src.hasMore),
  };
}

const FEED_TYPES: FeedItemType[] = ['post', 'topic', 'booklist', 'banner'];

function normalizeFeedType(value: unknown): FeedItemType | null {
  const text = toText(value) as FeedItemType;
  return FEED_TYPES.includes(text) ? text : null;
}

function normalizeFeedBook(raw: unknown): FeedBook | null {
  const src = asRecord(raw);
  if (Object.keys(src).length === 0) return null;
  const book: FeedBook = {
    id: toText(src.id),
    title: toText(src.title),
    author: toText(src.author),
    cover: toText(src.cover),
  };
  return book.id || book.title ? book : null;
}

export function normalizeFeedItem(raw: unknown): FeedItem | null {
  const src = asRecord(raw);
  const type = normalizeFeedType(src.type);
  if (!type) return null;
  const books = toRawList(src.books)
    .map(normalizeFeedBook)
    .filter((book): book is FeedBook => !!book);
  return {
    type,
    id: toText(src.id),
    title: toText(src.title),
    text: toText(src.text),
    authorName: toText(src.authorName),
    authorAvatar: toText(src.authorAvatar),
    cover: toText(src.cover),
    replyCount: toCount(src.replyCount),
    diggCount: toCount(src.diggCount),
    createTime: toCount(src.createTime),
    images: toStringList(src.images),
    books,
    schema: toText(src.schema),
    forumId: toText(src.forumId),
  };
}

export function normalizePlazaFeed(raw: unknown): PlazaFeedResult {
  const src = asRecord(raw);
  const cells: PlazaCell[] = toRawList(src.cells)
    .map((rawCell) => {
      const cell = asRecord(rawCell);
      const items = toRawList(cell.items)
        .map(normalizeFeedItem)
        .filter((item): item is FeedItem => !!item);
      return {
        name: toText(cell.name),
        showType: toText(cell.showType),
        items,
      };
    })
    .filter((cell) => cell.items.length > 0 || cell.name);
  return {
    sessionId: toText(src.sessionId),
    nextOffset: toCount(src.nextOffset),
    hasMore: toBool(src.hasMore),
    cells,
  };
}

function normalizePostItem(raw: unknown): PostItem | null {
  const base = normalizeFeedItem(raw);
  if (!base) return null;
  const src = asRecord(raw);
  return {
    ...base,
    collectCount: toCount(src.collectCount),
    forumTitle: toText(src.forumTitle),
    forumCover: toText(src.forumCover),
    forumSchema: toText(src.forumSchema),
  };
}

export function normalizePostComment(raw: unknown): PostComment | null {
  const src = asRecord(raw);
  if (Object.keys(src).length === 0) return null;
  return {
    id: toText(src.id),
    text: toText(src.text),
    authorName: toText(src.authorName),
    authorAvatar: toText(src.authorAvatar),
    time: toCount(src.time),
    likeCount: toCount(src.likeCount),
    replyCount: toCount(src.replyCount),
    images: toStringList(src.images),
  };
}

export function normalizeCommentList(raw: unknown): CommentListResult {
  const src = asRecord(raw);
  const items = toRawList(src.items)
    .map(normalizePostComment)
    .filter((item): item is PostComment => !!item);
  return {
    items,
    cursor: toText(src.cursor),
    hasMore: toBool(src.hasMore),
    total: src.total === undefined || src.total === null ? items.length : toCount(src.total),
  };
}

export function normalizePostDetail(raw: unknown): PostDetailData {
  const src = asRecord(raw);
  const postRaw = src.post;
  const post = postRaw === undefined || postRaw === null ? null : normalizePostItem(postRaw);
  return {
    post,
    comments: normalizeCommentList(src.comments),
  };
}

// ---- 纯逻辑辅助 ----

const pad2 = (value: number) => String(value).padStart(2, '0');

/**
 * Unix 秒 -> 本地化相对时间：
 * 刚刚 / N分钟前 / N小时前 / 昨天 / MM-DD / YYYY-MM-DD；0 或非法值返回空串。
 */
export function formatRelativeTime(timeSec: number, nowMs: number = Date.now()): string {
  const sec = Number(timeSec);
  if (!Number.isFinite(sec) || sec <= 0) return '';
  const ms = sec * 1000;
  const diff = nowMs - ms;
  if (!Number.isFinite(diff)) return '';
  const minute = 60_000;
  const hour = 60 * minute;
  if (diff < minute) return '刚刚';
  if (diff < hour) return `${Math.floor(diff / minute)}分钟前`;

  const date = new Date(ms);
  const now = new Date(nowMs);
  const sameDay =
    date.getFullYear() === now.getFullYear()
    && date.getMonth() === now.getMonth()
    && date.getDate() === now.getDate();
  if (sameDay) return `${Math.floor(diff / hour)}小时前`;

  const yesterday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
  if (
    date.getFullYear() === yesterday.getFullYear()
    && date.getMonth() === yesterday.getMonth()
    && date.getDate() === yesterday.getDate()
  ) {
    return '昨天';
  }
  if (date.getFullYear() === now.getFullYear()) {
    return `${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
  }
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
}

/** 未读角标文案：0 不显示，1-99 原样，超过 99 显示 99+ */
export function unreadBadgeText(total: number): string {
  const n = Math.floor(Number(total));
  if (!Number.isFinite(n) || n <= 0) return '';
  return n > 99 ? '99+' : String(n);
}

/** 图片/贴纸消息缺少 url 或加载失败时的占位文本 */
export function imMessagePlaceholder(type: string): string {
  if (type === 'image') return '[图片]';
  if (type === 'sticker') return '[表情]';
  return '';
}

/** 群聊消息的展示方式：图片/贴纸返回 isMedia（无 url 时用占位符），文本返回正文 */
export function imMediaView(
  message: Pick<ImMessage, 'type' | 'text' | 'imageUrl'>,
): ImMediaView {
  const isMedia = message.type === 'image' || message.type === 'sticker';
  if (!isMedia) {
    return { isMedia: false, imageSrc: '', fallbackText: String(message.text || '') };
  }
  const imageSrcValue = String(message.imageUrl || '').trim();
  return {
    isMedia: true,
    imageSrc: imageSrcValue,
    fallbackText: imMessagePlaceholder(message.type),
  };
}

function defaultKeyOf(item: unknown): string {
  const record = asRecord(item);
  return toText(record.id);
}

/**
 * 追加分页结果：按 key 去重；若本次返回空数组（或全是重复项），
 * 强制 hasMore=false，避免「hasMore 但 items 为空」时反复请求同一页。
 */
export function mergePagedData<T>(
  previous: PagedData<T>,
  incoming: PagedData<T>,
  keyOf: (item: T) => string = defaultKeyOf,
): PagedData<T> {
  const seen = new Set(previous.items.map(keyOf).filter(Boolean));
  const appended: T[] = [];
  for (const item of incoming.items) {
    const key = keyOf(item);
    if (key && seen.has(key)) continue;
    if (key) seen.add(key);
    appended.push(item);
  }
  return {
    items: [...previous.items, ...appended],
    cursor: incoming.cursor || previous.cursor,
    hasMore: incoming.hasMore && incoming.items.length > 0 && appended.length > 0,
    total: incoming.total || previous.total,
  };
}

/** 群聊「加载更早消息」：把旧消息按 key 去重后前置；空页/全重复时停止继续加载 */
export function mergeOlderData<T>(
  previous: PagedData<T>,
  incoming: PagedData<T>,
  keyOf: (item: T) => string = defaultKeyOf,
): PagedData<T> {
  const seen = new Set(previous.items.map(keyOf).filter(Boolean));
  const prepended: T[] = [];
  for (const item of incoming.items) {
    const key = keyOf(item);
    if (key && seen.has(key)) continue;
    if (key) seen.add(key);
    prepended.push(item);
  }
  return {
    items: [...prepended, ...previous.items],
    cursor: incoming.cursor || previous.cursor,
    hasMore: incoming.hasMore && incoming.items.length > 0 && prepended.length > 0,
    total: previous.total,
  };
}

/** 列表是否还有可继续加载的下一页（空列表不显示「加载更多」） */
export function canLoadMoreItems(page: Pick<PagedData<unknown>, 'hasMore' | 'items'> | null): boolean {
  return !!page && page.hasMore && page.items.length > 0;
}

export function feedItemKey(item: FeedItem): string {
  return `${item.type}:${item.id || item.title || item.createTime}`;
}

export function flattenPlazaItems(cells: PlazaCell[]): FeedItem[] {
  const items: FeedItem[] = [];
  for (const cell of cells) {
    for (const item of cell.items) {
      if (item.type === 'banner' && !item.cover) continue;
      items.push(item);
    }
  }
  return items;
}

export function plazaStateFromFeed(feed: PlazaFeedResult): PlazaFeedState {
  const items = flattenPlazaItems(feed.cells);
  return {
    sessionId: feed.sessionId,
    nextOffset: feed.nextOffset,
    hasMore: feed.hasMore && items.length > 0,
    items,
  };
}

export function appendPlazaPage(previous: PlazaFeedState, next: PlazaFeedResult): PlazaFeedState {
  const incoming = flattenPlazaItems(next.cells);
  const seen = new Set(previous.items.map(feedItemKey));
  const appended = incoming.filter((item) => {
    const key = feedItemKey(item);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  return {
    sessionId: next.sessionId || previous.sessionId,
    nextOffset: next.nextOffset > 0 ? next.nextOffset : previous.nextOffset,
    hasMore: next.hasMore && incoming.length > 0 && appended.length > 0,
    items: [...previous.items, ...appended],
  };
}

export function canLoadMorePlaza(state: Pick<PlazaFeedState, 'hasMore' | 'items'> | null): boolean {
  return !!state && state.hasMore && state.items.length > 0;
}

export function errorText(err: unknown, fallback = '加载失败'): string {
  if (err instanceof Error && err.message) return err.message;
  if (typeof err === 'string' && err.trim()) return err.trim();
  return fallback;
}

// ---- WS 调用（统一走 call()） ----

export async function messageCenter(
  params: MessageCenterParams = {},
  caller: MessageCaller = call,
): Promise<MessageCenterData> {
  const raw = await caller<unknown>('messageCenter', messageCenterParams(params));
  return normalizeMessageCenter(raw);
}

export async function messageList(
  params: MessageListParams,
  caller: MessageCaller = call,
): Promise<MessageListResult> {
  const raw = await caller<unknown>('messageList', messageListParams(params));
  return normalizeMessageList(raw);
}

export async function imGroups(
  params: ImGroupsParams = {},
  caller: MessageCaller = call,
): Promise<ImGroupsResult> {
  const raw = await caller<unknown>('imGroups', imGroupsParams(params));
  return normalizeImGroups(raw);
}

export async function imMessages(
  params: ImMessagesParams,
  caller: MessageCaller = call,
): Promise<ImMessagesResult> {
  const raw = await caller<unknown>('imMessages', imMessagesParams(params));
  return normalizeImMessages(raw);
}

export async function plazaFeed(
  params: PlazaFeedParams = {},
  caller: MessageCaller = call,
): Promise<PlazaFeedResult> {
  const raw = await caller<unknown>('plazaFeed', plazaFeedParams(params));
  return normalizePlazaFeed(raw);
}

export async function plazaMore(
  params: PlazaMoreParams = {},
  caller: MessageCaller = call,
): Promise<PlazaFeedResult> {
  const raw = await caller<unknown>('plazaMore', plazaMoreParams(params));
  return normalizePlazaFeed(raw);
}

export async function postDetail(
  params: PostDetailParams,
  caller: MessageCaller = call,
): Promise<PostDetailData> {
  const raw = await caller<unknown>('postDetail', postDetailParams(params));
  return normalizePostDetail(raw);
}

export async function postComments(
  params: PostCommentsParams,
  caller: MessageCaller = call,
): Promise<CommentListResult> {
  const raw = await caller<unknown>('postComments', postCommentsParams(params));
  return normalizeCommentList(raw);
}
