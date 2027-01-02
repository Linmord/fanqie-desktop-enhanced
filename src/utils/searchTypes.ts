import type { Book, SearchBookType, SearchTabItem, SearchTabKey, SearchTabMeta, SearchTabResult, SearchTabType } from '@/types';

/** 搜索页类型 Tab（与 Go RPC search.type 入参一一对应） */
export const SEARCH_TYPE_TABS: { key: SearchTabType; label: string }[] = [
  { key: 'all', label: '全部' },
  { key: 'novel', label: '小说' },
  { key: 'drama', label: '短剧' },
  { key: 'comic', label: '漫画' },
  { key: 'audio', label: '听书' },
];

export const DEFAULT_SEARCH_TYPE: SearchTabType = 'all';

const BOOK_TYPES: SearchBookType[] = ['novel', 'drama', 'comic', 'audio'];

/** 归一化搜索类型；兼容后端别名与未知值（回退 all） */
export function normalizeSearchType(value: unknown): SearchTabType {
  const raw = String(value ?? '').trim().toLowerCase();
  if (!raw || raw === 'all') return 'all';
  if (raw === 'novel' || raw === 'book' || raw === 'books' || raw === '小说') return 'novel';
  if (raw === 'drama' || raw === 'short' || raw === 'shortplay' || raw === 'play' || raw === '短剧') return 'drama';
  if (raw === 'comic' || raw === 'manhua' || raw === '漫画') return 'comic';
  if (raw === 'audio' || raw === 'listen' || raw === 'audiobook' || raw === '听书') return 'audio';
  return 'all';
}

/** 单条搜索结果的真实类型：优先明确标记（短剧/听书/漫画），其次后端 type 字段，默认小说 */
export function searchResultType(
  book: Pick<Book, 'type' | 'drama' | 'audio' | 'comic' | 'comicCandidate'> | null | undefined,
): SearchBookType {
  if (!book) return 'novel';
  if (book.drama) return 'drama';
  if (book.audio) return 'audio';
  if (book.comic || book.comicCandidate) return 'comic';
  const declared = String(book.type || '').trim().toLowerCase();
  if ((BOOK_TYPES as string[]).includes(declared)) return declared as SearchBookType;
  return 'novel';
}

export function searchTypeLabel(type: SearchBookType): string {
  switch (type) {
    case 'drama':
      return '短剧';
    case 'comic':
      return '漫画';
    case 'audio':
      return '听书';
    default:
      return '小说';
  }
}

/** 结果卡片副标题：短剧标集数、听书/漫画标类型与作者、小说标作者 */
export function searchResultMeta(book: Book): string {
  const type = searchResultType(book);
  const author = String(book.author || '').trim();
  if (type === 'drama') {
    const eps = Number(book.episodeCount);
    if (Number.isFinite(eps) && eps > 0) return `短剧 · 共 ${Math.floor(eps)} 集`;
    return author ? `短剧 · ${author}` : '短剧';
  }
  if (type === 'audio') return author ? `听书 · ${author}` : '听书';
  if (type === 'comic') return author ? `漫画 · ${author}` : '漫画';
  return author;
}

/** 搜索结果点击落点：短剧→播放页；听书→正文起播听书；其余→书籍详情 */
export function searchResultHref(book: Pick<Book, 'id' | 'audio' | 'novelId' | 'drama' | 'seriesId'>): string {
  if (book.drama && book.seriesId) return `/drama/${encodeURIComponent(book.seriesId)}`;
  if (book.audio) {
    const textId = book.novelId && book.novelId !== book.id ? book.novelId : book.id;
    return `/reader/${encodeURIComponent(textId)}?listen=1`;
  }
  return `/book/${encodeURIComponent(book.id)}`;
}

/** 「全部」搜索分组顺序：短剧 / 听书 / 漫画 / 小说，只保留有数据的组 */
export function groupSearchResults(books: readonly Book[]): {
  key: SearchBookType;
  label: string;
  items: Book[];
}[] {
  const buckets: Record<SearchBookType, Book[]> = { drama: [], audio: [], comic: [], novel: [] };
  for (const book of books) buckets[searchResultType(book)].push(book);
  const order: SearchBookType[] = ['drama', 'audio', 'comic', 'novel'];
  return order
    .filter((key) => buckets[key].length > 0)
    .map((key) => ({ key, label: searchTypeLabel(key), items: buckets[key] }));
}

