import type { BookReview } from '@/types';

/** 详情页热门书评预览条数：约 3 条紧凑行，总高度控制在 150–220px 以内 */
export const HOT_REVIEW_PREVIEW_LIMIT = 3;
/** 预览卡片里配图缩略图边长（px），绝不铺大图 */
export const HOT_REVIEW_THUMB_SIZE = 40;

/** 评分星数归一化到 0–5 的整数；缺失/非法返回 0（不显示星级小标） */
export function reviewStarCount(stars?: number): number {
  if (typeof stars !== 'number' || !Number.isFinite(stars)) return 0;
  return Math.max(0, Math.min(5, Math.round(stars)));
}

/** 预览行最多取 max 张非空缩略图地址（默认 1 张，40px 小图） */
export function reviewPreviewThumbnails(review: Pick<BookReview, 'images'>, max = 1): string[] {
  if (max <= 0 || !Array.isArray(review.images)) return [];
  return review.images.filter((src): src is string => typeof src === 'string' && src.trim() !== '').slice(0, max);
}

/** 热门书评预览列表：只取前 limit 条有效项 */
export function hotReviewPreviewItems(reviews: readonly BookReview[], limit = HOT_REVIEW_PREVIEW_LIMIT): BookReview[] {
  if (limit <= 0 || !Array.isArray(reviews)) return [];
  return reviews.filter((item): item is BookReview => !!item).slice(0, limit);
}

/** 「展开全部书评」旁的条数小标：没有可靠总数时不显示括号 */
export function hotReviewTotalSuffix(total: number | null | undefined): string {
  if (typeof total !== 'number' || !Number.isFinite(total) || total <= 0) return '';
  return `（${Math.floor(total)}）`;
}
