/**
 * 浏览器端 seek 预览取帧器：
 * - 先用 HEAD /drama-stream 探测编码：H.264 / 原生 HEVC 走隐藏 `<video>` 直接 seek 取帧；
 * - VVC 或浏览器不支持原生 HEVC 时，走独立的 MSE 流式转码会话（不进主播放器、不上传缓存），
 *   在目标时间附近起播、seek 到目标时间，再把画面缩到 canvas 导出 JPEG data URL。
 *
 * 所有解码资源都在离屏隐藏 video 中进行，任何失败只返回 null 或抛错交给
 * `DramaSeekPreviewController` 降级，不会影响主播放器。
 */
import {
  dramaNeedsH264ForCodec,
  dramaStreamUrl,
  nativeHevcPlaybackSupported,
  withDramaAuthToken,
} from './dramaQuality';
import {
  openDramaPreviewStream,
  type DramaPreviewStreamHandle,
  type DramaPreviewStreamOptions,
} from './dramaMedia';
import {
  clampSeekPreviewTime,
  computeSeekPreviewThumbnailSize,
  SEEK_PREVIEW_OVERLAY_MAX_HEIGHT,
  SEEK_PREVIEW_OVERLAY_WIDTH,
  type SeekPreviewFrame,
  type SeekPreviewFrameLoader,
  type SeekPreviewTarget,
} from './dramaSeekPreview';

type PreviewMode = 'native' | 'stream';
type MediaWaitResult = 'ok' | 'error' | 'timeout' | 'abort';
type PreviewStreamFactory = (
  video: HTMLVideoElement,
  streamUrl: string,
  startTime: number,
  options?: DramaPreviewStreamOptions,
) => DramaPreviewStreamHandle;

export interface DramaSeekPreviewLoaderOptions {
  isOnline?: () => boolean;
  fetchImpl?: (input: string, init?: RequestInit) => Promise<Response>;
  createVideo?: () => HTMLVideoElement;
  createCanvas?: () => HTMLCanvasElement;
  streamFactory?: PreviewStreamFactory;
  /** 预览转码使用的线程比例（相对主转码计划），降低对主播放器的抢占。 */
  threadScale?: number;
  /** 无预览请求后多久释放隐藏 video / 转码 worker。 */
  idleDisposeMs?: number;
  readyTimeoutMs?: number;
  seekTimeoutMs?: number;
  frameTimeoutMs?: number;
  streamBufferWaitMs?: number;
  maxEntries?: number;
}

interface PreviewEntry {
  resourceKey: string;
  videoId: string;
  quality: string;
  /** 探测到的取帧路径；null 表示尚未探测。 */
  mode: PreviewMode | null;
  /** 原生路径的隐藏 video（也用于当前 MSE 会话）。 */
  video: HTMLVideoElement | null;
  nativeSrcLoaded: boolean;
  session: DramaPreviewStreamHandle | null;
  sessionVideo: HTMLVideoElement | null;
  sessionStartTime: number | null;
  sessionFatal: boolean;
  canvas: HTMLCanvasElement | null;
  idleTimer: ReturnType<typeof setTimeout> | null;
  disposed: boolean;
}

function previewAbortError(): Error {
  try {
    if (typeof DOMException !== 'undefined') return new DOMException('Aborted', 'AbortError');
  } catch {
    /* fall through */
  }
  const err = new Error('Aborted');
  err.name = 'AbortError';
  return err;
}

function throwIfAborted(signal: AbortSignal | undefined): void {
  if (signal?.aborted) throw previewAbortError();
}

function isPreviewAbort(error: unknown): boolean {
  return !!error && typeof error === 'object' && (error as { name?: unknown }).name === 'AbortError';
}

/** 把内部 wait/seek 统一成可读错误；不吞掉 AbortError。 */
function toPreviewError(error: unknown): Error {
  if (isPreviewAbort(error)) return previewAbortError();
  if (error instanceof Error) return error;
  const err = new Error(String(error || 'seek preview failed'));
  err.name = 'SeekPreviewError';
  return err;
}

