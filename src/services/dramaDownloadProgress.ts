import type {
  DramaDownloadEpisode,
  DramaDownloadJob,
  DramaDownloadJobState,
} from '../stores/dramaDownloads.ts';
import type { DramaDownloadState } from '../types/index.ts';
import {
  createUnitPace,
  dramaOverallPercent,
  estimateUnitEta,
  formatBytes,
  formatDownloadSpeed,
  formatEtaShort,
  nextTransferSample,
  type TransferSample,
  type UnitPace,
} from './downloadMetrics.ts';

export type DramaDownloadLineStatus =
  | 'downloading'
  | 'queued'
  | 'done'
  | 'paused'
  | 'canceled'
  | 'error';

export type DramaTranscodePhase = 'probing' | 'encoding' | 'saving' | 'idle';

export type DramaTranscodeLineStatus = 'idle' | 'running' | 'queued' | 'done' | 'paused';

export interface DramaDownloadLineView {
  status: DramaDownloadLineStatus;
  statusLabel: string;
  percent: number;
  finished: number;
  skipped: number;
  failed: number;
  total: number;
  activeIndexes: number[];
  activeText: string;
  speedBps: number;
  speedText: string;
  bytes: number;
  totalBytes: number;
  bytesText: string;
  etaSec: number;
  etaText: string;
  progressText: string;
}

export interface DramaTranscodeLineView {
  status: DramaTranscodeLineStatus;
  statusLabel: string;
  phase: DramaTranscodePhase;
  percent: number;
  completed: number;
  skippedNative: number;
  queued: number;
  currentIndex: number;
  etaSec: number;
  etaText: string;
  activeText: string;
  progressText: string;
}

export interface DramaDualProgressView {
  download: DramaDownloadLineView;
  transcode: DramaTranscodeLineView;
  summary: string;
}

export interface DramaDeleteFilesResult {
  ok: boolean;
  removedFiles: number;
  freedBytes: number;
  failedCount: number;
}

const clampPercent = (value: number) => {
  if (!Number.isFinite(value)) return 0;
  return Math.min(100, Math.max(0, value));
};

const DOWNLOAD_STATES: DramaDownloadJobState[] = ['queued', 'downloading', 'paused', 'done', 'error', 'canceled'];
const TRANSCODE_PHASES: DramaTranscodePhase[] = ['probing', 'encoding', 'saving', 'idle'];
const TRANSCODE_STATUSES: DramaTranscodeLineStatus[] = ['idle', 'running', 'queued', 'done', 'paused'];

