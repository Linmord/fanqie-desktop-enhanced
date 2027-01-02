import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeftOutlined, ReloadOutlined, StarFilled } from '@ant-design/icons';
import { App as AntApp } from 'antd';
import ErrorRetry from '@/components/ErrorRetry';
import InlineLoading from '@/components/InlineLoading';
import NameAvatar from '@/components/NameAvatar';
import ProfileContentCard from '@/components/ProfileContentCard';
import ReviewCard from '@/components/ReviewCard';
import SafeImage from '@/components/SafeImage';
import * as api from '@/services/api';
import { useAccount } from '@/stores/account';
import { humanizeError, toastError } from '@/utils/toast';
import {
  applyOptimisticReviewLike,
  applyReviewLikeResult,
  replaceReviewById,
  reviewDetailPath,
} from '@/utils/reviewInteractions';
import {
  PROFILE_REVIEWS_PAGE_SIZE,
  PROFILE_SHELF_PAGE_SIZE,
  PROFILE_TABS,
  formatProfileReadSummary,
  mergeUserBookshelfPage,
  mergeUserReviewsPage,
  normalizeUserBookshelf,
  normalizeUserProfile,
  normalizeUserReviews,
  profileStatCells,
  profileStatText,
  type ProfileTabKey,
} from '@/utils/userProfile';
import {
  PROFILE_CONTENT_PAGE_SIZE,
  authorProfilePath,
  filterProfileContentBySubTab,
  mergeProfileContentPage,
  normalizeUserProfileTabPage,
  type NormalizedProfileSubTab,
} from '@/utils/v75r3';
import type {
  BookReview,
  ProfileContentItem,
  UserBookshelfItem,
  UserProfile,
  UserProfileTabMeta,
} from '@/types';

type ContentTabKey = 'creation' | 'discussion' | 'author';
type ActiveProfileTab = ProfileTabKey | ContentTabKey;

function contentTabType(key: ContentTabKey): number {
  return key === 'creation' ? 17 : key === 'discussion' ? 19 : 2;
}