export class DramaSeekPreviewLoader {
  private readonly options: DramaSeekPreviewLoaderOptions;
  private readonly entries = new Map<string, PreviewEntry>();
  private disposed = false;

  constructor(options: DramaSeekPreviewLoaderOptions = {}) {
    this.options = options;
  }

  /** 与 `SeekPreviewFrameLoader` 签名一致，可直接注入控制器。 */
  load: SeekPreviewFrameLoader = async (
    target: SeekPreviewTarget,
    signal: AbortSignal,
  ): Promise<SeekPreviewFrame | null> => {
    throwIfAborted(signal);
    if (this.disposed) return null;
    const videoId = String(target?.videoId || '').trim();
    if (!videoId) return null;
    const entry = this.getEntry(videoId, String(target?.quality || ''));
    this.clearIdle(entry);
    try {
      const mode = await this.ensureMode(entry, signal);
      throwIfAborted(signal);
      if (!mode) return null;
      const frame =
        mode === 'native'
          ? await this.captureNative(entry, target, signal)
          : await this.captureStream(entry, target, signal);
      return frame;
    } catch (error) {
      throw toPreviewError(error);
    } finally {
      if (signal.aborted || this.disposed) {
        this.disposeActive(entry);
      }
      if (!entry.disposed && !this.disposed) this.armIdle(entry);
    }
  };

