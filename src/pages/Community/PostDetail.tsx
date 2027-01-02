import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useLocation, useNavigate, useParams } from 'react-router-dom';
import {
  CommentOutlined,
  FireOutlined,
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
import * as api from '@/services/api';
import {
  communityCommentDetail,
  communityPostDetail,
  communityTopicPath,
  formatBookMeta,
  formatCommunityCount,
  type BookCard,
  type CommunityPost,
} from '@/services/communityApi';
import { imageSrc } from '@/utils/image';
import { humanizeError, toastError, toastOk } from '@/utils/toast';
import { optimisticLikeToggle, resolveLikeToggle, type LikeState } from '@/utils/interaction';
import {
  errorText,
  formatRelativeTime,
  mergePagedData,
  postCommentAdd,
  postCommentLike,
  postCommentList,
  postCommentReplies,
  postCommentReply,
  postDetail,
  postLike,
  userFollow,
  type PagedData,
  type PostComment,
  type PostItem,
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

function commentIdOf(comment: PostComment): string {
  return String(comment.id || comment.commentId || '').trim();
}

function commentUserId(comment: PostComment): string {
  return String(
    comment.userId
    || comment.user?.userId
    || comment.user?.name
    || '',
  ).trim();
}

function commentLiked(comment: PostComment): boolean {
  return Boolean(comment.isLiked ?? comment.liked);
}

function commentLikeCount(comment: PostComment): number {
  return Number(comment.likedCount ?? comment.likeCount ?? 0) || 0;
}

function appendReply(list: PostComment[], reply: PostComment): PostComment[] {
  const id = commentIdOf(reply);
  if (id && list.some((item) => commentIdOf(item) === id)) return list;
  return [...list, reply];
}

function mapCommentTree(
  list: PostComment[],
  id: string,
  patch: (comment: PostComment) => PostComment,
): PostComment[] {
  let changed = false;
  const next = list.map((comment) => {
    if (commentIdOf(comment) === id) {
      changed = true;
      return patch(comment);
    }
    if (comment.replies && comment.replies.length > 0) {
      const replies = mapCommentTree(comment.replies, id, patch);
      if (replies !== comment.replies) {
        changed = true;
        return { ...comment, replies };
      }
    }
    return comment;
  });
  return changed ? next : list;
}

function postItemToCommunityPost(item: PostItem): CommunityPost {
  const authorId = String(item.authorId || item.userId || '').trim();
  const likedCount = Number(item.likedCount ?? item.diggCount ?? 0) || 0;
  return {
    id: String(item.postId || item.id || ''),
    title: item.title || '',
    text: item.text || '',
    pureContent: item.text || '',
    postType: '',
    authorName: item.authorName || '',
    authorAvatar: item.authorAvatar || '',
    authorId,
    userId: authorId,
    time: item.createTime || 0,
    replyCount: item.commentCount ?? item.replyCount ?? 0,
    diggCount: likedCount,
    likedCount,
    likeCount: likedCount,
    isLiked: Boolean(item.isLiked ?? item.liked),
    liked: Boolean(item.liked ?? item.isLiked),
    collectCount: item.collectCount || 0,
    forwardCount: 0,
    images: item.images || [],
    books: (item.books || []).map((book): BookCard => ({
      id: book.id,
      title: book.title,
      author: book.author,
      cover: book.cover,
      score: 0,
      category: '',
      status: '',
      readCountText: '',
      abstract: '',
    })),
    forum: null,
    topic: null,
    tags: [],
    forumBookId: item.forumBookId || '',
    groupId: item.groupId || '',
    relativeId: item.relativeId || '',
    relativeType: item.relativeType || '',
    serviceId: item.serviceId || '',
    sourceType: item.sourceType || '',
  };
}

interface ReplyPageState {
  items: PostComment[];
  cursor: string;
  hasMore: boolean;
  total: number;
  loading: boolean;
  loadingMore: boolean;
  error: string;
  moreError: string;
}

function emptyReplyPage(): ReplyPageState {
  return {
    items: [],
    cursor: '',
    hasMore: false,
    total: 0,
    loading: false,
    loadingMore: false,
    error: '',
    moreError: '',
  };
}

/** 受约束的帖子图集：单图限高 contain；2 图两列；3+ 三列网格；最多 9 张，可点开放大 */
function ImageGallery({ images }: { images: string[] }) {
  const [preview, setPreview] = useState<number | null>(null);
  const [previewFailed, setPreviewFailed] = useState(false);
  const shown = images.slice(0, 9);
  const total = images.length;
  const safeIndex = preview === null || total === 0 ? 0 : Math.min(Math.max(preview, 0), total - 1);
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
  const isCommentDetail = detailKind === 'comment';
  const commentTopicId = safeDecode(searchParams.get('topicId') || (typeof stateRecord.topicId === 'string' ? stateRecord.topicId : ''));
  const commentBookId = safeDecode(searchParams.get('bookId') || (typeof stateRecord.bookId === 'string' ? stateRecord.bookId : ''));
  const commentServiceId = safeDecode(searchParams.get('serviceId') || (typeof stateRecord.serviceId === 'string' ? stateRecord.serviceId : ''));
  const initialBookId = safeDecode(
    searchParams.get('bookId')
    || (typeof stateRecord.bookId === 'string' ? stateRecord.bookId : '')
    || (typeof stateRecord.forumBookId === 'string' ? stateRecord.forumBookId : ''),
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
  const detailKey = `${detailKind}:${postId}:${commentTopicId}:${commentBookId}:${commentServiceId}:${tick}`;
  const detailKeyRef = useRef(detailKey);
  detailKeyRef.current = detailKey;
  const commentsSectionRef = useRef<HTMLElement | null>(null);

  const [postLiked, setPostLiked] = useState(false);
  const [postLikeCount, setPostLikeCount] = useState(0);
  const [postLikeBusy, setPostLikeBusy] = useState(false);

  const [followAvailable, setFollowAvailable] = useState(false);
  const [following, setFollowing] = useState(false);
  const [followBusy, setFollowBusy] = useState(false);

  const [commentText, setCommentText] = useState('');
  const [commentBusy, setCommentBusy] = useState(false);
  const [commentError, setCommentError] = useState('');

  const [replyOpen, setReplyOpen] = useState<Record<string, boolean>>({});
  const [replyPages, setReplyPages] = useState<Record<string, ReplyPageState>>({});
  const [replyTarget, setReplyTarget] = useState<{
    commentId: string;
    replyId?: string;
    userId: string;
    nickname: string;
  } | null>(null);
  const [replyText, setReplyText] = useState('');
  const [replyBusy, setReplyBusy] = useState(false);
  const [replyError, setReplyError] = useState('');
  const [commentLikeBusy, setCommentLikeBusy] = useState<Record<string, boolean>>({});

  const goBack = () => {
    if (fromCommunity) nav(-1);
    else nav('/community');
  };
  const retry = () => setTick((value) => value + 1);

  const applyPostInteraction = (next: CommunityPost) => {
    const liked = Boolean(next.isLiked ?? next.liked);
    const count = Number(next.likedCount ?? next.likeCount ?? next.diggCount ?? 0) || 0;
    setPostLiked(liked);
    setPostLikeCount(count);
  };

  useEffect(() => {
    let alive = true;
    setLoading(true);
    setError('');
    setMoreError('');
    setPost(null);
    setComments(null);
    setLoaded(false);
    setPostLiked(false);
    setPostLikeCount(0);
    setCommentText('');
    setCommentError('');
    setCommentBusy(false);
    setReplyOpen({});
    setReplyPages({});
    setReplyTarget(null);
    setReplyText('');
    setReplyError('');
    setReplyBusy(false);
    setCommentLikeBusy({});
    moreBusyRef.current = false;
    setMoreLoading(false);
    if (!postId) {
      setLoading(false);
      setLoaded(true);
      return () => {
        alive = false;
      };
    }
    const loadDetail = async () => {
      if (isCommentDetail) {
        return communityCommentDetail({
          commentId: postId,
          groupId: commentTopicId || undefined,
          bookId: commentBookId || undefined,
          serviceId: commentServiceId || undefined,
        });
      }
      try {
        const res = await communityPostDetail({
          postId,
          bookId: initialBookId || undefined,
          forumBookId: initialBookId || undefined,
        });
        if (res.post) return res;
        throw new Error('帖子详情为空');
      } catch (primaryErr) {
        const fallback = await postDetail({ postId, bookId: initialBookId || undefined });
        if (!fallback.post) throw primaryErr;
        return {
          post: postItemToCommunityPost(fallback.post),
          comments: fallback.comments,
        };
      }
    };
    void loadDetail()
      .then((res) => {
        if (!alive) return;
        setPost(res.post);
        const list = res.comments;
        setComments({
          items: list.items,
          cursor: list.cursor,
          hasMore: list.hasMore && list.items.length > 0,
          total: list.total || list.items.length,
        });
        if (res.post) applyPostInteraction(res.post);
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
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [postId, detailKind, commentTopicId, commentBookId, commentServiceId, initialBookId, tick]);

  const authorId = post ? String(post.authorId || post.userId || '').trim() : '';
  useEffect(() => {
    let alive = true;
    setFollowAvailable(false);
    setFollowing(false);
    if (!post || isCommentDetail || !authorId) return () => { alive = false; };
    setFollowAvailable(true);
    void api.userProfile(authorId)
      .then((profile) => {
        if (!alive) return;
        if (profile.isSelf || profile.canFollow === false) {
          setFollowAvailable(false);
          return;
        }
        setFollowAvailable(true);
        // 上游 relation_type: 1=未关注, 2=已关注/互关（>=2 视为已关注）
        setFollowing(Number(profile.relationType) >= 2);
      })
      .catch(() => {
        if (alive) setFollowAvailable(true);
      });
    return () => {
      alive = false;
    };
  }, [post, authorId, isCommentDetail]);

  const targetBookId = post?.forumBookId || initialBookId || '';

  const loadMoreComments = async (retryMore = false) => {
    if (isCommentDetail) return;
    if (!comments || moreBusyRef.current || !postId) return;
    if (!retryMore && (!comments.hasMore || comments.items.length === 0)) return;
    const key = detailKeyRef.current;
    moreBusyRef.current = true;
    setMoreLoading(true);
    setMoreError('');
    try {
      const res = await postCommentList({
        postId,
        bookId: targetBookId || undefined,
        cursor: comments.cursor || undefined,
        count: 20,
      });
      if (detailKeyRef.current !== key) return;
      setComments((prev) => (prev
        ? mergePagedData(prev, res, (comment) => commentIdOf(comment) || `${comment.time}:${comment.authorName}:${comment.text.slice(0, 16)}`)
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

  const togglePostLike = async () => {
    if (!post || postLikeBusy || isCommentDetail) return;
    const previous: LikeState = { liked: postLiked, count: postLikeCount };
    const optimistic = optimisticLikeToggle(previous);
    setPostLiked(optimistic.liked);
    setPostLikeCount(optimistic.count);
    setPostLikeBusy(true);
    try {
      const res = await postLike({ postId, like: optimistic.liked });
      const next = resolveLikeToggle(previous, res);
      setPostLiked(next.liked);
      setPostLikeCount(next.count);
      toastOk(next.liked ? '已点赞' : '已取消点赞');
    } catch (err) {
      setPostLiked(previous.liked);
      setPostLikeCount(previous.count);
      toastError(err, '点赞失败，请稍后再试');
    } finally {
      setPostLikeBusy(false);
    }
  };

  const toggleFollow = async () => {
    if (!authorId || followBusy) return;
    const previous = following;
    const next = !previous;
    setFollowBusy(true);
    try {
      const res = await userFollow({ userId: authorId, follow: next });
      setFollowing(res.followed);
      toastOk(res.followed ? '已关注作者' : '已取消关注');
    } catch (err) {
      setFollowing(previous);
      toastError(err, '关注失败，请稍后再试');
    } finally {
      setFollowBusy(false);
    }
  };

  const submitComment = async (event: FormEvent) => {
    event.preventDefault();
    if (commentBusy || isCommentDetail) return;
    const text = commentText.trim();
    if (!text) {
      setCommentError('请输入评论内容');
      return;
    }
    setCommentBusy(true);
    setCommentError('');
    try {
      const res = await postCommentAdd({
        postId,
        bookId: targetBookId || undefined,
        text,
      });
      if (!res.ok) throw new Error('发表评论失败');
      const created: PostComment = res.comment || {
        id: res.commentId,
        commentId: res.commentId,
        text,
        authorName: '我',
        authorAvatar: '',
        userId: '',
        time: Math.floor(Date.now() / 1000),
        likeCount: 0,
        likedCount: 0,
        isLiked: false,
        liked: false,
        replyCount: 0,
        images: [],
      };
      setComments((prev) => {
        const base = prev || { items: [], cursor: '', hasMore: false, total: 0 };
        const items = [created, ...base.items.filter((item) => commentIdOf(item) !== commentIdOf(created))];
        return {
          ...base,
          items,
          total: Math.max(base.total + 1, items.length),
        };
      });
      setCommentText('');
      toastOk('评论已发布');
    } catch (err) {
      const message = humanizeError(err, '评论发布失败，请稍后再试');
      setCommentError(message);
      toastError(err, '评论发布失败');
    } finally {
      setCommentBusy(false);
    }
  };

  const applyCommentLike = (id: string, liked: boolean, count: number) => {
    const patch = (comment: PostComment): PostComment => ({
      ...comment,
      isLiked: liked,
      liked,
      likeCount: count,
      likedCount: count,
    });
    setComments((prev) => (prev ? { ...prev, items: mapCommentTree(prev.items, id, patch) } : prev));
    setReplyPages((prev) => {
      let changed = false;
      const next: Record<string, ReplyPageState> = {};
      for (const [key, page] of Object.entries(prev)) {
        const items = mapCommentTree(page.items, id, patch);
        if (items !== page.items) changed = true;
        next[key] = items === page.items ? page : { ...page, items };
      }
      return changed ? next : prev;
    });
  };

  const toggleCommentLike = async (comment: PostComment) => {
    const id = commentIdOf(comment);
    if (!id || commentLikeBusy[id]) return;
    const previous: LikeState = { liked: commentLiked(comment), count: commentLikeCount(comment) };
    const optimistic = optimisticLikeToggle(previous);
    setCommentLikeBusy((prev) => ({ ...prev, [id]: true }));
    applyCommentLike(id, optimistic.liked, optimistic.count);
    try {
      const res = await postCommentLike({ commentId: id, like: optimistic.liked });
      const next = resolveLikeToggle(previous, res);
      applyCommentLike(id, next.liked, next.count);
    } catch (err) {
      applyCommentLike(id, previous.liked, previous.count);
      toastError(err, '点赞失败，请稍后再试');
    } finally {
      setCommentLikeBusy((prev) => {
        const next = { ...prev };
        delete next[id];
        return next;
      });
    }
  };

  const loadReplies = async (comment: PostComment) => {
    const cid = commentIdOf(comment);
    if (!cid) return;
    setReplyOpen((prev) => ({ ...prev, [cid]: true }));
    setReplyPages((prev) => ({
      ...prev,
      [cid]: { ...(prev[cid] || emptyReplyPage()), loading: true, error: '', moreError: '' },
    }));
    try {
      const res = await postCommentReplies({
        postId,
        commentId: cid,
        bookId: targetBookId || undefined,
        count: 20,
      });
      setReplyPages((prev) => ({
        ...prev,
        [cid]: {
          items: res.items,
          cursor: res.cursor,
          hasMore: res.hasMore && res.items.length > 0,
          total: res.total || res.items.length,
          loading: false,
          loadingMore: false,
          error: '',
          moreError: '',
        },
      }));
    } catch (err) {
      setReplyPages((prev) => ({
        ...prev,
        [cid]: {
          ...(prev[cid] || emptyReplyPage()),
          loading: false,
          error: humanizeError(err, '回复加载失败'),
        },
      }));
    }
  };

  const toggleReplies = (comment: PostComment) => {
    const cid = commentIdOf(comment);
    if (!cid) return;
    if (replyOpen[cid]) {
      setReplyOpen((prev) => ({ ...prev, [cid]: false }));
      return;
    }
    const page = replyPages[cid];
    if (page && page.items.length > 0 && !page.error) {
      setReplyOpen((prev) => ({ ...prev, [cid]: true }));
      return;
    }
    void loadReplies(comment);
  };

  const loadMoreReplies = async (comment: PostComment) => {
    const cid = commentIdOf(comment);
    const page = replyPages[cid];
    if (!cid || !page || page.loading || page.loadingMore || !page.hasMore) return;
    setReplyPages((prev) => ({
      ...prev,
      [cid]: { ...(prev[cid] || emptyReplyPage()), loadingMore: true, moreError: '' },
    }));
    try {
      const res = await postCommentReplies({
        postId,
        commentId: cid,
        bookId: targetBookId || undefined,
        cursor: page.cursor || undefined,
        count: 20,
      });
      setReplyPages((prev) => {
        const current = prev[cid] || emptyReplyPage();
        const merged = mergePagedData(
          { items: current.items, cursor: current.cursor, hasMore: current.hasMore, total: current.total },
          res,
          (reply) => commentIdOf(reply),
        );
        return {
          ...prev,
          [cid]: {
            ...current,
            items: merged.items,
            cursor: merged.cursor,
            hasMore: merged.hasMore,
            total: Math.max(current.total, merged.total),
            loadingMore: false,
            moreError: '',
          },
        };
      });
    } catch (err) {
      setReplyPages((prev) => ({
        ...prev,
        [cid]: {
          ...(prev[cid] || emptyReplyPage()),
          loadingMore: false,
          moreError: humanizeError(err, '加载更多回复失败'),
        },
      }));
    }
  };

  const openReply = (comment: PostComment, parentId?: string) => {
    const userId = commentUserId(comment);
    const cid = commentIdOf(comment);
    if (!userId || !cid) {
      toastError(new Error('无法获取被回复用户'), '无法回复该用户');
      return;
    }
    const rootId = parentId || cid;
    setReplyTarget({
      commentId: rootId,
      replyId: parentId ? cid : undefined,
      userId,
      nickname: comment.authorName || '用户',
    });
    setReplyText('');
    setReplyError('');
  };

  const submitReply = async (event: FormEvent) => {
    event.preventDefault();
    if (!replyTarget || replyBusy) return;
    const text = replyText.trim();
    if (!text) {
      setReplyError('请输入回复内容');
      return;
    }
    setReplyBusy(true);
    setReplyError('');
    try {
      const res = await postCommentReply({
        postId,
        commentId: replyTarget.commentId,
        userId: replyTarget.userId,
        text,
        replyId: replyTarget.replyId,
        bookId: targetBookId || undefined,
      });
      if (!res.ok) throw new Error('回复失败');
      const created: PostComment = res.reply || {
        id: res.replyId,
        commentId: res.replyId,
        text,
        authorName: '我',
        authorAvatar: '',
        userId: '',
        time: Math.floor(Date.now() / 1000),
        likeCount: 0,
        likedCount: 0,
        isLiked: false,
        liked: false,
        replyCount: 0,
        replyTo: {
          commentId: replyTarget.commentId,
          replyId: replyTarget.replyId || '',
          userId: replyTarget.userId,
          nickname: replyTarget.nickname,
          avatar: '',
        },
        images: [],
      };
      const targetCommentId = replyTarget.commentId;
      setComments((prev) => (prev
        ? {
          ...prev,
          items: prev.items.map((comment) => (commentIdOf(comment) === targetCommentId
            ? {
              ...comment,
              replyCount: (comment.replyCount || 0) + 1,
              replies: appendReply(comment.replies || [], created),
            }
            : comment)),
        }
        : prev));
      setReplyPages((prev) => {
        const page = prev[targetCommentId];
        if (!page) return prev;
        return {
          ...prev,
          [targetCommentId]: {
            ...page,
            items: appendReply(page.items, created),
            total: page.total + 1,
          },
        };
      });
      setReplyTarget(null);
      setReplyText('');
      toastOk('回复已发布');
    } catch (err) {
      const message = humanizeError(err, '回复失败，请稍后再试');
      setReplyError(message);
      toastError(err, '回复失败');
    } finally {
      setReplyBusy(false);
    }
  };

  const commentTotal = comments ? Math.max(comments.total || 0, comments.items.length) : 0;
  const forumStats = post?.forum ? [
    post.forum.viewCount > 0 ? `${formatCommunityCount(post.forum.viewCount)} 浏览` : '',
    post.forum.joinCount > 0 ? `${formatCommunityCount(post.forum.joinCount)} 加入` : '',
    post.forum.discussionCount > 0 ? `${formatCommunityCount(post.forum.discussionCount)} 讨论` : '',
    post.forum.updatedAt > 0 ? `${formatRelativeTime(post.forum.updatedAt)}更新` : '',
  ].filter(Boolean).join(' · ') : '';

  const renderComment = (comment: PostComment, parentId?: string): JSX.Element => {
    const cid = commentIdOf(comment);
    const uid = commentUserId(comment);
    const isReply = !!parentId;
    const liked = commentLiked(comment);
    const likeCount = commentLikeCount(comment);
    const busy = Boolean(commentLikeBusy[cid]);
    const rootId = parentId || cid;
    const replyFormOpen = Boolean(replyTarget)
      && replyTarget?.commentId === rootId
      && (isReply ? replyTarget?.replyId === cid : !replyTarget?.replyId);
    const page = !isReply ? replyPages[cid] : undefined;
    const open = !isReply && Boolean(replyOpen[cid]);
    const replyCount = Number(comment.replyCount || 0) || (comment.replies?.length || 0);
    const openUser = () => {
      if (uid) nav(`/user/${encodeURIComponent(uid)}`);
    };
    return (
      <article className={`pl-comment cm-comment${isReply ? ' is-reply' : ''}`} key={`${parentId || 'comment'}:${cid}`}>
        {uid ? (
          <button
            type="button"
            className="cm-avatar-btn"
            onClick={openUser}
            aria-label={`查看 ${comment.authorName || '用户'} 的主页`}
          >
            <NameAvatar name={comment.authorName} src={comment.authorAvatar} size={isReply ? 28 : 34} />
          </button>
        ) : (
          <NameAvatar name={comment.authorName} src={comment.authorAvatar} size={isReply ? 28 : 34} />
        )}
        <div className="pl-comment-main">
          <div className="pl-comment-head">
            {uid ? (
              <button type="button" className="cm-comment-name-btn" onClick={openUser}>
                <strong>{comment.authorName || '用户'}</strong>
              </button>
            ) : (
              <strong>{comment.authorName || '用户'}</strong>
            )}
            <time>{formatRelativeTime(comment.time)}</time>
          </div>
          {comment.replyTo?.nickname && (
            <span className="cm-reply-to">回复 @{comment.replyTo.nickname}</span>
          )}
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
          <div className="cm-comment-actions">
            <button
              type="button"
              className={`cm-comment-like${liked ? ' active' : ''}`}
              disabled={busy}
              aria-pressed={liked}
              onClick={() => void toggleCommentLike(comment)}
            >
              <LikeOutlined /> {likeCount > 0 ? formatCommunityCount(likeCount) : '赞'}
            </button>
            {!isCommentDetail && (
              <button
                type="button"
                className="cm-comment-reply"
                onClick={() => openReply(comment, parentId)}
              >
                <MessageOutlined /> 回复
              </button>
            )}
          </div>
          {replyFormOpen && (
            <form className="cm-reply-form" onSubmit={submitReply}>
              <textarea
                className="cm-reply-input"
                value={replyText}
                onChange={(event) => setReplyText(event.target.value)}
                placeholder={`回复 @${replyTarget?.nickname || ''}`}
                aria-label={`回复 @${replyTarget?.nickname || ''}`}
                rows={2}
              />
              {replyError && <p className="cm-form-error">{replyError}</p>}
              <div className="cm-form-actions">
                <button
                  type="button"
                  className="cm-form-cancel"
                  onClick={() => {
                    setReplyTarget(null);
                    setReplyError('');
                  }}
                >
                  取消
                </button>
                <button type="submit" className="cm-form-submit" disabled={replyBusy || !replyText.trim()}>
                  {replyBusy ? '发送中…' : '回复'}
                </button>
              </div>
            </form>
          )}
          {!isReply && replyCount > 0 && (
            <div className="cm-replies">
              <button type="button" className="cm-reply-toggle" onClick={() => toggleReplies(comment)}>
                {open ? '收起回复' : `展开 ${replyCount} 条回复`}
              </button>
              {open && (
                <div className="cm-reply-list">
                  {page?.loading && <InlineLoading text="正在加载回复…" inline />}
                  {page?.error && (
                    <ErrorRetry compact message={page.error} onRetry={() => void loadReplies(comment)} />
                  )}
                  {page?.items.map((reply) => renderComment(reply, cid))}
                  {page && page.items.length > 0 && (
                    <div className="mp-list-footer cm-reply-footer">
                      {page.moreError && (
                        <ErrorRetry compact message={page.moreError} onRetry={() => void loadMoreReplies(comment)} />
                      )}
                      {page.loadingMore && <InlineLoading text="正在加载更多回复…" inline />}
                      {!page.loadingMore && !page.moreError && page.hasMore && (
                        <button type="button" className="mp-load-more" onClick={() => void loadMoreReplies(comment)}>
                          加载更多回复
                        </button>
                      )}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      </article>
    );
  };

  return (
    <div className="mp-page pl-page pl-detail-page cm-detail-page">
      <SubpageHeader title="帖子详情" onBack={goBack} />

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
              {authorId ? (
                <button
                  type="button"
                  className="cm-author-btn"
                  onClick={() => nav(`/user/${encodeURIComponent(authorId)}`)}
                  aria-label={`查看 ${post.authorName || '作者'} 的主页`}
                >
                  <NameAvatar name={post.authorName} src={post.authorAvatar} size={40} />
                </button>
              ) : (
                <NameAvatar name={post.authorName} src={post.authorAvatar} size={40} />
              )}
              <div className="pl-detail-author">
                {authorId ? (
                  <button
                    type="button"
                    className="cm-author-btn cm-author-name-btn"
                    onClick={() => nav(`/user/${encodeURIComponent(authorId)}`)}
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
              {followAvailable && authorId && (
                <button
                  type="button"
                  className={`cm-follow-btn${following ? ' active' : ''}`}
                  disabled={followBusy}
                  aria-pressed={following}
                  onClick={() => void toggleFollow()}
                >
                  {followBusy ? '处理中…' : following ? '已关注' : '+ 关注'}
                </button>
              )}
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

              <div className="cm-post-actions">
                {!isCommentDetail && (
                  <button
                    type="button"
                    className={`cm-like-btn${postLiked ? ' active' : ''}`}
                    disabled={postLikeBusy}
                    aria-pressed={postLiked}
                    onClick={() => void togglePostLike()}
                  >
                    <LikeOutlined /> {postLikeCount > 0 ? formatCommunityCount(postLikeCount) : '点赞'}
                  </button>
                )}
                <button
                  type="button"
                  className="cm-action-btn"
                  onClick={() => commentsSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })}
                >
                  <MessageOutlined /> {commentTotal > 0 ? `${formatCommunityCount(commentTotal)} 评论` : '评论'}
                </button>
              </div>

              <div className="pl-detail-meta-row">
                {post.time > 0 && <time>{formatRelativeTime(post.time)}</time>}
                {post.replyCount > 0 && (
                  <span className="pl-detail-stats">
                    <span><MessageOutlined /> {formatCommunityCount(post.replyCount)} 回复</span>
                  </span>
                )}
              </div>
            </div>
          </article>

          <section className="pl-comments cm-comments" aria-label="评论" ref={commentsSectionRef}>
            <div className="pl-comments-head">
              <h2 className="pl-comments-title">
                全部评论{commentTotal > 0 ? ` ${formatCommunityCount(commentTotal)}` : ''}
              </h2>
            </div>

            {!comments || comments.items.length === 0 ? (
              <p className="pl-comments-empty">暂无评论</p>
            ) : (
              <div className="pl-comment-list">
                {comments.items.map((comment) => renderComment(comment))}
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

            {!isCommentDetail && (
              <form className="cm-comment-composer" onSubmit={submitComment}>
                <textarea
                  className="cm-comment-input"
                  value={commentText}
                  onChange={(event) => setCommentText(event.target.value)}
                  placeholder="说点什么…"
                  aria-label="发表评论"
                  rows={3}
                />
                {commentError && <p className="cm-form-error">{commentError}</p>}
                <div className="cm-form-actions">
                  <span className="cm-comment-tip">友善交流，理性讨论</span>
                  <button
                    type="submit"
                    className="cm-form-submit"
                    disabled={commentBusy || !commentText.trim()}
                  >
                    {commentBusy ? '发布中…' : '发布'}
                  </button>
                </div>
              </form>
            )}
          </section>
        </>
      ) : null}
    </div>
  );
}
