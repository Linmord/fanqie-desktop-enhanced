export interface CategoryGroup {
  id: string;
  name: string;
  children: { id: string; name: string }[];
}

export interface RankMoldOption {
  id: string;
  label: string;
}

/** 榜单 mold：2=阅读榜，1=新书榜（与官网排行路径 性别_榜单_分类 一致） */
export const RANK_MOLDS: readonly RankMoldOption[] = [
  { id: '2', label: '阅读榜' },
  { id: '1', label: '新书榜' },
];

export const DEFAULT_RANK_MOLD = '2';

/** 构造官网排行 rankId：性别_榜单_分类，如 1_2_1141 */
export function buildRankId(genderId: string, moldId: string, categoryId: string): string {
  return [genderId, moldId, categoryId].map((part) => String(part ?? '').trim()).join('_');
}

/** 某个频道下默认选中的第一个分类 id */
export function pickDefaultCategory(group?: CategoryGroup | null): string {
  return group?.children?.[0]?.id ?? '';
}

/** 只保留有 id/name/children 的合法频道，避免后端异常数据把页面打崩 */
export function sanitizeCategoryGroups(raw: unknown): CategoryGroup[] {
  if (!Array.isArray(raw)) return [];
  const out: CategoryGroup[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const g = item as { id?: unknown; name?: unknown; children?: unknown };
    if (g.id == null || typeof g.name !== 'string') continue;
    const children = Array.isArray(g.children)
      ? g.children
          .filter((c): c is { id: string | number; name: string } =>
            !!c && typeof c === 'object' && (c as { id?: unknown }).id != null
            && typeof (c as { name?: unknown }).name === 'string')
          .map((c) => ({ id: String(c.id), name: c.name }))
      : [];
    out.push({ id: String(g.id), name: g.name, children });
  }
  return out;
}
