import { create } from 'zustand';
import * as api from '@/services/api';
import { patchAppState } from '@/services/appState';
import {
  createUnitPace,
  dramaOverallPercent,
  recordUnitDuration,
  type TransferSample,
  type UnitPace,
} from '@/services/downloadMetrics';
import {
  ensureDramaOfflineH264,
  needsDramaH264Transcode,
  probeDramaPlaybackCodec,
} from '@/services/dramaTranscode';
import { readDramaTranscodeCorePreference } from '@/services/playbackPrefs';
import type { DramaDownloadState } from '@/types';
import { toastError, toastOk, toastWarn } from '@/utils/toast';
import {
  computeDramaProgressUpdate,
  executeDramaJobRemoval,
  normalizeDramaDownloadJob,
  type DramaTranscodePhase,
} from '@/services/dramaDownloadProgress';

export { normalizeDramaDownloadJob };

export type DramaDownloadJobState =
  | 'queued'
  | 'downloading'
  | 'paused'
  | 'done'
  | 'error'
  | 'canceled';

export interface DramaDownloadEpisode {
  videoId: string;
  index: number;
  title: string;
}

export interface DramaDownloadJob {
  seriesId: string;
  title: string;
  cover: string;
  episodeCount: number;
  episodes: DramaDownloadEpisode[];
  /** 下载清晰度：空字符串沿用默认档，其他为 1080p/720p/... */
  quality: string;
  downloadedIds: string[];
  failedIds: string[];
  total: number;
  done: number;
  failed: number;
  skipped: number;
  index: number;
  percent: number;
  overall: number;
  state: DramaDownloadJobState;
  stage: string;
  message: string;
  error: string;
  bytes: number;
  totalBytes: number;
  speedBps: number;
  etaSec: number;
  startedAt: number;
  endedAt: number;
  /** 下载线：后端已完成落盘的集 id（单调只增不减，转码结束后也不回退） */
  downloadDoneIds: string[];
  downloadFinished: number;
  downloadSkipped: number;
  downloadFailed: number;
  downloadActiveIndexes: number[];
  downloadPercent: number;
  downloadStatus: DramaDownloadJobState;
  /** 转码线：真正转码成功数 / 免转码跳过数 / 队列待转数 */
  transcodeCompleted: number;
  transcodeSkippedNative: number;
  transcodeQueued: number;
  transcodeIndex: number;
  transcodePercent: number;
  transcodePhase: DramaTranscodePhase;
  transcodeStatus: 'idle' | 'running' | 'queued' | 'done' | 'paused';
  transcodeEtaSec: number;
}

interface StartDramaDownloadInput {
  seriesId: string;
  title: string;
  cover: string;
  episodeCount: number;
  episodes: DramaDownloadEpisode[];
  quality?: string;
}

interface DramaDownloadsState {
  jobs: Record<string, DramaDownloadJob>;
  attention: number;
  start: (input: StartDramaDownloadInput) => Promise<void>;
  pause: (seriesId: string) => void;
  resume: (seriesId: string) => void;
  retry: (seriesId: string) => void;
  remove: (seriesId: string, options?: { deleteFiles?: boolean }) => Promise<void>;
  stop: (seriesId: string) => void;
}

const controllers = new Map<string, AbortController>();
const activeRunners = new Map<string, Promise<void>>();
const deletingSeries = new Set<string>();
const pausedIntents = new Set<string>();
const samples = new Map<string, TransferSample>();
const STATE_KEY = 'dramaDownloadJobs';

const saveJobs = (jobs: Record<string, DramaDownloadJob>) => {
  void patchAppState({ [STATE_KEY]: jobs });
};

export const isDramaJobActive = (job?: DramaDownloadJob) =>
  job?.state === 'queued' || job?.state === 'downloading';

export const dramaJobNeedsRetry = (job?: DramaDownloadJob) =>
  !!job && (
    job.state === 'error'
    || job.state === 'canceled'
    || (job.state === 'done' && (job.failed > 0 || job.failedIds.length > 0))
  );

const wait = (signal: AbortSignal, ms = 500) =>
  new Promise<boolean>((resolve) => {
    if (signal.aborted) {
      resolve(false);
      return;
    }
    const timer = window.setTimeout(() => {
      signal.removeEventListener('abort', onAbort);
      resolve(true);
    }, ms);
    const onAbort = () => {
      window.clearTimeout(timer);
      resolve(false);
    };
    signal.addEventListener('abort', onAbort, { once: true });
  });

