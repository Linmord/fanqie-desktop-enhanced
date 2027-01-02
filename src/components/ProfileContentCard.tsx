import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import SafeImage from '@/components/SafeImage';
import { formatCountText } from '@/utils/searchTypes';
import { profileCommentTypeLabel } from '@/utils/v75r3';
import type { ProfileContentItem } from '@/types';

function formatContentTime(value: unknown): string {
  if (value === null || value === undefined || value === '') return '';
  const num = Number(value);
  if (Number.isFinite(num) && num > 0) {
    const ms = num > 1e12 ? num : num * 1000;
    const date = new Date(ms);
    if (!Number.isNaN(date.getTime())) {
      const y = date.getFullYear();
      const m = String(date.getMonth() + 1).padStart(2, '0');
      const d = String(date.getDate()).padStart(2, '0');
      return `${y}-${m}-${d}`;
    }
  }
  return typeof value === 'string' ? value : '';
}

function imagesOf(item: ProfileContentItem): string[] {
  if (!Array.isArray(item.images)) return [];
  return item.images.map((img) => (typeof img === 'string' ? img : String((img as { url?: string })?.url || ''))).filter(Boolean);
}

/** 用户主页「创作 / 讨论 / 作者有话说」内容卡 */
export default function ProfileContentCard({ item, tab }: { item: ProfileContentItem; tab: 'creation' | 'discussion' | 'author' }) {
  const nav = useNavigate();
  const [expanded, setExpanded] = useState(false);
  const images = imagesOf(item);
  const text = String(item.content || item.text || '').trim();
  const longText = text.length > 140;
  const shownText = expanded || !longText ? text : `${text.slice(0, 140)}…`;
  const userName = item.user?.name || '番茄用户';
  const avatar = item.user?.avatar || '';
  const time = formatContentTime(item.timestamp);
  const topic = item.topic;
  const bookId = String(item.bookId || '');
  const bookTitle = String(item.bookTitle || '');
  const bookCover = String(item.bookCover || '');
  const commentLabel = profileCommentTypeLabel(item.commentType);
  const postId = String(item.id || '');
  const topicId = topic?.id ? String(topic.id) : '';
  const tags = Array.isArray(item.tags) ? item.tags : [];
  const canOpenPost = tab !== 'discussion' && postId !== '';

  return (
    <article className={`profile-content-card profile-content-${item.type}`} data-content-type={item.type}>
      <header className="profile-content-head">
        {avatar ? (
          <SafeImage
            src={avatar}
            alt={userName}
            className="profile-content-avatar"
            fallback={<span className="profile-content-avatar-fallback">{userName.slice(0, 1)}</span>}
          />
        ) : (
          <span className="profile-content-avatar-fallback" aria-hidden="true">
            {userName.slice(0, 1)}
          </span>
        )}
        <span className="profile-content-user">{userName}</span>
        {tab === 'discussion' && commentLabel && <span className="profile-content-tag is-comment">{commentLabel}</span>}
        {tab === 'author' && <span className="profile-content-tag is-author">作者有话说</span>}
        {tab === 'creation' && topic && <span className="profile-content-tag is-topic">话题</span>}
        {time && <time className="profile-content-time">{time}</time>}
      </header>

      {item.title && <h3 className="profile-content-title">{item.title}</h3>}
      {shownText && <p className="profile-content-text">{shownText}</p>}
      {longText && (
        <button type="button" className="profile-content-expand" onClick={() => setExpanded((v) => !v)}>
          {expanded ? '收起' : '展开全文'}
        </button>
      )}

      {images.length > 0 && (
        <div className="profile-content-images">
          {images.slice(0, 6).map((src, index) => (
            <span className="profile-content-image" key={`${src}-${index}`}>
              <SafeImage src={src} alt="" />
            </span>
          ))}
        </div>
      )}

      {topic && (
        <div className="profile-content-topic">
          {topic.cover && (
            <span className="profile-content-topic-cover">
              <SafeImage src={topic.cover} alt="" />
            </span>
          )}
          <div className="profile-content-topic-copy">
            {topic.title && <strong className="profile-content-topic-title">#{topic.title}</strong>}
            {topic.content && <span className="profile-content-topic-desc">{topic.content}</span>}
            {topicId && tab !== 'discussion' && (
              <button
                type="button"
                className="profile-content-link"
                onClick={() => nav(`/community/topic/${encodeURIComponent(topicId)}`)}
              >
                进入话题 ›
              </button>
            )}
          </div>
        </div>
      )}

      {bookTitle && (
        <button
          type="button"
          className="profile-content-book"
          disabled={!bookId}
          onClick={() => bookId && nav(`/book/${encodeURIComponent(bookId)}`)}
        >
          {bookCover && (
            <span className="profile-content-book-cover">
              <SafeImage src={bookCover} alt="" />
            </span>
          )}
          <span className="profile-content-book-copy">
            <span className="profile-content-book-title">《{bookTitle}》</span>
            {item.chapterTitle && <span className="profile-content-book-chapter">{item.chapterTitle}</span>}
          </span>
        </button>
      )}

      {tags.length > 0 && (
        <div className="profile-content-tags">
          {tags.map((tag) => (
            <span className="profile-content-tag" key={String(tag)}>#{String(tag)}</span>
          ))}
        </div>
      )}

      <footer className="profile-content-foot">
        <span className="profile-content-stat">赞 {formatCountText(item.likedCount ?? 0)}</span>
        <span className="profile-content-stat">评论 {formatCountText(item.replyCount ?? 0)}</span>
        {canOpenPost && (
          <button
            type="button"
            className="profile-content-link"
            onClick={() => nav(`/community/post/${encodeURIComponent(postId)}`)}
          >
            查看详情 ›
          </button>
        )}
      </footer>
    </article>
  );
}
