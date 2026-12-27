import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { readFileSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

import {
  DramaSeekPreviewController,
  SEEK_PREVIEW_OVERLAY_MAX_HEIGHT,
  SEEK_PREVIEW_OVERLAY_WIDTH,
  clampSeekPreviewLeft,
  clampSeekPreviewTime,
  computeSeekPreviewThumbnailSize,
  formatSeekPreviewClock,
  seekPreviewBucket,
  seekPreviewCacheKey,
  seekPreviewRatio,
  seekPreviewTime,
} from '../src/services/dramaSeekPreview.ts';

/**
 * 进度条 seek 预览：
 * 1. 纯逻辑（时间/坐标/时间码/缩略图尺寸）；
 * 2. 控制器（LRU 缓存、latest-wins、节流、取消、降级）；
 * 3. 浏览器取帧器（原生隐藏 video + MSE 流式转码两条路径与降级）；
 * 4. UI/页面/CSS 接线断言。
 */

const flush = async () => {
  await Promise.resolve();
  await Promise.resolve();
  await Promise.resolve();
};

function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function frame(label, width = 176, height = 99) {
  return { url: `data:image/jpeg;base64,${label}`, width, height };
}

function createClock(start = 1000) {
  let now = start;
  let nextId = 1;
  const timers = new Map();
  return {
    now: () => now,
    setTimer: (fn, ms) => {
      const id = nextId++;
      timers.set(id, { at: now + ms, fn });
      return id;
    },
    clearTimer: (id) => {
      timers.delete(id);
    },
    async advance(ms) {
      now += ms;
      for (;;) {
        let due = null;
        for (const [id, timer] of timers) {
          if (timer.at <= now && (!due || timer.at < due.timer.at)) due = { id, timer };
        }
        if (!due) break;
        timers.delete(due.id);
        due.timer.fn();
        await flush();
      }
    },
    pending: () => timers.size,
  };
}

/* ------------------------------------------------------------------ */
/* 纯逻辑                                                              */
/* ------------------------------------------------------------------ */

test('seek preview: 时间夹取 / 比例 / 时间计算', () => {
  assert.equal(clampSeekPreviewTime(-5), 0);
  assert.equal(clampSeekPreviewTime(Number.NaN), 0);
  assert.equal(clampSeekPreviewTime(120, 100), 99.95);
  assert.equal(clampSeekPreviewTime(10, 100), 10);
  assert.equal(clampSeekPreviewTime(500, 0), 500);
  assert.equal(clampSeekPreviewTime(500, Number.NaN), 500);
  assert.equal(clampSeekPreviewTime(10, 0.02), 0);

  assert.equal(seekPreviewRatio(150, { left: 50, width: 200 }), 0.5);
  assert.equal(seekPreviewRatio(10, { left: 50, width: 200 }), 0);
  assert.equal(seekPreviewRatio(999, { left: 50, width: 200 }), 1);
  assert.equal(seekPreviewRatio(100, { left: 50, width: 0 }), 0);
  assert.equal(seekPreviewRatio(100, null), 0);
  assert.equal(seekPreviewRatio(Number.NaN, { left: 0, width: 100 }), 0);

  assert.equal(seekPreviewTime(0.5, 200), 100);
  assert.equal(seekPreviewTime(2, 200), 200);
  assert.equal(seekPreviewTime(-1, 200), 0);
  assert.equal(seekPreviewTime(0.5, 0), 0);
  assert.equal(seekPreviewTime(Number.NaN, 200), 0);
});

test('seek preview: 时间码格式（--:-- / mm:ss / h:mm:ss）', () => {
  assert.equal(formatSeekPreviewClock(Number.NaN), '--:--');
  assert.equal(formatSeekPreviewClock(-1), '--:--');
  assert.equal(formatSeekPreviewClock(0), '00:00');
  assert.equal(formatSeekPreviewClock(201.9), '03:21');
  assert.equal(formatSeekPreviewClock(59.99), '00:59');
  assert.equal(formatSeekPreviewClock(3599), '59:59');
  assert.equal(formatSeekPreviewClock(3600), '1:00:00');
  assert.equal(formatSeekPreviewClock(3661), '1:01:01');
});

test('seek preview: 时间桶缓存 key 只按桶复用，跨集/清晰度隔离', () => {
  assert.equal(seekPreviewBucket(3.1, 1), 3);
  assert.equal(seekPreviewBucket(3.9, 1), 3);
  assert.equal(seekPreviewBucket(4.0, 1), 4);
  assert.equal(seekPreviewBucket(-2, 1), 0);
  assert.equal(seekPreviewBucket(10, 0), 10);
  assert.equal(seekPreviewBucket(5.5, 2.5), 2);

  assert.equal(seekPreviewCacheKey('ep1', '1080p', 3.1), seekPreviewCacheKey('ep1', '1080p', 3.9));
  assert.notEqual(seekPreviewCacheKey('ep1', '1080p', 3.1), seekPreviewCacheKey('ep2', '1080p', 3.1));
  assert.notEqual(seekPreviewCacheKey('ep1', '1080p', 3.1), seekPreviewCacheKey('ep1', '720p', 3.1));
  assert.notEqual(seekPreviewCacheKey('ep1', '1080p', 3.1), seekPreviewCacheKey('ep1', '1080p', 4.1));
  assert.equal(seekPreviewCacheKey('', '', 0), '\u0001\u00010');
});

test('seek preview: 浮层水平位置夹取（边缘不越出进度条/屏幕）', () => {
  // 300 宽轨道、176 宽浮层、6px 边距：中心点允许 [94, 206]
  assert.equal(clampSeekPreviewLeft(10, 300, 176, 6), 94);
  assert.equal(clampSeekPreviewLeft(150, 300, 176, 6), 150);
  assert.equal(clampSeekPreviewLeft(290, 300, 176, 6), 206);
  assert.equal(clampSeekPreviewLeft(-50, 300, 176), 94);
  assert.equal(clampSeekPreviewLeft(500, 300, 176), 206);
  // 轨道比浮层窄：居中
  assert.equal(clampSeekPreviewLeft(10, 120, 176, 6), 60);
  assert.equal(clampSeekPreviewLeft(10, 180, 176, 6), 90);
  // 异常输入
  assert.equal(clampSeekPreviewLeft(10, 0, 176, 6), 0);
  assert.equal(clampSeekPreviewLeft(Number.NaN, 300, 176, 6), 94);
  assert.equal(clampSeekPreviewLeft(150, 300, 176, -4), 150);
});

test('seek preview: 缩略图尺寸保持比例且不放大', () => {
  assert.deepEqual(computeSeekPreviewThumbnailSize(1920, 1080), { width: 176, height: 99 });
  assert.deepEqual(computeSeekPreviewThumbnailSize(1080, 1920), { width: 77, height: 136 });
  assert.deepEqual(computeSeekPreviewThumbnailSize(640, 360), { width: 176, height: 99 });
  assert.deepEqual(computeSeekPreviewThumbnailSize(160, 90), { width: 160, height: 90 });
  assert.deepEqual(computeSeekPreviewThumbnailSize(0, 1080), { width: 0, height: 0 });
  assert.deepEqual(computeSeekPreviewThumbnailSize(Number.NaN, 1080), { width: 0, height: 0 });
  assert.equal(SEEK_PREVIEW_OVERLAY_WIDTH, 176);
  assert.equal(SEEK_PREVIEW_OVERLAY_MAX_HEIGHT, 136);
});

/* ------------------------------------------------------------------ */
/* 控制器                                                              */
/* ------------------------------------------------------------------ */

function createLoaderHarness() {
  const calls = [];
  const deferreds = [];
  const loader = (target, signal) => {
    const d = deferred();
    calls.push({ target, signal });
    deferreds.push(d);
    return d.promise;
  };
  return { calls, deferreds, loader };
}

test('seek preview controller: 同桶命中缓存同步回调，LRU 上限淘汰最旧帧', async () => {
  const clock = createClock();
  let loadCount = 0;
  const controller = new DramaSeekPreviewController({
    loader: async (target) => {
      loadCount += 1;
      return frame(`f-${target.videoId}-${target.localTime}`);
    },
    cacheLimit: 2,
    minIntervalMs: 0,
    now: clock.now,
    setTimer: clock.setTimer,
    clearTimer: clock.clearTimer,
  });
  const got = [];
  controller.request({ videoId: 'ep1', quality: '1080p', localTime: 1.1 }, (r) => got.push(r));
  assert.equal(loadCount, 1);
  await flush();
  assert.equal(got.length, 1);
  assert.equal(got[0].degraded, false);
  assert.match(got[0].frame.url, /f-ep1-1\.1/);
  assert.equal(controller.cacheSize, 1);

  // 同一 1s 时间桶：同步命中，不再调用 loader
  controller.request({ videoId: 'ep1', quality: '1080p', localTime: 1.9 }, (r) => got.push(r));
  assert.equal(loadCount, 1);
  assert.equal(got.length, 2);
  assert.match(got[1].frame.url, /f-ep1-1\.1/);

  // 填入另外两个桶（cacheLimit=2 会淘汰最早的桶 1）
  controller.request({ videoId: 'ep1', quality: '1080p', localTime: 5.1 }, (r) => got.push(r));
  await flush();
  controller.request({ videoId: 'ep1', quality: '1080p', localTime: 9.1 }, (r) => got.push(r));
  await flush();
  assert.equal(controller.cacheSize, 2);
  assert.equal(loadCount, 3);

  // 桶 1 已被淘汰：再次请求需要重新加载
  controller.request({ videoId: 'ep1', quality: '1080p', localTime: 1.2 }, (r) => got.push(r));
  assert.equal(loadCount, 4);
  await flush();
  controller.dispose();
});

test('seek preview controller: 只把最新目标回调给 UI，过期结果仍缓存但被丢弃', async () => {
  const clock = createClock();
  const { calls, deferreds, loader } = createLoaderHarness();
  const controller = new DramaSeekPreviewController({
    loader,
    minIntervalMs: 90,
    now: clock.now,
    setTimer: clock.setTimer,
    clearTimer: clock.clearTimer,
  });
  const events = { a: [], b: [], c: [] };
  controller.request({ videoId: 'ep1', quality: '1080p', localTime: 0.1 }, (r) => events.a.push(r));
  assert.equal(calls.length, 1);
  assert.equal(calls[0].target.localTime, 0.1);

  await clock.advance(10);
  controller.request({ videoId: 'ep1', quality: '1080p', localTime: 2.2 }, (r) => events.b.push(r));
  controller.request({ videoId: 'ep1', quality: '1080p', localTime: 3.3 }, (r) => events.c.push(r));
  assert.equal(calls.length, 1, '在途加载期间不并发启动新加载');

  deferreds[0].resolve(frame('a'));
  await flush();
  assert.equal(events.a.length, 0, '过期加载结果不能回调给旧/新 UI');
  assert.equal(events.b.length, 0);
  assert.equal(events.c.length, 0);
  assert.equal(controller.cacheSize, 1, '过期结果仍写入缓存');
  assert.equal(calls.length, 1, '受最小间隔限制，暂未启动下一次加载');

  await clock.advance(80);
  assert.equal(calls.length, 2);
  assert.equal(calls[1].target.localTime, 3.3, '只加载最新目标 C，跳过 B');
  deferreds[1].resolve(frame('c'));
  await flush();
  assert.equal(events.a.length, 0);
  assert.equal(events.b.length, 0);
  assert.equal(events.c.length, 1);
  assert.match(events.c[0].frame.url, /c$/);
  controller.dispose();
});

test('seek preview controller: 连续拖动按最小间隔节流并只加载最新目标，定时器不被每次移动重置', async () => {
  const clock = createClock();
  const { calls, deferreds, loader } = createLoaderHarness();
  const controller = new DramaSeekPreviewController({
    loader,
    minIntervalMs: 80,
    now: clock.now,
    setTimer: clock.setTimer,
    clearTimer: clock.clearTimer,
  });
  const listeners = [];
  const req = (t) =>
    controller.request({ videoId: 'ep1', quality: '1080p', localTime: t }, (r) => listeners.push([t, r]));

  req(0.1);
  assert.equal(calls.length, 1);
  await clock.advance(30);
  deferreds[0].resolve(frame('a'));
  await flush();
  // 首次加载完成并已回调 A（已是最新目标），此时没有待执行定时器
  assert.equal(calls.length, 1);
  assert.equal(clock.pending(), 0);
  assert.equal(listeners.length, 1);
  assert.equal(listeners[0][0], 0.1);

  // 连续拖动：第一次移动排定节流定时器（距上次加载 80ms 到点），后续移动不能重置它
  await clock.advance(10);
  req(1.1);
  assert.equal(clock.pending(), 1);
  await clock.advance(10);
  req(2.2);
  await clock.advance(10);
  req(3.3);
  assert.equal(clock.pending(), 1);
  assert.equal(calls.length, 1, '移动不应把已排定的节流定时器无限往后推');

  await clock.advance(40);
  assert.equal(calls.length, 2);
  assert.equal(calls[1].target.localTime, 3.3, '定时器到点只加载当前最新目标');
  deferreds[1].resolve(frame('d'));
  await flush();
  assert.equal(listeners.length, 2);
  assert.equal(listeners[1][0], 3.3);
  assert.equal(listeners[1][1].frame.url, 'data:image/jpeg;base64,d');
  controller.dispose();
});

test('seek preview controller: 同一时间桶在途加载被复用，结果回调给最新 listener', async () => {
  const clock = createClock();
  const { calls, deferreds, loader } = createLoaderHarness();
  const controller = new DramaSeekPreviewController({
    loader,
    minIntervalMs: 90,
    now: clock.now,
    setTimer: clock.setTimer,
    clearTimer: clock.clearTimer,
  });
  const first = [];
  const second = [];
  controller.request({ videoId: 'ep1', quality: '1080p', localTime: 0.1 }, (r) => first.push(r));
  await clock.advance(10);
  controller.request({ videoId: 'ep1', quality: '1080p', localTime: 0.8 }, (r) => second.push(r));
  assert.equal(calls.length, 1);
  deferreds[0].resolve(frame('bucket0'));
  await flush();
  assert.equal(first.length, 0);
  assert.equal(second.length, 1);
  assert.match(second[0].frame.url, /bucket0/);
  controller.dispose();
});

test('seek preview controller: cancel 中止在途并复位节流，下次悬停立即加载', async () => {
  const clock = createClock();
  const { calls, deferreds, loader } = createLoaderHarness();
  const controller = new DramaSeekPreviewController({
    loader,
    minIntervalMs: 90,
    now: clock.now,
    setTimer: clock.setTimer,
    clearTimer: clock.clearTimer,
  });
  const got = [];
  controller.request({ videoId: 'ep1', quality: '1080p', localTime: 0.1 }, (r) => got.push(r));
  assert.equal(calls.length, 1);
  controller.cancel();
  assert.equal(calls[0].signal.aborted, true);
  const abortErr = new Error('aborted');
  abortErr.name = 'AbortError';
  deferreds[0].reject(abortErr);
  await flush();
  assert.equal(got.length, 0);
  assert.equal(controller.cacheSize, 0);

  controller.request({ videoId: 'ep1', quality: '1080p', localTime: 2.2 }, (r) => got.push(r));
  assert.equal(calls.length, 2, 'cancel 后新请求不受之前节流时间影响');
  deferreds[1].resolve(frame('b'));
  await flush();
  assert.equal(got.length, 1);
  controller.dispose();
});

test('seek preview controller: loader 返回 null 视为持久不支持，TTL 内同步降级且到期重试', async () => {
  const clock = createClock();
  let calls = 0;
  let returnNull = true;
  const controller = new DramaSeekPreviewController({
    loader: async () => {
      calls += 1;
      return returnNull ? null : frame('ok');
    },
    minIntervalMs: 0,
    failureTtlMs: 1000,
    now: clock.now,
    setTimer: clock.setTimer,
    clearTimer: clock.clearTimer,
  });
  const got = [];
  controller.request({ videoId: 'ep1', quality: '1080p', localTime: 0.2 }, (r) => got.push(r));
  await flush();
  assert.equal(calls, 1);
  assert.equal(got.length, 1);
  assert.equal(got[0].frame, null);
  assert.equal(got[0].degraded, true);
  assert.equal(controller.isResourceUnavailable('ep1', '1080p'), true);
  assert.equal(controller.isResourceUnavailable('ep2', '1080p'), false);
  assert.equal(controller.cacheSize, 0, 'null 不写入帧缓存');

  controller.request({ videoId: 'ep1', quality: '1080p', localTime: 5.2 }, (r) => got.push(r));
  assert.equal(calls, 1, '降级期内不再重试');
  assert.equal(got.length, 2);
  assert.equal(got[1].degraded, true);

  await clock.advance(1001);
  returnNull = false;
  controller.request({ videoId: 'ep1', quality: '1080p', localTime: 9.2 }, (r) => got.push(r));
  await flush();
  assert.equal(calls, 2, 'TTL 到期后允许重试恢复');
  assert.equal(got.length, 3);
  assert.equal(got[2].degraded, false);
  assert.match(got[2].frame.url, /ok/);
  assert.equal(controller.isResourceUnavailable('ep1', '1080p'), false);
  controller.dispose();
});

test('seek preview controller: 瞬时错误计数到阈值后降级，TTL 到期恢复', async () => {
  const clock = createClock();
  let calls = 0;
  const controller = new DramaSeekPreviewController({
    loader: async () => {
      calls += 1;
      throw new Error('decode failed');
    },
    minIntervalMs: 0,
    failureTtlMs: 1000,
    maxFailures: 3,
    now: clock.now,
    setTimer: clock.setTimer,
    clearTimer: clock.clearTimer,
  });
  const got = [];
  const req = (t) =>
    controller.request({ videoId: 'ep1', quality: '1080p', localTime: t }, (r) => got.push(r));

  for (let i = 0; i < 3; i += 1) {
    req(i + 0.1);
    await flush();
    assert.equal(got[got.length - 1].degraded, true);
    assert.equal(got[got.length - 1].frame, null);
  }
  assert.equal(calls, 3);
  assert.equal(controller.isResourceUnavailable('ep1', '1080p'), true);

  req(10.1);
  assert.equal(calls, 3, '达到阈值后降级期不再发起加载');
  assert.equal(got.length, 4);

  await clock.advance(1001);
  assert.equal(controller.isResourceUnavailable('ep1', '1080p'), false);
  req(20.1);
  await flush();
  assert.equal(calls, 4);
  controller.dispose();
});

test('seek preview controller: dispose 清理定时器/缓存并释放 loader，之后请求不再加载', async () => {
  const clock = createClock();
  const { calls, deferreds, loader } = createLoaderHarness();
  let disposeCount = 0;
  const controller = new DramaSeekPreviewController({
    loader,
    minIntervalMs: 100,
    now: clock.now,
    setTimer: clock.setTimer,
    clearTimer: clock.clearTimer,
    disposeLoader: () => {
      disposeCount += 1;
    },
  });
  controller.request({ videoId: 'ep1', quality: '1080p', localTime: 0.1 }, () => {});
  assert.equal(calls.length, 1);
  await clock.advance(10);
  deferreds[0].resolve(frame('a'));
  await flush();
  assert.equal(clock.pending(), 0);
  // 紧接着的新目标受最小间隔限制，排定一个待执行定时器
  controller.request({ videoId: 'ep1', quality: '1080p', localTime: 2.2 }, () => {});
  assert.equal(clock.pending(), 1, '节流定时器待执行');
  controller.dispose();
  assert.equal(clock.pending(), 0);
  assert.equal(disposeCount, 1);
  assert.equal(controller.cacheSize, 0);

  controller.request({ videoId: 'ep1', quality: '1080p', localTime: 9.9 }, () => {});
  assert.equal(calls.length, 1);
  controller.dispose();
  assert.equal(disposeCount, 1);
});

test('seek preview controller: listener 抛异常不影响后续调度', async () => {
  const clock = createClock();
  let calls = 0;
  const controller = new DramaSeekPreviewController({
    loader: async (target) => {
      calls += 1;
      return frame(String(target.localTime));
    },
    minIntervalMs: 0,
    now: clock.now,
    setTimer: clock.setTimer,
    clearTimer: clock.clearTimer,
  });
  controller.request({ videoId: 'ep1', quality: '1080p', localTime: 0.1 }, () => {
    throw new Error('listener boom');
  });
  await flush();
  const got = [];
  controller.request({ videoId: 'ep1', quality: '1080p', localTime: 2.2 }, (r) => got.push(r));
  await flush();
  assert.equal(calls, 2);
  assert.equal(got.length, 1);
  controller.dispose();
});

/* ------------------------------------------------------------------ */
/* 浏览器取帧器（esbuild 打包 + stub 依赖 + 假 DOM）                     */
/* ------------------------------------------------------------------ */

const LOADER_STUB_PLUGIN = {
  name: 'drama-seek-preview-loader-stubs',
  setup(builder) {
    builder.onResolve({ filter: /^\.\/dramaQuality$/ }, () => ({ path: 'dramaQuality', namespace: 'stub' }));
    builder.onResolve({ filter: /^\.\/dramaMedia$/ }, () => ({ path: 'dramaMedia', namespace: 'stub' }));
    builder.onLoad({ filter: /.*/, namespace: 'stub' }, (args) => {
      if (args.path === 'dramaMedia') {
        return {
          loader: 'js',
          contents: 'export function openDramaPreviewStream() { throw new Error("default streamFactory stub"); }',
        };
      }
      return {
        loader: 'js',
        contents: [
          'export function dramaNeedsH264ForCodec(codec, nativeHevc) {',
          '  const c = String(codec || "").toLowerCase();',
          '  return c.includes("vvc") || (c.includes("hevc") && !nativeHevc);',
          '}',
          'export function dramaStreamUrl(videoId, quality, online, nativeHevc) {',
          '  return "/drama-stream/" + encodeURIComponent(videoId) + (online ? ("?q=" + encodeURIComponent(quality || "") + "&hevc=" + (nativeHevc ? "1" : "0")) : "");',
          '}',
          'export function nativeHevcPlaybackSupported() { return true; }',
          'export function withDramaAuthToken(url) {',
          '  if (!url) return url;',
          '  return url + (url.includes("?") ? "&" : "?") + "token=test-token";',
          '}',
        ].join('\n'),
      };
    });
  },
};

const tempDir = await mkdtemp(path.join(os.tmpdir(), 'drama-seek-preview-test-'));
const bundlePath = path.join(tempDir, 'loader.mjs');
await build({
  entryPoints: [path.resolve('src/services/dramaSeekPreviewLoader.ts')],
  bundle: true,
  format: 'esm',
  platform: 'neutral',
  outfile: bundlePath,
  plugins: [LOADER_STUB_PLUGIN],
  logLevel: 'silent',
});
const loaderModule = await import(pathToFileURL(bundlePath).href);
const { DramaSeekPreviewLoader } = loaderModule;

test.after(async () => {
  await rm(tempDir, { recursive: true, force: true });
});

class FakeEventTarget {
  constructor() {
    this.listeners = new Map();
  }
  addEventListener(type, listener, options = {}) {
    if (!this.listeners.has(type)) this.listeners.set(type, new Set());
    const wrapped = options.once
      ? (event) => {
          this.removeEventListener(type, wrapped);
          listener(event);
        }
      : listener;
    this.listeners.get(type).add(wrapped);
    if (options.signal) {
      if (options.signal.aborted) this.listeners.get(type).delete(wrapped);
      else options.signal.addEventListener('abort', () => this.listeners.get(type)?.delete(wrapped), { once: true });
    }
  }
  removeEventListener(type, listener) {
    this.listeners.get(type)?.delete(listener);
  }
  emit(type, event = { type, target: this }) {
    for (const listener of [...(this.listeners.get(type) || [])]) listener(event);
  }
}

function createFakeVideoFactory(behavior = {}) {
  const videos = [];
  const createVideo = () => {
    const video = new FakeEventTarget();
    video.tagName = 'VIDEO';
    video.style = {};
    video.attributes = {};
    video.muted = false;
    video.defaultMuted = false;
    video.playsInline = false;
    video.preload = '';
    video.disablePictureInPicture = false;
    video.duration = behavior.duration ?? 120;
    video.readyState = 0;
    video.videoWidth = behavior.videoWidth ?? 1920;
    video.videoHeight = behavior.videoHeight ?? 1080;
    video.error = null;
    video._src = '';
    video._currentTime = 0;
    video.loadCalls = 0;
    video.pauseCalls = 0;
    video.seekTimeout = Boolean(behavior.seekTimeout);
    video.setAttribute = (name, value) => {
      video.attributes[name] = value;
    };
    video.removeAttribute = (name) => {
      delete video.attributes[name];
    };
    video.pause = () => {
      video.pauseCalls += 1;
    };
    video.load = () => {
      video.loadCalls += 1;
      if (behavior.videoError) {
        video.error = { code: 4 };
        queueMicrotask(() => video.emit('error'));
        return;
      }
      video.readyState = 1;
      queueMicrotask(() => video.emit('loadedmetadata'));
    };
    Object.defineProperty(video, 'src', {
      get: () => video._src,
      set: (value) => {
        video._src = value;
      },
    });
    Object.defineProperty(video, 'currentTime', {
      get: () => video._currentTime,
      set: (value) => {
        video._currentTime = value;
        if (video.seekTimeout) return;
        video.readyState = 2;
        queueMicrotask(() => video.emit('seeked'));
      },
    });
    video.requestVideoFrameCallback = (cb) => {
      const id = setTimeout(cb, 0);
      return id;
    };
    video.cancelVideoFrameCallback = (id) => clearTimeout(id);
    videos.push(video);
    return video;
  };
  return { videos, createVideo };
}

function createFakeCanvasFactory() {
  const draws = [];
  const canvases = [];
  const createCanvas = () => {
    const canvas = {
      width: 0,
      height: 0,
      getContext: () => ({
        drawImage: (...args) => draws.push(args),
      }),
      toDataURL: (type, quality) => {
        canvas.lastType = type;
        canvas.lastQuality = quality;
        return 'data:image/jpeg;base64,LOADERFRAME';
      },
    };
    canvases.push(canvas);
    return canvas;
  };
  return { canvases, draws, createCanvas };
}

function response(status, codec) {
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: { get: (name) => (String(name).toLowerCase() === 'x-drama-codec' ? codec : null) },
  };
}

