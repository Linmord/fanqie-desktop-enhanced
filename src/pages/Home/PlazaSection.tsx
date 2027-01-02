import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ReloadOutlined, RightOutlined } from '@ant-design/icons';
import CommunityCard from '@/components/CommunityCard';
import ErrorRetry from '@/components/ErrorRetry';
import InlineLoading from '@/components/InlineLoading';
import { communityPostPath, communityTopicPath } from '@/services/communityApi';
import {
  appendPlazaPage,
  canLoadMorePlaza,
  errorText,
  feedItemKey,
  PLAZA_FILTER_AUTO_FETCH_LIMIT,
  plazaFeed,
  plazaMore,
  plazaStateFromFeed,
  type PlazaFeedState,
} from '@/services/messagesApi';
import { plazaItemToCommunityCard } from '@/utils/plazaPreview';

const INITIAL_VISIBLE = 4;
const MORE_STEP = 4;
// 发现页嵌入榜单集合时的紧凑卡片：首屏多展示、每次展开多加载，至少保证 16 张可见
const INITIAL_VISIBLE_COMPACT = 24;
const MORE_STEP_COMPACT = 12;
const MIN_COMPACT_VISIBLE = 16;
const COMPACT_AUTO_FETCH_LIMIT = 4;

/**
 * 发现页「广场」融合区块：承接原 /plaza 的帖子/话题/书单 feed（plazaFeed/plazaMore），
 * 直接复用社区广场的卡片组件与栅格版式；完整社区讨论走侧栏唯一入口「社区广场」。
 */
/** 嵌入榜单集合时隐藏「广场」大标题头，仅保留紧凑工具条（刷新 / 进入社区广场） */
export interface PlazaSectionProps {
  embedded?: boolean;
  compact?: boolean;
}

