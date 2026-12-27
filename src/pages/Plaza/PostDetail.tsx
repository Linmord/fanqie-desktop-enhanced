import { useEffect, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import {
  CommentOutlined,
  LikeOutlined,
  MessageOutlined,
  PictureOutlined,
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
  type CommentListResult,
  type PagedData,
  type PostComment,
  type PostDetailData,
} from '@/services/messagesApi';

function safeDecode(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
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
  const params = useParams();
  const postId = safeDecode(params.postId || '');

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

  return (
    <div className="mp-page pl-page">
      <SubpageHeader
        title="帖子详情"
        subtitle="当前仅支持浏览，暂不支持点赞、收藏或评论"
        onBack={() => nav('/plaza')}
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
          <button type="button" className="mp-load-more" onClick={() => nav('/plaza')}>返回广场</button>
        </div>
      ) : post ? (
        <>
          <article className="pl-card pl-post-detail">
            <header className="pl-detail-head">
              <NameAvatar name={post.authorName} src={post.authorAvatar} size={42} />
              <div className="pl-detail-author">
                <strong>{post.authorName || '广场用户'}</strong>
                <span>{formatRelativeTime(post.createTime)}</span>
              </div>
              {post.forumTitle && (
                <div className="pl-forum-chip">
                  {post.forumCover && (
                    <span className="pl-forum-cover">
                      <SafeImage src={post.forumCover} alt="" />
                    </span>
                  )}
                  <span>{post.forumTitle}</span>
                </div>
              )}
            </header>

            {post.title && <h1 className="pl-detail-title">{post.title}</h1>}
            {post.text && <p className="pl-detail-text">{post.text}</p>}

            {post.images.length > 0 ? (
              <div className={`pl-image-grid detail-images count-${Math.min(post.images.length, 4)}`}>
                {post.images.map((url, index) => (
                  <span className="pl-image-cell" key={`${url}-${index}`}>
                    <SafeImage
                      src={url}
                      alt=""
                      fallback={<span className="pl-image-fallback"><PictureOutlined /></span>}
                    />
                  </span>
                ))}
              </div>
            ) : post.cover ? (
              <div className="pl-post-cover">
                <SafeImage
                  src={post.cover}
                  alt=""
                  className="pl-post-cover-img"
                  fallback={<span className="pl-image-fallback"><PictureOutlined /></span>}
                />
              </div>
            ) : null}

            <footer className="pl-detail-stats">
              <span><MessageOutlined /> {post.replyCount} 回复</span>
              <span><LikeOutlined /> {post.diggCount} 赞</span>
              <span><StarOutlined /> {post.collectCount} 收藏</span>
            </footer>
          </article>

          <section className="pl-comments" aria-label="评论">
            <h2 className="pl-comments-title">
              评论
              <span>{commentCount}</span>
            </h2>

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
        </>
      ) : null}
    </div>
  );
}
