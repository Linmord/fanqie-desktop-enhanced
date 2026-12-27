import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import { isAiTone, nextChapterId, nextPreheatTarget } from '../src/stores/audioPreload.ts';

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');

test('下一章预取目标只对 AI 数字音色有效，且跳过最后一章与未知章节', () => {
  const chapters = [{ id: 'ch-1' }, { id: 'ch-2' }, { id: 'ch-3' }];
  assert.equal(nextChapterId(chapters, 'ch-1'), 'ch-2');
  assert.equal(nextChapterId(chapters, 'ch-3'), '');
  assert.equal(nextChapterId(chapters, 'missing'), '');
  assert.equal(isAiTone('97'), true);
  assert.equal(isAiTone('1'), true);
  assert.equal(isAiTone('abook:7702'), false);
  assert.equal(isAiTone(''), false);
  assert.deepEqual(nextPreheatTarget(chapters, 'ch-1', '97'), { itemId: 'ch-2', toneId: 97 });
  assert.equal(nextPreheatTarget(chapters, 'ch-3', '97'), null);
  assert.equal(nextPreheatTarget(chapters, 'ch-1', 'abook:7702'), null);
  assert.equal(nextPreheatTarget([], 'ch-1', '97'), null);
});

test('AI 音色起播后触发下一章预热，并在 WS/API 层接通 preheatAudio', () => {
  const audio = read('../src/stores/audio.ts');
  const start = audio.indexOf('const ttsInfo = info as AudioNarration;');
  const end = audio.indexOf('const playEpisode = async', start);
  assert.ok(start > 0 && end > start, '应能定位 playChapter 的 TTS 分支');
  const ttsBranch = audio.slice(start, end);
  const playAt = ttsBranch.indexOf('await el.play();');
  const preheatAt = ttsBranch.indexOf('api.preheatAudio(nextPreheat.itemId, nextPreheat.toneId)');
  assert.ok(playAt > 0, 'TTS 分支应有 el.play()');
  assert.ok(preheatAt > playAt, '下一章预热应在当前章起播成功后触发');
  assert.match(ttsBranch, /nextPreheatTarget\(get\(\)\.chapters, chId, tone\)/);
  assert.match(ttsBranch, /if \(tk === token\)[\s\S]*api\.preheatAudio/);

  const ws = read('../src/services/ws.ts');
  assert.match(ws, /preheatAudio:\s*\(itemId, toneId\)\s*=>\s*\n?\s*call<\{ queued: number; itemIds: string\[\] \}>\('preheatAudio', \{ itemId, toneId \}\)/);
  const api = read('../src/services/api.ts');
  assert.match(api, /preheatAudio:\s*\(\)\s*=>\s*Promise\.resolve\(\{ queued: 0, itemIds: \[\] \}\)/);
  assert.match(api, /export const preheatAudio = \(itemId: string, toneId: number\)/);
  const env = read('../src/vite-env.d.ts');
  assert.match(env, /preheatAudio\?\(itemId: string, toneId: number\)/);
});