export default function PlazaSection({ embedded = false, compact = false }: PlazaSectionProps = {}) {
  const nav = useNavigate();
  const [state, setState] = useState<PlazaFeedState | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [loadingMore, setLoadingMore] = useState(false);
  const [moreError, setMoreError] = useState('');
  const [visibleCount, setVisibleCount] = useState(INITIAL_VISIBLE);
  const [retryKey, setRetryKey] = useState(0);
  const seqRef = useRef(0);
  const moreBusyRef = useRef(false);

  useEffect(() => {
    const seq = ++seqRef.current;
    let alive = true;
    setLoading(true);
    setError('');
    setMoreError('');
    moreBusyRef.current = false;

    void (async () => {
      const res = await plazaFeed(retryKey > 0 ? { refresh: true } : {});
      if (seq !== seqRef.current) return null;
      let next = plazaStateFromFeed(res);
      let extra = 0;
      const maxExtra = compact ? COMPACT_AUTO_FETCH_LIMIT : PLAZA_FILTER_AUTO_FETCH_LIMIT;
      const minItems = compact ? MIN_COMPACT_VISIBLE : 0;
      // 首屏全被过滤（紧凑模式还要凑够至少 16 张）且服务端还有更多时自动续拉，最多 N 页
      while (
        next.hasMore &&
        (next.items.length === 0 || next.items.length < minItems) &&
        extra < maxExtra
      ) {
        extra += 1;
        const more = await plazaMore({
          sessionId: next.sessionId || undefined,
          nextOffset: next.nextOffset,
          cellId: next.cellId,
          cellSubId: next.cellSubId,
        });
        if (seq !== seqRef.current) return null;
        const before = next.items.length;
        next = appendPlazaPage(next, more);
        if (next.items.length === before && next.hasMore) break;
      }
      return next;
    })()
      .then((next) => {
        if (!alive || seq !== seqRef.current || !next) return;
        setState(next);
        setVisibleCount(compact ? INITIAL_VISIBLE_COMPACT : INITIAL_VISIBLE);
      })
      .catch((err) => {
        if (!alive || seq !== seqRef.current) return;
        setError(errorText(err, '广场加载失败'));
      })
      .finally(() => {
        if (alive && seq === seqRef.current) setLoading(false);
      });

    return () => {
      alive = false;
    };
  }, [retryKey, compact]);

  const refresh = useCallback(() => setRetryKey((k) => k + 1), []);

  const loadMore = useCallback(async (): Promise<PlazaFeedState | null> => {
    const current = state;
    if (!current || moreBusyRef.current) return null;
    if (!current.hasMore || current.items.length === 0) return current;
    const seq = seqRef.current;
    moreBusyRef.current = true;
    setLoadingMore(true);
    setMoreError('');
    try {
      let next = current;
      let extra = 0;
      do {
        const res = await plazaMore({
          sessionId: next.sessionId || undefined,
          nextOffset: next.nextOffset,
          cellId: next.cellId,
          cellSubId: next.cellSubId,
        });
        if (seq !== seqRef.current) return null;
        next = appendPlazaPage(next, res);
        if (next.items.length > current.items.length) break;
        if (!next.hasMore) break;
        if (next.sessionId === current.sessionId && next.nextOffset === current.nextOffset) {
          break;
        }
        extra += 1;
      } while (extra < PLAZA_FILTER_AUTO_FETCH_LIMIT);
      if (seq !== seqRef.current) return null;
      setState(next);
      return next;
    } catch (err) {
      if (seq === seqRef.current) setMoreError(errorText(err, '加载更多失败'));
      return null;
    } finally {
      if (seq === seqRef.current) {
        moreBusyRef.current = false;
        setLoadingMore(false);
      }
    }
  }, [state]);

  const openCard = (cardId: string, kind: string) => {
    if (!cardId) return;
    if (kind === 'post') {
      nav(communityPostPath(cardId), { state: { fromPlaza: true } });
      return;
    }
    nav(communityTopicPath(cardId), { state: { fromCommunity: true } });
  };

  const showMore = async () => {
    if (!state) return;
    const step = compact ? MORE_STEP_COMPACT : MORE_STEP;
    if (visibleCount < state.items.length) {
      setVisibleCount((count) => Math.min(state.items.length, count + step));
      return;
    }
    if (!canLoadMorePlaza(state) || loadingMore) return;
    const next = await loadMore();
    if (next) setVisibleCount(next.items.length);
  };

  const items = state ? state.items.slice(0, visibleCount) : [];
  const hasMoreVisible = !!state && (visibleCount < state.items.length || canLoadMorePlaza(state));

  const actions = (
    <div className="home-plaza-actions">
      <button
        type="button"
        className="mp-refresh-btn home-plaza-refresh"
        onClick={refresh}
        disabled={loading}
        aria-label="刷新广场"
        title="刷新广场"
      >
        <ReloadOutlined spin={loading} />
      </button>
      <button
        type="button"
        className="cm-link-btn home-plaza-community-link"
        onClick={() => nav('/community')}
      >
        进入社区广场 <RightOutlined />
      </button>
    </div>
  );

  return (
    <section
      className={`home-plaza-section${embedded ? ' embedded' : ''}${compact ? ' compact' : ''}`}
      id="plaza"
      aria-label="广场"
    >
      {embedded ? (
        <div className="home-plaza-toolbar">{actions}</div>
      ) : (
        <header className="home-section-head">
          <div className="home-section-heading">
            <h2 className="home-section-title">广场</h2>
            <p className="home-section-sub">书友正在聊的帖子、话题与书单</p>
          </div>
          {actions}
        </header>
      )}

      {loading && !state ? (
        <div className={`cm-feed home-plaza-feed${compact ? ' compact' : ''}`} aria-label="正在加载广场" aria-busy="true">
          {[0, 1, 2, 3].map((index) => (
            <div className="pl-card cm-card home-plaza-skeleton" key={index}>
              <div className="cm-group-hero home-plaza-skeleton-media" />
              <div className="pl-card-body">
                <div className="skeleton-line" />
                <div className="skeleton-line short" />
              </div>
            </div>
          ))}
        </div>
      ) : error && !state ? (
        <div className="home-plaza-error">
          <ErrorRetry message={error} onRetry={refresh} />
        </div>
      ) : state && state.items.length === 0 ? (
        <div className="home-plaza-empty">
          <p>广场暂时没有内容</p>
          <button type="button" className="mp-load-more" onClick={refresh}>
            刷新看看
          </button>
        </div>
      ) : state ? (
        <>
          {error && <ErrorRetry compact message={error} onRetry={refresh} />}
          <div className={`cm-feed home-plaza-feed${compact ? ' compact' : ''}`}>
            {items.map((item, index) => {
              const card = plazaItemToCommunityCard(item);
              return (
                <CommunityCard
                  key={`${feedItemKey(item)}:${index}`}
                  item={card}
                  tone={index}
                  clickable={!!card.id}
                  onOpen={(c) => openCard(c.id, card.type)}
                />
              );
            })}
          </div>
          <div className="mp-list-footer">
            {moreError && <ErrorRetry compact message={moreError} onRetry={() => void loadMore()} />}
            {loadingMore && <InlineLoading text="正在加载更多…" inline />}
            {!loadingMore && !moreError && hasMoreVisible && (
              <button type="button" className="mp-load-more" onClick={() => void showMore()}>
                {visibleCount < state.items.length ? '展开更多' : '加载更多'}
              </button>
            )}
          </div>
        </>
      ) : null}
    </section>
  );
}
