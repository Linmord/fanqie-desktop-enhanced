/**
 * 搜索页热搜词纯逻辑：复用 communityHotSearch 的返回结构，
 * 仅在 available === true 且 items 非空时展示；静默过滤无效/重复标题。
 */

export const HOT_SEARCH_LIMIT = 10;

/**
 * 返回可点击的热搜词列表；不可用、字段缺失或没有有效词时返回空数组。
 * 不截断搜索词本身（点击要按完整词搜索），展示截断交给 CSS ellipsis。
 */
export function normalizeHotSearchWords(
  result: unknown,
  limit: number = HOT_SEARCH_LIMIT,
): string[] {
  if (!result || typeof result !== 'object') return [];
  const src = result as { available?: unknown; items?: unknown };
  if (src.available !== true || !Array.isArray(src.items)) return [];

  const max = Number.isFinite(limit) ? Math.max(0, Math.floor(limit)) : HOT_SEARCH_LIMIT;
  if (max === 0) return [];

  const seen = new Set<string>();
  const words: string[] = [];
  for (const item of src.items) {
    if (!item || typeof item !== 'object') continue;
    const raw = (item as { title?: unknown }).title;
    if (typeof raw !== 'string') continue;
    const word = raw.replace(/\s+/g, ' ').trim();
    if (!word) continue;
    const key = word.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    words.push(word);
    if (words.length >= max) break;
  }
  return words;
}

export function isHotSearchVisible(result: unknown): boolean {
  return normalizeHotSearchWords(result, 1).length > 0;
}