  /** 立即释放所有隐藏 video / 转码会话并取消 idle 定时器。 */
  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    for (const entry of Array.from(this.entries.values())) {
      this.disposeEntry(entry);
    }
    this.entries.clear();
  }

  /** 当前保留的资源条目数量（测试/调试）。 */
  get entryCount(): number {
    return this.entries.size;
  }

  private isOnline(): boolean {
    if (this.options.isOnline) {
      try {
        return this.options.isOnline();
      } catch {
        return true;
      }
    }
    if (typeof navigator !== 'undefined' && typeof navigator.onLine === 'boolean') {
      return navigator.onLine;
    }
    return true;
  }

  private getEntry(videoId: string, quality: string): PreviewEntry {
    const resourceKey = `${videoId}\u0001${quality}`;
    const existing = this.entries.get(resourceKey);
    if (existing) {
      // LRU：命中后移到末尾
      this.entries.delete(resourceKey);
      this.entries.set(resourceKey, existing);
      return existing;
    }
    const entry: PreviewEntry = {
      resourceKey,
      videoId,
      quality,
      mode: null,
      video: null,
      nativeSrcLoaded: false,
      session: null,
      sessionVideo: null,
      sessionStartTime: null,
      sessionFatal: false,
      canvas: null,
      idleTimer: null,
      disposed: false,
    };
    this.entries.set(resourceKey, entry);
    const limit =
      Number.isFinite(this.options.maxEntries) && (this.options.maxEntries as number) > 0
        ? Math.floor(this.options.maxEntries as number)
        : 3;
    while (this.entries.size > limit) {
      const oldestKey = this.entries.keys().next();
      if (oldestKey.done) break;
      const oldest = this.entries.get(oldestKey.value);
      this.entries.delete(oldestKey.value);
      if (oldest) this.disposeEntry(oldest);
    }
    return entry;
  }

  private createHiddenVideo(): HTMLVideoElement {
    const factory =
      this.options.createVideo ||
      (() => {
        if (typeof document === 'undefined') throw new Error('document is not available');
        return document.createElement('video');
      });
    const video = factory();
    try {
      video.muted = true;
      video.defaultMuted = true;
      video.playsInline = true;
      video.preload = 'auto';
      video.setAttribute('muted', '');
      video.setAttribute('playsinline', '');
      video.setAttribute('aria-hidden', 'true');
      video.setAttribute('tabindex', '-1');
    } catch {
      /* fake/partial element */
    }
    try {
      if (video.style) {
        video.style.position = 'fixed';
        video.style.left = '-10000px';
        video.style.top = '0';
        video.style.width = '2px';
        video.style.height = '2px';
        video.style.opacity = '0';
        video.style.pointerEvents = 'none';
        video.style.zIndex = '-1';
      }
    } catch {
      /* ignore */
    }
    try {
      (video as unknown as { disablePictureInPicture?: boolean }).disablePictureInPicture = true;
    } catch {
      /* ignore */
    }
    try {
      if (typeof document !== 'undefined' && document.body && typeof document.body.appendChild === 'function') {
        document.body.appendChild(video);
      }
    } catch {
      /* ignore */
    }
    return video;
  }

  private createCanvas(): HTMLCanvasElement {
    if (this.options.createCanvas) return this.options.createCanvas();
    if (typeof document === 'undefined') throw new Error('document is not available');
    return document.createElement('canvas');
  }

  private destroyVideo(video: HTMLVideoElement | null): void {
    if (!video) return;
    try {
      if (typeof video.pause === 'function') video.pause();
    } catch {
      /* ignore */
    }
    try {
      if (typeof video.removeAttribute === 'function') video.removeAttribute('src');
      else video.src = '';
    } catch {
      /* ignore */
    }
    try {
      if (typeof video.load === 'function') video.load();
    } catch {
      /* ignore */
    }
    try {
      if (video.parentNode && typeof video.parentNode.removeChild === 'function') {
        video.parentNode.removeChild(video);
      }
    } catch {
      /* ignore */
    }
  }

  /** 释放当前解码资源（隐藏 video、MSE 会话），保留探测结果与 LRU 条目。 */
  private disposeActive(entry: PreviewEntry): void {
    if (entry.session) {
      try {
        entry.session.dispose();
      } catch {
        /* ignore */
      }
      entry.session = null;
    }
    if (entry.sessionVideo && entry.sessionVideo !== entry.video) {
      this.destroyVideo(entry.sessionVideo);
    }
    entry.sessionVideo = null;
    entry.sessionStartTime = null;
    entry.sessionFatal = false;
    if (entry.video) {
      this.destroyVideo(entry.video);
      entry.video = null;
    }
    entry.nativeSrcLoaded = false;
  }

  private disposeEntry(entry: PreviewEntry): void {
    if (entry.disposed) return;
    entry.disposed = true;
    this.clearIdle(entry);
    this.disposeActive(entry);
    entry.canvas = null;
  }

  private clearIdle(entry: PreviewEntry): void {
    if (entry.idleTimer !== null) {
      try {
        clearTimeout(entry.idleTimer);
      } catch {
        /* ignore */
      }
      entry.idleTimer = null;
    }
  }

  private armIdle(entry: PreviewEntry): void {
    this.clearIdle(entry);
    if (entry.disposed || this.disposed) return;
    const rawIdle = this.options.idleDisposeMs;
    const idleMs = Number.isFinite(rawIdle) && (rawIdle as number) >= 0 ? (rawIdle as number) : 4000;
    const timer = setTimeout(() => {
      entry.idleTimer = null;
      if (this.entries.get(entry.resourceKey) === entry) {
        this.entries.delete(entry.resourceKey);
      }
      this.disposeEntry(entry);
    }, idleMs);
    try {
      (timer as unknown as { unref?: () => void }).unref?.();
    } catch {
      /* browser timer */
    }
    entry.idleTimer = timer;
  }

  private streamUrlFor(entry: PreviewEntry, nativeHevc: boolean): string {
    return dramaStreamUrl(entry.videoId, entry.quality, this.isOnline(), nativeHevc);
  }

  private async ensureMode(entry: PreviewEntry, signal: AbortSignal): Promise<PreviewMode | null> {
    if (entry.mode) return entry.mode;
    const mode = await this.probeMode(entry, signal);
    throwIfAborted(signal);
    if (mode && !entry.disposed) entry.mode = mode;
    return mode;
  }

  private async probeMode(entry: PreviewEntry, signal: AbortSignal): Promise<PreviewMode | null> {
    throwIfAborted(signal);
    const fetchFn =
      this.options.fetchImpl ||
      (typeof fetch === 'function' ? (input: string, init?: RequestInit) => fetch(input, init) : null);
    if (!fetchFn) throw new Error('fetch is not available');
    const nativeHevc = nativeHevcPlaybackSupported();
    const url = withDramaAuthToken(this.streamUrlFor(entry, nativeHevc));
    let response: Response;
    try {
      response = await fetchFn(url, { method: 'HEAD', cache: 'no-store', signal });
    } catch (error) {
      if (signal.aborted || isPreviewAbort(error)) throw previewAbortError();
      throw new Error(`seek preview probe failed: ${error instanceof Error ? error.message : String(error)}`);
    }
    throwIfAborted(signal);
    if (!response || !response.ok) {
      throw new Error(`seek preview probe failed (${response?.status || 0})`);
    }
    let codec = '';
    try {
      codec = String(response.headers?.get?.('X-Drama-Codec') || '').trim().toLowerCase();
    } catch {
      codec = '';
    }
    return dramaNeedsH264ForCodec(codec, nativeHevc) ? 'stream' : 'native';
  }

  private waitForMediaEvent(
    video: HTMLVideoElement,
    events: string[],
    timeoutMs: number,
    signal: AbortSignal,
  ): Promise<MediaWaitResult> {
    if (signal.aborted) return Promise.resolve('abort');
    return new Promise<MediaWaitResult>((resolve) => {
      let done = false;
      let timer: ReturnType<typeof setTimeout> | null = null;
      const finish = (result: MediaWaitResult) => {
        if (done) return;
        done = true;
        if (timer !== null) {
          try {
            clearTimeout(timer);
          } catch {
            /* ignore */
          }
          timer = null;
        }
        for (const name of events) {
          try {
            video.removeEventListener(name, onEvent);
          } catch {
            /* ignore */
          }
        }
        try {
          signal.removeEventListener('abort', onAbort);
        } catch {
          /* ignore */
        }
        resolve(result);
      };
      const onEvent = (event: Event) => {
        if (event?.type === 'error' || video.error) finish('error');
        else finish('ok');
      };
      const onAbort = () => finish('abort');
      for (const name of events) {
        try {
          video.addEventListener(name, onEvent);
        } catch {
          /* ignore */
        }
      }
      try {
        signal.addEventListener('abort', onAbort, { once: true });
      } catch {
        /* ignore */
      }
      const ms = Number.isFinite(timeoutMs) && timeoutMs >= 0 ? timeoutMs : 0;
      timer = setTimeout(() => finish('timeout'), ms);
    });
  }

  private async waitForMetadata(
    video: HTMLVideoElement,
    signal: AbortSignal,
  ): Promise<boolean> {
    throwIfAborted(signal);
    if (video.error) return false;
    if (video.readyState >= 1) return true;
    const readyMs = Number.isFinite(this.options.readyTimeoutMs) ? (this.options.readyTimeoutMs as number) : 6000;
    const result = await this.waitForMediaEvent(
      video,
      ['loadedmetadata', 'loadeddata', 'canplay', 'error'],
      readyMs,
      signal,
    );
    if (result === 'abort') throw previewAbortError();
    if (result === 'error') return false;
    if (result === 'timeout') throw new Error('seek preview metadata timeout');
    return true;
  }

  private async waitForPresentationFrame(video: HTMLVideoElement, signal: AbortSignal): Promise<void> {
    throwIfAborted(signal);
    const rvfc = (video as unknown as {
      requestVideoFrameCallback?: (cb: () => void) => number;
      cancelVideoFrameCallback?: (handle: number) => void;
    }).requestVideoFrameCallback;
    if (typeof rvfc !== 'function') return;
    const frameMs = Number.isFinite(this.options.frameTimeoutMs)
      ? Math.max(0, this.options.frameTimeoutMs as number)
      : 180;
    await new Promise<void>((resolve) => {
      let done = false;
      let handle: number | null = null;
      let timer: ReturnType<typeof setTimeout> | null = null;
      const finish = () => {
        if (done) return;
        done = true;
        if (timer !== null) {
          try {
            clearTimeout(timer);
          } catch {
            /* ignore */
          }
          timer = null;
        }
        try {
          signal.removeEventListener('abort', finish);
        } catch {
          /* ignore */
        }
        resolve();
      };
      try {
        handle = rvfc.call(video, finish);
      } catch {
        finish();
        return;
      }
      timer = setTimeout(() => {
        if (handle !== null) {
          try {
            (video as unknown as { cancelVideoFrameCallback?: (h: number) => void }).cancelVideoFrameCallback?.(handle);
          } catch {
            /* ignore */
          }
        }
        finish();
      }, frameMs);
      try {
        signal.addEventListener('abort', finish, { once: true });
      } catch {
        /* ignore */
      }
    });
    throwIfAborted(signal);
  }

  private drawFrame(entry: PreviewEntry, video: HTMLVideoElement): SeekPreviewFrame | null {
    const vw = Number(video.videoWidth) || 0;
    const vh = Number(video.videoHeight) || 0;
    const size = computeSeekPreviewThumbnailSize(
      vw,
      vh,
      SEEK_PREVIEW_OVERLAY_WIDTH,
      SEEK_PREVIEW_OVERLAY_MAX_HEIGHT,
    );
    if (!size.width || !size.height) return null;
    let canvas: HTMLCanvasElement;
    try {
      if (!entry.canvas) entry.canvas = this.createCanvas();
      canvas = entry.canvas;
      canvas.width = size.width;
      canvas.height = size.height;
      const ctx = canvas.getContext('2d');
      if (!ctx || typeof ctx.drawImage !== 'function') return null;
      ctx.drawImage(video, 0, 0, size.width, size.height);
      const url = canvas.toDataURL('image/jpeg', 0.72);
      if (!url || url === 'data:,') return null;
      return { url, width: size.width, height: size.height };
    } catch {
      return null;
    }
  }

  /**
   * 在指定的隐藏 video 上 seek 到目标时间并抓帧。
   * 返回 null 表示当前画面不可用（无有效尺寸/取帧异常）。
   */
  private async seekAndCapture(
    entry: PreviewEntry,
    video: HTMLVideoElement,
    timeSec: number,
    signal: AbortSignal,
  ): Promise<SeekPreviewFrame | null> {
    throwIfAborted(signal);
    const duration = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : 0;
    const target = clampSeekPreviewTime(timeSec, duration);
    const current = Number.isFinite(video.currentTime) ? video.currentTime : 0;
    const near = Math.abs(current - target) < 0.04;
    if (!near) {
      try {
        video.currentTime = target;
      } catch {
        throw new Error('seek preview seek failed');
      }
      const seekMs = Number.isFinite(this.options.seekTimeoutMs)
        ? Math.max(0, this.options.seekTimeoutMs as number)
        : 3500;
      const result = await this.waitForMediaEvent(video, ['seeked', 'error'], seekMs, signal);
      if (result === 'abort') throw previewAbortError();
      if (result === 'error') return null;
      if (result === 'timeout') {
        // 超时不能拿旧帧冒充，直接报错交给控制器节流/降级。
        throw new Error('seek preview seek timeout');
      }
    }
    if (video.error) return null;
    if (!(video.readyState >= 2)) {
      const readyMs = Number.isFinite(this.options.frameTimeoutMs)
        ? Math.max(200, this.options.frameTimeoutMs as number)
        : 400;
      const result = await this.waitForMediaEvent(
        video,
        ['loadeddata', 'canplay', 'seeked', 'error'],
        readyMs,
        signal,
      );
      if (result === 'abort') throw previewAbortError();
      if (result === 'error') return null;
      if (result === 'timeout' && !(video.readyState >= 2)) {
        // 帧还没解码出来是瞬时失败，不能返回 null 被当成“永久不支持”长时间降级。
        throw new Error('seek preview frame timeout');
      }
    }
    await this.waitForPresentationFrame(video, signal);
    if (signal.aborted) throw previewAbortError();
    return this.drawFrame(entry, video);
  }

  private async captureNative(
    entry: PreviewEntry,
    target: SeekPreviewTarget,
    signal: AbortSignal,
  ): Promise<SeekPreviewFrame | null> {
    throwIfAborted(signal);
    const nativeHevc = nativeHevcPlaybackSupported();
    const srcUrl = withDramaAuthToken(this.streamUrlFor(entry, nativeHevc));
    if (!entry.video) {
      entry.video = this.createHiddenVideo();
      entry.nativeSrcLoaded = false;
    }
    const video = entry.video;
    if (!entry.nativeSrcLoaded) {
      entry.nativeSrcLoaded = true;
      try {
        video.src = srcUrl;
        if (typeof video.load === 'function') video.load();
      } catch {
        return null;
      }
    }
    const ready = await this.waitForMetadata(video, signal);
    if (!ready) {
      // 解码/加载失败：释放当前 video，等降级 TTL 到期后可重新建立资源重试。
      if (entry.video === video) {
        entry.video = null;
        entry.nativeSrcLoaded = false;
      }
      this.destroyVideo(video);
      return null;
    }
    return this.seekAndCapture(entry, video, target.localTime, signal);
  }

  private waitForStreamBuffered(
    entry: PreviewEntry,
    session: DramaPreviewStreamHandle,
    timeSec: number,
    signal: AbortSignal,
    timeoutMs: number,
  ): Promise<boolean> {
    if (session.isTimeBuffered(timeSec)) return Promise.resolve(true);
    if (signal.aborted) return Promise.reject(previewAbortError());
    const limit = Number.isFinite(timeoutMs) && timeoutMs >= 0 ? timeoutMs : 0;
    const startedAt = Date.now();
    return new Promise<boolean>((resolve, reject) => {
      let done = false;
      let timer: ReturnType<typeof setTimeout> | null = null;
      const cleanup = () => {
        if (timer !== null) {
          try {
            clearTimeout(timer);
          } catch {
            /* ignore */
          }
          timer = null;
        }
        try {
          signal.removeEventListener('abort', onAbort);
        } catch {
          /* ignore */
        }
      };
      const finish = (ok: boolean) => {
        if (done) return;
        done = true;
        cleanup();
        resolve(ok);
      };
      const onAbort = () => {
        if (done) return;
        done = true;
        cleanup();
        reject(previewAbortError());
      };
      const poll = () => {
        if (done) return;
        if (entry.disposed || entry.session !== session || entry.sessionFatal) {
          finish(false);
          return;
        }
        if (signal.aborted) {
          onAbort();
          return;
        }
        try {
          if (session.isTimeBuffered(timeSec)) {
            finish(true);
            return;
          }
        } catch {
          finish(false);
          return;
        }
        if (Date.now() - startedAt >= limit) {
          finish(false);
          return;
        }
        timer = setTimeout(poll, Math.min(60, Math.max(10, limit)));
      };
      try {
        signal.addEventListener('abort', onAbort, { once: true });
      } catch {
        /* ignore */
      }
      poll();
    });
  }

  private disposeStream(entry: PreviewEntry): void {
    if (entry.session) {
      try {
        entry.session.dispose();
      } catch {
        /* ignore */
      }
      entry.session = null;
    }
    if (entry.sessionVideo) {
      if (entry.video === entry.sessionVideo) entry.video = null;
      this.destroyVideo(entry.sessionVideo);
      entry.sessionVideo = null;
    }
    entry.sessionStartTime = null;
    entry.sessionFatal = false;
  }

  private async startStreamSession(
    entry: PreviewEntry,
    timeSec: number,
    signal: AbortSignal,
  ): Promise<SeekPreviewFrame | null> {
    throwIfAborted(signal);
    this.disposeStream(entry);
    const factory: PreviewStreamFactory =
      this.options.streamFactory ||
      ((video, streamUrl, startTime, options) => openDramaPreviewStream(video, streamUrl, startTime, options));
    const video = this.createHiddenVideo();
    const startTime = Math.max(0, Number.isFinite(timeSec) ? timeSec : 0);
    let session: DramaPreviewStreamHandle;
    try {
      const rawOptions: DramaPreviewStreamOptions = {
        threadScale:
          Number.isFinite(this.options.threadScale) ? (this.options.threadScale as number) : 0.35,
        onFatal: () => {
          if (entry.session === session) entry.sessionFatal = true;
        },
      };
      const nativeHevc = nativeHevcPlaybackSupported();
      const streamUrl = withDramaAuthToken(this.streamUrlFor(entry, nativeHevc));
      session = factory(video, streamUrl, startTime, rawOptions);
    } catch {
      this.destroyVideo(video);
      throw new Error('seek preview stream create failed');
    }
    entry.video = video;
    entry.session = session;
    entry.sessionVideo = video;
    entry.sessionStartTime = startTime;
    entry.sessionFatal = false;

    const onAbort = () => {
      try {
        session.dispose();
      } catch {
        /* ignore */
      }
    };
    try {
      signal.addEventListener('abort', onAbort, { once: true });
    } catch {
      /* ignore */
    }
    let ok = false;
    try {
      ok = await session.start();
    } catch {
      ok = false;
    } finally {
      try {
        signal.removeEventListener('abort', onAbort);
      } catch {
        /* ignore */
      }
    }
    if (signal.aborted) {
      this.disposeStream(entry);
      throw previewAbortError();
    }
    if (!ok || entry.sessionFatal) {
      this.disposeStream(entry);
      throw new Error('seek preview stream start failed');
    }
    const rawWait = this.options.streamBufferWaitMs;
    const bufferWait = Number.isFinite(rawWait) && (rawWait as number) >= 0 ? (rawWait as number) : 1200;
    const buffered = await this.waitForStreamBuffered(entry, session, startTime, signal, bufferWait);
    if (!buffered) {
      this.disposeStream(entry);
      throw new Error('seek preview stream buffer timeout');
    }
    return this.seekAndCapture(entry, video, startTime, signal);
  }

  private async captureStream(
    entry: PreviewEntry,
    target: SeekPreviewTarget,
    signal: AbortSignal,
  ): Promise<SeekPreviewFrame | null> {
    throwIfAborted(signal);
    const time = Math.max(0, Number.isFinite(target.localTime) ? target.localTime : 0);
    const session = entry.session;
    const sessionVideo = entry.sessionVideo;
    const sessionStart = entry.sessionStartTime;
    if (
      session &&
      sessionVideo &&
      !entry.sessionFatal &&
      sessionStart !== null &&
      time >= sessionStart &&
      time - sessionStart <= 2
    ) {
      if (session.isTimeBuffered(time)) {
        return this.seekAndCapture(entry, sessionVideo, time, signal);
      }
      const rawWait = this.options.streamBufferWaitMs;
      const bufferWait = Number.isFinite(rawWait) && (rawWait as number) >= 0 ? (rawWait as number) : 1200;
      const buffered = await this.waitForStreamBuffered(entry, session, time, signal, bufferWait);
      if (buffered) {
        return this.seekAndCapture(entry, sessionVideo, time, signal);
      }
    }
    return this.startStreamSession(entry, time, signal);
  }
}
