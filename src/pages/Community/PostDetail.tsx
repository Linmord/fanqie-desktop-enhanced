import { useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate, useParams } from 'react-router-dom';
import {
  CommentOutlined,
  FireOutlined,
  LikeOutlined,
  MessageOutlined,
  PictureOutlined,
  RightOutlined,
  ShareAltOutlined,
  StarOutlined,
} from '@ant-design/icons';
import ErrorRetry from '@/components/ErrorRetry';
import InlineLoading from '@/components/InlineLoading';
import NameAvatar from '@/components/NameAvatar';
import SafeImage from '@/components/SafeImage';
import SubpageHeader from '@/components/SubpageHeader';
import {
  communityCommentDetail,
  communityPostDetail,
  communityTopicPath,
  formatBookMeta,
  formatCommunityCount,
  type CommunityPost,
} from '@/services/communityApi';
import { imageSrc } from '@/utils/image';
import {
  errorText,
  formatRelativeTime,
  mergePagedData,
  postComments,
  type PagedData,
  type PostComment,
} from '@/services/messagesApi';

function safeDecode(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

function textParagraphs(post: CommunityPost): string[] {
  const source = (post.text || post.pureContent || '').trim();
  if (!source) return [];
  return source.split(/\n+/).map((line) => line.trim()).filter(Boolean);
}

/** 受约束的帖子图集：单图限高 contain；2 图两列；3+ 三列网格；最多 9 张，可点开放大 */
function ImageGallery({ images }: { images: string[] }) {
  const [preview, setPreview] = useState<number | null>(null);
  const [previewFailed, setPreviewFailed] = useState(false);
  const shown = images.slice(0, 9);
  const total = images.length;
  const safeIndex = preview === null || total === 0 ? 0 : Math.min(Math.max(preview, 0), total - 1);
  // 预览与缩略图必须走同一 imageSrc 规则（.heic 经 /heic-img 代理转码），否则原始 .heic Chromium 无法解码。
  const previewUrl = total > 0 ? imageSrc(images[safeIndex] || '') : '';

  useEffect(() => {
    setPreviewFailed(false);
  }, [preview, previewUrl]);

  useEffect(() => {
    if (preview === null) return undefined;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setPreview(null);
      if (event.key === 'ArrowLeft') setPreview((index) => (index === null ? index : (index - 1 + total) % total));
      if (event.key === 'ArrowRight') setPreview((index) => (index === null ? index : (index + 1) % total));
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [preview, total]);

  if (shown.length === 0) return null;
  const countClass = shown.length === 1 ? 'single' : shown.length === 2 ? 'double' : 'grid';
  return (
    <>
      <div className={`cm-gallery cm-gallery-${countClass}`} role="group" aria-label={`帖子图片，共 ${total} 张`}>
        {shown.map((url, index) => (
          <button
            type="button"
            className="cm-gallery-cell"
            key={`${url}-${index}`}
            onClick={() => setPreview(index)}
            aria-label={`查看第 ${index + 1} 张图片`}
          >
            <SafeImage
              src={url}
              alt=""
              preventUpscale
              fallback={<span className="pl-image-fallback"><PictureOutlined /></span>}
            />
            {index === 8 && total > 9 && <span className="cm-gallery-more">+{total - 9}</span>}
          </button>
        ))}
      </div>
      {preview !== null && (
        <div
          className="cm-lightbox"
          role="dialog"
          aria-modal="true"
          aria-label="图片预览"
          onClick={() => setPreview(null)}
        >
          <button
            type="button"
            className="cm-lightbox-close"
            onClick={() => setPreview(null)}
            aria-label="关闭图片预览"
          >
            ×
          </button>
          {total > 1 && (
            <>
              <button
                type="button"
                className="cm-lightbox-nav prev"
                onClick={(event) => {
                  event.stopPropagation();
                  setPreview((index) => ((index ?? 0) - 1 + total) % total);
                }}
                aria-label="上一张"
              >
                ‹
              </button>
              <button
                type="button"
                className="cm-lightbox-nav next"
                onClick={(event) => {
                  event.stopPropagation();
                  setPreview((index) => ((index ?? 0) + 1) % total);
                }}
                aria-label="下一张"
              >
                ›
              </button>
            </>
          )}
          {previewFailed || !previewUrl ? (
            <div className="cm-lightbox-fallback" onClick={(event) => event.stopPropagation()}>
              图片加载失败
            </div>
          ) : (
            <img
              className="cm-lightbox-img"
              src={previewUrl}
              alt={`第 ${safeIndex + 1} 张图片`}
              referrerPolicy="no-referrer"
              onError={() => setPreviewFailed(true)}
              onClick={(event) => event.stopPropagation()}
            />
          )}
          <span className="cm-lightbox-count">{safeIndex + 1} / {total}</span>
        </div>
      )}
    </>
  );
}

function BookSection({ books }: { books: CommunityPost['books'] }) {
  const nav = useNavigate();
  if (books.length === 0) return null;
  return (
    <section className="cm-book-section" aria-label="推书书卡">
      <header className="cm-section-head">
        <h2 className="cm-section-title">书荒推荐 · {books.length} 条推书书卡</h2>
      </header>
      <div className="cm-book-list">
        {books.map((book, index) => {
          const clickable = !!book.id;
          const meta = formatBookMeta(book);
          return (
            <article
              className={`cm-book-card${clickable ? ' clickable' : ''}`}
              key={`${book.id || book.title}-${index}`}
              role={clickable ? 'button' : undefined}
              tabIndex={clickable ? 0 : undefined}
              onClick={() => {
                if (clickable) nav(`/book/${encodeURIComponent(book.id)}`);
              }}
              onKeyDown={(event) => {
                if (!clickable) return;
                if (event.key === 'Enter' || event.key === ' ') {
                  event.preventDefault();
                  nav(`/book/${encodeURIComponent(book.id)}`);
                }
              }}
            >
              <span className="cm-book-cover">
                <SafeImage
                  src={book.cover}
                  alt=""
                  fallback={<span>{book.title.slice(0, 1) || '书'}</span>}
                />
              </span>
              <span className="cm-book-copy">
                <strong className="cm-book-title">{book.title || '未命名书籍'}</strong>
                <span className="cm-book-meta">
                  {[meta.category, meta.status, meta.readCountText].filter(Boolean).join(' · ')}
                </span>
              </span>
              {meta.scoreText && (
                <span className="cm-book-score">{meta.scoreText}分</span>
              )}
            </article>
          );
        })}
      </div>
    </section>
  );
}

export default function CommunityPostDetail() {
  const nav = useNavigate();
  const location = useLocation();
  const params = useParams();
  const postId = safeDecode(params.postId || '');
  const fromCommunity = Boolean(
    (location.state as { fromCommunity?: boolean } | null)?.fromCommunity,
  );
  const searchParams = new URLSearchParams(location.search || '');
  const stateRecord = (location.state || {}) as Record<string, unknown>;
  const rawKind = searchParams.get('kind') || (typeof stateRecord.kind === 'string' ? stateRecord.kind : '');
  const detailKind = safeDecode(rawKind || '');
  const commentTopicId = safeDecode(searchParams.get('topicId') || (typeof stateRecord.topicId === 'string' ? stateRecord.topicId : ''));
  const commentBookId = safeDecode(searchParams.get('bookId') || (typeof stateRecord.bookId === 'string' ? stateRecord.bookId : ''));
  const commentServiceId = safeDecode(searchParams.get('serviceId') || (typeof stateRecord.serviceId === 'string' ? stateRecord.serviceId : ''));

  const [post, setPost] = useState<CommunityPost | null>(null);
  const [comments, setComments] = useState<PagedData<PostComment> | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [moreLoading, setMoreLoading] = useState(false);
  const [moreError, setMoreError] = useState('');
  const [tick, setTick] = useState(0);
  const moreBusyRef = useRef(false);
  const detailKey = `${detailKind}:${postId}:${commentTopicId}:${commentBookId}:${commentServiceId}:${tick}`;
  const detailKeyRef = useRef(detailKey);
  detailKeyRef.current = detailKey;

  const goBack = () => {
    if (fromCommunity) nav(-1);
    else nav('/community');
  };
  const retry = () => setTick((value) => value + 1);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    setError('');
    setMoreError('');
    setPost(null);
    setComments(null);
    setLoaded(false);
    moreBusyRef.current = false;
    setMoreLoading(false);
    if (!postId) {
      setLoading(false);
      setLoaded(true);
      return () => {
        alive = false;
      };
    }
    const detailRequest = detailKind === 'comment'
      ? communityCommentDetail({
        commentId: postId,
        groupId: commentTopicId || undefined,
        bookId: commentBookId || undefined,
        serviceId: commentServiceId || undefined,
      })
      : communityPostDetail({ postId });
    void detailRequest
      .then((res) => {
        if (!alive) return;
        setPost(res.post);
        const list = res.comments;
        setComments({
          items: list.items,
          cursor: list.cursor,
          hasMore: list.hasMore && list.items.length > 0,
          total: list.total,
        });
        setLoaded(true);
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
  }, [postId, detailKind, commentTopicId, commentBookId, commentServiceId, tick]);

  const loadMoreComments = async (retryMore = false) => {
    if (detailKind === 'comment') return;
    if (!comments || moreBusyRef.current || !postId) return;
    if (!retryMore && (!comments.hasMore || comments.items.length === 0)) return;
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

  const commentTotal = comments ? (comments.total || comments.items.length) : 0;
  const postStats = post ? [
    post.replyCount > 0 ? { key: 'reply', icon: <MessageOutlined />, text: `${formatCommunityCount(post.replyCount)} 回复` } : null,
    post.diggCount > 0 ? { key: 'digg', icon: <LikeOutlined />, text: `${formatCommunityCount(post.diggCount)} 赞` } : null,
    post.collectCount > 0 ? { key: 'collect', icon: <StarOutlined />, text: `${formatCommunityCount(post.collectCount)} 收藏` } : null,
    post.forwardCount > 0 ? { key: 'forward', icon: <ShareAltOutlined />, text: `${formatCommunityCount(post.forwardCount)} 转发` } : null,
  ].filter((entry): entry is { key: string; icon: JSX.Element; text: string } => !!entry) : [];
  const forumStats = post?.forum ? [
    post.forum.viewCount > 0 ? `${formatCommunityCount(post.forum.viewCount)} 浏览` : '',
    post.forum.joinCount > 0 ? `${formatCommunityCount(post.forum.joinCount)} 加入` : '',
    post.forum.discussionCount > 0 ? `${formatCommunityCount(post.forum.discussionCount)} 讨论` : '',
    post.forum.updatedAt > 0 ? `${formatRelativeTime(post.forum.updatedAt)}更新` : '',
  ].filter(Boolean).join(' · ') : '';

  return (
    <div className="mp-page pl-page pl-detail-page cm-detail-page">
      <SubpageHeader
        title="帖子详情"
        onBack={goBack}
      />

      {loading && !loaded ? (
        <div className="loading">
          <InlineLoading text="正在加载帖子详情…" />
        </div>
      ) : error && !loaded ? (
        <ErrorRetry message={error} onRetry={retry} />
      ) : loaded && !post ? (
        <div className="empty-state mp-empty">
          <CommentOutlined className="mp-empty-icon" />
          <p>帖子不存在或已删除</p>
          <button type="button" className="mp-load-more" onClick={goBack}>返回社区广场</button>
        </div>
      ) : post ? (
        <>
          <article className="pl-detail-card cm-post-card">
            <header className="pl-detail-head">
              {post.userId || post.authorId ? (
                <button
                  type="button"
                  className="cm-author-btn"
                  onClick={() => nav(`/user/${encodeURIComponent(post.userId || post.authorId)}`)}
                  aria-label={`查看 ${post.authorName || '作者'} 的主页`}
                >
                  <NameAvatar name={post.authorName} src={post.authorAvatar} size={40} />
                </button>
              ) : (
                <NameAvatar name={post.authorName} src={post.authorAvatar} size={40} />
              )}
              <div className="pl-detail-author">
                {post.userId || post.authorId ? (
                  <button
                    type="button"
                    className="cm-author-btn cm-author-name-btn"
                    onClick={() => nav(`/user/${encodeURIComponent(post.userId || post.authorId)}`)}
                  >
                    <strong>{post.authorName || '社区用户'}</strong>
                  </button>
                ) : (
                  <strong>{post.authorName || '社区用户'}</strong>
                )}
                {post.time > 0 && (
                  <time className="cm-post-time">{formatRelativeTime(post.time)}</time>
                )}
              </div>
              <button
                type="button"
                className="cm-follow-btn"
                disabled
                title="关注功能暂未开放"
              >
                + 关注
              </button>
            </header>

            <div className="pl-detail-body">
              <div className="cm-title-row">
                {post.title && <h1 className="pl-detail-title">{post.title}</h1>}
                {post.collectCount > 0 && (
                  <span className="cm-collect-badge" aria-label={`收藏 ${post.collectCount}`}>
                    <StarOutlined /> {formatCommunityCount(post.collectCount)} 收藏
                  </span>
                )}
              </div>
              {textParagraphs(post).map((paragraph, index) => (
                <p className="pl-detail-text" key={index}>{paragraph}</p>
              ))}

              <ImageGallery images={post.images} />

              {post.tags.length > 0 && (
                <div className="cm-tags cm-detail-tags">
                  {post.tags.map((tag, index) => (
                    <span className="cm-tag" key={`${tag}-${index}`}>#{tag}</span>
                  ))}
                </div>
              )}

              <BookSection books={post.books} />

              {(post.topic || post.forum) && (
                <div className="cm-link-cards">
                  {post.topic && (
                    <button
                      type="button"
                      className={`cm-topic-card${post.topic.id ? ' clickable' : ''}`}
                      disabled={!post.topic.id}
                      onClick={() => {
                        if (post.topic?.id) nav(communityTopicPath(post.topic.id), { state: { fromCommunity: true } });
                      }}
                    >
                      <span className="cm-topic-icon"><FireOutlined /></span>
                      <span className="cm-topic-copy">
                        <span className="cm-card-kicker">话题</span>
                        <strong>{post.topic.title || '话题'}</strong>
                        {post.topic.commentCount > 0 && (
                          <span className="cm-card-sub">{formatCommunityCount(post.topic.commentCount)} 讨论</span>
                        )}
                      </span>
                      {post.topic.id && <RightOutlined className="cm-card-arrow" />}
                    </button>
                  )}
                  {post.forum && (
                    <button
                      type="button"
                      className={`pl-forum-card${post.forum.id ? ' clickable' : ''}`}
                      disabled={!post.forum.id}
                      onClick={() => {
                        if (!post.forum?.id) return;
                        nav(`/circle/${encodeURIComponent(post.forum.id)}`, {
                          state: {
                            forum: {
                              id: post.forum.id,
                              name: post.forum.title,
                              avatar: post.forum.avatar,
                              description: '',
                              memberCount: post.forum.joinCount,
                              postCount: 0,
                              discussionCount: post.forum.discussionCount,
                              viewCount: post.forum.viewCount,
                              updatedAt: post.forum.updatedAt,
                              schema: '',
                            },
                          },
                        });
                      }}
                      aria-label={`进入${post.forum.title || '圈子'}`}
                    >
                      <span className="pl-forum-cover">
                        <SafeImage
                          src={post.forum.avatar || post.forum.cover}
                          alt=""
                          fallback={<CommentOutlined />}
                        />
                      </span>
                      <span className="pl-forum-copy">
                        <span className="pl-forum-kicker">圈子</span>
                        <strong>{post.forum.title || '圈子'}</strong>
                        {forumStats && <span className="pl-forum-stats">{forumStats}</span>}
                      </span>
                      {post.forum.id && (
                        <span className="pl-forum-arrow" aria-hidden>
                          <RightOutlined />
                        </span>
                      )}
                    </button>
                  )}
                </div>
              )}

              <div className="pl-detail-meta-row">
                {post.time > 0 && <time>{formatRelativeTime(post.time)}</time>}
                {postStats.length > 0 && (
                  <span className="pl-detail-stats">
                    {postStats.map((entry) => (
                      <span key={entry.key}>{entry.icon} {entry.text}</span>
                    ))}
                  </span>
                )}
              </div>
            </div>
          </article>

          <section className="pl-comments cm-comments" aria-label="评论">
            <div className="pl-comments-head">
              <h2 className="pl-comments-title">
                全部评论{commentTotal > 0 ? ` ${formatCommunityCount(commentTotal)}` : ''}
              </h2>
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
                      {comment.images.length > 0 && (
                        <div className={`pl-image-grid comment-images count-${Math.min(comment.images.length, 4)}`}>
                          {comment.images.slice(0, 4).map((url, imgIndex) => (
                            <span className="pl-image-cell" key={`${url}-${imgIndex}`}>
                              <SafeImage
                                src={url}
                                alt=""
                                preventUpscale
                                fallback={<span className="pl-image-fallback"><PictureOutlined /></span>}
                              />
                            </span>
                          ))}
                        </div>
                      )}
                      {(comment.likeCount > 0 || comment.replyCount > 0) && (
                        <div className="pl-comment-meta">
                          {comment.likeCount > 0 && (
                            <span><LikeOutlined /> {formatCommunityCount(comment.likeCount)}</span>
                          )}
                          {comment.replyCount > 0 && (
                            <span><MessageOutlined /> {formatCommunityCount(comment.replyCount)}</span>
                          )}
                        </div>
                      )}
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
