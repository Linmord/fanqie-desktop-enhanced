import type { Book } from '@/types';

/** 人在读：和 App 一样的口语写法 */
export function formatReadCount(n?: number): string {
  if (!n || n <= 0) return '';
  if (n >= 100000000) return `${(n / 100000000).toFixed(1).replace(/\.0$/, '')} 亿人在读`;
  if (n >= 10000) return `${(n / 10000).toFixed(1).replace(/\.0$/, '')} 万人在读`;
  return `${n} 人在读`;
}

export function formatCompactCount(n?: number): string {
  if (!n || n <= 0) return '';
  if (n >= 100000000) return `${(n / 100000000).toFixed(1).replace(/\.0$/, '')}亿`;
  if (n >= 10000) return `${(n / 10000).toFixed(1).replace(/\.0$/, '')}万`;
  return String(n);
}

export interface BookStatBadge {
  key: 'score' | 'reading' | 'shelf';
  text: string;
}

/** 只展示书籍已有字段，缺失的不伪造 */
export function bookStatBadges(
  book: Pick<Book, 'score' | 'readCount' | 'readCntText' | 'shelfCount'>,
): BookStatBadge[] {
  const out: BookStatBadge[] = [];
  if (book.score) out.push({ key: 'score', text: `评分 ${book.score}` });
  const reading = book.readCntText || formatReadCount(book.readCount);
  if (reading) out.push({ key: 'reading', text: reading });
  if (typeof book.shelfCount === 'number' && book.shelfCount > 0) {
    out.push({ key: 'shelf', text: `${formatCompactCount(book.shelfCount)} 人在书架` });
  }
  return out;
}
