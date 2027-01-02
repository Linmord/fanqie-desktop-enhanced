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

export type ImMessageType = 'text' | 'image' | 'sticker' | 'share' | 'system' | 'unknown';

export interface ImShare {
  title: string;
  abstract: string;
  author: string;
  bookName: string;
  bookId: string;
  coverUrl: string;
  url: string;
  /** 章节/条目 id（item_info.item_id）；存在时优先直达对应章节 */
  itemId?: string;
  /** 可选章节名 */
  chapterTitle?: string;
}

export type ShareTargetKind = 'reader' | 'book' | 'external';

export interface ShareTarget {
  kind: ShareTargetKind;
  /** 站内跳转路径（reader/book） */
  path?: string;
  /** 外部链接（仅 http/https） */
  url?: string;
}

export interface ImMessage {
  id: string;
  senderId: string;
  senderName: string;
  senderAvatar: string;
  text: string;
  type: ImMessageType;
  imageUrl: string;
  time: number;
  share?: ImShare;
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

export interface FeedAuthor {
  userId?: string;
  id?: string;
  nickname?: string;
  name?: string;
  avatar?: string;
  encodeUserId?: string;
}

export interface FeedItem {
  type: FeedItemType;
  /** r4 实体类型：post / topic（兼容旧 type） */
  kind?: string;
  id: string;
  /** 帖子 id（kind=post 时与 id 相同） */
  postId?: string;
  /** 话题 id（kind=topic 时填充） */
  topicId?: string;
  title: string;
  text: string;
  authorName: string;
  authorAvatar: string;
  author?: FeedAuthor;
  user?: FeedAuthor;
  /** 作者可读数值 userId（可能为编码串） */
  authorId?: string;
  userId?: string;
  cover: string;
  replyCount: number;
  diggCount: number;
  /** r4 互动计数（与旧字段同值，缺省回退旧字段） */
  likedCount?: number;
  commentCount?: number;
  isLiked?: boolean;
  liked?: boolean;
  createTime: number;
  images: string[];
  books: FeedBook[];
  schema: string;
  forumId: string;
  forumBookId?: string;
  groupId?: string;
  relativeId?: string;
  relativeType?: string;
  serviceId?: string;
  sourceType?: string;
}

export interface PostItem extends FeedItem {
  collectCount: number;
  forumTitle: string;
  forumCover: string;
  forumSchema: string;
  forumLikeCount: number;
  forumReplyCount: number;
  forumCollectCount: number;
  forumViewCount: number;
  forumDiscussionCount: number;
  forumUpdatedAt: number;
}

export interface PlazaCell {
  name: string;
  showType: string;
  /** 上游 cell 标识，广场翻页（plazaMore）必须带回才能继续取下一页 */
  cellId?: string;
  cellSubId?: string;
  items: FeedItem[];
}

export interface PlazaFeedResult {
  sessionId: string;
  nextOffset: number;
  hasMore: boolean;
  cells: PlazaCell[];
}

export interface PostCommentReplyTo {
  commentId: string;
  replyId: string;
  userId: string;
  nickname: string;
  avatar: string;
}

export interface PostComment {
  id: string;
  commentId?: string;
  text: string;
  authorName: string;
  authorAvatar: string;
  userId?: string;
  user?: { userId?: string; nickname?: string; name?: string; avatar?: string };
  time: number;
  likeCount: number;
  likedCount?: number;
  isLiked?: boolean;
  liked?: boolean;
  replyCount: number;
  replyTo?: PostCommentReplyTo | null;
  replies?: PostComment[];
  images: string[];
  serviceId?: string;
  bookId?: string;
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
  cellId?: string;
  cellSubId?: string;
  items: FeedItem[];
}

export interface PlazaFeedCacheEntry {
  state: PlazaFeedState;
  scrollTop: number;
  savedAt: number;
}

export const PLAZA_FEED_CACHE_TTL_MS = 5 * 60 * 1000;
export const PLAZA_FILTER_AUTO_FETCH_LIMIT = 3;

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
  bookId?: string;
}

export interface PostCommentsParams {
  postId: string;
  bookId?: string;
  cursor?: string;
  count?: number;
}

export interface PostCommentListParams {
  postId: string;
  bookId?: string;
  cursor?: string;
  count?: number;
}

export interface PostCommentRepliesParams {
  postId: string;
  commentId: string;
  bookId?: string;
  cursor?: string;
  count?: number;
}

export interface PostCommentAddParams {
  postId: string;
  bookId?: string;
  text: string;
}

export interface PostCommentReplyParams {
  postId: string;
  commentId: string;
  userId: string;
  text: string;
  replyId?: string;
  bookId?: string;
}

export interface PostCommentDeleteParams {
  commentId: string;
  isReply?: boolean;
}

export interface PostLikeParams {
  postId: string;
  like: boolean;
}

export interface PostCommentLikeParams {
  commentId: string;
  like: boolean;
}