function createStreamSessionFactory(startBehavior = 'ok') {
  const sessions = [];
  const streamFactory = (video, streamUrl, startTime, options) => {
    const session = {
      video,
      streamUrl,
      startTime,
      options,
      disposed: 0,
      startCalls: 0,
      buffered: startBehavior === 'ok' || startBehavior === 'slow-buffer' ? true : false,
      dispose() {
        session.disposed += 1;
      },
      async start() {
        session.startCalls += 1;
        if (startBehavior === 'start-false') return false;
        if (startBehavior === 'start-reject') throw new Error('stream start boom');
        if (startBehavior === 'start-hang') {
          return new Promise((resolve) => {
            const prevDispose = session.dispose;
            session.dispose = () => {
              prevDispose();
              resolve(false);
            };
          });
        }
        return true;
      },
      isTimeBuffered(time) {
        if (startBehavior === 'slow-buffer') return false;
        if (!session.buffered) return false;
        return Math.abs(time - startTime) <= 2;
      },
      bufferedStart() {
        return startTime;
      },
      get duration() {
        return 120;
      },
    };
    sessions.push(session);
    return session;
  };
  return { sessions, streamFactory };
}

test('seek preview loader: H.264 走隐藏 video 原生 seek + canvas 导出真实帧', async () => {
  const fetches = [];
  const fetchImpl = async (url, init) => {
    fetches.push({ url, init });
    return response(200, 'h264');
  };
  const { videos, createVideo } = createFakeVideoFactory();
  const { canvases, draws, createCanvas } = createFakeCanvasFactory();
  const loader = new DramaSeekPreviewLoader({
    isOnline: () => true,
    fetchImpl,
    createVideo,
    createCanvas,
    idleDisposeMs: 50,
  });
  const result = await loader.load(
    { videoId: 'ep1', quality: '1080p', localTime: 12.5 },
    new AbortController().signal,
  );
  assert.ok(result);
  assert.equal(result.url, 'data:image/jpeg;base64,LOADERFRAME');
  assert.equal(result.width, 176);
  assert.equal(result.height, 99);
  assert.equal(fetches.length, 1);
  assert.equal(fetches[0].init.method, 'HEAD');
  assert.match(fetches[0].url, /\/drama-stream\/ep1\?q=1080p&hevc=1&token=test-token$/);
  assert.equal(videos.length, 1);
  assert.equal(videos[0].muted, true);
  assert.equal(videos[0].playsInline, true);
  assert.equal(videos[0].src, '/drama-stream/ep1?q=1080p&hevc=1&token=test-token');
  assert.equal(videos[0].currentTime, 12.5);
  assert.equal(videos[0].loadCalls, 1);
  assert.equal(draws.length, 1);
  assert.equal(draws[0][1], 0);
  assert.equal(draws[0][2], 0);
  assert.equal(draws[0][3], 176);
  assert.equal(draws[0][4], 99);
  assert.equal(canvases[0].width, 176);
  assert.equal(canvases[0].height, 99);
  assert.equal(canvases[0].lastType, 'image/jpeg');
  assert.equal(canvases[0].lastQuality, 0.72);
  assert.equal(loader.entryCount, 1);

  // 同一资源第二次请求：复用隐藏 video，不重复 HEAD/load
  const second = await loader.load(
    { videoId: 'ep1', quality: '1080p', localTime: 20.5 },
    new AbortController().signal,
  );
  assert.ok(second);
  assert.equal(fetches.length, 1);
  assert.equal(videos.length, 1);
  assert.equal(videos[0].loadCalls, 1);
  assert.equal(videos[0].currentTime, 20.5);
  loader.dispose();
  assert.equal(loader.entryCount, 0);
  assert.equal(videos[0].pauseCalls >= 1, true);
});

