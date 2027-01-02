import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeftOutlined, ReloadOutlined } from '@ant-design/icons';
import ErrorRetry from '@/components/ErrorRetry';
import InlineLoading from '@/components/InlineLoading';
import NameAvatar from '@/components/NameAvatar';
import SafeImage from '@/components/SafeImage';
import * as api from '@/services/api';
import { humanizeError } from '@/utils/toast';
import { formatCountText } from '@/utils/searchTypes';
import {
  formatProfileReadSummary,
  profileStatCells,
  profileStatText,
} from '@/utils/userProfile';
import {
  AUTHOR_PAGE_SIZE,
  mergeAuthorBooksPage,
  normalizeAuthorProfilePage,
} from '@/utils/v75r3';
import type { AuthorBook, UserProfile } from '@/types';

function authorBookHref(book: AuthorBook): string {
  const id = encodeURIComponent(book.id || '');
  return book.audio ? `/reader/${id}?listen=1` : `/book/${id}`;
}

function authorBookMetaParts(book: AuthorBook): string[] {
  const parts: string[] = [];
  if (book.category) parts.push(book.category);
  if (typeof book.score === 'number' && book.score > 0) parts.push(`评分 ${book.score.toFixed(1)}`);
  if (book.status) parts.push(book.status);
  if (book.readCntText) parts.push(book.readCntText);
  else if (book.readCount) parts.push(`${formatCountText(book.readCount)}在读`);
  if (book.listenCount) parts.push(`${formatCountText(book.listenCount)}人在听`);
  if (book.wordCount) parts.push(`${formatCountText(book.wordCount)}字`);
  return parts;
}

