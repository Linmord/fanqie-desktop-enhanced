import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { SearchOutlined } from '@ant-design/icons';
import ErrorRetry from '@/components/ErrorRetry';
import InlineLoading from '@/components/InlineLoading';
import SearchTabCard from '@/components/SearchTabCard';
import SubpageHeader from '@/components/SubpageHeader';
import {
  appendCommunityTopicSearchPage,
  communitySearchEmptyText,
  communityTopicSearch,
  type CommunityTopicSearchResult,
} from '@/services/communityApi';
import { errorText } from '@/services/messagesApi';
import { toastInfo } from '@/utils/toast';

export default function CommunitySearch() {
  const nav = useNavigate();
  const location = useLocation();
  const [searchParams, setSearchParams] = useSearchParams();
  // 热搜词必须逐字符原样：不 trim、不折叠连续点号、不截断
  const rawQuery = searchParams.get('q') || '';
  const sourceParam = searchParams.get('source') || '';
  const searchSourceParam = searchParams.get('searchSource') || '';
  const tabTypeParam = searchParams.get('tabType') || '';
  const fromCommunity = Boolean((location.state as { fromCommunity?: boolean } | null)?.fromCommunity);

  const [keyword, setKeyword] = useState(rawQuery);
  const [result, setResult] = useState<CommunityTopicSearchResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [moreLoading, setMoreLoading] = useState(false);
  const [moreError, setMoreError] = useState('');
  const [tick, setTick] = useState(0);
  const seqRef = useRef(0);
  const moreBusyRef = useRef(false);
  const resultRef = useRef<CommunityTopicSearchResult | null>(null);
  resultRef.current = result;

  useEffect(() => {
    setKeyword(rawQuery);
  }, [rawQuery]);

  useEffect(() => {
    let alive = true;
    const seq = ++seqRef.current;
    moreBusyRef.current = false;
    setMoreLoading(false);
    setMoreError('');
    setError('');
    setResult(null);
    if (rawQuery === '') {
      setLoading(false);
      return () => {
        alive = false;
      };
    }
    setLoading(true);
    void communityTopicSearch({ query: rawQuery, offset: 0 })
      .then((res) => {
        if (!alive || seqRef.current !== seq) return;
        setResult(res);
      })
      .catch((err) => {
        if (!alive || seqRef.current !== seq) return;
        setError(errorText(err, '搜索暂不可用'));
      })
      .finally(() => {
        if (alive && seqRef.current === seq) setLoading(false);
      });
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rawQuery, tick, sourceParam, searchSourceParam, tabTypeParam]);

  const goBack = () => (fromCommunity ? nav(-1) : nav('/community'));

  const submitSearch = (event: FormEvent) => {
    event.preventDefault();
    if (!keyword.trim()) {
      toastInfo('请输入搜索内容');
      return;
    }
    if (keyword === rawQuery) {
      setTick((value) => value + 1);
      return;
    }
    setSearchParams({ q: keyword });
  };

  const loadMore = async () => {
    const current = resultRef.current;
    if (!current || !current.hasMore || loading || moreLoading || moreBusyRef.current) return;
    if (current.nextOffset <= 0 && !current.passback) return;
    const seq = seqRef.current;
    moreBusyRef.current = true;
    setMoreLoading(true);
    setMoreError('');
    try {
      const res = await communityTopicSearch({
        query: rawQuery,
        offset: current.nextOffset > 0 ? current.nextOffset : undefined,
        passback: current.passback || undefined,
      });
      if (seqRef.current !== seq) return;
      setResult((prev) => (prev ? appendCommunityTopicSearchPage(prev, res) : prev));
    } catch (err) {
      if (seqRef.current === seq) setMoreError(errorText(err, '加载更多失败'));
    } finally {
      if (seqRef.current === seq) {
        moreBusyRef.current = false;
        setMoreLoading(false);
      }
    }
  };

  const itemCount = result?.items.length ?? 0;
  const unavailable = !!result && result.items.length === 0;

  return (
    <div className="mp-page pl-page cm-search-page">
      <SubpageHeader title="社区搜索" onBack={goBack} />
      <form className="cm-search" role="search" onSubmit={submitSearch}>
        <SearchOutlined className="cm-search-icon" />
        <input
          className="cm-search-input"
          type="search"
          value={keyword}
          onChange={(event) => setKeyword(event.target.value)}
          placeholder="搜索社区话题"
          aria-label="搜索社区内容"
          autoFocus
        />
        <button type="submit" className="cm-search-btn">搜索</button>
      </form>

      {rawQuery === '' ? (
        <div className="empty-state mp-empty">
          <p>输入关键词，搜索社区话题</p>
          <button type="button" className="mp-load-more" onClick={() => nav('/community')}>
            返回社区广场
          </button>
        </div>
      ) : loading && !result ? (
        <div className="loading">
          <InlineLoading text="正在搜索社区话题…" />
        </div>
      ) : error && !result ? (
        <ErrorRetry message={error} onRetry={() => setTick((value) => value + 1)} />
      ) : result ? (
        <>
          <div className="cm-search-summary">
            <h1 className="cm-search-query" title={rawQuery}>
              搜索「{rawQuery}」
            </h1>
            {itemCount > 0 && <span className="cm-search-count">已展示 {itemCount} 条</span>}
          </div>
          {unavailable ? (
            <div className="empty-state mp-empty cm-search-empty">
              <p>没找到相关内容</p>
              <p className="mp-empty-hint">
                {result.message ? communitySearchEmptyText(result.message) : '换个关键词试试，或返回社区广场看看'}
              </p>
              <div className="mp-empty-actions">
                <button type="button" className="mp-load-more" onClick={() => setTick((value) => value + 1)}>
                  重新搜索
                </button>
                <button type="button" className="cm-link-btn" onClick={() => nav('/community')}>
                  返回社区广场
                </button>
              </div>
            </div>
          ) : (
            <>
              <div className="search-tab-grid is-community">
                {result.items.map((item, index) => (
                  <SearchTabCard
                    key={`${item.type || 'community'}:${item.id || item.title || index}`}
                    item={item}
                    query={rawQuery}
                  />
                ))}
              </div>
              <div className="mp-list-footer">
                {moreError && <ErrorRetry compact message={moreError} onRetry={() => void loadMore()} />}
                {moreLoading && <InlineLoading text="正在加载更多…" inline />}
                {!moreLoading && !moreError && result.hasMore && itemCount > 0 && (
                  <button type="button" className="mp-load-more" onClick={() => void loadMore()}>
                    加载更多
                  </button>
                )}
                {!moreLoading && !moreError && itemCount > 0 && !result.hasMore && (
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
