import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { FireOutlined } from '@ant-design/icons';
import ErrorRetry from '@/components/ErrorRetry';
import InlineLoading from '@/components/InlineLoading';
import SearchResultCard from '@/components/SearchResultCard';
import * as api from '@/services/api';
import { humanizeError } from '@/utils/toast';
import { mergeBookPage } from '@/utils/bookPaging';
import { normalizeHotSearchWords } from '@/utils/searchHot';
import {
  SEARCH_TYPE_TABS,
  filterResultsByTab,
  groupSearchResults,
  normalizeSearchCache,
  normalizeSearchType,
} from '@/utils/searchTypes';
import {
  addSearchHistory,
  normalizeSearchQuery,
  readSearchHistory,
  writeSearchHistory,
} from '@/utils/searchHistory';
import type { Book, SearchTabType } from '@/types';

// 从搜索结果点进书再退回来时，关键词、类型和结果都还在（页面切走会卸载组件）
const SEARCH_CACHE_KEY = 'fanqie.search.v2';

type SearchCache = { query: string; books: Book[]; page: number; hasMore: boolean; type: SearchTabType };

function readCache(): SearchCache {
  try {
    return normalizeSearchCache(JSON.parse(sessionStorage.getItem(SEARCH_CACHE_KEY) || 'null'));
  } catch {
    return { query: '', books: [], page: 0, hasMore: false, type: 'all' };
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
  const [type, setType] = useState<SearchTabType>('all');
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
  const typeRef = useRef<SearchTabType>('all');

  const applyBooks = useCallback((next: Book[]) => {
    booksRef.current = next;
    setBooks(next);
  }, []);

  const applyType = useCallback((next: SearchTabType) => {
    const normalized = normalizeSearchType(next);
    typeRef.current = normalized;
    setType(normalized);
  }, []);

  const updateHistory = useCallback((next: string[]) => {
    historyRef.current = next;
    setHistory(next);
    writeSearchHistory(next);
  }, []);

  const runSearch = useCallback(
    async (raw: string, tabOverride?: SearchTabType) => {
      const q = normalizeSearchQuery(raw);
      if (!q) return;
      const nextType = normalizeSearchType(tabOverride ?? typeRef.current);
      const seq = ++seqRef.current;
      setQuery(q);
      applyType(nextType);
      setLoading(true);
      setSearched(true);
      setError('');
      setMoreError('');
      setLoadingMore(false);
      applyBooks([]);
      setPage(0);
      setHasMore(false);
      try {
        const res = await api.search(q, 0, nextType);
        if (seq !== seqRef.current) return;
        const incoming = Array.isArray(res?.books) ? res.books : [];
        const merged = mergeBookPage([], incoming, res);
        applyBooks(merged.books);
        setPage(0);
        setHasMore(merged.hasMore);
        updateHistory(addSearchHistory(historyRef.current, q));
        writeCache({ query: q, books: merged.books, page: 0, hasMore: merged.hasMore, type: nextType });
      } catch (e) {
        if (seq !== seqRef.current) return;
        setError(humanizeError(e, '搜索失败'));
      } finally {
        if (seq === seqRef.current) setLoading(false);
      }
    },
    [applyBooks, applyType, updateHistory],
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
    void runSearch(q, 'all');
  }, [urlQ, runSearch]);

  // 没有 URL 关键词时，回到这一页先把上次的结果摆回来（兼容旧版只有 query/books 的缓存）
  useEffect(() => {
    if (urlQ) return;
    const cached = readCache();
    if (!cached.query) return;
    setQuery(cached.query);
    applyType(cached.type);
    applyBooks(cached.books);
    setPage(cached.page);
    setHasMore(cached.hasMore);
    setSearched(true);
  }, [applyBooks, applyType, urlQ]);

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

  // 切换类型 Tab：已有关键词时用对应 type 重新搜索；还没搜索时只切 tab
  const switchType = useCallback(
    (next: SearchTabType) => {
      const normalized = normalizeSearchType(next);
      if (normalized === typeRef.current) return;
      applyType(normalized);
      const q = normalizeSearchQuery(query);
      if (q) {
        void runSearch(q, normalized);
      } else {
        writeCache({ query: '', books: [], page: 0, hasMore: false, type: normalized });
      }
    },
    [applyType, query, runSearch],
  );

  const loadMore = useCallback(async () => {
    const q = normalizeSearchQuery(query);
    if (!q || loading || loadingMore || !hasMore) return;
    const nextPage = page + 1;
    const seq = ++seqRef.current;
    setLoadingMore(true);
    setMoreError('');
    try {
      const res = await api.search(q, nextPage, typeRef.current);
      if (seq !== seqRef.current) return;
      const incoming = Array.isArray(res?.books) ? res.books : [];
      const merged = mergeBookPage(booksRef.current, incoming, res);
      applyBooks(merged.books);
      setPage(nextPage);
      setHasMore(merged.hasMore);
      writeCache({ query: q, books: merged.books, page: nextPage, hasMore: merged.hasMore, type: typeRef.current });
    } catch (e) {
      if (seq !== seqRef.current) return;
      setMoreError(humanizeError(e, '加载更多失败'));
    } finally {
      if (seq === seqRef.current) setLoadingMore(false);
    }
  }, [query, loading, loadingMore, hasMore, page, applyBooks]);

  const groups = useMemo(() => groupSearchResults(books), [books]);
  const tabBooks = useMemo(() => {
    if (type === 'all') return books;
    const filtered = filterResultsByTab(books, type);
    return filtered.length > 0 ? filtered : books;
  }, [books, type]);

  const typeTabs = (
    <div className="category-tabs search-type-tabs" role="tablist" aria-label="搜索类型">
      {SEARCH_TYPE_TABS.map((tab) => {
        const active = type === tab.key;
        return (
          <button
            key={tab.key}
            type="button"
            role="tab"
            aria-selected={active}
            className={`category-tab${active ? ' active' : ''}`}
            data-search-type={tab.key}
            onClick={() => switchType(tab.key)}
          >
            {tab.label}
          </button>
        );
      })}
    </div>
  );

  return (
    <div className="discover-page search-page">
      <h1 className="page-title">搜索</h1>

      <div className="search-bar">
        <input
          placeholder="输入书名、短剧、漫画或听书关键词..."
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && doSearch()}
        />
        <button onClick={doSearch} disabled={loading}>
          搜索
        </button>
      </div>

      {typeTabs}

      {loading ? (
        <div className="loading">
          <InlineLoading text="正在搜索…" />
        </div>
      ) : error ? (
        <ErrorRetry message={error} onRetry={() => void runSearch(query)} />
      ) : books.length > 0 ? (
        <>
          {type === 'all' ? (
            groups.map((g) => (
              <section key={g.key} className="search-group" data-group={g.key}>
                <h2 className="search-group-title">{g.label}</h2>
                <div className="book-grid search-result-grid">
                  {g.items.map((book) => (
                    <SearchResultCard key={`${g.key}-${book.id}`} book={book} />
                  ))}
                </div>
              </section>
            ))
          ) : (
            <section className="search-group" data-group={type}>
              <h2 className="search-group-title">
                {SEARCH_TYPE_TABS.find((tab) => tab.key === type)?.label || '结果'}
                <span className="search-group-count">{tabBooks.length}</span>
              </h2>
              <div className="book-grid search-result-grid">
                {tabBooks.map((book) => (
                  <SearchResultCard key={`${type}-${book.id}`} book={book} />
                ))}
              </div>
            </section>
          )}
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
          <p>未找到相关内容</p>
          <p className="empty-sub">换个关键词或切换类型试试</p>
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
              <p>搜索你想看的小说、短剧、漫画或听书</p>
            </div>
          )}
        </>
      )}
    </div>
  );
}
