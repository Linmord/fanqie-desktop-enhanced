import type { CircleSyncResult, SyncedCircle } from '@/types';

function toText(value: unknown): string {
  if (typeof value === 'string') return value;
  if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  return '';
}

function toCount(value: unknown): number {
  if (typeof value === 'number') return Number.isFinite(value) && value > 0 ? Math.floor(value) : 0;
  if (typeof value === 'string' && value.trim() !== '') {
    const n = Number(value);
    return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
  }
  return 0;
}

function toBool(value: unknown): boolean {
  if (typeof value === 'boolean') return value;
  if (typeof value === 'number') return value !== 0;
  if (typeof value === 'string') {
    const t = value.trim().toLowerCase();
    return t === 'true' || t === '1' || t === 'yes';
  }
  return false;
}

export function normalizeSyncedCircle(raw: unknown): SyncedCircle | null {
  if (!raw || typeof raw !== 'object') return null;
  const src = raw as Record<string, unknown>;
  const id = toText(src.id ?? src.forumId ?? src.forum_id).trim();
  const name = toText(src.name ?? src.title ?? src.forumName ?? src.forum_name).trim();
  if (!id && !name) return null;
  return {
    id: id || name,
    name: name || '圈子',
    avatar: toText(src.avatar ?? src.cover).trim(),
    description: toText(src.description ?? src.intro).trim(),
    memberCount: toCount(src.memberCount ?? src.member_count),
    postCount: toCount(src.postCount ?? src.post_count),
    discussionCount: toCount(src.discussionCount ?? src.discussion_count),
    viewCount: toCount(src.viewCount ?? src.view_count),
    updatedAt: toCount(src.updatedAt ?? src.updated_at),
    schema: toText(src.schema),
  };
}

/** 归一化 circleSync 返回：空/非法条目过滤，cursor 为空时强制停止加载 */
export function normalizeCircleSync(raw: unknown): CircleSyncResult {
  const src = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const rawItems = Array.isArray(src.items) ? src.items : (Array.isArray(src.circles) ? src.circles : []);
  const items = rawItems
    .map(normalizeSyncedCircle)
    .filter((item): item is SyncedCircle => !!item);
  const cursor = toText(src.cursor);
  const totalRaw = toCount(src.total);
  return {
    items,
    cursor,
    hasMore: toBool(src.hasMore ?? src.has_more) && items.length > 0 && cursor !== '',
    total: totalRaw > 0 ? totalRaw : items.length,
  };
}

/** circleSync 分页合并：按 id 去重，cursor 不前进或空页停止 */
export function mergeCircleSyncPage(
  prevItems: readonly SyncedCircle[],
  prevCursor: string,
  res: CircleSyncResult,
): { items: SyncedCircle[]; cursor: string; hasMore: boolean; total: number } {
  const seen = new Set(prevItems.map((item) => item.id || item.name));
  const appended: SyncedCircle[] = [];
  for (const item of res.items) {
    const key = item.id || item.name;
    if (key && seen.has(key)) continue;
    if (key) seen.add(key);
    appended.push(item);
  }
  const cursor = res.cursor || prevCursor;
  const advanced = cursor !== '' && cursor !== prevCursor;
  return {
    items: [...prevItems, ...appended],
    cursor,
    hasMore: res.hasMore && res.items.length > 0 && appended.length > 0 && advanced,
    total: Math.max(res.total || 0, prevItems.length + appended.length),
  };
}

/** 圈子条目主文案（统计行：成员/讨论） */
export function syncedCircleMeta(circle: SyncedCircle): string {
  const parts: string[] = [];
  if (circle.memberCount && circle.memberCount > 0) parts.push(`${formatCompact(circle.memberCount)}成员`);
  if (circle.discussionCount && circle.discussionCount > 0) parts.push(`${formatCompact(circle.discussionCount)}讨论`);
  return parts.join(' · ');
}

function formatCompact(n: number): string {
  if (!Number.isFinite(n) || n <= 0) return '0';
  if (n >= 10000) {
    const w = n / 10000;
    const fixed = w >= 100 ? String(Math.round(w)) : w.toFixed(1).replace(/\.0$/, '');
    return `${fixed}万`;
  }
  return String(Math.floor(n));
}