test('seek preview loader: 原生 HEVC（浏览器支持）走原生路径而非 WASM 流', async () => {
  let streamCalls = 0;
  const { createVideo } = createFakeVideoFactory();
  const { createCanvas } = createFakeCanvasFactory();
  const loader = new DramaSeekPreviewLoader({
    isOnline: () => false,
    fetchImpl: async (url) => {
      assert.match(url, /^\/drama-stream\/ep2\?token=test-token$/);
      return response(200, 'hevc');
    },
    createVideo,
    createCanvas,
    streamFactory: () => {
      streamCalls += 1;
      throw new Error('should not use stream');
    },
    idleDisposeMs: 50,
  });
  const result = await loader.load(
    { videoId: 'ep2', quality: '1080p', localTime: 3.2 },
    new AbortController().signal,
  );
  assert.ok(result);
  assert.equal(streamCalls, 0);
  loader.dispose();
});

test('seek preview loader: VVC 1080p 走独立 MSE 流式转码会话取帧，并在同集附近复用会话', async () => {
  const fetches = [];
  const fetchImpl = async (url, init) => {
    fetches.push({ url, init });
    return response(200, 'vvc');
  };
  const { videos, createVideo } = createFakeVideoFactory();
  const { createCanvas, draws } = createFakeCanvasFactory();
  const { sessions, streamFactory } = createStreamSessionFactory('ok');
  const loader = new DramaSeekPreviewLoader({
    isOnline: () => true,
    fetchImpl,
    createVideo,
    createCanvas,
    streamFactory,
    threadScale: 0.25,
    idleDisposeMs: 50,
  });
  const first = await loader.load(
    { videoId: 'ep-vvc', quality: '1080p', localTime: 33.4 },
    new AbortController().signal,
  );
  assert.ok(first);
  assert.equal(fetches.length, 1);
  assert.equal(fetches[0].init.method, 'HEAD');
  assert.match(fetches[0].url, /\/drama-stream\/ep-vvc\?q=1080p&hevc=1&token=test-token$/);
  assert.equal(sessions.length, 1);
  assert.equal(sessions[0].startTime, 33.4);
  assert.match(sessions[0].streamUrl, /\/drama-stream\/ep-vvc\?q=1080p&hevc=1&token=test-token$/);
  assert.equal(sessions[0].options.threadScale, 0.25);
  assert.equal(sessions[0].disposed, 0);
  assert.equal(sessions[0].startCalls, 1);
  assert.equal(videos.length, 1);
  assert.equal(videos[0].currentTime, 33.4);
  assert.equal(draws.length, 1);

  // 同集、距离会话起点 <= 2s 且已缓冲：复用同一会话
  const second = await loader.load(
    { videoId: 'ep-vvc', quality: '1080p', localTime: 34.2 },
    new AbortController().signal,
  );
  assert.ok(second);
  assert.equal(sessions.length, 1);
  assert.equal(videos.length, 1);
  assert.equal(videos[0].currentTime, 34.2);
  assert.equal(draws.length, 2);

  // 拖远超过 2s：重启会话到目标时间，旧会话被释放
  const third = await loader.load(
    { videoId: 'ep-vvc', quality: '1080p', localTime: 70.2 },
    new AbortController().signal,
  );
  assert.ok(third);
  assert.equal(sessions.length, 2);
  assert.equal(sessions[0].disposed >= 1, true);
  assert.equal(sessions[1].startTime, 70.2);
  assert.equal(sessions[1].startCalls, 1);
  assert.equal(videos.length, 2);
  assert.equal(videos[1].currentTime, 70.2);
  assert.equal(draws.length, 3);
  assert.equal(loader.entryCount, 1);

  loader.dispose();
  assert.equal(sessions[1].disposed >= 1, true);
  assert.equal(loader.entryCount, 0);
});

