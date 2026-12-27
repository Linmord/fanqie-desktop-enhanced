import { useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate, useParams } from 'react-router-dom';
import { InfoCircleOutlined, MessageOutlined, ReloadOutlined } from '@ant-design/icons';
import ErrorRetry from '@/components/ErrorRetry';
import InlineLoading from '@/components/InlineLoading';
import NameAvatar from '@/components/NameAvatar';
import SubpageHeader from '@/components/SubpageHeader';
import { imageSrc } from '@/utils/image';
import {
  errorText,
  formatRelativeTime,
  imGroups,
  imMediaView,
  imMessages,
  mergeOlderData,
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
  const [imageFailed, setImageFailed] = useState(false);
  const view = imMediaView(message);

  useEffect(() => {
    setImageFailed(false);
  }, [view.imageSrc]);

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
      <NameAvatar name={message.senderName} src={message.senderAvatar} size={36} />
      <div className="mp-chat-main">
        <div className="mp-chat-meta">
          <span className="mp-chat-sender">{message.senderName || '群成员'}</span>
          <time>{formatRelativeTime(message.time)}</time>
        </div>
        <div className="mp-chat-bubble">
          {view.isMedia ? (
            view.imageSrc && !imageFailed ? (
              <img
                className="mp-chat-image"
                src={imageSrc(view.imageSrc)}
                alt={view.fallbackText}
                loading="lazy"
                draggable={false}
                onError={() => setImageFailed(true)}
              />
            ) : (
              <span className="mp-chat-media-fallback">{view.fallbackText}</span>
            )
          ) : (
            <span className="mp-chat-text">
              {message.text || (message.type === 'unknown' ? '[暂不支持的消息]' : '')}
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
    imGroups({ limit: 100 })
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
        <div className="mp-chat-list">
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