/** 某个类型 tab 下应展示的结果（all 展示全部） */
export function filterResultsByTab(books: readonly Book[], tab: SearchTabType): Book[] {
  const target = normalizeSearchType(tab);
  if (target === 'all') return [...books];
  return books.filter((book) => searchResultType(book) === target);
}

export interface SearchCacheShape {
  query: string;
  books: Book[];
  page: number;
  hasMore: boolean;
  type: SearchTabType;
}

/** 还原搜索页 sessionStorage 缓存（兼容旧版无 type 的缓存） */
export function normalizeSearchCache(raw: unknown): SearchCacheShape {
  const empty: SearchCacheShape = { query: '', books: [], page: 0, hasMore: false, type: 'all' };
  if (!raw || typeof raw !== 'object') return empty;
  const src = raw as Record<string, unknown>;
  const books = Array.isArray(src.books) ? (src.books as Book[]) : [];
  const pageNum = Number(src.page);
  const page = Number.isFinite(pageNum) ? Math.max(0, Math.floor(pageNum)) : 0;
  const hasMore = typeof src.hasMore === 'boolean' ? src.hasMore : books.length >= 20;
  return {
    query: String(src.query || ''),
    books,
    page,
    hasMore,
    type: normalizeSearchType(src.type),
  };
}

/* ------------------------------------------------------------------ */
/* v7.5.1 r3：searchTab 真分类搜索（9 个 Tab，已移除「买书」）           */
/* ------------------------------------------------------------------ */

export interface SearchTabDef {
  key: SearchTabKey;
  label: string;
  tabType: number;
}

/** 搜索分类顺序：综合/社区/短剧/漫剧/漫画/听书/书籍/全文/用户（r4 移除买书） */
export const SEARCH_TAB_DEFS: SearchTabDef[] = [
  { key: 'all', label: '综合', tabType: 1 },
  { key: 'community', label: '社区', tabType: 4 },
  { key: 'drama', label: '短剧', tabType: 11 },
  { key: 'manju', label: '漫剧', tabType: 19 },
  { key: 'comic', label: '漫画', tabType: 8 },
  { key: 'audio', label: '听书', tabType: 2 },
  { key: 'book', label: '书籍', tabType: 3 },
  { key: 'fulltext', label: '全文', tabType: 5 },
  { key: 'user', label: '用户', tabType: 6 },
];

/** 已下线的 Tab（上游 tabs 元数据若仍返回需过滤掉） */
export const REMOVED_SEARCH_TAB_TYPES = [13] as const;
export const REMOVED_SEARCH_TAB_KEYS = ['buybook'] as const;

/** 是否为已下线的买书 Tab 元数据 */
export function isRemovedSearchTab(raw: { tabType?: unknown; title?: unknown } | null | undefined): boolean {
  if (!raw) return false;
  const t = Number(raw.tabType);
  if (Number.isFinite(t) && (REMOVED_SEARCH_TAB_TYPES as readonly number[]).includes(t)) return true;
  const key = String(raw.title ?? '').trim().toLowerCase();
  return (REMOVED_SEARCH_TAB_KEYS as readonly string[]).includes(key) || key === '买书';
}

export const DEFAULT_SEARCH_TAB: SearchTabKey = 'all';

const SEARCH_TAB_KEYS: SearchTabKey[] = SEARCH_TAB_DEFS.map((tab) => tab.key);

/** tabType → key 映射（1=all,4=community,11=drama,19=manju,8=comic,2=audio,3=book,5=fulltext,6=user；13 买书已下线） */
export function searchTabKeyByType(value: unknown): SearchTabKey | null {
  const n = Number(value);
  if (Number.isFinite(n)) {
    const hit = SEARCH_TAB_DEFS.find((tab) => tab.tabType === n);
    return hit ? hit.key : null;
  }
  return null;
}

export function searchTabTypeByKey(key: SearchTabKey): number {
  return SEARCH_TAB_DEFS.find((tab) => tab.key === key)?.tabType ?? 1;
}