export interface UserFollowParams {
  userId: string;
  follow: boolean;
}

export interface PostCommentAddResult {
  ok: boolean;
  commentId: string;
  comment: PostComment | null;
}

export interface PostCommentReplyResult {
  ok: boolean;
  commentId: string;
  replyId: string;
  reply: PostComment | null;
}

export interface PostLikeResult {
  liked: boolean;
  likeCount?: number;
  replyCount?: number;
}

export interface PostCommentLikeResult {
  liked: boolean;
}

export interface UserFollowResult {
  followed: boolean;
}

export interface PostCommentDeleteResult {
  deleted: boolean;
  commentId: string;
  isReply: boolean;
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
  const params: Record<string, unknown> = { postId: input.postId };
  if (input.bookId) params.bookId = input.bookId;
  return params;
}

export function postCommentsParams(input: PostCommentsParams): Record<string, unknown> {
  const params: Record<string, unknown> = { postId: input.postId };
  if (input.bookId) params.bookId = input.bookId;
  if (input.cursor) params.cursor = input.cursor;
  if (input.count !== undefined && Number.isFinite(input.count)) params.count = input.count;
  return params;
}

export function postCommentListParams(input: PostCommentListParams): Record<string, unknown> {
  return postCommentsParams(input);
}

export function postCommentRepliesParams(input: PostCommentRepliesParams): Record<string, unknown> {
  const params: Record<string, unknown> = {
    postId: toText(input.postId),
    commentId: toText(input.commentId),
  };
  if (input.bookId) params.bookId = toText(input.bookId);
  if (input.cursor) params.cursor = toText(input.cursor);
  if (input.count !== undefined && Number.isFinite(input.count)) params.count = Math.floor(input.count);
  return params;
}

export function postCommentAddParams(input: PostCommentAddParams): Record<string, unknown> {
  const params: Record<string, unknown> = { postId: toText(input.postId), text: toText(input.text) };
  if (input.bookId) params.bookId = toText(input.bookId);
  return params;
}

export function postCommentReplyParams(input: PostCommentReplyParams): Record<string, unknown> {
  const params: Record<string, unknown> = {
    postId: toText(input.postId),
    commentId: toText(input.commentId),
    userId: toText(input.userId),
    text: toText(input.text),
  };
  if (input.replyId) params.replyId = toText(input.replyId);
  if (input.bookId) params.bookId = toText(input.bookId);
  return params;
}

export function postCommentDeleteParams(input: PostCommentDeleteParams): Record<string, unknown> {
  return { commentId: toText(input.commentId), isReply: !!input.isReply };
}

export function postLikeParams(input: PostLikeParams): Record<string, unknown> {
  return { postId: toText(input.postId), like: !!input.like };
}

export function postCommentLikeParams(input: PostCommentLikeParams): Record<string, unknown> {
  return { commentId: toText(input.commentId), like: !!input.like };
}

