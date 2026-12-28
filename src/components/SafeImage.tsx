import { useEffect, useState, type ReactNode } from 'react';
import { imageSrc } from '@/utils/image';

interface SafeImageProps {
  src?: string | null;
  alt?: string;
  className?: string;
  fallback?: ReactNode;
  loading?: 'lazy' | 'eager';
}

/**
 * 统一的远程图片组件：地址为空或加载失败（onError）时渲染 fallback，
 * 不显示破图。HEIC 等地址统一交给 imageSrc 转换。
 */
export default function SafeImage({
  src,
  alt = '',
  className,
  fallback = null,
  loading = 'lazy',
}: SafeImageProps) {
  const resolved = imageSrc(src);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [resolved]);

  if (!resolved || failed) return <>{fallback}</>;

  return (
    <img
      src={resolved}
      alt={alt}
      className={className}
      loading={loading}
      referrerPolicy="no-referrer"
      draggable={false}
      onError={() => setFailed(true)}
    />
  );
}