/** 兼容旧持久化 job：缺失的双线字段按现有下载结果补齐默认值。 */
export function normalizeDramaDownloadJob(
  raw: Partial<DramaDownloadJob> & { seriesId: string },
): DramaDownloadJob {
  const episodes = Array.isArray(raw.episodes) ? raw.episodes : [];
  const downloadedIds = Array.isArray(raw.downloadedIds) ? raw.downloadedIds : [];
  const downloadDoneIds = Array.isArray(raw.downloadDoneIds)
    ? raw.downloadDoneIds
    : downloadedIds;
  const state: DramaDownloadJobState = raw.state && DOWNLOAD_STATES.includes(raw.state)
    ? raw.state
    : 'downloading';
  const downloadStatus = raw.downloadStatus && DOWNLOAD_STATES.includes(raw.downloadStatus)
    ? raw.downloadStatus
    : state;
  const transcodeStatus = raw.transcodeStatus && TRANSCODE_STATUSES.includes(raw.transcodeStatus)
    ? raw.transcodeStatus
    : 'idle';
  const transcodePhase = raw.transcodePhase && TRANSCODE_PHASES.includes(raw.transcodePhase)
    ? raw.transcodePhase
    : 'idle';
  return {
    seriesId: raw.seriesId,
    title: raw.title || '短剧',
    cover: raw.cover || '',
    episodeCount: Number(raw.episodeCount) || episodes.length,
    episodes,
    quality: typeof raw.quality === 'string' ? raw.quality : '',
    downloadedIds,
    failedIds: Array.isArray(raw.failedIds) ? raw.failedIds : [],
    total: Number(raw.total) || episodes.length,
    done: Number(raw.done) || downloadedIds.length || 0,
    failed: Number(raw.failed) || (Array.isArray(raw.failedIds) ? raw.failedIds.length : 0),
    skipped: Number(raw.skipped) || 0,
    index: Number(raw.index) || episodes[0]?.index || 0,
    percent: clampPercent(Number(raw.percent) || 0),
    overall: clampPercent(Number(raw.overall) || 0),
    state,
    stage: raw.stage || '',
    message: raw.message || '',
    error: raw.error || '',
    bytes: Math.max(0, Number(raw.bytes) || 0),
    totalBytes: Math.max(0, Number(raw.totalBytes) || 0),
    speedBps: 0,
    etaSec: 0,
    startedAt: Number(raw.startedAt) || Date.now(),
    endedAt: Number(raw.endedAt) || 0,
    downloadDoneIds,
    downloadFinished: Number(raw.downloadFinished) || downloadDoneIds.length,
    downloadSkipped: Number(raw.downloadSkipped) || Number(raw.skipped) || 0,
    downloadFailed: Number(raw.downloadFailed) || Number(raw.failed) || 0,
    downloadActiveIndexes: Array.isArray(raw.downloadActiveIndexes)
      ? raw.downloadActiveIndexes.filter((value) => Number.isFinite(value))
      : [],
    downloadPercent: clampPercent(
      Number(raw.downloadPercent) || (state === 'done' ? 100 : Number(raw.percent) || 0),
    ),
    downloadStatus,
    transcodeCompleted: Math.max(0, Number(raw.transcodeCompleted) || 0),
    transcodeSkippedNative: Math.max(0, Number(raw.transcodeSkippedNative) || 0),
    transcodeQueued: Math.max(0, Number(raw.transcodeQueued) || 0),
    transcodeIndex: Math.max(0, Number(raw.transcodeIndex) || 0),
    transcodePercent: clampPercent(Number(raw.transcodePercent) || 0),
    transcodePhase,
    transcodeStatus,
    transcodeEtaSec: Math.max(0, Number(raw.transcodeEtaSec) || 0),
  };
}

export interface DramaProgressComputeInput {
  episodes: DramaDownloadEpisode[];
  statuses: Map<string, DramaDownloadState>;
  completed: ReadonlySet<string>;
  skippedIds: ReadonlySet<string>;
  failed: ReadonlySet<string>;
  rawDone: ReadonlySet<string>;
  transcodeQueuedIds: ReadonlySet<string>;
  conversionProgress: ReadonlyMap<string, number>;
  activeTranscodeId: string;
  activeTranscodePhase: DramaTranscodePhase;
  transcodeQueueLength: number;
  transcodePace: UnitPace;
  transcodedCount: number;
  transcodeSkippedNativeCount?: number;
  prevDownloadDoneIds: readonly string[];
  prevSample?: TransferSample;
  now?: number;
  jobState?: DramaDownloadJobState;
}

export interface DramaProgressUpdate {
  update: Partial<DramaDownloadJob>;
  sample: TransferSample;
}

/**
 * 双线进度纯计算：下载线只统计真实下载速度/字节，转码线单独统计
 * 当前转码集、队列与按真实转码队列估算的 ETA。
 */
