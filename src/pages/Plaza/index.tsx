import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  CompassOutlined,
  LikeOutlined,
  MessageOutlined,
  ReloadOutlined,
} from '@ant-design/icons';
import ErrorRetry from '@/components/ErrorRetry';
import InlineLoading from '@/components/InlineLoading';
import NameAvatar from '@/components/NameAvatar';
import SafeImage from '@/components/SafeImage';
import { communityPostPath } from '@/services/communityApi';
import {
  appendPlazaPage,
  canLoadMorePlaza,
  clearPlazaFeedCache,
  errorText,
  feedItemKey,
  PLAZA_FILTER_AUTO_FETCH_LIMIT,
  plazaFeed,
  plazaMore,
  plazaStateFromFeed,
  postStats,
  readPlazaFeedCache,
  textCover,
  updatePlazaFeedCacheScroll,
  writePlazaFeedCache,
  type FeedItem,
  type PlazaFeedState,
} from '@/services/messagesApi';

/** 广场实际滚动容器是 Layout 的 main.content；没有时回退到 window */
function plazaScrollContainer(from?: HTMLElement | null): HTMLElement | null {
  if (from) {
    const closest = from.closest<HTMLElement>('.content');
    if (closest) return closest;
  }
  return document.querySelector<HTMLElement>('.content');
}

function readPlazaScrollTop(container: HTMLElement | null): number {
  if (container) return container.scrollTop;
  return typeof window !== 'undefined' ? window.scrollY : 0;
}

function restorePlazaScrollTop(container: HTMLElement | null, top: number): void {
  const next = Math.max(0, Number.isFinite(top) ? top : 0);
  if (container) {
    container.scrollTop = next;
  } else if (typeof window !== 'undefined') {
    window.scrollTo(0, next);
  }
}

/** 无图帖子/话题的文字封面：大号粗体显示标题或正文前几行，像 APP 自动生成的大字封面 */
function TextCover({ item, tone = 0 }: { item: FeedItem; tone?: number }) {
  const text = textCover(item.title, item.text) || '广场动态';
  return (
    <span className={`pl-text-cover pl-tone-${(tone % 4) + 1}`}>
      <span className="pl-text-cover-inner">{text}</span>
    </span>
  );
}

function PostMedia({ item, tone = 0 }: { item: FeedItem; tone?: number }) {
  const image = item.images[0] || item.cover;
  return (
    <div className={`pl-post-media${image ? '' : ' text-only'}`}>
      {image ? (
        <SafeImage
          src={image}
          alt=""
          className="pl-post-media-img"
          fallback={<TextCover item={item} tone={tone} />}
        />
      ) : (
        <TextCover item={item} tone={tone} />
      )}
    </div>
  );
}

