import { LikeOutlined, MessageOutlined } from '@ant-design/icons';
import NameAvatar from '@/components/NameAvatar';
import SafeImage from '@/components/SafeImage';
import { postStats, textCover, type FeedItem } from '@/services/messagesApi';

interface FeedPostCardProps {
  item: FeedItem;
  /** 无图封面渐变色调 */
  tone?: number;
  clickable?: boolean;
  onOpen?: () => void;
  /** 标题/正文都为空时的兜底文案 */
  titleFallback?: string;
  authorFallback?: string;
}

function TextCover({
  item,
  tone = 0,
  fallback,
}: {
  item: FeedItem;
  tone?: number;
  fallback: string;
}) {
  const text = textCover(item.title, item.text) || fallback;
  return (
    <span className={`pl-text-cover pl-tone-${(tone % 4) + 1}`}>
      <span className="pl-text-cover-inner">{text}</span>
    </span>
  );
}

/**
 * 双列瀑布流帖子卡片（广场 / 圈子页共用样式与信息结构）。
 * 图片取 images[0] 或 cover；无图或加载失败时显示文字封面。
 */
export default function FeedPostCard({
  item,
  tone = 0,
  clickable = false,
  onOpen,
  titleFallback = '广场动态',
  authorFallback = '广场用户',
}: FeedPostCardProps) {
  const stats = postStats(item);
  const displayTitle = item.title.trim() || item.text.trim() || titleFallback;
  const image = item.images[0] || item.cover;
  const canOpen = clickable && !!onOpen;

  return (
    <article
      className={`pl-card pl-post-card${canOpen ? ' clickable' : ''}`}
      role={canOpen ? 'button' : undefined}
      tabIndex={canOpen ? 0 : undefined}
      onClick={() => canOpen && onOpen?.()}
      onKeyDown={(event) => {
        if (!canOpen) return;
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          onOpen?.();
        }
      }}
    >
      <div className={`pl-post-media${image ? '' : ' text-only'}`}>
        {image ? (
          <SafeImage
            src={image}
            alt=""
            className="pl-post-media-img"
            fallback={<TextCover item={item} tone={tone} fallback={titleFallback} />}
          />
        ) : (
          <TextCover item={item} tone={tone} fallback={titleFallback} />
        )}
      </div>
      <div className="pl-card-body">
        <h2 className="pl-post-title">{displayTitle}</h2>
        <footer className="pl-post-meta">
          <span className="pl-post-author">
            <NameAvatar name={item.authorName} src={item.authorAvatar} size={20} />
            <span>{item.authorName || authorFallback}</span>
          </span>
          <span className="pl-post-engage">
            <span aria-label={`点赞 ${stats.diggCount}`}><LikeOutlined /> {stats.diggCount}</span>
            <span aria-label={`评论 ${stats.replyCount}`}><MessageOutlined /> {stats.replyCount}</span>
          </span>
        </footer>
      </div>
    </article>
  );
}