export function computeDramaProgressUpdate(input: DramaProgressComputeInput): DramaProgressUpdate {
  const {
    episodes,
    statuses,
    completed,
    skippedIds,
    failed,
    rawDone,
    transcodeQueuedIds,
    conversionProgress,
    activeTranscodeId,
    activeTranscodePhase,
    transcodeQueueLength,
    transcodePace,
    transcodedCount,
    transcodeSkippedNativeCount,
    prevDownloadDoneIds,
    prevSample,
    now,
    jobState,
  } = input;

  let firstIndex = 0;
  let downloadIndex = 0;
  let downloadPercent = 0;
  let downloadStage = '';
  let transcodeIndex = 0;
  let transcodePercent = 0;
  let hasDownload = false;
  let hasTranscode = false;
  let convertingUnits = 0;
  let pendingDownloadUnits = 0;
  let percentSum = 0;
  let speedSum = 0;
  let bytesSum = 0;
  let totalBytesSum = 0;
  let activeDownloadPercentSum = 0;
  const activeDownloadIndexes: number[] = [];
  const downloadDone = new Set<string>(prevDownloadDoneIds);

  for (const episode of episodes) {
    const id = episode.videoId;
    const status = statuses.get(id);
    if (status) {
      bytesSum += Math.max(0, status.bytes || 0);
      totalBytesSum += Math.max(0, status.totalBytes || 0);
      if (status.state === 'done') downloadDone.add(id);
    }
    if (completed.has(id) || skippedIds.has(id) || failed.has(id)) continue;
    if (rawDone.has(id)) downloadDone.add(id);
    if (!firstIndex) firstIndex = episode.index;
    const converting = rawDone.has(id) || transcodeQueuedIds.has(id) || status?.state === 'done';
    if (converting) {
      hasTranscode = true;
      convertingUnits += 1;
      const pct = clampPercent(conversionProgress.get(id) ?? 0);
      percentSum += 50 + 50 * (pct / 100);
      if (activeTranscodeId === id) {
        transcodeIndex = episode.index;
        transcodePercent = pct;
      } else if (!transcodeIndex) {
        transcodeIndex = episode.index;
        transcodePercent = pct;
      }
      continue;
    }
    pendingDownloadUnits += 1;
    if (!status) continue;
    hasDownload = true;
    if (!downloadIndex) downloadIndex = episode.index;
    const pct = clampPercent(status.percent || 0);
    downloadPercent = Math.max(downloadPercent, pct);
    if (!downloadStage && status.stage) downloadStage = status.stage;
    percentSum += pct * 0.5;
    speedSum += Math.max(0, status.speedBps || 0);
    activeDownloadPercentSum += pct;
    if (status.state === 'downloading') activeDownloadIndexes.push(episode.index);
  }
  activeDownloadIndexes.sort((a, b) => a - b);

  // 转码队列里可能有已不在 rawDone 的集，补一个兜底当前集。
  if (!transcodeIndex) {
    const queuedEpisode = episodes.find((episode) => transcodeQueuedIds.has(episode.videoId));
    if (queuedEpisode) {
      transcodeIndex = queuedEpisode.index;
      transcodePercent = clampPercent(conversionProgress.get(queuedEpisode.videoId) ?? 0);
    }
  }
  if (activeTranscodeId) {
    const activeEpisode = episodes.find((episode) => episode.videoId === activeTranscodeId);
    if (activeEpisode) {
      transcodeIndex = activeEpisode.index;
      transcodePercent = clampPercent(conversionProgress.get(activeTranscodeId) ?? 0);
    }
  }

  const downloadDoneIds = [...downloadDone];
  const downloadFinished = downloadDoneIds.length;
  const downloadSkipped = skippedIds.size;
  const downloadFailed = failed.size;
  const total = episodes.length;
  const downloadTerminal = downloadFinished + downloadSkipped + downloadFailed;
  const downloadPercentValue = jobState === 'done'
    ? 100
    : clampPercent(dramaOverallPercent(downloadTerminal, activeDownloadPercentSum, total));

  let downloadStatus: DramaDownloadLineStatus;
  if (jobState === 'paused') downloadStatus = 'paused';
  else if (jobState === 'canceled') downloadStatus = 'canceled';
  else if (jobState === 'queued') downloadStatus = 'queued';
  else if (jobState === 'error') downloadStatus = 'error';
  else if (jobState === 'done') downloadStatus = 'done';
  else if (downloadTerminal >= total && pendingDownloadUnits === 0) downloadStatus = 'done';
  else if (activeDownloadIndexes.length > 0) downloadStatus = 'downloading';
  else downloadStatus = 'queued';

  const activeFraction = activeTranscodeId
    ? clampPercent(conversionProgress.get(activeTranscodeId) ?? 0) / 100
    : 0;
  // 只有后端已完成落盘、真正进入转码队列（含当前活跃集）的集才参与转码 ETA；
  // 未下载集的编码未知，等下载完成探测后再入队，不能提前乘进去。
  const transcodeRemainingUnits = transcodeQueueLength + (activeTranscodeId ? 1 : 0);
  const transcodeEtaSec = transcodePace.completedUnits > 0
    ? estimateUnitEta(transcodePace, transcodeRemainingUnits, activeFraction)
    : 0;

  let transcodeStatus: DramaTranscodeLineStatus;
  if (activeTranscodeId) transcodeStatus = 'running';
  else if (transcodeQueueLength > 0) transcodeStatus = 'queued';
  else if (jobState === 'paused') transcodeStatus = 'paused';
  else if (jobState === 'done' && (transcodedCount > 0 || (transcodeSkippedNativeCount ?? skippedIds.size) > 0)) transcodeStatus = 'done';
  else transcodeStatus = 'idle';

  const terminal = completed.size + skippedIds.size + failed.size;
  const overall = jobState === 'done'
    ? 100
    : dramaOverallPercent(terminal, percentSum, total);
  const useTranscode = hasTranscode && (!!activeTranscodeId || !hasDownload);
  const stage = useTranscode
    ? 'h264'
    : hasDownload
      ? (downloadStage || 'downloading')
      : hasTranscode
        ? 'h264'
        : (downloadStage || 'downloading');
  const index = useTranscode
    ? (transcodeIndex || firstIndex || episodes[0]?.index || 0)
    : (downloadIndex || transcodeIndex || firstIndex || episodes[0]?.index || 0);
  const percent = useTranscode
    ? transcodePercent
    : hasDownload
      ? downloadPercent
      : transcodePercent;

  const sample = nextTransferSample(prevSample, {
    at: now,
    progress: overall,
    speedBps: speedSum,
    bytes: bytesSum,
    totalBytes: totalBytesSum,
  });
  // 下载速度始终取后端状态汇总值：转码期间后端没有活跃下载时自然为 0，
  // 不能把上一拍残留速度或转码速度当成下载速度。
  const speedBps = speedSum;
  const etaSec = speedBps > 0
    ? (totalBytesSum > bytesSum
      ? (totalBytesSum - bytesSum) / speedBps
      : (sample.etaSec || 0))
    : 0;

  return {
    sample,
    update: {
      downloadedIds: [...completed],
      failedIds: [...failed],
      done: completed.size,
      failed: failed.size,
      skipped: skippedIds.size,
      index,
      percent,
      stage,
      overall,
      bytes: bytesSum,
      totalBytes: totalBytesSum,
      speedBps,
      etaSec,
      downloadDoneIds,
      downloadFinished,
      downloadSkipped,
      downloadFailed,
      downloadActiveIndexes: activeDownloadIndexes,
      downloadPercent: downloadPercentValue,
      downloadStatus,
      transcodeCompleted: transcodedCount,
      transcodeSkippedNative: transcodeSkippedNativeCount ?? skippedIds.size,
      transcodeQueued: transcodeQueueLength,
      transcodeIndex: transcodeIndex || 0,
      transcodePercent: clampPercent(transcodePercent),
      transcodePhase: activeTranscodeId ? activeTranscodePhase : 'idle',
      transcodeStatus,
      transcodeEtaSec,
    },
  };
}

