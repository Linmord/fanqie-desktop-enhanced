import { useState, type KeyboardEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { imageSrc } from '@/utils/image';
import {
  formatCountText,
  searchTabBadgeLabel,
  searchTabItemHref,
  searchTabItemType,
} from '@/utils/searchTypes';
import type { SearchTabItemType } from '@/utils/searchTypes';
import { parseHighlight } from '@/utils/v75r3';
import type { SearchTabItem } from '@/types';

/** 把后端 highlight 串安全渲染成文本节点 + <mark>，不用 dangerouslySetInnerHTML */
function HighlightText({ raw, fallback }: { raw?: string; fallback?: string }) {
  const segments = parseHighlight(raw || fallback || '');
  if (segments.length === 0) return null;
  return (
    <>
      {segments.map((seg, index) =>
        seg.em ? (
          <mark key={index} className="search-tab-em">
            {seg.text}
          </mark>
        ) : (
          <span key={index}>{seg.text}</span>
        ),
      )}
    </>
  );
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
        <span>{String(title || '').slice(0, 12)}</span>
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

function scoreText(item: SearchTabItem): string {
  const score = Number(item.score);
  return Number.isFinite(score) && score > 0 ? `评分 ${score.toFixed(1)}` : '';
}

function VideoCard({ item, type }: { item: SearchTabItem; type: 'drama' | 'manju' }) {
  const badge = searchTabBadgeLabel(type);
  const title = item.title || item.author || '';
  const metaParts = [
    item.category,
    item.episodeCount ? `共 ${item.episodeCount} 集` : '',
    item.playCount ? `${formatCountText(item.playCount)}播放` : '',
    scoreText(item),
  ].filter(Boolean);
  return (
    <>
      <span className={`search-type-badge type-${type}`}>{badge}</span>
      <Cover src={item.cover} title={title} />
      <div className="book-title search-tab-title" title={highlightPlainTitle(item)}>
        <HighlightText raw={item.highlightTitle} fallback={title} />
      </div>
      {metaParts.length > 0 && <div className="book-author search-tab-meta">{metaParts.join(' · ')}</div>}
      {item.tags && <div className="search-tab-tags">{item.tags}</div>}
    </>
  );
}

function highlightPlainTitle(item: SearchTabItem): string {
  return String(item.title || item.author || '').replace(/<[^>]*>/g, '');
}

function BookLikeCard({ item, type }: { item: SearchTabItem; type: 'comic' | 'audio' | 'book' | 'buybook' | 'fulltext' }) {
  const badge = searchTabBadgeLabel(type);
  const title = item.title || '';
  const metaParts = [
    type === 'audio' && item.author ? `主播 ${item.author}` : item.author,
    scoreText(item),
    item.status,
  ].filter(Boolean);
  const stats = [
    item.latestChapter,
    type === 'audio' && item.listenCount ? `${formatCountText(item.listenCount)}人听` : '',
    item.readCntText || (item.readCount ? `${formatCountText(item.readCount)}在读` : ''),
    item.wordCount ? `${formatCountText(item.wordCount)}字` : '',
  ].filter(Boolean);
  const snippet = type === 'fulltext' ? item.highlightContent || item.highlightAbstract || item.abstract : item.highlightAbstract || item.abstract;
  return (
    <>
      <span className={`search-type-badge type-${type}`}>{badge}</span>
      <Cover src={item.cover} title={title} />
      <div className="book-title search-tab-title" title={highlightPlainTitle(item)}>
        <HighlightText raw={item.highlightTitle} fallback={title} />
      </div>
      {metaParts.length > 0 && <div className="book-author search-tab-meta">{metaParts.join(' · ')}</div>}
      {snippet && (
        <div className={`search-tab-abstract${type === 'fulltext' ? ' is-fulltext' : ''}`}>
          <HighlightText raw={snippet} />
        </div>
      )}
      {stats.length > 0 && <div className="search-tab-stats">{stats.join(' · ')}</div>}
      {type === 'audio' && <span className="search-result-listen">听书播放 ›</span>}
    </>
  );
}

function CommunityCard({ item }: { item: SearchTabItem }) {
  const title = item.title || '';
  const stats = [
    item.likedCount ? `${formatCountText(item.likedCount)} 赞` : '',
    item.commentCount ? `${formatCountText(item.commentCount)} 评论` : '',
    item.visitCount ? `${formatCountText(item.visitCount)} 浏览` : '',
    item.withBookCount ? `涉及 ${item.withBookCount} 本书` : '',
  ].filter(Boolean);
  return (
    <>
      <span className="search-type-badge type-community">社区</span>
      <div className="search-tab-community-body">
        {item.cover && <Cover src={item.cover} title={title} className="search-tab-community-cover" />}
        <div className="search-tab-community-copy">
          <div className="search-tab-community-title" title={title}>
            <HighlightText raw={item.highlightTitle} fallback={title} />
          </div>
          {(item.highlightAbstract || item.abstract) && (
            <div className="search-tab-abstract">
              <HighlightText raw={item.highlightAbstract || item.abstract} />
            </div>
          )}
          {stats.length > 0 && <div className="search-tab-stats">{stats.join(' · ')}</div>}
        </div>
      </div>
    </>
  );
}

function UserCard({ item }: { item: SearchTabItem }) {
  const name = item.title || item.author || '用户';
  return (
    <>
      <span className="search-type-badge type-user">用户</span>
      <div className="search-tab-user-body">
        {item.cover || item.avatar ? (
          <Cover src={item.cover || item.avatar} title={name} className="search-tab-avatar" />
        ) : (
          <div className="search-tab-avatar search-tab-avatar-fallback" aria-hidden="true">
            {name.slice(0, 1)}
          </div>
        )}
        <div className="search-tab-user-copy">
          <div className="search-tab-user-name" title={name}>
            <HighlightText raw={item.highlightTitle} fallback={name} />
          </div>
          <div className="search-tab-user-badges">
            {item.isAuthor && <span className="search-tab-pill is-author">作者</span>}
            {item.isVip && <span className="search-tab-pill is-vip">VIP</span>}
          </div>
          {(item.description || item.abstract) && (
            <div className="search-tab-abstract">{item.description || item.abstract}</div>
          )}
          {item.recommendText && <div className="search-tab-stats">{item.recommendText}</div>}
          <span className="search-tab-link">查看主页 ›</span>
        </div>
      </div>
    </>
  );
}

/** v7.5.1 r3 搜索结果卡：按 item.type 分发（短剧/漫剧/漫画/听书/书籍/买书/全文/社区/用户） */
export default function SearchTabCard({ item }: { item: SearchTabItem }) {
  const nav = useNavigate();
  const type: SearchTabItemType = searchTabItemType(item);
  const href = searchTabItemHref(item);
  const open = () => nav(href);
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      open();
    }
  };
  const wide = type === 'community' || type === 'user';
  const label = searchTabBadgeLabel(type);
  return (
    <div
      className={`book-card search-tab-card search-tab-${type}${wide ? ' search-tab-wide' : ''}${type === 'fulltext' ? ' search-tab-fulltext' : ''}`}
      role="button"
      tabIndex={0}
      onClick={open}
      onKeyDown={onKeyDown}
      data-type={type}
      aria-label={highlightPlainTitle(item) || label}
    >
      {type === 'drama' || type === 'manju' ? (
        <VideoCard item={item} type={type} />
      ) : type === 'community' ? (
        <CommunityCard item={item} />
      ) : type === 'user' ? (
        <UserCard item={item} />
      ) : (
        <BookLikeCard item={item} type={type} />
      )}
    </div>
  );
}