export function userFollowParams(input: UserFollowParams): Record<string, unknown> {
  return { userId: toText(input.userId), follow: !!input.follow };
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

const IM_MESSAGE_TYPES: ImMessageType[] = ['text', 'image', 'sticker', 'share', 'system', 'unknown'];

/**
 * 清理图片/头像/封面 URL：兼容后端/历史数据里残留的 JSON 转义
 * （`https:\/\/...`、`\u0026`）与 HTML 实体，协议相对地址补成 https。
 */
export function cleanMediaUrl(value: unknown): string {
  let text = toText(value).trim();
  if (!text) return '';
  if (
    text.length >= 2
    && ((text.startsWith('"') && text.endsWith('"')) || (text.startsWith("'") && text.endsWith("'")))
  ) {
    text = text.slice(1, -1).trim();
  }
  if (!text) return '';
  // 反斜杠转义的 unicode（\u0026）与斜杠（\/）可能重复转义，循环清理
  for (let i = 0; i < 3; i += 1) {
    const next = text
      .replace(/\\+u([0-9a-fA-F]{4})/g, (_, hex: string) => String.fromCharCode(parseInt(hex, 16)))
      .replace(/\\+\//g, '/')
      .replace(/\\{2,}/g, '\\');
    if (next === text) break;
    text = next;
  }
  text = text
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&#x2f;|&#47;/gi, '/')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>');
  text = text.trim();
  if (text.startsWith('//')) text = `https:${text}`;
  if (/^https?:\/\//i.test(text)) {
    try {
      // 校验合法性，顺便丢掉空白/换行等非法字符
      const parsed = new URL(text);
      return parsed.toString();
    } catch {
      return text;
    }
  }
  return text;
}

function looksLikeRawJson(text: string): boolean {
  const trimmed = text.trim();
  return trimmed.startsWith('{') || trimmed.startsWith('[');
}

interface RawJsonExtraction {
  kind: 'share' | 'image' | 'unknown';
  share?: ImShare;
  imageUrl?: string;
  text: string;
}

function pickText(src: Raw, keys: string[]): string {
  for (const key of keys) {
    const value = toText(src[key]).trim();
    if (value) return value;
  }
  return '';
}

function shareFromInfo(raw: unknown): ImShare | null {
  const src = asRecord(raw);
  if (Object.keys(src).length === 0) return null;
  const nested = asRecord(src.item_info ?? src.itemInfo ?? src.book ?? src.bookInfo);
  const info = Object.keys(nested).length > 0 ? nested : src;
  const bookName = pickText(info, ['bookName', 'book_name', 'name']);
  const title = pickText(info, ['title']) || bookName;
  const abstract = pickText(info, ['abstract', 'description', 'desc', 'summary', 'intro']);
  const author = pickText(info, ['author', 'authorName', 'author_name']);
  const bookId = pickText(info, ['bookId', 'book_id', 'id']);
  const itemId = pickText(info, ['itemId', 'item_id', 'chapterId', 'chapter_id']);
  const chapterTitle = pickText(info, ['chapterTitle', 'chapter_title']);
  const coverUrl = cleanMediaUrl(pickText(info, ['coverUrl', 'cover_url', 'thumb_url', 'thumbUrl', 'cover', 'thumb', 'imageUrl', 'image_url']));
  const url = pickText(info, ['url', 'link', 'jump_url', 'jumpUrl', 'schema']);
  if (!bookName && !title && !abstract && !author && !bookId && !itemId && !chapterTitle && !coverUrl && !url) return null;
  return {
    title: title || bookName || '[分享消息]',
    abstract,
    author,
    bookName: bookName || title,
    bookId,
    coverUrl,
    url,
    itemId,
    chapterTitle,
  };
}

/**
 * 计算书卡/分享卡片的跳转目标：
 * - bookId + itemId → 阅读器对应章节
 * - 只有 bookId → 书籍详情
 * - 只有合法 http/https url → 外部链接（拒绝 javascript: 等危险协议）
 * - 都没有 → null（不可点击）
 */
export function shareTarget(share: Partial<ImShare> | null | undefined): ShareTarget | null {
  if (!share) return null;
  const bookId = toText(share.bookId).trim();
  const itemId = toText(share.itemId).trim();
  if (bookId && itemId) {
    return {
      kind: 'reader',
      path: `/reader/${encodeURIComponent(bookId)}/${encodeURIComponent(itemId)}`,
    };
  }
  if (bookId) {
    return { kind: 'book', path: `/book/${encodeURIComponent(bookId)}` };
  }
  const rawUrl = toText(share.url).trim();
  if (!rawUrl) return null;
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
    return { kind: 'external', url: parsed.toString() };
  } catch {
    return null;
  }
}

/** 容错解析 share 字段：支持对象、JSON 字符串、空值；字段缺失给空串 */
export function normalizeImShare(raw: unknown): ImShare | null {
  if (raw === null || raw === undefined) return null;
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (!trimmed) return null;
    try {
      return shareFromInfo(JSON.parse(trimmed));
    } catch {
      return null;
    }
  }
  return shareFromInfo(raw);
}

function findShareInJson(value: unknown, depth = 0): ImShare | null {
  if (depth > 5 || value === null || value === undefined) return null;
  if (Array.isArray(value)) {
    for (const entry of value) {
      const found = findShareInJson(entry, depth + 1);
      if (found) return found;
    }
    return null;
  }
  const src = asRecord(value);
  if (Object.keys(src).length === 0) return null;
  const directInfo = src.item_info ?? src.itemInfo;
  if (directInfo && typeof directInfo === 'object') {
    const share = shareFromInfo(directInfo);
    if (share) return share;
  }
  if (Array.isArray(src.content)) {
    const found = findShareInJson(src.content, depth + 1);
    if (found) return found;
  }
  // 只有明确带有书籍/分享字段的对象才当作分享，避免把普通嵌套对象误判
  const shareHintKeys = ['book_name', 'bookName', 'abstract', 'thumb_url', 'cover_url'];
  if (shareHintKeys.some((key) => toText(src[key]).trim())) {
    const share = shareFromInfo(src);
    if (share) return share;
  }
  return null;
}

function isImageLikeUrl(url: string): boolean {
  return /^https?:\/\//i.test(url) || /^data:image\//i.test(url) || url.startsWith('/');
}

