import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { CustomerServiceOutlined } from '@ant-design/icons';
import SafeImage from '@/components/SafeImage';
import * as api from '@/services/api';
import { humanizeError } from '@/utils/toast';
import { audioBookTarget } from '@/utils/audioZone';
import { formatCountText } from '@/utils/searchTypes';
import {
  buildAudioFeedParams,
  mergeAudioFeedPage,
  mergeHomeAudioBooks,
  normalizeAudioFeedPage,
  type AudioFeedCursor,
} from '@/utils/v75r3';
import type { Book } from '@/types';

/** 首页听书榜预览条数（合并进统一听书列表后仍最多取榜单前 8 条） */
export const HOME_AUDIO_PREVIEW_LIMIT = 8;

function listenHref(book: Book): string {
  if (book.audio) {
    const textId = book.novelId && book.novelId !== book.id ? book.novelId : book.id;
    return `/reader/${encodeURIComponent(textId)}?listen=1`;
  }
  return audioBookTarget(book).href;
}

interface AudioFeedInitial {
  page: ReturnType<typeof normalizeAudioFeedPage> | null;
  error?: unknown;
}

function mergeSectionItems(
  items: readonly Book[],
  raw: unknown,
  requestOffset = 0,
  prevCursor: AudioFeedCursor | null = null,
): ReturnType<typeof mergeAudioFeedPage> {
  return mergeAudioFeedPage(items, raw, requestOffset, prevCursor);
}

/**
 * 发现页「听书」区块：听书榜（audio_hot）与听书频道（audioFeed）合并为一个区块、一套卡片。
 * 首屏并发拉取后按 id 去重合并（榜单项在前、频道项在后）；加载更多沿 audioFeed 游标继续追加。
 */
/** 嵌入榜单集合时只渲染卡片内容，不显示外层「听书」大标题头 */
export interface AudioRankSectionProps {
  embedded?: boolean;
}

