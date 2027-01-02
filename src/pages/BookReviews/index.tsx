import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { ArrowLeftOutlined } from '@ant-design/icons';
import ErrorRetry from '@/components/ErrorRetry';
import InlineLoading from '@/components/InlineLoading';
import ReviewCard from '@/components/ReviewCard';
import * as api from '@/services/api';
import { humanizeError, toastError } from '@/utils/toast';
import {
  applyOptimisticReviewLike,
  applyReviewLikeResult,
  replaceReviewById,
  reviewDetailPath,
} from '@/utils/reviewInteractions';
import {
  DEFAULT_REVIEW_SORT,
  REVIEW_PAGE_SIZE,
  calcReviewDist,
  formatReviewCount,
  mergeReviewPage,
  normalizeReviewSummary,
  normalizeReviewSort,
  pickReviewScore,
  reviewCountOf,
  reviewSortTabs,
  type BookReview,
  type BookReviewSort,
  type BookReviewSummary,
} from '@/utils/reviewFormat';
import type { Book } from '@/types';

/** 书评列表页（只读）：评分摘要 + 分布 + 排序 + 分页加载 */
export default function BookReviews() {
  const { id = '' } = useParams<{ id: string }>();
  const nav = useNavigate();

  const [book, setBook] = useState<Book | null>(null);
  const [summary, setSummary] = useState<BookReviewSummary | null>(null);
  const [headerLoading, setHeaderLoading] = useState(true);

  const [sort, setSort] = useState<BookReviewSort>(DEFAULT_REVIEW_SORT);
  const [reviews, setReviews] = useState<BookReview[]>([]);
  const [cursor, setCursor] = useState('');
  const [hasMore, setHasMore] = useState(false);
  const [total, setTotal] = useState<number | null>(null);
  const [initialLoading, setInitialLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState('');
  const [moreError, setMoreError] = useState('');
  const [likePending, setLikePending] = useState<Set<string>>(() => new Set());

  const seqRef = useRef(0);
  const reviewsRef = useRef<BookReview[]>([]);
  const likePendingRef = useRef<Set<string>>(new Set());

  // 顶部书名与评分摘要：两个 RPC 互相独立，任意一个失败都只用另一个降级展示
  useEffect(() => {
    if (!id) {
      setBook(null);
      setSummary(null);
      setHeaderLoading(false);
      return;
    }
    let alive = true;
    setBook(null);
    setSummary(null);
    setHeaderLoading(true);
    void Promise.allSettled([api.bookDetail(id), api.bookReviewSummary(id)]).then(([bookRes, summaryRes]) => {
      if (!alive) return;
      if (bookRes.status === 'fulfilled') setBook(bookRes.value);
      if (summaryRes.status === 'fulfilled') setSummary(normalizeReviewSummary(summaryRes.value));
      setHeaderLoading(false);
    });
    return () => {
      alive = false;
    };
  }, [id]);

  const loadFirst = useCallback(async (targetSort: BookReviewSort) => {
    const seq = ++seqRef.current;
    setInitialLoading(true);
    setError('');
    setMoreError('');
    setLoadingMore(false);
    setReviews([]);
    reviewsRef.current = [];
    setCursor('');
    setHasMore(false);
    setTotal(null);
    if (!id) {
      setInitialLoading(false);
      return;
    }
    try {
      const res = await api.bookReviews(id, targetSort, '', REVIEW_PAGE_SIZE);
      if (seq !== seqRef.current) return;
      const page = mergeReviewPage([], res);
      reviewsRef.current = page.items;
      setReviews(page.items);
      setCursor(page.cursor);
      setHasMore(page.hasMore);
      setTotal(page.total);
    } catch (err) {
      if (seq === seqRef.current) setError(humanizeError(err, '书评加载失败，请稍后重试'));
    } finally {
      if (seq === seqRef.current) setInitialLoading(false);
    }
  }, [id]);

  useEffect(() => {
    void loadFirst(sort);
    return () => {
      // 切换排序/卸载时让旧请求结果失效
      seqRef.current += 1;
    };
  }, [loadFirst, sort]);

  const loadMore = useCallback(async () => {
    if (!id || loadingMore || !hasMore) return;
    const seq = seqRef.current;
    setLoadingMore(true);
    setMoreError('');
    try {
      const res = await api.bookReviews(id, sort, cursor, REVIEW_PAGE_SIZE);
      if (seq !== seqRef.current) return;
      const merged = mergeReviewPage(reviewsRef.current, res);
      reviewsRef.current = merged.items;
      setReviews(merged.items);
      setCursor(merged.cursor);
      setHasMore(merged.hasMore);
      if (merged.total !== null) setTotal(merged.total);
    } catch (err) {
      if (seq === seqRef.current) setMoreError(humanizeError(err, '加载更多失败，请重试'));
    } finally {
      if (seq === seqRef.current) setLoadingMore(false);
    }
  }, [id, sort, cursor, hasMore, loadingMore]);

  const replaceReview = useCallback((next: BookReview) => {
    const nextList = replaceReviewById(reviewsRef.current, next);
    reviewsRef.current = nextList;
    setReviews(nextList);
  }, []);

  const toggleLike = useCallback(async (review: BookReview) => {
    const bookId = review.bookId || id;
    if (!bookId || !review.id || likePendingRef.current.has(review.id)) return;
    const nextLiked = review.liked !== true;
    likePendingRef.current.add(review.id);
    setLikePending(new Set(likePendingRef.current));
    replaceReview(applyOptimisticReviewLike(review, nextLiked));
    try {
      const res = await api.bookReviewLike(bookId, review.id, nextLiked);
      replaceReview(applyReviewLikeResult(review, res, nextLiked));
    } catch (err) {
      replaceReview(review);
      toastError(err, '点赞失败，请稍后重试');
    } finally {
      likePendingRef.current.delete(review.id);
      setLikePending(new Set(likePendingRef.current));
    }
  }, [id, replaceReview]);

  const openReview = useCallback((review: BookReview) => {
    const bookId = review.bookId || id;
    if (!bookId || !review.id) return;
    nav(reviewDetailPath(bookId, review.id), { state: { review: { ...review, bookId } } });
  }, [id, nav]);

  const score = pickReviewScore(book?.score, summary);
  const count = reviewCountOf(summary) ?? (typeof book?.scoreCount === 'number' ? book.scoreCount : null);
  const countText = formatReviewCount(count);
  const distRows = calcReviewDist(summary?.dist, summary?.distAvailable);
  const sortTabs = reviewSortTabs(summary);
  const distNote = typeof summary?.distNote === 'string' ? summary.distNote.trim() : '';
  const title = headerLoading ? '书评' : (book?.title || '书评');

  return (
    <div className="reviews-page">
      <button
        type="button"
        className="detail-back"
        onClick={() => nav(id ? `/book/${encodeURIComponent(id)}` : '/')}
      >
        <ArrowLeftOutlined /> 返回书籍
      </button>

      <header className="reviews-book-head">
        <div className="reviews-book-copy">
          <h1 className="reviews-book-title">{title}</h1>
          {book?.author && <p className="reviews-book-author">{book.author}</p>}
        </div>
        {(score || countText) && (
          <div className="reviews-score-box">
            {score && <span className="reviews-score-value">{score}</span>}
            {countText && <span className="reviews-score-count">{countText}</span>}
          </div>
        )}
      </header>

      {!distRows && distNote && (
        <p className="reviews-dist-note" data-dist-available={summary?.distAvailable === true ? 'true' : 'false'}>
          {distNote}
        </p>
      )}

      {distRows && (
        <section className="reviews-dist" aria-label="评分分布">
          {distRows.map((row) => (
            <div className="reviews-dist-row" key={row.star}>
              <span className="reviews-dist-star">{row.star} 星</span>
              <span className="reviews-dist-bar">
                <i style={{ width: `${row.percent}%` }} />
              </span>
              <span className="reviews-dist-percent">{row.percent}%</span>
            </div>
          ))}
        </section>
      )}

      <div className="category-tabs reviews-sort-tabs" role="tablist" aria-label="书评排序">
        {sortTabs.map((tab) => {
          const active = normalizeReviewSort(sort) === tab.key;
          return (
            <button
              key={tab.key}
              type="button"
              role="tab"
              data-review-sort={tab.key}
              aria-selected={active}
              className={`category-tab${active ? ' active' : ''}`}
              onClick={() => {
                if (sort !== tab.key) setSort(tab.key);
              }}
            >
              {tab.label}
            </button>
          );
        })}
      </div>

      {initialLoading ? (
        <div className="reviews-skeleton" role="status" aria-live="polite">
          <InlineLoading text="正在加载书评" />
          {Array.from({ length: 3 }, (_, index) => (
            <div className="review-card review-card-skeleton" key={index}>
              <div className="skeleton-line short" />
              <div className="skeleton-line" />
              <div className="skeleton-line" />
            </div>
          ))}
        </div>
      ) : error ? (
        <ErrorRetry message={error} onRetry={() => void loadFirst(sort)} />
      ) : reviews.length === 0 ? (
        <div className="empty-state">
          <p>暂无书评</p>
          <p className="empty-sub">
            {sort === 'all' ? '这本书还没有读者留下书评' : '当前排序下暂无书评，可切换「全部」查看'}
          </p>
        </div>
      ) : (
        <>
          <div className="reviews-list">
            {reviews.map((review) => (
              <ReviewCard
                key={review.id}
                review={review}
                onLike={(item) => void toggleLike(item)}
                likedPending={likePending.has(review.id)}
                onOpen={openReview}
              />
            ))}
          </div>
          <div className="reviews-footer">
            {moreError ? (
              <ErrorRetry compact message={moreError} onRetry={() => void loadMore()} />
            ) : loadingMore ? (
              <InlineLoading inline text="正在加载更多书评" />
            ) : hasMore ? (
              <button
                type="button"
                className="discover-more-btn"
                onClick={() => void loadMore()}
              >
                加载更多
              </button>
            ) : (
              <span className="discover-end">
                没有更多了{total !== null && total > 0 ? ` · 共 ${total} 条` : ''}
              </span>
            )}
          </div>
        </>
      )}
    </div>
  );
}
