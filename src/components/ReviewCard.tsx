import { Image } from 'antd';
import { LikeFilled, LikeOutlined, MessageOutlined, StarFilled } from '@ant-design/icons';
import type { BookReview } from '@/types';
import NameAvatar from '@/components/NameAvatar';
import { imageSrc } from '@/utils/image';
import { formatReviewDurationTags, formatReviewTime } from '@/utils/reviewFormat';

interface Props {
  review: BookReview;
  /** 详情页预览：正文最多 4 行，卡片更紧凑 */
  compact?: boolean;
}

/** 只读书评卡片：不提供点赞/回复/写书评等写操作入口 */
export default function ReviewCard({ review, compact = false }: Props) {
  const name = review.user?.name?.trim() || '匿名读者';
  const avatar = review.user?.avatar || '';
  const time = formatReviewTime(review.timestamp);
  const durationTags = formatReviewDurationTags(review);
  const stars =
    typeof review.stars === 'number' && Number.isFinite(review.stars)
      ? Math.max(0, Math.min(5, Math.round(review.stars)))
      : 0;
  const images = (review.images || []).filter(Boolean);
  const likedCount = typeof review.likedCount === 'number' ? review.likedCount : null;
  const replyCount = typeof review.replyCount === 'number' ? review.replyCount : null;
  const showStats = review.liked === true || likedCount !== null || replyCount !== null;
  const showFoot = review.authorLiked || durationTags.length > 0 || showStats;

  return (
    <article className={`review-card${compact ? ' compact' : ''}`}>
      <div className="review-card-head">
        <NameAvatar
          name={name}
          src={avatar}
          size={compact ? 34 : 40}
          className="review-avatar"
        />
        <div className="review-card-who">
          <span className="review-name">{name}</span>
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

      {review.content && <p className="review-content">{review.content}</p>}

      {images.length > 0 && (
        <div className="review-images">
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
            {review.liked === true || likedCount !== null ? (
              <span className={`review-stat${review.liked ? ' liked' : ''}`}>
                {review.liked ? <LikeFilled /> : <LikeOutlined />}
                {likedCount !== null && <span>{likedCount}</span>}
              </span>
            ) : null}
            {replyCount !== null && (
              <span className="review-stat">
                <MessageOutlined />
                <span>{replyCount}</span>
              </span>
            )}
          </span>
        </div>
      )}
    </article>
  );
}
