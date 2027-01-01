export const SEARCH_HISTORY_KEY = 'fanqie.search.history.v1';
export const SEARCH_HISTORY_LIMIT = 12;

export interface HistoryStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

/** 搜索词规整：去掉首尾空白，连续空白压成一个空格 */
export function normalizeSearchQuery(raw: string): string {
  return String(raw ?? '').replace(/\s+/g, ' ').trim();
}

/** 记录一次搜索：去重（忽略大小写）、最新在前、最多保留 limit 条；空词不记 */
export function addSearchHistory(
  history: readonly string[],
  query: string,
  limit = SEARCH_HISTORY_LIMIT,
): string[] {
  const q = normalizeSearchQuery(query);
  if (!q) return [...history];
  const key = q.toLowerCase();
  const rest = history.filter((item) => normalizeSearchQuery(item).toLowerCase() !== key);
  return [q, ...rest].slice(0, Math.max(1, limit));
}

export function removeSearchHistory(history: readonly string[], query: string): string[] {
  const key = normalizeSearchQuery(query).toLowerCase();
  if (!key) return [...history];
  return history.filter((item) => normalizeSearchQuery(item).toLowerCase() !== key);
}

function defaultStorage(): HistoryStorage | null {
  try {
    return typeof localStorage !== 'undefined' ? localStorage : null;
  } catch {
    return null;
  }
}

/** 从 localStorage 读取历史；坏数据/无存储时返回空数组，不抛错 */
export function readSearchHistory(storage?: HistoryStorage | null): string[] {
  const store = storage === undefined ? defaultStorage() : storage;
  if (!store) return [];
  try {
    const raw = JSON.parse(store.getItem(SEARCH_HISTORY_KEY) || 'null');
    if (!Array.isArray(raw)) return [];
    const out: string[] = [];
    for (const item of raw) {
      if (typeof item !== 'string') continue;
      const q = normalizeSearchQuery(item);
      if (!q) continue;
      if (out.some((x) => x.toLowerCase() === q.toLowerCase())) continue;
      out.push(q);
      if (out.length >= SEARCH_HISTORY_LIMIT) break;
    }
    return out;
  } catch {
    return [];
  }
}

export function writeSearchHistory(
  history: readonly string[],
  storage?: HistoryStorage | null,
): void {
  const store = storage === undefined ? defaultStorage() : storage;
  if (!store) return;
  try {
    const clean = history
      .map(normalizeSearchQuery)
      .filter(Boolean)
      .slice(0, SEARCH_HISTORY_LIMIT);
    store.setItem(SEARCH_HISTORY_KEY, JSON.stringify(clean));
  } catch {
    /* 存不下就算了，历史不是关键数据 */
  }
}