/** 归一化 searchTab tab 入参：支持 key/别名/中文/数字 tab_type，未知回退 all */
export function normalizeSearchTabKey(value: unknown): SearchTabKey {
  const raw = String(value ?? '').trim().toLowerCase();
  if (!raw) return DEFAULT_SEARCH_TAB;
  if ((SEARCH_TAB_KEYS as string[]).includes(raw)) return raw as SearchTabKey;
  const byType = searchTabKeyByType(raw);
  if (byType) return byType;
  if (raw === 'novel' || raw === 'books' || raw === '小说' || raw === '书籍') return 'book';
  if (raw === 'short' || raw === 'shortplay' || raw === 'play' || raw === '短剧') return 'drama';
  if (raw === 'manhua' || raw === '漫画') return 'comic';
  if (raw === 'listen' || raw === 'audiobook' || raw === '听书') return 'audio';
  if (raw === '综合') return 'all';
  if (raw === '社区') return 'community';
  if (raw === '漫剧') return 'manju';
  if (raw === '全文') return 'fulltext';
  if (raw === '用户') return 'user';
  return DEFAULT_SEARCH_TAB;
}

export interface SearchTabView {
  key: SearchTabKey;
  label: string;
  tabType: number;
}

/**
 * 用响应里的 tabs 元数据渲染 tab 顺序与标题（tabType→key 映射）；
 * 过滤上游可能仍返回的「买书」Tab；响应缺省时回退本地 9 个分类，并补齐缺失项。
 */
export function normalizeSearchTabTabs(rawTabs: unknown): SearchTabView[] {
  const out: SearchTabView[] = [];
  const seen = new Set<SearchTabKey>();
  if (Array.isArray(rawTabs)) {
    for (const raw of rawTabs) {
      if (!raw || typeof raw !== 'object') continue;
      const src = raw as Partial<SearchTabMeta>;
      if (isRemovedSearchTab(src)) continue;
      let key = searchTabKeyByType(src.tabType);
      if (!key && typeof src.title === 'string') key = normalizeSearchTabKey(src.title);
      if (!key || seen.has(key)) continue;
      const def = SEARCH_TAB_DEFS.find((tab) => tab.key === key);
      const title = typeof src.title === 'string' ? src.title.trim() : '';
      out.push({ key, label: title || def?.label || key, tabType: def?.tabType ?? (Number(src.tabType) || 1) });
      seen.add(key);
    }
  }
  for (const def of SEARCH_TAB_DEFS) {
    if (!seen.has(def.key)) out.push({ key: def.key, label: def.label, tabType: def.tabType });
  }
  return out;
}

export type SearchTabItemType =
  | 'drama'
  | 'manju'
  | 'comic'
  | 'audio'
  | 'book'
  | 'fulltext'
  | 'community'
  | 'user';

const TAB_ITEM_TYPES: SearchTabItemType[] = [
  'drama',
  'manju',
  'comic',
  'audio',
  'book',
  'fulltext',
  'community',
  'user',
];

/** 按 item.type 分发；缺失/未知时按旧版标记推断稳底 */
export function searchTabItemType(item: unknown): SearchTabItemType {
  if (!item || typeof item !== 'object') return 'book';
  const src = item as Record<string, unknown>;
  const raw = String(src.type ?? '').trim().toLowerCase();
  if (raw === 'novel' || raw === 'books') return 'book';
  if ((TAB_ITEM_TYPES as string[]).includes(raw)) return raw as SearchTabItemType;
  if (src.manju) return 'manju';
  if (src.drama) return 'drama';
  if (src.audio) return 'audio';
  if (src.comic || src.comicCandidate) return 'comic';
  return 'book';
}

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

function bool(value: unknown): boolean | undefined {
  return typeof value === 'boolean' ? value : undefined;
}

