/**
 * 进度条 seek 预览（悬停 / 触摸拖动时显示对应时间点的画面缩略图 + 时间码）。
 *
 * 这个模块只包含纯逻辑（时间/坐标计算、LRU 缓存、请求节流与竞态防护、
 * 失败降级状态机），不直接依赖 DOM，便于单测；真正的取帧实现放在
 * `dramaSeekPreviewLoader.ts`，由页面通过 loader 注入。
 */

export const SEEK_PREVIEW_BUCKET_SEC = 1;
export const SEEK_PREVIEW_OVERLAY_WIDTH = 176;
export const SEEK_PREVIEW_OVERLAY_MAX_HEIGHT = 136;

export interface SeekPreviewTarget {
  videoId: string;
  quality: string;
  localTime: number;
}

export interface SeekPreviewFrame {
  /** data URL（JPEG）或 blob URL，由 loader 自行管理生命周期。 */
  url: string;
  width: number;
  height: number;
}

export type SeekPreviewFrameLoader = (
  target: SeekPreviewTarget,
  signal: AbortSignal,
) => Promise<SeekPreviewFrame | null>;

export interface SeekPreviewResult {
  frame: SeekPreviewFrame | null;
  degraded: boolean;
  target: SeekPreviewTarget;
}

export type SeekPreviewListener = (result: SeekPreviewResult) => void;

/** 把时间夹到 [0, duration - 0.05]，避免 seek 到 duration 末尾触发 ended。 */
export function clampSeekPreviewTime(timeSec: number, durationSec = 0): number {
  const t = Number.isFinite(timeSec) ? Math.max(0, timeSec) : 0;
  if (Number.isFinite(durationSec) && durationSec > 0) {
    return Math.min(t, Math.max(0, durationSec - 0.05));
  }
  return t;
}

/** 根据指针 clientX 与进度条 rect 计算 0..1 的比例（越界夹取）。 */
export function seekPreviewRatio(
  clientX: number,
  rect: { left: number; width: number } | null | undefined,
): number {
  const width = Number(rect?.width);
  if (!rect || !Number.isFinite(width) || width <= 0) return 0;
  const raw = (clientX - rect.left) / width;
  if (!Number.isFinite(raw)) return 0;
  return Math.min(1, Math.max(0, raw));
}

/** 比例 -> 目标时间（分集为当前集时间，全剧为全局时间）。 */
export function seekPreviewTime(ratio: number, totalSec: number): number {
  const total = Number.isFinite(totalSec) && totalSec > 0 ? totalSec : 0;
  const r = Number.isFinite(ratio) ? Math.min(1, Math.max(0, ratio)) : 0;
  return total * r;
}

/** 预览浮层时间码：无效显示 --:--，少于 1 小时 mm:ss，否则 h:mm:ss。 */
export function formatSeekPreviewClock(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '--:--';
  const total = Math.floor(seconds);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const mm = String(m).padStart(2, '0');
  const ss = String(s).padStart(2, '0');
  return h > 0 ? `${h}:${mm}:${ss}` : `${mm}:${ss}`;
}

/** 时间桶：按 bucketSec 向下取整，命中同一桶复用缓存帧。 */
export function seekPreviewBucket(timeSec: number, bucketSec = SEEK_PREVIEW_BUCKET_SEC): number {
  const bucket = Number.isFinite(bucketSec) && bucketSec > 0 ? bucketSec : SEEK_PREVIEW_BUCKET_SEC;
  const t = Number.isFinite(timeSec) ? Math.max(0, timeSec) : 0;
  return Math.floor(t / bucket);
}

/** 缓存 key：同一桶内复用，跨集/跨清晰度/跨时间桶不复用。 */
export function seekPreviewCacheKey(
  videoId: string,
  quality: string,
  timeSec: number,
  bucketSec = SEEK_PREVIEW_BUCKET_SEC,
): string {
  return `${String(videoId || '')}\u0001${String(quality || '')}\u0001${seekPreviewBucket(timeSec, bucketSec)}`;
}

/**
 * 计算浮层相对进度条左边缘的 left（浮层以 translateX(-50%) 居中在指针处）。
 * 靠近进度条/屏幕边缘时夹取，保证浮层完全落在 [edgePad, trackWidth - edgePad] 内；
 * 进度条本身比浮层窄时居中显示。
 */
