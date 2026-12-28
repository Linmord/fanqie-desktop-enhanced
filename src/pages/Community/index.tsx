import { useEffect, useLayoutEffect, useRef, useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  FireOutlined,
  ReloadOutlined,
  RightOutlined,
  SearchOutlined,
  TeamOutlined,
} from '@ant-design/icons';
import CommunityCardView from '@/components/CommunityCard';
import ErrorRetry from '@/components/ErrorRetry';
import InlineLoading from '@/components/InlineLoading';
import {
  appendCommunityFeedPage,
  COMMUNITY_HOT_SEARCH_PATH,
  communityFeed,
  communityForumPath,
  communityPostPath,
  communitySearchCue,
  communitySearchPath,
  communityTopicPath,
  DEFAULT_COMMUNITY_TABS,
  formatCommunityCount,
  isZeroStatText,
  type CommunityCard,
  type CommunityFeedCursor,
  type CommunityFeedResult,
  type CommunityTab,
  type CommunityTabKey,
} from '@/services/communityApi';
import { errorText } from '@/services/messagesApi';
import { toastInfo } from '@/utils/toast';

interface TabCacheEntry {
  feed: CommunityFeedResult;
  scrollTop: number;
}

/** 进程内按 tab 缓存列表与滚动位置：切 tab / 从详情返回不重复拉取 */
const feedTabCache = new Map<CommunityTabKey, TabCacheEntry>();

function scrollContainer(): HTMLElement | null {
  return document.querySelector<HTMLElement>('.content');
}

function readScrollTop(): number {
  const container = scrollContainer();
  if (container) return container.scrollTop;
  return typeof window !== 'undefined' ? window.scrollY : 0;
}

function restoreScrollTop(top: number): void {
  const next = Math.max(0, Number.isFinite(top) ? top : 0);
  const container = scrollContainer();
  if (container) container.scrollTop = next;
  else if (typeof window !== 'undefined') window.scrollTo(0, next);
}

function cardClickable(item: CommunityCard): boolean {
  return !!item.id;
}