function downloadStatusLabel(status: DramaDownloadLineStatus, failed: number): string {
  switch (status) {
    case 'downloading': return '下载中';
    case 'queued': return '排队中';
    case 'done': return failed > 0 ? '部分失败' : '已完成';
    case 'paused': return '已暂停';
    case 'canceled': return '已停止';
    case 'error': return '失败';
    default: return status;
  }
}

function transcodeStatusLabel(status: DramaTranscodeLineStatus, phase: DramaTranscodePhase): string {
  switch (status) {
    case 'running': return phase === 'saving' ? '上传落盘中' : '转码中';
    case 'queued': return '排队中';
    case 'done': return '已完成';
    case 'paused': return '已暂停';
    case 'idle': return '空闲';
    default: return status;
  }
}

/** 把 store 里的短剧 job 映射成折叠行摘要 + 展开面板双线视图。 */
export function buildDramaDualProgressView(job: DramaDownloadJob): DramaDualProgressView {
  const total = Math.max(job.total || 0, job.episodes.length || 0, 1);
  const finished = Math.max(0, job.downloadFinished || 0);
  const skipped = Math.max(0, job.downloadSkipped || 0);
  const failed = Math.max(0, job.downloadFailed || job.failed || 0);
  const downloadStatus = job.downloadStatus || (job.state as DramaDownloadLineStatus);
  const downloadPercent = clampPercent(job.downloadPercent || 0);
  const activeIndexes = Array.isArray(job.downloadActiveIndexes) ? job.downloadActiveIndexes : [];
  const speedBps = Math.max(0, job.speedBps || 0);
  const bytes = Math.max(0, job.bytes || 0);
  const totalBytes = Math.max(0, job.totalBytes || 0);
  const etaSec = Math.max(0, job.etaSec || 0);
  const activeText = activeIndexes.length > 0
    ? `正在下载：第 ${activeIndexes.slice(0, 6).join('、')} 集${activeIndexes.length > 6 ? ` 等 ${activeIndexes.length} 集` : ''}`
    : downloadStatus === 'downloading'
      ? '等待后端返回活跃下载…'
      : '';
  const bytesText = bytes > 0
    ? (totalBytes >= bytes && totalBytes > 0
      ? `已下载 ${formatBytes(bytes)} / ${formatBytes(totalBytes)}`
      : `已下载 ${formatBytes(bytes)}`)
    : '';
  const downloadView: DramaDownloadLineView = {
    status: downloadStatus,
    statusLabel: downloadStatusLabel(downloadStatus, failed),
    percent: downloadPercent,
    finished,
    skipped,
    failed,
    total,
    activeIndexes,
    activeText,
    speedBps,
    speedText: formatDownloadSpeed(speedBps),
    bytes,
    totalBytes,
    bytesText,
    etaSec,
    etaText: formatEtaShort(etaSec),
    progressText: `已下载 ${finished}/${total} 集${skipped > 0 ? ` · 另跳过已缓存 ${skipped} 集` : ''}${failed > 0 ? ` · 失败 ${failed} 集` : ''}`,
  };

  const transcodeStatus = job.transcodeStatus || 'idle';
  const transcodePhase = job.transcodePhase || 'idle';
  const transcodeCompleted = Math.max(0, job.transcodeCompleted || 0);
  const transcodeSkippedNative = Math.max(0, job.transcodeSkippedNative || 0);
  const transcodeQueued = Math.max(0, job.transcodeQueued || 0);
  const transcodeCurrentIndex = Math.max(0, job.transcodeIndex || 0);
  const transcodePercent = transcodeStatus === 'done'
    ? 100
    : clampPercent(job.transcodePercent || 0);
  const transcodeEtaSec = Math.max(0, job.transcodeEtaSec || 0);
  let transcodeActiveText = '';
  if (transcodeStatus === 'running') {
    if (transcodePhase === 'saving') transcodeActiveText = '正在保存到本地（上传落盘）…';
    else if (transcodePhase === 'probing') transcodeActiveText = `正在探测第 ${transcodeCurrentIndex} 集片源编码…`;
    else if (transcodePhase === 'encoding') transcodeActiveText = `正在转码第 ${transcodeCurrentIndex} 集…`;
    else transcodeActiveText = `正在处理第 ${transcodeCurrentIndex} 集…`;
  } else if (transcodeStatus === 'queued') {
    transcodeActiveText = `排队等待转码 ${transcodeQueued} 集`;
  } else if (transcodeStatus === 'done') {
    transcodeActiveText = transcodeCompleted > 0 ? '转码已完成' : '无需转码';
  } else if (transcodeStatus === 'paused') {
    transcodeActiveText = '转码已暂停';
  } else {
    transcodeActiveText = '当前没有转码任务';
  }
  const transcodeView: DramaTranscodeLineView = {
    status: transcodeStatus,
    statusLabel: transcodeStatusLabel(transcodeStatus, transcodePhase),
    phase: transcodePhase,
    percent: transcodePercent,
    completed: transcodeCompleted,
    skippedNative: transcodeSkippedNative,
    queued: transcodeQueued,
    currentIndex: transcodeCurrentIndex,
    etaSec: transcodeEtaSec,
    etaText: formatEtaShort(transcodeEtaSec),
    activeText: transcodeActiveText,
    progressText: [
      `已转码 ${transcodeCompleted} 集`,
      transcodeSkippedNative > 0 ? `免转码跳过 ${transcodeSkippedNative} 集` : '',
      `队列待转 ${transcodeQueued} 集`,
    ].filter(Boolean).join(' · '),
  };

  let summary: string;
  if (job.state === 'queued') summary = '等待开始';
  else if (job.state === 'paused') summary = job.message || `已暂停 · 已就绪 ${job.done + job.skipped}/${total} 集`;
  else if (job.state === 'error') summary = job.error || `失败 ${job.failed} 集`;
  else if (job.state === 'canceled') summary = job.message || `已停止 · 已就绪 ${job.done + job.skipped}/${total} 集`;
  else if (job.state === 'done') summary = job.message || `已完成 ${job.done + job.skipped}/${total} 集`;
  else {
    const parts: string[] = [];
    if (downloadStatus === 'downloading' || downloadStatus === 'queued') {
      parts.push(downloadStatus === 'downloading'
        ? `下载 ${finished}/${total} 集`
        : '下载排队中');
    }
    if (transcodeStatus === 'running') {
      parts.push(transcodePhase === 'saving'
        ? `转码 第 ${transcodeCurrentIndex} 集（上传落盘）`
        : `转码 第 ${transcodeCurrentIndex} 集 ${Math.round(transcodePercent)}%`);
    } else if (transcodeStatus === 'queued') {
      parts.push(`转码排队 ${transcodeQueued} 集`);
    }
    const ready = job.done + job.skipped;
    if (parts.length === 0 || ready > 0 || transcodeStatus === 'running' || transcodeStatus === 'queued') {
      parts.push(`已就绪 ${ready}/${total} 集`);
    }
    summary = `${parts.join(' · ')}${job.quality ? ` · ${job.quality}` : ''}`;
  }

  return { download: downloadView, transcode: transcodeView, summary };
}

