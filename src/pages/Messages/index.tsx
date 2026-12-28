import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  BellOutlined,
  CommentOutlined,
  LikeOutlined,
  PictureOutlined,
  ReloadOutlined,
  TeamOutlined,
  UserOutlined,
} from '@ant-design/icons';
import ErrorRetry from '@/components/ErrorRetry';
import InlineLoading from '@/components/InlineLoading';
import NameAvatar from '@/components/NameAvatar';
import SafeImage from '@/components/SafeImage';
import {
  errorText,
  formatRelativeTime,
  mergePagedData,
  messageCenter,
  messageList,
  unreadBadgeText,
  type MessageCenterData,
  type MessageItem,
  type PagedData,
} from '@/services/messagesApi';

type TabKind = 'comments' | 'topics' | 'likes';

const TABS: { kind: TabKind; label: string; empty: string; icon: JSX.Element }[] = [
  { kind: 'comments', label: '评论和@', empty: '暂无评论和@', icon: <CommentOutlined /> },
  { kind: 'topics', label: '话题回帖', empty: '暂无话题回帖', icon: <CommentOutlined /> },
  { kind: 'likes', label: '赞和收藏', empty: '暂无赞和收藏', icon: <LikeOutlined /> },
];

interface ListRequest {
  kind: TabKind;
  refresh: boolean;
  nonce: number;
}

function tabUnread(center: MessageCenterData | null, kind: TabKind): number {
  if (!center) return 0;
  if (kind === 'comments') return center.ugc.commentsUnread || center.unread.comments;
  if (kind === 'topics') return center.ugc.topicsUnread || center.unread.topics;
  return center.ugc.likesUnread || center.unread.likes;
}

function summaryBadge(count: number, unread: boolean): string {
  if (count > 0) return unreadBadgeText(count);
  return unread ? '' : '';
}

