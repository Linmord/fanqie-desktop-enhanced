import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useLocation, useNavigate, useParams } from 'react-router-dom';
import { BookOutlined, InfoCircleOutlined, MessageOutlined, ReloadOutlined } from '@ant-design/icons';
import ErrorRetry from '@/components/ErrorRetry';
import InlineLoading from '@/components/InlineLoading';
import NameAvatar from '@/components/NameAvatar';
import SubpageHeader from '@/components/SubpageHeader';
import { imageSrc } from '@/utils/image';
import {
  cleanMediaUrl,
  errorText,
  formatRelativeTime,
  imGroups,
  imMediaView,
  imMessages,
  mergeOlderData,
  shareTarget,
  type ImGroup,
  type ImMessage,
  type PagedData,
} from '@/services/messagesApi';

function safeDecode(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

function ChatMessageRow({ message }: { message: ImMessage }) {
  const navigate = useNavigate();
  const [imageFailed, setImageFailed] = useState(false);
  const [coverFailed, setCoverFailed] = useState(false);
  const view = imMediaView(message);
  const share = message.share;
  const isShare = message.type === 'share' || !!share;
  const target = share ? shareTarget(share) : null;
  const senderName = message.senderName || '群成员';
  const senderAvatar = cleanMediaUrl(message.senderAvatar);
  const imageUrl = view.imageSrc || cleanMediaUrl(message.imageUrl);
  const shouldRenderImage = !isShare && (view.isMedia || !!imageUrl);
  const shareCover = share ? cleanMediaUrl(share.coverUrl) : '';
  const shareTitle = share ? (share.bookName || share.title || '分享内容') : '分享内容';

  const openShare = () => {
    if (!target) return;
    if (target.kind === 'external') {
      if (target.url) window.open(target.url, '_blank', 'noopener,noreferrer');
      return;
    }
    if (target.path) navigate(target.path);
  };

  useEffect(() => {
    setImageFailed(false);
  }, [imageUrl]);

  useEffect(() => {
    setCoverFailed(false);
  }, [shareCover]);

  if (message.type === 'system') {
    return (
      <div className="mp-chat-system">
        <span>{message.text || '系统消息'}</span>
        {message.time > 0 && <time>{formatRelativeTime(message.time)}</time>}
      </div>
    );
  }

  return (
    <div className="mp-chat-row">
      <NameAvatar name={senderName} src={senderAvatar} size={36} />
      <div className="mp-chat-main">
        <div className="mp-chat-meta">
          <span className="mp-chat-sender">{senderName}</span>
          <time>{formatRelativeTime(message.time)}</time>
        </div>
        <div className={`mp-chat-bubble${isShare ? ' mp-chat-bubble-share' : ''}`}>
          {isShare ? (
            share ? (
              <button
                type="button"
                className={`mp-chat-share-card${target ? ' clickable' : ''}`}
                onClick={target ? openShare : undefined}
                disabled={!target}
                title={target ? `打开${shareTitle}` : undefined}
              >
                {shareCover && !coverFailed ? (
                  <img
                    className="mp-chat-share-cover"
                    src={imageSrc(shareCover)}
                    alt={shareTitle}
                    loading="lazy"
                    draggable={false}
                    onError={() => setCoverFailed(true)}
                  />
                ) : (
                  <span className="mp-chat-share-cover mp-chat-share-cover-placeholder" aria-hidden>
                    <BookOutlined />
                  </span>
                )}
                <div className="mp-chat-share-info">
                  <span className="mp-chat-share-title">{shareTitle}</span>
                  {share.author && <span className="mp-chat-share-author">{share.author}</span>}
                  {share.abstract && <span className="mp-chat-share-abstract">{share.abstract}</span>}
                </div>
              </button>
            ) : (
              <span className="mp-chat-text">{view.fallbackText || '[分享消息]'}</span>
            )
          ) : shouldRenderImage ? (
            imageUrl && !imageFailed ? (
              <img
                className="mp-chat-image"
                src={imageSrc(imageUrl)}
                alt={view.fallbackText || '[图片]'}
                loading="lazy"
                draggable={false}
                onError={() => setImageFailed(true)}
              />
            ) : (
              <span className="mp-chat-media-fallback">
                {imageFailed ? '图片加载失败' : (view.fallbackText || '[图片]')}
              </span>
            )
          ) : (
            <span className="mp-chat-text">
              {view.fallbackText || (message.type === 'unknown' ? '[暂不支持的消息]' : '')}
            </span>
          )}
        </div>
      </div>
    </div>
  );
}

export default function MessageGroupChat() {
  const params = useParams();
  const nav = useNavigate();
  const location = useLocation();
  const conversationId = safeDecode(params.conversationId || '');
  const routeGroup = (location.state as { group?: ImGroup } | null)?.group;
  const routeGroupId = routeGroup?.id || '';

  const [group, setGroup] = useState<ImGroup | null>(() => (
    routeGroup && routeGroup.id === conversationId ? routeGroup : null
  ));
  const [page, setPage] = useState<PagedData<ImMessage> | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [olderLoading, setOlderLoading] = useState(false);
  const [olderError, setOlderError] = useState('');
  const [tick, setTick] = useState(0);
  const olderBusyRef = useRef(false);
  const listRef = useRef<HTMLDivElement | null>(null);
  const scrollModeRef = useRef<'bottom' | 'preserve' | null>(null);
  const olderAnchorRef = useRef({ height: 0, top: 0 });
  const chatKey = `${conversationId}:${tick}`;
  const chatKeyRef = useRef(chatKey);
  chatKeyRef.current = chatKey;

  // 没有路由 state 时用 imGroups 查群名/成员数；查不到或失败显示「群聊」
  useEffect(() => {
    if (routeGroup && routeGroup.id === conversationId) {
      setGroup(routeGroup);
      return undefined;
    }
    if (!conversationId) {
      setGroup(null);
      return undefined;
    }
    let alive = true;
    setGroup(null);
    imGroups({ limit: 20 })
      .then((res) => {
        if (!alive) return;
        setGroup(res.groups.find((item) => item.id === conversationId) || null);
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
    // routeGroup 只在 id 变化时重新匹配，避免 location.state 对象身份变化引发重复查询
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [conversationId, routeGroupId]);

  useEffect(() => {
    if (!conversationId) {
      setLoading(false);
      setError('群聊会话不存在');
      setPage(null);
      return undefined;
    }
    let alive = true;
    setLoading(true);
    setError('');
    setOlderError('');
    setPage(null);
    olderBusyRef.current = false;
    setOlderLoading(false);
    imMessages({ conversationId, direction: 3, limit: 20 })
      .then((res) => {
        if (!alive) return;
        scrollModeRef.current = res.messages.length > 0 ? 'bottom' : null;
        setPage({
          items: res.messages,
          cursor: res.cursor,
          hasMore: res.hasMore && res.messages.length > 0,
          total: 0,
        });
      })
      .catch((err) => {
        if (alive) setError(errorText(err, '群聊消息加载失败'));
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [conversationId, tick]);

  const loadOlder = async (retry = false) => {
    if (!page || olderBusyRef.current || !conversationId) return;
    if (!retry && (!page.hasMore || page.items.length === 0)) return;
    const key = chatKeyRef.current;
    olderBusyRef.current = true;
    setOlderLoading(true);
    setOlderError('');
    try {
      const res = await imMessages({
        conversationId,
        direction: 1,
        cursor: page.cursor || undefined,
        limit: 20,
      });
      if (chatKeyRef.current !== key) return;
      const list = listRef.current;
      if (list) {
        olderAnchorRef.current = { height: list.scrollHeight, top: list.scrollTop };
        scrollModeRef.current = 'preserve';
      }
      setPage((prev) => (prev
        ? mergeOlderData(prev, {
          items: res.messages,
          cursor: res.cursor,
          hasMore: res.hasMore,
          total: 0,
        }, (message) => message.id)
        : prev));
    } catch (err) {
      if (chatKeyRef.current === key) {
        setOlderError(errorText(err, '更早消息加载失败'));
      }
    } finally {
      if (chatKeyRef.current === key) {
        olderBusyRef.current = false;
        setOlderLoading(false);
      }
    }
  };

  useLayoutEffect(() => {
    const list = listRef.current;
    if (!list || !page || page.items.length === 0) return;
    if (scrollModeRef.current === 'bottom') {
      list.scrollTop = list.scrollHeight;
      scrollModeRef.current = null;
    } else if (scrollModeRef.current === 'preserve') {
      list.scrollTop = olderAnchorRef.current.top + (list.scrollHeight - olderAnchorRef.current.height);
      scrollModeRef.current = null;
    }
  }, [page]);

  const groupName = group?.name || '群聊';
  const subtitle = group && group.memberCount > 0
    ? `${group.memberCount} 名成员`
    : '群聊会话';

  return (
    <div className="mp-page mp-chat-page">
      <SubpageHeader
        title={groupName}
        subtitle={subtitle}
        onBack={() => nav('/messages/groups')}
        extra={(
          <button
            type="button"
            className="mp-refresh-btn"
            onClick={() => setTick((value) => value + 1)}
            disabled={loading}
          >
            <ReloadOutlined spin={loading} />
            <span>刷新</span>
          </button>
        )}
      />

      <div className="mp-readonly-bar" role="note">
        <InfoCircleOutlined />
        <span>当前仅支持浏览，暂不支持发送消息</span>
      </div>

      {loading && !page ? (
        <div className="loading">
          <InlineLoading text="正在加载群聊消息…" />
        </div>
      ) : error && !page ? (
        <ErrorRetry message={error} onRetry={() => setTick((value) => value + 1)} />
      ) : page && page.items.length === 0 ? (
        <div className="empty-state mp-empty">
          <MessageOutlined className="mp-empty-icon" />
          <p>暂无聊天记录</p>
        </div>
      ) : page ? (
        <div className="mp-chat-list" ref={listRef}>
          <div className="mp-chat-older">
            {olderError && <ErrorRetry compact message={olderError} onRetry={() => void loadOlder(true)} />}
            {olderLoading && <InlineLoading text="正在加载更早消息…" inline />}
            {!olderLoading && !olderError && page.hasMore && page.items.length > 0 && (
              <button type="button" className="mp-load-older" onClick={() => void loadOlder()}>
                加载更早消息
              </button>
            )}
            {!olderLoading && !olderError && !page.hasMore && (
              <span className="mp-chat-start">已显示全部消息</span>
            )}
          </div>
          {page.items.map((message, index) => (
            <ChatMessageRow key={message.id || `${message.time}-${index}`} message={message} />
          ))}
        </div>
      ) : null}
    </div>
  );
}