const clampPercent = (value: number) => {
  if (!Number.isFinite(value)) return 0;
  return Math.min(100, Math.max(0, value));
};

export const useDramaDownloads = create<DramaDownloadsState>((set, get) => {
  const patch = (seriesId: string, next: Partial<DramaDownloadJob>, persist = true) => {
    const job = get().jobs[seriesId];
    if (!job) return;
    const jobs = { ...get().jobs, [seriesId]: { ...job, ...next } };
    set({ jobs });
    if (persist) saveJobs(jobs);
  };

  const cancelServerTasks = (job: DramaDownloadJob, ids?: string[]) => {
    const targets = ids || job.episodes
      .filter((episode) => !job.downloadedIds.includes(episode.videoId))
      .map((episode) => episode.videoId);
    targets.forEach((videoId) => {
      void api.dramaDownloadCancel(videoId, job.quality).catch(() => undefined);
    });
  };

  return {
    jobs: {},
    attention: 0,

    start: async (input) => {
      const seriesId = input.seriesId.trim();
      if (!seriesId || input.episodes.length === 0) return;
      const current = get().jobs[seriesId];
      if (isDramaJobActive(current) || deletingSeries.has(seriesId)) return;

      controllers.get(seriesId)?.abort();
      const controller = new AbortController();
      controllers.set(seriesId, controller);
      pausedIntents.delete(seriesId);
      samples.delete(seriesId);

      const seen = new Set<string>();
      const episodes = [...input.episodes]
        .sort((a, b) => a.index - b.index)
        .filter((episode) => {
          if (!episode.videoId || seen.has(episode.videoId)) return false;
          seen.add(episode.videoId);
          return true;
        });
      if (!episodes.length) {
        controllers.delete(seriesId);
        return;
      }
      const quality = (input.quality || '').trim();
      const startedAt = Date.now();
      const title = input.title || '短剧';
      const initial: DramaDownloadJob = {
        seriesId,
        title,
        cover: input.cover,
        episodeCount: input.episodeCount || episodes.length,
        episodes,
        quality,
        downloadedIds: [],
        failedIds: [],
        total: episodes.length,
        done: 0,
        failed: 0,
        skipped: 0,
        index: episodes[0].index,
        percent: 0,
        overall: 0,
        state: 'queued',
        stage: 'queued',
        message: '',
        error: '',
        bytes: 0,
        totalBytes: 0,
        speedBps: 0,
        etaSec: 0,
        startedAt,
        endedAt: 0,
        downloadDoneIds: [],
        downloadFinished: 0,
        downloadSkipped: 0,
        downloadFailed: 0,
        downloadActiveIndexes: [],
        downloadPercent: 0,
        downloadStatus: 'queued',
        transcodeCompleted: 0,
        transcodeSkippedNative: 0,
        transcodeQueued: 0,
        transcodeIndex: 0,
        transcodePercent: 0,
        transcodePhase: 'idle',
        transcodeStatus: 'idle',
        transcodeEtaSec: 0,
      };
      set((state) => ({
        attention: startedAt,
        jobs: { ...state.jobs, [seriesId]: initial },
      }));
      saveJobs(get().jobs);

      let settleRunner: () => void = () => undefined;
      const runnerDone = new Promise<void>((resolve) => {
        settleRunner = resolve;
      });
      activeRunners.set(seriesId, runnerDone);
      const finishRunner = () => {
        settleRunner();
        if (activeRunners.get(seriesId) === runnerDone) activeRunners.delete(seriesId);
      };

      const episodeIds = episodes.map((episode) => episode.videoId);
      const completed = new Set<string>();
      const failed = new Set<string>();
      const failureReasons = new Map<string, string>();
      const skippedIds = new Set<string>();
      const rawDone = new Set<string>();
      const transcodeQueued = new Set<string>();
      const conversionProgress = new Map<string, number>();
      let skipped = 0;
      let transcodedCount = 0;
      let transcodeNativeSkipped = 0;
      let activeTranscodeId = '';
      let activeTranscodePhase: DramaTranscodePhase = 'idle';
      let lastTranscodePatchAt = 0;
      let transcodePace: UnitPace = createUnitPace();
      let activeTranscodeStartedAt = 0;
      let statusMap = new Map<string, DramaDownloadState>();

      interface TranscodeTask {
        episode: DramaDownloadEpisode;
        quality: string;
      }
      const transcodeQueue: TranscodeTask[] = [];
      let transcodeDrain: Promise<void> | null = null;

      const buildUpdate = (
        statuses: Map<string, DramaDownloadState>,
        jobState?: DramaDownloadJobState,
      ): Partial<DramaDownloadJob> => {
        const currentJob = get().jobs[seriesId];
        const result = computeDramaProgressUpdate({
          episodes,
          statuses,
          completed,
          skippedIds,
          failed,
          rawDone,
          transcodeQueuedIds: transcodeQueued,
          conversionProgress,
          activeTranscodeId,
          activeTranscodePhase,
          transcodeQueueLength: transcodeQueue.length,
          transcodePace,
          transcodedCount,
          transcodeSkippedNativeCount: skippedIds.size + transcodeNativeSkipped,
          prevDownloadDoneIds: currentJob?.downloadDoneIds || [],
          prevSample: samples.get(seriesId),
          jobState: jobState || currentJob?.state,
        });
        samples.set(seriesId, result.sample);
        return result.update;
      };

      const patchTranscodeProgress = (
        episode: DramaDownloadEpisode,
        percent: number,
        persist: boolean,
      ) => {
        const now = Date.now();
        if (!persist && now - lastTranscodePatchAt < 220 && percent < 100) return;
        lastTranscodePatchAt = now;
        patch(seriesId, {
          ...buildUpdate(statusMap),
          state: 'downloading',
          stage: 'h264',
          index: episode.index,
          percent: clampPercent(percent),
        }, persist);
      };

      const drainTranscodeQueue = async (): Promise<void> => {
        while (transcodeQueue.length && !controller.signal.aborted) {
          const task = transcodeQueue.shift() as TranscodeTask;
          const id = task.episode.videoId;
          transcodeQueued.delete(id);
          if (completed.has(id) || failed.has(id) || skippedIds.has(id)) {
            rawDone.delete(id);
            continue;
          }
          activeTranscodeId = id;
          activeTranscodePhase = 'probing';
          activeTranscodeStartedAt = Date.now();
          conversionProgress.set(id, 0);
          patchTranscodeProgress(task.episode, 0, true);
          try {
            const result = await ensureDramaOfflineH264(id, task.quality, {
              signal: controller.signal,
              corePreference: readDramaTranscodeCorePreference(),
              onPhase: (phase) => {
                if (controller.signal.aborted) return;
                activeTranscodePhase = phase;
                patch(seriesId, {
                  ...buildUpdate(statusMap, 'downloading'),
                  state: 'downloading',
                  stage: 'h264',
                  index: task.episode.index,
                  percent: clampPercent(conversionProgress.get(id) ?? 0),
                  transcodePhase: phase,
                  transcodeStatus: 'running',
                });
              },
              onProgress: (percent) => {
                if (controller.signal.aborted) return;
                const value = clampPercent(Math.round(percent));
                conversionProgress.set(id, value);
                patchTranscodeProgress(task.episode, value, false);
              },
            });
            if (controller.signal.aborted) return;
            completed.add(id);
            failed.delete(id);
            failureReasons.delete(id);
            if (result.transcoded) {
              transcodedCount += 1;
              transcodePace = recordUnitDuration(
                transcodePace,
                (Date.now() - activeTranscodeStartedAt) / 1000,
              );
            } else {
              transcodeNativeSkipped += 1;
            }
          } catch (error) {
            if (controller.signal.aborted) return;
            failed.add(id);
            failureReasons.set(
              id,
              `转码 H.264 失败：${error instanceof Error ? error.message : '未知错误'}`,
            );
            console.warn(`短剧 ${id} 离线转码失败`, error);
          } finally {
            rawDone.delete(id);
            conversionProgress.delete(id);
            transcodeQueued.delete(id);
            if (activeTranscodeId === id) activeTranscodeId = '';
            activeTranscodePhase = 'idle';
            if (!controller.signal.aborted) {
              patch(seriesId, { ...buildUpdate(statusMap, 'downloading'), state: 'downloading' });
            }
          }
        }
      };

      const enqueueTranscode = (episode: DramaDownloadEpisode, episodeQuality: string) => {
        if (controller.signal.aborted || deletingSeries.has(seriesId)) return;
        const id = episode.videoId;
        if (
          completed.has(id)
          || failed.has(id)
          || skippedIds.has(id)
          || transcodeQueued.has(id)
        ) return;
        transcodeQueued.add(id);
        rawDone.add(id);
        conversionProgress.set(id, conversionProgress.get(id) ?? 0);
        transcodeQueue.push({ episode, quality: episodeQuality });
        if (!transcodeDrain) {
          const drain = drainTranscodeQueue()
            .catch((error) => {
              if (!controller.signal.aborted) {
                console.warn('短剧离线转码队列异常', error);
              }
            })
            .finally(() => {
              if (transcodeDrain === drain) transcodeDrain = null;
            });
          transcodeDrain = drain;
        }
      };

      try {
        skippedIds.clear();
        rawDone.clear();
        transcodeQueued.clear();
        conversionProgress.clear();
        skipped = 0;
        transcodeNativeSkipped = 0;
        patch(seriesId, {
          state: 'downloading',
          stage: 'checking',
          message: '正在检查本地缓存…',
          skipped: 0,
          overall: 0,
        });
        const cachedIds = new Set<string>();
        const cachedChunkSize = 120;
        for (let offset = 0; offset < episodeIds.length; offset += cachedChunkSize) {
          if (controller.signal.aborted) return;
          try {
            const checked = await api.dramaCached(
              episodeIds.slice(offset, offset + cachedChunkSize),
              quality,
            );
            if (controller.signal.aborted) return;
            const items = Array.isArray(checked?.items) ? checked.items : [];
            for (const item of items) {
              if (item?.cached && item.videoId) cachedIds.add(item.videoId);
            }
            if (cachedIds.size) {
              patch(seriesId, {
                skipped: cachedIds.size,
                overall: dramaOverallPercent(cachedIds.size, 0, episodes.length),
                message: `已发现 ${cachedIds.size} 集本地缓存`,
              });
            }
          } catch (error) {
            if (controller.signal.aborted) return;
            console.warn('检查短剧本地缓存失败，改由后端逐集跳过', error);
            break;
          }
        }

        const cachedEpisodes = episodes.filter((episode) => cachedIds.has(episode.videoId));
        const pending = episodes.filter((episode) => !cachedIds.has(episode.videoId));
        if (cachedEpisodes.length) {
          patch(seriesId, {
            state: 'downloading',
            stage: 'checking',
            message: `正在核对 ${cachedEpisodes.length} 集离线片源编码…`,
          });
          const probeChunk = 8;
          for (let offset = 0; offset < cachedEpisodes.length; offset += probeChunk) {
            if (controller.signal.aborted) return;
            const chunk = cachedEpisodes.slice(offset, offset + probeChunk);
            const results = await Promise.all(chunk.map(async (episode) => {
              try {
                const codec = await probeDramaPlaybackCodec(episode.videoId, quality, controller.signal);
                return { episode, needs: needsDramaH264Transcode(codec) };
              } catch (error) {
                if (!controller.signal.aborted) {
                  console.warn(`检查短剧 ${episode.videoId} 离线片源编码失败，按已就绪处理`, error);
                }
                return { episode, needs: false };
              }
            }));
            if (controller.signal.aborted) return;
            for (const { episode, needs } of results) {
              if (needs) enqueueTranscode(episode, quality);
              else skippedIds.add(episode.videoId);
            }
            skipped = skippedIds.size;
            patch(seriesId, {
              ...buildUpdate(statusMap),
              state: 'downloading',
              stage: 'checking',
              skipped,
              message: `已发现 ${cachedIds.size} 集本地缓存`,
            });
          }
        }
        skipped = skippedIds.size;
        statusMap = new Map();
        const afterCheck = buildUpdate(statusMap);
        patch(seriesId, {
          ...afterCheck,
          state: 'downloading',
          message: cachedIds.size ? `已发现 ${cachedIds.size} 集本地缓存` : '',
          skipped,
        });
        if (skipped >= episodes.length) {
          const message = `已下载：${skipped} 集都在本地`;
          patch(seriesId, {
            state: 'done',
            stage: 'done',
            overall: 100,
            percent: 100,
            downloadStatus: 'done',
            downloadPercent: 100,
            transcodePhase: 'idle',
            transcodeStatus: skipped > 0 ? 'done' : 'idle',
            message,
            endedAt: Date.now(),
          });
          toastOk(message);
          return;
        }

        // 先把整批交给后端队列：后端会并行拉密文、再串行解密准备，不必前端一集一集等。
        let cursor = 0;
        const enqueueWorkers = Array.from({ length: Math.min(8, pending.length) }, async () => {
          while (!controller.signal.aborted) {
            const index = cursor;
            cursor += 1;
            if (index >= pending.length) break;
            const episode = pending[index];
            try {
              await api.dramaDownload(episode.videoId, {
                seriesId,
                title,
                cover: input.cover,
                episodeCount: input.episodeCount || episodes.length,
                index: episode.index,
                quality,
              });
            } catch (error) {
              if (controller.signal.aborted) break;
              failed.add(episode.videoId);
              failureReasons.set(episode.videoId, error instanceof Error ? error.message : '下载请求失败');
            }
          }
        });
        await Promise.all(enqueueWorkers);
        if (controller.signal.aborted) return;

        while (!controller.signal.aborted) {
          const outstanding = episodes.filter((episode) => (
            !completed.has(episode.videoId)
            && !skippedIds.has(episode.videoId)
            && !failed.has(episode.videoId)
          ));
          if (!outstanding.length) break;
          const needStatus = outstanding.filter((episode) => !rawDone.has(episode.videoId));
          if (needStatus.length) {
            let statuses: DramaDownloadState[] = [];
            try {
              statuses = await api.dramaDownloadStatuses(
                needStatus.map((episode) => episode.videoId),
                quality,
              );
            } catch {
              statuses = [];
            }
            if (controller.signal.aborted) break;
            if (statuses.length) {
              statusMap = new Map(statusMap);
              for (const status of statuses) {
                if (status?.videoId) statusMap.set(status.videoId, status);
              }
              for (const episode of needStatus) {
                const status = statusMap.get(episode.videoId);
                if (!status) continue;
                if (status.state === 'done') {
                  failed.delete(episode.videoId);
                  failureReasons.delete(episode.videoId);
                  enqueueTranscode(episode, status.actualQuality || quality);
                } else if (status.state === 'error' || status.state === 'canceled') {
                  failed.add(episode.videoId);
                  failureReasons.set(
                    episode.videoId,
                    status.error || (status.state === 'canceled' ? '下载已取消' : '下载失败'),
                  );
                }
              }
            }
          }
          const next = buildUpdate(statusMap);
          patch(seriesId, { ...next, state: 'downloading' });
          if (!(await wait(controller.signal, needStatus.length ? 500 : 250))) break;
        }

        if (controller.signal.aborted) return;
        if (transcodeDrain) await transcodeDrain;
        if (controller.signal.aborted) return;
        const finalUpdate = buildUpdate(statusMap, failed.size > 0 ? 'error' : 'done');
        const pendingIdsToCancel = pending
          .filter((episode) => !completed.has(episode.videoId) && !failed.has(episode.videoId))
          .map((episode) => episode.videoId);
        if (pendingIdsToCancel.length) {
          pendingIdsToCancel.forEach((videoId) => {
            void api.dramaDownloadCancel(videoId, quality).catch(() => undefined);
          });
        }
        if (failed.size > 0) {
          const reasons = [...failureReasons.entries()]
            .slice(0, 2)
            .map(([videoId, reason]) => {
              const episode = episodes.find((item) => item.videoId === videoId);
              return `第 ${episode?.index ?? '?'} 集：${reason}`;
            });
          const message = `下载结束：成功 ${completed.size} 集，跳过 ${skipped} 集，失败 ${failed.size} 集${reasons.length ? `（${reasons.join('；')}）` : ''}`;
          patch(seriesId, {
            ...finalUpdate,
            state: 'error',
            stage: 'error',
            error: message,
            message: '',
            speedBps: 0,
            etaSec: 0,
            downloadStatus: 'error',
            transcodePhase: 'idle',
            transcodeStatus: transcodedCount > 0 || transcodeNativeSkipped > 0 || skipped > 0 ? 'done' : 'idle',
            endedAt: Date.now(),
          });
          toastError(message);
        } else {
          const converted = transcodedCount > 0 && transcodedCount === completed.size
            ? `${completed.size} 集已转码为 H.264`
            : `${completed.size} 集离线就绪${transcodedCount > 0 ? `（其中转码 H.264 ${transcodedCount} 集）` : ''}`;
          const message = `下载完成：${converted}${skipped ? `，跳过已就绪 ${skipped} 集` : ''}`;
          patch(seriesId, {
            ...finalUpdate,
            state: 'done',
            stage: 'done',
            percent: 100,
            overall: 100,
            speedBps: 0,
            etaSec: 0,
            downloadStatus: 'done',
            downloadPercent: 100,
            transcodePhase: 'idle',
            transcodeStatus: transcodedCount > 0 || transcodeNativeSkipped > 0 || skipped > 0 ? 'done' : 'idle',
            message,
            error: '',
            endedAt: Date.now(),
          });
          toastOk(message);
        }
      } catch (error) {
        if (!controller.signal.aborted) {
          const message = error instanceof Error ? error.message : '下载失败';
          patch(seriesId, {
            state: 'error',
            stage: 'error',
            error: message,
            speedBps: 0,
            etaSec: 0,
            downloadStatus: 'error',
            transcodePhase: 'idle',
            endedAt: Date.now(),
          });
          toastError(message);
        }
      } finally {
        if (controllers.get(seriesId) === controller) {
          if (controller.signal.aborted) {
            const job = get().jobs[seriesId];
            if (job && !deletingSeries.has(seriesId)) {
              cancelServerTasks(job);
              if (pausedIntents.has(seriesId)) {
                patch(seriesId, {
                  state: 'paused',
                  stage: 'paused',
                  message: `已暂停，本次完成 ${job.done} 集`,
                  speedBps: 0,
                  etaSec: 0,
                  downloadStatus: 'paused',
                  transcodeStatus: 'paused',
                  endedAt: Date.now(),
                });
              } else {
                const message = `已停止后续下载，本次完成 ${job.done} 集`;
                patch(seriesId, {
                  state: 'canceled',
                  stage: 'canceled',
                  message,
                  speedBps: 0,
                  etaSec: 0,
                  downloadStatus: 'canceled',
                  transcodeStatus: 'idle',
                  endedAt: Date.now(),
                });
                toastOk(message);
              }
            }
          }
          samples.delete(seriesId);
          controllers.delete(seriesId);
        }
        finishRunner();
      }
    },

    stop: (seriesId) => {
      pausedIntents.delete(seriesId);
      const job = get().jobs[seriesId];
      if (job) cancelServerTasks(job);
      controllers.get(seriesId)?.abort();
    },

    pause: (seriesId) => {
      const job = get().jobs[seriesId];
      if (!job || !isDramaJobActive(job)) return;
      pausedIntents.add(seriesId);
      cancelServerTasks(job);
      patch(seriesId, {
        state: 'paused',
        stage: 'paused',
        message: '已暂停，可随时继续',
        speedBps: 0,
        etaSec: 0,
        endedAt: Date.now(),
      });
      controllers.get(seriesId)?.abort();
    },

    resume: (seriesId) => {
      const job = get().jobs[seriesId];
      if (!job || isDramaJobActive(job)) return;
      if (job.state === 'done' && job.failed === 0 && job.failedIds.length === 0) return;
      pausedIntents.delete(seriesId);
      void get().start({
        seriesId,
        title: job.title,
        cover: job.cover,
        episodeCount: job.episodeCount,
        episodes: job.episodes,
        quality: job.quality,
      });
    },

    retry: (seriesId) => {
      get().resume(seriesId);
    },

    remove: async (seriesId, options) => {
      const job = get().jobs[seriesId];
      if (!job) return;
      const deleteFiles = !!options?.deleteFiles;
      pausedIntents.delete(seriesId);
      if (deleteFiles) deletingSeries.add(seriesId);
      try {
        await executeDramaJobRemoval(job, deleteFiles, {
          cancelServerTasks: (target) => cancelServerTasks(target),
          abort: () => {
            controllers.get(seriesId)?.abort();
          },
          waitForRunner: async () => {
            const runner = activeRunners.get(seriesId);
            if (!runner) return;
            await Promise.race([
              runner.catch(() => undefined),
              new Promise<void>((resolve) => {
                window.setTimeout(resolve, 15000);
              }),
            ]);
          },
          deleteFiles: (params) => api.dramaDeleteFiles(params),
          removeJob: () => {
            controllers.delete(seriesId);
            samples.delete(seriesId);
            const jobs = { ...get().jobs };
            delete jobs[seriesId];
            set({ jobs });
            saveJobs(jobs);
          },
          onDeleted: (message) => toastOk(message),
          onPartial: (message) => toastWarn(message),
          onError: (error) => toastError(error, '删除本机文件失败'),
        });
      } finally {
        if (deleteFiles) deletingSeries.delete(seriesId);
      }
    },
  };
});
