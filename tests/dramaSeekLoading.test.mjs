import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { readFileSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

/**
 * 回归：分集 MSE 流式播放拖动到未缓冲位置时，controller 必须立即通过 onSeekBuffering(true)
 * 通知页面展示加载指示，并在新流会话可播后清除；切集尚未加载完成时的 seek 目标不能丢失。
 */

const STUB_PLUGIN = {
  name: 'drama-seek-loading-test-stubs',
  setup(builder) {
    builder.onResolve({ filter: /^\.\/playbackPrefs$/ }, () => ({ path: 'playbackPrefs', namespace: 'stub' }));
    builder.onResolve({ filter: /^\.\/dramaTranscode$/ }, () => ({ path: 'dramaTranscode', namespace: 'stub' }));
    builder.onResolve({ filter: /^\.\/dramaQuality$/ }, () => ({ path: 'dramaQuality', namespace: 'stub' }));
    builder.onLoad({ filter: /.*/, namespace: 'stub' }, (args) => {
      if (args.path === 'playbackPrefs') {
        return {
          loader: 'js',
          contents: [
            'export function readDramaPlayerPrefs() { return { rate: 1, volume: 1, muted: false, ratio: "contain" }; }',
            'export function resolveCurrentDramaTranscodePlan() { return { effectiveCores: 4, decode: 2, encode: 2 }; }',
          ].join('\n'),
        };
      }
      if (args.path === 'dramaTranscode') {
        return {
          loader: 'js',
          contents: [
            'export function needsDramaH264Transcode(codec) { return String(codec || "") !== "h264"; }',
            'export function nativeHevcPlaybackSupported() { return true; }',
          ].join('\n'),
        };
      }
      return {
        loader: 'js',
        contents: 'export function withDramaAuthToken(url) { return String(url); }',
      };
    });
  },
};

const tempDir = await mkdtemp(path.join(os.tmpdir(), 'drama-seek-loading-test-'));
const outfile = path.join(tempDir, 'dramaMedia.mjs');
await build({
  entryPoints: [path.resolve('src/services/dramaMedia.ts')],
  bundle: true,
  format: 'esm',
  platform: 'neutral',
  outfile,
  plugins: [STUB_PLUGIN],
  logLevel: 'silent',
});
const mediaModule = await import(pathToFileURL(outfile).href);
const { DramaMediaController } = mediaModule;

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
      if (options.signal.aborted) {
        this.listeners.get(type).delete(wrapped);
      } else {
        options.signal.addEventListener('abort', () => this.listeners.get(type)?.delete(wrapped), { once: true });
      }
    }
  }
  removeEventListener(type, listener) {
    this.listeners.get(type)?.delete(listener);
  }
  emit(type, event = { type, target: this }) {
    for (const listener of [...(this.listeners.get(type) || [])]) listener(event);
  }
}

class FakeClassList {
  constructor() {
    this.items = new Set();
  }
  add(...names) {
    for (const name of names) this.items.add(name);
  }
  remove(...names) {
    for (const name of names) this.items.delete(name);
  }
  contains(name) {
    return this.items.has(name);
  }
}

class FakeVideo extends FakeEventTarget {
  constructor() {
    super();
    this.tagName = 'VIDEO';
    this.className = '';
    this.style = {};
    this.classList = new FakeClassList();
    this.paused = true;
    this.muted = false;
    this.volume = 1;
    this._currentTime = 0;
    this.duration = 60;
    this.readyState = 0;
    this.videoWidth = 1920;
    this.videoHeight = 1080;
    this.error = null;
    this.src = '';
    this.parentElement = null;
    this.playbackRate = 1;
    this.defaultPlaybackRate = 1;
    this.ended = false;
    this.playsInline = false;
    this.preload = '';
    this.controls = false;
    this.disablePictureInPicture = false;
    this.playCalls = 0;
    this.pauseCalls = 0;
    this.removed = false;
    this.buffered = { length: 0, start: () => 0, end: () => 0 };
    this.seekDelayMs = 0;
    this.seeking = false;
  }
  get currentTime() {
    return this._currentTime;
  }
  set currentTime(seconds) {
    this._currentTime = seconds;
    if (this.seekDelayMs > 0) {
      this.seeking = true;
      this.emit('seeking');
      setTimeout(() => {
        this.seeking = false;
        this.emit('seeked');
      }, this.seekDelayMs);
      return;
    }
    this.emit('seeked');
  }
  setAttribute() {}
  removeAttribute(name) {
    if (name === 'src') this.src = '';
  }
  play() {
    this.playCalls += 1;
    if (this.paused) {
      this.paused = false;
      this.emit('play');
      this.emit('playing');
    }
    return Promise.resolve();
  }
  pause() {
    this.pauseCalls += 1;
    if (!this.paused) {
      this.paused = true;
      this.emit('pause');
    }
  }
  load() {
    if (!this.src) {
      this.readyState = 0;
      return;
    }
    this.readyState = 2;
    this.emit('loadedmetadata');
    this.emit('loadeddata');
    this.emit('canplay');
  }
  remove() {
    this.removed = true;
    this.parentElement = null;
  }
}

