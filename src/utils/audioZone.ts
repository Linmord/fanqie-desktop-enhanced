import type { Book, RankBoardMeta } from '@/types';

/** 听书专区展示顺序：先听书榜（固定），再书城听书推荐（可换一批） */
export const AUDIO_BOARD_ORDER = ['audio_hot', 'audio'] as const;

/** 从全部榜单里挑出听书相关榜，按固定顺序返回；缺失的自动跳过 */
export function selectAudioBoards(boards: readonly RankBoardMeta[]): RankBoardMeta[] {
  const byId = new Map<string, RankBoardMeta>();
  for (const b of boards) {
    if (b && b.id) byId.set(b.id, b);
  }
  const out: RankBoardMeta[] = [];
  for (const id of AUDIO_BOARD_ORDER) {
    const found = byId.get(id);
    if (found) out.push(found);
  }
  return out;
}

/**
 * 发现页的「听书榜」区块只取听书热度榜（audio_hot）这一个核心榜单，
 * 不再把「书城听书推荐」单拉一栏凑数；后端未下发该榜时返回 null，由页面显示真实空态。
 */
export function selectHomeAudioBoard(boards: readonly RankBoardMeta[]): RankBoardMeta | null {
  for (const b of boards) {
    if (b && b.id === 'audio_hot') return b;
  }
  return null;
}

/**
 * 发现页榜单 tab 过滤：听书榜（audio_hot）、听书推荐（audio）与听书完整榜（audio_full_rank）
 * 已在上方合并的「听书」区块展示，不再重复出现在 tab / 分组栏；random 是换一批的兜底通道，不作为 tab。
 */
export function isHomeRankTabBoard(id: string): boolean {
  return !!id && id !== 'random' && id !== 'audio_hot' && id !== 'audio' && id !== 'audio_full_rank';
}

/** 请求参数：听书推荐沿用首页的 24，听书榜固定 0（后端不支持换一批） */
export function audioBoardRequest(id: string): number {
  return id === 'audio' ? 24 : 0;
}

export interface AudioBookTarget {
  path: 'drama' | 'reader' | 'book';
  href: string;
}

/**
 * 听书卡片点击落点，与首页听书榜保持一致：
 * 短剧 -> /drama/:seriesId；有声书 -> 原小说正文听书 /reader/:id?listen=1；普通书 -> /book/:id
 */
export function audioBookTarget(
  book: Pick<Book, 'id' | 'audio' | 'novelId' | 'drama' | 'seriesId'>,
): AudioBookTarget {
  if (book.drama && book.seriesId) {
    return { path: 'drama', href: `/drama/${book.seriesId}` };
  }
  if (!book.audio) {
    return { path: 'book', href: `/book/${book.id}` };
  }
  const textId = book.novelId && book.novelId !== book.id ? book.novelId : book.id;
  return { path: 'reader', href: `/reader/${encodeURIComponent(textId)}?listen=1` };
}

function formatListenCount(n?: number): string {
  if (!n || n <= 0) return '';
  if (n >= 100000000) return `${(n / 100000000).toFixed(1).replace(/\.0$/, '')} 亿人在听`;
  if (n >= 10000) return `${(n / 10000).toFixed(1).replace(/\.0$/, '')} 万人在听`;
  return `${n} 人在听`;
}

/** 听书卡片副标题：听书榜优先展示 rankScore，其余用 readCntText 或 readCount */
export function audioBookMeta(
  book: Pick<Book, 'rankScore' | 'readCntText' | 'readCount'>,
  isHot: boolean,
): string {
  if (isHot && book.rankScore) return book.rankScore;
  if (book.readCntText) return book.readCntText;
  return formatListenCount(book.readCount);
}
