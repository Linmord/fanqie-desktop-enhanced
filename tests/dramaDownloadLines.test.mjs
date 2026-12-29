import assert from 'node:assert/strict';
import test from 'node:test';

import {
  buildDramaDualProgressView,
  computeDramaProgressUpdate,
  executeDramaJobRemoval,
  normalizeDramaDownloadJob,
} from '../src/services/dramaDownloadProgress.ts';
import { createUnitPace, recordUnitDuration } from '../src/services/downloadMetrics.ts';
import { ensureDramaOfflineH264 } from '../src/services/dramaTranscode.ts';
import { buildDownloadRows, rowDetail, rowEtaSec, rowSpeedBps } from '../src/services/downloadCenter.ts';

const episodes = [
  { videoId: 'v1', index: 1, title: '第1集' },
  { videoId: 'v2', index: 2, title: '第2集' },
  { videoId: 'v3', index: 3, title: '第3集' },
];

function baseJob(overrides = {}) {
  return normalizeDramaDownloadJob({
    seriesId: 's1',
    title: '测试短剧',
    episodes,
    downloadedIds: [],
    total: episodes.length,
    done: 0,
    skipped: 0,
    failed: 0,
    state: 'downloading',
    ...overrides,
  });
}

function emptyInput(overrides = {}) {
  return {
    episodes,
    statuses: new Map(),
    completed: new Set(),
    skippedIds: new Set(),
    failed: new Set(),
    rawDone: new Set(),
    transcodeQueuedIds: new Set(),
    conversionProgress: new Map(),
    activeTranscodeId: '',
    activeTranscodePhase: 'idle',
    transcodeQueueLength: 0,
    transcodePace: createUnitPace(),
    transcodedCount: 0,
    prevDownloadDoneIds: [],
    now: 1_000,
    jobState: 'downloading',
    ...overrides,
  };
}

test('转码进行中下载速度不被清零，下载字节保留', () => {
  const statuses = new Map([
    ['v1', {
      videoId: 'v1', state: 'downloading', stage: 'downloading', percent: 50,
      cached: false, bytes: 500, totalBytes: 1000, speedBps: 2 * 1024 * 1024,
    }],
    ['v2', {
      videoId: 'v2', state: 'done', stage: 'done', percent: 100,
      cached: false, bytes: 1000, totalBytes: 1000,
    }],
  ]);
  const { update } = computeDramaProgressUpdate(emptyInput({
    statuses,
    rawDone: new Set(['v2']),
    transcodeQueuedIds: new Set(['v2']),
    conversionProgress: new Map([['v2', 40]]),
    activeTranscodeId: 'v2',
    activeTranscodePhase: 'encoding',
  }));
  assert.equal(update.speedBps, 2 * 1024 * 1024);
  assert.equal(update.bytes, 1500);
  assert.equal(update.totalBytes, 2000);
  assert.equal(update.downloadFinished, 1);
  assert.equal(update.downloadActiveIndexes?.[0], 1);
  assert.equal(update.transcodeIndex, 2);
  assert.equal(update.transcodePercent, 40);
  assert.equal(update.transcodePhase, 'encoding');
  assert.equal(update.transcodeStatus, 'running');
});

test('下载完成集数单调不回退：rawDone 不再轮询或转码完成后仍保留', () => {
  const statuses = new Map([
    ['v1', { videoId: 'v1', state: 'done', stage: 'done', percent: 100, cached: false, bytes: 100 }],
  ]);
  const first = computeDramaProgressUpdate(emptyInput({ statuses, rawDone: new Set(['v1']) }));
  assert.equal(first.update.downloadFinished, 1);
  assert.deepEqual(first.update.downloadDoneIds, ['v1']);

  // rawDone 已经清空、status 也不再返回，但上一拍记录仍保留
  const second = computeDramaProgressUpdate(emptyInput({
    prevDownloadDoneIds: first.update.downloadDoneIds,
    rawDone: new Set(),
    statuses: new Map(),
    completed: new Set(),
  }));
  assert.equal(second.update.downloadFinished, 1);
  assert.deepEqual(second.update.downloadDoneIds, ['v1']);

  // 转码完成后 completed 里有该集，下载线也不回退
  const third = computeDramaProgressUpdate(emptyInput({
    prevDownloadDoneIds: first.update.downloadDoneIds,
    rawDone: new Set(),
    completed: new Set(['v1']),
    transcodedCount: 1,
  }));
  assert.equal(third.update.downloadFinished, 1);
  assert.equal(third.update.downloadDoneIds.length, 1);
});

