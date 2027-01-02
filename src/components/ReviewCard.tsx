import { Image } from 'antd';
import { LikeFilled, LikeOutlined, MessageOutlined, StarFilled } from '@ant-design/icons';
import { useNavigate } from 'react-router-dom';
import type { BookReview } from '@/types';
import NameAvatar from '@/components/NameAvatar';
import { imageSrc } from '@/utils/image';
import { formatReviewDurationTags, formatReviewTime } from '@/utils/reviewFormat';
import { reviewAuthorId, userProfilePath } from '@/utils/reviewInteractions';

interface Props {
  review: BookReview;
  /** 详情页预览：正文最多 4 行，卡片更紧凑 */
  compact?: boolean;
  /** 点赞/取消点赞回调；不传则不展示可点击点赞按钮 */
  onLike?: (review: BookReview) => void;
  /** 点赞请求在途（防连点） */
  likedPending?: boolean;
  /** 点击正文/评论区入口打开书评详情 */
  onOpen?: (review: BookReview) => void;
  /** 在书评详情页自身使用时不重复展示打开入口 */
  hideOpen?: boolean;
}

/** 书评卡片：列表页可点赞、可点开详情看评论区；作者头像/昵称跳用户主页 */
export default function ReviewCard({
  review,
  compact = false,
  onLike,
  likedPending = false,
  onOpen,
  hideOpen = false,
}: Props) {
  const nav = useNavigate();
  const name = review.user?.name?.trim() || '匿名读者';
  const avatar = review.user?.avatar || '';
  const authorId = reviewAuthorId(review);
  const time = formatReviewTime(review.timestamp);
  const durationTags = formatReviewDurationTags(review);
  const stars =
    typeof review.stars === 'number' && Number.isFinite(review.stars)
      ? Math.max(0, Math.min(5, Math.round(review.stars)))
      : 0;
  const images = (review.images || []).filter(Boolean);
  const liked = review.liked === true;
  const likedCount = typeof review.likedCount === 'number' ? review.likedCount : null;
  const replyCount = typeof review.replyCount === 'number' ? review.replyCount : null;
  const showFoot = review.authorLiked || durationTags.length > 0 || likedCount !== null || replyCount !== null || !!onLike || (!!onOpen && !hideOpen);
  const canOpen = !!onOpen && !hideOpen;

  const openAuthor = (event: React.MouseEvent) => {
    if (!authorId) return;
    event.stopPropagation();
    nav(userProfilePath(authorId));
  };

  const openDetail = () => {
    if (canOpen) onOpen?.(review);
  };

  return (
    <article className={`review-card${compact ? ' compact' : ''}${canOpen ? ' clickable' : ''}`}>
      <div className="review-card-head">
        {authorId ? (
          <button
            type="button"
            className="review-author-link"
            onClick={openAuthor}
            aria-label={`查看 ${name} 的主页`}
          >
            <NameAvatar name={name} src={avatar} size={compact ? 34 : 40} className="review-avatar" />
          </button>
        ) : (
          <NameAvatar name={name} src={avatar} size={compact ? 34 : 40} className="review-avatar" />
        )}
        <div className="review-card-who">
          {authorId ? (
            <button type="button" className="review-name review-author-link" onClick={openAuthor}>
              {name}
            </button>
          ) : (
            <span className="review-name">{name}</span>
          )}
          <span className="review-meta">
            {time && <span className="review-time">{time}</span>}
            {stars > 0 && (
              <span className="review-stars" aria-label={`${stars} 星`}>
                {Array.from({ length: stars }, (_, index) => (
                  <StarFilled key={index} />
                ))}
              </span>
            )}
          </span>
        </div>
      </div>

      {review.content && (
        <p
          className={`review-content${canOpen ? ' review-content-clickable' : ''}`}
          onClick={openDetail}
        >
          {review.content}
        </p>
      )}

      {images.length > 0 && (
        <div className="review-images" onClick={(event) => event.stopPropagation()}>
          <Image.PreviewGroup>
            {images.map((url, index) => (
              <Image
                key={`${url}-${index}`}
                className="review-image"
                src={imageSrc(url)}
                preview={{ src: imageSrc(url) }}
                width={120}
                height={120}
                referrerPolicy="no-referrer"
                alt=""
              />
            ))}
          </Image.PreviewGroup>
        </div>
      )}

      {showFoot && (
        <div className="review-card-foot">
          {review.authorLiked && (
            <span className="review-tag author-liked">
              <LikeFilled /> 作者赞过
            </span>
          )}
          {durationTags.map((tag) => (
            <span key={tag} className="review-tag duration">
              {tag}
            </span>
          ))}
          <span className="review-card-stats">
            {onLike ? (
              <button
                type="button"
                className={`review-like-btn${liked ? ' liked' : ''}`}
                aria-pressed={liked}
                aria-label={liked ? '取消点赞' : '点赞'}
                disabled={likedPending}
                onClick={(event) => {
                  event.stopPropagation();
                  if (likedPending) return;
                  onLike(review);
                }}
              >
                {liked ? <LikeFilled /> : <LikeOutlined />}
                <span>{likedCount !== null ? likedCount : '赞'}</span>
              </button>
            ) : liked || likedCount !== null ? (
              <span className={`review-stat${liked ? ' liked' : ''}`}>
                {liked ? <LikeFilled /> : <LikeOutlined />}
                {likedCount !== null && <span>{likedCount}</span>}
              </span>
            ) : null}
            {canOpen ? (
              <button type="button" className="review-reply-btn" onClick={openDetail}>
                <MessageOutlined />
                <span>{replyCount !== null && replyCount > 0 ? `${replyCount} 条评论` : '查看评论区'}</span>
              </button>
            ) : replyCount !== null ? (
              <span className="review-stat">
                <MessageOutlined />
                <span>{replyCount}</span>
              </span>
            ) : null}
          </span>
        </div>
      )}
    </article>
  );
}
