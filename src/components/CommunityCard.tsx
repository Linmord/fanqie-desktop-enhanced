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

/** 仅使用真实标题/正文生成文字封面；没有内容时返回 null，不使用假文案填充 */
function CardTextCover({ item, tone = 0 }: { item: CommunityCardData; tone?: number }) {
  const source = item.title.trim() || item.text.trim();
  if (!source) return null;
  const text = textCover(item.title, item.text) || source;
  return (
    <span className={`pl-text-cover pl-tone-${(tone % 4) + 1}`}>
      <span className="pl-text-cover-inner">{text}</span>
    </span>
  );
}

/**
 * 社区广场通用卡片：post / booklist / topic 三种类型共用 `.pl-card` 体系。
 * 空壳卡片在归一化层已被过滤；这里只渲染真实内容，并隐藏 0 值统计。
 */
export default function CommunityCard({ item, tone = 0, clickable = false, onOpen }: CommunityCardProps) {
  const canOpen = clickable && !!onOpen && !!item.id;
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
    const heroCover = item.cover || item.books.find((book) => book.cover)?.cover || '';
    const title = item.title || item.text || item.books[0]?.title || '';
    const desc = item.title && item.text ? item.text : '';
    const listedBooks = item.books.slice(0, 3);
    const hasStats = item.replyCount > 0 || item.diggCount > 0 || listedBooks.length > 0;
    return (
      <article
        className={`pl-card pl-group-card cm-card cm-card-booklist${canOpen ? ' clickable' : ''}`}
        role={canOpen ? 'button' : undefined}
        tabIndex={canOpen ? 0 : undefined}
        onClick={open}
        onKeyDown={onKeyDown}
      >
        <div className="cm-group-hero">
          {heroCover ? (
            <SafeImage
              src={heroCover}
              alt=""
              className="cm-group-hero-img"
              fallback={<CardTextCover item={item} tone={tone + 1} />}
            />
          ) : (
            <CardTextCover item={{ ...item, title }} tone={tone + 1} />
          )}
          <span className="cm-kind-badge">书单</span>
        </div>
        <div className="pl-card-body">
          {title && <h2 className="pl-post-title">{title}</h2>}
          {desc && <p className="cm-desc">{desc}</p>}
          {listedBooks.length > 0 && (
            <ul className="cm-mini-books">
              {listedBooks.map((book, index) => (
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
          {hasStats && (
            <footer className="pl-post-meta">
              {listedBooks.length > 0 ? (
                <span>{listedBooks.length} 本书</span>
              ) : (
                <span className="cm-meta-spacer" />
              )}
              <span className="pl-post-engage">
                {item.diggCount > 0 && (
                  <span aria-label={`点赞 ${item.diggCount}`}><LikeOutlined /> {item.diggCount}</span>
                )}
                {item.replyCount > 0 && (
                  <span aria-label={`评论 ${item.replyCount}`}><MessageOutlined /> {item.replyCount}</span>
                )}
              </span>
            </footer>
          )}
        </div>
      </article>
    );
  }

  if (item.type === 'topic') {
    const image = item.cover || item.images[0] || '';
    const title = item.title || item.text || '';
    const desc = item.title && item.text ? item.text : '';
    const topicBooks = item.books.filter((book) => book.cover).slice(0, 3);
    const hasStats = item.diggCount > 0 || item.replyCount > 0;
    return (
      <article
        className={`pl-card cm-card cm-card-topic${canOpen ? ' clickable' : ''}`}
        role={canOpen ? 'button' : undefined}
        tabIndex={canOpen ? 0 : undefined}
        onClick={open}
        onKeyDown={onKeyDown}
      >
        {(image || title) && (
          <div className={`pl-post-media${image ? '' : ' text-only'}`}>
            {image ? (
              <SafeImage
                src={image}
                alt=""
                className="pl-post-media-img"
                fallback={<CardTextCover item={{ ...item, title }} tone={tone} />}
              />
            ) : (
              <CardTextCover item={{ ...item, title }} tone={tone} />
            )}
            <span className="cm-kind-badge">话题</span>
          </div>
        )}
        <div className="pl-card-body">
          {title && <h2 className="pl-post-title">{title}</h2>}
          {desc && <p className="cm-desc">{desc}</p>}
          {topicBooks.length > 0 && (
            <div className="cm-topic-books" aria-label="话题书卡">
              {topicBooks.map((book, index) => (
                <span className="cm-topic-book" key={`${book.id || book.title}-${index}`}>
                  <span className="cm-topic-book-cover">
                    <SafeImage src={book.cover} alt="" />
                  </span>
                  <span className="cm-topic-book-title">{book.title}</span>
                </span>
              ))}
            </div>
          )}
          {hasStats && (
            <footer className="pl-post-meta">
              {item.diggCount > 0 ? (
                <span className="cm-topic-heat">
                  <FireOutlined /> {item.diggCount} 热度
                </span>
              ) : <span className="cm-meta-spacer" />}
              {item.replyCount > 0 && (
                <span className="pl-post-engage">
                  <span aria-label={`讨论 ${item.replyCount}`}><MessageOutlined /> {item.replyCount}</span>
                </span>
              )}
            </footer>
          )}
        </div>
      </article>
    );
  }

  if (item.type === 'forum') {
    const image = item.cover || item.images[0] || '';
    const title = item.title || item.forumTitle || '';
    const hasStats = item.diggCount > 0 || item.replyCount > 0;
    return (
      <article
        className={`pl-card cm-card cm-card-forum${canOpen ? ' clickable' : ''}`}
        role={canOpen ? 'button' : undefined}
        tabIndex={canOpen ? 0 : undefined}
        onClick={open}
        onKeyDown={onKeyDown}
      >
        {(image || title) && (
          <div className={`pl-post-media cm-forum-media${image ? '' : ' text-only'}`}>
            {image ? (
              <SafeImage
                src={image}
                alt=""
                className="pl-post-media-img"
                fallback={<CardTextCover item={{ ...item, title }} tone={tone} />}
              />
            ) : (
              <CardTextCover item={{ ...item, title }} tone={tone} />
            )}
            <span className="cm-kind-badge">圈子</span>
          </div>
        )}
        <div className="pl-card-body">
          {title && <h2 className="pl-post-title">{title}</h2>}
          {item.text && <p className="cm-desc">{item.text}</p>}
          {(item.authorName || hasStats) && (
            <footer className="pl-post-meta">
              {item.authorName ? (
                <span className="pl-post-author">
                  <NameAvatar name={item.authorName} src={item.authorAvatar} size={20} />
                  <span>{item.authorName}</span>
                </span>
              ) : <span className="cm-meta-spacer" />}
              {hasStats && (
                <span className="pl-post-engage">
                  {item.diggCount > 0 && (
                    <span aria-label={`点赞 ${item.diggCount}`}><LikeOutlined /> {item.diggCount}</span>
                  )}
                  {item.replyCount > 0 && (
                    <span aria-label={`讨论 ${item.replyCount}`}><MessageOutlined /> {item.replyCount}</span>
                  )}
                </span>
              )}
            </footer>
          )}
        </div>
      </article>
    );
  }

  // post
  const image = item.images[0] || item.cover;
  const displayTitle = item.title.trim() || item.text.trim();
  const tags = item.tags.slice(0, 3);
  const textOnly = !image && !!displayTitle;
  const hasEngagement = item.diggCount > 0 || item.replyCount > 0;
  return (
    <article
      className={`pl-card pl-post-card cm-card cm-card-post${canOpen ? ' clickable' : ''}`}
      role={canOpen ? 'button' : undefined}
      tabIndex={canOpen ? 0 : undefined}
      onClick={open}
      onKeyDown={onKeyDown}
    >
      {(image || textOnly) && (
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
      )}
      <div className="pl-card-body">
        {displayTitle && <h2 className="cm-post-title">{displayTitle}</h2>}
        {tags.length > 0 && (
          <div className="cm-tags">
            {tags.map((tag, index) => (
              <span className="cm-tag" key={`${tag}-${index}`}>#{tag}</span>
            ))}
          </div>
        )}
        {(item.authorName || hasEngagement) && (
          <footer className="pl-post-meta">
            {item.authorName ? (
              <span className="pl-post-author">
                <NameAvatar name={item.authorName} src={item.authorAvatar} size={20} />
                <span>{item.authorName}</span>
              </span>
            ) : <span className="cm-meta-spacer" />}
            {hasEngagement && (
              <span className="pl-post-engage">
                {item.diggCount > 0 && (
                  <span aria-label={`点赞 ${item.diggCount}`}><LikeOutlined /> {item.diggCount}</span>
                )}
                {item.replyCount > 0 && (
                  <span aria-label={`评论 ${item.replyCount}`}><MessageOutlined /> {item.replyCount}</span>
                )}
              </span>
            )}
          </footer>
        )}
      </div>
    </article>
  );
}
