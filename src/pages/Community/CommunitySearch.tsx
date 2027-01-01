import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { ReloadOutlined, SearchOutlined } from '@ant-design/icons';
import CommunityCardView from '@/components/CommunityCard';
import ErrorRetry from '@/components/ErrorRetry';
import InlineLoading from '@/components/InlineLoading';
import SubpageHeader from '@/components/SubpageHeader';
import {
  communityCommentPath,
  communityForumPath,
  communityPostPath,
  communitySearchEmptyText,
  communityTopicPath,
  searchCommunity,
  type CommunityCard,
  type CommunitySearchResult,
} from '@/services/communityApi';
import { errorText } from '@/services/messagesApi';
import { toastInfo } from '@/utils/toast';

const PAGE_SIZE = 20;

function cardKey(item: CommunityCard): string {
  return `${item.type}:${item.id || item.title}`;
}

export default function CommunitySearch() {
  const nav = useNavigate();
  const location = useLocation();
  const [searchParams, setSearchParams] = useSearchParams();
  const rawQuery = (searchParams.get('q') || '').trim();
  const sourceParam = (searchParams.get('source') || '').trim();
  const searchSourceParam = (searchParams.get('searchSource') || '').trim();
  const tabTypeParam = (searchParams.get('tabType') || '').trim();
  const fromCommunity = Boolean(
    (location.state as { fromCommunity?: boolean } | null)?.fromCommunity,
  );
  const searchContext = {
    ...(sourceParam ? { source: sourceParam } : {}),
    ...(searchSourceParam ? { searchSource: searchSourceParam } : {}),
    ...(tabTypeParam ? { tabType: tabTypeParam } : {}),
  };

  const [keyword, setKeyword] = useState(rawQuery);
  const [result, setResult] = useState<CommunitySearchResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [moreLoading, setMoreLoading] = useState(false);
  const [moreError, setMoreError] = useState('');
  const [tick, setTick] = useState(0);
  const seqRef = useRef(0);
  const moreBusyRef = useRef(false);
  const resultRef = useRef(result);
  resultRef.current = result;

  useEffect(() => {
    setKeyword(rawQuery);
  }, [rawQuery]);

  useEffect(() => {
    const seq = ++seqRef.current;
    moreBusyRef.current = false;
    setMoreLoading(false);
    setMoreError('');
    setError('');
    setResult(null);
    if (!rawQuery) {
      setLoading(false);
      return undefined;
    }
    setLoading(true);
    let alive = true;
    void searchCommunity({ query: rawQuery, offset: 0, limit: PAGE_SIZE, ...searchContext })
      .then((res) => {
        if (!alive || seqRef.current !== seq) return;
        setResult(res);
      })
      .catch((err) => {
        if (alive && seqRef.current === seq) {
          setError(errorText(err, '搜索暂不可用'));
        }
      })
      .finally(() => {
        if (alive && seqRef.current === seq) setLoading(false);
      });
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rawQuery, tick, sourceParam, searchSourceParam, tabTypeParam]);

  const goBack = () => {
    if (fromCommunity) nav(-1);
    else nav('/community');
  };

  const submitSearch = (event: FormEvent) => {
    event.preventDefault();
    const query = keyword.trim();
    if (!query) {
      toastInfo('请输入搜索内容');
      return;
    }
    if (query === rawQuery) {
      setTick((value) => value + 1);
      return;
    }
    setSearchParams({ q: query });
  };

  const loadMore = async () => {
    const current = resultRef.current;
    if (!current || !current.hasMore || loading || moreLoading || moreBusyRef.current) return;
    if (current.nextOffset <= 0) return;
    const seq = seqRef.current;
    const requestedOffset = current.nextOffset;
    moreBusyRef.current = true;
    setMoreLoading(true);
    setMoreError('');
    try {
      const res = await searchCommunity({ query: rawQuery, offset: requestedOffset, limit: PAGE_SIZE, ...searchContext });
      if (seqRef.current !== seq) return;
      const prevItems = current.items;
      const seen = new Set(prevItems.map(cardKey));
      const appended = res.items.filter((item) => {
        const key = cardKey(item);
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      });
      const mergedItems = [...prevItems, ...appended];
      const cursorAdvanced = res.nextOffset > current.nextOffset;
      setResult({
        query: res.query || current.query,
        items: mergedItems,
        hasMore: res.hasMore && appended.length > 0 && cursorAdvanced,
        nextOffset: cursorAdvanced ? res.nextOffset : current.nextOffset,
        total: Math.max(res.total, mergedItems.length),
        message: res.message || current.message,
        source: res.source || current.source,
        searchSource: res.searchSource || current.searchSource,
        tabType: res.tabType ?? current.tabType,
      });
    } catch (err) {
      if (seqRef.current === seq) {
        setMoreError(errorText(err, '加载更多失败'));
      }
    } finally {
      if (seqRef.current === seq) {
        moreBusyRef.current = false;
        setMoreLoading(false);
      }
    }
  };

  const openCard = (item: CommunityCard) => {
    if (item.kind === 'comment') {
      if (item.id) {
        nav(communityCommentPath({
          id: item.id,
          groupId: item.groupId,
          bookId: item.bookId,
          serviceId: item.serviceId,
        }), { state: { fromCommunity: true } });
      }
      return;
    }
    if (item.type === 'post') {
      if (item.id) nav(communityPostPath(item.id), { state: { fromCommunity: true } });
      return;
    }
    if (item.type === 'forum') {
      const forumId = item.forumId || item.id;
      if (forumId) nav(communityForumPath(forumId));
      return;
    }
    if (item.id) nav(communityTopicPath(item.id), { state: { fromCommunity: true } });
  };

  const itemCount = result?.items.length ?? 0;
  const unavailable = !!result && result.items.length === 0;

  return (
    <div className="mp-page pl-page cm-search-page">
      <SubpageHeader
        title="社区搜索"
        onBack={goBack}
        extra={(
          <button
            type="button"
            className="mp-refresh-btn"
            onClick={() => setTick((value) => value + 1)}
            disabled={loading || !rawQuery}
          >
            <ReloadOutlined spin={loading} />
            <span>刷新</span>
          </button>
        )}
      />

      <form className="cm-search" role="search" onSubmit={submitSearch}>
        <SearchOutlined className="cm-search-icon" aria-hidden />
        <input
          className="cm-search-input"
          type="search"
          value={keyword}
          onChange={(event) => setKeyword(event.target.value)}
          placeholder="搜索社区内容"
          aria-label="搜索社区内容"
          autoFocus
        />
        <button type="submit" className="cm-search-btn">搜索</button>
      </form>

      {!rawQuery ? (
        <div className="empty-state mp-empty">
          <SearchOutlined className="mp-empty-icon" />
          <p>输入关键词，搜索社区帖子、话题与圈子</p>
          <button type="button" className="mp-load-more" onClick={() => nav('/community')}>
            返回社区广场
          </button>
        </div>
      ) : loading && !result ? (
        <div className="cm-skeleton-grid" aria-label="正在搜索">
          {[0, 1, 2, 3].map((index) => (
            <div className="cm-skeleton-card" key={index}>
              <div className="cm-skeleton-media" />
              <div className="cm-skeleton-line" />
              <div className="cm-skeleton-line short" />
            </div>
          ))}
        </div>
      ) : error && !result ? (
        <ErrorRetry message={error} onRetry={() => setTick((value) => value + 1)} />
      ) : result ? (
        <>
          <div className="cm-search-summary">
            <h1 className="cm-search-query">
              {result.source === 'community' ? '社区热搜 · ' : ''}搜索「{rawQuery}」
            </h1>
            {itemCount > 0 && (
              <span className="cm-search-count">已展示 {itemCount} 条</span>
            )}
          </div>

          {unavailable ? (
            <div className="empty-state mp-empty cm-search-empty">
              <SearchOutlined className="mp-empty-icon" />
              <p>{result.message ? '搜索暂不可用' : '没找到相关内容'}</p>
              {result.message ? (
                <p className="mp-empty-hint">{communitySearchEmptyText(result.message)}</p>
              ) : (
                <p className="mp-empty-hint">换个关键词试试，或返回社区广场看看</p>
              )}
              <div className="cm-empty-actions">
                <button
                  type="button"
                  className="mp-load-more"
                  onClick={() => setTick((value) => value + 1)}
                >
                  重新搜索
                </button>
                <button type="button" className="cm-link-btn" onClick={() => nav('/community')}>
                  返回社区广场
                </button>
              </div>
            </div>
          ) : (
            <>
              <div className="pl-feed cm-feed">
                {result.items.map((item, index) => (
                  <CommunityCardView
                    key={`${item.type}:${item.id || item.title}:${index}`}
                    item={item}
                    tone={index}
                    highlight={rawQuery}
                    clickable={!!item.id || (item.type === 'forum' && !!item.forumId)}
                    onOpen={openCard}
                  />
                ))}
              </div>
              <div className="mp-list-footer">
                {moreError && <ErrorRetry compact message={moreError} onRetry={() => void loadMore()} />}
                {moreLoading && <InlineLoading text="正在加载更多…" inline />}
                {!moreLoading && !moreError && result.hasMore && (
                  <button type="button" className="mp-load-more" onClick={() => void loadMore()}>
                    加载更多
                  </button>
                )}
                {!moreLoading && !moreError && !result.hasMore && itemCount > 0 && (
                  <span className="mp-list-end">已经到底啦</span>
                )}
              </div>
            </>
          )}
        </>
      ) : null}
    </div>
  );
}
