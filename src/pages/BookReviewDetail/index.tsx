import { useCallback, useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeftOutlined, LikeOutlined, MessageOutlined } from '@ant-design/icons';
import ErrorRetry from '@/components/ErrorRetry';
import InlineLoading from '@/components/InlineLoading';
import NameAvatar from '@/components/NameAvatar';
import ReviewCard from '@/components/ReviewCard';
import * as api from '@/services/api';
import { humanizeError, toastError } from '@/utils/toast';
import { formatReviewTime } from '@/utils/reviewFormat';
import {
  applyOptimisticReviewLike,
  applyReviewLikeResult,
  mergeReviewReplyPage,
  replyAuthorId,
  replyAuthorName,
  replyTargetText,
  userProfilePath,
} from '@/utils/reviewInteractions';
import type { BookReview, BookReviewReply } from '@/types';

const REPLY_PAGE_SIZE = 20;
const FALLBACK_SCAN_PAGES = 3;

/** 书评详情页：完整书评 + 点赞 + 评论区回复列表（分页） */
export default function BookReviewDetail() {
  const { bookId = '', reviewId = '' } = useParams<{ bookId: string; reviewId: string }>();
  const nav = useNavigate();
  const location = useLocation();
  const stateReview = (location.state as { review?: BookReview } | null)?.review;

  const [review, setReview] = useState<BookReview | null>(
    stateReview && stateReview.id === reviewId ? { ...stateReview, bookId: stateReview.bookId || bookId } : null,
  );
  const [reviewLoading, setReviewLoading] = useState(!review);
  const [reviewError, setReviewError] = useState('');
  const [likePending, setLikePending] = useState(false);
  const likePendingRef = useRef(false);

  const [replies, setReplies] = useState<BookReviewReply[]>([]);
  const [replyHasMore, setReplyHasMore] = useState(false);
  const [replyTotal, setReplyTotal] = useState<number | null>(null);
  const [replyLoading, setReplyLoading] = useState(true);
  const [replyError, setReplyError] = useState('');
  const [replyMoreLoading, setReplyMoreLoading] = useState(false);
  const [replyMoreError, setReplyMoreError] = useState('');

  const repliesRef = useRef<BookReviewReply[]>([]);
  const replyCursorRef = useRef('');
  const replySeqRef = useRef(0);
  const reviewSeqRef = useRef(0);

  // 直接打开详情链接（没有列表 state）时，回查书评列表定位该条书评
  useEffect(() => {
    if (!bookId || !reviewId) {
      setReviewLoading(false);
      setReviewError('书评不存在');
      return;
    }
    if (stateReview && stateReview.id === reviewId) {
      setReview({ ...stateReview, bookId: stateReview.bookId || bookId });
      setReviewLoading(false);
      setReviewError('');
      return;
    }
    const seq = ++reviewSeqRef.current;
    let alive = true;
    setReviewLoading(true);
    setReviewError('');
    (async () => {
      try {
        let cursor = '';
        for (let page = 0; page < FALLBACK_SCAN_PAGES; page += 1) {
          const res = await api.bookReviews(bookId, 'all', cursor, 50);
          if (!alive || seq !== reviewSeqRef.current) return;
          const items = Array.isArray(res?.items) ? res.items : [];
          const found = items.find((item) => item.id === reviewId);
          if (found) {
            setReview({ ...found, bookId: found.bookId || bookId });
            return;
          }
          if (!res?.hasMore || !res?.cursor || res.cursor === cursor) break;
          cursor = res.cursor;
        }
        if (alive && seq === reviewSeqRef.current) setReviewError('书评不存在或已被删除');
      } catch (err) {
        if (alive && seq === reviewSeqRef.current) {
          setReviewError(humanizeError(err, '书评加载失败'));
        }
      } finally {
        if (alive && seq === reviewSeqRef.current) setReviewLoading(false);
      }
    })();
    return () => {
      alive = false;
    };
  }, [bookId, reviewId, stateReview]);

  const loadReplies = useCallback(async (targetReviewId: string) => {
    const seq = ++replySeqRef.current;
    repliesRef.current = [];
    replyCursorRef.current = '';
    setReplies([]);
    setReplyHasMore(false);
    setReplyTotal(null);
    setReplyMoreError('');
    setReplyMoreLoading(false);
    if (!targetReviewId) {
      setReplyLoading(false);
      setReplyError('回复列表不可用');
      return;
    }
    setReplyLoading(true);
    setReplyError('');
    try {
      const res = await api.bookReviewReplies(targetReviewId, '', REPLY_PAGE_SIZE, bookId);
      if (seq !== replySeqRef.current) return;
      const merged = mergeReviewReplyPage([], res, '');
      repliesRef.current = merged.items;
      replyCursorRef.current = merged.cursor;
      setReplies(merged.items);
      setReplyHasMore(merged.hasMore);
      setReplyTotal(merged.total ?? (merged.items.length || 0));
    } catch (err) {
      if (seq === replySeqRef.current) setReplyError(humanizeError(err, '评论加载失败'));
    } finally {
      if (seq === replySeqRef.current) setReplyLoading(false);
    }
  }, [bookId]);

  useEffect(() => {
    void loadReplies(reviewId);
    return () => {
      replySeqRef.current += 1;
    };
  }, [reviewId, loadReplies]);

  const loadMoreReplies = useCallback(async () => {
    if (!reviewId || replyMoreLoading || !replyHasMore) return;
    const seq = replySeqRef.current;
    setReplyMoreLoading(true);
    setReplyMoreError('');
    try {
      const res = await api.bookReviewReplies(reviewId, replyCursorRef.current, REPLY_PAGE_SIZE, bookId);
      if (seq !== replySeqRef.current) return;
      const merged = mergeReviewReplyPage(repliesRef.current, res, replyCursorRef.current);
      repliesRef.current = merged.items;
      replyCursorRef.current = merged.cursor;
      setReplies(merged.items);
      setReplyHasMore(merged.hasMore);
      if (merged.total !== null) setReplyTotal(merged.total);
    } catch (err) {
      if (seq === replySeqRef.current) setReplyMoreError(humanizeError(err, '加载更多评论失败'));
    } finally {
      if (seq === replySeqRef.current) setReplyMoreLoading(false);
    }
  }, [reviewId, bookId, replyMoreLoading, replyHasMore]);

  const toggleLike = useCallback(async (target: BookReview) => {
    const bid = target.bookId || bookId;
    if (!bid || !target.id || likePendingRef.current) return;
    const nextLiked = target.liked !== true;
    likePendingRef.current = true;
    setLikePending(true);
    setReview(applyOptimisticReviewLike(target, nextLiked));
    try {
      const res = await api.bookReviewLike(bid, target.id, nextLiked);
      setReview(applyReviewLikeResult(target, res, nextLiked));
    } catch (err) {
      setReview(target);
      toastError(err, '点赞失败，请稍后重试');
    } finally {
      likePendingRef.current = false;
      setLikePending(false);
    }
  }, [bookId]);

  const openUser = (userId: string) => {
    if (!userId) return;
    nav(userProfilePath(userId));
  };

  return (
    <div className="reviews-page review-detail-page">
      <button
        type="button"
        className="detail-back"
        onClick={() => nav(bookId ? `/book/${encodeURIComponent(bookId)}/reviews` : '/')}
      >
        <ArrowLeftOutlined /> 返回书评列表
      </button>

      <header className="review-detail-head">
        <h1 className="reviews-book-title">书评详情</h1>
        {review?.bookTitle && (
          <button
            type="button"
            className="review-detail-book-link"
            onClick={() => nav(`/book/${encodeURIComponent(review.bookId || bookId)}`)}
          >
            《{review.bookTitle}》 ›
          </button>
        )}
      </header>

      {reviewLoading ? (
        <div className="reviews-skeleton" role="status" aria-live="polite">
          <InlineLoading text="正在加载书评" />
          <div className="review-card review-card-skeleton">
            <div className="skeleton-line short" />
            <div className="skeleton-line" />
            <div className="skeleton-line" />
          </div>
        </div>
      ) : reviewError ? (
        <ErrorRetry message={reviewError} onRetry={() => {
          // 清掉缓存 state 重新回查
          setReviewError('');
          setReviewLoading(true);
          const seq = ++reviewSeqRef.current;
          void api.bookReviews(bookId, 'all', '', 50)
            .then((res) => {
              if (seq !== reviewSeqRef.current) return;
              const found = (res?.items || []).find((item) => item.id === reviewId);
              if (found) setReview({ ...found, bookId: found.bookId || bookId });
              else setReviewError('书评不存在或已被删除');
            })
            .catch((err) => {
              if (seq === reviewSeqRef.current) setReviewError(humanizeError(err, '书评加载失败'));
            })
            .finally(() => {
              if (seq === reviewSeqRef.current) setReviewLoading(false);
            });
        }} />
      ) : review ? (
        <section className="review-detail-card" aria-label="书评内容">
          <ReviewCard
            review={review}
            hideOpen
            onLike={(item) => void toggleLike(item)}
            likedPending={likePending}
          />
        </section>
      ) : (
        <div className="empty-state">
          <p>书评不存在或已被删除</p>
        </div>
      )}

      <section className="review-comments" aria-label="评论区">
        <div className="review-comments-head">
          <h2 className="review-comments-title">
            <MessageOutlined /> 评论区
            {replyTotal !== null && replyTotal > 0 && (
              <span className="review-comments-count">{replyTotal}</span>
            )}
          </h2>
        </div>

        {replyLoading ? (
          <div className="review-comments-loading">
            <InlineLoading text="正在加载评论" />
          </div>
        ) : replyError ? (
          <ErrorRetry message={replyError} onRetry={() => void loadReplies(reviewId)} />
        ) : replies.length === 0 ? (
          <div className="empty-state review-comments-empty">
            <p>暂无评论</p>
          </div>
        ) : (
          <>
            <ul className="review-reply-list">
              {replies.map((reply) => {
                const name = replyAuthorName(reply);
                const userId = replyAuthorId(reply);
                const avatar = reply.user?.avatar || '';
                const targetText = replyTargetText(reply);
                const time = formatReviewTime(reply.timestamp);
                const content = String(reply.content || '').trim();
                return (
                  <li key={reply.id} className="review-reply-item">
                    {userId ? (
                      <button
                        type="button"
                        className="review-author-link"
                        onClick={() => openUser(userId)}
                        aria-label={`查看 ${name} 的主页`}
                      >
                        <NameAvatar name={name} src={avatar} size={32} />
                      </button>
                    ) : (
                      <NameAvatar name={name} src={avatar} size={32} />
                    )}
                    <div className="review-reply-body">
                      <div className="review-reply-head">
                        {userId ? (
                          <button
                            type="button"
                            className="review-reply-name review-author-link"
                            onClick={() => openUser(userId)}
                          >
                            {name}
                          </button>
                        ) : (
                          <span className="review-reply-name">{name}</span>
                        )}
                        {targetText && <span className="review-reply-target">{targetText}</span>}
                      </div>
                      {content && <p className="review-reply-content">{content}</p>}
                      <div className="review-reply-meta">
                        {time && <span>{time}</span>}
                        <span className="review-reply-likes">
                          <LikeOutlined /> {typeof reply.likedCount === 'number' ? reply.likedCount : 0}
                        </span>
                      </div>
                    </div>
                  </li>
                );
              })}
            </ul>
            <div className="reviews-footer">
              {replyMoreError && (
                <ErrorRetry compact message={replyMoreError} onRetry={() => void loadMoreReplies()} />
              )}
              {replyMoreLoading ? (
                <InlineLoading inline text="正在加载更多评论" />
              ) : replyHasMore ? (
                <button
                  type="button"
                  className="discover-more-btn"
                  onClick={() => void loadMoreReplies()}
                >
                  加载更多评论
                </button>
              ) : (
                <span className="discover-end">没有更多评论了</span>
              )}
            </div>
          </>
        )}
      </section>
    </div>
  );
}