test('seek preview loader: 流式会话起播失败/缓冲超时抛瞬时错误，由控制器计数降级', async () => {
  const { createVideo } = createFakeVideoFactory();
  const { createCanvas } = createFakeCanvasFactory();

  for (const behavior of ['start-false', 'start-reject', 'slow-buffer']) {
    const { sessions, streamFactory } = createStreamSessionFactory(behavior);
    const loader = new DramaSeekPreviewLoader({
      fetchImpl: async () => response(200, 'vvc'),
      createVideo,
      createCanvas,
      streamFactory,
      streamBufferWaitMs: behavior === 'slow-buffer' ? 30 : 1200,
      idleDisposeMs: 50,
    });
    await assert.rejects(
      loader.load({ videoId: 'ep-bad', quality: '1080p', localTime: 5 }, new AbortController().signal),
      /seek preview stream (start failed|buffer timeout)/,
    );
    assert.equal(sessions.length, 1);
    assert.equal(sessions[0].disposed >= 1, true);
    loader.dispose();
  }
});

test('seek preview loader: HEAD 探测失败抛错；原生加载错误返回 null（持久不支持）', async () => {
  const { createCanvas } = createFakeCanvasFactory();
  const { createVideo } = createFakeVideoFactory();
  const probeFail = new DramaSeekPreviewLoader({
    fetchImpl: async () => response(503, ''),
    createVideo,
    createCanvas,
    idleDisposeMs: 50,
  });
  await assert.rejects(
    probeFail.load({ videoId: 'ep1', quality: '1080p', localTime: 1 }, new AbortController().signal),
    /seek preview probe failed \(503\)/,
  );
  probeFail.dispose();

  const badVideo = createFakeVideoFactory({ videoError: true });
  const nativeFail = new DramaSeekPreviewLoader({
    fetchImpl: async () => response(200, 'h264'),
    createVideo: badVideo.createVideo,
    createCanvas,
    idleDisposeMs: 50,
  });
  const result = await nativeFail.load(
    { videoId: 'ep2', quality: '1080p', localTime: 1 },
    new AbortController().signal,
  );
  assert.equal(result, null);
  nativeFail.dispose();
});

