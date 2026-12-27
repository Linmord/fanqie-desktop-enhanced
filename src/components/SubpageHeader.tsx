import type { ReactNode } from 'react';
import { ArrowLeftOutlined } from '@ant-design/icons';

interface SubpageHeaderProps {
  title: string;
  subtitle?: string;
  onBack?: () => void;
  extra?: ReactNode;
  icon?: ReactNode;
}

/** 二级页面顶部：返回按钮 + 标题 + 右侧操作 */
export default function SubpageHeader({ title, subtitle, onBack, extra, icon }: SubpageHeaderProps) {
  return (
    <header className="mp-subheader">
      {onBack && (
        <button type="button" className="mp-back-btn" onClick={onBack} aria-label="返回" title="返回">
          <ArrowLeftOutlined />
        </button>
      )}
      <div className="mp-subheader-copy">
        <h1 className="mp-title">
          {icon && <span className="mp-title-icon">{icon}</span>}
          {title}
        </h1>
        {subtitle && <p className="mp-subtitle">{subtitle}</p>}
      </div>
      {extra && <div className="mp-subheader-extra">{extra}</div>}
    </header>
  );
}
