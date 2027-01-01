import { useState, type KeyboardEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { imageSrc } from '@/utils/image';
import {
  searchResultHref,
  searchResultMeta,
  searchResultType,
  searchTypeLabel,
} from '@/utils/searchTypes';
import type { Book } from '@/types';

/** 搜索结果卡片：按结果类型（小说/短剧/漫画/听书）展示标签、集数/作者与正确落点 */
export default function SearchResultCard({ book }: { book: Book }) {
  const nav = useNavigate();
  const [coverErr, setCoverErr] = useState(false);
  const type = searchResultType(book);
  const href = searchResultHref(book);
  const meta = searchResultMeta(book);
  const open = () => nav(href);
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      open();
    }
  };
  return (
    <div
      className={`book-card search-result-card search-result-${type}`}
      role="button"
      tabIndex={0}
      onClick={open}
      onKeyDown={onKeyDown}
      data-type={type}
    >
      <span className={`search-type-badge type-${type}`}>{searchTypeLabel(type)}</span>
      {coverErr || !book.cover ? (
        <div className="book-cover book-cover-fallback" aria-label={book.title}>
          <span>{String(book.title || '').slice(0, 12)}</span>
        </div>
      ) : (
        <img
          className="book-cover"
          src={imageSrc(book.cover)}
          alt={book.title}
          loading="lazy"
          onError={() => setCoverErr(true)}
        />
      )}
      <div className="book-title" title={book.title}>{book.title}</div>
      {meta && <div className="book-author search-result-meta">{meta}</div>}
      {type === 'audio' && <span className="search-result-listen">听书播放 ›</span>}
    </div>
  );
}