export interface DramaJobRemovalDeps {
  cancelServerTasks: (job: DramaDownloadJob) => void;
  abort: () => void;
  waitForRunner: () => Promise<void>;
  deleteFiles: (params: { seriesId: string; videoIds: string[] }) => Promise<DramaDeleteFilesResult>;
  removeJob: () => void;
  onDeleted?: (message: string) => void;
  onPartial?: (message: string) => void;
  onError?: (error: unknown) => void;
}

export interface DramaJobRemovalResult {
  removed: boolean;
  result?: DramaDeleteFilesResult;
}

/**
 * 删除短剧任务的纯决策流程：仅移除记录时绝不调用删文件接口；
 * 删除本机文件失败时保留任务记录，方便用户重试。
 */
export async function executeDramaJobRemoval(
  job: DramaDownloadJob,
  deleteFiles: boolean,
  deps: DramaJobRemovalDeps,
): Promise<DramaJobRemovalResult> {
  deps.cancelServerTasks(job);
  deps.abort();
  if (!deleteFiles) {
    deps.removeJob();
    return { removed: true };
  }
  await deps.waitForRunner();
  let result: DramaDeleteFilesResult;
  try {
    result = await deps.deleteFiles({
      seriesId: job.seriesId,
      videoIds: job.episodes.map((episode) => episode.videoId),
    });
  } catch (error) {
    deps.onError?.(error);
    return { removed: false };
  }
  deps.removeJob();
  if (result.ok) {
    const freed = result.freedBytes > 0 ? `，释放 ${formatBytes(result.freedBytes)}` : '';
    deps.onDeleted?.(`已删除任务与本机文件${freed}`);
  } else if (result.failedCount > 0) {
    deps.onPartial?.(`任务已移除，但有 ${result.failedCount} 个文件未能删除`);
  } else {
    deps.onPartial?.('任务已移除，但本机文件未能全部删除');
  }
  return { removed: true, result };
}

export { createUnitPace };