function makeBuffered(start, end) {
  return {
    length: 1,
    start: () => start,
    end: () => end,
  };
}

class FakeSourceBuffer extends FakeEventTarget {
  constructor() {
    super();
    this.updating = false;
    this.timestampOffset = 0;
    this.buffered = { length: 0, start: () => 0, end: () => 0 };
    this.removed = [];
  }
  appendBuffer() {
    this.updating = true;
    const offset = this.timestampOffset || 0;
    setTimeout(() => {
      if (this.updating === false) return;
      this.buffered = makeBuffered(offset, offset + 8);
      this.updating = false;
      this.emit('updateend');
    }, 0);
  }
  remove(start, end) {
    this.removed.push([start, end]);
    this.updating = true;
    setTimeout(() => {
      this.updating = false;
      this.emit('updateend');
    }, 0);
  }
}

class FakeMediaSource extends FakeEventTarget {
  static isTypeSupported() {
    return true;
  }
  constructor() {
    super();
    this.readyState = 'open';
    this.duration = NaN;
    this.sourceBuffers = [];
    setTimeout(() => {
      if (this.readyState === 'open') this.emit('sourceopen');
    }, 0);
  }
  addSourceBuffer() {
    const sb = new FakeSourceBuffer();
    this.sourceBuffers.push(sb);
    return sb;
  }
  endOfStream() {
    this.readyState = 'ended';
  }
}

class FakeWorker {
  constructor(url) {
    this.url = String(url);
    this.messages = [];
    this.terminated = false;
    this.onmessage = null;
    this.onerror = null;
    this.onmessageerror = null;
  }
  postMessage(message) {
    this.messages.push(message);
  }
  terminate() {
    this.terminated = true;
  }
  deliver(data) {
    this.onmessage?.({ data });
  }
}

const flush = (ms = 20) => new Promise((resolve) => setTimeout(resolve, ms));
const streamUrl = (id) => `http://localhost/drama-stream/${id}?q=720p&hevc=1`;

function setupEnvironment() {
  const env = {
    videos: [],
    workers: [],
    fetchCalls: [],
    originalCreateObjectURL: URL.createObjectURL,
    originalRevokeObjectURL: URL.revokeObjectURL,
  };
  let objectUrlId = 0;
  URL.createObjectURL = () => `blob:test-${++objectUrlId}`;
  URL.revokeObjectURL = () => {};
  globalThis.window = {
    setTimeout: (...args) => setTimeout(...args),
    clearTimeout: (...args) => clearTimeout(...args),
    setInterval: (...args) => setInterval(...args),
    clearInterval: (...args) => clearInterval(...args),
    location: { href: 'http://localhost/' },
  };
  globalThis.document = {
    pictureInPictureElement: null,
    createElement(tag) {
      if (tag === 'video') {
        const video = new FakeVideo();
        env.videos.push(video);
        return video;
      }
      return {};
    },
  };
  globalThis.MediaSource = FakeMediaSource;
  globalThis.Worker = class extends FakeWorker {
    constructor(url) {
      super(url);
      env.workers.push(this);
    }
  };
  globalThis.fetch = async (url, init) => {
    env.fetchCalls.push({ url: String(url), method: init?.method || 'GET' });
    return {
      ok: true,
      status: 200,
      headers: { get: (name) => (name.toLowerCase() === 'x-drama-codec' ? (String(url).includes('native=1') ? 'h264' : 'hevc') : null) },
    };
  };
  return env;
}

function cleanupEnvironment(env) {
  URL.createObjectURL = env.originalCreateObjectURL;
  URL.revokeObjectURL = env.originalRevokeObjectURL;
  delete globalThis.MediaSource;
}