export function clampSeekPreviewLeft(
  pointerOffsetX: number,
  trackWidth: number,
  overlayWidth: number,
  edgePad = 6,
): number {
  const track = Number.isFinite(trackWidth) && trackWidth > 0 ? trackWidth : 0;
  if (track <= 0) return 0;
  const overlay = Number.isFinite(overlayWidth) && overlayWidth > 0 ? overlayWidth : 0;
  const pad = Math.max(0, Number.isFinite(edgePad) ? edgePad : 0);
  const x = Number.isFinite(pointerOffsetX) ? pointerOffsetX : 0;
  if (overlay + pad * 2 >= track) return track / 2;
  const min = pad + overlay / 2;
  const max = track - pad - overlay / 2;
  return Math.min(max, Math.max(min, x));
}

/** 按视频宽高比计算缩略图尺寸（不放大，限制在 maxWidth × maxHeight 内）。 */
export function computeSeekPreviewThumbnailSize(
  videoWidth: number,
  videoHeight: number,
  maxWidth = SEEK_PREVIEW_OVERLAY_WIDTH,
  maxHeight = SEEK_PREVIEW_OVERLAY_MAX_HEIGHT,
): { width: number; height: number } {
  const w = Number.isFinite(videoWidth) && videoWidth > 0 ? videoWidth : 0;
  const h = Number.isFinite(videoHeight) && videoHeight > 0 ? videoHeight : 0;
  if (!w || !h) return { width: 0, height: 0 };
  const scale = Math.min(1, maxWidth / w, maxHeight / h);
  return {
    width: Math.max(1, Math.round(w * scale)),
    height: Math.max(1, Math.round(h * scale)),
  };
}

export interface SeekPreviewControllerOptions {
  loader: SeekPreviewFrameLoader;
  bucketSec?: number;
  cacheLimit?: number;
  /** 两次加载启动的最小间隔（连续拖动时按该节流持续更新，而不是等指针停稳）。 */
  minIntervalMs?: number;
  /** 连续快速移动后的静默等待（预留给需要更保守节流的调用方，默认 0）。 */
  quietMs?: number;
  /** 失败/不支持降级持续时间，到期后允许重试。 */
  failureTtlMs?: number;
  /** 瞬时错误累计多少次后进入降级。 */
  maxFailures?: number;
  now?: () => number;
  setTimer?: (fn: () => void, ms: number) => unknown;
  clearTimer?: (id: unknown) => void;
  disposeLoader?: () => void;
}

interface LatestRequest {
  seq: number;
  key: string;
  resourceKey: string;
  target: SeekPreviewTarget;
  listener: SeekPreviewListener;
}

interface InFlightLoad {
  seq: number;
  key: string;
  resourceKey: string;
  target: SeekPreviewTarget;
  controller: AbortController;
}

interface FailureState {
  count: number;
  unavailableUntil: number;
}

function isAbortLike(error: unknown): boolean {
  if (!error) return false;
  const name = (error as { name?: unknown }).name;
  return name === 'AbortError';
}

/**
 * 进度条预览控制器：
 * - 只把最新一次 request 对应的结果回调给 UI（latest-wins）；
 * - 相同时间桶命中 LRU 缓存直接同步回调；
 * - 加载中不重复发起，加载完成后若指针仍在快速移动则等静默/间隔再加载最新目标；
 * - 旧请求结果只写入缓存，不乱序覆盖新目标；
 * - loader 返回 null（持久不支持）或连续失败达到上限后降级为仅时间码，
 *   在 TTL 内不再发起请求，到期后自动恢复重试。
 */
export class DramaSeekPreviewController {
  private readonly loader: SeekPreviewFrameLoader;
  private readonly bucketSec: number;
  private readonly cacheLimit: number;
  private readonly minIntervalMs: number;
  private readonly failureTtlMs: number;
  private readonly maxFailures: number;
  private readonly now: () => number;
  private readonly setTimer: (fn: () => void, ms: number) => unknown;
  private readonly clearTimer: (id: unknown) => void;
  private readonly disposeLoader?: () => void;

  private readonly cache = new Map<string, SeekPreviewFrame>();
  private readonly failures = new Map<string, FailureState>();

  private seq = 0;
  private latest: LatestRequest | null = null;
  private latestDeliveredSeq = 0;
  private inFlight: InFlightLoad | null = null;
  private timerId: unknown = null;
  private lastLoadStart = Number.NEGATIVE_INFINITY;
  private disposed = false;

