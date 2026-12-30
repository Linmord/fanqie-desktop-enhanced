export interface LikeState {
  liked: boolean;
  count: number;
}

/** 计算乐观更新后的点赞态与计数：点赞 +1，取消 -1 且不低于 0 */
export function optimisticLike(state: LikeState, next: boolean): LikeState {
  return {
    liked: next,
    count: Math.max(0, state.count + (next ? 1 : -1)),
  };
}

export interface LikeAttempt {
  ok: boolean;
  /** 上一次请求还在途，本次点击被并发保护直接忽略 */
  skipped?: boolean;
  next?: boolean;
  state: LikeState;
  error?: unknown;
}

export interface CommentLikeController {
  readonly state: LikeState;
  readonly pending: boolean;
  /** 列表刷新后同步上游值；请求在途时忽略，避免覆盖乐观态 */
  reset(next: LikeState): void;
  /**
   * 点击点赞/取消：同步 pending 锁拦住连点（不等 React 重渲染），
   * 先乐观更新并通知 UI，失败回滚到点击前状态并触发 onError。
   */
  toggle(
    digg: (like: boolean) => Promise<unknown>,
    onError?: (err: unknown, next: boolean) => void,
  ): Promise<LikeAttempt>;
}

export function createCommentLike(
  initial: LikeState,
  emit: (state: LikeState) => void,
): CommentLikeController {
  let state: LikeState = { ...initial };
  let pending = false;

  return {
    get state() {
      return state;
    },
    get pending() {
      return pending;
    },
    reset(next: LikeState) {
      if (pending) return;
      state = { ...next };
      emit(state);
    },
    async toggle(digg, onError) {
      if (pending) return { ok: false, skipped: true, state };
      pending = true;
      const prev = state;
      const next = !prev.liked;
      state = optimisticLike(prev, next);
      emit(state);
      try {
        await digg(next);
        return { ok: true, next, state };
      } catch (err) {
        state = prev;
        emit(state);
        onError?.(err, next);
        return { ok: false, next, error: err, state };
      } finally {
        pending = false;
      }
    },
  };
}