/** 用户主页：本人 / 他人通用，首屏只并发 userProfile + userBookshelf 两个请求 */
export default function UserProfilePage() {
  const { userId: routeUserId } = useParams<{ userId?: string }>();
  const nav = useNavigate();
  const location = useLocation();
  const { message } = AntApp.useApp();
  const { user: accountUser, ready: accountReady, openLogin } = useAccount();

  const routeId = String(routeUserId || '').trim();
  const targetId = routeId && routeId !== 'self' && routeId !== 'me' ? routeId : '';

  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [profileLoading, setProfileLoading] = useState(true);
  const [profileError, setProfileError] = useState('');
  const [activeTab, setActiveTab] = useState<ActiveProfileTab>('shelf');

  const [shelfItems, setShelfItems] = useState<UserBookshelfItem[]>([]);
  const [shelfFilters, setShelfFilters] = useState<{ name: string; count: number }[]>([]);
  const [shelfSelected, setShelfSelected] = useState('');
  const [shelfHasMore, setShelfHasMore] = useState(false);
  const [shelfTotal, setShelfTotal] = useState(0);
  const [shelfAllTotal, setShelfAllTotal] = useState(0);
  const [shelfReason, setShelfReason] = useState('');
  const [shelfLoading, setShelfLoading] = useState(true);
  const [shelfError, setShelfError] = useState('');
  const [shelfMoreLoading, setShelfMoreLoading] = useState(false);
  const [shelfMoreError, setShelfMoreError] = useState('');

  const [reviews, setReviews] = useState<BookReview[]>([]);
  const [reviewsHasMore, setReviewsHasMore] = useState(false);
  const [reviewsTotal, setReviewsTotal] = useState(0);
  const [reviewsLoading, setReviewsLoading] = useState(false);
  const [reviewsLoaded, setReviewsLoaded] = useState(false);
  const [reviewsError, setReviewsError] = useState('');
  const [reviewsMoreLoading, setReviewsMoreLoading] = useState(false);
  const [reviewsMoreError, setReviewsMoreError] = useState('');
  const [likePending, setLikePending] = useState<Set<string>>(() => new Set());

  const [contentItems, setContentItems] = useState<ProfileContentItem[]>([]);
  const [contentLoading, setContentLoading] = useState(false);
  const [contentError, setContentError] = useState('');
  const [contentMoreLoading, setContentMoreLoading] = useState(false);
  const [contentMoreError, setContentMoreError] = useState('');
  const [contentHasMore, setContentHasMore] = useState(false);
  const [contentTotal, setContentTotal] = useState<number | null>(null);
  const [contentSubTabs, setContentSubTabs] = useState<NormalizedProfileSubTab[]>([]);
  const [contentMeta, setContentMeta] = useState<UserProfileTabMeta[]>([]);
  const [activeSubTab, setActiveSubTab] = useState<NormalizedProfileSubTab | null>(null);

  const seqRef = useRef(0);
  const shelfSeqRef = useRef(0);
  const reviewsSeqRef = useRef(0);
  const contentSeqRef = useRef(0);
  const contentItemsRef = useRef<ProfileContentItem[]>([]);
  const contentCursorRef = useRef('');
  const contentTabRef = useRef<ContentTabKey | ''>('');
  const contentLoadedTagRef = useRef<ContentTabKey | ''>('');
  const shelfRef = useRef<UserBookshelfItem[]>([]);
  const shelfCursorRef = useRef('');
  const shelfSelectedRef = useRef('');
  const reviewsRef = useRef<BookReview[]>([]);
  const reviewsCursorRef = useRef('');
  const likePendingRef = useRef<Set<string>>(new Set());

  // 首屏：最多并发 2 个请求（资料 + 书架），互不阻塞
  const loadInitial = useCallback(async () => {
    const seq = ++seqRef.current;
    setProfileLoading(true);
    setProfileError('');
    setShelfLoading(true);
    setShelfError('');
    setShelfMoreError('');
    setShelfSelected('');
    shelfSelectedRef.current = '';
    shelfRef.current = [];
    shelfCursorRef.current = '';
    setShelfItems([]);
    setShelfFilters([]);
    setShelfHasMore(false);
    setShelfTotal(0);
    setShelfAllTotal(0);
    setShelfReason('');
    try {
      const [profileRes, shelfRes] = await Promise.allSettled([
        api.userProfile(targetId),
        api.userBookshelf(targetId, '', PROFILE_SHELF_PAGE_SIZE, ''),
      ]);
      if (seq !== seqRef.current) return;
      if (profileRes.status === 'fulfilled') {
        const normalized = normalizeUserProfile(profileRes.value);
        setProfile(normalized);
        if (!normalized) setProfileError('用户资料暂不可用');
      } else {
        setProfileError(humanizeError(profileRes.reason, '加载用户资料失败'));
      }
      setProfileLoading(false);
      if (shelfRes.status === 'fulfilled') {
        const normalized = normalizeUserBookshelf(shelfRes.value);
        shelfRef.current = normalized.items;
        shelfCursorRef.current = normalized.cursor;
        setShelfItems(normalized.items);
        setShelfFilters(normalized.filters);
        setShelfHasMore(normalized.hasMore);
        setShelfTotal(normalized.total);
        setShelfAllTotal(normalized.total);
        setShelfReason(normalized.reason || '');
      } else {
        setShelfError(humanizeError(shelfRes.reason, '加载书架失败'));
      }
      setShelfLoading(false);
    } catch (err) {
      if (seq !== seqRef.current) return;
      setProfileError(humanizeError(err, '加载用户资料失败'));
      setShelfError(humanizeError(err, '加载书架失败'));
      setProfileLoading(false);
      setShelfLoading(false);
    }
  }, [targetId]);

  useEffect(() => {
    setProfile(null);
    setReviews([]);
    setReviewsLoaded(false);
    setReviewsHasMore(false);
    setReviewsTotal(0);
    contentLoadedTagRef.current = '';
    contentTabRef.current = '';
    contentItemsRef.current = [];
    contentCursorRef.current = '';
    setContentItems([]);
    setContentSubTabs([]);
    setContentMeta([]);
    setActiveSubTab(null);
    setContentHasMore(false);
    setContentTotal(null);
    setContentError('');
    setContentMoreError('');
    setContentLoading(false);
    setContentMoreLoading(false);
    setActiveTab('shelf');
    void loadInitial();
    return () => {
      seqRef.current += 1;
      shelfSeqRef.current += 1;
      reviewsSeqRef.current += 1;
      contentSeqRef.current += 1;
    };
  }, [loadInitial]);

  // 创作 / 讨论 / 作者有话说：首次切到对应 tab 才懒加载真实数据
  const loadContent = useCallback(async (tab: ContentTabKey) => {
    const seq = ++contentSeqRef.current;
    contentLoadedTagRef.current = tab;
    contentTabRef.current = tab;
    contentItemsRef.current = [];
    contentCursorRef.current = '';
    setContentItems([]);
    setContentSubTabs([]);
    setActiveSubTab(null);
    setContentHasMore(false);
    setContentTotal(null);
    setContentMoreError('');
    setContentMoreLoading(false);
    setContentError('');
    setContentLoading(true);
    try {
      const raw = await api.userProfileTab({
        userId: targetId,
        tab,
        cursor: '',
        count: PROFILE_CONTENT_PAGE_SIZE,
      });
      if (seq !== contentSeqRef.current) return;
      const page = normalizeUserProfileTabPage(raw, tab);
      contentItemsRef.current = page.items;
      contentCursorRef.current = page.cursor;
      setContentItems(page.items);
      setContentHasMore(page.hasMore && page.cursor !== '');
      setContentTotal(page.total);
      setContentSubTabs(page.subTabs);
      if (page.tabs.length > 0) setContentMeta(page.tabs);
    } catch (err) {
      if (seq === contentSeqRef.current) setContentError(humanizeError(err, '加载内容失败'));
    } finally {
      if (seq === contentSeqRef.current) setContentLoading(false);
    }
  }, [targetId]);

  const loadMoreContent = useCallback(async () => {
    const tab = contentTabRef.current;
    const requestCursor = contentCursorRef.current;
    if (!tab || contentLoading || contentMoreLoading || !contentHasMore || !requestCursor) return;
    const seq = ++contentSeqRef.current;
    setContentMoreLoading(true);
    setContentMoreError('');
    try {
      const raw = await api.userProfileTab({
        userId: targetId,
        tab,
        cursor: requestCursor,
        count: PROFILE_CONTENT_PAGE_SIZE,
      });
      if (seq !== contentSeqRef.current) return;
      const merged = mergeProfileContentPage(contentItemsRef.current, raw, requestCursor, tab);
      contentItemsRef.current = merged.items;
      contentCursorRef.current = merged.cursor;
      setContentItems(merged.items);
      setContentHasMore(merged.hasMore && merged.cursor !== '' && merged.cursor !== requestCursor);
      if (merged.total !== null) setContentTotal(merged.total);
    } catch (err) {
      if (seq === contentSeqRef.current) setContentMoreError(humanizeError(err, '加载更多失败'));
    } finally {
      if (seq === contentSeqRef.current) setContentMoreLoading(false);
    }
  }, [contentHasMore, contentLoading, contentMoreLoading, targetId]);

  useEffect(() => {
    if (activeTab !== 'creation' && activeTab !== 'discussion' && activeTab !== 'author') return;
    if (contentLoadedTagRef.current === activeTab) return;
    void loadContent(activeTab);
  }, [activeTab, loadContent]);

  useEffect(() => () => {
    contentSeqRef.current += 1;
  }, []);

  // 切换书架分类 chip：单独拉一次该分类的书架
  const selectShelfFilter = useCallback(async (tabName: string) => {
    if (tabName === shelfSelectedRef.current) return;
    shelfSelectedRef.current = tabName;
    setShelfSelected(tabName);
    const seq = ++shelfSeqRef.current;
    setShelfLoading(true);
    setShelfError('');
    setShelfMoreError('');
    setShelfMoreLoading(false);
    shelfRef.current = [];
    shelfCursorRef.current = '';
    setShelfItems([]);
    setShelfHasMore(false);
    try {
      const res = normalizeUserBookshelf(
        await api.userBookshelf(targetId, '', PROFILE_SHELF_PAGE_SIZE, tabName),
      );
      if (seq !== shelfSeqRef.current) return;
      shelfRef.current = res.items;
      shelfCursorRef.current = res.cursor;
      setShelfItems(res.items);
      if (res.filters.length > 0) setShelfFilters(res.filters);
      setShelfHasMore(res.hasMore);
      setShelfTotal(res.total);
      setShelfReason(res.reason || '');
    } catch (err) {
      if (seq === shelfSeqRef.current) setShelfError(humanizeError(err, '加载书架失败'));
    } finally {
      if (seq === shelfSeqRef.current) setShelfLoading(false);
    }
  }, [targetId]);

  const loadMoreShelf = useCallback(async () => {
    if (shelfLoading || shelfMoreLoading || !shelfHasMore || !shelfCursorRef.current) return;
    const seq = shelfSeqRef.current;
    setShelfMoreLoading(true);
    setShelfMoreError('');
    try {
      const res = normalizeUserBookshelf(
        await api.userBookshelf(targetId, shelfCursorRef.current, PROFILE_SHELF_PAGE_SIZE, shelfSelectedRef.current),
      );
      if (seq !== shelfSeqRef.current) return;
      const merged = mergeUserBookshelfPage(shelfRef.current, res);
      shelfRef.current = merged.items;
      shelfCursorRef.current = merged.cursor;
      setShelfItems(merged.items);
      setShelfHasMore(merged.hasMore && merged.cursor !== '');
      setShelfTotal(merged.total);
    } catch (err) {
      if (seq === shelfSeqRef.current) setShelfMoreError(humanizeError(err, '加载更多失败'));
    } finally {
      if (seq === shelfSeqRef.current) setShelfMoreLoading(false);
    }
  }, [targetId, shelfLoading, shelfMoreLoading, shelfHasMore]);

  // 点评 tab：首次切到才加载
  const loadReviews = useCallback(async () => {
    const seq = ++reviewsSeqRef.current;
    reviewsRef.current = [];
    reviewsCursorRef.current = '';
    setReviews([]);
    setReviewsHasMore(false);
    setReviewsTotal(0);
    setReviewsMoreError('');
    setReviewsLoading(true);
    setReviewsError('');
    try {
      const res = normalizeUserReviews(await api.userReviews(targetId, '', PROFILE_REVIEWS_PAGE_SIZE));
      if (seq !== reviewsSeqRef.current) return;
      reviewsRef.current = res.items;
      reviewsCursorRef.current = res.cursor || '';
      setReviews(res.items);
      setReviewsHasMore(res.hasMore === true && !!res.cursor);
      setReviewsTotal(res.total ?? res.items.length);
      setReviewsLoaded(true);
    } catch (err) {
      if (seq === reviewsSeqRef.current) setReviewsError(humanizeError(err, '加载点评失败'));
    } finally {
      if (seq === reviewsSeqRef.current) setReviewsLoading(false);
    }
  }, [targetId]);

  useEffect(() => {
    if (activeTab !== 'reviews' || reviewsLoaded || reviewsLoading) return;
    void loadReviews();
  }, [activeTab, reviewsLoaded, reviewsLoading, loadReviews]);

  const loadMoreReviews = useCallback(async () => {
    if (reviewsLoading || reviewsMoreLoading || !reviewsHasMore || !reviewsCursorRef.current) return;
    const seq = reviewsSeqRef.current;
    setReviewsMoreLoading(true);
    setReviewsMoreError('');
    try {
      const res = normalizeUserReviews(
        await api.userReviews(targetId, reviewsCursorRef.current, PROFILE_REVIEWS_PAGE_SIZE),
      );
      if (seq !== reviewsSeqRef.current) return;
      const merged = mergeUserReviewsPage(reviewsRef.current, res, reviewsCursorRef.current);
      reviewsRef.current = merged.items;
      reviewsCursorRef.current = merged.cursor;
      setReviews(merged.items);
      setReviewsHasMore(merged.hasMore && merged.cursor !== '');
      setReviewsTotal(merged.total);
    } catch (err) {
      if (seq === reviewsSeqRef.current) setReviewsMoreError(humanizeError(err, '加载更多点评失败'));
    } finally {
      if (seq === reviewsSeqRef.current) setReviewsMoreLoading(false);
    }
  }, [targetId, reviewsLoading, reviewsMoreLoading, reviewsHasMore]);

  const replaceReview = useCallback((next: BookReview) => {
    const nextList = replaceReviewById(reviewsRef.current, next);
    reviewsRef.current = nextList;
    setReviews(nextList);
  }, []);

  const toggleReviewLike = useCallback(async (review: BookReview) => {
    const bookId = review.bookId || '';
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
  }, [replaceReview]);

  const openReview = useCallback((review: BookReview) => {
    const bookId = review.bookId || '';
    if (!bookId || !review.id) {
      message.info('暂时无法打开该点评详情');
      return;
    }
    nav(reviewDetailPath(bookId, review.id), { state: { review } });
  }, [message, nav]);

  const goBack = () => {
    if ((location.key && location.key !== 'default') || window.history.length > 1) nav(-1);
    else nav('/');
  };

  const isSelf = profile?.isSelf ?? !targetId;
  const statCells = useMemo(() => profileStatCells(profile), [profile]);
  const readSummary = useMemo(() => formatProfileReadSummary(profile), [profile]);
  const showLogin = isSelf && accountReady && !accountUser && !!profileError && /登录/.test(profileError);

  const shelfChips = useMemo(() => {
    const chips = [{ name: '', label: '全部', count: shelfAllTotal }];
    for (const f of shelfFilters) {
      chips.push({ name: f.name, label: f.name, count: f.count });
    }
    return chips;
  }, [shelfFilters, shelfAllTotal]);

  const showAuthorTab = profile?.isAuthor === true || contentMeta.some((meta) => meta.tabType === 2);
  const authorTabLabel = contentMeta.find((meta) => meta.tabType === 2)?.name?.trim() || '作者有话说';
  const contentTabLabel = (key: ContentTabKey, fallback: string) => {
    const meta = contentMeta.find((item) => item.tabType === contentTabType(key));
    return meta?.name?.trim() || fallback;
  };
  const contentTabCount = (key: ContentTabKey): number | null => {
    const meta = contentMeta.find((item) => item.tabType === contentTabType(key));
    if (typeof meta?.total === 'number') return meta.total;
    if (activeTab === key && contentTotal !== null) return contentTotal;
    return null;
  };
  const visibleContentItems = useMemo(
    () => filterProfileContentBySubTab(contentItems, activeSubTab),
    [contentItems, activeSubTab],
  );
  const contentTabTitle = activeTab === 'creation'
    ? contentTabLabel('creation', '创作')
    : activeTab === 'discussion'
      ? contentTabLabel('discussion', '讨论')
      : contentTabLabel('author', authorTabLabel);

  return (
    <div className="discover-page profile-page">
      <div className="profile-topbar">
        <button type="button" className="detail-back profile-back" onClick={goBack}>
          <ArrowLeftOutlined /> 返回
        </button>
        <button
          type="button"
          className="mp-refresh-btn profile-refresh"
          onClick={() => void loadInitial()}
          disabled={profileLoading}
          aria-label="刷新"
          title="刷新"
        >
          <ReloadOutlined spin={profileLoading} />
        </button>
      </div>

      {profileLoading && !profile ? (
        <div className="profile-skeleton" role="status" aria-live="polite">
          <InlineLoading text="正在加载用户主页" />
          <div className="profile-skeleton-card">
            <div className="skeleton-line short" />
            <div className="skeleton-line" />
            <div className="skeleton-line" />
          </div>
        </div>
      ) : !profile && profileError ? (
        <div className="profile-error-wrap">
          <ErrorRetry message={profileError} onRetry={() => void loadInitial()} />
          {showLogin && (
            <button type="button" className="me-btn primary profile-login-btn" onClick={openLogin}>
              登录番茄账号
            </button>
          )}
        </div>
      ) : !profile ? (
        <div className="empty-state">
          <p>用户不存在或资料暂不可用</p>
        </div>
      ) : (
        <>
          <section className="profile-header" aria-label="用户资料">
            <div className="profile-header-main">
              <NameAvatar
                name={profile.nickname}
                src={profile.avatar}
                size={78}
                className="profile-avatar"
              />
              <div className="profile-identity">
                <div className="profile-name-row">
                  <h1 className="profile-name">{profile.nickname}</h1>
                  {profile.isVip && <span className="vip-badge">VIP</span>}
                  {profile.isAuthor && (profile.userId || targetId ? (
                    <button
                      type="button"
                      className="profile-badge author profile-author-entry"
                      title="查看作者主页"
                      onClick={() => nav(authorProfilePath(profile.userId || targetId))}
                    >
                      作者
                    </button>
                  ) : (
                    <span className="profile-badge author">作者</span>
                  ))}
                  {profile.isOfficialCert && <span className="profile-badge official">官方认证</span>}
                </div>
                {profile.userId && <span className="profile-uid">ID {profile.userId}</span>}
                <p className="profile-signature">
                  {profile.signature || (profile.authorDesc ? profile.authorDesc : '暂未填写个人简介')}
                </p>
                {readSummary && <p className="profile-read-summary">{readSummary}</p>}
              </div>
            </div>
            {statCells.length > 0 && (
              <div className="profile-stats" aria-label="用户数据">
                {statCells.map((cell) => (
                  <div className="profile-stat" key={cell.key}>
                    <strong className="profile-stat-value">{profileStatText(cell.value)}</strong>
                    <span className="profile-stat-label">{cell.label}</span>
                  </div>
                ))}
              </div>
            )}
            {isSelf && (
              <div className="profile-self-actions">
                <button type="button" className="me-btn" onClick={() => nav('/settings')}>
                  账号与设置
                </button>
                <button type="button" className="me-btn" onClick={() => nav('/downloads')}>
                  下载管理
                </button>
                <button type="button" className="me-btn" onClick={() => nav('/messages')}>
                  消息中心
                </button>
              </div>
            )}
          </section>

          <div className="category-tabs profile-tabs" role="tablist" aria-label="用户主页分类">
            {PROFILE_TABS.map((tab) => {
              const active = activeTab === tab.key;
              return (
                <button
                  key={tab.key}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  className={`category-tab${active ? ' active' : ''}`}
                  data-profile-tab={tab.key}
                  onClick={() => setActiveTab(tab.key)}
                >
                  {tab.label}
                  {tab.key === 'shelf' && shelfTotal > 0 && (
                    <span className="tab-count">{shelfTotal}</span>
                  )}
                  {tab.key === 'reviews' && reviewsLoaded && reviewsTotal > 0 && (
                    <span className="tab-count">{reviewsTotal}</span>
                  )}
                  {(tab.key === 'creation' || tab.key === 'discussion')
                    && (contentTabCount(tab.key) ?? 0) > 0 && (
                      <span className="tab-count">{contentTabCount(tab.key)}</span>
                    )}
                </button>
              );
            })}
            {showAuthorTab && (
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === 'author'}
                className={`category-tab${activeTab === 'author' ? ' active' : ''}`}
                data-profile-tab="author"
                onClick={() => setActiveTab('author')}
              >
                {authorTabLabel}
                {(contentTabCount('author') ?? 0) > 0 && (
                  <span className="tab-count">{contentTabCount('author')}</span>
                )}
              </button>
            )}
          </div>

          {activeTab === 'shelf' && (
            <section className="profile-tab-panel profile-shelf-panel" aria-label="TA 的书架">
              {shelfChips.length > 1 && (
                <div className="profile-shelf-chips" role="tablist" aria-label="书架分类">
                  {shelfChips.map((chip) => {
                    const active = shelfSelected === chip.name;
                    return (
                      <button
                        key={chip.name || 'all'}
                        type="button"
                        role="tab"
                        aria-selected={active}
                        className={`profile-chip${active ? ' active' : ''}`}
                        onClick={() => void selectShelfFilter(chip.name)}
                      >
                        {chip.label}
                        {chip.count > 0 && <span className="profile-chip-count">{chip.count}</span>}
                      </button>
                    );
                  })}
                </div>
              )}

              {shelfLoading ? (
                <div className="profile-panel-loading">
                  <InlineLoading text="正在加载书架" />
                </div>
              ) : shelfError ? (
                <ErrorRetry message={shelfError} onRetry={() => void selectShelfFilter(shelfSelected)} />
              ) : shelfItems.length === 0 ? (
                <div className="empty-state profile-empty">
                  <p>{shelfReason || (isSelf ? '书架空空如也' : '对方未公开书架或书架为空')}</p>
                </div>
              ) : (
                <>
                  <div className="profile-book-grid">
                    {shelfItems.map((item) => {
                      const bookId = String(item.bookId || item.id || '');
                      const href = item.type === 'audio'
                        ? `/reader/${encodeURIComponent(bookId)}?listen=1`
                        : `/book/${encodeURIComponent(bookId)}`;
                      return (
                        <button
                          type="button"
                          key={bookId}
                          className="profile-book-card"
                          onClick={() => nav(href)}
                          title={item.title || ''}
                        >
                          <span className="profile-book-cover">
                            <SafeImage
                              src={item.cover || ''}
                              alt=""
                              fallback={<span className="profile-book-fallback">{String(item.title || '书').slice(0, 1)}</span>}
                            />
                          </span>
                          <span className="profile-book-title">{item.title || '未命名书籍'}</span>
                          {item.author && <span className="profile-book-author">{item.author}</span>}
                        </button>
                      );
                    })}
                  </div>
                  <div className="reviews-footer">
                    {shelfMoreError && (
                      <ErrorRetry compact message={shelfMoreError} onRetry={() => void loadMoreShelf()} />
                    )}
                    {shelfMoreLoading ? (
                      <InlineLoading inline text="正在加载更多" />
                    ) : shelfHasMore ? (
                      <button type="button" className="discover-more-btn" onClick={() => void loadMoreShelf()}>
                        加载更多
                      </button>
                    ) : (
                      <span className="discover-end">
                        没有更多了{shelfTotal > 0 ? ` · 共 ${shelfTotal} 本` : ''}
                      </span>
                    )}
                  </div>
                </>
              )}
            </section>
          )}

          {activeTab === 'reviews' && (
            <section className="profile-tab-panel profile-reviews-panel" aria-label="TA 的点评">
              {reviewsLoading ? (
                <div className="profile-panel-loading">
                  <InlineLoading text="正在加载点评" />
                </div>
              ) : reviewsError ? (
                <ErrorRetry message={reviewsError} onRetry={() => void loadReviews()} />
              ) : reviews.length === 0 ? (
                <div className="empty-state profile-empty">
                  <p>暂无点评</p>
                </div>
              ) : (
                <>
                  <div className="reviews-list">
                    {reviews.map((review) => (
                      <div className="profile-review-item" key={review.id}>
                        {review.bookTitle && (
                          <button
                            type="button"
                            className="profile-review-book"
                            onClick={() => review.bookId && nav(`/book/${encodeURIComponent(review.bookId)}`)}
                          >
                            <span className="profile-review-book-title">《{review.bookTitle}》</span>
                            {review.bookAuthor && <span className="profile-review-book-author">{review.bookAuthor}</span>}
                            {typeof review.rating === 'number' && review.rating > 0 && (
                              <span className="profile-review-rating">
                                <StarFilled /> {review.rating}
                              </span>
                            )}
                          </button>
                        )}
                        <ReviewCard
                          review={review}
                          onLike={(item) => void toggleReviewLike(item)}
                          likedPending={likePending.has(review.id)}
                          onOpen={openReview}
                        />
                      </div>
                    ))}
                  </div>
                  <div className="reviews-footer">
                    {reviewsMoreError && (
                      <ErrorRetry compact message={reviewsMoreError} onRetry={() => void loadMoreReviews()} />
                    )}
                    {reviewsMoreLoading ? (
                      <InlineLoading inline text="正在加载更多点评" />
                    ) : reviewsHasMore ? (
                      <button type="button" className="discover-more-btn" onClick={() => void loadMoreReviews()}>
                        加载更多
                      </button>
                    ) : (
                      <span className="discover-end">
                        没有更多了{reviewsTotal > 0 ? ` · 共 ${reviewsTotal} 条` : ''}
                      </span>
                    )}
                  </div>
                </>
              )}
            </section>
          )}

          {(activeTab === 'creation' || activeTab === 'discussion' || activeTab === 'author') && (
            <section
              className={`profile-tab-panel profile-content-panel profile-content-panel-${activeTab}`}
              data-content-tab={activeTab}
              aria-label={contentTabTitle}
            >
              {contentSubTabs.length > 1 && (
                <div className="profile-content-chips" role="tablist" aria-label={`${contentTabTitle}分类`}>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={activeSubTab === null}
                    className={`profile-chip${activeSubTab === null ? ' active' : ''}`}
                    onClick={() => setActiveSubTab(null)}
                  >
                    全部
                  </button>
                  {contentSubTabs.map((sub, index) => {
                    const active = activeSubTab !== null
                      && activeSubTab.name === sub.name
                      && activeSubTab.tabType === sub.tabType;
                    return (
                      <button
                        key={`${sub.name}-${sub.tabType ?? index}`}
                        type="button"
                        role="tab"
                        aria-selected={active}
                        className={`profile-chip${active ? ' active' : ''}`}
                        data-sub-tab={sub.name}
                        onClick={() => setActiveSubTab(active ? null : sub)}
                      >
                        {sub.name}
                        {(sub.total ?? 0) > 0 && <span className="profile-chip-count">{sub.total}</span>}
                      </button>
                    );
                  })}
                </div>
              )}

              {contentLoading ? (
                <div className="profile-panel-loading">
                  <InlineLoading text={`正在加载${contentTabTitle}`} />
                </div>
              ) : contentError ? (
                <ErrorRetry message={contentError} onRetry={() => void loadContent(activeTab)} />
              ) : visibleContentItems.length === 0 ? (
                <div className="empty-state profile-empty" data-empty-content={activeTab}>
                  <p>暂无内容</p>
                  <p className="empty-sub">TA 还没有发布{contentTabTitle}</p>
                </div>
              ) : (
                <>
                  <div className="profile-content-list">
                    {visibleContentItems.map((item) => (
                      <ProfileContentCard key={`${item.type}:${item.id}`} item={item} tab={activeTab} />
                    ))}
                  </div>
                  <div className="reviews-footer">
                    {contentMoreError && (
                      <ErrorRetry compact message={contentMoreError} onRetry={() => void loadMoreContent()} />
                    )}
                    {contentMoreLoading ? (
                      <InlineLoading inline text="正在加载更多" />
                    ) : contentHasMore ? (
                      <button type="button" className="discover-more-btn" onClick={() => void loadMoreContent()}>
                        加载更多
                      </button>
                    ) : (
                      <span className="discover-end">
                        没有更多了{contentTotal !== null && contentTotal > 0 ? ` · 共 ${contentTotal} 条` : ''}
                      </span>
                    )}
                  </div>
                </>
              )}
            </section>
          )}
        </>
      )}
    </div>
  );
}