function findMediaInJson(value: unknown, depth = 0): string {
  if (depth > 6 || value === null || value === undefined) return '';
  if (typeof value === 'string') {
    const cleaned = cleanMediaUrl(value);
    return isImageLikeUrl(cleaned) ? cleaned : '';
  }
  if (Array.isArray(value)) {
    for (const entry of value) {
      const found = findMediaInJson(entry, depth + 1);
      if (found) return found;
    }
    return '';
  }
  const src = asRecord(value);
  if (Object.keys(src).length === 0) return '';
  const candidates = ['remoteURL', 'remote_url', 'remoteUrl', 'preview_url', 'previewUrl', 'imageUrl', 'image_url', 'url'];
  for (const key of candidates) {
    const rawValue = src[key];
    if (typeof rawValue === 'string') {
      const cleaned = cleanMediaUrl(rawValue);
      if (isImageLikeUrl(cleaned)) return cleaned;
    }
  }
  const files = asRecord(src._files ?? src.files);
  for (const entry of Object.values(files)) {
    const found = findMediaInJson(entry, depth + 1);
    if (found) return found;
  }
  for (const key of ['content', 'media', 'image', 'images', 'file']) {
    if (src[key] !== undefined) {
      const found = findMediaInJson(src[key], depth + 1);
      if (found) return found;
    }
  }
  return '';
}

function shareSummary(share: ImShare): string {
  const head = share.bookName || share.title || '分享内容';
  return share.author ? `[分享] ${head} · ${share.author}` : `[分享] ${head}`;
}

/**
 * 广场卡片无图时的文字封面：优先标题，其次正文，压缩空白并截断到 2–4 行可读长度。
 */
export function textCover(title: string, text = '', maxLines = 4, lineChars = 13): string {
  const normalize = (value: string) => value.replace(/\s+/g, ' ').trim();
  const source = normalize(title) || normalize(text);
  if (!source) return '';
  const limit = Math.max(1, maxLines) * Math.max(1, lineChars);
  return source.length > limit ? `${source.slice(0, limit - 1)}…` : source;
}

export interface PostStats {
  diggCount: number;
  replyCount: number;
  collectCount: number;
  hasEngagement: boolean;
}

/** 帖子互动统计归一化（非负整数），用于广场卡片与详情只读展示 */
export function postStats(
  item: Pick<FeedItem, 'diggCount' | 'replyCount'> & { collectCount?: number },
): PostStats {
  const normalize = (value: unknown) => {
    const num = toCount(value);
    return num > 0 ? num : 0;
  };
  const diggCount = normalize(item.diggCount);
  const replyCount = normalize(item.replyCount);
  const collectCount = normalize(item.collectCount);
  return {
    diggCount,
    replyCount,
    collectCount,
    hasEngagement: diggCount > 0 || replyCount > 0 || collectCount > 0,
  };
}

function rawJsonFallbackText(raw: string): string {
  const lower = raw.toLowerCase();
  if (lower.includes('_files') || lower.includes('remoteurl') || lower.includes('preview_url')) return '[图片]';
  if (lower.includes('item_info') || lower.includes('book_name') || lower.includes('bookname')) return '[分享消息]';
  return '[暂不支持的消息]';
}

function parseRawJsonText(text: string): RawJsonExtraction {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text.trim());
  } catch {
    return { kind: 'unknown', text: rawJsonFallbackText(text) };
  }
  const share = findShareInJson(parsed);
  if (share) return { kind: 'share', share, text: shareSummary(share) };
  const imageUrl = findMediaInJson(parsed);
  if (imageUrl) return { kind: 'image', imageUrl, text: '[图片]' };
  return { kind: 'unknown', text: rawJsonFallbackText(text) };
}

export function normalizeImMessage(raw: unknown): ImMessage | null {
  const src = asRecord(raw);
  if (Object.keys(src).length === 0) return null;
  const rawType = toText(src.type) as ImMessageType;
  let type = IM_MESSAGE_TYPES.includes(rawType) ? rawType : 'unknown';
  let text = toText(src.text);
  let imageUrl = cleanMediaUrl(src.imageUrl) || cleanMediaUrl(src.image_url);
  let share = normalizeImShare(src.share);

  // 历史/残留的原始 JSON 正文：提取可读内容，绝不把 JSON 当正文
  if (looksLikeRawJson(text)) {
    const extracted = parseRawJsonText(text);
    if (extracted.kind === 'share' && extracted.share) {
      if (!share) share = extracted.share;
      if (type !== 'system') type = 'share';
      text = extracted.text;
    } else if (extracted.kind === 'image' && extracted.imageUrl) {
      if (!imageUrl) imageUrl = extracted.imageUrl;
      if (type === 'text' || type === 'unknown') type = 'image';
      text = imMessagePlaceholder(type) || extracted.text;
    } else {
      text = extracted.text || '[暂不支持的消息]';
      if (type === 'text') type = 'unknown';
    }
  }

  if (share && type !== 'system') {
    type = 'share';
    if (!text || looksLikeRawJson(text)) text = shareSummary(share);
  } else if (type === 'share' && !share) {
    if (!text || looksLikeRawJson(text)) text = '[分享消息]';
  }

  const message: ImMessage = {
    id: toText(src.id),
    senderId: toText(src.senderId) || toText(src.sender_id),
    senderName: toText(src.senderName) || toText(src.sender_name),
    senderAvatar: cleanMediaUrl(src.senderAvatar) || cleanMediaUrl(src.sender_avatar),
    text,
    type,
    imageUrl,
    time: toCount(src.time),
  };
  if (share) message.share = share;
  return message;
}

