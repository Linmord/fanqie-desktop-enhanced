import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  CompassOutlined,
  LikeOutlined,
  MessageOutlined,
  ReloadOutlined,
  RightOutlined,
} from '@ant-design/icons';
import ErrorRetry from '@/components/ErrorRetry';
import InlineLoading from '@/components/InlineLoading';
import NameAvatar from '@/components/NameAvatar';
import SafeImage from '@/components/SafeImage';
import {
  appendPlazaPage,
  canLoadMorePlaza,
  errorText,
  feedItemKey,
  plazaFeed,
  plazaMore,
  plazaStateFromFeed,
  postStats,
  textCover,
  type FeedItem,
  type PlazaFeedState,
} from '@/services/messagesApi';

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
  const [state, setState] = useState<PlazaFeedState | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [loadingMore, setLoadingMore] = useState(false);
  const [moreError, setMoreError] = useState('');
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const [request, setRequest] = useState({ refresh: false, nonce: 0 });
  const moreBusyRef = useRef(false);
  const requestRef = useRef(request);
  requestRef.current = request;

  useEffect(() => {
    let alive = true;
    setLoading(true);
    setError('');
    setMoreError('');
    moreBusyRef.current = false;
    setLoadingMore(false);
    setExpanded({});
    plazaFeed(request.refresh ? { refresh: true } : {})
      .then((res) => {
        if (alive) setState(plazaStateFromFeed(res));
      })
      .catch((err) => {
        if (alive) setError(errorText(err, '广场加载失败'));
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [request]);

  const refresh = () => {
    setRequest((prev) => ({ refresh: true, nonce: prev.nonce + 1 }));
  };

  const loadMore = async (retry = false) => {
    if (!state || moreBusyRef.current) return;
    if (!retry && (!state.hasMore || state.items.length === 0)) return;
    const nonce = requestRef.current.nonce;
    moreBusyRef.current = true;
    setLoadingMore(true);
    setMoreError('');
    try {
      const res = await plazaMore({
        sessionId: state.sessionId || undefined,
        nextOffset: state.nextOffset,
      });
      if (requestRef.current.nonce !== nonce) return;
      setState((prev) => (prev ? appendPlazaPage(prev, res) : prev));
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
    nav(`/plaza/post/${encodeURIComponent(id)}`);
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

  const banners = state ? state.items.filter((item) => item.type === 'banner') : [];
  const feedItems = state ? state.items.filter((item) => item.type !== 'banner') : [];

  return (
    <div className="mp-page pl-page">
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
          {banners.length > 0 && (
            <div className="pl-banners" aria-label="广场活动">
              {banners.map((item, index) => (
                <article className="pl-banner-card" key={`${feedItemKey(item)}:${index}`}>
                  <div className="pl-banner-media">
                    <SafeImage
                      src={item.cover}
                      alt={item.title || '广场活动'}
                      className="pl-banner-img"
                      fallback={<span className="pl-banner-fallback">{item.title || '广场活动'}</span>}
                    />
                  </div>
                  <div className="pl-banner-info">
                    <span className="pl-banner-kicker">活动</span>
                    <strong className="pl-banner-title">{item.title || item.text || '广场活动'}</strong>
                    <span className="pl-banner-cta">立即参与 <RightOutlined /></span>
                  </div>
                </article>
              ))}
            </div>
          )}
          <div className="pl-feed">
            {feedItems.map((item, index) => renderFeedItem(item, index))}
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