export default function CommunityPlaza() {
  const nav = useNavigate();
  const pageRef = useRef<HTMLDivElement | null>(null);
  const [initialCache] = useState<TabCacheEntry | null>(() => feedTabCache.get('common') ?? null);
  const [tab, setTab] = useState<CommunityTabKey>('common');
  const [tabs, setTabs] = useState<CommunityTab[]>(() => initialCache?.feed.tabs ?? DEFAULT_COMMUNITY_TABS);
  const [feed, setFeed] = useState<CommunityFeedResult | null>(initialCache?.feed ?? null);
  const [loading, setLoading] = useState(!initialCache);
  const [error, setError] = useState('');
  const [loadingMore, setLoadingMore] = useState(false);
  const [moreError, setMoreError] = useState('');
  const [fetchNonce, setFetchNonce] = useState(0);
  const [cues, setCues] = useState<string[]>([]);
  const [cueMs, setCueMs] = useState(0);
  const [cueIndex, setCueIndex] = useState(0);
  const [keyword, setKeyword] = useState('');

  const forceRef = useRef(false);
  const seqRef = useRef(0);
  const moreBusyRef = useRef(false);
  const feedRef = useRef(feed);
  feedRef.current = feed;
  const tabRef = useRef(tab);
  tabRef.current = tab;
  const pendingScrollRef = useRef<number | null>(initialCache ? initialCache.scrollTop : null);

  // 恢复滚动位置（布局提交后，切 tab / 命中缓存）
  useLayoutEffect(() => {
    const target = pendingScrollRef.current;
    if (target === null) return;
    pendingScrollRef.current = null;
    restoreScrollTop(target);
  }, [tab, feed]);

  // 记录当前 tab 的滚动位置
  useEffect(() => {
    const sync = () => {
      const entry = feedTabCache.get(tabRef.current);
      if (entry) entry.scrollTop = readScrollTop();
    };
    const container = scrollContainer();
    if (container) {
      container.addEventListener('scroll', sync, { passive: true });
      return () => container.removeEventListener('scroll', sync);
    }
    window.addEventListener('scroll', sync, { passive: true });
    return () => window.removeEventListener('scroll', sync);
  }, []);

  // 搜索框轮播词：失败静默
  useEffect(() => {
    let alive = true;
    void communitySearchCue().then((res) => {
      if (!alive) return;
      setCues(res.cues);
      setCueMs(res.rotateIntervalMs);
    });
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    if (cues.length < 2) return undefined;
    const interval = Math.max(1500, cueMs || 4000);
    const timer = window.setInterval(() => {
      setCueIndex((index) => (index + 1) % cues.length);
    }, interval);
    return () => window.clearInterval(timer);
  }, [cues, cueMs]);

  // 拉取当前 tab：非强制时优先命中内存缓存
  useEffect(() => {
    const force = forceRef.current;
    forceRef.current = false;
    if (!force) {
      const cached = feedTabCache.get(tab);
      if (cached) {
        seqRef.current += 1;
        moreBusyRef.current = false;
        setLoadingMore(false);
        setMoreError('');
        setError('');
        setLoading(false);
        pendingScrollRef.current = cached.scrollTop;
        setFeed(cached.feed);
        setTabs(cached.feed.tabs.length > 0 ? cached.feed.tabs : DEFAULT_COMMUNITY_TABS);
        return undefined;
      }
    }
    const seq = ++seqRef.current;
    let alive = true;
    moreBusyRef.current = false;
    setLoadingMore(false);
    setMoreError('');
    setLoading(true);
    setError('');
    setFeed((prev) => (prev && prev.tab === tab && !force ? prev : null));

    void communityFeed(force ? { tab, refresh: true } : { tab })
      .then((res) => {
        if (!alive || seqRef.current !== seq) return;
        const nextFeed: CommunityFeedResult = { ...res, tab: res.tab || tab };
        feedRef.current = nextFeed;
        feedTabCache.set(tab, { feed: nextFeed, scrollTop: 0 });
        pendingScrollRef.current = 0;
        setFeed(nextFeed);
        setTabs(nextFeed.tabs.length > 0 ? nextFeed.tabs : DEFAULT_COMMUNITY_TABS);
      })
      .catch((err) => {
        if (alive && seqRef.current === seq) {
          setError(errorText(err, '社区广场加载失败'));
        }
      })
      .finally(() => {
        if (alive && seqRef.current === seq) setLoading(false);
      });

    return () => {
      alive = false;
    };
  }, [tab, fetchNonce]);

  const saveCurrentScroll = () => {
    const current = feedTabCache.get(tabRef.current);
    if (current) current.scrollTop = readScrollTop();
  };

  const switchTab = (next: CommunityTabKey) => {
    if (next === tab || loading) return;
    saveCurrentScroll();
    setMoreError('');
    setTab(next);
  };

  const refresh = () => {
    feedTabCache.delete(tab);
    forceRef.current = true;
    restoreScrollTop(0);
    pendingScrollRef.current = 0;
    setFetchNonce((value) => value + 1);
  };

  const loadMore = async () => {
    const current = feedRef.current;
    if (!current || loading || loadingMore || moreBusyRef.current) return;
    if (!current.hasMore) return;
    const seq = seqRef.current;
    const currentTab = tab;
    moreBusyRef.current = true;
    setLoadingMore(true);
    setMoreError('');
    try {
      const res = await communityFeed({
        tab: currentTab,
        cursor: current.cursor as CommunityFeedCursor,
      });
      if (seqRef.current !== seq) return;
      const merged = appendCommunityFeedPage(current, res);
      feedRef.current = merged;
      feedTabCache.set(currentTab, { feed: merged, scrollTop: readScrollTop() });
      setFeed(merged);
    } catch (err) {
      if (seqRef.current === seq) {
        setMoreError(errorText(err, '加载更多失败'));
      }
    } finally {
      if (seqRef.current === seq) {
        moreBusyRef.current = false;
        setLoadingMore(false);
      }
    }
  };

  const openCard = (item: CommunityCard) => {
    saveCurrentScroll();
    if (item.type === 'post') {
      if (item.id) nav(communityPostPath(item.id), { state: { fromCommunity: true } });
      return;
    }
    if (item.type === 'forum') {
      const forumId = item.forumId || item.id;
      if (forumId) nav(communityForumPath(forumId));
      return;
    }
    // topic / booklist 卡：有效 id 统一进入话题详情
    if (item.id) nav(communityTopicPath(item.id), { state: { fromCommunity: true } });
  };

  const openHotTopic = (title: string) => {
    const query = title.trim();
    if (!query) return;
    saveCurrentScroll();
    nav(communitySearchPath(query), { state: { fromCommunity: true } });
  };

  const submitSearch = (event: FormEvent) => {
    event.preventDefault();
    const query = keyword.trim();
    if (!query) {
      toastInfo('请输入搜索内容');
      return;
    }
    saveCurrentScroll();
    nav(communitySearchPath(query), { state: { fromCommunity: true } });
  };

  const placeholder = cues.length > 0 ? cues[cueIndex % cues.length] : '搜索社区内容';
  const hotTopics = tab === 'common' ? (feed?.hotTopics ?? []).slice(0, 5) : [];
  const showHotSearchEntry = tab === 'common';
  const hotSearchEntry = feed?.hotSearch ?? { title: '社区热搜榜', subtitle: '看看书友都在搜什么' };

  return (
    <div className="mp-page pl-page cm-page" ref={pageRef}>
      <div className="mp-page-head">
        <div>
          <h1 className="mp-title">
            <span className="mp-title-icon"><TeamOutlined /></span>
            社区广场
          </h1>
          <p className="mp-subtitle">当前仅支持浏览，不支持点赞/评论/发帖</p>
        </div>
        <button type="button" className="mp-refresh-btn" onClick={refresh} disabled={loading}>
          <ReloadOutlined spin={loading} />
          <span>刷新</span>
        </button>
      </div>

      <form className="cm-search" role="search" onSubmit={submitSearch}>
        <SearchOutlined className="cm-search-icon" aria-hidden />
        <input
          className="cm-search-input"
          type="search"
          value={keyword}
          onChange={(event) => setKeyword(event.target.value)}
          placeholder={placeholder}
          aria-label="搜索社区内容"
        />
        <button type="submit" className="cm-search-btn">搜索</button>
      </form>

      <div className="mp-tabs cm-tabs" role="tablist" aria-label="社区广场分类">
        {tabs.map((entry) => (
          <button
            key={entry.tab}
            type="button"
            role="tab"
            aria-selected={entry.tab === tab}
            className={`mp-tab${entry.tab === tab ? ' active' : ''}`}
            onClick={() => switchTab(entry.tab)}
          >
            {entry.title}
          </button>
        ))}
      </div>

      {tab === 'common' && hotTopics.length > 0 && (
        <section className="cm-hot-topics" aria-label="热议话题">
          <header className="cm-section-head">
            <h2 className="cm-section-title"><FireOutlined /> 热议话题</h2>
            <button
              type="button"
              className="cm-link-btn"
              onClick={() => nav(COMMUNITY_HOT_SEARCH_PATH, { state: { fromCommunity: true } })}
            >
              更多 · 社区热搜榜 <RightOutlined />
            </button>
          </header>
          <ol className="cm-hot-topic-list">
            {hotTopics.map((topic, index) => {
              const title = topic.title || topic.label || '';
              const meta = [
                !isZeroStatText(topic.heatText) ? topic.heatText : '',
                topic.commentCount > 0 ? `${formatCommunityCount(topic.commentCount)} 讨论` : '',
              ].filter(Boolean).join(' · ');
              if (!title) return null;
              return (
                <li key={`${topic.topicId}-${index}`}>
                  <button
                    type="button"
                    className="cm-hot-topic"
                    onClick={() => openHotTopic(title)}
                  >
                    <span className={`cm-hot-rank${index < 3 ? ' top' : ''}`}>{index + 1}</span>
                    <span className="cm-hot-topic-copy">
                      <strong>{title}</strong>
                      {meta && <span className="cm-hot-topic-meta">{meta}</span>}
                    </span>
                    {topic.label && topic.label !== title && <span className="cm-hot-label">{topic.label}</span>}
                  </button>
                </li>
              );
            })}
          </ol>
        </section>
      )}

      {showHotSearchEntry && (
        <button
          type="button"
          className="cm-hotsearch-entry"
          onClick={() => nav(COMMUNITY_HOT_SEARCH_PATH, { state: { fromCommunity: true } })}
        >
          <FireOutlined />
          <span className="cm-hotsearch-entry-title">{hotSearchEntry.title}</span>
          <span className="cm-hotsearch-entry-sub">{hotSearchEntry.subtitle}</span>
          <RightOutlined className="cm-hotsearch-entry-arrow" />
        </button>
      )}

      {loading && !feed ? (
        <div className="cm-skeleton-grid" aria-label="正在加载社区广场">
          {[0, 1, 2, 3].map((index) => (
            <div className="cm-skeleton-card" key={index}>
              <div className="cm-skeleton-media" />
              <div className="cm-skeleton-line" />
              <div className="cm-skeleton-line short" />
            </div>
          ))}
        </div>
      ) : error && !feed ? (
        <ErrorRetry message={error} onRetry={refresh} />
      ) : feed && feed.items.length === 0 ? (
        <div className="empty-state mp-empty">
          <TeamOutlined className="mp-empty-icon" />
          <p>暂无内容</p>
          <button type="button" className="mp-load-more" onClick={refresh}>刷新看看</button>
        </div>
      ) : feed ? (
        <>
          {error && <ErrorRetry compact message={error} onRetry={refresh} />}
          <div className="pl-feed cm-feed">
            {feed.items.map((item, index) => (
              <CommunityCardView
                key={`${item.type}:${item.id || item.title}:${index}`}
                item={item}
                tone={index}
                clickable={cardClickable(item)}
                onOpen={openCard}
              />
            ))}
          </div>
          <div className="mp-list-footer">
            {moreError && <ErrorRetry compact message={moreError} onRetry={() => void loadMore()} />}
            {loadingMore && <InlineLoading text="正在加载更多…" inline />}
            {!loadingMore && !moreError && feed.hasMore && feed.items.length > 0 && (
              <button type="button" className="mp-load-more" onClick={() => void loadMore()}>
                加载更多
              </button>
            )}
            {!loadingMore && !moreError && feed.items.length > 0 && !feed.hasMore && (
              <span className="mp-list-end">已经到底啦</span>
            )}
          </div>
        </>
      ) : null}
    </div>
  );
}