/** 归一化单条 searchTab 结果（只保留真实存在的字段） */
export function normalizeSearchTabItem(raw: unknown): SearchTabItem | null {
  if (!raw || typeof raw !== 'object') return null;
  const src = raw as Record<string, unknown>;
  const type = searchTabItemType(src);
  const id = str(src.id) || str(src.bookId) || str(src.seriesId) || str(src.userId) || str(src.topicId);
  const title = str(src.title) || str(src.name) || str(src.author);
  if (!id && !title) return null;
  const item: SearchTabItem = { type, id, title };
  const strFields: (keyof SearchTabItem)[] = [
    'author', 'userName', 'cover', 'abstract', 'highlightTitle', 'highlightAbstract', 'highlightContent',
    'highlightTitleRich', 'highlightAbstractRich', 'category', 'tags', 'bookId',
    'creationStatus', 'status', 'latestChapter', 'readCntText', 'vid', 'seriesId',
    'recText', 'rawBookName', 'relatedNovelId', 'topicId', 'recommendGroupId', 'userId',
    'avatar', 'encodeUserId', 'recommendText', 'description',
  ];
  for (const key of strFields) {
    const value = str(src[key]);
    if (value) (item as Record<string, unknown>)[key] = value;
  }
  const numFields: (keyof SearchTabItem)[] = [
    'score', 'wordCount', 'readCount', 'listenCount', 'serialCount', 'episodeCount',
    'episode', 'playCount', 'duration', 'commentCount', 'visitCount', 'withBookCount',
    'likedCount',
  ];
  for (const key of numFields) {
    const value = num(src[key]);
    if (value !== undefined) (item as Record<string, unknown>)[key] = value;
  }
  const boolFields: (keyof SearchTabItem)[] = ['drama', 'manju', 'audio', 'comic', 'isAuthor', 'isVip', 'canFollow'];
  for (const key of boolFields) {
    const value = bool(src[key]);
    if (value !== undefined) (item as Record<string, unknown>)[key] = value;
  }
  return item;
}

export function searchTabItemKey(item: SearchTabItem): string {
  return `${searchTabItemType(item)}:${item.id || item.title || ''}`;
}

export interface SearchTabPage {
  items: SearchTabItem[];
  total: number | null;
  hasMore: boolean;
  nextOffset: number;
  passback: string;
  tabs: SearchTabView[];
  query: string;
  searchId: string;
}

/** 归一化 searchTab 响应页（去重 + nextOffset/passback） */
export function normalizeSearchTabPage(result: unknown): SearchTabPage {
  if (!result || typeof result !== 'object') {
    return { items: [], total: null, hasMore: false, nextOffset: 0, passback: '', tabs: normalizeSearchTabTabs(null), query: '', searchId: '' };
  }
  const src = result as SearchTabResult & Record<string, unknown>;
  const rawItems = Array.isArray(src.items) ? src.items : [];
  const seen = new Set<string>();
  const items: SearchTabItem[] = [];
  for (const raw of rawItems) {
    const item = normalizeSearchTabItem(raw);
    if (!item) continue;
    // 过滤上游把「相关搜索」推荐 cell 归一化成的无 id 伪条目（无法跳转，也不是真实结果）
    if (!item.id || item.title === '相关搜索' || item.id === '相关搜索') continue;
    const key = searchTabItemKey(item);
    if (seen.has(key)) continue;
    seen.add(key);
    items.push(item);
  }
  const totalNum = num(src.total);
  const offsetNum = num(src.offset);
  const rawNext = num(src.nextOffset);
  const nextOffset = rawNext !== undefined && rawNext >= 0
    ? Math.floor(rawNext)
    : Math.max(0, Math.floor(offsetNum ?? 0)) + items.length;
  return {
    items,
    total: totalNum !== undefined ? Math.max(0, Math.floor(totalNum)) : null,
    hasMore: src.hasMore === true,
    nextOffset,
    passback: str(src.passback),
    tabs: normalizeSearchTabTabs(src.tabs),
    query: str(src.query),
    searchId: str(src.searchId),
  };
}

/** 追加一页 searchTab 结果：按 type+id 去重保序；空页/全重复/offset 不前进时判停 */
export function mergeSearchTabPage(
  existing: readonly SearchTabItem[],
  result: unknown,
  requestOffset = 0,
): SearchTabPage & { added: number } {
  const base = Array.isArray(existing) ? [...existing] : [];
  const page = normalizeSearchTabPage(result);
  const seen = new Set(base.map((item) => searchTabItemKey(item)));
  const items = [...base];
  let added = 0;
  for (const item of page.items) {
    const key = searchTabItemKey(item);
    if (seen.has(key)) continue;
    seen.add(key);
    items.push(item);
    added += 1;
  }
  const advanced = page.nextOffset > requestOffset || page.passback !== '';
  const hasMore = page.hasMore && page.items.length > 0 && added > 0 && advanced;
  return { ...page, items, added, hasMore };
}

/** 数量格式：万/亿（保留 1 位小数，去掉 .0） */
export function formatCountText(value: unknown): string {
  const n = num(value);
  if (n === undefined || n <= 0) return '';
  const fmt = (v: number): string => {
    const rounded = v >= 100 ? Math.round(v) : Math.round(v * 10) / 10;
    return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1);
  };
  if (n >= 1e8) return `${fmt(n / 1e8)}亿`;
  if (n >= 1e4) return `${fmt(n / 1e4)}万`;
  return String(Math.floor(n));
}