test('转码 ETA 只按真实转码队列估算，不把未下载集算进去', () => {
  let pace = createUnitPace();
  pace = recordUnitDuration(pace, 100);
  const manyEpisodes = Array.from({ length: 50 }, (_, i) => ({
    videoId: `e${i + 1}`,
    index: i + 1,
    title: `第${i + 1}集`,
  }));
  const { update } = computeDramaProgressUpdate(emptyInput({
    episodes: manyEpisodes,
    rawDone: new Set(['e1']),
    transcodeQueuedIds: new Set(['e1']),
    conversionProgress: new Map([['e1', 50]]),
    activeTranscodeId: 'e1',
    activeTranscodePhase: 'encoding',
    transcodeQueueLength: 2,
    transcodePace: pace,
  }));
  // 队列 2 个待转 + 当前 1 个（已编码 50%） => 100 * (3 - 0.5)
  assert.equal(update.transcodeEtaSec, 250);

  const idle = computeDramaProgressUpdate(emptyInput({
    episodes: manyEpisodes,
    transcodeQueueLength: 0,
    transcodePace: pace,
  }));
  assert.equal(idle.update.transcodeEtaSec, 0);
});

test('saving 阶段显示上传落盘提示，99% 不表现为编码卡死', () => {
  const job = baseJob({
    downloadDoneIds: ['v1'],
    downloadFinished: 1,
    downloadPercent: 33,
    downloadStatus: 'downloading',
    transcodeCompleted: 10,
    transcodeSkippedNative: 2,
    transcodeQueued: 3,
    transcodeIndex: 45,
    transcodePercent: 99,
    transcodePhase: 'saving',
    transcodeStatus: 'running',
    transcodeEtaSec: 120,
  });
  const view = buildDramaDualProgressView(job);
  assert.equal(view.transcode.phase, 'saving');
  assert.equal(view.transcode.percent, 99);
  assert.equal(view.transcode.statusLabel, '上传落盘中');
  assert.match(view.transcode.activeText, /正在保存到本地（上传落盘）/);
  assert.match(view.summary, /转码 第 45 集（上传落盘）/);
  assert.match(view.download.statusLabel, /下载中/);
});

test('旧持久化 job 缺失双线字段时 normalize 补齐默认值', () => {
  const job = normalizeDramaDownloadJob({
    seriesId: 'old',
    title: '旧任务',
    episodes,
    downloadedIds: ['v1'],
    failedIds: [],
    total: 3,
    done: 1,
    skipped: 2,
    failed: 0,
    state: 'done',
    percent: 100,
    overall: 100,
  });
  assert.deepEqual(job.downloadDoneIds, ['v1']);
  assert.equal(job.downloadFinished, 1);
  assert.equal(job.downloadSkipped, 2);
  assert.equal(job.downloadFailed, 0);
  assert.deepEqual(job.downloadActiveIndexes, []);
  assert.equal(job.downloadStatus, 'done');
  assert.equal(job.downloadPercent, 100);
  assert.equal(job.transcodeCompleted, 0);
  assert.equal(job.transcodeSkippedNative, 0);
  assert.equal(job.transcodeQueued, 0);
  assert.equal(job.transcodePhase, 'idle');
  assert.equal(job.transcodeStatus, 'idle');
  assert.equal(job.transcodeEtaSec, 0);
});

test('折叠行使用双线摘要，转码时仍保留真实下载速度', () => {
  const job = {
    ...baseJob({
      downloadDoneIds: ['v1'],
      downloadFinished: 1,
      downloadPercent: 50,
      downloadStatus: 'downloading',
      totalBytes: 3000,
      bytes: 1000,
      transcodeStatus: 'running',
      transcodePhase: 'encoding',
      transcodeIndex: 1,
      transcodePercent: 30,
      transcodeEtaSec: 90,
      done: 0,
    }),
    speedBps: 3 * 1024 * 1024,
  };
  const rows = buildDownloadRows({ s1: job }, {}, {});
  const row = rows[0];
  assert.equal(row.kind, 'drama');
  assert.equal(rowSpeedBps(row), 3 * 1024 * 1024);
  assert.equal(rowEtaSec(row), 90);
  const detail = rowDetail(row);
  assert.match(detail, /下载 1\/3 集/);
  assert.match(detail, /转码 第 1 集 30%/);
});

