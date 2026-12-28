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
import {
  cleanMediaUrl,
  normalizeCommentList,
  type CommentListResult,
  type MessageCaller,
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

function toMediaList(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const out: string[] = [];
  for (const entry of value) {
    const raw = typeof entry === 'string' || typeof entry === 'number'
      ? toText(entry)
      : pickText(asRecord(entry), ['url', 'imageUrl', 'image_url', 'src', 'thumb', 'cover']);
    const url = cleanMediaUrl(raw);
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

// ---- 类型 ----

export type CommunityTabKey = 'common' | 'topic' | 'talk' | 'creation';
export type CommunityCardType = 'post' | 'booklist' | 'topic';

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
  cover: string;
  images: string[];
  replyCount: number;
  diggCount: number;
  collectCount: number;
  time: number;
  tags: string[];
  books: BookCard[];
  forumId: string;
  forumTitle: string;
  schema: string;
  url: string;
}

export interface CommunityFeedResult {
  tab: CommunityTabKey;
  tabType: string;
  tabs: CommunityTab[];
  hotTopics: HotTopic[];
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
  time: number;
  replyCount: number;
  diggCount: number;
  collectCount: number;
  forwardCount: number;
  images: string[];
  books: BookCard[];
  forum: CommunityForum | null;
  topic: CommunityTopicRef | null;
  tags: string[];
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

export interface CommunityTopic {
  id: string;
  title: string;
  content: string;
  cover: string;
  commentCount: number;
  diggCount: number;
  postCount: number;
  forum: CommunityForum | null;
  tags: string[];
  highlightTags: CommunityHighlightTag[];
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
  heatValue: string;
  discussCount: number;
  isOfficial: boolean;
  schema: string;
}

export interface CommunityHotSearchResult {
  available: boolean;
  items: HotSearchItem[];
  updateDate: string;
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
    status: pickText(src, ['status', 'creation_status', 'creationStatus', 'tomato_book_status', 'tomatoBookStatus']),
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
  return 'post';
}

export function normalizeCommunityCard(raw: unknown): CommunityCard | null {
  const src = asRecord(raw);
  if (Object.keys(src).length === 0) return null;
  const type = normalizeCardType(pickAny(src, ['type', 'cardType', 'card_type']));
  const books = normalizeBooks(pickAny(src, ['books', 'bookList', 'book_list', 'bookCards', 'book_cards', 'book_card']));
  const author = nestedAuthor(src);
  const id = pickText(src, [
    'id', 'postId', 'post_id', 'booklistId', 'booklist_id', 'bookGroupId', 'book_group_id',
    'topicId', 'topic_id',
  ]);
  const title = pickText(src, ['title', 'name', 'booklistName', 'booklist_name', 'topicTitle', 'topic_title']);
  const text = pickText(src, ['text', 'abstract', 'summary', 'content', 'desc', 'description']);
  const cover = cleanMediaUrl(pickAny(src, [
    'cover', 'coverUrl', 'cover_url', 'topicCover', 'topic_cover', 'image', 'thumb',
  ]));
  if (!id && !title && !text && books.length === 0 && !cover) return null;
  if (type === 'booklist' && !id && books.length === 0 && !title) return null;
  return {
    type,
    id,
    postType: pickText(src, ['postType', 'post_type']),
    title,
    text,
    authorName: pickText(src, ['authorName', 'author_name']) || pickText(author, ['nickname', 'nickName', 'name', 'userName', 'user_name']),
    authorAvatar: cleanMediaUrl(pickText(src, ['authorAvatar', 'author_avatar']) || pickText(author, ['avatar', 'avatarUrl', 'avatar_url', 'thumb'])),
    cover,
    images: toMediaList(pickAny(src, ['images', 'imageList', 'image_list', 'pictures'])),
    replyCount: toCount(pickAny(src, ['replyCount', 'reply_count', 'commentCount', 'comment_count'])),
    diggCount: toCount(pickAny(src, ['diggCount', 'digg_count', 'likeCount', 'like_count'])),
    collectCount: toCount(pickAny(src, ['collectCount', 'collect_count', 'favoriteCount', 'favorite_count'])),
    time: toCount(pickAny(src, ['time', 'createTime', 'create_time', 'publishTime', 'publish_time'])),
    tags: normalizeTags(pickAny(src, ['tags', 'topicTags', 'topic_tags'])),
    books,
    forumId: pickText(src, ['forumId', 'forum_id']),
    forumTitle: pickText(src, ['forumTitle', 'forum_title', 'forumName', 'forum_name']),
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

export function normalizeCommunityFeed(raw: unknown, requestedTab: CommunityTabKey = 'common'): CommunityFeedResult {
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
  return {
    id,
    title,
    text,
    pureContent,
    postType: pickText(src, ['postType', 'post_type']),
    authorName: pickText(src, ['authorName', 'author_name']) || pickText(author, ['nickname', 'nickName', 'name', 'userName', 'user_name']),
    authorAvatar: cleanMediaUrl(pickText(src, ['authorAvatar', 'author_avatar']) || pickText(author, ['avatar', 'avatarUrl', 'avatar_url', 'thumb'])),
    time: toCount(pickAny(src, ['time', 'createTime', 'create_time', 'publishTime', 'publish_time'])),
    replyCount: toCount(pickAny(src, ['replyCount', 'reply_count', 'commentCount', 'comment_count'])),
    diggCount: toCount(pickAny(src, ['diggCount', 'digg_count', 'likeCount', 'like_count'])),
    collectCount: toCount(pickAny(src, ['collectCount', 'collect_count', 'favoriteCount', 'favorite_count'])),
    forwardCount: toCount(pickAny(src, ['forwardCount', 'forward_count', 'shareCount', 'share_count'])),
    images,
    books,
    forum,
    topic,
    tags: normalizeTags(pickAny(src, ['tags', 'topicTags', 'topic_tags'])),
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
  const cover = cleanMediaUrl(pickAny(src, ['cover', 'topicCover', 'topic_cover']));
  if (!id && !title && !content && !cover) return null;
  const highlightTags = toRawList(pickAny(src, ['highlightTags', 'highlight_tags']))
    .map(normalizeHighlightTag)
    .filter((tag): tag is CommunityHighlightTag => !!tag);
  return {
    id,
    title,
    content,
    cover,
    commentCount: toCount(pickAny(src, ['commentCount', 'comment_count'])),
    diggCount: toCount(pickAny(src, ['diggCount', 'digg_count'])),
    postCount: toCount(pickAny(src, ['postCount', 'post_count'])),
    forum: normalizeCommunityForum(pickAny(src, ['forum', 'forumInfo', 'forum_info'])),
    tags: normalizeTags(pickAny(src, ['tags', 'topicTags', 'topic_tags'])),
    highlightTags,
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
  return {
    items,
    cursor,
    hasMore: toBool(src.hasMore) && items.length > 0 && (cursor.offset > 0 || cursor.sessionId !== ''),
    total: toCount(src.total),
    activeTagId,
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

export function normalizeHotSearchItem(raw: unknown): HotSearchItem | null {
  const src = asRecord(raw);
  if (Object.keys(src).length === 0) return null;
  const title = pickText(src, ['title', 'keyword', 'word', 'name']);
  if (!title) return null;
  return {
    rank: toCount(pickAny(src, ['rank', 'index', 'position'])),
    title,
    heatValue: toText(pickAny(src, ['heatValue', 'heat_value', 'heat', 'heatText', 'heat_text'])),
    discussCount: toCount(pickAny(src, ['discussCount', 'discuss_count', 'commentCount', 'comment_count'])),
    isOfficial: toBool(pickAny(src, ['isOfficial', 'is_official', 'official'])),
    schema: pickText(src, ['schema', 'url', 'jumpUrl', 'jump_url']),
  };
}

export function normalizeCommunityHotSearch(raw: unknown): CommunityHotSearchResult {
  const src = asRecord(raw);
  const items = toRawList(src.items)
    .map(normalizeHotSearchItem)
    .filter((item): item is HotSearchItem => !!item);
  return {
    available: toBool(src.available),
    items,
    updateDate: toText(pickAny(src, ['updateDate', 'update_date', 'date'])),
    message: toText(src.message),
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

// ---- 参数构造 ----

export interface CommunityFeedParams {
  tab?: CommunityTabKey;
  cursor?: CommunityFeedCursor;
  refresh?: boolean;
}

export interface CommunityPostDetailParams {
  postId: string;
}

export interface CommunityTopicDetailParams {
  topicId: string;
}

export interface CommunityTopicFeedParams {
  topicId: string;
  tagId?: string;
  offset?: number;
  sessionId?: string;
}

export interface CommunitySearchCueParams {
  login?: boolean;
}

export function communityFeedParams(input: CommunityFeedParams = {}): Record<string, unknown> {
  const params: Record<string, unknown> = { tab: normalizeTabKey(input.tab ?? 'common') };
  if (input.cursor) params.cursor = { ...input.cursor };
  if (input.refresh) params.refresh = true;
  return params;
}

export function communityPostDetailParams(input: CommunityPostDetailParams): Record<string, unknown> {
  return { postId: toText(input.postId) };
}

export function communityTopicDetailParams(input: CommunityTopicDetailParams): Record<string, unknown> {
  return { topicId: toText(input.topicId) };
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
  return params;
}

// ---- 路由辅助 ----

export function communityPostPath(postId: string): string {
  return `/community/post/${encodeURIComponent(String(postId || '').trim())}`;
}

export function communityTopicPath(topicId: string): string {
  return `/community/topic/${encodeURIComponent(String(topicId || '').trim())}`;
}

export const COMMUNITY_HOT_SEARCH_PATH = '/community/hot-search';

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