export function searchTabBadgeLabel(type: string): string {
  switch (type) {
    case 'drama': return '短剧';
    case 'manju': return '漫剧';
    case 'comic': return '漫画';
    case 'audio': return '听书';
    case 'fulltext': return '全文';
    case 'community': return '社区';
    case 'user': return '用户';
    default: return '小说';
  }
}

/** searchTab 条目点击落点：短剧/漫剧进播放页，听书进正文听书，社区/用户进对应页，其余进书详情 */
export function searchTabItemHref(item: SearchTabItem): string {
  const type = searchTabItemType(item);
  const id = item.seriesId || item.vid || item.id || '';
  if (type === 'drama' || type === 'manju') {
    return `/drama/${encodeURIComponent(id)}`;
  }
  if (type === 'audio') {
    const textId = item.relatedNovelId && item.relatedNovelId !== id ? item.relatedNovelId : id;
    return `/reader/${encodeURIComponent(textId)}?listen=1`;
  }
  if (type === 'user') {
    return `/user/${encodeURIComponent(item.userId || item.id || '')}`;
  }
  if (type === 'community') {
    if (item.topicId) return `/community/topic/${encodeURIComponent(item.topicId)}`;
    if (item.recommendGroupId && item.id && item.recommendGroupId === item.id) {
      return `/community/topic/${encodeURIComponent(item.id)}`;
    }
    return `/community/post/${encodeURIComponent(item.id || '')}`;
  }
  return `/book/${encodeURIComponent(item.id || '')}`;
}

/** 综合 Tab 过滤社区/用户条目（由专属 Tab 展示），其余 Tab 原样返回 */
export function filterSearchTabDisplayItems(
  items: readonly SearchTabItem[],
  tab: SearchTabKey,
): SearchTabItem[] {
  if (normalizeSearchTabKey(tab) !== 'all') return [...items];
  return items.filter((item) => {
    const type = searchTabItemType(item);
    return type !== 'community' && type !== 'user';
  });
}

export function searchTabStatusText(creationStatus?: string, status?: string): string {
  const raw = String(status || creationStatus || '').trim();
  if (raw === '0') return '已完结';
  if (raw === '1') return '连载中';
  return raw;
}

export interface SearchTabRowView {
  type: SearchTabItemType;
  title: string;
  cover: string;
  scoreText: string;
  typeTag: string;
  authorText: string;
  metaParts: string[];
}

/** 紧凑列表行卡（短剧/漫剧/漫画/听书/书籍）展示数据归一 */
export function searchTabRowView(item: SearchTabItem): SearchTabRowView {
  const type = searchTabItemType(item);
  const title = item.title || item.author || '';
  const score = Number(item.score);
  const scoreText = Number.isFinite(score) && score > 0 ? `${score.toFixed(1)}分` : '';
  const author = String(item.author || '').trim();
  const authorText = author ? `作者：${author}` : type === 'audio' ? '主播' : '';
  const status = searchTabStatusText(item.creationStatus, item.status);
  const readText = item.readCntText || (item.readCount && item.readCount > 0 ? `${formatCountText(item.readCount)}在读` : '');
  const metaParts: string[] = [];
  if (type === 'drama' || type === 'manju') {
    if (item.episodeCount && item.episodeCount > 0) metaParts.push(`共 ${Math.floor(item.episodeCount)} 集`);
    if (item.playCount && item.playCount > 0) metaParts.push(`${formatCountText(item.playCount)}播放`);
    if (item.category) metaParts.push(item.category);
  } else if (type === 'comic') {
    if (status) metaParts.push(status);
    if (item.latestChapter) metaParts.push(item.latestChapter);
    if (item.category) metaParts.push(item.category);
  } else if (type === 'audio') {
    if (status) metaParts.push(status);
    if (item.listenCount && item.listenCount > 0) metaParts.push(`${formatCountText(item.listenCount)}人在听`);
    else if (readText) metaParts.push(readText);
    if (item.category) metaParts.push(item.category);
  } else {
    if (status) metaParts.push(status);
    if (item.wordCount && item.wordCount > 0) metaParts.push(`${formatCountText(item.wordCount)}字`);
    if (readText) metaParts.push(readText);
    if (item.category) metaParts.push(item.category);
  }
  const tag = type === 'book' || type === 'fulltext' || type === 'community' || type === 'user'
    ? ''
    : searchTabBadgeLabel(type);
  return { type, title, cover: item.cover || '', scoreText, typeTag: tag, authorText, metaParts };
}

