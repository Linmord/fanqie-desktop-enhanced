import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import * as api from '@/services/api';
import BookBadges from '@/components/BookBadges';
import ErrorRetry from '@/components/ErrorRetry';
import InlineLoading from '@/components/InlineLoading';
import { humanizeError } from '@/utils/toast';
import { imageSrc } from '@/utils/image';
import {
  audioBoardRequest,
  audioBookMeta,
  audioBookTarget,
  selectAudioBoards,
} from '@/utils/audioZone';
import type { Book, RankBoardMeta } from '@/types';

type SectionState = {
  loading: boolean;
  refreshing: boolean;
  error: string;
  books: Book[];
  desc: string;
};

function RefreshIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
      <path d="M20 12a8 8 0 1 1-2.34-5.66" strokeLinecap="round" />
      <path d="M20 4v4h-4" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function AudioCard({ book, isHot }: { book: Book; isHot: boolean }) {
  const nav = useNavigate();
  const [coverErr, setCoverErr] = useState(false);
  const target = audioBookTarget(book);
  const meta = audioBookMeta(book, isHot);
  return (
    <div
      className="book-card audio-card"
      role="link"
      tabIndex={0}
      title={book.title}
      onClick={() => nav(target.href)}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          nav(target.href);
        }
      }}
    >
      <BookBadges book={book} />
      {coverErr || !book.cover ? (
        <div className="book-cover book-cover-fallback" aria-label={book.title}>
          <span>{book.title.slice(0, 12)}</span>
        </div>
      ) : (
        <img
          className="book-cover"
          src={imageSrc(book.cover)}
          alt={book.title}
          onError={() => setCoverErr(true)}
        />
      )}
      <div className="book-title" title={book.title}>{book.title}</div>
      <div className="book-author">{book.author}</div>
      {meta && <div className="book-extra">{meta}</div>}
    </div>
  );
}

/** 听书专区：听书榜 + 书城听书推荐，数据来自 rankBoards / rankBoard */
export default function AudioZone() {
  const [metas, setMetas] = useState<RankBoardMeta[]>([]);
  const [metasLoading, setMetasLoading] = useState(true);
  const [metasError, setMetasError] = useState('');
  const [reloadKey, setReloadKey] = useState(0);
  const [sections, setSections] = useState<Record<string, SectionState>>({});
  const sectionSeq = useRef<Record<string, number>>({});

  const loadMetas = useCallback(() => {
    setMetasLoading(true);
    setMetasError('');
    api
      .rankBoards()
      .then((list) => {
        setMetas(selectAudioBoards(Array.isArray(list) ? list : []));
      })
      .catch((e) => setMetasError(humanizeError(e, '听书榜单加载失败')))
      .finally(() => setMetasLoading(false));
  }, []);

  useEffect(() => {
    loadMetas();
  }, [loadMetas, reloadKey]);

  const fetchSection = useCallback((meta: RankBoardMeta, mode: 'load' | 'refresh') => {
    const seq = (sectionSeq.current[meta.id] = (sectionSeq.current[meta.id] || 0) + 1);
    setSections((prev) => {
      const cur = prev[meta.id];
      return {
        ...prev,
        [meta.id]: {
          loading: mode === 'load' && (!cur || cur.books.length === 0),
          refreshing: mode === 'refresh',
          error: '',
          books: cur?.books || [],
          desc: cur?.desc || meta.desc || '',
        },
      };
    });
    api
      .rankBoard(meta.id, audioBoardRequest(meta.id))
      .then((res) => {
        if (seq !== sectionSeq.current[meta.id]) return;
        setSections((prev) => ({
          ...prev,
          [meta.id]: {
            loading: false,
            refreshing: false,
            error: '',
            books: Array.isArray(res?.books) ? res.books : [],
            desc: res?.desc || meta.desc || '',
          },
        }));
      })
      .catch((e) => {
        if (seq !== sectionSeq.current[meta.id]) return;
        setSections((prev) => {
          const cur = prev[meta.id];
          return {
            ...prev,
            [meta.id]: {
              loading: false,
              refreshing: false,
              error: humanizeError(e, '加载失败'),
              books: cur?.books || [],
              desc: cur?.desc || meta.desc || '',
            },
          };
        });
      });
  }, []);

  useEffect(() => {
    if (metas.length === 0) return;
    setSections({});
    metas.forEach((meta) => fetchSection(meta, 'load'));
  }, [metas, fetchSection]);

  return (
    <div className="discover-page audio-zone-page">
      <h1 className="page-title">听书</h1>

      {metasLoading ? (
        <div className="loading">
          <InlineLoading text="正在加载听书专区…" />
        </div>
      ) : metasError ? (
        <ErrorRetry message={metasError} onRetry={() => setReloadKey((k) => k + 1)} />
      ) : metas.length === 0 ? (
        <div className="empty-state">
          <p>暂时没有可用的听书榜单</p>
        </div>
      ) : (
        metas.map((meta) => {
          const st = sections[meta.id];
          const desc = st?.desc || meta.desc || '';
          const canRefresh = meta.id !== 'audio_hot';
          const isHot = meta.id === 'audio_hot';
          return (
            <section key={meta.id} className="audio-section" aria-label={meta.name}>
              <div className="audio-section-head">
                <div>
                  <h2 className="audio-section-title">{meta.name}</h2>
                  {desc && <p className="audio-section-desc">{desc}</p>}
                </div>
                {canRefresh && (
                  <button
                    type="button"
                    className={`rank-refresh${st?.refreshing ? ' loading' : ''}`}
                    disabled={!st || st.loading || st.refreshing}
                    onClick={() => fetchSection(meta, 'refresh')}
                    title="重新拉一批听书推荐"
                  >
                    <RefreshIcon />
                    {st?.refreshing ? '换着…' : '换一批'}
                  </button>
                )}
              </div>

              {!st || st.loading ? (
                <div className="loading">
                  <InlineLoading text="正在加载听书内容…" />
                </div>
              ) : st.error && st.books.length === 0 ? (
                <ErrorRetry message={st.error} onRetry={() => fetchSection(meta, 'load')} />
              ) : st.books.length === 0 ? (
                <div className="empty-state">
                  <p>这个听书榜暂时没有内容</p>
                </div>
              ) : (
                <>
                  {st.error && (
                    <ErrorRetry
                      compact
                      message={st.error}
                      onRetry={() => fetchSection(meta, 'refresh')}
                    />
                  )}
                  <div className="book-grid">
                    {st.books.map((book) => (
                      <AudioCard key={book.id} book={book} isHot={isHot} />
                    ))}
                  </div>
                </>
              )}
            </section>
          );
        })
      )}
    </div>
  );
}