/** 作者主页：/author/:userId，authorProfile RPC + 作品分页 */
export default function AuthorProfile() {
  const { userId: routeUserId } = useParams<{ userId?: string }>();
  const nav = useNavigate();
  const location = useLocation();
  const targetId = String(routeUserId || '').trim();

  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [books, setBooks] = useState<AuthorBook[]>([]);
  const [total, setTotal] = useState<number | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [moreLoading, setMoreLoading] = useState(false);
  const [moreError, setMoreError] = useState('');

  const seqRef = useRef(0);
  const booksRef = useRef<AuthorBook[]>([]);
  const offsetRef = useRef(0);
  const hasMoreRef = useRef(false);
  const loadingRef = useRef(false);
  const moreLoadingRef = useRef(false);
  const loadedIdRef = useRef('');

  const loadFirst = useCallback(async (authorId: string) => {
    const seq = ++seqRef.current;
    loadedIdRef.current = authorId;
    booksRef.current = [];
    offsetRef.current = 0;
    hasMoreRef.current = false;
    loadingRef.current = true;
    moreLoadingRef.current = false;
    setProfile(null);
    setBooks([]);
    setTotal(null);
    setHasMore(false);
    setError('');
    setMoreError('');
    setMoreLoading(false);
    setLoading(true);
    if (!authorId) {
      setLoading(false);
      loadingRef.current = false;
      setError('缺少作者 ID');
      return;
    }
    try {
      const raw = await api.authorProfile({ userId: authorId, offset: 0, count: AUTHOR_PAGE_SIZE });
      if (seq !== seqRef.current) return;
      const page = normalizeAuthorProfilePage(raw);
      const firstBooks = page.books;
      const nextHasMore = page.hasMore && page.nextOffset > 0 && firstBooks.length > 0;
      booksRef.current = firstBooks;
      offsetRef.current = page.nextOffset > 0 ? page.nextOffset : firstBooks.length;
      hasMoreRef.current = nextHasMore;
      setProfile(page.profile);
      setBooks(firstBooks);
      setTotal(page.total);
      setHasMore(nextHasMore);
    } catch (err) {
      if (seq === seqRef.current) setError(humanizeError(err, '加载作者主页失败'));
    } finally {
      if (seq === seqRef.current) {
        setLoading(false);
        loadingRef.current = false;
      }
    }
  }, []);

  useEffect(() => {
    void loadFirst(targetId);
    return () => {
      seqRef.current += 1;
    };
  }, [loadFirst, targetId]);

  const loadMore = useCallback(async () => {
    if (loadingRef.current || moreLoadingRef.current || !hasMoreRef.current) return;
    const authorId = loadedIdRef.current;
    if (!authorId) return;
    const requestOffset = offsetRef.current;
    const seq = ++seqRef.current;
    moreLoadingRef.current = true;
    setMoreLoading(true);
    setMoreError('');
    try {
      const raw = await api.authorProfile({ userId: authorId, offset: requestOffset, count: AUTHOR_PAGE_SIZE });
      if (seq !== seqRef.current) return;
      const merged = mergeAuthorBooksPage(booksRef.current, raw, requestOffset);
      booksRef.current = merged.books;
      offsetRef.current = merged.nextOffset > requestOffset ? merged.nextOffset : requestOffset;
      hasMoreRef.current = merged.hasMore;
      setBooks(merged.books);
      setHasMore(merged.hasMore);
      if (merged.total !== null) setTotal(merged.total);
      if (merged.profile && !profile) setProfile(merged.profile);
    } catch (err) {
      if (seq === seqRef.current) setMoreError(humanizeError(err, '加载更多作品失败'));
    } finally {
      if (seq === seqRef.current) {
        setMoreLoading(false);
        moreLoadingRef.current = false;
      }
    }
  }, [profile]);

  const statCells = useMemo(() => profileStatCells(profile), [profile]);
  const readSummary = useMemo(() => formatProfileReadSummary(profile), [profile]);
  const signature = profile?.signature || profile?.authorDesc || '';
  const nickname = profile?.nickname || '作者主页';

  const goBack = () => {
    if ((location.key && location.key !== 'default') || window.history.length > 1) nav(-1);
    else nav('/');
  };

  const worksCount = total ?? books.length;

  return (
    <div className="discover-page author-page">
      <div className="profile-topbar">
        <button type="button" className="detail-back profile-back" onClick={goBack}>
          <ArrowLeftOutlined /> 返回
        </button>
        <button
          type="button"
          className="mp-refresh-btn profile-refresh"
          onClick={() => void loadFirst(targetId)}
          disabled={loading}
          aria-label="刷新"
          title="刷新"
        >
          <ReloadOutlined spin={loading} />
        </button>
      </div>

      <section className="profile-header author-header" aria-label="作者资料">
        <div className="profile-header-main">
          <NameAvatar
            name={nickname}
            src={profile?.avatar}
            size={78}
            className="profile-avatar"
          />
          <div className="profile-identity">
            <div className="profile-name-row">
              <h1 className="profile-name author-name">{nickname}</h1>
              {profile?.isVip && <span className="vip-badge">VIP</span>}
              {profile?.isAuthor && <span className="profile-badge author">作者</span>}
              {profile?.isOfficialCert && <span className="profile-badge official">官方认证</span>}
            </div>
            {targetId && <span className="profile-uid">ID {targetId}</span>}
            {signature && <p className="profile-signature author-signature">{signature}</p>}
            {readSummary && <p className="profile-read-summary">{readSummary}</p>}
            <div className="author-header-actions">
              {targetId && (
                <button
                  type="button"
                  className="me-btn author-user-link"
                  onClick={() => nav(`/user/${encodeURIComponent(targetId)}`)}
                >
                  查看用户主页
                </button>
              )}
            </div>
          </div>
        </div>
        {(statCells.length > 0 || worksCount > 0) && (
          <div className="profile-stats" aria-label="作者数据">
            {statCells.map((cell) => (
              <div className="profile-stat" key={cell.key}>
                <strong className="profile-stat-value">{profileStatText(cell.value)}</strong>
                <span className="profile-stat-label">{cell.label}</span>
              </div>
            ))}
            <div className="profile-stat">
              <strong className="profile-stat-value">{profileStatText(worksCount)}</strong>
              <span className="profile-stat-label">作品</span>
            </div>
          </div>
        )}
      </section>

      <section className="author-works" aria-label="作者作品">
        <h2 className="search-group-title author-works-title">
          全部作品
          {worksCount > 0 && <span className="search-group-count">{worksCount}</span>}
        </h2>

        {loading ? (
          <div className="profile-panel-loading">
            <InlineLoading text="正在加载作者主页" />
          </div>
        ) : error ? (
          <ErrorRetry message={error} onRetry={() => void loadFirst(targetId)} />
        ) : books.length === 0 ? (
          <div className="empty-state profile-empty author-empty">
            <p>暂无作品</p>
            <p className="empty-sub">这位作者还没有公开作品</p>
          </div>
        ) : (
          <>
            <div className="author-works-grid">
              {books.map((book) => {
                const metaParts = authorBookMetaParts(book);
                return (
                  <button
                    type="button"
                    className="author-work-card"
                    key={book.id || book.title}
                    onClick={() => nav(authorBookHref(book))}
                    title={book.title}
                    data-book-id={book.id}
                  >
                    <span className="author-work-cover">
                      <SafeImage
                        src={book.cover || ''}
                        alt={book.title}
                        fallback={<span className="profile-book-fallback">{String(book.title || '书').slice(0, 1)}</span>}
                      />
                    </span>
                    <span className="author-work-copy">
                      <span className="author-work-title">{book.title || '未命名作品'}</span>
                      {book.author && <span className="author-work-author">{book.author}</span>}
                      {book.description && <span className="author-work-desc">{book.description}</span>}
                      {metaParts.length > 0 && (
                        <span className="author-work-meta">{metaParts.join(' · ')}</span>
                      )}
                      {book.latestChapter && (
                        <span className="author-work-latest">最新：{book.latestChapter}</span>
                      )}
                      {book.tags && <span className="author-work-tags">{book.tags}</span>}
                    </span>
                  </button>
                );
              })}
            </div>
            <div className="reviews-footer">
              {moreError && <ErrorRetry compact message={moreError} onRetry={() => void loadMore()} />}
              {moreLoading ? (
                <InlineLoading inline text="正在加载更多作品" />
              ) : hasMore ? (
                <button type="button" className="discover-more-btn" onClick={() => void loadMore()}>
                  加载更多
                </button>
              ) : (
                <span className="discover-end">
                  没有更多了{total !== null && total > 0 ? ` · 共 ${total} 部` : ''}
                </span>
              )}
            </div>
          </>
        )}
      </section>
    </div>
  );
}
