import type { Book, SearchBookType, SearchTabType } from '@/types';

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
