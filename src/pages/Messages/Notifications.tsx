import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { BellOutlined, ReloadOutlined } from '@ant-design/icons';
import ErrorRetry from '@/components/ErrorRetry';
import InlineLoading from '@/components/InlineLoading';
import SafeImage from '@/components/SafeImage';
import SubpageHeader from '@/components/SubpageHeader';
import {
  errorText,
  formatRelativeTime,
  mergePagedData,
  messageList,
  type MessageItem,
  type PagedData,
} from '@/services/messagesApi';

export default function MessageNotifications() {
  const nav = useNavigate();
  const [list, setList] = useState<PagedData<MessageItem> | null>(null);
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
    messageList({ kind: 'notifications', ...(request.refresh ? { refresh: true } : {}) })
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
        if (alive) setError(errorText(err, '系统通知加载失败'));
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

  const loadMore = async (retry = false) => {
    if (!list || moreBusyRef.current) return;
    if (!retry && (!list.hasMore || list.items.length === 0)) return;
    const nonce = requestRef.current.nonce;
    moreBusyRef.current = true;
    setLoadingMore(true);
    setMoreError('');
    try {
      const res = await messageList({
        kind: 'notifications',
        cursor: list.cursor || undefined,
        count: 20,
      });
      if (requestRef.current.nonce !== nonce) return;
      setList((prev) => (prev ? mergePagedData(prev, res, (item) => item.id || `${item.time}:${item.title}`) : prev));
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

  return (
    <div className="mp-page">
      <SubpageHeader
        title="系统通知"
        subtitle="当前仅支持浏览"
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
          <InlineLoading text="正在加载系统通知…" />
        </div>
      ) : error && !list ? (
        <ErrorRetry message={error} onRetry={() => reload(false)} />
      ) : list && list.items.length === 0 ? (
        <div className="empty-state mp-empty">
          <BellOutlined className="mp-empty-icon" />
          <p>暂无系统通知</p>
        </div>
      ) : list ? (
        <>
          <div className="mp-notice-list">
            {list.items.map((item, index) => {
              const cover = item.cover || item.images[0] || '';
              return (
                <article
                  className={`mp-notice-card${item.unread ? ' unread' : ''}`}
                  key={item.id || `${item.time}-${index}`}
                >
                  <div className="mp-notice-cover">
                    <SafeImage src={cover} alt="" fallback={<BellOutlined />} />
                  </div>
                  <div className="mp-notice-body">
                    <div className="mp-notice-head">
                      <span className="mp-notice-tag">{item.kind === 'notifications' ? '系统通知' : (item.kind || '通知')}</span>
                      {item.unread && <span className="mp-unread-dot" aria-label="未读" />}
                      <span className="mp-message-time">{formatRelativeTime(item.time)}</span>
                    </div>
                    <h2 className="mp-notice-title">{item.title || '系统通知'}</h2>
                    <p className="mp-notice-text">{item.text || '暂无通知内容'}</p>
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
