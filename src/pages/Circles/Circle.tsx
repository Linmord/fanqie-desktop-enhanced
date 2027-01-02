import { useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeftOutlined, UsergroupAddOutlined } from '@ant-design/icons';
import ErrorRetry from '@/components/ErrorRetry';
import FeedPostCard from '@/components/FeedPostCard';
import InlineLoading from '@/components/InlineLoading';
import NameAvatar from '@/components/NameAvatar';
import {
  appendCircleFeedPage,
  circleDisplayName,
  circleFeed,
  circleStatsLine,
  normalizeCircleInfo,
  type CircleFeedResult,
  type CircleInfo,
  type CircleSort,
} from '@/services/circlesApi';
import { communityPostPath, communityTopicPath } from '@/services/communityApi';
import { errorText, feedItemKey, type FeedItem } from '@/services/messagesApi';

const SORT_OPTIONS: { value: CircleSort; label: string }[] = [
  { value: 'recommend', label: '推荐' },
  { value: 'hot', label: '最热' },
  { value: 'new', label: '最新' },
];

function safeDecode(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

function readPreviewForum(state: unknown, forumId: string): CircleInfo | null {
  const raw = state && typeof state === 'object'
    ? (state as { forum?: unknown }).forum
    : null;
  const forum = normalizeCircleInfo(raw);
  if (!forum) return null;
  if (forum.id && forumId && forum.id !== forumId) return null;
  return forum;
}

export default function CirclePage() {
  const nav = useNavigate();
  const location = useLocation();
  const params = useParams();
  const forumId = safeDecode(params.forumId || '');
  const previewForum = readPreviewForum(location.state, forumId);

  const [sort, setSort] = useState<CircleSort>('recommend');
  const [feed, setFeed] = useState<CircleFeedResult | null>(null);
  const [forum, setForum] = useState<CircleInfo | null>(previewForum);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [moreError, setMoreError] = useState('');
  const [loadingMore, setLoadingMore] = useState(false);
  const [reload, setReload] = useState({ nonce: 0, refresh: false });

  const seqRef = useRef(0);
  const moreBusyRef = useRef(false);
  const feedRef = useRef(feed);
  feedRef.current = feed;

  const goBack = () => {
    const hasHistory = Boolean(location.state) || (location.key !== '' && location.key !== 'default');
    if (hasHistory) nav(-1);
    else nav('/circles');
  };

  useEffect(() => {
    const seq = ++seqRef.current;
    let alive = true;
    moreBusyRef.current = false;
    setLoadingMore(false);
    setMoreError('');
    setError('');
    setLoading(true);
    setFeed(null);
    // 同一圈子切排序时保留已加载的圈子信息；换圈子时才回退到路由预览
    setForum((prev) => (prev && prev.id === forumId ? prev : previewForum));

    if (!forumId) {
      setLoading(false);
      return () => {
        alive = false;
      };
    }

    void circleFeed({ forumId, sort, refresh: reload.refresh })
      .then((res) => {
        if (!alive || seqRef.current !== seq) return;
        setForum(res.forum || (previewForum && previewForum.id === forumId ? previewForum : null));
        setFeed(res);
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
  }, [forumId, sort, reload]);

  const retry = () => {
    setReload((prev) => ({ nonce: prev.nonce + 1, refresh: true }));
  };

  const changeSort = (next: CircleSort) => {
    if (next === sort) return;
    setReload({ nonce: 0, refresh: false });
    setSort(next);
  };

  const openPost = (item: FeedItem) => {
    const kind = item.kind || item.type;
    if (kind === 'topic') {
      const topicId = item.topicId || item.id;
      if (topicId) nav(communityTopicPath(topicId), { state: { fromCircle: true } });
      return;
    }
    const postId = item.postId || item.id;
    if (!postId) return;
    nav(communityPostPath(postId), {
      state: {
        fromCircle: true,
        bookId: item.forumBookId || item.books[0]?.id || '',
      },
    });
  };

  const loadMore = async () => {
    const current = feedRef.current;
    if (!current || loading || loadingMore || moreBusyRef.current) return;
    if (!current.hasMore || !current.cursor) return;
    const seq = seqRef.current;
    moreBusyRef.current = true;
    setLoadingMore(true);
    setMoreError('');
    try {
      const res = await circleFeed({
        forumId,
        sort,
        cursor: current.cursor,
        limit: 20,
      });
      if (seqRef.current !== seq) return;
      const merged = appendCircleFeedPage(current, res);
      feedRef.current = merged;
      setFeed(merged);
      if (merged.forum) setForum(merged.forum);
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

  const displayName = circleDisplayName(forum?.name || '');
  const statsLine = forum ? circleStatsLine(forum) : '';
  const description = forum?.description?.trim() || '';

  return (
    <div className="mp-page pl-page circle-page">
      <header className="circle-hero">
        <button type="button" className="mp-back-btn" onClick={goBack} aria-label="返回" title="返回">
          <ArrowLeftOutlined />
        </button>
        <NameAvatar
          name={displayName}
          src={forum?.avatar}
          size={56}
          className="circle-hero-avatar"
        />
        <div className="circle-hero-copy">
          <h1 className="mp-title circle-hero-title">{displayName}</h1>
          {statsLine && <p className="circle-hero-stats">{statsLine}</p>}
          {description && <p className="circle-hero-desc">{description}</p>}
        </div>
      </header>

      <div className="circle-sort-tabs" aria-label="帖子排序">
        {SORT_OPTIONS.map((option) => (
          <button
            key={option.value}
            type="button"
            className={`circle-sort-tab${sort === option.value ? ' active' : ''}`}
            aria-pressed={sort === option.value}
            onClick={() => changeSort(option.value)}
          >
            {option.label}
          </button>
        ))}
      </div>

      {!forumId ? (
        <div className="empty-state mp-empty">
          <UsergroupAddOutlined className="mp-empty-icon" />
          <p>圈子不存在或已删除</p>
          <button type="button" className="mp-load-more" onClick={goBack}>返回圈子列表</button>
        </div>
      ) : loading && !feed ? (
        <div className="loading">
          <InlineLoading text="正在加载圈子…" />
        </div>
      ) : error && !feed ? (
        <ErrorRetry message={error} onRetry={retry} />
      ) : feed && feed.items.length === 0 ? (
        <div className="empty-state mp-empty">
          <UsergroupAddOutlined className="mp-empty-icon" />
          <p>圈子里还没有内容</p>
          <button type="button" className="mp-load-more" onClick={retry}>刷新看看</button>
        </div>
      ) : feed ? (
        <>
          <div className="pl-feed circle-feed">
            {feed.items.map((item, index) => {
              const kind = item.kind || item.type;
              const clickable = kind === 'topic'
                ? !!(item.topicId || item.id)
                : !!(item.postId || item.id);
              return (
                <FeedPostCard
                  key={`${feedItemKey(item)}:${index}`}
                  item={item}
                  tone={index}
                  clickable={clickable}
                  onOpen={() => openPost(item)}
                  titleFallback="圈子动态"
                  authorFallback="圈友"
                />
              );
            })}
          </div>
          <div className="mp-list-footer">
            {moreError && (
              <ErrorRetry compact message={moreError} onRetry={() => void loadMore()} />
            )}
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

      <div className="pl-readonly-note" role="note">
        <UsergroupAddOutlined />
        <span>当前仅支持浏览，暂不支持发帖、订阅或点赞</span>
      </div>
    </div>
  );
}