export default function AudioRankSection({ embedded = false }: AudioRankSectionProps = {}) {
  const nav = useNavigate();
  const [items, setItems] = useState<Book[]>([]);
  const [desc, setDesc] = useState('');
  const [total, setTotal] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [retryKey, setRetryKey] = useState(0);
  const [hasMore, setHasMore] = useState(false);
  const [moreLoading, setMoreLoading] = useState(false);
  const [moreError, setMoreError] = useState('');

  const seqRef = useRef(0);
  const itemsRef = useRef<Book[]>([]);
  const cursorRef = useRef<AudioFeedCursor | null>(null);
  const nextOffsetRef = useRef(0);
  const hasMoreRef = useRef(false);
  const loadingRef = useRef(false);
  const moreLoadingRef = useRef(false);

  useEffect(() => {
    const seq = ++seqRef.current;
    loadingRef.current = true;
    moreLoadingRef.current = false;
    setLoading(true);
    setError('');
    setMoreError('');
    setMoreLoading(false);
    setItems([]);
    itemsRef.current = [];
    cursorRef.current = null;
    nextOffsetRef.current = 0;
    hasMoreRef.current = false;
    setHasMore(false);
    setTotal(null);
    setDesc('');

    const rankReq = api.rankBoard('audio_hot', 0).then((res) => ({
        books: (Array.isArray(res?.books) ? res.books : []) as Book[],
        desc: res?.desc || '',
        error: undefined as unknown,
      })).catch((e: unknown) => ({ books: [] as Book[], desc: '', error: e }));

    const feedReq: Promise<AudioFeedInitial> = api.canAudioFeed
      ? api
          .audioFeed(buildAudioFeedParams(null, 0, true))
          .then((res) => ({ page: normalizeAudioFeedPage(res) }))
          .catch((e: unknown) => ({ page: null, error: e }))
      : Promise.resolve({ page: null, error: new Error('当前服务端不支持听书') });

    void Promise.all([rankReq, feedReq])
      .then(([rankRes, feedRes]) => {
        if (seq !== seqRef.current) return;
        const feedPage = feedRes.page;
        const rows = mergeHomeAudioBooks(rankRes.books, feedPage?.items || [], HOME_AUDIO_PREVIEW_LIMIT);
        itemsRef.current = rows;
        setItems(rows);
        setDesc(rankRes.desc || '');
        setTotal(feedPage?.total ?? null);
        cursorRef.current = feedPage?.cursor ?? null;
        nextOffsetRef.current = feedPage?.nextOffset ?? 0;
        const more =
          !!feedPage &&
          feedPage.hasMore &&
          rows.length > 0 &&
          feedPage.items.length > 0 &&
          feedPage.cursor.cellId !== '';
        hasMoreRef.current = more;
        setHasMore(more);
        if (rows.length === 0) {
          const failure = rankRes.error || feedRes.error;
          if (failure) setError(humanizeError(failure, '听书加载失败'));
        }
      })
      .catch((e: unknown) => {
        if (seq !== seqRef.current) return;
        setItems([]);
        itemsRef.current = [];
        setError(humanizeError(e, '听书加载失败'));
      })
      .finally(() => {
        if (seq !== seqRef.current) return;
        loadingRef.current = false;
        setLoading(false);
      });
  }, [retryKey]);

  const loadMore = async () => {
    if (loadingRef.current || moreLoadingRef.current || !hasMoreRef.current) return;
    const requestOffset = nextOffsetRef.current;
    const params = buildAudioFeedParams(cursorRef.current, requestOffset, false);
    if (!params.cellId) {
      hasMoreRef.current = false;
      setHasMore(false);
      return;
    }
    const seq = seqRef.current;
    moreLoadingRef.current = true;
    setMoreLoading(true);
    setMoreError('');
    try {
      const res = await api.audioFeed(params);
      if (seq !== seqRef.current) return;
      const merged = mergeSectionItems(itemsRef.current, res, requestOffset, cursorRef.current);
      itemsRef.current = merged.items;
      setItems(merged.items);
      cursorRef.current = merged.cursor;
      nextOffsetRef.current = merged.nextOffset > requestOffset ? merged.nextOffset : requestOffset;
      setTotal(merged.total);
      hasMoreRef.current = merged.hasMore;
      setHasMore(merged.hasMore);
    } catch (e: unknown) {
      if (seq !== seqRef.current) return;
      setMoreError(humanizeError(e, '加载更多听书失败'));
    } finally {
      if (seq === seqRef.current) {
        moreLoadingRef.current = false;
        setMoreLoading(false);
      }
    }
  };

  const retry = () => setRetryKey((k) => k + 1);
  const showMetaLine = !loading && items.length > 0 && !!desc;

  return (
    <section
      className={`home-audio-section${embedded ? ' embedded' : ''}`}
      id="audio"
      aria-label="听书"
    >
      {!embedded && (
        <header className="home-section-head">
          <div className="home-section-heading">
            <h2 className="home-section-title">
              <CustomerServiceOutlined className="home-section-title-icon" aria-hidden />
              听书
            </h2>
            {showMetaLine && <p className="home-section-sub">{desc}</p>}
          </div>
        </header>
      )}

      {loading ? (
        <ul className="home-audio-feed-grid" aria-label="正在加载听书" aria-busy="true">
          {Array.from({ length: 6 }, (_, index) => (
            <li className="home-audio-skeleton" key={index}>
              <span className="home-audio-skeleton-cover skeleton-cover" />
              <span className="home-audio-skeleton-copy">
                <span className="skeleton-line" />
                <span className="skeleton-line short" />
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <div className="home-audio-feed" data-audio-feed>
          {error ? (
            <div className="home-section-error" role="alert">
              <span className="home-section-error-text">{error}</span>
              <button type="button" className="home-section-retry" onClick={retry}>
                点击重试
              </button>
            </div>
          ) : items.length === 0 ? (
            <p className="home-section-empty" data-empty-audio-feed>
              听书暂时没有内容
            </p>
          ) : (
            <>
              <ul className="home-audio-feed-grid" data-audio-list>
                {items.map((book) => (
                  <li key={book.id || book.title}>
                    <button
                      type="button"
                      className="home-audio-feed-item"
                      data-audio-item
                      title={book.title}
                      onClick={() => nav(listenHref(book))}
                    >
                      <span className="home-audio-cover home-audio-feed-cover">
                        <SafeImage
                          src={book.cover}
                          alt=""
                          fallback={
                            <span className="home-audio-cover-fallback" aria-hidden>
                              {(book.title || '听').slice(0, 1)}
                            </span>
                          }
                        />
                      </span>
                      <span className="home-audio-copy home-audio-feed-copy">
                        <strong className="home-audio-name">{book.title}</strong>
                        <span className="home-audio-meta">
                          {book.author && <span className="home-audio-author">{book.author}</span>}
                          {book.category && <span>{book.category}</span>}
                        </span>
                        {(book.latestChapter || book.listenCount || book.readCntText) && (
                          <span className="home-audio-meta home-audio-feed-extra">
                            {book.latestChapter && <span>{book.latestChapter}</span>}
                            {typeof book.listenCount === 'number' && book.listenCount > 0 && (
                              <span>{formatCountText(book.listenCount)}人在听</span>
                            )}
                            {!book.listenCount && book.readCntText && <span>{book.readCntText}</span>}
                          </span>
                        )}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
              {moreError && (
                <div className="home-section-error" role="alert">
                  <span className="home-section-error-text">{moreError}</span>
                  <button type="button" className="home-section-retry" onClick={() => void loadMore()}>
                    点击重试
                  </button>
                </div>
              )}
              <div className="home-audio-feed-foot">
                {hasMore ? (
                  <button
                    type="button"
                    className="discover-more-btn home-audio-feed-more"
                    disabled={moreLoading}
                    onClick={() => void loadMore()}
                  >
                    {moreLoading ? '加载中…' : '加载更多'}
                  </button>
                ) : (
                  <p className="home-audio-feed-end">
                    没有更多了{total && total > 0 ? ` · 共 ${total} 本` : ''}
                  </p>
                )}
              </div>
            </>
          )}
        </div>
      )}
    </section>
  );
}
