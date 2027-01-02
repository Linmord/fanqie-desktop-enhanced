import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import * as api from '@/services/api';
import BookCard from '@/components/BookCard';
import ErrorRetry from '@/components/ErrorRetry';
import InlineLoading from '@/components/InlineLoading';
import { humanizeError } from '@/utils/toast';
import {
  buildRankId,
  DEFAULT_RANK_MOLD,
  pickDefaultCategory,
  RANK_MOLDS,
  sanitizeCategoryGroups,
  type CategoryGroup,
} from '@/utils/categoryRank';
import { mergeBookPage } from '@/utils/bookPaging';
import type { Book } from '@/types';

type RankCacheEntry = { books: Book[]; total: number; hasMore: boolean };

/** 书城分类：男频/女频 -> 分类 chips -> 阅读榜/新书榜 -> 榜单书籍网格（支持加载更多） */
export default function Categories() {
  const [groups, setGroups] = useState<CategoryGroup[]>([]);
  const [groupsLoading, setGroupsLoading] = useState(true);
  const [groupsError, setGroupsError] = useState('');
  const [genderId, setGenderId] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [mold, setMold] = useState(DEFAULT_RANK_MOLD);

  const [books, setBooks] = useState<Book[]>([]);
  const [page, setPage] = useState(0);
  const [total, setTotal] = useState(0);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState('');
  const [moreError, setMoreError] = useState('');
  const [reloadKey, setReloadKey] = useState(0);

  const booksRef = useRef<Book[]>([]);
  const seqRef = useRef(0);
  const cacheRef = useRef(new Map<string, RankCacheEntry>());

  const applyBooks = useCallback((next: Book[]) => {
    booksRef.current = next;
    setBooks(next);
  }, []);

  const loadCategories = useCallback(() => {
    setGroupsLoading(true);
    setGroupsError('');
    api
      .categories()
      .then((raw) => {
        const list = sanitizeCategoryGroups(raw);
        setGroups(list);
        if (list.length === 0) {
          setGroupsError('暂时没有可用的分类');
          return;
        }
        setGenderId((prev) => (list.some((g) => g.id === prev) ? prev : list[0].id));
      })
      .catch((e) => setGroupsError(humanizeError(e, '分类加载失败')))
      .finally(() => setGroupsLoading(false));
  }, []);

  useEffect(() => {
    loadCategories();
  }, [loadCategories]);

  const currentGroup = useMemo(
    () => groups.find((g) => g.id === genderId) || null,
    [groups, genderId],
  );

  // 频道加载完 / 数据刷新后，确保当前分类落在该频道的合法分类里
  useEffect(() => {
    if (!currentGroup) {
      setCategoryId('');
      return;
    }
    setCategoryId((prev) =>
      currentGroup.children.some((c) => c.id === prev) ? prev : pickDefaultCategory(currentGroup),
    );
  }, [currentGroup]);

  const selectGender = (group: CategoryGroup) => {
    if (group.id === genderId) return;
    setGenderId(group.id);
    setCategoryId(pickDefaultCategory(group));
  };

  useEffect(() => {
    if (!genderId || !categoryId) return;
    const rankId = buildRankId(genderId, mold, categoryId);
    const seq = ++seqRef.current;
    setMoreError('');
    setLoadingMore(false);

    const cached = cacheRef.current.get(rankId);
    if (cached) {
      applyBooks(cached.books);
      setPage(0);
      setTotal(cached.total);
      setHasMore(cached.hasMore);
      setError('');
      setLoading(false);
      return;
    }

    setLoading(true);
    setError('');
    applyBooks([]);
    setPage(0);
    setTotal(0);
    setHasMore(false);

    api
      .ranking(rankId, 0)
      .then((res) => {
        if (seq !== seqRef.current) return;
        const incoming = Array.isArray(res?.books) ? res.books : [];
        const merged = mergeBookPage([], incoming, res);
        const nextTotal = typeof res?.total === 'number' ? res.total : merged.books.length;
        applyBooks(merged.books);
        setPage(0);
        setTotal(nextTotal);
        setHasMore(merged.hasMore);
        cacheRef.current.set(rankId, { books: merged.books, total: nextTotal, hasMore: merged.hasMore });
      })
      .catch((e) => {
        if (seq === seqRef.current) setError(humanizeError(e, '榜单加载失败'));
      })
      .finally(() => {
        if (seq === seqRef.current) setLoading(false);
      });
  }, [genderId, mold, categoryId, reloadKey, applyBooks]);

  const loadMore = useCallback(() => {
    if (loading || loadingMore || !hasMore || !genderId || !categoryId) return;
    const rankId = buildRankId(genderId, mold, categoryId);
    const nextPage = page + 1;
    const seq = ++seqRef.current;
    setLoadingMore(true);
    setMoreError('');
    api
      .ranking(rankId, nextPage)
      .then((res) => {
        if (seq !== seqRef.current) return;
        const incoming = Array.isArray(res?.books) ? res.books : [];
        const merged = mergeBookPage(booksRef.current, incoming, res);
        const nextTotal = typeof res?.total === 'number' ? res.total : total;
        applyBooks(merged.books);
        setPage(nextPage);
        setTotal(nextTotal);
        setHasMore(merged.hasMore);
        cacheRef.current.set(rankId, { books: merged.books, total: nextTotal, hasMore: merged.hasMore });
      })
      .catch((e) => {
        if (seq === seqRef.current) setMoreError(humanizeError(e, '加载更多失败'));
      })
      .finally(() => {
        if (seq === seqRef.current) setLoadingMore(false);
      });
  }, [loading, loadingMore, hasMore, genderId, categoryId, mold, page, total, applyBooks]);

  return (
    <div className="discover-page">
      <h1 className="page-title">书城分类</h1>

      {groupsLoading ? (
        <div className="loading">
          <InlineLoading text="正在加载分类…" />
        </div>
      ) : groupsError ? (
        <ErrorRetry message={groupsError} onRetry={loadCategories} />
      ) : groups.length === 0 ? (
        <div className="empty-state">
          <p>暂时没有可用的分类</p>
        </div>
      ) : (
        <>
          <div className="cat-gender-tabs" role="tablist" aria-label="频道">
            {groups.map((g) => (
              <button
                key={g.id}
                type="button"
                role="tab"
                aria-selected={g.id === genderId}
                className={`cat-gender-tab${g.id === genderId ? ' active' : ''}`}
                onClick={() => selectGender(g)}
              >
                {g.name}
              </button>
            ))}
          </div>

          <div className="cat-toolbar">
            <div className="cat-chip-row" role="tablist" aria-label="分类">
              {(currentGroup?.children || []).map((c) => (
                <button
                  key={c.id}
                  type="button"
                  role="tab"
                  aria-selected={c.id === categoryId}
                  className={`cat-chip${c.id === categoryId ? ' active' : ''}`}
                  onClick={() => setCategoryId(c.id)}
                >
                  {c.name}
                </button>
              ))}
            </div>
            <div className="cat-mold-row" role="tablist" aria-label="榜单类型">
              {RANK_MOLDS.map((m) => (
                <button
                  key={m.id}
                  type="button"
                  role="tab"
                  aria-selected={m.id === mold}
                  className={`cat-chip cat-mold${m.id === mold ? ' active' : ''}`}
                  onClick={() => setMold(m.id)}
                >
                  {m.label}
                </button>
              ))}
            </div>
          </div>

          {loading ? (
            <div className="loading">
              <InlineLoading text="正在加载榜单…" />
            </div>
          ) : error ? (
            <ErrorRetry message={error} onRetry={() => setReloadKey((k) => k + 1)} />
          ) : books.length === 0 ? (
            <div className="empty-state">
              <p>这个分类暂时没有书籍</p>
            </div>
          ) : (
            <>
              <div className="book-grid">
                {books.map((book) => (
                  <BookCard key={book.id} book={book} />
                ))}
              </div>
              <div className="discover-footer">
                {moreError && <ErrorRetry compact message={moreError} onRetry={loadMore} />}
                {hasMore ? (
                  <button
                    type="button"
                    className="discover-more-btn"
                    disabled={loadingMore}
                    onClick={loadMore}
                  >
                    {loadingMore ? '加载中…' : '加载更多'}
                  </button>
                ) : (
                  <span className="discover-end">没有更多了</span>
                )}
                {total > 0 && (
                  <span className="discover-end">
                    已加载 {books.length} / {total} 本
                  </span>
                )}
              </div>
            </>
          )}
        </>
      )}
    </div>
  );
}