  constructor(options: SeekPreviewControllerOptions) {
    this.loader = options.loader;
    this.bucketSec =
      Number.isFinite(options.bucketSec) && (options.bucketSec as number) > 0
        ? (options.bucketSec as number)
        : SEEK_PREVIEW_BUCKET_SEC;
    this.cacheLimit =
      Number.isFinite(options.cacheLimit) && (options.cacheLimit as number) > 0
        ? Math.floor(options.cacheLimit as number)
        : 24;
    this.minIntervalMs =
      Number.isFinite(options.minIntervalMs) && (options.minIntervalMs as number) >= 0
        ? (options.minIntervalMs as number)
        : 90;
    this.failureTtlMs =
      Number.isFinite(options.failureTtlMs) && (options.failureTtlMs as number) >= 0
        ? (options.failureTtlMs as number)
        : 15000;
    this.maxFailures =
      Number.isFinite(options.maxFailures) && (options.maxFailures as number) > 0
        ? Math.floor(options.maxFailures as number)
        : 3;
    this.now = options.now || (() => Date.now());
    this.setTimer =
      options.setTimer ||
      ((fn, ms) => setTimeout(fn, ms) as unknown);
    this.clearTimer =
      options.clearTimer ||
      ((id) => clearTimeout(id as ReturnType<typeof setTimeout>));
    this.disposeLoader = options.disposeLoader;
  }

  /** 发起一次预览请求；返回本次请求序号（可用于测试/调试）。 */
  request(target: SeekPreviewTarget, listener: SeekPreviewListener): number {
    const seq = ++this.seq;
    if (this.disposed) return seq;
    const normalized: SeekPreviewTarget = {
      videoId: String(target?.videoId || ''),
      quality: String(target?.quality || ''),
      localTime: Number.isFinite(target?.localTime) ? Math.max(0, target.localTime) : 0,
    };
    const resourceKey = `${normalized.videoId}\u0001${normalized.quality}`;
    const key = seekPreviewCacheKey(normalized.videoId, normalized.quality, normalized.localTime, this.bucketSec);
    this.latest = { seq, key, resourceKey, target: normalized, listener };
    this.cancelTimer();

    const cached = this.cacheGet(key);
    if (cached) {
      this.deliver(seq, cached, false);
      return seq;
    }
    if (this.isUnavailable(resourceKey)) {
      this.deliver(seq, null, true);
      return seq;
    }
    if (this.inFlight && this.inFlight.key === key) {
      // 同一时间桶正在加载：复用这次加载，完成后会回调给最新的 listener。
      return seq;
    }
    // 加载中不打断在途任务（尤其是 MSE/WASM 会话启动，反复 abort 会导致一直出不来帧）；
    // 最新目标先记下，等在途任务结束或节流定时器到点后只加载最新目标。
    if (this.inFlight) return seq;
    const sinceStart = this.now() - this.lastLoadStart;
    if (sinceStart < this.minIntervalMs) {
      // 已有定时器就让它按最早到期时间触发（内部 pump 读取最新目标），
      // 不能因为每次 pointermove 都重置定时器而在连续拖动时永远不出帧。
      if (this.timerId === null) this.schedule(this.minIntervalMs - sinceStart);
      return seq;
    }
    this.pump();
    return seq;
  }

  /** 取消/隐藏预览：中止在途请求并丢弃尚未回调的目标；可继续复用。 */
  cancel(): void {
    this.latest = null;
    this.cancelTimer();
    const inflight = this.inFlight;
    this.inFlight = null;
    if (inflight) {
      try {
        inflight.controller.abort();
      } catch {
        /* ignore */
      }
    }
    this.lastLoadStart = Number.NEGATIVE_INFINITY;
  }

  /** 销毁：取消请求、清空缓存与降级状态，并释放 loader。 */
  dispose(): void {
    if (this.disposed) return;
    this.cancel();
    this.disposed = true;
    this.cache.clear();
    this.failures.clear();
    try {
      this.disposeLoader?.();
    } catch {
      /* ignore */
    }
  }

  /** 当前缓存帧数（测试/调试）。 */
  get cacheSize(): number {
    return this.cache.size;
  }

  /** 指定资源是否处于降级期（测试/调试）。 */
  isResourceUnavailable(videoId: string, quality: string): boolean {
    return this.isUnavailable(`${String(videoId || '')}\u0001${String(quality || '')}`);
  }

  /** 清空帧缓存（保留降级状态）；切集等场景可按需调用。 */
  clearCache(): void {
    this.cache.clear();
  }

  private cacheGet(key: string): SeekPreviewFrame | null {
    const hit = this.cache.get(key);
    if (!hit) return null;
    // Map 保持插入顺序，命中后移到末尾实现 LRU。
    this.cache.delete(key);
    this.cache.set(key, hit);
    return hit;
  }

  private cacheSet(key: string, frame: SeekPreviewFrame): void {
    if (this.cache.has(key)) this.cache.delete(key);
    this.cache.set(key, frame);
    while (this.cache.size > this.cacheLimit) {
      const oldest = this.cache.keys().next();
      if (oldest.done) break;
      this.cache.delete(oldest.value);
    }
  }