function makeHost() {
  const children = [];
  const stage = {
    children,
    style: {},
    className: '',
    appendChild(node) {
      children.push(node);
      node.parentElement = stage;
      return node;
    },
    replaceChildren() {
      children.length = 0;
    },
  };
  const host = {
    clientWidth: 1080,
    clientHeight: 1920,
    style: {},
    stage,
  };
  return { host, stage };
}

function streamWorker(env, index) {
  const worker = env.workers[index];
  assert.ok(worker, `缺少第 ${index + 1} 个流式 Worker`);
  const job = worker.messages.find((item) => item.type === 'stream-transcode');
  assert.ok(job, 'Worker 尚未收到 stream-transcode');
  return { worker, job };
}

function feedStream(worker, job) {
  worker.deliver({
    type: 'stream-init',
    id: job.id,
    codec: 'video/mp4; codecs="avc1.42E01E"',
    duration: 60,
    startTime: job.startTime,
    width: 1080,
    height: 1920,
    data: new Uint8Array([1, 2, 3, 4]).buffer,
  });
  worker.deliver({
    type: 'stream-segment',
    id: job.id,
    data: new Uint8Array([5, 6, 7, 8]).buffer,
  });
}

async function loadStreamingController(env) {
  const controller = new DramaMediaController();
  const { host, stage } = makeHost();
  controller.attach(host, stage);
  controller.setSource(streamUrl('ep1'));
  const bufferingEvents = [];
  controller.setHandlers({
    onSeekBuffering: (buffering) => bufferingEvents.push(buffering),
  });
  controller.load();
  await flush(10);
  const first = streamWorker(env, 0);
  feedStream(first.worker, first.job);
  await flush(40);
  return { controller, bufferingEvents };
}

test('未缓冲位置拖动：拆旧 MSE 会话前立即通知 seek 缓冲，新会话起播后清除并落在目标时间', async () => {
  const env = setupEnvironment();
  const { controller, bufferingEvents } = await loadStreamingController(env);
  assert.equal(controller.duration, 60);
  await controller.play();
  assert.deepEqual(bufferingEvents, [], '正常起播不应误报 seek 缓冲');

  const started = Date.now();
  controller.currentTime = 30;
  // 同步断言：必须命中未缓冲分支，且在重建 MediaSource 前就通知页面显示加载指示。
  assert.deepEqual(bufferingEvents, [true], '拖动到未缓冲位置应立即进入 seek 缓冲状态');
  assert.ok(Date.now() - started < 50);

  // 新会话还在等待 worker 分段：此时应保持缓冲状态，画面黑但页面有 spinner。
  await flush(30);
  assert.deepEqual(bufferingEvents, [true], '新会话未就绪前不得提前清除加载指示');
  assert.equal(env.workers.length, 2, '未缓冲 seek 应为目标位置新建流式会话');
  const second = streamWorker(env, 1);
  assert.equal(second.job.startTime, 30);

  feedStream(second.worker, second.job);
  await flush(50);
  assert.deepEqual(bufferingEvents, [true, false], '新会话起播后应清除 seek 缓冲状态');
  assert.equal(controller.currentTime, 30, 'seek 目标时间应准确保留');
  assert.equal(env.videos[0].paused, false, '原来在播放则 seek 完成后应继续播放');
  controller.unload();
  cleanupEnvironment(env);
});

test('切集 load 尚未完成时拖动进度：seek 目标暂存，metadata/起播就绪后自动应用而不丢失', async () => {
  const env = setupEnvironment();
  const controller = new DramaMediaController();
  const { host, stage } = makeHost();
  controller.attach(host, stage);
  controller.setSource(streamUrl('ep2'));
  const bufferingEvents = [];
  controller.setHandlers({
    onSeekBuffering: (buffering) => bufferingEvents.push(buffering),
  });
  controller.load();
  // 新集还在 HEAD/MSE 准备阶段就点击进度条：此时 controller 尚未 loaded。
  controller.currentTime = 30;
  assert.equal(controller.currentTime, 30, '加载期间 currentTime 应反映用户目标位置');
  assert.equal(env.workers.length, 0, '拖动不应在加载完成前额外启动 worker');

  await flush(10);
  assert.equal(env.workers.length, 1);
  const first = streamWorker(env, 0);
  feedStream(first.worker, first.job);
  await flush(60);

  // 首段就绪后，暂存的 30s 目标应触发一次新的目标会话，而不是从 0 继续播。
  assert.equal(env.workers.length, 2, '加载完成后应把暂存 seek 应用到目标位置');
  const second = streamWorker(env, 1);
  assert.equal(second.job.startTime, 30);
  assert.deepEqual(bufferingEvents, [true], '应用暂存 seek 时也应有加载指示');
  feedStream(second.worker, second.job);
  await flush(60);
  assert.deepEqual(bufferingEvents, [true, false]);
  assert.equal(controller.currentTime, 30, '暂存的 seek 不应被 load 重置丢失');
  controller.unload();
  cleanupEnvironment(env);
});

