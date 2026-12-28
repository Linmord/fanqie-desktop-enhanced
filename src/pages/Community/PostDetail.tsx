import { useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate, useParams } from 'react-router-dom';
import {
  CommentOutlined,
  FireOutlined,
  InfoCircleOutlined,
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
  communityPostDetail,
  communityTopicPath,
  type CommunityPost,
} from '@/services/communityApi';
import {
  errorText,
  formatRelativeTime,
  mergePagedData,
  postComments,
  textCover,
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

function postTypeLabel(postType: string): string {
  const text = String(postType || '').trim();
  if (!text) return '社区作者';
  const lower = text.toLowerCase();
  if (lower.includes('book') || lower.includes('recommend')) return '推书帖';
  if (lower.includes('talk') || lower.includes('discuss')) return '讨论帖';
  if (lower.includes('create') || lower.includes('creation')) return '创作帖';
  if (/^\d+$/.test(text)) return '社区作者';
  return text.slice(0, 8);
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
          const meta = [book.category, book.status].filter(Boolean).join(' · ');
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
                <span className="cm-book-author">{book.author || '作者未知'}</span>
                <span className="cm-book-meta">
                  {book.score > 0 && <span className="cm-book-score"><StarOutlined /> {book.score.toFixed(1)}</span>}
                  {meta && <span>{meta}</span>}
                  {book.readCountText && <span>{book.readCountText}</span>}
                </span>
                {book.abstract && <span className="cm-book-abstract">{book.abstract}</span>}
              </span>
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

  const [post, setPost] = useState<CommunityPost | null>(null);
  const [comments, setComments] = useState<PagedData<PostComment> | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [moreLoading, setMoreLoading] = useState(false);
  const [moreError, setMoreError] = useState('');
  const [tick, setTick] = useState(0);
  const moreBusyRef = useRef(false);
  const detailKey = `${postId}:${tick}`;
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
    void communityPostDetail({ postId })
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
  }, [postId, tick]);

  const loadMoreComments = async (retryMore = false) => {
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

  return (
    <div className="mp-page pl-page pl-detail-page cm-detail-page">
      <SubpageHeader
        title="帖子详情"
        subtitle="当前仅支持浏览，不支持点赞/评论/发帖"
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
              <NameAvatar name={post.authorName} src={post.authorAvatar} size={40} />
              <div className="pl-detail-author">
                <strong>{post.authorName || '社区用户'}</strong>
                <span className="pl-detail-author-tag">{postTypeLabel(post.postType)}</span>
              </div>
              {post.time > 0 && (
                <time className="cm-post-time">{formatRelativeTime(post.time)}</time>
              )}
            </header>

            {post.images.length > 0 ? (
              <div className={`pl-image-grid detail-images cm-detail-images count-${Math.min(post.images.length, 4)}`}>
                {post.images.slice(0, 4).map((url, index) => (
                  <span className="pl-image-cell" key={`${url}-${index}`}>
                    <SafeImage
                      src={url}
                      alt=""
                      fallback={<span className="pl-image-fallback"><PictureOutlined /></span>}
                    />
                  </span>
                ))}
              </div>
            ) : (
              <div className="pl-detail-cover pl-detail-cover-text">
                <span className="pl-text-cover pl-detail-text-cover pl-tone-1">
                  <span className="pl-text-cover-inner">
                    {textCover(post.title, post.text, 5, 18) || '社区动态'}
                  </span>
                </span>
              </div>
            )}

            <div className="pl-detail-body">
              <div className="cm-title-row">
                {post.title && <h1 className="pl-detail-title">{post.title}</h1>}
                <span className="cm-collect-badge" aria-label={`收藏 ${post.collectCount}`}>
                  <StarOutlined /> {post.collectCount} 收藏
                </span>
              </div>
              {(post.text || post.pureContent) && (
                <p className="pl-detail-text">{post.text || post.pureContent}</p>
              )}

              {post.tags.length > 0 && (
                <div className="cm-tags cm-detail-tags">
                  {post.tags.map((tag, index) => (
                    <span className="cm-tag" key={`${tag}-${index}`}>#{tag}</span>
                  ))}
                </div>
              )}

              {(post.topic || post.forum) && (
                <div className="cm-link-cards">
                  {post.topic && (
                    <button
                      type="button"
                      className={`cm-topic-card${post.topic.id ? ' clickable' : ''}`}
                      disabled={!post.topic.id}
                      onClick={() => {
                        if (post.topic?.id) nav(communityTopicPath(post.topic.id));
                      }}
                    >
                      <span className="cm-topic-icon"><FireOutlined /></span>
                      <span className="cm-topic-copy">
                        <span className="cm-card-kicker">话题</span>
                        <strong>{post.topic.title || '话题'}</strong>
                        <span className="cm-card-sub">{post.topic.commentCount} 讨论</span>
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
                        <span className="pl-forum-kicker">话题 / 圈子</span>
                        <strong>{post.forum.title || '圈子'}</strong>
                        <span className="pl-forum-stats">
                          {[
                            post.forum.viewCount > 0 ? `${post.forum.viewCount} 浏览` : '',
                            post.forum.joinCount > 0 ? `${post.forum.joinCount} 加入` : '',
                            post.forum.discussionCount > 0 ? `${post.forum.discussionCount} 讨论` : '',
                            post.forum.updatedAt > 0 ? `${formatRelativeTime(post.forum.updatedAt)}更新` : '',
                          ].filter(Boolean).join(' · ') || '暂无统计'}
                        </span>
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
                <time>{post.time > 0 ? formatRelativeTime(post.time) : '刚刚'}</time>
                <span className="pl-detail-stats">
                  <span><MessageOutlined /> {post.replyCount} 回复</span>
                  <span><LikeOutlined /> {post.diggCount} 赞</span>
                  <span><StarOutlined /> {post.collectCount} 收藏</span>
                  <span><ShareAltOutlined /> {post.forwardCount} 转发</span>
                </span>
              </div>
            </div>
          </article>

          <BookSection books={post.books} />

          <section className="pl-comments" aria-label="评论">
            <div className="pl-comments-head">
              <h2 className="pl-comments-title">全部评论 <span>{commentTotal}</span></h2>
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
                                fallback={<span className="pl-image-fallback"><PictureOutlined /></span>}
                              />
                            </span>
                          ))}
                        </div>
                      )}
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
            <span>当前仅支持浏览，不支持点赞/评论/发帖</span>
          </div>
        </>
      ) : null}
    </div>
  );
}
