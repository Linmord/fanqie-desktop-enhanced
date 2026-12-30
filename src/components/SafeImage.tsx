import { useEffect, useState, type ReactNode } from 'react';
import { imageSrc } from '@/utils/image';

interface SafeImageProps {
  src?: string | null;
  alt?: string;
  className?: string;
  fallback?: ReactNode;
  loading?: 'lazy' | 'eager';
  /** 原图分辨率低于显示尺寸时不强行放大，交由 CSS 用自然尺寸/contain 展示 */
  preventUpscale?: boolean;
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
  preventUpscale = false,
}: SafeImageProps) {
  const resolved = imageSrc(src);
  const [failed, setFailed] = useState(false);
  const [lowRes, setLowRes] = useState(false);

  useEffect(() => {
    setFailed(false);
    setLowRes(false);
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
      data-low-res={lowRes ? 'true' : undefined}
      onLoad={preventUpscale ? (event) => {
        const img = event.currentTarget;
        setLowRes(img.naturalWidth > 0 && img.clientWidth > 0 && img.naturalWidth < img.clientWidth);
      } : undefined}
      onError={() => setFailed(true)}
    />
  );
}
