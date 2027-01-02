/**
 * 「我的」只读聚合页的纯逻辑：计数格式化、入口列表与版本文案。
 * 所有计数拿不到时统一显示「—」，不伪造任何数字。
 */

export interface MeCounts {
  history: number | null;
  bookshelf: number | null;
  unread: number | null;
}

export type MeEntryKey =
  | 'messages'
  | 'history'
  | 'bookshelf'
  | 'downloads'
  | 'community'
  | 'settings';

export interface MeEntry {
  key: MeEntryKey;
  label: string;
  description: string;
  to: string;
  countText: string;
}

export const ME_VERSION_NOTE = '对齐番茄 APP Ver 7.5.1';

/** 只接受非负有限数字（或可转成数字的字符串），其余返回 null */
export function normalizeCount(value: unknown): number | null {
  if (typeof value === 'number') {
    return Number.isFinite(value) && value >= 0 ? Math.floor(value) : null;
  }
  if (typeof value === 'string' && value.trim() !== '') {
    const parsed = Number(value);
    return Number.isFinite(parsed) && parsed >= 0 ? Math.floor(parsed) : null;
  }
  return null;
}

export function formatCountText(value: unknown, unit: string): string {
  const n = normalizeCount(value);
  return n === null ? '—' : `${n} ${unit}`;
}

export function formatUnreadText(value: unknown): string {
  const n = normalizeCount(value);
  if (n === null) return '—';
  if (n === 0) return '暂无未读';
  return n > 99 ? '99+ 条未读' : `${n} 条未读`;
}

/** 从 messageCenter 归一化结果里取真实未读总数；字段缺失返回 null */
export function resolveUnreadTotal(center: unknown): number | null {
  if (!center || typeof center !== 'object') return null;
  const unread = (center as { unread?: unknown }).unread;
  if (!unread || typeof unread !== 'object') return null;
  return normalizeCount((unread as { total?: unknown }).total);
}

export function formatVersionLabel(version: string): string {
  const value = String(version ?? '').trim();
  return value ? `v${value}` : '—';
}

/**
 * 快捷入口只包含有真实数据来源/页面的项：
 * 不展示金币、余额、商城、福利等没有数据来源的内容。
 */
export function buildMeEntries(counts: Partial<MeCounts> = {}): MeEntry[] {
  return [
    {
      key: 'messages',
      label: '消息中心',
      description: '评论、话题与群聊',
      to: '/messages',
      countText: formatUnreadText(counts.unread),
    },
    {
      key: 'history',
      label: '浏览历史',
      description: '最近阅读与观看',
      to: '/history',
      countText: formatCountText(counts.history, '条'),
    },
    {
      key: 'bookshelf',
      label: '书架',
      description: '收藏的书与追更',
      to: '/bookshelf',
      countText: formatCountText(counts.bookshelf, '本'),
    },
    {
      key: 'downloads',
      label: '离线下载',
      description: '本机缓存与下载任务',
      to: '/downloads',
      countText: '',
    },
    {
      key: 'community',
      label: '社区广场',
      description: '书友讨论与话题',
      to: '/community',
      countText: '',
    },
    {
      key: 'settings',
      label: '设置',
      description: '外观、存储与设备',
      to: '/settings',
      countText: '',
    },
  ];
}