test('连续快速拖动：旧会话被顶掉后不得回落整集转码或覆盖新目标，加载状态持续到最新会话就绪', async () => {
  const env = setupEnvironment();
  const { controller, bufferingEvents } = await loadStreamingController(env);
  await controller.play();

  controller.currentTime = 20;
  await flush(5);
  controller.currentTime = 40;
  assert.deepEqual(bufferingEvents, [true], '连续拖动期间应保持加载指示');
  await flush(40);

  // 初始会话 + 两次 seek 会话；被顶掉的第一次 seek 不能误触发整集转码 fallback。
  assert.equal(env.workers.length, 3, '被顶掉的 seek 不应启动额外转码 Worker');
  const latest = streamWorker(env, 2);
  assert.equal(latest.job.startTime, 40, '最终应使用最后一次拖动目标');
  feedStream(latest.worker, latest.job);
  await flush(60);

  assert.deepEqual(bufferingEvents, [true, false], '最新会话就绪后才清除加载指示');
  assert.equal(controller.currentTime, 40);
  assert.equal(env.videos[0].paused, false);
  controller.unload();
  cleanupEnvironment(env);
});

test('页面与进度条接线：seek 缓冲状态绕过 450ms 延迟立即显示加载遮罩，加载中点击不被夹成 0', () => {
  const page = readFileSync(path.resolve('src/pages/Drama/index.tsx'), 'utf8');
  assert.match(page, /onSeekBuffering:\s*\(buffering\)\s*=>\s*\{[\s\S]*?setSeekBuffering\(buffering\);/);
  assert.match(page, /seekBuffering \|\| \(\(switching \|\| preparing\) && showLoading\)/);
  assert.match(page, /正在加载目标位置/);

  const controls = readFileSync(path.resolve('src/components/DramaControls/index.tsx'), 'utf8');
  assert.match(controls, /Number\.isFinite\(duration\) && duration > 0 \? duration : Number\.MAX_SAFE_INTEGER/);
  assert.match(controls, /if \(!\(displayTotal > 0\)\) return;/);
});

async function loadNativeController(env) {
  const controller = new DramaMediaController();
  const { host, stage } = makeHost();
  controller.attach(host, stage);
  controller.setSource('http://localhost/drama-stream/ep-native?q=1080p&hevc=0&native=1');
  const bufferingEvents = [];
  controller.setHandlers({
    onSeekBuffering: (buffering) => bufferingEvents.push(buffering),
  });
  controller.load();
  await flush(30);
  return { controller, bufferingEvents, video: env.videos[0] };
}

test('原生播放未缓冲拖动：立即提示加载，保持到真实 seeked 才清除，且继续播放', async () => {
  const env = setupEnvironment();
  const { controller, bufferingEvents, video } = await loadNativeController(env);
  assert.equal(env.workers.length, 0, 'h264 源应走原生 <video>，不启动转码 Worker');
  await controller.play();
  assert.deepEqual(bufferingEvents, []);
  video.buffered = makeBuffered(0, 5);
  video.seekDelayMs = 40;

  controller.currentTime = 30;
  assert.deepEqual(bufferingEvents, [true], '原生拖动到未缓冲区间应立即显示加载指示');
  assert.equal(controller.currentTime, 30);

  await flush(15);
  // seekVideoTo 的 400ms 超时还没到，但真实 seeked 也未发生：必须继续保持加载指示。
  assert.deepEqual(bufferingEvents, [true], '真实 seeked 前不得提前清除加载指示');

  await flush(45);
  assert.deepEqual(bufferingEvents, [true, false], '真实 seeked 后应清除加载指示');
  assert.equal(controller.currentTime, 30);
  assert.equal(video.paused, false, '拖动后应继续播放');
  controller.unload();
  cleanupEnvironment(env);
});

test('原生播放已缓冲位置拖动：不误报加载指示', async () => {
  const env = setupEnvironment();
  const { controller, bufferingEvents, video } = await loadNativeController(env);
  await controller.play();
  video.buffered = makeBuffered(0, 60);
  video.seekDelayMs = 30;

  controller.currentTime = 20;
  assert.deepEqual(bufferingEvents, [], '已缓冲位置直接 seek，不应闪加载遮罩');
  await flush(50);
  assert.deepEqual(bufferingEvents, []);
  assert.equal(controller.currentTime, 20);
  controller.unload();
  cleanupEnvironment(env);
});

test('加载元数据回调遇到最新用户 seek：旧 pendingSeekRef 不得覆盖新目标（hasPendingSeek 守卫）', async () => {
  const env = setupEnvironment();
  const controller = new DramaMediaController();
  const { host, stage } = makeHost();
  controller.attach(host, stage);
  controller.setSource(streamUrl('ep2'));
  let metadataSawPending = null;
  controller.setHandlers({
    onLoadedMetadata: () => {
      metadataSawPending = controller.hasPendingSeek();
      // 模拟页面旧逻辑：若未识别播放器已有最新 seek，会把上次的 pendingSeekRef/savedRef 写回。
      if (!controller.hasPendingSeek()) controller.currentTime = 10;
    },
  });
  controller.load();
  // 换集加载中用户拖到 35s：这是最新目标，加载完成后不得被旧的 10s 覆盖。
  controller.currentTime = 35;
  assert.equal(controller.hasPendingSeek(), true, '加载期间的拖动应被识别为最新待应用目标');
  await flush(10);
  const first = streamWorker(env, 0);
  feedStream(first.worker, first.job);
  await flush(60);

  assert.equal(metadataSawPending, true, 'metadata 回调时 controller 应报告 hasPendingSeek');
  assert.equal(env.workers.length, 2, '应只为最新目标重建一次流式会话');
  const second = streamWorker(env, 1);
  assert.equal(second.job.startTime, 35, '加载完成后必须落到用户最新目标而不是旧 pendingSeekRef');
  feedStream(second.worker, second.job);
  await flush(60);
  assert.equal(controller.currentTime, 35, '最终当前时间应为最新目标 35s');
  controller.unload();
  cleanupEnvironment(env);
});

test('applyPlayerSeek 完成后清空 seekPromise，后续 applyPendingSeekAfterLoad 不被已完成的 Promise 阻塞', async () => {
  const env = setupEnvironment();
  const { controller } = await loadStreamingController(env);
  await controller.play();

  controller.currentTime = 20;
  await flush(30);
  const second = streamWorker(env, 1);
  assert.equal(second.job.startTime, 20);
  feedStream(second.worker, second.job);
  await flush(60);
  assert.equal(controller.currentTime, 20);
  assert.equal(controller.seekPromise, null, 'seek 完成后必须释放 seekPromise');

  // 模拟加载收尾：页面已把 targets 清掉，此刻才应用用户最新的 pendingSeekMs。
  controller.pendingSeekMs = 40000;
  controller.applyPendingSeekAfterLoad();
  await flush(30);
  assert.equal(env.workers.length, 3, '已完成的旧 Promise 不应阻塞新的 pending seek');
  assert.equal(streamWorker(env, 2).job.startTime, 40);
  feedStream(streamWorker(env, 2).worker, streamWorker(env, 2).job);
  await flush(60);
  assert.equal(controller.currentTime, 40);
  controller.unload();
  cleanupEnvironment(env);
});

test('页面换集/元数据接线：手动切集清空旧 pendingSeekRef，已有最新 seek 时跳过旧进度回填', () => {
  const page = readFileSync(path.resolve('src/pages/Drama/index.tsx'), 'utf8');
  assert.match(
    page,
    /savedRef\.current = null;[^\n]*\n\s*pendingSeekRef\.current = null;[^\n]*\n\s*resumeSeekPendingRef\.current = false;/,
    '手动切集必须清空上一集残留的 pendingSeekRef/resumeSeekPendingRef',
  );
  assert.match(
    page,
    /if \(v\.hasPendingSeek\?\.\(\)\) \{\s*pendingSeekRef\.current = null;\s*resumeSeekPendingRef\.current = false;\s*\} else if \(pendingSeekRef\.current != null\) \{/,
    'onLoadedMetadata 必须优先保留播放器内最新的 pendingSeekMs，跳过旧 pendingSeekRef',
  );
  const media = readFileSync(path.resolve('src/services/dramaMedia.ts'), 'utf8');
  assert.match(media, /hasPendingSeek\(\): boolean \{\s*return this\.pendingSeekMs != null;/);
  assert.match(media, /if \(this\.seekRequestId === requestId\) this\.seekPromise = null;/);
});

