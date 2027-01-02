import type { BookReview, BookReviewReply, BookReviewRepliesResult, BookReviewLikeResult } from '@/types';

/** 书评点赞乐观更新：只改 liked/likedCount，计数不低于 0 */
export function applyOptimisticReviewLike(
  review: BookReview,
  liked: boolean,
): BookReview {
  const current = typeof review.likedCount === 'number' && Number.isFinite(review.likedCount)
    ? Math.max(0, Math.floor(review.likedCount))
    : 0;
  const wasLiked = review.liked === true;
  let nextCount = current;
  if (liked && !wasLiked) nextCount = current + 1;
  else if (!liked && wasLiked) nextCount = Math.max(0, current - 1);
  else if (typeof review.likedCount !== 'number') nextCount = liked ? 1 : 0;
  return { ...review, liked, likedCount: nextCount };
}

/** 用后端 bookReviewLike 返回校准本地书评的 liked/likedCount */
export function applyReviewLikeResult(
  review: BookReview,
  result: Partial<BookReviewLikeResult> | null | undefined,
  fallbackLiked: boolean,
): BookReview {
  const liked = typeof result?.liked === 'boolean' ? result.liked : fallbackLiked;
  const count = typeof result?.likedCount === 'number' && Number.isFinite(result.likedCount)
    ? Math.max(0, Math.floor(result.likedCount))
    : review.likedCount;
  return { ...review, liked, likedCount: count };
}

/** 在列表里按 id 替换一条书评（找不到则原样返回新数组） */
export function replaceReviewById(list: readonly BookReview[], next: BookReview): BookReview[] {
  return list.map((item) => (item.id === next.id ? next : item));
}

/** 书评作者 userId（兼容顶层与 user 对象） */
export function reviewAuthorId(review: Pick<BookReview, 'userId' | 'user'> | null | undefined): string {
  if (!review) return '';
  return String(review.userId || review.user?.userId || review.user?.id || '').trim();
}

/** 书评详情路径 */
export function reviewDetailPath(bookId: string, reviewId: string): string {
  return `/book/${encodeURIComponent(bookId)}/review/${encodeURIComponent(reviewId)}`;
}

/** 用户主页路径：空 userId 返回本人 /user */
export function userProfilePath(userId?: string | null): string {
  const id = String(userId ?? '').trim();
  return id ? `/user/${encodeURIComponent(id)}` : '/user';
}

/** 书评回复分页合并：按 id 去重，cursor 不前进时停止加载 */
export function mergeReviewReplyPage(
  prevItems: readonly BookReviewReply[],
  res: BookReviewRepliesResult | null | undefined,
  prevCursor = '',
): { items: BookReviewReply[]; cursor: string; hasMore: boolean; total: number | null } {
  const incoming = Array.isArray(res?.items) ? res!.items.filter((item) => item && item.id) : [];
  const seen = new Set(prevItems.map((item) => item.id));
  const appended: BookReviewReply[] = [];
  for (const item of incoming) {
    if (seen.has(item.id)) continue;
    seen.add(item.id);
    appended.push(item);
  }
  const cursor = String(res?.cursor ?? '');
  const cursorAdvanced = cursor !== '' && cursor !== prevCursor;
  const more = res?.hasMore === true && incoming.length > 0 && appended.length > 0 && cursorAdvanced;
  const totalRaw = res?.total;
  const total = typeof totalRaw === 'number' && Number.isFinite(totalRaw) && totalRaw >= 0
    ? Math.floor(totalRaw)
    : null;
  return {
    items: [...prevItems, ...appended],
    cursor: cursor || prevCursor,
    hasMore: more,
    total,
  };
}

/** 回复对象展示：回复给谁（若有） */
export function replyTargetText(reply: Pick<BookReviewReply, 'replyTo'> | null | undefined): string {
  const name = String(reply?.replyTo?.nickname || '').trim();
  return name ? `回复 @${name}` : '';
}

/** 回复作者展示名 */
export function replyAuthorName(reply: Pick<BookReviewReply, 'user'> | null | undefined): string {
  const name = String(reply?.user?.name || reply?.user?.nickname || '').trim();
  return name || '匿名用户';
}

/** 回复作者 userId */
export function replyAuthorId(reply: Pick<BookReviewReply, 'userId' | 'user'> | null | undefined): string {
  if (!reply) return '';
  return String(reply.userId || reply.user?.userId || reply.user?.id || '').trim();
}
