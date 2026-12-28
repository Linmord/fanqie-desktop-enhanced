import { useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate, useParams } from 'react-router-dom';
import {
  CommentOutlined,
  InfoCircleOutlined,
  LikeOutlined,
  MessageOutlined,
  PictureOutlined,
  RightOutlined,
  StarOutlined,
} from '@ant-design/icons';
import ErrorRetry from '@/components/ErrorRetry';
import InlineLoading from '@/components/InlineLoading';
import NameAvatar from '@/components/NameAvatar';
import SafeImage from '@/components/SafeImage';
import SubpageHeader from '@/components/SubpageHeader';
import {
  errorText,
  formatRelativeTime,
  mergePagedData,
  postComments,
  postDetail,
  postStats,
  textCover,
  type CommentListResult,
  type PagedData,
  type PostComment,
  type PostDetailData,
  type PostItem,
} from '@/services/messagesApi';
import {
  circlePath,
  forumPreviewFromPost,
  forumStatsText,
} from '@/services/circlesApi';

function safeDecode(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

function DetailTextCover({ post }: { post: PostItem }) {
  return (
    <span className="pl-text-cover pl-detail-text-cover pl-tone-1">
      <span className="pl-text-cover-inner">
        {textCover(post.title, post.text, 5, 18) || '广场动态'}
      </span>
    </span>
  );
}

function DetailMedia({ post }: { post: PostItem }) {
  if (post.images.length > 0) {
    const shown = post.images.slice(0, 4);
    return (
      <div className={`pl-image-grid detail-images count-${Math.min(shown.length, 4)}`}>
        {shown.map((url, index) => (
          <span className="pl-image-cell" key={`${url}-${index}`}>
            <SafeImage
              src={url}
              alt=""
              fallback={<span className="pl-image-fallback"><PictureOutlined /></span>}
            />
          </span>
        ))}
      </div>
    );
  }
  if (post.cover) {
    return (
      <div className="pl-post-cover pl-detail-cover">
        <SafeImage
          src={post.cover}
          alt=""
          className="pl-post-cover-img"
          fallback={<DetailTextCover post={post} />}
        />
      </div>
    );
  }
  return (
    <div className="pl-detail-cover pl-detail-cover-text">
      <DetailTextCover post={post} />
    </div>
  );
}

function CommentImages({ images }: { images: string[] }) {
  if (images.length === 0) return null;
  const shown = images.slice(0, 4);
  return (
    <div className={`pl-image-grid comment-images count-${shown.length}`}>
      {shown.map((url, index) => (
        <span className="pl-image-cell" key={`${url}-${index}`}>
          <SafeImage
            src={url}
            alt=""
            fallback={<span className="pl-image-fallback"><PictureOutlined /></span>}
          />
        </span>
      ))}
    </div>
  );
}

export default function PlazaPostDetail() {
  const nav = useNavigate();
  const location = useLocation();
  const params = useParams();
  const postId = safeDecode(params.postId || '');
  const fromPlaza = Boolean(
    (location.state as { fromPlaza?: boolean } | null)?.fromPlaza,
  );
  const fromCircle = Boolean(
    (location.state as { fromCircle?: boolean } | null)?.fromCircle,
  );
  const goBack = () => {
    if (fromCircle || fromPlaza) {
      nav(-1);
    } else {
      nav('/plaza');
    }
  };

  const [detail, setDetail] = useState<PostDetailData | null>(null);
  const [comments, setComments] = useState<PagedData<PostComment> | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [moreLoading, setMoreLoading] = useState(false);
  const [moreError, setMoreError] = useState('');
  const [tick, setTick] = useState(0);
  const moreBusyRef = useRef(false);
  const detailKey = `${postId}:${tick}`;
  const detailKeyRef = useRef(detailKey);
  detailKeyRef.current = detailKey;

  useEffect(() => {
    let alive = true;
    setLoading(true);
    setError('');
    setMoreError('');
    setDetail(null);
    setComments(null);
    moreBusyRef.current = false;
    setMoreLoading(false);
    postDetail({ postId })
      .then((res) => {
        if (!alive) return;
        setDetail(res);
        const list: CommentListResult = res.comments;
        setComments({
          items: list.items,
          cursor: list.cursor,
          hasMore: list.hasMore && list.items.length > 0,
          total: list.total,
        });
      })
      .catch((err) => {
        if (alive) setError(errorText(err, '帖子详情加载失败'));
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [postId, tick]);

  const loadMoreComments = async (retry = false) => {
    if (!comments || moreBusyRef.current || !postId) return;
    if (!retry && (!comments.hasMore || comments.items.length === 0)) return;
    const key = detailKeyRef.current;
    moreBusyRef.current = true;
    setMoreLoading(true);
    setMoreError('');
    try {
      const res = await postComments({
        postId,
        cursor: comments.cursor || undefined,
        count: 20,
      });
      if (detailKeyRef.current !== key) return;
      setComments((prev) => (prev
        ? mergePagedData(prev, res, (comment) => comment.id || `${comment.time}:${comment.authorName}:${comment.text.slice(0, 16)}`)
        : prev));
    } catch (err) {
      if (detailKeyRef.current === key) {
        setMoreError(errorText(err, '评论加载失败'));
      }
    } finally {
      if (detailKeyRef.current === key) {
        moreBusyRef.current = false;
        setMoreLoading(false);
      }
    }
  };

  const post = detail?.post || null;
  const commentCount = comments ? (comments.total || comments.items.length) : 0;
  const stats = post ? postStats(post) : null;

  return (
    <div className="mp-page pl-page pl-detail-page">
      <SubpageHeader
        title="帖子详情"
        subtitle="当前仅支持浏览，暂不支持点赞、收藏或评论"
        onBack={goBack}
      />

      {loading && !detail ? (
        <div className="loading">
          <InlineLoading text="正在加载帖子详情…" />
        </div>
      ) : error && !detail ? (
        <ErrorRetry message={error} onRetry={() => setTick((value) => value + 1)} />
      ) : detail && !post ? (
        <div className="empty-state mp-empty">
          <CommentOutlined className="mp-empty-icon" />
          <p>帖子不存在或已删除</p>
          <button type="button" className="mp-load-more" onClick={goBack}>
            {fromCircle ? '返回圈子' : '返回广场'}
          </button>
        </div>
      ) : post && stats ? (
        <>
          <article className="pl-detail-card">
            <header className="pl-detail-head">
              <NameAvatar name={post.authorName} src={post.authorAvatar} size={40} />
              <div className="pl-detail-author">
                <strong>{post.authorName || '广场用户'}</strong>
                <span className="pl-detail-author-tag">广场作者</span>
              </div>
            </header>

            <DetailMedia post={post} />

            <div className="pl-detail-body">
              {post.title && <h1 className="pl-detail-title">{post.title}</h1>}
              {post.text && <p className="pl-detail-text">{post.text}</p>}

              {(post.forumTitle || post.forumId) && (
                <button
                  type="button"
                  className={`pl-forum-card${post.forumId ? ' clickable' : ''}`}
                  disabled={!post.forumId}
                  onClick={() => {
                    if (!post.forumId) return;
                    nav(circlePath(post.forumId), {
                      state: { forum: forumPreviewFromPost(post) },
                    });
                  }}
                  aria-label={`进入${post.forumTitle || '圈子'}`}
                >
                  <span className="pl-forum-cover">
                    <SafeImage
                      src={post.forumCover}
                      alt=""
                      fallback={<CommentOutlined />}
                    />
                  </span>
                  <span className="pl-forum-copy">
                    <span className="pl-forum-kicker">话题 / 圈子</span>
                    <strong>{post.forumTitle || '圈子'}</strong>
                    <span className="pl-forum-stats">{forumStatsText(post)}</span>
                  </span>
                  {post.forumId && (
                    <span className="pl-forum-arrow" aria-hidden>
                      <RightOutlined />
                    </span>
                  )}
                </button>
              )}

              <div className="pl-detail-meta-row">
                <time>{post.createTime > 0 ? formatRelativeTime(post.createTime) : '刚刚'}</time>
                <span className="pl-detail-stats">
                  <span><MessageOutlined /> {stats.replyCount} 回复</span>
                  <span><LikeOutlined /> {stats.diggCount} 赞</span>
                  <span><StarOutlined /> {stats.collectCount} 收藏</span>
                </span>
              </div>
            </div>
          </article>

          <section className="pl-comments" aria-label="评论">
            <div className="pl-comments-head">
              <h2 className="pl-comments-title">全部评论 <span>{commentCount}</span></h2>
            </div>

            {!comments || comments.items.length === 0 ? (
              <p className="pl-comments-empty">暂无评论</p>
            ) : (
              <div className="pl-comment-list">
                {comments.items.map((comment, index) => (
                  <article className="pl-comment" key={comment.id || `${comment.time}-${index}`}>
                    <NameAvatar name={comment.authorName} src={comment.authorAvatar} size={34} />
                    <div className="pl-comment-main">
                      <div className="pl-comment-head">
                        <strong>{comment.authorName || '用户'}</strong>
                        <time>{formatRelativeTime(comment.time)}</time>
                      </div>
                      {comment.text && <p className="pl-comment-text">{comment.text}</p>}
                      <CommentImages images={comment.images} />
                      <div className="pl-comment-meta">
                        <span><LikeOutlined /> {comment.likeCount}</span>
                        <span><MessageOutlined /> {comment.replyCount}</span>
                      </div>
                    </div>
                  </article>
                ))}
              </div>
            )}

            <div className="mp-list-footer">
              {moreError && <ErrorRetry compact message={moreError} onRetry={() => void loadMoreComments(true)} />}
              {moreLoading && <InlineLoading text="正在加载更多评论…" inline />}
              {!moreLoading && !moreError && comments && comments.hasMore && comments.items.length > 0 && (
                <button type="button" className="mp-load-more" onClick={() => void loadMoreComments()}>
                  加载更多评论
                </button>
              )}
              {!moreLoading && !moreError && comments && comments.items.length > 0 && !comments.hasMore && (
                <span className="mp-list-end">没有更多评论了</span>
              )}
            </div>
          </section>

          <div className="pl-readonly-note" role="note">
            <InfoCircleOutlined />
            <span>当前仅支持浏览，暂不支持评论或点赞</span>
          </div>
        </>
      ) : null}
    </div>
  );
}
