import type { KeyboardEvent } from 'react';
import { FireOutlined, LikeOutlined, MessageOutlined } from '@ant-design/icons';
import NameAvatar from '@/components/NameAvatar';
import SafeImage from '@/components/SafeImage';
import { textCover } from '@/services/messagesApi';
import type { CommunityCard as CommunityCardData } from '@/services/communityApi';

interface CommunityCardProps {
  item: CommunityCardData;
  tone?: number;
  clickable?: boolean;
  onOpen?: (item: CommunityCardData) => void;
}

function CardTextCover({ item, tone = 0 }: { item: CommunityCardData; tone?: number }) {
  const text = textCover(item.title, item.text) || '社区动态';
  return (
    <span className={`pl-text-cover pl-tone-${(tone % 4) + 1}`}>
      <span className="pl-text-cover-inner">{text}</span>
    </span>
  );
}

/**
 * 社区广场通用卡片：post / booklist / topic 三种类型共用 `.pl-card` 体系。
 */
export default function CommunityCard({ item, tone = 0, clickable = false, onOpen }: CommunityCardProps) {
  const canOpen = clickable && !!onOpen && (!!item.id || item.type === 'booklist');
  const open = () => {
    if (canOpen) onOpen?.(item);
  };
  const onKeyDown = (event: KeyboardEvent) => {
    if (!canOpen) return;
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      open();
    }
  };

  if (item.type === 'booklist') {
    const cover = item.cover || item.books[0]?.cover || '';
    return (
      <article
        className={`pl-card pl-group-card cm-card cm-card-booklist${canOpen ? ' clickable' : ''}`}
        role={canOpen ? 'button' : undefined}
        tabIndex={canOpen ? 0 : undefined}
        onClick={open}
        onKeyDown={onKeyDown}
      >
        <div className="cm-group-hero">
          <SafeImage
            src={cover}
            alt=""
            className="cm-group-hero-img"
            fallback={<CardTextCover item={item} tone={tone + 1} />}
          />
          <span className="cm-kind-badge">书单</span>
        </div>
        <div className="pl-card-body">
          <h2 className="pl-post-title">{item.title || '书单'}</h2>
          {item.text && <p className="cm-desc">{item.text}</p>}
          {item.books.length > 0 && (
            <ul className="cm-mini-books">
              {item.books.slice(0, 3).map((book, index) => (
                <li className="cm-mini-book" key={`${book.id || book.title}-${index}`}>
                  <span className="cm-mini-cover">
                    <SafeImage
                      src={book.cover}
                      alt=""
                      fallback={<span>{book.title.slice(0, 1) || '书'}</span>}
                    />
                  </span>
                  <span className="cm-mini-title">{book.title || '未命名书籍'}</span>
                </li>
              ))}
            </ul>
          )}
          <footer className="pl-post-meta">
            <span>{item.books.length > 0 ? `${item.books.length} 本书` : '书单推荐'}</span>
            {item.replyCount > 0 && (
              <span className="pl-post-engage">
                <span aria-label={`评论 ${item.replyCount}`}><MessageOutlined /> {item.replyCount}</span>
              </span>
            )}
          </footer>
        </div>
      </article>
    );
  }

  if (item.type === 'topic') {
    const image = item.cover || item.images[0] || '';
    const title = item.title || item.text || '话题';
    return (
      <article
        className={`pl-card cm-card cm-card-topic${canOpen ? ' clickable' : ''}`}
        role={canOpen ? 'button' : undefined}
        tabIndex={canOpen ? 0 : undefined}
        onClick={open}
        onKeyDown={onKeyDown}
      >
        <div className={`pl-post-media${image ? '' : ' text-only'}`}>
          {image ? (
            <SafeImage
              src={image}
              alt=""
              className="pl-post-media-img"
              fallback={<CardTextCover item={item} tone={tone} />}
            />
          ) : (
            <CardTextCover item={{ ...item, title }} tone={tone} />
          )}
          <span className="cm-kind-badge">话题</span>
        </div>
        <div className="pl-card-body">
          <h2 className="pl-post-title">{title}</h2>
          {item.text && item.title && <p className="cm-desc">{item.text}</p>}
          <footer className="pl-post-meta">
            <span className="cm-topic-heat">
              <FireOutlined /> {item.diggCount} 热度
            </span>
            <span className="pl-post-engage">
              <span aria-label={`讨论 ${item.replyCount}`}><MessageOutlined /> {item.replyCount}</span>
            </span>
          </footer>
        </div>
      </article>
    );
  }

  // post
  const image = item.images[0] || item.cover;
  const displayTitle = item.title.trim() || item.text.trim() || '社区动态';
  const tags = item.tags.slice(0, 3);
  return (
    <article
      className={`pl-card pl-post-card cm-card cm-card-post${canOpen ? ' clickable' : ''}`}
      role={canOpen ? 'button' : undefined}
      tabIndex={canOpen ? 0 : undefined}
      onClick={open}
      onKeyDown={onKeyDown}
    >
      <div className={`pl-post-media${image ? '' : ' text-only'}`}>
        {image ? (
          <SafeImage
            src={image}
            alt=""
            className="pl-post-media-img"
            fallback={<CardTextCover item={item} tone={tone} />}
          />
        ) : (
          <CardTextCover item={item} tone={tone} />
        )}
      </div>
      <div className="pl-card-body">
        <h2 className="cm-post-title">{displayTitle}</h2>
        {tags.length > 0 && (
          <div className="cm-tags">
            {tags.map((tag, index) => (
              <span className="cm-tag" key={`${tag}-${index}`}>#{tag}</span>
            ))}
          </div>
        )}
        <footer className="pl-post-meta">
          <span className="pl-post-author">
            <NameAvatar name={item.authorName} src={item.authorAvatar} size={20} />
            <span>{item.authorName || '社区用户'}</span>
          </span>
          <span className="pl-post-engage">
            <span aria-label={`点赞 ${item.diggCount}`}><LikeOutlined /> {item.diggCount}</span>
            <span aria-label={`评论 ${item.replyCount}`}><MessageOutlined /> {item.replyCount}</span>
          </span>
        </footer>
      </div>
    </article>
  );
}
