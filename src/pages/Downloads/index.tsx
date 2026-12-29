import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  CaretRightOutlined,
  CheckCircleOutlined,
  CloseOutlined,
  DeleteOutlined,
  DownOutlined,
  DownloadOutlined,
  FolderOpenOutlined,
  LoadingOutlined,
  PauseOutlined,
  ReloadOutlined,
  UpOutlined,
  WarningOutlined,
} from '@ant-design/icons';
import {
  buildDownloadRows,
  DOWNLOAD_GROUP_LABEL,
  DOWNLOAD_GROUP_ORDER,
  isRowActive,
  rowCategoryLabel,
  rowDetail,
  rowEtaSec,
  rowNeedsRetry,
  rowProgress,
  rowRetryCount,
  rowSpeedBps,
  type DownloadGroup,
  type DownloadRow,
} from '@/services/downloadCenter';
import { buildDramaDualProgressView } from '@/services/dramaDownloadProgress';
import { dramaOpenFolder } from '@/services/api';
import { formatEta, formatEtaShort, formatDownloadSpeed } from '@/services/downloadMetrics';
import { useDramaDownloads } from '@/stores/dramaDownloads';
import { useAudioDownloads } from '@/stores/audioDownloads';
import { useOfflineDownloads } from '@/stores/offlineDownloads';
import DramaTaskDeleteModal, { type DramaTaskDeleteChoice } from '@/components/DramaTaskDeleteModal';
import { toastError } from '@/utils/toast';
import { imageSrc } from '@/utils/image';
import '@/styles/downloads.css';

type DownloadFilter = 'active' | 'done';

const FILTERS: { id: DownloadFilter; label: string }[] = [
  { id: 'active', label: '下载中' },
  { id: 'done', label: '已完成' },
];

function filterRow(row: DownloadRow, filter: DownloadFilter): boolean {
  const active = isRowActive(row);
  if (filter === 'active') return active || isPausedRow(row) || rowNeedsRetry(row);
  return row.state === 'done' && !rowNeedsRetry(row);
}

function isPausedRow(row: DownloadRow): boolean {
  return row.state === 'paused' || row.state === 'canceled';
}

function stateClass(row: DownloadRow): string {
  if (isRowActive(row)) return 'downloading';
  if (isPausedRow(row)) return 'paused';
  if (rowNeedsRetry(row)) return 'error';
  if (row.state === 'done') return 'done';
  return 'paused';
}