  private isUnavailable(resourceKey: string): boolean {
    const state = this.failures.get(resourceKey);
    if (!state) return false;
    if (state.unavailableUntil > this.now()) return true;
    if (state.unavailableUntil > 0) this.failures.delete(resourceKey);
    return false;
  }

  private markUnavailable(resourceKey: string): void {
    this.failures.set(resourceKey, {
      count: this.maxFailures,
      unavailableUntil: this.now() + this.failureTtlMs,
    });
  }

  private recordTransientFailure(resourceKey: string): void {
    const now = this.now();
    const prev = this.failures.get(resourceKey);
    const prevActive = prev && !(prev.unavailableUntil > 0 && prev.unavailableUntil <= now) ? prev : null;
    const count = (prevActive ? prevActive.count : 0) + 1;
    if (count >= this.maxFailures) {
      this.failures.set(resourceKey, { count, unavailableUntil: now + this.failureTtlMs });
    } else {
      this.failures.set(resourceKey, { count, unavailableUntil: 0 });
    }
  }

  private clearFailures(resourceKey: string): void {
    this.failures.delete(resourceKey);
  }

  private deliver(seq: number, frame: SeekPreviewFrame | null, degraded: boolean): void {
    const latest = this.latest;
    if (!latest || latest.seq !== seq) return;
    this.latestDeliveredSeq = seq;
    try {
      latest.listener({ frame, degraded, target: latest.target });
    } catch {
      /* 回调异常不能影响控制器状态 */
    }
  }

  private cancelTimer(): void {
    if (this.timerId !== null) {
      try {
        this.clearTimer(this.timerId);
      } catch {
        /* ignore */
      }
      this.timerId = null;
    }
  }

  private schedule(delayMs: number): void {
    this.cancelTimer();
    this.timerId = this.setTimer(
      () => {
        this.timerId = null;
        this.pump();
      },
      Math.max(0, delayMs),
    );
  }

  private pump(): void {
    if (this.disposed || !this.latest || this.inFlight) return;
    const latest = this.latest;
    if (this.latestDeliveredSeq === latest.seq) return;

    const cached = this.cacheGet(latest.key);
    if (cached) {
      this.deliver(latest.seq, cached, false);
      return;
    }
    if (this.isUnavailable(latest.resourceKey)) {
      this.deliver(latest.seq, null, true);
      return;
    }
    const now = this.now();
    const sinceStart = now - this.lastLoadStart;
    if (sinceStart < this.minIntervalMs) {
      this.schedule(this.minIntervalMs - sinceStart);
      return;
    }
    this.startLoad(latest);
  }

  private startLoad(request: LatestRequest): void {
    const controller = new AbortController();
    const inflight: InFlightLoad = {
      seq: request.seq,
      key: request.key,
      resourceKey: request.resourceKey,
      target: request.target,
      controller,
    };
    this.inFlight = inflight;
    this.lastLoadStart = this.now();
    let promise: Promise<SeekPreviewFrame | null>;
    try {
      promise = Promise.resolve(this.loader(request.target, controller.signal));
    } catch (error) {
      promise = Promise.reject(error);
    }
    promise.then(
      (frame) => this.finishLoad(inflight, frame, null),
      (error) => this.finishLoad(inflight, null, error || new Error('seek preview failed')),
    );
  }

  private finishLoad(
    inflight: InFlightLoad,
    frame: SeekPreviewFrame | null,
    error: unknown,
  ): void {
    // 只处理当前在途任务；被 cancel 或被新任务替换的旧任务直接丢弃。
    const current = this.inFlight === inflight;
    if (current) this.inFlight = null;
    if (this.disposed) return;
    if (inflight.controller.signal.aborted || isAbortLike(error)) {
      // 被取消的请求不写缓存也不降级；若已有最新目标则继续调度。
      if (current && this.latest) this.pumpAfterBurst();
      return;
    }
    if (!current) return;

    if (error) {
      this.recordTransientFailure(inflight.resourceKey);
    } else if (frame) {
      this.cacheSet(inflight.key, frame);
      this.clearFailures(inflight.resourceKey);
    } else {
      // loader 返回 null 表示该资源持久不支持，直接降级避免反复重试。
      this.markUnavailable(inflight.resourceKey);
    }

    const latest = this.latest;
    if (latest && latest.key === inflight.key) {
      if (error) {
        this.deliver(latest.seq, null, true);
      } else if (frame) {
        this.deliver(latest.seq, frame, false);
      } else {
        this.deliver(latest.seq, null, true);
      }
    }
    this.pumpAfterBurst();
  }

  private pumpAfterBurst(): void {
    if (this.disposed || !this.latest || this.inFlight) return;
    if (this.latestDeliveredSeq === this.latest.seq) return;
    this.pump();
  }
}
