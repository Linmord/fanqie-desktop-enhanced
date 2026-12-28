import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ReloadOutlined, TeamOutlined } from '@ant-design/icons';
import ErrorRetry from '@/components/ErrorRetry';
import InlineLoading from '@/components/InlineLoading';
import NameAvatar from '@/components/NameAvatar';
import SubpageHeader from '@/components/SubpageHeader';
import {
  errorText,
  formatRelativeTime,
  imGroups,
  mergePagedData,
  messageCenter,
  unreadBadgeText,
  type GroupsSummary,
  type ImGroup,
  type PagedData,
} from '@/services/messagesApi';

export default function MessageGroups() {
  const nav = useNavigate();
  const [list, setList] = useState<PagedData<ImGroup> | null>(null);
  const [summary, setSummary] = useState<GroupsSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [loadingMore, setLoadingMore] = useState(false);
  const [moreError, setMoreError] = useState('');
  const [request, setRequest] = useState({ refresh: false, nonce: 0 });
  const moreBusyRef = useRef(false);
  const requestRef = useRef(request);
  requestRef.current = request;

  useEffect(() => {
    let alive = true;
    setLoading(true);
    setError('');
    setMoreError('');
    setList(null);
    moreBusyRef.current = false;
    setLoadingMore(false);
    Promise.all([
      imGroups(request.refresh ? { refresh: true } : {}),
      messageCenter(request.refresh ? { refresh: true } : {}).catch(() => null),
    ])
      .then(([groupsRes, centerRes]) => {
        if (!alive) return;
        setSummary(centerRes ? centerRes.groupsSummary : null);
        setList({
          items: groupsRes.groups,
          cursor: groupsRes.cursor,
          hasMore: groupsRes.hasMore && groupsRes.groups.length > 0,
          total: groupsRes.groups.length,
        });
      })
      .catch((err) => {
        if (alive) setError(errorText(err, '群聊列表加载失败'));
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [request]);

  const reload = (refresh = false) => {
    setRequest((prev) => ({ refresh, nonce: prev.nonce + 1 }));
  };

  const openGroup = useCallback((group: ImGroup) => {
    if (!group.id) return;
    nav(`/messages/groups/${encodeURIComponent(group.id)}`, { state: { group } });
  }, [nav]);

  const loadMore = async (retry = false) => {
    if (!list || moreBusyRef.current) return;
    if (!retry && (!list.hasMore || list.items.length === 0)) return;
    const nonce = requestRef.current.nonce;
    moreBusyRef.current = true;
    setLoadingMore(true);
    setMoreError('');
    try {
      const res = await imGroups({
        cursor: list.cursor || undefined,
        limit: 20,
      });
      if (requestRef.current.nonce !== nonce) return;
      setList((prev) => (prev
        ? mergePagedData(prev, {
          items: res.groups,
          cursor: res.cursor,
          hasMore: res.hasMore,
          total: prev.total + res.groups.length,
        }, (group) => group.id)
        : prev));
    } catch (err) {
      if (requestRef.current.nonce === nonce) {
        setMoreError(errorText(err, '加载更多失败'));
      }
    } finally {
      if (requestRef.current.nonce === nonce) {
        moreBusyRef.current = false;
        setLoadingMore(false);
      }
    }
  };

  const summaryUnread = summary ? Math.max(summary.count, summary.unread ? 1 : 0) : 0;
  const summaryFallbackGroup: ImGroup | null = summary && summary.unread && summary.conversationId
    ? {
      id: summary.conversationId,
      name: summary.title || '群聊',
      avatar: summary.avatar,
      summary: summary.summary,
      latestSender: '',
      time: summary.time,
      unread: summaryUnread,
      memberCount: 0,
    }
    : null;

  return (
    <div className="mp-page">
      <SubpageHeader
        title="我的群聊"
        subtitle="当前仅支持浏览群聊消息"
        onBack={() => nav('/messages')}
        extra={(
          <button type="button" className="mp-refresh-btn" onClick={() => reload(true)} disabled={loading}>
            <ReloadOutlined spin={loading} />
            <span>刷新</span>
          </button>
        )}
      />

      {loading && !list ? (
        <div className="loading">
          <InlineLoading text="正在加载群聊列表…" />
        </div>
      ) : error && !list ? (
        <ErrorRetry message={error} onRetry={() => reload(false)} />
      ) : list && list.items.length === 0 ? (
        <div className="empty-state mp-empty">
          <TeamOutlined className="mp-empty-icon" />
          <p>暂无群聊数据或有群聊未同步</p>
          {summary && summary.unread ? (
            summaryFallbackGroup ? (
              <>
                <button
                  type="button"
                  className="mp-fallback-group"
                  onClick={() => openGroup(summaryFallbackGroup)}
                >
                  <NameAvatar name={summaryFallbackGroup.name} src={summaryFallbackGroup.avatar} size={44} />
                  <span className="mp-fallback-group-copy">
                    <strong>{summaryFallbackGroup.name}</strong>
                    <span>{summaryFallbackGroup.summary || '有未读群聊消息'}</span>
                  </span>
                  <span className="mp-group-unread">{unreadBadgeText(summaryUnread)}</span>
                </button>
                <p className="mp-empty-hint">群聊列表暂未同步，可直接查看未读会话，或前往番茄小说客户端查看。</p>
              </>
            ) : (
              <p className="mp-empty-hint">有未读群聊消息，当前列表暂未同步，请在番茄小说客户端查看。</p>
            )
          ) : (
            <p className="mp-empty-hint">群聊列表可能尚未同步，可稍后刷新或前往番茄小说客户端查看。</p>
          )}
        </div>
      ) : list ? (
        <>
          <div className="mp-group-list">
            {list.items.map((group, index) => (
              <button
                type="button"
                className="mp-group-card"
                key={group.id || `${index}-${group.name}`}
                onClick={() => openGroup(group)}
              >
                <NameAvatar name={group.name} src={group.avatar} size={48} />
                <span className="mp-group-main">
                  <span className="mp-group-head">
                    <strong className="mp-group-name">{group.name || '群聊'}</strong>
                    <span className="mp-message-time">{formatRelativeTime(group.time)}</span>
                  </span>
                  <span className="mp-group-summary">
                    {group.latestSender ? `${group.latestSender}：` : ''}
                    {group.summary || '暂无消息'}
                  </span>
                </span>
                {group.unread > 0 && (
                  <span className="mp-group-unread">{unreadBadgeText(group.unread)}</span>
                )}
              </button>
            ))}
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
