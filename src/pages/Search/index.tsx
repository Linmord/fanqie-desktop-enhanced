import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { FireOutlined } from '@ant-design/icons';
import BookCard from '@/components/BookCard';
import ErrorRetry from '@/components/ErrorRetry';
import InlineLoading from '@/components/InlineLoading';
import * as api from '@/services/api';
import { humanizeError } from '@/utils/toast';
import { mergeBookPage } from '@/utils/bookPaging';
import { normalizeHotSearchWords } from '@/utils/searchHot';
import {
  addSearchHistory,
  normalizeSearchQuery,
  readSearchHistory,
  writeSearchHistory,
} from '@/utils/searchHistory';
import type { Book } from '@/types';

// 从搜索结果点进书再退回来时，关键词和结果都还在（页面切走会卸载组件）
const SEARCH_CACHE_KEY = 'fanqie.search.v2';

type SearchCache = { query: string; books: Book[]; page: number; hasMore: boolean };

function readCache(): SearchCache {
  try {
    const raw = JSON.parse(sessionStorage.getItem(SEARCH_CACHE_KEY) || 'null');
    if (!raw || !Array.isArray(raw.books)) {
      return { query: '', books: [], page: 0, hasMore: false };
    }
    const books = raw.books as Book[];
    const page = Number.isFinite(Number(raw.page)) ? Math.max(0, Number(raw.page)) : 0;
    const hasMore = typeof raw.hasMore === 'boolean' ? raw.hasMore : books.length >= 20;
    return { query: String(raw.query || ''), books, page, hasMore };
  } catch {
    return { query: '', books: [], page: 0, hasMore: false };
  }
}

function writeCache(cache: SearchCache) {
  try {
    sessionStorage.setItem(SEARCH_CACHE_KEY, JSON.stringify(cache));
  } catch {
    /* 存不下就算了 */
  }
}