test('seek preview loader: 原生 seek 超时抛错（不拿旧帧冒充）', async () => {
  const { createVideo } = createFakeVideoFactory({ seekTimeout: true });
  const { createCanvas, draws } = createFakeCanvasFactory();
  const loader = new DramaSeekPreviewLoader({
    fetchImpl: async () => response(200, 'h264'),
    createVideo,
    createCanvas,
    seekTimeoutMs: 20,
    idleDisposeMs: 50,
  });
  await assert.rejects(
    loader.load({ videoId: 'ep1', quality: '1080p', localTime: 8 }, new AbortController().signal),
    /seek preview seek timeout/,
  );
  assert.equal(draws.length, 0);
  loader.dispose();
});

test('seek preview loader: 请求被 abort 时释放会话并抛 AbortError', async () => {
  const { createVideo } = createFakeVideoFactory();
  const { createCanvas } = createFakeCanvasFactory();
  const { sessions, streamFactory } = createStreamSessionFactory('start-hang');
  const loader = new DramaSeekPreviewLoader({
    fetchImpl: async () => response(200, 'vvc'),
    createVideo,
    createCanvas,
    streamFactory,
    idleDisposeMs: 50,
  });
  const controller = new AbortController();
  const pending = loader.load(
    { videoId: 'ep1', quality: '1080p', localTime: 10 },
    controller.signal,
  );
  // 等探测与 start 调用发生
  await new Promise((resolve) => setTimeout(resolve, 5));
  assert.equal(sessions.length, 1);
  controller.abort();
  await assert.rejects(pending, (err) => err && err.name === 'AbortError');
  assert.equal(sessions[0].disposed >= 1, true);
  loader.dispose();
});

