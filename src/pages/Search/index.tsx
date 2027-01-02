import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { FireOutlined } from '@ant-design/icons';
import ErrorRetry from '@/components/ErrorRetry';
import InlineLoading from '@/components/InlineLoading';
import SearchTabCard from '@/components/SearchTabCard';
import * as api from '@/services/api';
import { humanizeError } from '@/utils/toast';
import { normalizeHotSearchWords } from '@/utils/searchHot';
import {
  DEFAULT_SEARCH_TAB,
  SEARCH_TAB_DEFS,
  filterSearchTabDisplayItems,
  legacyBooksToTabItems,
  mergeSearchTabPage,
  normalizeSearchCache,
  normalizeSearchTabKey,
  normalizeSearchTabItem,
  normalizeSearchTabPage,
  normalizeSearchTabTabs,
  searchTabItemKey,
  searchTabItemType,
} from '@/utils/searchTypes';
import type { SearchTabView } from '@/utils/searchTypes';
import {
  addSearchHistory,
  normalizeSearchQuery,
  readSearchHistory,
  writeSearchHistory,
} from '@/utils/searchHistory';
import type { SearchTabItem, SearchTabKey, SearchTabType } from '@/types';

// 从搜索结果点进书再退回来时，关键词、分类和结果都还在（页面切走会卸载组件）
const SEARCH_TAB_CACHE_KEY = 'fanqie.searchTab.v2';
const LEGACY_CACHE_KEY = 'fanqie.search.v2';

type TabSearchCache = {
  query: string;
  tab: SearchTabKey;
  items: SearchTabItem[];
  total: number | null;
  nextOffset: number;
  passback: string;
  hasMore: boolean;
  tabs: SearchTabView[];
  legacyMode?: boolean;
  legacyPage?: number;
};

const DEFAULT_TABS = normalizeSearchTabTabs([]);

function readTabCache(): TabSearchCache | null {
  try {
    const raw = JSON.parse(sessionStorage.getItem(SEARCH_TAB_CACHE_KEY) || 'null');
    if (!raw || typeof raw !== 'object') return null;
    const src = raw as Record<string, unknown>;
    const query = typeof src.query === 'string' ? src.query : '';
    if (!query) return null;
    const items = Array.isArray(src.items)
      ? src.items.map((item) => normalizeSearchTabItem(item)).filter((item): item is SearchTabItem => item !== null)
      : [];
    const tabs = normalizeSearchTabTabs(Array.isArray(src.tabs) ? src.tabs : []);
    return {
      query,
      tab: normalizeSearchTabKey(src.tab),
      items,
      total: typeof src.total === 'number' ? src.total : null,
      nextOffset: typeof src.nextOffset === 'number' && src.nextOffset >= 0 ? src.nextOffset : items.length,
      passback: typeof src.passback === 'string' ? src.passback : '',
      hasMore: src.hasMore === true,
      tabs: tabs.length > 0 ? tabs : DEFAULT_TABS,
      legacyMode: src.legacyMode === true,
      legacyPage: typeof src.legacyPage === 'number' ? src.legacyPage : 0,
    };
  } catch {
    return null;
  }
}

function writeTabCache(cache: TabSearchCache) {
  try {
    sessionStorage.setItem(SEARCH_TAB_CACHE_KEY, JSON.stringify(cache));
  } catch {
    /* 存不下就算了 */
  }
}

/** 旧缓存（r2 的 api.search 结果）迁过来，避免升级瞬间丢上次搜索 */
function readLegacyCache(): TabSearchCache | null {
  try {
    const cached = normalizeSearchCache(JSON.parse(sessionStorage.getItem(LEGACY_CACHE_KEY) || 'null'));
    if (!cached.query) return null;
    const legacyTab: SearchTabKey = cached.type === 'novel' ? 'book' : normalizeSearchTabKey(cached.type);
    const items = legacyBooksToTabItems(cached.books);
    return {
      query: cached.query,
      tab: legacyTab,
      items,
      total: items.length,
      nextOffset: items.length,
      passback: '',
      hasMore: cached.hasMore,
      tabs: DEFAULT_TABS,
      legacyMode: true,
      legacyPage: cached.page,
    };
  } catch {
    return null;
  }
}

/** 旧 api.search 能承载的分类（其余分类只能上新接口） */
const LEGACY_TAB_MAP: Partial<Record<SearchTabKey, SearchTabType>> = {
  all: 'all',
  drama: 'drama',
  comic: 'comic',
  audio: 'audio',
  book: 'novel',
};