export default function Downloads() {
  const nav = useNavigate();
  const dramaJobs = useDramaDownloads((state) => state.jobs);
  const audioJobs = useAudioDownloads((state) => state.jobs);
  const offlineJobs = useOfflineDownloads((state) => state.jobs);
  const [filter, setFilter] = useState<DownloadFilter>('active');
  const [expandedIds, setExpandedIds] = useState<Set<string>>(() => new Set());
  const [folderBusyId, setFolderBusyId] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<{ seriesId: string; title: string; active: boolean } | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  useEffect(() => {
    void useOfflineDownloads.getState().sync();
  }, []);

  const rows = useMemo(
    () => buildDownloadRows(dramaJobs, audioJobs, offlineJobs),
    [dramaJobs, audioJobs, offlineJobs],
  );
  const activeRows = rows.filter((row) => isRowActive(row));
  const doneRows = rows.filter((row) => row.state === 'done' && !rowNeedsRetry(row));
  const totalSpeed = activeRows.reduce((sum, row) => sum + rowSpeedBps(row), 0);
  const maxEta = activeRows.reduce((max, row) => Math.max(max, rowEtaSec(row)), 0);
  const visibleRows = rows.filter((row) => filterRow(row, filter));

  const openRow = (row: DownloadRow) => {
    if (row.kind === 'drama') {
      nav(`/drama/${encodeURIComponent(row.job.seriesId)}`);
      return;
    }
    if (row.kind === 'audio') {
      const chapter = row.job.chapters[row.job.nextIndex] || row.job.chapters[row.job.done];
      if (chapter && row.job.bookId) {
        nav(`/reader/${encodeURIComponent(row.job.bookId)}/${encodeURIComponent(chapter.id)}`);
      } else {
        nav(`/reader/${encodeURIComponent(row.job.bookId)}?listen=1`);
      }
      return;
    }
    nav(`/book/${encodeURIComponent(row.job.bookId)}`);
  };

  const toggleExpanded = (seriesId: string) => {
    setExpandedIds((current) => {
      const next = new Set(current);
      if (next.has(seriesId)) next.delete(seriesId);
      else next.add(seriesId);
      return next;
    });
  };

  const openFolder = async (seriesId: string) => {
    if (folderBusyId === seriesId) return;
    setFolderBusyId(seriesId);
    try {
      await dramaOpenFolder({ seriesId });
    } catch (error) {
      toastError(error, '打开文件夹失败');
    } finally {
      setFolderBusyId((current) => (current === seriesId ? null : current));
    }
  };

  const confirmDelete = async (choice: DramaTaskDeleteChoice) => {
    if (!deleteTarget) return;
    const target = deleteTarget;
    setDeletingId(target.seriesId);
    try {
      await useDramaDownloads.getState().remove(target.seriesId, {
        deleteFiles: choice === 'files',
      });
    } finally {
      setDeletingId(null);
      setDeleteTarget(null);
      setExpandedIds((current) => {
        if (!current.has(target.seriesId)) return current;
        const next = new Set(current);
        next.delete(target.seriesId);
        return next;
      });
    }
  };

  const renderRow = (row: DownloadRow) => {
    const progressValue = rowProgress(row);
    const progress = Math.round(progressValue);
    const progressLabel = progressValue > 0 && progressValue < 1
      ? `${progressValue.toFixed(1)}%`
      : `${progress}%`;
    const active = isRowActive(row);
    const needsRetry = rowNeedsRetry(row);
    const paused = !active && isPausedRow(row);
    const failed = !active && !paused && needsRetry;
    const speed = formatDownloadSpeed(rowSpeedBps(row));
    const eta = formatEtaShort(rowEtaSec(row));
    const detail = rowDetail(row);
    const retryCount = rowRetryCount(row);
    const isDrama = row.kind === 'drama';
    const seriesId = isDrama ? row.job.seriesId : '';
    const expanded = isDrama && expandedIds.has(seriesId);
    const dual = isDrama ? buildDramaDualProgressView(row.job) : null;
    const quality = row.kind === 'drama'
      ? row.job.quality
      : row.kind === 'offline' && row.job.comic
        ? (row.job.comicQuality === 'low' ? '流畅 480p' : '原画')
        : '';
    const detailIcon = active
      ? <LoadingOutlined spin />
      : failed
        ? <WarningOutlined />
        : row.state === 'done'
          ? <CheckCircleOutlined />
          : <PauseOutlined />;
    const pause = () => {
      if (row.kind === 'drama') useDramaDownloads.getState().pause(row.job.seriesId);
      else if (row.kind === 'audio') useAudioDownloads.getState().pause(row.job.key);
      else void useOfflineDownloads.getState().cancel(row.job.bookId);
    };
    const resume = () => {
      if (row.kind === 'drama') useDramaDownloads.getState().resume(row.job.seriesId);
      else if (row.kind === 'audio') useAudioDownloads.getState().resume(row.job.key);
      else void useOfflineDownloads.getState().resume(row.job.bookId);
    };
    const retry = () => {
      if (row.kind === 'drama') useDramaDownloads.getState().retry(row.job.seriesId);
      else if (row.kind === 'audio') useAudioDownloads.getState().retryFailed(row.job.key);
      else void useOfflineDownloads.getState().resume(row.job.bookId);
    };
    const stop = () => {
      if (row.kind === 'drama') useDramaDownloads.getState().stop(row.job.seriesId);
      else if (row.kind === 'audio') useAudioDownloads.getState().stop(row.job.key);
      else void useOfflineDownloads.getState().cancel(row.job.bookId);
    };
    const remove = () => {
      if (row.kind === 'drama') {
        setDeleteTarget({ seriesId: row.job.seriesId, title: row.title, active });
      } else if (row.kind === 'audio') {
        useAudioDownloads.getState().remove(row.job.key);
      } else {
        void useOfflineDownloads.getState().remove(row.job.bookId);
      }
    };
    return (
      <div className={`download-card-wrap${expanded ? ' expanded' : ''}`} key={row.key}>
        <article className={`download-card ${stateClass(row)}`}>
          <button
            type="button"
            className="download-card-main"
            title={`${row.title} · ${detail}`}
            onClick={() => openRow(row)}
          >
            <span className="download-card-cover" aria-hidden>
              <span>{row.title.slice(0, 1) || '下'}</span>
              {row.cover && (
                <img
                  src={imageSrc(row.cover)}
                  alt=""
                  loading="lazy"
                  draggable={false}
                  onError={(event) => {
                    event.currentTarget.style.display = 'none';
                  }}
                />
              )}
            </span>
            <span className="download-card-copy">
              <span className="download-card-title-row">
                <strong className="download-card-title">{row.title}</strong>
                <span className={`download-kind-badge kind-${row.kind}`}>{rowCategoryLabel(row)}</span>
                {quality && <span className="download-quality-badge">{quality}</span>}
              </span>
              <span className="download-card-detail">
                {detailIcon}
                <span>{detail}</span>
              </span>
              <span className="download-card-meter-row">
                <span className="download-card-meter" aria-hidden>
                  <i style={{ width: `${progressValue}%` }} />
                </span>
                <span className="download-card-percent">{progressLabel}</span>
                {(speed || eta) && active && (
                  <span className="download-card-rate">
                    {speed}{speed && eta ? ' · ' : ''}{eta ? `剩余 ${eta}` : ''}
                  </span>
                )}
              </span>
            </span>
          </button>
          <div className="download-card-actions">
            {isDrama && (
              <>
                <button
                  type="button"
                  className="download-action-btn"
                  onClick={(event) => {
                    event.stopPropagation();
                    void openFolder(seriesId);
                  }}
                  disabled={folderBusyId === seriesId}
                  title="打开本机下载文件夹"
                  aria-label={`打开 ${row.title} 的下载文件夹`}
                >
                  {folderBusyId === seriesId ? <LoadingOutlined spin /> : <FolderOpenOutlined />}
                  打开文件夹
                </button>
                <button
                  type="button"
                  className="download-action-btn"
                  onClick={(event) => {
                    event.stopPropagation();
                    toggleExpanded(seriesId);
                  }}
                  aria-expanded={expanded}
                  aria-label={`${expanded ? '收起' : '展开'} ${row.title} 的下载与转码详情`}
                  title={expanded ? '收起详情' : '展开下载与转码详情'}
                >
                  {expanded ? <UpOutlined /> : <DownOutlined />}
                  {expanded ? '收起' : '详情'}
                </button>
              </>
            )}
            {active && (
              <>
                <button type="button" className="download-action-btn" onClick={pause} title="暂停下载">
                  <PauseOutlined /> 暂停
                </button>
                <button type="button" className="download-action-btn danger" onClick={stop} title="停止后续下载">
                  <CloseOutlined /> 停止
                </button>
              </>
            )}
            {paused && (
              <button type="button" className="download-action-btn primary" onClick={resume}>
                <CaretRightOutlined /> 继续
              </button>
            )}
            {failed && (
              <button type="button" className="download-action-btn primary" onClick={retry}>
                <ReloadOutlined /> {retryCount > 0 ? `重试 ${retryCount} 项` : '重试'}
              </button>
            )}
            {!active && !needsRetry && row.state === 'done' && (
              <button type="button" className="download-action-btn subtle" onClick={() => openRow(row)}>
                打开
              </button>
            )}
            {isDrama ? (
              active ? (
                <button
                  type="button"
                  className="download-action-btn danger"
                  onClick={(event) => {
                    event.stopPropagation();
                    remove();
                  }}
                  disabled={deletingId === seriesId}
                  title="删除任务"
                  aria-label={`删除 ${row.title} 的下载任务`}
                >
                  {deletingId === seriesId ? <LoadingOutlined spin /> : <DeleteOutlined />}
                  删除
                </button>
              ) : (
                <button
                  type="button"
                  className="download-action-btn icon-only"
                  onClick={(event) => {
                    event.stopPropagation();
                    remove();
                  }}
                  disabled={deletingId === seriesId}
                  title="删除任务"
                  aria-label={`删除 ${row.title} 的下载任务`}
                >
                  {deletingId === seriesId ? <LoadingOutlined spin /> : <DeleteOutlined />}
                </button>
              )
            ) : (
              !active && (
                <button
                  type="button"
                  className="download-action-btn icon-only"
                  onClick={remove}
                  title="从列表移除"
                  aria-label={`从列表移除 ${row.title}`}
                >
                  <DeleteOutlined />
                </button>
              )
            )}
          </div>
        </article>
        {isDrama && expanded && dual && (
          <div className="download-card-expanded">
            <div className="download-lines">
              <section className={`download-line download-line-download status-${dual.download.status}`}>
                <header className="download-line-head">
                  <div className="download-line-title">
                    <span className="download-line-icon" aria-hidden="true">
                      <DownloadOutlined />
                    </span>
                    <h3>下载</h3>
                    <span className={`download-line-badge badge-${dual.download.status}`}>
                      {dual.download.statusLabel}
                    </span>
                  </div>
                  <span className={`download-line-rate${dual.download.speedText ? ' live' : ''}`}>
                    {dual.download.speedText || '—'}
                  </span>
                </header>
                <div className="download-line-meter-row">
                  <span className="download-line-meter" aria-hidden>
                    <i style={{ width: `${dual.download.percent}%` }} />
                  </span>
                  <span className="download-line-percent">{Math.round(dual.download.percent)}%</span>
                </div>
                <div className="download-line-metrics">
                  <span>已下载 {dual.download.finished}/{dual.download.total} 集</span>
                  {dual.download.skipped > 0 && (
                    <span>另跳过已缓存 {dual.download.skipped} 集</span>
                  )}
                  {dual.download.failed > 0 && (
                    <span className="danger">失败 {dual.download.failed} 集</span>
                  )}
                  {dual.download.activeText && <span>{dual.download.activeText}</span>}
                  {dual.download.bytesText && <span>{dual.download.bytesText}</span>}
                  {dual.download.etaText && <span>预计剩余 {dual.download.etaText}</span>}
                </div>
              </section>
              <section className={`download-line download-line-transcode status-${dual.transcode.status}${dual.transcode.phase === 'saving' ? ' saving' : ''}`}>
                <header className="download-line-head">
                  <div className="download-line-title">
                    <span className="download-line-icon" aria-hidden="true">
                      <ReloadOutlined />
                    </span>
                    <h3>转码 H.264</h3>
                    <span className={`download-line-badge badge-${dual.transcode.status}${dual.transcode.phase === 'saving' ? ' saving' : ''}`}>
                      {dual.transcode.statusLabel}
                    </span>
                  </div>
                  {dual.transcode.etaText && (
                    <span className="download-line-rate">预计剩余 {dual.transcode.etaText}</span>
                  )}
                </header>
                <div className="download-line-meter-row">
                  <span className="download-line-meter transcode" aria-hidden>
                    <i style={{ width: `${dual.transcode.percent}%` }} />
                  </span>
                  <span className="download-line-percent">{Math.round(dual.transcode.percent)}%</span>
                </div>
                <div className="download-line-current">{dual.transcode.activeText}</div>
                <div className="download-line-metrics">
                  <span>已转码 {dual.transcode.completed} 集</span>
                  {dual.transcode.skippedNative > 0 && (
                    <span>免转码跳过 {dual.transcode.skippedNative} 集</span>
                  )}
                  <span>队列待转 {dual.transcode.queued} 集</span>
                  {dual.transcode.currentIndex > 0 && dual.transcode.status === 'running' && (
                    <span>当前：第 {dual.transcode.currentIndex} 集</span>
                  )}
                  {dual.transcode.etaText && <span>预计剩余 {dual.transcode.etaText}</span>}
                </div>
              </section>
            </div>
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="downloads-page">
      <header className="downloads-head">
        <div className="downloads-heading">
          <span className="downloads-head-icon" aria-hidden="true">
            <DownloadOutlined />
          </span>
          <div>
            <h1 className="downloads-title">下载管理</h1>
            <p className="downloads-subtitle">离线内容集中管理，下载完成随时随地看。</p>
          </div>
        </div>
        <button
          type="button"
          className="downloads-refresh"
          onClick={() => {
            void useOfflineDownloads.getState().sync();
          }}
          title="刷新离线状态"
        >
          <ReloadOutlined /> 刷新
        </button>
      </header>

      {activeRows.length > 0 && (
        <div className="downloads-live" aria-live="polite">
          <span className="downloads-live-dot" aria-hidden="true" />
          <strong>{activeRows.length} 项进行中</strong>
          {totalSpeed > 0 && <span>总速度 {formatDownloadSpeed(totalSpeed)}</span>}
          {maxEta > 0 ? <span>最长剩余 {formatEta(maxEta)}</span> : <span>正在估算剩余时间…</span>}
        </div>
      )}

      <div className="downloads-toolbar">
        <div className="downloads-tabs" role="tablist" aria-label="下载状态筛选">
          {FILTERS.map((item) => {
            const count = item.id === 'active' ? rows.length - doneRows.length : doneRows.length;
            return (
              <button
                key={item.id}
                type="button"
                role="tab"
                aria-selected={filter === item.id}
                className={filter === item.id ? 'active' : ''}
                onClick={() => setFilter(item.id)}
              >
                {item.label}
                <span>{count}</span>
              </button>
            );
          })}
        </div>
      </div>

      {visibleRows.length === 0 ? (
        <div className="downloads-empty">
          <div className="downloads-empty-art">
            <DownloadOutlined />
          </div>
          <h2>{rows.length === 0 ? '还没有下载任务' : '这个分类暂时没有任务'}</h2>
          <p>
            {rows.length === 0
              ? '短剧选集下载、听书缓存和正文/漫画离线下载都会汇总到这里。'
              : filter === 'done'
                ? '暂无已完成的任务，下载中的任务在“下载中”里查看。'
                : '所有任务都已完成，可在“已完成”里查看。'}
          </p>
          {rows.length === 0 && (
            <div className="downloads-empty-actions">
              <button type="button" className="btn-primary" onClick={() => nav('/')}>去发现内容</button>
              <button type="button" className="btn-secondary" onClick={() => nav('/bookshelf')}>打开书架</button>
            </div>
          )}
        </div>
      ) : (
        <div className="downloads-groups">
          {DOWNLOAD_GROUP_ORDER.map((group: DownloadGroup) => {
            const groupRows = visibleRows.filter((row) => row.kind === group);
            if (!groupRows.length) return null;
            return (
              <section className="downloads-group" key={group}>
                <div className="downloads-group-head">
                  <h2>{DOWNLOAD_GROUP_LABEL[group]}</h2>
                  <span>{groupRows.length} 项</span>
                </div>
                <div className="downloads-list">
                  {groupRows.map(renderRow)}
                </div>
              </section>
            );
          })}
        </div>
      )}

      <DramaTaskDeleteModal
        open={!!deleteTarget}
        title={deleteTarget?.title || ''}
        active={!!deleteTarget?.active}
        busy={!!deleteTarget && deletingId === deleteTarget.seriesId}
        onCancel={() => {
          if (deletingId) return;
          setDeleteTarget(null);
        }}
        onConfirm={confirmDelete}
      />
    </div>
  );
}