export interface SearchTabCommunityView {
  title: string;
  excerpt: string;
  cover: string;
  author: string;
  stats: string[];
  href: string;
}

/** 社区结果卡展示数据归一（标题/片段/真实封面/统计行/跳转） */
export function searchTabCommunityView(item: SearchTabItem): SearchTabCommunityView {
  const title = item.title || item.author || item.userName || '';
  const excerpt = item.highlightContent || item.highlightAbstractRich || item.highlightAbstract || item.abstract || '';
  const stats: string[] = [];
  if (item.commentCount && item.commentCount > 0) stats.push(`${formatCountText(item.commentCount)}个帖子`);
  if (item.visitCount && item.visitCount > 0) stats.push(`${formatCountText(item.visitCount)}书友在看`);
  if (item.likedCount && item.likedCount > 0) stats.push(`点赞 ${formatCountText(item.likedCount)}`);
  if (item.withBookCount && item.withBookCount > 0) stats.push(`涉及 ${item.withBookCount} 本书`);
  return {
    title,
    excerpt,
    cover: item.cover || '',
    author: item.author || item.userName || '',
    stats,
    href: searchTabItemHref(item),
  };
}

export interface SearchTabUserView {
  name: string;
  initial: string;
  avatar: string;
  isAuthor: boolean;
  isVip: boolean;
  description: string;
  recommendText: string;
  userId: string;
  href: string;
}

/** 用户行卡展示数据归一（头像/昵称/作者标/简介/查看主页 id） */
export function searchTabUserView(item: SearchTabItem): SearchTabUserView {
  const name = item.title || item.author || item.userName || '用户';
  const userId = String(item.userId || item.id || '').trim();
  return {
    name,
    initial: name.slice(0, 1) || '用',
    avatar: item.avatar || item.cover || '',
    isAuthor: item.isAuthor === true,
    isVip: item.isVip === true,
    description: item.description || item.abstract || '',
    recommendText: item.recommendText || '',
    userId,
    href: userId ? `/user/${encodeURIComponent(userId)}` : '',
  };
}

export interface SearchTabFulltextView {
  excerpt: string;
  title: string;
  cover: string;
  scoreText: string;
  metaParts: string[];
  href: string;
}

/** 全文结果卡展示数据归一（上方命中片段 + 下方书籍信息行） */
export function searchTabFulltextView(item: SearchTabItem): SearchTabFulltextView {
  const excerpt = item.highlightContent || item.highlightAbstractRich || item.highlightAbstract || item.abstract || '';
  const title = item.title || '';
  const score = Number(item.score);
  const scoreText = Number.isFinite(score) && score > 0 ? `${score.toFixed(1)}分` : '';
  const status = searchTabStatusText(item.creationStatus, item.status);
  const readText = item.readCntText || (item.readCount && item.readCount > 0 ? `${formatCountText(item.readCount)}在读` : '');
  const metaParts = [item.author, item.category, status, readText].filter(Boolean) as string[];
  return {
    excerpt,
    title,
    cover: item.cover || '',
    scoreText,
    metaParts,
    href: searchTabItemHref(item),
  };
}

/** 旧 api.search 结果 → searchTab 条目（searchTab 不可用时的兼容回退） */
export function legacyBooksToTabItems(books: readonly Book[]): SearchTabItem[] {
  const out: SearchTabItem[] = [];
  for (const book of books) {
    const legacyType = searchResultType(book);
    const type: SearchTabItemType = legacyType === 'drama'
      ? (book.type === 'novel' && !book.seriesId ? 'book' : 'drama')
      : legacyType === 'comic'
        ? 'comic'
        : legacyType === 'audio'
          ? 'audio'
          : 'book';
    out.push({
      ...book,
      type,
      id: book.id,
      title: book.title,
      author: book.author,
      cover: book.cover,
      abstract: book.description,
      category: book.category,
      score: Number(book.score) || undefined,
      latestChapter: book.latestChapter,
      episodeCount: book.episodeCount,
      seriesId: book.seriesId,
      relatedNovelId: book.novelId,
      readCount: book.readCount,
    });
  }
  return out;
}
