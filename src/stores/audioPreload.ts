export type PreheatChapter = { id: string };

/** 当前章节的下一章；找不到当前章或已是最后一章时返回空串。 */
export function nextChapterId(chapters: readonly PreheatChapter[], currentId: string): string {
  const index = chapters.findIndex((c) => c.id === currentId);
  if (index < 0) return '';
  return chapters[index + 1]?.id || '';
}

/** 纯数字音色是 AI/TTS 整章音频；abook: 是真人主播分集，另走 preheatNarrationNext。 */
export function isAiTone(toneKey: string): boolean {
  return /^\d+$/.test(toneKey);
}

/** 切章前预取下一章音频的参数；不该预取时返回 null。 */
export function nextPreheatTarget(
  chapters: readonly PreheatChapter[],
  currentId: string,
  toneKey: string,
): { itemId: string; toneId: number } | null {
  if (!isAiTone(toneKey)) return null;
  const next = nextChapterId(chapters, currentId);
  if (!next) return null;
  return { itemId: next, toneId: Number(toneKey) };
}