export default function Search() {
  const [searchParams] = useSearchParams();
  const urlQ = searchParams.get('q') || '';

  const [query, setQuery] = useState('');
  const [books, setBooks] = useState<Book[]>([]);
  const [loading, setLoading] = useState(false);
  const [searched, setSearched] = useState(false);
  const [page, setPage] = useState(0);
  const [hasMore, setHasMore] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState('');
  const [moreError, setMoreError] = useState('');
  const [history, setHistory] = useState<string[]>(() => readSearchHistory());
  const [hotWords, setHotWords] = useState<string[]>([]);
  const [hotLoading, setHotLoading] = useState(true);

  const booksRef = useRef<Book[]>([]);
  const historyRef = useRef<string[]>(history);
  const seqRef = useRef(0);
  const handledUrlRef = useRef('');

  const applyBooks = useCallback((next: Book[]) => {
    booksRef.current = next;
    setBooks(next);
  }, []);

  const updateHistory = useCallback((next: string[]) => {
    historyRef.current = next;
    setHistory(next);
    writeSearchHistory(next);
  }, []);

  const runSearch = useCallback(
    async (raw: string) => {
      const q = normalizeSearchQuery(raw);
      if (!q) return;
      const seq = ++seqRef.current;
      setQuery(q);
      setLoading(true);
      setSearched(true);
      setError('');
      setMoreError('');
      setLoadingMore(false);
      applyBooks([]);
      setPage(0);
      setHasMore(false);
      try {
        const res = await api.search(q, 0);
        if (seq !== seqRef.current) return;
        const incoming = Array.isArray(res?.books) ? res.books : [];
        const merged = mergeBookPage([], incoming, res);
        applyBooks(merged.books);
        setPage(0);
        setHasMore(merged.hasMore);
        updateHistory(addSearchHistory(historyRef.current, q));
        writeCache({ query: q, books: merged.books, page: 0, hasMore: merged.hasMore });
      } catch (e) {
        if (seq !== seqRef.current) return;
        setError(humanizeError(e, '搜索失败'));
      } finally {
        if (seq === seqRef.current) setLoading(false);
      }
    },
    [applyBooks, updateHistory],
  );

  // 热搜词：复用社区热搜 RPC，仅 available && items 非空时展示；失败静默隐藏，不阻塞搜索
  useEffect(() => {
    let alive = true;
    setHotLoading(true);
    void api
      .communityHotSearch()
      .then((res) => {
        if (alive) setHotWords(normalizeHotSearchWords(res));
      })
      .catch(() => {
        if (alive) setHotWords([]);
      })
      .finally(() => {
        if (alive) setHotLoading(false);
      });
    return () => {
      alive = false;
    };
  }, []);

  // URL ?q=xxx（书籍详情作者名点击会跳过来）：进入时自动填充并搜索一次
  useEffect(() => {
    if (!urlQ) return;
    const q = normalizeSearchQuery(urlQ);
    if (!q || handledUrlRef.current === q) return;
    handledUrlRef.current = q;
    void runSearch(q);
  }, [urlQ, runSearch]);

  // 没有 URL 关键词时，回到这一页先把上次的结果摆回来（兼容旧版只有 query/books 的缓存）
  useEffect(() => {
    if (urlQ) return;
    const cached = readCache();
    if (!cached.query) return;
    setQuery(cached.query);
    applyBooks(cached.books);
    setPage(cached.page);
    setHasMore(cached.hasMore);
    setSearched(true);
  }, [applyBooks, urlQ]);

  const doSearch = useCallback(() => {
    void runSearch(query);
  }, [query, runSearch]);

  const searchFromHistory = useCallback(
    (term: string) => {
      setQuery(term);
      void runSearch(term);
    },
    [runSearch],
  );

  const loadMore = useCallback(async () => {
    const q = normalizeSearchQuery(query);
    if (!q || loading || loadingMore || !hasMore) return;
    const nextPage = page + 1;
    const seq = ++seqRef.current;
    setLoadingMore(true);
    setMoreError('');
    try {
      const res = await api.search(q, nextPage);
      if (seq !== seqRef.current) return;
      const incoming = Array.isArray(res?.books) ? res.books : [];
      const merged = mergeBookPage(booksRef.current, incoming, res);
      applyBooks(merged.books);
      setPage(nextPage);
      setHasMore(merged.hasMore);
      writeCache({ query: q, books: merged.books, page: nextPage, hasMore: merged.hasMore });
    } catch (e) {
      if (seq !== seqRef.current) return;
      setMoreError(humanizeError(e, '加载更多失败'));
    } finally {
      if (seq === seqRef.current) setLoadingMore(false);
    }
  }, [query, loading, loadingMore, hasMore, page, applyBooks]);

  // 按类型分组：短剧 / 听书 / 漫画 / 书籍
  const groups = useMemo(() => {
    const drama: Book[] = [];
    const audio: Book[] = [];
    const comic: Book[] = [];
    const plain: Book[] = [];
    for (const b of books) {
      if (b.drama) drama.push(b);
      else if (b.audio) audio.push(b);
      else if (b.comic) comic.push(b);
      else plain.push(b);
    }
    return [
      { key: 'drama', label: '短剧', items: drama },
      { key: 'audio', label: '听书', items: audio },
      { key: 'comic', label: '漫画', items: comic },
      { key: 'book', label: '书籍', items: plain },
    ].filter((g) => g.items.length > 0);
  }, [books]);

  return (
    <div className="discover-page search-page">
      <h1 className="page-title">搜索</h1>

      <div className="search-bar">
        <input
          placeholder="输入书名或作者..."
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && doSearch()}
        />
        <button onClick={doSearch} disabled={loading}>
          搜索
        </button>
      </div>

      {loading ? (
        <div className="loading">
          <InlineLoading text="正在搜索…" />
        </div>
      ) : error ? (
        <ErrorRetry message={error} onRetry={() => void runSearch(query)} />
      ) : groups.length > 0 ? (
        <>
          {groups.map((g) => (
            <section key={g.key} className="search-group">
              <h2 className="search-group-title">{g.label}</h2>
              <div className="book-grid">
                {g.items.map((book) => (
                  <BookCard key={book.id} book={book} />
                ))}
              </div>
            </section>
          ))}
          <div className="discover-footer">
            {moreError && <ErrorRetry compact message={moreError} onRetry={() => void loadMore()} />}
            {hasMore ? (
              <button
                type="button"
                className="discover-more-btn"
                disabled={loadingMore}
                onClick={() => void loadMore()}
              >
                {loadingMore ? '加载中…' : '加载更多'}
              </button>
            ) : (
              <span className="discover-end">没有更多了</span>
            )}
          </div>
        </>
      ) : searched ? (
        <div className="empty-state">
          <p>未找到相关书籍</p>
        </div>
      ) : (
        <>
          {(hotLoading || hotWords.length > 0) && (
            <section className="search-hot" aria-label="热搜">
              <div className="search-history-head">
                <h2 className="search-history-title">
                  <FireOutlined className="search-hot-icon" /> 热搜
                </h2>
              </div>
              {hotLoading ? (
                <div className="search-hot-skeleton" aria-label="正在加载热搜">
                  {[0, 1, 2, 3, 4, 5, 6, 7].map((index) => (
                    <span key={index} className="search-hot-skeleton-chip" />
                  ))}
                </div>
              ) : (
                <div className="search-history-list">
                  {hotWords.map((word, index) => (
                    <button
                      key={word}
                      type="button"
                      className={`search-hot-chip${index < 3 ? ' top' : ''}`}
                      title={word}
                      onClick={() => searchFromHistory(word)}
                    >
                      <span className="search-hot-rank">{index + 1}</span>
                      <span className="search-hot-word">{word}</span>
                    </button>
                  ))}
                </div>
              )}
            </section>
          )}

          {history.length > 0 && (
            <section className="search-history" aria-label="搜索历史">
              <div className="search-history-head">
                <h2 className="search-history-title">搜索历史</h2>
                <button
                  type="button"
                  className="search-history-clear"
                  onClick={() => updateHistory([])}
                >
                  清空
                </button>
              </div>
              <div className="search-history-list">
                {history.map((term) => (
                  <button
                    key={term}
                    type="button"
                    className="search-history-chip"
                    title={term}
                    onClick={() => searchFromHistory(term)}
                  >
                    {term}
                  </button>
                ))}
              </div>
            </section>
          )}

          {!hotLoading && hotWords.length === 0 && history.length === 0 && (
            <div className="empty-state">
              <p>搜索你想看的小说</p>
            </div>
          )}
        </>
      )}
    </div>
  );
}
