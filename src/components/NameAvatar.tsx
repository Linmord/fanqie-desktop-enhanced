import SafeImage from './SafeImage';

interface NameAvatarProps {
  name?: string;
  src?: string;
  size?: number;
  className?: string;
}

/** 头像：无图或加载失败时显示昵称首字，避免破图 */
export default function NameAvatar({ name = '', src = '', size = 40, className = '' }: NameAvatarProps) {
  const initial = name.trim().slice(0, 1) || '友';
  return (
    <span
      className={`mp-avatar ${className}`.trim()}
      style={{ width: size, height: size, fontSize: Math.round(size * 0.42) }}
      aria-hidden
    >
      <span className="mp-avatar-fallback">{initial}</span>
      <SafeImage src={src} alt="" />
    </span>
  );
}
