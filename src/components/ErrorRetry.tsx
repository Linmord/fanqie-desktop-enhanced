interface ErrorRetryProps {
  message?: string;
  onRetry: () => void;
  compact?: boolean;
}

/** 局部错误提示 + 重试按钮（保留旧数据的场景用 compact） */
export default function ErrorRetry({ message = '加载失败', onRetry, compact = false }: ErrorRetryProps) {
  return (
    <div className={`mp-error-box${compact ? ' compact' : ''}`} role="alert">
      <span className="mp-error-text">{message}</span>
      <button type="button" className="mp-error-retry" onClick={onRetry}>
        重试
      </button>
    </div>
  );
}
