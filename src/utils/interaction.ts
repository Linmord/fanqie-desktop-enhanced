export interface LikeState {
  liked: boolean;
  count: number;
}

/** 乐观切换点赞状态：立即翻转并 ±1，数量不为负 */
export function optimisticLikeToggle(previous: LikeState): LikeState {
  const liked = !previous.liked;
  return {
    liked,
    count: Math.max(0, previous.count + (liked ? 1 : -1)),
  };
}

/** 写接口成功后按返回校正状态；接口未返回计数时基于操作前状态推算 */
export function resolveLikeToggle(
  previous: LikeState,
  result: { liked: boolean; likeCount?: number },
): LikeState {
  const delta = result.liked === previous.liked ? 0 : result.liked ? 1 : -1;
  return {
    liked: result.liked,
    count: result.likeCount !== undefined
      ? Math.max(0, result.likeCount)
      : Math.max(0, previous.count + delta),
  };
}