test('seek preview loader: 预取被 abort 后不再写入 active 资源，后续请求可正常使用', async () => {
  const { createVideo } = createFakeVideoFactory();
  const { createCanvas } = createFakeCanvasFactory();
  const q = [];
  let resolveFetch;
  const loader = new DramaSeekPreviewLoader({
    fetchImpl: (url, init) => {
      q.push(url);
      if (q.length === 1) {
        return new Promise((resolve, reject) => {
          resolveFetch = resolve;
          const abortErr = new Error('Aborted');
          abortErr.name = 'AbortError';
          if (init?.signal?.aborted) reject(abortErr);
          else init?.signal?.addEventListener('abort', () => reject(abortErr), { once: true });
        });
      }
      return Promise.resolve(response(200, 'h264'));
    },
    createVideo,
    createCanvas,
    idleDisposeMs: 50,
  });
  const abort = new AbortController();
  const first = loader.load({ videoId: 'ep1', quality: '1080p', localTime: 1 }, abort.signal);
  abort.abort();
  await assert.rejects(first, (err) => err && err.name === 'AbortError');
  if (resolveFetch) resolveFetch(response(200, 'h264'));

  const second = await loader.load(
    { videoId: 'ep1', quality: '1080p', localTime: 2 },
    new AbortController().signal,
  );
  assert.ok(second);
  loader.dispose();
});

