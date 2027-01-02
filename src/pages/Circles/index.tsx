import { useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import {
  ReloadOutlined,
  SearchOutlined,
  UsergroupAddOutlined,
} from '@ant-design/icons';
import ErrorRetry from '@/components/ErrorRetry';
import InlineLoading from '@/components/InlineLoading';
import NameAvatar from '@/components/NameAvatar';
import SubpageHeader from '@/components/SubpageHeader';
import {
  appendCircleListPage,
  circleDisplayName,
  circleList,
  circlePath,
  formatCompactCount,
  clearCircleListCache,
  FALLBACK_CIRCLE_CATEGORIES,
  readCircleListCache,
  writeCircleListCache,
  type CircleListResult,
} from '@/services/circlesApi';
import { errorText } from '@/services/messagesApi';

type CircleTab = 'all' | 'subscribed';

function circleCardMeta(circle: {
  memberCount: number;
  postCount: number;
  discussionCount: number;
}): string {
  const parts: string[] = [];
  if (circle.memberCount > 0) parts.push(`${formatCompactCount(circle.memberCount)} 成员`);
  if (circle.postCount > 0) parts.push(`${formatCompactCount(circle.postCount)} 帖子`);
  if (circle.discussionCount > 0) parts.push(`${formatCompactCount(circle.discussionCount)} 讨论`);
  return parts.join(' · ');
}

export default function CirclesPage() {
  const nav = useNavigate();
  const location = useLocation();

  const [tab, setTab] = useState<CircleTab>('all');
  // 默认进入「我订阅的」，与 APP 圈子页保持一致
  const [category, setCategory] = useState('mine');
  const [list, setList] = useState<CircleListResult | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [loadingMore, setLoadingMore] = useState(false);
  const [moreError, setMoreError] = useState('');
  const [query, setQuery] = useState('');
  const [reload, setReload] = useState({ nonce: 0, refresh: false });

  const seqRef = useRef(0);
  const moreBusyRef = useRef(false);
  const listRef = useRef(list);
  listRef.current = list;

  const goBack = () => {
    const hasHistory = Boolean(location.state) || (location.key !== '' && location.key !== 'default');
    if (hasHistory) nav(-1);
    else nav('/');
  };

  useEffect(() => {
    if (tab !== 'all') {
      // 「我订阅的」是只读占位：不发请求，同时让在途的旧请求失效
      seqRef.current += 1;
      moreBusyRef.current = false;
      setLoading(false);
      setLoadingMore(false);
      setError('');
      setMoreError('');
      return;
    }

    const seq = ++seqRef.current;
    let alive = true;
    moreBusyRef.current = false;
    setLoadingMore(false);
    setMoreError('');

    // 分类缓存（5 分钟）：切回已加载分类直接复用；手动刷新/重试跳过缓存
    const cached = reload.refresh ? null : readCircleListCache(category);
    if (cached) {
      setList(cached);
      setLoading(false);
      setError('');
      return () => {
        alive = false;
      };
    }

    setLoading(true);
    setError('');
    void circleList({
      category: category || undefined,
      refresh: reload.refresh || undefined,
    })
      .then((res) => {
        if (!alive || seqRef.current !== seq) return;
        setList(res);
        writeCircleListCache(category, res);
        if (res.selectedCategory) writeCircleListCache(res.selectedCategory, res);
      })
      .catch((err) => {
        if (alive && seqRef.current === seq) {
          setError(errorText(err, '圈子加载失败'));
        }
      })
      .finally(() => {
        if (alive && seqRef.current === seq) setLoading(false);
      });

    return () => {
      alive = false;
    };
  }, [category, tab, reload]);

  const refresh = () => {
    clearCircleListCache();
    setReload((prev) => ({ nonce: prev.nonce + 1, refresh: true }));
  };

  const changeTab = (next: CircleTab) => {
    if (next === tab) return;
    if (next === 'all') setReload({ nonce: 0, refresh: false });
    setTab(next);
  };

  const categories = useMemo(() => {
    const base = list && list.categories.length > 0 ? list.categories : FALLBACK_CIRCLE_CATEGORIES;
    const mine = base.find((item) => item.id === 'mine');
    return mine ? [mine, ...base.filter((item) => item.id !== 'mine')] : base;
  }, [list]);
  const requestedCategory = category && categories.some((item) => item.id === category) ? category : '';
  const selectedCategory = list?.selectedCategory
    && categories.some((item) => item.id === list.selectedCategory)
    ? list.selectedCategory
    : '';
  const activeCategory = requestedCategory || selectedCategory || categories[0]?.id || '';

  const selectCategory = (id: string) => {
    if (!id || id === activeCategory) return;
    setReload({ nonce: 0, refresh: false });
    setCategory(id);
  };

  const filteredCircles = useMemo(() => {
    const circles = list?.circles ?? [];
    const keyword = query.trim().toLowerCase();
    if (!keyword) return circles;
    return circles.filter((circle) => (
      `${circle.name} ${circle.description}`.toLowerCase().includes(keyword)
    ));
  }, [list, query]);

  const openCircle = (circle: { id: string; forumId?: string; name: string; avatar: string }) => {
    const forumId = circle.forumId || circle.id;
    if (!forumId) return;
    nav(circlePath(forumId), { state: { fromCircles: true } });
  };

  const loadMore = async () => {
    const current = listRef.current;
    if (!current || loading || loadingMore || moreBusyRef.current) return;
    if (!current.hasMore || !current.cursor) return;
    const seq = seqRef.current;
    moreBusyRef.current = true;
    setLoadingMore(true);
    setMoreError('');
    try {
      const res = await circleList({
        category: activeCategory || current.selectedCategory || undefined,
        cursor: current.cursor,
        limit: 20,
      });
      if (seqRef.current !== seq) return;
      const merged = appendCircleListPage(current, res);
      listRef.current = merged;
      setList(merged);
      // 仅在确实追加到新圈子时更新缓存；失败/空页/重复页不污染缓存
      if (merged.circles.length > current.circles.length) {
        writeCircleListCache(category, merged);
        if (merged.selectedCategory) writeCircleListCache(merged.selectedCategory, merged);
      }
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

  return (
    <div className="mp-page pl-page circle-page">
      <SubpageHeader
        title="圈子"
        subtitle="发现并进入感兴趣的圈子"
        onBack={goBack}
        extra={(
          <button
            type="button"
            className="mp-refresh-btn"
            onClick={refresh}
            disabled={loading || tab !== 'all'}
          >
            <ReloadOutlined spin={loading} />
            <span>刷新</span>
          </button>
        )}
      />

      <div className="circle-tabs" role="tablist" aria-label="圈子筛选">
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'all'}
          className={`circle-tab${tab === 'all' ? ' active' : ''}`}
          onClick={() => changeTab('all')}
        >
          全部圈子
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'subscribed'}
          className={`circle-tab${tab === 'subscribed' ? ' active' : ''}`}
          onClick={() => changeTab('subscribed')}
        >
          我订阅的
        </button>
      </div>

      {tab === 'subscribed' ? (
        <div className="empty-state mp-empty circle-subscribed-empty">
          <UsergroupAddOutlined className="mp-empty-icon" />
          <p>暂不支持订阅</p>
          <p className="circle-readonly-sub">当前仅支持浏览圈子内容，订阅功能暂未开放</p>
        </div>
      ) : (
        <>
          <div className="circle-tools">
            <label className="circle-search">
              <SearchOutlined aria-hidden />
              <input
                type="search"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="搜索圈子"
                aria-label="搜索圈子"
              />
            </label>
          </div>

          <div className="circle-layout">
            <aside className="circle-categories" aria-label="圈子分类">
              {categories.map((item) => {
                const active = activeCategory === item.id;
                return (
                  <button
                    key={item.id || item.title}
                    type="button"
                    className={`circle-category${active ? ' active' : ''}`}
                    aria-pressed={active}
                    onClick={() => selectCategory(item.id)}
                  >
                    <span>{item.title || item.id}</span>
                  </button>
                );
              })}
            </aside>

            <section className="circle-list-wrap" aria-label="圈子列表">
              {error && list && (
                <ErrorRetry compact message={error} onRetry={refresh} />
              )}

              {loading && !list ? (
                <div className="loading">
                  <InlineLoading text="正在加载圈子…" />
                </div>
              ) : error && !list ? (
                <ErrorRetry message={error} onRetry={refresh} />
              ) : !list ? (
                <div className="empty-state mp-empty">
                  <UsergroupAddOutlined className="mp-empty-icon" />
                  <p>还没有圈子</p>
                  <button type="button" className="mp-load-more" onClick={refresh}>刷新看看</button>
                </div>
              ) : (
                <>
                  {loading && (
                    <div className="circle-loading-inline">
                      <InlineLoading text="正在加载圈子…" inline />
                    </div>
                  )}

                  {list.circles.length === 0 ? (
                    <div className="empty-state mp-empty circle-empty-inline">
                      <UsergroupAddOutlined className="mp-empty-icon" />
                      <p>还没有圈子</p>
                      <button type="button" className="mp-load-more" onClick={refresh}>刷新看看</button>
                    </div>
                  ) : filteredCircles.length === 0 ? (
                    <div className="empty-state mp-empty circle-empty-inline">
                      <p>{`没有匹配「${query.trim()}」的圈子`}</p>
                    </div>
                  ) : (
                    <div className="circle-list">
                      {filteredCircles.map((circle) => {
                        const meta = circleCardMeta(circle);
                        const forumId = circle.forumId || circle.id;
                        return (
                          <button
                            key={forumId || circle.name}
                            type="button"
                            className={`circle-list-item${forumId ? '' : ' disabled'}`}
                            disabled={!forumId}
                            onClick={() => openCircle(circle)}
                          >
                            <NameAvatar
                              name={circle.name || '圈'}
                              src={circle.avatar}
                              size={52}
                              className="circle-item-avatar"
                            />
                            <span className="circle-item-copy">
                              <strong className="circle-item-name">{circleDisplayName(circle.name)}</strong>
                              {meta && <span className="circle-item-meta">{meta}</span>}
                              {circle.description && (
                                <span className="circle-item-desc">{circle.description}</span>
                              )}
                            </span>
                            <span className="circle-item-arrow" aria-hidden>›</span>
                          </button>
                        );
                      })}
                    </div>
                  )}

                  <div className="mp-list-footer">
                    {moreError && (
                      <ErrorRetry compact message={moreError} onRetry={() => void loadMore()} />
                    )}
                    {loadingMore && <InlineLoading text="正在加载更多…" inline />}
                    {!loadingMore && !moreError && list.hasMore && list.circles.length > 0 && (
                      <button type="button" className="mp-load-more" onClick={() => void loadMore()}>
                        加载更多
                      </button>
                    )}
                    {!loadingMore && !moreError && list.circles.length > 0 && !list.hasMore && (
                      <span className="mp-list-end">已经到底啦</span>
                    )}
                  </div>
                </>
              )}
            </section>
          </div>
        </>
      )}
    </div>
  );
}
