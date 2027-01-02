import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { CustomerServiceOutlined } from '@ant-design/icons';
import SafeImage from '@/components/SafeImage';
import InlineLoading from '@/components/InlineLoading';
import * as api from '@/services/api';
import { humanizeError } from '@/utils/toast';
import { audioBookMeta, audioBookTarget, selectHomeAudioBoard } from '@/utils/audioZone';
import { formatCountText } from '@/utils/searchTypes';
import {
  audioFeedItemHref,
  buildAudioFeedParams,
  mergeAudioFeedPage,
  normalizeAudioFeedPage,
  type AudioFeedCursor,
} from '@/utils/v75r3';
import type { Book } from '@/types';

/** 首页听书榜预览条数：两列排布，克制不喧宾夺主 */
export const HOME_AUDIO_PREVIEW_LIMIT = 8;

/**
 * 发现页「听书频道」信息流（audioFeed）。
 * 首屏 offset=0；翻页必须携带上一页返回的 cellId/planId/sessionId/algoType。
 */
function AudioChannelFeed() {
  const nav = useNavigate();
  const [items, setItems] = useState<Book[]>([]);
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

    void (async () => {
      if (!api.canAudioFeed) throw new Error('当前服务端不支持听书频道');
      const res = await api.audioFeed(buildAudioFeedParams(null, 0, true));
      return normalizeAudioFeedPage(res);
    })()
      .then((page) => {
        if (seq !== seqRef.current) return;
        const rows = page.items;
        itemsRef.current = rows;
        setItems(rows);
        setTotal(page.total);
        cursorRef.current = page.cursor;
        nextOffsetRef.current = page.nextOffset;
        const more = page.hasMore && rows.length > 0 && page.cursor.cellId !== '';
        hasMoreRef.current = more;
        setHasMore(more);
      })
      .catch((e: unknown) => {
        if (seq !== seqRef.current) return;
        setItems([]);
        setError(humanizeError(e, '听书频道加载失败'));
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
      const merged = mergeAudioFeedPage(itemsRef.current, res, requestOffset, cursorRef.current);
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

  return (
    <div className="home-audio-feed" data-audio-feed aria-label="听书频道">
      <header className="home-section-head home-audio-feed-head">
        <div className="home-section-heading">
          <h3 className="home-audio-feed-title">听书频道</h3>
          <p className="home-section-sub">按频道推荐连续听书</p>
        </div>
      </header>

      {loading ? (
        <div className="home-audio-feed-status" aria-busy="true">
          <InlineLoading text="正在加载听书频道…" />
        </div>
      ) : error ? (
        <div className="home-section-error" role="alert">
          <span className="home-section-error-text">{error}</span>
          <button type="button" className="home-section-retry" onClick={() => setRetryKey((k) => k + 1)}>
            点击重试
          </button>
        </div>
      ) : items.length === 0 ? (
        <p className="home-section-empty" data-empty-audio-feed>
          听书频道暂时没有内容
        </p>
      ) : (
        <>
          <ul className="home-audio-feed-grid">
            {items.map((book) => (
              <li key={book.id}>
                <button
                  type="button"
                  className="home-audio-feed-item"
                  title={book.title}
                  onClick={() => nav(audioFeedItemHref(book))}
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
                    {(book.latestChapter || book.listenCount) && (
                      <span className="home-audio-meta home-audio-feed-extra">
                        {book.latestChapter && <span>{book.latestChapter}</span>}
                        {typeof book.listenCount === 'number' && book.listenCount > 0 && (
                          <span>{formatCountText(book.listenCount)}人在听</span>
                        )}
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
  );
}

/**
 * 发现页「听书榜」区块（替代独立 /audio 页）。
 * 只展示听书榜（audio_hot）本身 + 听书频道信息流：失败给原因 + 点击重试，不无限转圈、不伪造内容。
 */
export default function AudioRankSection() {
  const nav = useNavigate();
  const [books, setBooks] = useState<Book[]>([]);
  const [desc, setDesc] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [retryKey, setRetryKey] = useState(0);
  const seqRef = useRef(0);

  useEffect(() => {
    const seq = ++seqRef.current;
    setLoading(true);
    setError('');

    void (async () => {
      const list = await api.rankBoards();
      const meta = selectHomeAudioBoard(Array.isArray(list) ? list : []);
      if (!meta) return { books: [] as Book[], desc: '' };
      const res = await api.rankBoard(meta.id, 0);
      const rows = Array.isArray(res?.books) ? res.books : [];
      return {
        books: rows.slice(0, HOME_AUDIO_PREVIEW_LIMIT),
        desc: res?.desc || meta.desc || '',
      };
    })()
      .then((result) => {
        if (seq !== seqRef.current) return;
        setBooks(result.books);
        setDesc(result.desc);
      })
      .catch((e: unknown) => {
        if (seq !== seqRef.current) return;
        setBooks([]);
        setError(humanizeError(e, '听书榜加载失败'));
      })
      .finally(() => {
        if (seq === seqRef.current) setLoading(false);
      });
  }, [retryKey]);

  const retry = () => setRetryKey((k) => k + 1);
  const showMetaLine = !loading && books.length > 0 && !!desc;

  return (
    <section className="home-audio-section" id="audio" aria-label="听书榜">
      <header className="home-section-head">
        <div className="home-section-heading">
          <h2 className="home-section-title">
            <CustomerServiceOutlined className="home-section-title-icon" aria-hidden />
            听书榜
          </h2>
          {showMetaLine && <p className="home-section-sub">{desc}</p>}
        </div>
      </header>

      {loading ? (
        <ul className="home-audio-list" aria-label="正在加载听书榜" aria-busy="true">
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
      ) : error ? (
        <div className="home-section-error" role="alert">
          <span className="home-section-error-text">{error}</span>
          <button type="button" className="home-section-retry" onClick={retry}>
            点击重试
          </button>
        </div>
      ) : books.length === 0 ? (
        <p className="home-section-empty">听书榜暂时没有内容</p>
      ) : (
        <ol className="home-audio-list">
          {books.map((book, index) => {
            const meta = audioBookMeta(book, true);
            return (
              <li key={book.id}>
                <button
                  type="button"
                  className="home-audio-item"
                  title={book.title}
                  onClick={() => nav(audioBookTarget(book).href)}
                >
                  <span className={`home-audio-rank${index < 3 ? ' hot' : ''}`}>{index + 1}</span>
                  <span className="home-audio-cover">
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
                  <span className="home-audio-copy">
                    <strong className="home-audio-name">{book.title}</strong>
                    <span className="home-audio-meta">
                      {book.author && <span className="home-audio-author">{book.author}</span>}
                      {meta && <span>{meta}</span>}
                    </span>
                  </span>
                </button>
              </li>
            );
          })}
        </ol>
      )}

      <AudioChannelFeed />
    </section>
  );
}