export default function MessagesHome() {
  const nav = useNavigate();
  const [center, setCenter] = useState<MessageCenterData | null>(null);
  const [centerLoading, setCenterLoading] = useState(true);
  const [centerError, setCenterError] = useState('');
  const [centerRequest, setCenterRequest] = useState({ refresh: true, nonce: 0 });

  const [activeKind, setActiveKind] = useState<TabKind>('comments');
  const [list, setList] = useState<PagedData<MessageItem> | null>(null);
  const [listLoading, setListLoading] = useState(true);
  const [listError, setListError] = useState('');
  const [listRequest, setListRequest] = useState<ListRequest>({ kind: 'comments', refresh: false, nonce: 0 });
  const [loadingMore, setLoadingMore] = useState(false);
  const [moreError, setMoreError] = useState('');
  const moreBusyRef = useRef(false);
  const listRequestRef = useRef(listRequest);
  listRequestRef.current = listRequest;

  useEffect(() => {
    let alive = true;
    setCenterLoading(true);
    setCenterError('');
    messageCenter(centerRequest.refresh ? { refresh: true } : {})
      .then((data) => {
        if (alive) setCenter(data);
      })
      .catch((err) => {
        if (alive) setCenterError(errorText(err, '消息概览加载失败'));
      })
      .finally(() => {
        if (alive) setCenterLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [centerRequest]);

  useEffect(() => {
    let alive = true;
    setListLoading(true);
    setListError('');
    setMoreError('');
    setList(null);
    moreBusyRef.current = false;
    setLoadingMore(false);
    messageList({ kind: listRequest.kind, ...(listRequest.refresh ? { refresh: true } : {}) })
      .then((res) => {
        if (!alive) return;
        setList({
          items: res.items,
          cursor: res.cursor,
          hasMore: res.hasMore && res.items.length > 0,
          total: res.total,
        });
      })
      .catch((err) => {
        if (alive) setListError(errorText(err, '消息列表加载失败'));
      })
      .finally(() => {
        if (alive) setListLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [listRequest]);

  const refreshAll = () => {
    setCenterRequest((prev) => ({ refresh: true, nonce: prev.nonce + 1 }));
    setListRequest((prev) => ({ kind: activeKind, refresh: true, nonce: prev.nonce + 1 }));
  };

  const selectTab = (kind: TabKind) => {
    if (kind === activeKind) return;
    setActiveKind(kind);
    setListRequest((prev) => ({ kind, refresh: false, nonce: prev.nonce + 1 }));
  };

  const retryList = () => {
    setListRequest((prev) => ({ kind: activeKind, refresh: false, nonce: prev.nonce + 1 }));
  };

  const loadMore = async (retry = false) => {
    if (!list || moreBusyRef.current) return;
    if (!retry && (!list.hasMore || list.items.length === 0)) return;
    const request = listRequestRef.current;
    moreBusyRef.current = true;
    setLoadingMore(true);
    setMoreError('');
    try {
      const res = await messageList({
        kind: request.kind,
        cursor: list.cursor || undefined,
        count: 20,
      });
      if (listRequestRef.current.nonce !== request.nonce) return;
      setList((prev) => (prev
        ? mergePagedData(prev, res, (item) => item.id || `${item.time}:${item.senderName}:${item.text.slice(0, 16)}`)
        : prev));
    } catch (err) {
      if (listRequestRef.current.nonce === request.nonce) {
        setMoreError(errorText(err, '加载更多失败'));
      }
    } finally {
      if (listRequestRef.current.nonce === request.nonce) {
        moreBusyRef.current = false;
        setLoadingMore(false);
      }
    }
  };

  const refreshing = centerLoading || listLoading;
  const activeTab = TABS.find((tab) => tab.kind === activeKind) || TABS[0];
  const totalUnread = center?.unread.total || 0;

  return (
    <div className="mp-page">
      <div className="mp-page-head">
        <div>
          <h1 className="mp-title">我的消息</h1>
          <p className="mp-subtitle">当前仅支持浏览，暂不支持发送、点赞或标记已读</p>
        </div>
        <button type="button" className="mp-refresh-btn" onClick={refreshAll} disabled={refreshing}>
          <ReloadOutlined spin={refreshing} />
          <span>刷新</span>
        </button>
      </div>

      {centerError && (
        <ErrorRetry
          compact
          message={centerError}
          onRetry={() => setCenterRequest((prev) => ({ refresh: true, nonce: prev.nonce + 1 }))}
        />
      )}

      {centerLoading && !center ? (
        <div className="mp-summary-loading">
          <InlineLoading text="正在加载消息概览…" />
        </div>
      ) : (
        <div className="mp-summary-grid">
          <button
            type="button"
            className="mp-summary-card"
            onClick={() => nav('/messages/notifications')}
          >
            <span className="mp-summary-icon"><BellOutlined /></span>
            <span className="mp-summary-body">
              <span className="mp-summary-title-row">
                <strong>{center?.notificationsSummary.title || '系统通知'}</strong>
                {center && center.notificationsSummary.count > 0 && (
                  <span className="mp-badge">{summaryBadge(center.notificationsSummary.count, center.notificationsSummary.unread)}</span>
                )}
                {center && center.notificationsSummary.unread && center.notificationsSummary.count <= 0 && (
                  <span className="mp-unread-dot" aria-label="未读" />
                )}
              </span>
              <span className="mp-summary-text">
                {center?.notificationsSummary.summary || '暂无系统通知'}
              </span>
              <span className="mp-summary-meta">
                {formatRelativeTime(center?.notificationsSummary.time || 0) || '点击查看系统通知'}
              </span>
            </span>
          </button>

          <button
            type="button"
            className="mp-summary-card"
            onClick={() => nav('/messages/groups')}
          >
            <span className="mp-summary-icon"><TeamOutlined /></span>
            <span className="mp-summary-body">
              <span className="mp-summary-title-row">
                <strong>{center?.groupsSummary.title || '群聊'}</strong>
                {center && center.groupsSummary.count > 0 && (
                  <span className="mp-badge">{summaryBadge(center.groupsSummary.count, center.groupsSummary.unread)}</span>
                )}
                {center && center.groupsSummary.unread && center.groupsSummary.count <= 0 && (
                  <span className="mp-unread-dot" aria-label="未读" />
                )}
              </span>
              <span className="mp-summary-text">
                {center?.groupsSummary.summary || '暂无群聊消息'}
              </span>
              <span className="mp-summary-meta">
                {formatRelativeTime(center?.groupsSummary.time || 0) || '查看我的群聊'}
              </span>
            </span>
          </button>

          <div className="mp-summary-card static">
            <span className="mp-summary-icon"><UserOutlined /></span>
            <span className="mp-summary-body">
              <span className="mp-summary-title-row">
                <strong>{center?.fansSummary.title || '粉丝'}</strong>
                {center && center.fansSummary.unread && (
                  <span className="mp-unread-dot" aria-label="未读" />
                )}
              </span>
              <span className="mp-summary-text">
                {center?.fansSummary.summary || '暂无粉丝消息'}
              </span>
              <span className="mp-summary-meta">
                {formatRelativeTime(center?.fansSummary.time || 0)}
              </span>
            </span>
          </div>
        </div>
      )}

      <div className="mp-tabs" role="tablist" aria-label="消息分类">
        {TABS.map((tab) => {
          const unread = tabUnread(center, tab.kind);
          const active = tab.kind === activeKind;
          return (
            <button
              key={tab.kind}
              type="button"
              role="tab"
              aria-selected={active}
              className={`mp-tab${active ? ' active' : ''}`}
              onClick={() => selectTab(tab.kind)}
            >
              <span>{tab.label}</span>
              {unread > 0 && <span className="mp-tab-count">{unreadBadgeText(unread)}</span>}
            </button>
          );
        })}
        {totalUnread > 0 && (
          <span className="mp-tabs-total">未读 {unreadBadgeText(totalUnread)}</span>
        )}
      </div>

      {listLoading && !list ? (
        <div className="loading">
          <InlineLoading text="正在加载消息…" />
        </div>
      ) : listError && !list ? (
        <ErrorRetry message={listError} onRetry={retryList} />
      ) : list && list.items.length === 0 ? (
        <div className="empty-state mp-empty">
          {activeTab.icon}
          <p>{activeTab.empty}</p>
        </div>
      ) : list ? (
        <>
          <div className="mp-message-list">
            {list.items.map((item, index) => {
              const sender = item.senderName || item.title || '消息';
              const thumbs: string[] = [];
              for (const url of [item.cover, ...item.images]) {
                if (url && !thumbs.includes(url)) thumbs.push(url);
              }
              return (
                <article
                  className={`mp-message-item${item.unread ? ' unread' : ''}`}
                  key={item.id || `${item.time}-${index}`}
                >
                  <NameAvatar name={sender} src={item.senderAvatar} size={40} />
                  <div className="mp-message-main">
                    <div className="mp-message-head">
                      <span className="mp-message-sender">{sender}</span>
                      {item.unread && <span className="mp-unread-dot" aria-label="未读" />}
                      <span className="mp-message-time">{formatRelativeTime(item.time)}</span>
                    </div>
                    {item.title && item.senderName && (
                      <div className="mp-message-title">{item.title}</div>
                    )}
                    <p className="mp-message-text">{item.text || '（无内容摘要）'}</p>
                    {thumbs.length > 0 && (
                      <div className="mp-thumb-row">
                        {thumbs.slice(0, 3).map((url) => (
                          <span className="mp-thumb-wrap" key={url}>
                            <SafeImage
                              src={url}
                              alt=""
                              className="mp-thumb"
                              fallback={<PictureOutlined className="mp-thumb-fallback" />}
                            />
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
          <div className="mp-list-footer">
            {moreError && <ErrorRetry compact message={moreError} onRetry={() => void loadMore(true)} />}
            {loadingMore && <InlineLoading text="正在加载更多…" inline />}
            {!loadingMore && !moreError && list.hasMore && list.items.length > 0 && (
              <button type="button" className="mp-load-more" onClick={() => void loadMore()}>
                加载更多
              </button>
            )}
            {!loadingMore && !moreError && list.items.length > 0 && !list.hasMore && (
              <span className="mp-list-end">没有更多了</span>
            )}
          </div>
        </>
      ) : null}
    </div>
  );
}