/** 按时间升序稳定排序群聊消息（旧→新）；时间相同保持服务端顺序 */
export function orderImMessages(messages: ImMessage[]): ImMessage[] {
  return messages
    .map((message, index) => ({ message, index }))
    .sort((a, b) => (a.message.time - b.message.time) || (a.index - b.index))
    .map((entry) => entry.message);
}

export function normalizeImMessages(raw: unknown): ImMessagesResult {
  const src = asRecord(raw);
  const messages = orderImMessages(
    toRawList(src.messages)
      .map(normalizeImMessage)
      .filter((message): message is ImMessage => !!message),
  );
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

function normalizeFeedAuthor(raw: unknown): FeedAuthor | undefined {
  const src = asRecord(raw);
  if (Object.keys(src).length === 0) return undefined;
  const out: FeedAuthor = {
    userId: toText(src.userId ?? src.user_id ?? src.id),
    id: toText(src.id ?? src.userId ?? src.user_id),
    nickname: toText(src.nickname ?? src.nickName ?? src.name),
    name: toText(src.name ?? src.nickname ?? src.nickName),
    avatar: cleanMediaUrl(src.avatar ?? src.avatarUrl ?? src.avatar_url),
    encodeUserId: toText(src.encodeUserId ?? src.encode_user_id),
  };
  return out.userId || out.nickname || out.avatar ? out : undefined;
}

export function normalizeFeedItem(raw: unknown): FeedItem | null {
  const src = asRecord(raw);
  const type = normalizeFeedType(src.type);
  if (!type) return null;
  const books = toRawList(src.books)
    .map(normalizeFeedBook)
    .filter((book): book is FeedBook => !!book);
  const author = normalizeFeedAuthor(src.author);
  const user = normalizeFeedAuthor(src.user);
  const kind = toText(src.kind ?? src.detailType ?? src.detail_type) || type;
  const id = toText(src.id ?? src.postId ?? src.post_id ?? src.topicId ?? src.topic_id);
  const authorName = toText(src.authorName ?? src.author_name)
    || author?.nickname || author?.name
    || user?.nickname || user?.name
    || '';
  const authorAvatar = cleanMediaUrl(src.authorAvatar ?? src.author_avatar)
    || author?.avatar || user?.avatar
    || '';
  const authorId = toText(src.authorId ?? src.author_id ?? src.userId ?? src.user_id)
    || author?.userId || user?.userId || '';
  const replyCount = toCount(src.replyCount ?? src.reply_count ?? src.commentCount ?? src.comment_count);
  const diggCount = toCount(src.diggCount ?? src.digg_count ?? src.likedCount ?? src.liked_count);
  const isLikedRaw = src.isLiked ?? src.is_liked ?? src.liked;
  return {
    type,
    kind,
    id,
    postId: toText(src.postId ?? src.post_id) || (kind === 'post' ? id : ''),
    topicId: toText(src.topicId ?? src.topic_id) || (kind === 'topic' ? id : ''),
    title: toText(src.title),
    text: toText(src.text ?? src.content),
    authorName,
    authorAvatar,
    author,
    user,
    authorId,
    userId: toText(src.userId ?? src.user_id) || authorId,
    cover: cleanMediaUrl(src.cover),
    replyCount,
    diggCount,
    likedCount: toCount(src.likedCount ?? src.liked_count ?? diggCount),
    commentCount: toCount(src.commentCount ?? src.comment_count ?? replyCount),
    isLiked: toBool(isLikedRaw),
    liked: toBool(src.liked ?? src.isLiked ?? src.is_liked),
    createTime: toCount(src.createTime ?? src.create_time ?? src.time),
    images: toStringList(src.images).map((url) => cleanMediaUrl(url)).filter(Boolean),
    books,
    schema: toText(src.schema),
    forumId: toText(src.forumId ?? src.forum_id),
    forumBookId: toText(src.forumBookId ?? src.forum_book_id ?? src.bookId ?? src.book_id),
    groupId: toText(src.groupId ?? src.group_id),
    relativeId: toText(src.relativeId ?? src.relative_id),
    relativeType: toText(src.relativeType ?? src.relative_type),
    serviceId: toText(src.serviceId ?? src.service_id),
    sourceType: toText(src.sourceType ?? src.source_type),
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
      const cellId = toText(cell.cellId ?? cell.cell_id);
      const cellSubId = toText(cell.cellSubId ?? cell.cell_sub_id);
      return {
        name: toText(cell.name),
        showType: toText(cell.showType),
        ...(cellId ? { cellId } : {}),
        ...(cellSubId ? { cellSubId } : {}),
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
    forumLikeCount: toCount(src.forumLikeCount ?? src.forum_like_count),
    forumReplyCount: toCount(src.forumReplyCount ?? src.forum_reply_count),
    forumCollectCount: toCount(src.forumCollectCount ?? src.forum_collect_count),
    forumViewCount: toCount(src.forumViewCount ?? src.forum_view_count),
    forumDiscussionCount: toCount(src.forumDiscussionCount ?? src.forum_discussion_count),
    forumUpdatedAt: toCount(src.forumUpdatedAt ?? src.forum_updated_at),
  };
}

function normalizePostCommentReplyTo(raw: unknown): PostCommentReplyTo | null {
  const src = asRecord(raw);
  if (Object.keys(src).length === 0) return null;
  return {
    commentId: toText(src.commentId ?? src.comment_id),
    replyId: toText(src.replyId ?? src.reply_id),
    userId: toText(src.userId ?? src.user_id),
    nickname: toText(src.nickname ?? src.nickName ?? src.name),
    avatar: cleanMediaUrl(src.avatar),
  };
}

export function normalizePostComment(raw: unknown): PostComment | null {
  const src = asRecord(raw);
  if (Object.keys(src).length === 0) return null;
  const user = asRecord(src.user);
  const authorName = toText(src.authorName ?? src.author_name)
    || toText(src.nickname ?? src.nickName ?? src.name)
    || toText(user.nickname ?? user.nickName ?? user.name)
    || '';
  const authorAvatar = cleanMediaUrl(src.authorAvatar ?? src.author_avatar)
    || cleanMediaUrl(src.avatar)
    || cleanMediaUrl(user.avatar ?? user.avatarUrl ?? user.avatar_url);
  const userId = toText(src.userId ?? src.user_id) || toText(user.userId ?? user.user_id ?? user.id);
  const likeCount = toCount(src.likeCount ?? src.like_count ?? src.likedCount ?? src.liked_count);
  const isLikedRaw = src.isLiked ?? src.is_liked ?? src.liked;
  const replies = toRawList(src.replies)
    .map(normalizePostComment)
    .filter((item): item is PostComment => !!item);
  const id = toText(src.id ?? src.commentId ?? src.comment_id);
  return {
    id,
    commentId: toText(src.commentId ?? src.comment_id) || id,
    text: toText(src.text ?? src.content),
    authorName,
    authorAvatar,
    userId,
    user: Object.keys(user).length > 0 ? {
      userId: toText(user.userId ?? user.user_id ?? user.id),
      nickname: toText(user.nickname ?? user.nickName ?? user.name),
      name: toText(user.name ?? user.nickname ?? user.nickName),
      avatar: cleanMediaUrl(user.avatar ?? user.avatarUrl ?? user.avatar_url),
    } : undefined,
    time: toCount(src.time ?? src.createTime ?? src.create_time ?? src.timestamp),
    likeCount,
    likedCount: toCount(src.likedCount ?? src.liked_count ?? likeCount),
    isLiked: toBool(isLikedRaw),
    liked: toBool(src.liked ?? src.isLiked ?? src.is_liked),
    replyCount: toCount(src.replyCount ?? src.reply_count),
    replyTo: normalizePostCommentReplyTo(src.replyTo ?? src.reply_to),
    replies,
    images: toStringList(src.images).map((url) => cleanMediaUrl(url)).filter(Boolean),
    serviceId: toText(src.serviceId ?? src.service_id),
    bookId: toText(src.bookId ?? src.book_id),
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
  message: Pick<ImMessage, 'type' | 'text' | 'imageUrl'> & { share?: ImShare | null },
): ImMediaView {
  const rawType = String(message.type || '');
  const explicitMedia = rawType === 'image' || rawType === 'sticker';
  const rawText = String(message.text ?? '');
  let imageSrcValue = cleanMediaUrl(message.imageUrl);
  let isMedia = explicitMedia;
  let fallbackText = explicitMedia
    ? imMessagePlaceholder(rawType)
    : rawText;

  if (looksLikeRawJson(rawText)) {
    const extracted = parseRawJsonText(rawText);
    if (extracted.kind === 'image' && extracted.imageUrl) {
      if (!imageSrcValue) imageSrcValue = cleanMediaUrl(extracted.imageUrl);
      isMedia = true;
      fallbackText = rawType === 'sticker' ? '[表情]' : '[图片]';
    } else if (extracted.kind === 'share' && extracted.share) {
      fallbackText = isMedia
        ? imMessagePlaceholder(rawType)
        : (extracted.text || shareSummary(extracted.share));
    } else {
      fallbackText = isMedia ? imMessagePlaceholder(rawType) : (extracted.text || '[暂不支持的消息]');
    }
  } else if (!isMedia && (rawType === 'share' || message.share)) {
    const summary = message.share ? shareSummary(message.share) : '';
    fallbackText = rawText.trim() || summary || '[分享消息]';
  } else if (!isMedia && rawType === 'unknown' && !rawText.trim()) {
    fallbackText = '[暂不支持的消息]';
  }

  if (isMedia) {
    fallbackText = fallbackText || imMessagePlaceholder(rawType) || '[图片]';
  }
  return {
    isMedia,
    imageSrc: isMedia ? imageSrcValue : '',
    fallbackText,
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

function plazaText(value: unknown): string {
  return typeof value === 'string' ? value.replace(/\s+/g, ' ').trim() : '';
}

const PLAZA_PLACEHOLDER_TEXTS = new Set(['暂无关联书籍', '暂无书籍']);
const PLAZA_KIND_LABELS = new Set(['书单', '话题']);

/** 过滤广场中无意义的占位卡：banner 一律丢弃，空书单/空话题占位也丢弃 */
export function isMeaningfulPlazaItem(item: FeedItem): boolean {
  if (item.type === 'banner') return false;
  if (item.type === 'booklist') return item.books.length > 0;
  if (item.type === 'topic') {
    if (item.books.length > 0) return true;
    const title = plazaText(item.title);
    const text = plazaText(item.text);
    const cover = plazaText(item.cover);
    if (!title && !text && !cover) return false;
    const placeholderTitle = !title || PLAZA_KIND_LABELS.has(title);
    const placeholderText = !text || PLAZA_PLACEHOLDER_TEXTS.has(text);
    if (placeholderTitle && placeholderText && (!cover || PLAZA_KIND_LABELS.has(title))) return false;
  }
  return true;
}

export function filterPlazaItems(items: FeedItem[]): FeedItem[] {
  return items.filter(isMeaningfulPlazaItem);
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

function pickPlazaPagingCell(cells: PlazaCell[]): PlazaCell | undefined {
  return cells.find((c) => !!c.cellId && c.items.length > 0) || cells.find((c) => !!c.cellId);
}

export function plazaStateFromFeed(feed: PlazaFeedResult): PlazaFeedState {
  const rawItems = flattenPlazaItems(feed.cells);
  const items = filterPlazaItems(rawItems);
  const paging = pickPlazaPagingCell(feed.cells);
  return {
    sessionId: feed.sessionId,
    nextOffset: feed.nextOffset,
    // 整页都被过滤掉但服务端还有下一页时保留 hasMore，交给页面自动续拉
    hasMore: feed.hasMore && rawItems.length > 0,
    ...(paging?.cellId ? { cellId: paging.cellId } : {}),
    ...(paging?.cellSubId ? { cellSubId: paging.cellSubId } : {}),
    items,
  };
}

export function appendPlazaPage(previous: PlazaFeedState, next: PlazaFeedResult): PlazaFeedState {
  const rawIncoming = flattenPlazaItems(next.cells);
  const incoming = filterPlazaItems(rawIncoming);
  const seen = new Set(previous.items.map(feedItemKey));
  const appended = incoming.filter((item) => {
    const key = feedItemKey(item);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  const filteredOut = rawIncoming.length > 0 && incoming.length === 0;
  const paging = pickPlazaPagingCell(next.cells);
  const cellId = previous.cellId || paging?.cellId;
  const cellSubId = previous.cellSubId || paging?.cellSubId;
  return {
    sessionId: next.sessionId || previous.sessionId,
    nextOffset: next.nextOffset > 0 ? next.nextOffset : previous.nextOffset,
    // 整页被过滤时可继续；纯重复页/空页则停止，避免死循环
    hasMore: next.hasMore && rawIncoming.length > 0 && (appended.length > 0 || filteredOut),
    ...(cellId ? { cellId } : {}),
    ...(cellSubId ? { cellSubId } : {}),
    items: [...previous.items, ...appended],
  };
}

export function canLoadMorePlaza(state: Pick<PlazaFeedState, 'hasMore' | 'items'> | null): boolean {
  return !!state && state.hasMore && state.items.length > 0;
}

let plazaFeedCacheEntry: PlazaFeedCacheEntry | null = null;

/** 读取广场内存缓存；超过 5 分钟自动失效 */
export function readPlazaFeedCache(now = Date.now()): PlazaFeedCacheEntry | null {
  const entry = plazaFeedCacheEntry;
  if (!entry) return null;
  if (now - entry.savedAt > PLAZA_FEED_CACHE_TTL_MS || now < entry.savedAt) {
    plazaFeedCacheEntry = null;
    return null;
  }
  return entry;
}

export function writePlazaFeedCache(
  state: PlazaFeedState,
  scrollTop = 0,
  now = Date.now(),
): PlazaFeedCacheEntry {
  const entry: PlazaFeedCacheEntry = {
    state: { ...state, items: [...state.items] },
    scrollTop: Number.isFinite(scrollTop) ? Math.max(0, scrollTop) : 0,
    savedAt: now,
  };
  plazaFeedCacheEntry = entry;
  return entry;
}

export function updatePlazaFeedCacheScroll(scrollTop: number): void {
  if (!plazaFeedCacheEntry) return;
  plazaFeedCacheEntry = {
    ...plazaFeedCacheEntry,
    scrollTop: Number.isFinite(scrollTop) ? Math.max(0, scrollTop) : 0,
  };
}

export function clearPlazaFeedCache(): void {
  plazaFeedCacheEntry = null;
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

export async function postCommentList(
  params: PostCommentListParams,
  caller: MessageCaller = call,
): Promise<CommentListResult> {
  const raw = await caller<unknown>('postCommentList', postCommentListParams(params));
  return normalizeCommentList(raw);
}

export async function postCommentReplies(
  params: PostCommentRepliesParams,
  caller: MessageCaller = call,
): Promise<CommentListResult> {
  const raw = await caller<unknown>('postCommentReplies', postCommentRepliesParams(params));
  return normalizeCommentList(raw);
}

export function normalizePostCommentAddResult(raw: unknown): PostCommentAddResult {
  const src = asRecord(raw);
  const rawComment = src.comment ?? src.commentInfo ?? src.comment_info;
  const comment = rawComment === undefined || rawComment === null ? null : normalizePostComment(rawComment);
  const commentId = toText(src.commentId ?? src.comment_id ?? src.id) || comment?.id || '';
  return {
    ok: src.ok === undefined ? true : toBool(src.ok),
    commentId,
    comment,
  };
}

export async function postCommentAdd(
  params: PostCommentAddParams,
  caller: MessageCaller = call,
): Promise<PostCommentAddResult> {
  const raw = await caller<unknown>('postCommentAdd', postCommentAddParams(params));
  return normalizePostCommentAddResult(raw);
}

export function normalizePostCommentReplyResult(raw: unknown): PostCommentReplyResult {
  const src = asRecord(raw);
  const rawReply = src.reply ?? src.replyInfo ?? src.reply_info;
  const reply = rawReply === undefined || rawReply === null ? null : normalizePostComment(rawReply);
  const replyId = toText(src.replyId ?? src.reply_id ?? src.id) || reply?.id || '';
  const commentId = toText(src.commentId ?? src.comment_id) || reply?.replyTo?.commentId || '';
  return {
    ok: src.ok === undefined ? true : toBool(src.ok),
    commentId,
    replyId,
    reply,
  };
}

export async function postCommentReply(
  params: PostCommentReplyParams,
  caller: MessageCaller = call,
): Promise<PostCommentReplyResult> {
  const raw = await caller<unknown>('postCommentReply', postCommentReplyParams(params));
  return normalizePostCommentReplyResult(raw);
}

export async function postCommentDelete(
  params: PostCommentDeleteParams,
  caller: MessageCaller = call,
): Promise<PostCommentDeleteResult> {
  const raw = await caller<unknown>('postCommentDelete', postCommentDeleteParams(params));
  const src = asRecord(raw);
  return {
    deleted: src.deleted === undefined ? true : toBool(src.deleted),
    commentId: toText(src.commentId ?? src.comment_id) || toText(params.commentId),
    isReply: src.isReply === undefined ? !!params.isReply : toBool(src.isReply),
  };
}

export function normalizePostLikeResult(raw: unknown): PostLikeResult {
  const src = asRecord(raw);
  const out: PostLikeResult = {
    liked: toBool(src.liked ?? src.isLiked ?? src.is_liked),
  };
  const likeCount = optCount(src.likeCount ?? src.like_count ?? src.likedCount ?? src.liked_count);
  const replyCount = optCount(src.replyCount ?? src.reply_count);
  if (likeCount !== undefined) out.likeCount = likeCount;
  if (replyCount !== undefined) out.replyCount = replyCount;
  return out;
}

export async function postLike(
  params: PostLikeParams,
  caller: MessageCaller = call,
): Promise<PostLikeResult> {
  const raw = await caller<unknown>('postLike', postLikeParams(params));
  return normalizePostLikeResult(raw);
}

export function normalizePostCommentLikeResult(raw: unknown): PostCommentLikeResult {
  const src = asRecord(raw);
  return { liked: toBool(src.liked ?? src.isLiked ?? src.is_liked) };
}

export async function postCommentLike(
  params: PostCommentLikeParams,
  caller: MessageCaller = call,
): Promise<PostCommentLikeResult> {
  const raw = await caller<unknown>('postCommentLike', postCommentLikeParams(params));
  return normalizePostCommentLikeResult(raw);
}

export function normalizeUserFollowResult(raw: unknown): UserFollowResult {
  const src = asRecord(raw);
  return { followed: toBool(src.followed ?? src.following ?? src.isFollowed ?? src.is_followed) };
}

export async function userFollow(
  params: UserFollowParams,
  caller: MessageCaller = call,
): Promise<UserFollowResult> {
  const raw = await caller<unknown>('userFollow', userFollowParams(params));
  return normalizeUserFollowResult(raw);
}
