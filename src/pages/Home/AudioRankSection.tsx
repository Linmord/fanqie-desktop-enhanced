import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { CustomerServiceOutlined } from '@ant-design/icons';
import SafeImage from '@/components/SafeImage';
import * as api from '@/services/api';
import { humanizeError } from '@/utils/toast';
import { audioBookMeta, audioBookTarget, selectHomeAudioBoard } from '@/utils/audioZone';
import type { Book } from '@/types';

/** 首页听书榜预览条数：两列排布，克制不喧宾夺主 */
export const HOME_AUDIO_PREVIEW_LIMIT = 8;

/**
 * 发现页「听书榜」区块（替代独立 /audio 页）。
 * 只展示听书榜（audio_hot）本身：失败给原因 + 点击重试，不无限转圈、不伪造内容。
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
    </section>
  );
}