/* ------------------------------------------------------------------ */
/* UI / 页面 / 样式接线                                                */
/* ------------------------------------------------------------------ */

test('seek preview 接线：DramaControls 指针事件/浮层/控制条钉住', () => {
  const controls = readFileSync('src/components/DramaControls/index.tsx', 'utf8');
  for (const needle of [
    'onPointerDown={onProgressPointerDown}',
    'onPointerMove={onProgressPointerMove}',
    'onPointerUp={onProgressPointerUp}',
    'onPointerCancel={onProgressPointerCancel}',
    'onPointerEnter={onProgressPointerEnter}',
    'onPointerLeave={onProgressPointerLeave}',
    'onContextMenu={onProgressContextMenu}',
    'setPointerCapture',
    'requestAnimationFrame',
    'clampSeekPreviewLeft',
    'formatSeekPreviewClock',
    'drama-seek-preview',
    'drama-seek-preview-degraded',
    'seekPreviewResolve',
    'seekPreviewOnline',
    'previewPinned',
    'DramaSeekPreviewController',
    'DramaSeekPreviewLoader',
  ]) {
    assert.ok(controls.includes(needle), `DramaControls 缺少 seek preview 接线：${needle}`);
  }
  // 预览期间控制条保持显示，并通知页面保持 chrome 显示
  assert.match(controls, /const controlsPinned = [^;]*previewPinned/);
  assert.match(controls, /const controlsOverlayOpen = panelsOpen \|\| previewPinned/);
  // 保留键盘/程序触发的 click 路径及原 Item 106 守卫
  assert.match(controls, /if \(!\(displayTotal > 0\)\) return;/);
  assert.match(controls, /Number\.isFinite\(duration\) && duration > 0 \? duration : Number\.MAX_SAFE_INTEGER/);
  assert.ok(controls.includes('previewSuppressClickRef'), '拖动抬手后应抑制随后的一次 click 防止双 seek');
});

