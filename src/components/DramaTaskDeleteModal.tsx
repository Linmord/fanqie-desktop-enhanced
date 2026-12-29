import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { DeleteOutlined, LoadingOutlined } from '@ant-design/icons';
import '@/styles/drama-task-delete.css';

export type DramaTaskDeleteChoice = 'record' | 'files';

interface Props {
  open: boolean;
  title: string;
  active?: boolean;
  busy?: boolean;
  onCancel: () => void;
  onConfirm: (choice: DramaTaskDeleteChoice) => void | Promise<void>;
}

export default function DramaTaskDeleteModal({
  open,
  title,
  active = false,
  busy = false,
  onCancel,
  onConfirm,
}: Props) {
  const [choice, setChoice] = useState<DramaTaskDeleteChoice>('record');

  useEffect(() => {
    if (open) setChoice('record');
  }, [open]);

  useEffect(() => {
    if (!open) return undefined;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !busy) {
        event.preventDefault();
        onCancel();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, busy, onCancel]);

  if (!open) return null;

  const closeOnOverlay = () => {
    if (!busy) onCancel();
  };

  return createPortal(
    <div
      className="drama-delete-overlay"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) closeOnOverlay();
      }}
    >
      <div
        className="drama-delete-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="drama-delete-title"
        onMouseDown={(event) => event.stopPropagation()}
      >
        <header className="drama-delete-head">
          <span className="drama-delete-icon" aria-hidden="true">
            <DeleteOutlined />
          </span>
          <div>
            <h2 id="drama-delete-title" className="drama-delete-title">
              删除「{title || '短剧'}」下载任务？
            </h2>
            <p className="drama-delete-subtitle">请选择是否一并清理本机文件。</p>
          </div>
        </header>

        <div className="drama-delete-options" role="radiogroup" aria-label="删除方式">
          <label className={`drama-delete-option${choice === 'record' ? ' selected' : ''}${busy ? ' disabled' : ''}`}>
            <input
              type="radio"
              name="drama-delete-choice"
              value="record"
              checked={choice === 'record'}
              disabled={busy}
              onChange={() => setChoice('record')}
            />
            <span className="drama-delete-option-copy">
              <strong>仅移除任务记录</strong>
              <span>保留本机已下载的视频文件，之后仍可离线观看或重新添加任务</span>
            </span>
          </label>
          <label className={`drama-delete-option danger${choice === 'files' ? ' selected' : ''}${busy ? ' disabled' : ''}`}>
            <input
              type="radio"
              name="drama-delete-choice"
              value="files"
              checked={choice === 'files'}
              disabled={busy}
              onChange={() => setChoice('files')}
            />
            <span className="drama-delete-option-copy">
              <strong>同时删除本机文件</strong>
              <span>删除该剧在本机的原片、H.264 转码文件和未完成的临时文件，不可恢复</span>
            </span>
          </label>
        </div>

        {active && (
          <p className="drama-delete-warning">任务正在进行，确认后将先停止该任务的下载与转码。</p>
        )}

        <footer className="drama-delete-actions">
          <button
            type="button"
            className="drama-delete-btn cancel"
            disabled={busy}
            onClick={onCancel}
          >
            取消
          </button>
          <button
            type="button"
            className="drama-delete-btn danger"
            disabled={busy}
            onClick={() => {
              if (!busy) void Promise.resolve(onConfirm(choice)).catch(() => undefined);
            }}
          >
            {busy ? <LoadingOutlined spin /> : <DeleteOutlined />}
            {busy ? '正在删除…' : '确认删除'}
          </button>
        </footer>
      </div>
    </div>,
    document.body,
  );
}