test('ensureDramaOfflineH264 按 probing → encoding → saving 回调阶段', async () => {
  const originalNavigator = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  const originalWorker = Object.getOwnPropertyDescriptor(globalThis, 'Worker');
  const originalFetch = Object.getOwnPropertyDescriptor(globalThis, 'fetch');
  class MockWorker {
    constructor() {
      this.onmessage = null;
      this.onerror = null;
      this.onmessageerror = null;
      this.terminated = false;
    }
    postMessage(message) {
      setTimeout(() => {
        if (this.terminated) return;
        this.onmessage?.({ data: { type: 'done', id: message.id, buffer: new Uint8Array([1, 2]).buffer } });
      }, 0);
    }
    terminate() { this.terminated = true; }
  }
  const fakeFetch = async (url, init = {}) => {
    if ((init.method || 'GET').toUpperCase() === 'HEAD') {
      return { ok: true, status: 200, headers: { get: () => 'vvc' } };
    }
    if (String(url).includes('/drama-cache/')) {
      return { ok: true, status: 200, text: async () => '' };
    }
    throw new Error(`unexpected fetch ${url}`);
  };
  Object.defineProperty(globalThis, 'navigator', {
    value: { hardwareConcurrency: 8, deviceMemory: 8 }, configurable: true, writable: true,
  });
  Object.defineProperty(globalThis, 'Worker', { value: MockWorker, configurable: true, writable: true });
  Object.defineProperty(globalThis, 'fetch', { value: fakeFetch, configurable: true, writable: true });
  try {
    const phases = [];
    const progress = [];
    const result = await ensureDramaOfflineH264('ep-phase', '1080p', {
      onPhase: (phase) => phases.push(phase),
      onProgress: (percent) => progress.push(percent),
    });
    assert.deepEqual(result, { transcoded: true, codec: 'h264' });
    assert.deepEqual(phases, ['probing', 'encoding', 'saving']);
    assert.equal(progress[progress.length - 1], 100);
  } finally {
    for (const [key, descriptor] of [
      ['navigator', originalNavigator],
      ['Worker', originalWorker],
      ['fetch', originalFetch],
    ]) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else delete globalThis[key];
    }
  }
});

test('remove 决策：仅移除记录绝不调用删文件接口', async () => {
  const calls = { cancel: 0, abort: 0, wait: 0, deleteFiles: 0, removeJob: 0 };
  const result = await executeDramaJobRemoval(baseJob(), false, {
    cancelServerTasks: () => { calls.cancel += 1; },
    abort: () => { calls.abort += 1; },
    waitForRunner: async () => { calls.wait += 1; },
    deleteFiles: async () => {
      calls.deleteFiles += 1;
      return { ok: true, removedFiles: 0, freedBytes: 0, failedCount: 0 };
    },
    removeJob: () => { calls.removeJob += 1; },
  });
  assert.equal(result.removed, true);
  assert.deepEqual(calls, { cancel: 1, abort: 1, wait: 0, deleteFiles: 0, removeJob: 1 });
});

test('remove 决策：删除本机文件传正确参数，成功释放空间并移除任务', async () => {
  const job = baseJob({ seriesId: 'series-x' });
  const deleted = [];
  let removed = 0;
  const messages = [];
  const result = await executeDramaJobRemoval(job, true, {
    cancelServerTasks: () => undefined,
    abort: () => undefined,
    waitForRunner: async () => undefined,
    deleteFiles: async (params) => {
      deleted.push(params);
      return { ok: true, removedFiles: 2, freedBytes: 2 * 1024 * 1024, failedCount: 0 };
    },
    removeJob: () => { removed += 1; },
    onDeleted: (message) => messages.push(message),
  });
  assert.equal(result.removed, true);
  assert.deepEqual(deleted, [{ seriesId: 'series-x', videoIds: ['v1', 'v2', 'v3'] }]);
  assert.equal(removed, 1);
  assert.match(messages[0], /已删除任务与本机文件/);
  assert.match(messages[0], /释放 2\.0 MB/);
});

test('remove 决策：删文件接口失败保留任务记录并报错，部分失败给警告', async () => {
  let removed = 0;
  let errorSeen = null;
  const failed = await executeDramaJobRemoval(baseJob(), true, {
    cancelServerTasks: () => undefined,
    abort: () => undefined,
    waitForRunner: async () => undefined,
    deleteFiles: async () => { throw new Error('磁盘忙'); },
    removeJob: () => { removed += 1; },
    onError: (error) => { errorSeen = error; },
  });
  assert.equal(failed.removed, false);
  assert.equal(removed, 0);
  assert.match(String(errorSeen?.message), /磁盘忙/);

  let partialRemoved = 0;
  const warnings = [];
  const partial = await executeDramaJobRemoval(baseJob(), true, {
    cancelServerTasks: () => undefined,
    abort: () => undefined,
    waitForRunner: async () => undefined,
    deleteFiles: async () => ({ ok: false, removedFiles: 1, freedBytes: 100, failedCount: 2 }),
    removeJob: () => { partialRemoved += 1; },
    onPartial: (message) => warnings.push(message),
  });
  assert.equal(partial.removed, true);
  assert.equal(partialRemoved, 1);
  assert.equal(warnings[0], '任务已移除，但有 2 个文件未能删除');
});