test('seek preview 接线：Drama 播放页提供分集/全剧时间轴解析', () => {
  const page = readFileSync('src/pages/Drama/index.tsx', 'utf8');
  assert.ok(page.includes('locateGlobalTime'));
  assert.ok(page.includes('seekPreviewResolve={(sec) => {'));
  assert.ok(page.includes('seekPreviewOnline={online}'));
  assert.ok(page.includes('locateGlobalTime({ episodes, totalDuration: engine.totalDuration }, sec)'));
  assert.ok(page.includes('return { videoId: episode.videoId, quality: qualityLabel, localTime: loc.localTime };'));
  assert.ok(page.includes('return { videoId: data.videoId, quality: qualityLabel, localTime: sec };'));
});

test('seek preview 样式：深色浮层、不拦截指针、边缘夹取依赖 left + translateX(-50%)', () => {
  const css = readFileSync('src/styles/drama.css', 'utf8');
  const progressBlock = css.slice(css.indexOf('.drama-controls-progress {'), css.indexOf('.drama-controls-progress i {'));
  assert.ok(progressBlock.includes('position: relative'));
  assert.ok(progressBlock.includes('touch-action: none'));
  assert.ok(progressBlock.includes('user-select: none'));
  assert.ok(progressBlock.includes('-webkit-touch-callout: none'));
  for (const needle of [
    '.drama-seek-preview {',
    'bottom: calc(100% + 14px);',
    'pointer-events: none;',
    'transform: translateX(-50%);',
    'width: 176px;',
    '.drama-seek-preview-card {',
    'border-radius: 8px;',
    'box-shadow:',
    '.drama-seek-preview-img {',
    'max-height: 136px;',
    '.drama-seek-preview-empty {',
    '.drama-seek-preview-degraded {',
    '.drama-seek-preview-time {',
    'font-variant-numeric: tabular-nums;',
  ]) {
    assert.ok(css.includes(needle), `drama.css 缺少 seek preview 样式：${needle}`);
  }
});
