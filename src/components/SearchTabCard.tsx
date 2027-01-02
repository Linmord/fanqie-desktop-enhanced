import { useState, type KeyboardEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { imageSrc } from '@/utils/image';
import {
  searchTabBadgeLabel,
  searchTabCommunityView,
  searchTabFulltextView,
  searchTabItemHref,
  searchTabItemType,
  searchTabRowView,
  searchTabUserView,
} from '@/utils/searchTypes';
import type { SearchTabItemType } from '@/utils/searchTypes';
import { parseHighlight } from '@/utils/v75r3';
import type { SearchTabItem } from '@/types';

type HighlightSegment = { text: string; em: boolean };

/** 后端未返回 <em> 时，用搜索词做行内兜底高亮 */
function splitByQuery(segments: HighlightSegment[], query?: string): HighlightSegment[] {
  const q = String(query || '').trim();
  if (!q) return segments;
  const lowerQ = q.toLowerCase();
  const out: HighlightSegment[] = [];
  for (const seg of segments) {
    if (seg.em) {
      out.push(seg);
      continue;
    }
    const text = seg.text;
    const lower = text.toLowerCase();
    let cursor = 0;
    while (cursor < text.length) {
      const at = lower.indexOf(lowerQ, cursor);
      if (at < 0) {
        out.push({ text: text.slice(cursor), em: false });
        break;
      }
      if (at > cursor) out.push({ text: text.slice(cursor, at), em: false });
      out.push({ text: text.slice(at, at + q.length), em: true });
      cursor = at + q.length;
    }
  }
  return out;
}

/** 把后端 highlight 串安全渲染成行内 <span>，不用 dangerouslySetInnerHTML */
function HighlightText({ raw, fallback, query }: { raw?: string; fallback?: string; query?: string }) {
  let segments: HighlightSegment[] = parseHighlight(raw || fallback || '');
  if (segments.length === 0) return null;
  if (!segments.some((seg) => seg.em)) segments = splitByQuery(segments, query);
  return (
    <>
      {segments.map((seg, index) =>
        seg.em ? (
          <span key={index} className="search-tab-em text-highlight">
            {seg.text}
          </span>
        ) : (
          <span key={index}>{seg.text}</span>
        ),
      )}
    </>
  );
}

function plainText(raw?: string): string {
  return parseHighlight(raw || '')
    .map((seg) => seg.text)
    .join('')
    .trim();
}

function Cover({
  src,
  title,
  className,
}: {
  src?: string;
  title: string;
  className?: string;
}) {
  const [err, setErr] = useState(false);
  if (err || !src) {
    return (
      <div className={`book-cover book-cover-fallback${className ? ` ${className}` : ''}`} aria-label={title}>
        <span>{String(title || '').slice(0, 1) || '书'}</span>
      </div>
    );
  }
  return (
    <img
      className={`book-cover${className ? ` ${className}` : ''}`}
      src={imageSrc(src)}
      alt={title}
      loading="lazy"
      onError={() => setErr(true)}
    />
  );
}

/** 社区缩略图：固定 88×88，加载失败直接降级为纯文字卡片（不铺满） */
function CommunityThumb({ src }: { src: string }) {
  const [err, setErr] = useState(false);
  if (!src || err) return null;
  return (
    <div className="search-tab-community-thumb" aria-hidden="true">
      <img src={imageSrc(src)} alt="" loading="lazy" onError={() => setErr(true)} />
    </div>
  );
}

function UserAvatar({ src, initial, name }: { src: string; initial: string; name: string }) {
  const [err, setErr] = useState(false);
  if (!src || err) {
    return (
      <div className="search-tab-avatar search-tab-avatar-fallback" aria-hidden="true">
        {initial}
      </div>
    );
  }
  return (
    <div className="search-tab-avatar">
      <img src={imageSrc(src)} alt={name} loading="lazy" onError={() => setErr(true)} />
    </div>
  );
}

function RowCard({ item, query }: { item: SearchTabItem; query?: string }) {
  const view = searchTabRowView(item);
  const title = view.title || '未命名';
  const rawTitle = item.highlightTitleRich || item.highlightTitle || '';
  return (
    <div className="search-tab-row">
      <Cover src={view.cover} title={title} className="search-tab-cover" />
      <div className="search-tab-row-copy">
        <div className="search-tab-row-head">
          <span className="search-tab-row-title" title={plainText(rawTitle) || title}>
            <HighlightText raw={rawTitle} fallback={title} query={query} />
          </span>
          {view.scoreText && <span className="search-tab-score">{view.scoreText}</span>}
        </div>
        <div className="search-tab-row-sub">
          {view.typeTag && <span className="search-tab-type-tag">{view.typeTag}</span>}
          {view.authorText && (
            <span className="search-tab-row-author" title={view.authorText}>
              {view.authorText}
            </span>
          )}
        </div>
        {view.metaParts.length > 0 && (
          <div className="search-tab-row-meta" title={view.metaParts.join(' · ')}>
            {view.metaParts.join(' · ')}
          </div>
        )}
      </div>
    </div>
  );
}

function CommunityCard({ item, query }: { item: SearchTabItem; query?: string }) {
  const view = searchTabCommunityView(item);
  const title = view.title || '社区讨论';
  const rawTitle = item.highlightTitleRich || item.highlightTitle || '';
  const metaParts = [view.author, ...view.stats].filter(Boolean);
  return (
    <div className="search-tab-community-body">
      <div className="search-tab-community-copy">
        <div className="search-tab-community-title" title={plainText(rawTitle) || title}>
          <HighlightText raw={rawTitle} fallback={title} query={query} />
        </div>
        {view.excerpt && (
          <div className="search-tab-community-abstract">
            <HighlightText raw={view.excerpt} query={query} />
          </div>
        )}
        {metaParts.length > 0 && (
          <div className="search-tab-community-meta">
            {metaParts.map((part, index) => (
              <span key={`${part}-${index}`}>{part}</span>
            ))}
          </div>
        )}
      </div>
      <CommunityThumb src={view.cover} />
    </div>
  );
}

function UserCard({ item, onOpen, query }: { item: SearchTabItem; onOpen: (href: string) => void; query?: string }) {
  const view = searchTabUserView(item);
  const name = view.name;
  const rawTitle = item.highlightTitleRich || item.highlightTitle || '';
  const desc = [view.description, view.recommendText].filter(Boolean).join(' · ');
  return (
    <div className="search-tab-user-body">
      <UserAvatar src={view.avatar} initial={view.initial} name={name} />
      <div className="search-tab-user-copy">
        <div className="search-tab-user-head">
          <span className="search-tab-user-name" title={plainText(rawTitle) || name}>
            <HighlightText raw={rawTitle} fallback={name} query={query} />
          </span>
          {view.isAuthor && <span className="search-tab-pill is-author">作者</span>}
          {view.isVip && <span className="search-tab-pill is-vip">VIP</span>}
        </div>
        {desc && <div className="search-tab-user-desc">{desc}</div>}
      </div>
      {view.userId && view.href && (
        <button
          type="button"
          className="search-tab-user-action"
          onClick={(event) => {
            event.stopPropagation();
            onOpen(view.href);
          }}
        >
          查看主页
        </button>
      )}
    </div>
  );
}

function FulltextCard({ item, query }: { item: SearchTabItem; query?: string }) {
  const view = searchTabFulltextView(item);
  const title = view.title || '未命名';
  const rawTitle = item.highlightTitleRich || item.highlightTitle || '';
  return (
    <div className="search-tab-fulltext-body">
      {view.excerpt && (
        <div className="search-tab-fulltext-excerpt">
          <HighlightText raw={view.excerpt} query={query} />
        </div>
      )}
      <div className={`search-tab-fulltext-book${view.excerpt ? ' has-excerpt' : ''}`}>
        <Cover src={view.cover} title={title} className="search-tab-fulltext-cover" />
        <div className="search-tab-fulltext-copy">
          <div className="search-tab-fulltext-title-line">
            <span className="search-tab-fulltext-title" title={plainText(rawTitle) || title}>
              <HighlightText raw={rawTitle} fallback={title} query={query} />
            </span>
            {view.scoreText && <span className="search-tab-score">{view.scoreText}</span>}
          </div>
          {view.metaParts.length > 0 && (
            <div className="search-tab-fulltext-meta" title={view.metaParts.join(' · ')}>
              {view.metaParts.join(' · ')}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

/** v7.5.1 r4 搜索结果卡：紧凑列表行（书/短剧/漫剧/漫画/听书）、全文卡、社区卡、用户行卡 */
export default function SearchTabCard({ item, query }: { item: SearchTabItem; query?: string }) {
  const nav = useNavigate();
  const type: SearchTabItemType = searchTabItemType(item);
  const href = searchTabItemHref(item);
  const open = (target?: string) => nav(target ?? href);
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      open();
    }
  };
  const label = searchTabBadgeLabel(type);
  return (
    <div
      className={`search-tab-card search-tab-${type}${type === 'community' ? ' search-tab-wide' : ''}${type === 'user' ? ' search-tab-wide' : ''}${type === 'fulltext' ? ' search-tab-fulltext' : ''}`}
      role="button"
      tabIndex={0}
      onClick={() => open()}
      onKeyDown={onKeyDown}
      data-type={type}
      aria-label={plainText(item.highlightTitle) || plainText(item.title) || label}
    >
      {type === 'community' ? (
        <CommunityCard item={item} query={query} />
      ) : type === 'user' ? (
        <UserCard item={item} onOpen={open} query={query} />
      ) : type === 'fulltext' ? (
        <FulltextCard item={item} query={query} />
      ) : (
        <RowCard item={item} query={query} />
      )}
    </div>
  );
}
