import type { Book } from '@/types';

export interface PageResultLike {
  books: Book[];
  total?: number;
  hasMore?: boolean;
}

/** 没有 hasMore/total 时的兜底页大小：一页不足 20 条就认为到底了 */
export const FALLBACK_PAGE_SIZE = 20;

/** 按 id 合并去重，保留先出现的顺序 */
export function mergeBooks(existing: readonly Book[], incoming: readonly Book[]): Book[] {
  const seen = new Set<string>();
  const out: Book[] = [];
  for (const b of existing) {
    if (!b || !b.id || seen.has(b.id)) continue;
    seen.add(b.id);
    out.push(b);
  }
  for (const b of incoming) {
    if (!b || !b.id || seen.has(b.id)) continue;
    seen.add(b.id);
    out.push(b);
  }
  return out;
}

/**
 * 是否还有下一页：优先用后端 hasMore；其次用 total 判断；
 * 都没有时按本页条数兜底（不足 20 条 / 空页即停）。
 */
export function resolveHasMore(
  result: { hasMore?: boolean; total?: number },
  accumulatedCount: number,
  receivedCount: number,
): boolean {
  if (typeof result.hasMore === 'boolean') return result.hasMore;
  if (typeof result.total === 'number' && Number.isFinite(result.total) && result.total > 0) {
    return accumulatedCount < result.total;
  }
  return receivedCount >= FALLBACK_PAGE_SIZE;
}

/**
 * 合并一页结果并判断是否还能继续加载：
 * 空页或本页没有任何新书（后端忽略 page 反复返回同一批）都直接判停，避免无限“加载更多”。
 */
export function mergeBookPage(
  existing: readonly Book[],
  incoming: readonly Book[],
  result?: { hasMore?: boolean; total?: number },
): { books: Book[]; added: number; hasMore: boolean } {
  const list = Array.isArray(incoming) ? incoming : [];
  const books = mergeBooks(existing, list);
  const added = books.length - existing.length;
  if (list.length === 0 || added === 0) {
    return { books, added, hasMore: false };
  }
  return {
    books,
    added,
    hasMore: resolveHasMore(result || {}, books.length, list.length),
  };
}