export default function Search() {
  const [searchParams] = useSearchParams();
  const urlQ = searchParams.get('q') || '';

  const [query, setQuery] = useState('');
  const [activeQuery, setActiveQuery] = useState('');
  const [tab, setTab] = useState<SearchTabKey>(DEFAULT_SEARCH_TAB);
  const [tabs, setTabs] = useState<SearchTabView[]>(DEFAULT_TABS);
  const [items, setItems] = useState<SearchTabItem[]>([]);
  const [total, setTotal] = useState<number | null>(null);
  const [loading, setLoading] = useState(false);
  const [searched, setSearched] = useState(false);
  const [hasMore, setHasMore] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState('');
  const [moreError, setMoreError] = useState('');
  const [fallbackNotice, setFallbackNotice] = useState(false);
  const [history, setHistory] = useState<string[]>(() => readSearchHistory());
  const [hotWords, setHotWords] = useState<string[]>([]);
  const [hotLoading, setHotLoading] = useState(true);

  const itemsRef = useRef<SearchTabItem[]>([]);
  const activeQueryRef = useRef('');
  const tabRef = useRef<SearchTabKey>(DEFAULT_SEARCH_TAB);
  const tabsRef = useRef<SearchTabView[]>(DEFAULT_TABS);
  const offsetRef = useRef(0);
  const passbackRef = useRef('');
  const legacyModeRef = useRef(false);
  const legacyPageRef = useRef(0);
  const historyRef = useRef<string[]>(history);
  const seqRef = useRef(0);
  const handledUrlRef = useRef('');
  const tabListRef = useRef<HTMLDivElement | null>(null);

  const applyItems = useCallback((next: SearchTabItem[]) => {
    itemsRef.current = next;
    setItems(next);
  }, []);

  const applyTab = useCallback((next: SearchTabKey) => {
    const normalized = normalizeSearchTabKey(next);
    tabRef.current = normalized;
    setTab(normalized);
  }, []);

  const applyTabs = useCallback((next: SearchTabView[]) => {
    const value = next.length > 0 ? next : DEFAULT_TABS;
    tabsRef.current = value;
    setTabs(value);
  }, []);

  const updateHistory = useCallback((next: string[]) => {
    historyRef.current = next;
    setHistory(next);
    writeSearchHistory(next);
  }, []);

  const persistCache = useCallback(
    (overrides?: Partial<TabSearchCache>) => {
      const q = activeQueryRef.current;
      if (!q) return;
      writeTabCache({
        query: q,
        tab: tabRef.current,
        items: itemsRef.current,
        total: overrides?.total ?? total,
        nextOffset: offsetRef.current,
        passback: passbackRef.current,
        hasMore: overrides?.hasMore ?? hasMore,
        tabs: tabsRef.current,
        legacyMode: legacyModeRef.current,
        legacyPage: legacyPageRef.current,
        ...overrides,
      });
    },
    [hasMore, total],
  );

  const runSearch = useCallback(
    async (raw: string, tabOverride?: SearchTabKey) => {
      const q = normalizeSearchQuery(raw);
      if (!q) return;
      const nextTab = normalizeSearchTabKey(tabOverride ?? tabRef.current);
      const seq = ++seqRef.current;
      setQuery(q);
      applyTab(nextTab);
      setActiveQuery(q);
      activeQueryRef.current = q;
      setLoading(true);
      setSearched(true);
      setError('');
      setMoreError('');
      setFallbackNotice(false);
      setLoadingMore(false);
      setTotal(null);
      applyItems([]);
      offsetRef.current = 0;
      passbackRef.current = '';
      legacyModeRef.current = false;
      legacyPageRef.current = 0;
      setHasMore(false);
      updateHistory(addSearchHistory(historyRef.current, q));
      const requestedTabs = tabsRef.current;

      const runLegacy = async (fallbackReason?: unknown): Promise<boolean> => {
        const legacyType = LEGACY_TAB_MAP[nextTab];
        if (!legacyType) {
          setError(humanizeError(fallbackReason, '搜索失败'));
          return false;
        }
        try {
          const res = await api.search(q, 0, legacyType);
          if (seq !== seqRef.current) return true;
          const incoming = Array.isArray(res?.books) ? res.books : [];
          const mapped = legacyBooksToTabItems(incoming);
          legacyModeRef.current = true;
          legacyPageRef.current = 0;
          applyItems(mapped);
          setTotal(typeof res?.total === 'number' ? res.total : mapped.length);
          offsetRef.current = mapped.length;
          passbackRef.current = '';
          setHasMore(res?.hasMore === true && mapped.length > 0);
          setFallbackNotice(true);
          persistCache({
            total: typeof res?.total === 'number' ? res.total : mapped.length,
            hasMore: res?.hasMore === true && mapped.length > 0,
            legacyMode: true,
            legacyPage: 0,
          });
          return true;
        } catch (fallbackErr) {
          if (seq === seqRef.current) setError(humanizeError(fallbackErr, '搜索失败'));
          return false;
        }
      };

      try {
        if (typeof api.searchTab !== 'function' || !api.canSearchTab) {
          await runLegacy('当前服务端不支持分类搜索');
          return;
        }
        const res = await api.searchTab({ query: q, tab: nextTab, offset: 0 });
        if (seq !== seqRef.current) return;
        const page = normalizeSearchTabPage(res);
        if (page.tabs.length > 0) applyTabs(page.tabs);
        else applyTabs(requestedTabs);
        applyItems(page.items);
        setTotal(page.total);
        offsetRef.current = page.nextOffset;
        passbackRef.current = page.passback;
        setHasMore(page.hasMore && (page.nextOffset > 0 || page.passback !== ''));
        persistCache({
          total: page.total,
          hasMore: page.hasMore && (page.nextOffset > 0 || page.passback !== ''),
          legacyMode: false,
          legacyPage: 0,
        });
      } catch (e) {
        if (seq !== seqRef.current) return;
        // searchTab 报错时，支持旧接口的分类回退旧 api.search 并提示用户
        await runLegacy(e);
      } finally {
        if (seq === seqRef.current) setLoading(false);
      }
    },
    [applyItems, applyTab, applyTabs, persistCache, updateHistory],
  );

  // 热搜词：复用社区热搜 RPC，仅 items 非空时展示；失败静默隐藏，不阻塞搜索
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

  // URL ?q=xxx：进入时自动填充并搜索一次
  useEffect(() => {
    if (!urlQ) return;
    const q = normalizeSearchQuery(urlQ);
    if (!q || handledUrlRef.current === q) return;
    handledUrlRef.current = q;
    void runSearch(q, 'all');
  }, [urlQ, runSearch]);

  // 没有 URL 关键词时，回到这一页先把上次的结果摆回来
  useEffect(() => {
    if (urlQ) return;
    const cached = readTabCache() || readLegacyCache();
    if (!cached?.query) return;
    setQuery(cached.query);
    setActiveQuery(cached.query);
    activeQueryRef.current = cached.query;
    applyTab(cached.tab);
    applyTabs(cached.tabs);
    applyItems(cached.items);
    setTotal(cached.total);
    offsetRef.current = cached.nextOffset;
    passbackRef.current = cached.passback;
    legacyModeRef.current = cached.legacyMode === true;
    legacyPageRef.current = cached.legacyPage || 0;
    setHasMore(cached.hasMore);
    setFallbackNotice(cached.legacyMode === true);
    setSearched(true);
  }, [applyItems, applyTab, applyTabs, urlQ]);

  // 当前选中 tab 滚入可视区（10 个分类在窄屏放不下）
  useEffect(() => {
    if (!searched) return;
    const host = tabListRef.current;
    if (!host || typeof host.querySelector !== 'function') return;
    const el = host.querySelector(`[data-search-tab="${tab}"]`) as HTMLElement | null;
    if (el && typeof el.scrollIntoView === 'function') {
      el.scrollIntoView({ block: 'nearest', inline: 'center', behavior: 'smooth' });
    }
  }, [tab, tabs, searched]);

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

  // 切换分类 Tab：已有关键词时走真分类接口重新搜索；还没搜索时只切 tab
  const switchTab = useCallback(
    (next: SearchTabKey) => {
      const normalized = normalizeSearchTabKey(next);
      if (normalized === tabRef.current) return;
      applyTab(normalized);
      const q = activeQueryRef.current;
      if (q) {
        void runSearch(q, normalized);
      } else {
        applyItems([]);
        setHasMore(false);
        setTotal(null);
        offsetRef.current = 0;
        passbackRef.current = '';
        writeTabCache({
          query: '',
          tab: normalized,
          items: [],
          total: null,
          nextOffset: 0,
          passback: '',
          hasMore: false,
          tabs: tabsRef.current,
        });
      }
    },
    [applyItems, applyTab, runSearch],
  );

  const loadMore = useCallback(async () => {
    const q = activeQueryRef.current;
    if (!q || loading || loadingMore || !hasMore) return;
    const activeTab = tabRef.current;
    const seq = ++seqRef.current;
    setLoadingMore(true);
    setMoreError('');
    try {
      if (legacyModeRef.current) {
        const legacyType = LEGACY_TAB_MAP[activeTab] || 'all';
        const nextPage = legacyPageRef.current + 1;
        const res = await api.search(q, nextPage, legacyType);
        if (seq !== seqRef.current) return;
        const incoming = legacyBooksToTabItems(Array.isArray(res?.books) ? res.books : []);
        const seen = new Set(itemsRef.current.map(searchTabItemKey));
        const fresh = incoming.filter((item) => {
          const key = searchTabItemKey(item);
          if (seen.has(key)) return false;
          seen.add(key);
          return true;
        });
        const merged = [...itemsRef.current, ...fresh];
        const nextHasMore = res?.hasMore === true && incoming.length > 0 && fresh.length > 0;
        legacyPageRef.current = nextPage;
        offsetRef.current = merged.length;
        applyItems(merged);
        setHasMore(nextHasMore);
        persistCache({ hasMore: nextHasMore, legacyMode: true, legacyPage: nextPage });
        return;
      }
      if (typeof api.searchTab !== 'function') return;
      const requestOffset = offsetRef.current;
      const res = await api.searchTab({
        query: q,
        tab: activeTab,
        offset: requestOffset,
        ...(passbackRef.current ? { passback: passbackRef.current } : {}),
      });
      if (seq !== seqRef.current) return;
      const page = normalizeSearchTabPage(res);
      const merged = mergeSearchTabPage(itemsRef.current, res, requestOffset);
      if (page.tabs.length > 0) applyTabs(page.tabs);
      applyItems(merged.items);
      offsetRef.current = page.nextOffset > requestOffset ? page.nextOffset : requestOffset;
      passbackRef.current = page.passback;
      if (page.total !== null) setTotal(page.total);
      setHasMore(merged.hasMore);
      persistCache({ hasMore: merged.hasMore, total: page.total ?? total });
    } catch (e) {
      if (seq !== seqRef.current) return;
      setMoreError(humanizeError(e, '加载更多失败'));
    } finally {
      if (seq === seqRef.current) setLoadingMore(false);
    }
  }, [applyItems, applyTabs, hasMore, loading, loadingMore, persistCache, total]);

  const activeLabel = useMemo(() => {
    const found = SEARCH_TAB_DEFS.find((def) => def.key === tab);
    return tabs.find((item) => item.key === tab)?.label || found?.label || '结果';
  }, [tab, tabs]);

  // 综合 Tab 过滤社区/用户条目，标题数量按实际展示条目数显示
  const displayItems = useMemo(() => filterSearchTabDisplayItems(items, tab), [items, tab]);
  const hiddenCommunity = useMemo(
    () => tab === 'all' && items.some((item) => searchTabItemType(item) === 'community'),
    [items, tab],
  );

  const tabButtons = (
    <div
      className="category-tabs search-type-tabs search-tab-tabs"
      role="tablist"
      aria-label="搜索分类"
      ref={tabListRef}
    >
      {tabs.map((item) => {
        const active = tab === item.key;
        return (
          <button
            key={item.key}
            type="button"
            role="tab"
            aria-selected={active}
            className={`category-tab${active ? ' active' : ''}`}
            data-search-tab={item.key}
            data-search-type={item.key}
            onClick={() => switchTab(item.key)}
          >
            {item.label}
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
          placeholder="输入书名、短剧、漫剧、漫画、听书或用户关键词..."
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && doSearch()}
        />
        <button onClick={doSearch} disabled={loading}>
          搜索
        </button>
      </div>

      {tabButtons}

      {fallbackNotice && (
        <div className="search-fallback-note" role="status">
          分类搜索接口不可用，已回退旧搜索（结果可能不完整）
        </div>
      )}

      {loading ? (
        <div className="loading">
          <InlineLoading text="正在搜索…" />
        </div>
      ) : error ? (
        <ErrorRetry message={error} onRetry={() => void runSearch(activeQuery || query)} />
      ) : items.length > 0 && (displayItems.length > 0 || hiddenCommunity) ? (
        <>
          <section className="search-group" data-group={tab}>
            <h2 className="search-group-title">
              {activeLabel}
              <span className="search-group-count">{displayItems.length}</span>
            </h2>
            {displayItems.length > 0 && (
              <div className={`search-tab-grid is-${tab}`}>
                {displayItems.map((item) => (
                  <SearchTabCard key={searchTabItemKey(item)} item={item} query={activeQuery} />
                ))}
              </div>
            )}
            {hiddenCommunity && (
              <button
                type="button"
                className="search-tab-community-link"
                onClick={() => switchTab('community')}
              >
                查看相关社区讨论 →
              </button>
            )}
          </section>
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
        <div className="empty-state" data-empty-tab={tab}>
          <p>未找到相关内容</p>
          <p className="empty-sub">换个关键词或切换分类试试</p>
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
              <p>搜索你想看的小说、短剧、漫剧、漫画或听书</p>
            </div>
          )}
        </>
      )}
    </div>
  );
}