export default function Plaza() {
  const nav = useNavigate();
  const pageRef = useRef<HTMLDivElement | null>(null);
  // 5 分钟内的内存缓存：从详情/侧栏返回时直接用，不再发 plazaFeed 被 loading 覆盖
  const [initialCache] = useState(() => readPlazaFeedCache());
  const [state, setState] = useState<PlazaFeedState | null>(() => initialCache?.state ?? null);
  const [loading, setLoading] = useState(!initialCache);
  const [error, setError] = useState('');
  const [loadingMore, setLoadingMore] = useState(false);
  const [moreError, setMoreError] = useState('');
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const [request, setRequest] = useState({ refresh: false, nonce: 0 });
  const moreBusyRef = useRef(false);
  const requestRef = useRef(request);
  requestRef.current = request;
  const stateRef = useRef(state);
  stateRef.current = state;
  const pendingScrollRef = useRef<number | null>(initialCache ? initialCache.scrollTop : null);

  // 布局提交后恢复滚动位置（缓存命中恢复上次位置；首屏/刷新成功恢复顶部 0）
  useLayoutEffect(() => {
    const target = pendingScrollRef.current;
    if (target === null) return;
    pendingScrollRef.current = null;
    restorePlazaScrollTop(plazaScrollContainer(pageRef.current), target);
  }, [state]);

  // 记录真实滚动容器的位置，侧边栏切走/浏览器返回时缓存中的位置也是最新的
  useEffect(() => {
    const container = plazaScrollContainer(pageRef.current);
    if (container) {
      const onScroll = () => updatePlazaFeedCacheScroll(container.scrollTop);
      container.addEventListener('scroll', onScroll, { passive: true });
      return () => container.removeEventListener('scroll', onScroll);
    }
    if (typeof window !== 'undefined') {
      const onWindowScroll = () => updatePlazaFeedCacheScroll(window.scrollY);
      window.addEventListener('scroll', onWindowScroll, { passive: true });
      return () => window.removeEventListener('scroll', onWindowScroll);
    }
    return undefined;
  }, []);

  useEffect(() => {
    // 命中有效缓存且不是手动刷新：不发任何请求（StrictMode 下两次 mount 都会命中这里）
    if (request.nonce === 0 && initialCache) return;
    let alive = true;
    const nonce = request.nonce;
    setLoading(true);
    setError('');
    setMoreError('');
    moreBusyRef.current = false;
    setLoadingMore(false);
    setExpanded({});
    if (request.refresh) {
      clearPlazaFeedCache();
      restorePlazaScrollTop(plazaScrollContainer(pageRef.current), 0);
      stateRef.current = null;
      setState(null);
    }

    const run = async () => {
      const res = await plazaFeed(request.refresh ? { refresh: true } : {});
      if (!alive || requestRef.current.nonce !== nonce) return;
      let nextState = plazaStateFromFeed(res);
      let extra = 0;
      // 本页全被过滤掉但服务端还有更多：自动续拉，最多连续 3 页，防止卡空页/死循环
      while (
        nextState.items.length === 0 &&
        nextState.hasMore &&
        extra < PLAZA_FILTER_AUTO_FETCH_LIMIT
      ) {
        extra += 1;
        const more = await plazaMore({
          sessionId: nextState.sessionId || undefined,
          nextOffset: nextState.nextOffset,
        });
        if (!alive || requestRef.current.nonce !== nonce) return;
        nextState = appendPlazaPage(nextState, more);
      }
      if (!alive || requestRef.current.nonce !== nonce) return;
      pendingScrollRef.current = 0;
      stateRef.current = nextState;
      setState(nextState);
      // 自动续拉达到上限仍为空且还有更多时先不写缓存，避免把未加载完的空状态锁 5 分钟
      if (nextState.items.length > 0 || !nextState.hasMore) {
        writePlazaFeedCache(nextState, 0);
      }
    };

    void run()
      .catch((err) => {
        if (alive && requestRef.current.nonce === nonce) {
          setError(errorText(err, '广场加载失败'));
        }
      })
      .finally(() => {
        if (alive) setLoading(false);
      });

    return () => {
      alive = false;
    };
  }, [request, initialCache]);

  const refresh = () => {
    clearPlazaFeedCache();
    restorePlazaScrollTop(plazaScrollContainer(pageRef.current), 0);
    setRequest((prev) => ({ refresh: true, nonce: prev.nonce + 1 }));
  };

  const loadMore = async (retry = false) => {
    const current = stateRef.current;
    if (!current || moreBusyRef.current) return;
    if (!retry && (!current.hasMore || current.items.length === 0)) return;
    const nonce = requestRef.current.nonce;
    moreBusyRef.current = true;
    setLoadingMore(true);
    setMoreError('');
    try {
      let nextState = current;
      let extra = 0;
      do {
        const res = await plazaMore({
          sessionId: nextState.sessionId || undefined,
          nextOffset: nextState.nextOffset,
        });
        if (requestRef.current.nonce !== nonce) return;
        nextState = appendPlazaPage(nextState, res);
        if (nextState.items.length > current.items.length) break;
        if (!nextState.hasMore) break;
        if (nextState.sessionId === current.sessionId && nextState.nextOffset === current.nextOffset) {
          // 服务端没有推进游标且没有新增内容时停止，避免死循环
          break;
        }
        extra += 1;
      } while (extra < PLAZA_FILTER_AUTO_FETCH_LIMIT);
      if (requestRef.current.nonce !== nonce) return;
      if (nextState.items.length > current.items.length) {
        stateRef.current = nextState;
        setState(nextState);
        writePlazaFeedCache(
          nextState,
          readPlazaScrollTop(plazaScrollContainer(pageRef.current)),
        );
      } else if (
        nextState.hasMore !== current.hasMore ||
        nextState.nextOffset !== current.nextOffset ||
        nextState.sessionId !== current.sessionId
      ) {
        // 空页/重复页只更新当前界面，不写缓存，避免把空结果带回下次进入
        stateRef.current = nextState;
        setState(nextState);
      }
    } catch (err) {
      if (requestRef.current.nonce === nonce) {
        setMoreError(errorText(err, '加载更多失败'));
      }
    } finally {
      if (requestRef.current.nonce === nonce) {
        moreBusyRef.current = false;
        setLoadingMore(false);
      }
    }
  };

  const toggleExpand = (key: string) => {
    setExpanded((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const openPost = (id: string) => {
    if (!id) return;
    const current = stateRef.current;
    if (current) {
      writePlazaFeedCache(
        current,
        readPlazaScrollTop(plazaScrollContainer(pageRef.current)),
      );
    }
    nav(communityPostPath(id), { state: { fromPlaza: true } });
  };

  const renderFeedItem = (item: FeedItem, index: number) => {
    const baseKey = feedItemKey(item);
    const reactKey = `${baseKey}:${index}`;

    if (item.type === 'post') {
      const clickable = !!item.id;
      const stats = postStats(item);
      const displayTitle = item.title.trim() || item.text.trim() || '广场动态';
      return (
        <article
          className={`pl-card pl-post-card${clickable ? ' clickable' : ''}`}
          key={reactKey}
          role={clickable ? 'button' : undefined}
          tabIndex={clickable ? 0 : undefined}
          onClick={() => clickable && openPost(item.id)}
          onKeyDown={(event) => {
            if (!clickable) return;
            if (event.key === 'Enter' || event.key === ' ') {
              event.preventDefault();
              openPost(item.id);
            }
          }}
        >
          <PostMedia item={item} tone={index} />
          <div className="pl-card-body">
            <h2 className="pl-post-title">{displayTitle}</h2>
            <footer className="pl-post-meta">
              <span className="pl-post-author">
                <NameAvatar name={item.authorName} src={item.authorAvatar} size={20} />
                <span>{item.authorName || '广场用户'}</span>
              </span>
              <span className="pl-post-engage">
                <span aria-label={`点赞 ${stats.diggCount}`}><LikeOutlined /> {stats.diggCount}</span>
                <span aria-label={`评论 ${stats.replyCount}`}><MessageOutlined /> {stats.replyCount}</span>
              </span>
            </footer>
          </div>
        </article>
      );
    }

    // topic / booklist：只读，不主动 window.open 外链；点击展开/收起关联书列表
    const books = item.books;
    const stats = postStats(item);
    const expandable = books.length > 0;
    const isOpen = !!expanded[baseKey];
    const kindLabel = item.type === 'topic' ? '话题' : '书单';
    return (
      <article className={`pl-card pl-group-card pl-group-${item.type}`} key={reactKey}>
        <button
          type="button"
          className={`pl-group-toggle${expandable ? ' clickable' : ''}`}
          aria-expanded={expandable ? isOpen : undefined}
          disabled={!expandable}
          onClick={() => expandable && toggleExpand(baseKey)}
        >
          <span className="pl-group-hero">
            <SafeImage
              src={item.cover}
              alt=""
              className="pl-group-hero-img"
              fallback={<TextCover item={item} tone={index + 1} />}
            />
            <span className="pl-group-badge">{kindLabel}</span>
          </span>
          <span className="pl-group-copy">
            <strong className="pl-group-title">{item.title || kindLabel}</strong>
            {item.text && <span className="pl-group-desc">{item.text}</span>}
            <span className="pl-group-meta">
              <span className="pl-group-stats">
                {expandable ? `${books.length} 本书` : '暂无关联书籍'}
                {stats.hasEngagement ? ` · ${stats.diggCount} 赞 · ${stats.replyCount} 回复` : ''}
              </span>
              {expandable && (
                <span className="pl-group-chevron">{isOpen ? '收起' : '展开书单'}</span>
              )}
            </span>
          </span>
        </button>
        {expandable && isOpen && (
          <ul className="pl-book-list">
            {books.map((book, bookIndex) => (
              <li className="pl-book-item" key={`${book.id || book.title}-${bookIndex}`}>
                <span className="pl-book-cover">
                  <SafeImage
                    src={book.cover}
                    alt=""
                    fallback={<span>{book.title.slice(0, 1) || '书'}</span>}
                  />
                </span>
                <span className="pl-book-copy">
                  <strong>{book.title || '未命名书籍'}</strong>
                  <span>{book.author || '作者未知'}</span>
                </span>
              </li>
            ))}
          </ul>
        )}
      </article>
    );
  };

  return (
    <div className="mp-page pl-page" ref={pageRef}>
      <div className="mp-page-head">
        <div>
          <h1 className="mp-title">广场</h1>
          <p className="mp-subtitle">当前仅支持浏览，暂不支持发帖、评论或点赞</p>
        </div>
        <button type="button" className="mp-refresh-btn" onClick={refresh} disabled={loading}>
          <ReloadOutlined spin={loading} />
          <span>刷新</span>
        </button>
      </div>

      {error && state && (
        <ErrorRetry compact message={error} onRetry={refresh} />
      )}

      {loading && !state ? (
        <div className="loading">
          <InlineLoading text="正在加载广场…" />
        </div>
      ) : error && !state ? (
        <ErrorRetry message={error} onRetry={refresh} />
      ) : state && state.items.length === 0 ? (
        <div className="empty-state mp-empty">
          <CompassOutlined className="mp-empty-icon" />
          <p>广场暂时没有内容</p>
          <button type="button" className="mp-load-more" onClick={refresh}>刷新看看</button>
        </div>
      ) : state ? (
        <>
          <div className="pl-feed">
            {state.items.map((item, index) => renderFeedItem(item, index))}
          </div>
          <div className="mp-list-footer">
            {moreError && <ErrorRetry compact message={moreError} onRetry={() => void loadMore(true)} />}
            {loadingMore && <InlineLoading text="正在加载更多…" inline />}
            {!loadingMore && !moreError && canLoadMorePlaza(state) && (
              <button type="button" className="mp-load-more" onClick={() => void loadMore()}>
                加载更多
              </button>
            )}
            {!loadingMore && !moreError && state.items.length > 0 && !state.hasMore && (
              <span className="mp-list-end">已经到底啦</span>
            )}
          </div>
        </>
      ) : null}
    </div>
  );
}
