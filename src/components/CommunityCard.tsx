import type { KeyboardEvent, ReactNode } from 'react';
import { HeartOutlined, MessageOutlined } from '@ant-design/icons';
import NameAvatar from '@/components/NameAvatar';
import SafeImage from '@/components/SafeImage';
import { textCover } from '@/services/messagesApi';
import {
  cleanCommunityText,
  formatCommunityCount,
  type CommunityCard as CommunityCardData,
} from '@/services/communityApi';

interface CommunityCardProps {
  item: CommunityCardData;
  tone?: number;
  clickable?: boolean;
  onOpen?: (item: CommunityCardData) => void;
  /** 搜索页传入关键词，用于标题高亮与话题搜索卡的统计文案 */
  highlight?: string;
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

function HighlightText({ text, query }: { text: string; query?: string }) {
  const source = String(text || '');
  const needle = (query || '').trim();
  if (!source || !needle) return <>{source}</>;
  const lowerSource = source.toLowerCase();
  const lowerNeedle = needle.toLowerCase();
  const parts: ReactNode[] = [];
  let from = 0;
  let index = lowerSource.indexOf(lowerNeedle, from);
  let key = 0;
  while (index >= 0) {
    if (index > from) parts.push(source.slice(from, index));
    parts.push(
      <mark className="cm-highlight" key={`hl-${key}`}>
        {source.slice(index, index + needle.length)}
      </mark>,
    );
    key += 1;
    from = index + needle.length;
    index = lowerSource.indexOf(lowerNeedle, from);
  }
  if (from < source.length) parts.push(source.slice(from));
  return <>{parts}</>;
}

function topicPostCount(item: CommunityCardData): number {
  return item.postCount > 0 ? item.postCount : 0;
}

function topicDiscussCount(item: CommunityCardData): number {
  return item.discussCount > 0 ? item.discussCount : 0;
}

/**
 * 社区广场通用卡片：post / booklist / topic / forum。
 * 空壳卡片在归一化层已被过滤；这里只渲染真实内容，并隐藏 0 值统计。
 */
export default function CommunityCard({ item, tone = 0, clickable = false, onOpen, highlight }: CommunityCardProps) {
  const canOpen = clickable && !!onOpen && !!item.id;
  const searchMode = typeof highlight === 'string' && highlight.trim() !== '';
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

  if (item.type === 'booklist' || item.type === 'topic') {
    const isTopic = item.type === 'topic';
    const heroCover = item.cover
      || item.images[0]
      || item.books.find((book) => book.cover)?.cover
      || '';
    const text = cleanCommunityText(item.text);
    const title = item.title || text || item.books[0]?.title || '';
    const desc = item.title && text && text !== item.title ? text : '';
    const tags = item.tags.slice(0, 2);
    const listedBooks = item.books.slice(0, 3);
    const searchTopic = searchMode && isTopic;
    const posts = topicPostCount(item);
    const discuss = topicDiscussCount(item);
    const showDiscuss = discuss > 0 && discuss !== posts;
    const hasFooter = !!(item.authorName || posts > 0 || showDiscuss || item.diggCount > 0);
    const badge = isTopic ? '话题' : '书单';
    return (
      <article
        className={`pl-card pl-group-card cm-card cm-card-${item.type}${searchTopic ? ' cm-card-search-topic' : ''}${canOpen ? ' clickable' : ''}`}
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
              fallback={<CardTextCover item={{ ...item, title }} tone={tone + 1} />}
            />
          ) : (
            <CardTextCover item={{ ...item, title }} tone={tone + 1} />
          )}
          {searchMode && <span className="cm-kind-badge">{badge}</span>}
        </div>
        <div className="pl-card-body">
          {title && (
            <h2 className="pl-post-title">
              <HighlightText text={title} query={searchMode ? highlight : undefined} />
            </h2>
          )}
          {desc && <p className="cm-desc">{desc}</p>}
          {tags.length > 0 && (
            <div className="cm-card-tags">
              {tags.map((tag, index) => (
                <span className="cm-card-tag" key={`${tag}-${index}`}>#{tag}</span>
              ))}
            </div>
          )}
          {!searchMode && listedBooks.length > 0 && (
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
          {searchTopic ? (
            (posts > 0 || showDiscuss) && (
              <footer className="pl-post-meta">
                <span className="cm-topic-search-stats">
                  {posts > 0 && <span>{formatCommunityCount(posts)}个帖子</span>}
                  {posts > 0 && showDiscuss && <span className="cm-dot">·</span>}
                  {showDiscuss && <span>{formatCommunityCount(discuss)}人讨论</span>}
                </span>
              </footer>
            )
          ) : hasFooter ? (
            <footer className="pl-post-meta">
              {item.authorName ? (
                <span className="pl-post-author">
                  <NameAvatar name={item.authorName} src={item.authorAvatar} size={20} />
                  <span>{item.authorName}</span>
                </span>
              ) : <span className="cm-meta-spacer" />}
              <span className="pl-post-engage">
                {posts > 0 && <span className="cm-topic-posts">{formatCommunityCount(posts)}条推书帖</span>}
                {showDiscuss && posts <= 0 && (
                  <span aria-label={`讨论 ${discuss}`}><MessageOutlined /> {formatCommunityCount(discuss)}</span>
                )}
                {item.diggCount > 0 && (
                  <span aria-label={`点赞 ${item.diggCount}`}><HeartOutlined /> {formatCommunityCount(item.diggCount)}</span>
                )}
              </span>
            </footer>
          ) : null}
        </div>
      </article>
    );
  }

  if (item.type === 'forum') {
    const image = item.cover || item.images[0] || '';
    const title = item.title || item.forumTitle || '';
    const hasStats = item.diggCount > 0 || item.replyCount > 0;
    const text = cleanCommunityText(item.text);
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
            {searchMode && <span className="cm-kind-badge">圈子</span>}
          </div>
        )}
        <div className="pl-card-body">
          {title && (
            <h2 className="pl-post-title">
              <HighlightText text={title} query={searchMode ? highlight : undefined} />
            </h2>
          )}
          {text && <p className="cm-desc">{text}</p>}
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
                    <span aria-label={`点赞 ${item.diggCount}`}><HeartOutlined /> {formatCommunityCount(item.diggCount)}</span>
                  )}
                  {item.replyCount > 0 && (
                    <span aria-label={`讨论 ${item.replyCount}`}><MessageOutlined /> {formatCommunityCount(item.replyCount)}</span>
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
  const title = item.title.trim();
  const text = cleanCommunityText(item.text);
  const displayTitle = title || text;
  const excerpt = title && text && text !== title ? text : '';
  const tags = item.tags.slice(0, 3);
  const hasEngagement = item.diggCount > 0;

  if (!image) {
    return (
      <article
        className={`pl-card pl-post-card cm-card cm-card-post cm-card-text${canOpen ? ' clickable' : ''}`}
        role={canOpen ? 'button' : undefined}
        tabIndex={canOpen ? 0 : undefined}
        onClick={open}
        onKeyDown={onKeyDown}
      >
        <div className="pl-card-body">
          <div className="cm-text-card">
            {displayTitle && (
              <h2 className="cm-text-card-title">
                <HighlightText text={displayTitle} query={searchMode ? highlight : undefined} />
              </h2>
            )}
            {excerpt && <p className="cm-text-card-excerpt">{excerpt}</p>}
          </div>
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
                  <span aria-label={`点赞 ${item.diggCount}`}><HeartOutlined /> {formatCommunityCount(item.diggCount)}</span>
                </span>
              )}
            </footer>
          )}
        </div>
      </article>
    );
  }

  return (
    <article
      className={`pl-card pl-post-card cm-card cm-card-post${canOpen ? ' clickable' : ''}`}
      role={canOpen ? 'button' : undefined}
      tabIndex={canOpen ? 0 : undefined}
      onClick={open}
      onKeyDown={onKeyDown}
    >
      <div className="pl-post-media">
        <SafeImage
          src={image}
          alt=""
          className="pl-post-media-img"
          fallback={<CardTextCover item={item} tone={tone} />}
        />
      </div>
      <div className="pl-card-body">
        {displayTitle && (
          <h2 className="cm-post-title">
            <HighlightText text={displayTitle} query={searchMode ? highlight : undefined} />
          </h2>
        )}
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
                <span aria-label={`点赞 ${item.diggCount}`}><HeartOutlined /> {formatCommunityCount(item.diggCount)}</span>
              </span>
            )}
          </footer>
        )}
      </div>
    </article>
  );
}
