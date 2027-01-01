import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  BookOutlined,
  CompassOutlined,
  DownloadOutlined,
  HistoryOutlined,
  MessageOutlined,
  ReloadOutlined,
  RightOutlined,
  SettingOutlined,
  UserOutlined,
} from '@ant-design/icons';
import ErrorRetry from '@/components/ErrorRetry';
import InlineLoading from '@/components/InlineLoading';
import NameAvatar from '@/components/NameAvatar';
import * as api from '@/services/api';
import { messageCenter } from '@/services/messagesApi';
import { useAccount } from '@/stores/account';
import { humanizeError } from '@/utils/toast';
import {
  ME_VERSION_NOTE,
  buildMeEntries,
  formatVersionLabel,
  resolveUnreadTotal,
  type MeCounts,
  type MeEntryKey,
} from '@/utils/mePage';
import type { FanqieUser } from '@/types';

const ENTRY_ICONS: Record<MeEntryKey, JSX.Element> = {
  messages: <MessageOutlined />,
  history: <HistoryOutlined />,
  bookshelf: <BookOutlined />,
  downloads: <DownloadOutlined />,
  community: <CompassOutlined />,
  settings: <SettingOutlined />,
};

interface MeData {
  counts: MeCounts;
  userFailed: boolean;
}

/** 「我的」只读聚合页：只展示真实 RPC 数据，拿不到的计数显示「—」 */
export default function Me() {
  const nav = useNavigate();
  const { user: accountUser, ready: accountReady, openLogin } = useAccount();

  const [loading, setLoading] = useState(true);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState('');
  const [data, setData] = useState<MeData | null>(null);
  const [fetchedUser, setFetchedUser] = useState<FanqieUser | null>(null);
  const seqRef = useRef(0);

  const load = useCallback(async () => {
    const seq = ++seqRef.current;
    setLoading(true);
    setError('');
    const results = await Promise.allSettled([
      api.getUser(),
      api.history(),
      api.getBookshelf(),
      messageCenter(),
    ]);
    if (seq !== seqRef.current) return;

    const [userRes, historyRes, shelfRes, centerRes] = results;
    const allFailed = results.every((item) => item.status === 'rejected');
    if (allFailed) {
      const first = results.find(
        (item): item is PromiseRejectedResult => item.status === 'rejected',
      );
      setError(humanizeError(first?.reason, '加载失败，请稍后重试'));
      setLoading(false);
      return;
    }

    const historyCount =
      historyRes.status === 'fulfilled' && Array.isArray(historyRes.value)
        ? historyRes.value.length
        : null;
    const shelfCount =
      shelfRes.status === 'fulfilled' && Array.isArray(shelfRes.value)
        ? shelfRes.value.length
        : null;
    const unread =
      centerRes.status === 'fulfilled' ? resolveUnreadTotal(centerRes.value) : null;
    const userFailed = userRes.status === 'rejected';

    setData({ counts: { history: historyCount, bookshelf: shelfCount, unread }, userFailed });
    setFetchedUser(
      userRes.status === 'fulfilled' && userRes.value ? userRes.value : null,
    );
    setLoaded(true);
    setLoading(false);
  }, []);

  useEffect(() => {
    void load();
    return () => {
      seqRef.current += 1;
    };
  }, [load]);

  // 退出登录后清掉旧账号缓存，避免还显示上一次的用户
  useEffect(() => {
    if (accountReady && accountUser === null) {
      setFetchedUser(null);
      setData((prev) => (prev ? { ...prev, userFailed: false } : prev));
    }
  }, [accountReady, accountUser]);

  const displayUser = accountUser ?? fetchedUser;
  const entries = useMemo(() => buildMeEntries(data?.counts ?? {}), [data]);

  if (!loaded) {
    if (loading) {
      return (
        <div className="discover-page me-page">
          <h1 className="page-title">我的</h1>
          <InlineLoading text="正在加载账号与数据…" />
        </div>
      );
    }
    return (
      <div className="discover-page me-page">
        <h1 className="page-title">我的</h1>
        <ErrorRetry message={error || '加载失败，请稍后重试'} onRetry={() => void load()} />
      </div>
    );
  }

  const userFailed = Boolean(data?.userFailed);

  return (
    <div className="discover-page me-page">
      <div className="me-head">
        <h1 className="page-title">我的</h1>
        <button
          type="button"
          className="mp-refresh-btn me-refresh-btn"
          onClick={() => void load()}
          disabled={loading}
          aria-label="刷新"
          title="刷新"
        >
          <ReloadOutlined spin={loading} />
        </button>
      </div>

      {error && (
        <ErrorRetry compact message={error} onRetry={() => void load()} />
      )}

      <section className="me-profile" aria-label="账号信息">
        {displayUser ? (
          <div className="me-profile-row">
            <NameAvatar name={displayUser.name} src={displayUser.avatar} size={72} />
            <div className="me-profile-copy">
              <div className="me-profile-name">
                <span>{displayUser.name || '番茄用户'}</span>
                {displayUser.isVip && <span className="vip-badge">VIP</span>}
              </div>
              <p className="me-profile-meta">已登录番茄账号</p>
            </div>
            <div className="me-profile-actions">
              <button type="button" className="me-btn" onClick={() => nav('/settings')}>
                账号与设置
              </button>
            </div>
          </div>
        ) : userFailed ? (
          <div className="me-profile-row">
            <span className="me-avatar-fallback">
              <UserOutlined />
            </span>
            <div className="me-profile-copy">
              <div className="me-profile-name">账号信息暂不可用</div>
              <p className="me-profile-meta">未能获取登录状态，可重试或前往设置检查</p>
            </div>
            <div className="me-profile-actions">
              <button
                type="button"
                className="me-btn primary"
                onClick={() => void load()}
                disabled={loading}
              >
                重试
              </button>
              <button type="button" className="me-btn" onClick={() => nav('/settings')}>
                去设置
              </button>
            </div>
          </div>
        ) : (
          <div className="me-profile-row">
            <span className="me-avatar-fallback">
              <UserOutlined />
            </span>
            <div className="me-profile-copy">
              <div className="me-profile-name">未登录</div>
              <p className="me-profile-meta">登录后可同步书架、阅读进度与消息</p>
            </div>
            <div className="me-profile-actions">
              <button type="button" className="me-btn primary" onClick={openLogin}>
                登录番茄账号
              </button>
              <button type="button" className="me-btn" onClick={() => nav('/settings')}>
                设置
              </button>
            </div>
          </div>
        )}
      </section>

      <section className="me-entries" aria-label="快捷入口">
        <h2 className="me-section-title">快捷入口</h2>
        <div className="me-entry-grid">
          {entries.map((entry) => (
            <button
              key={entry.key}
              type="button"
              className="me-entry"
              onClick={() => nav(entry.to)}
            >
              <span className="me-entry-icon">{ENTRY_ICONS[entry.key]}</span>
              <span className="me-entry-copy">
                <span className="me-entry-label">{entry.label}</span>
                <span className="me-entry-desc">{entry.description}</span>
              </span>
              {entry.countText && (
                <span
                  className={`me-entry-count${entry.countText === '—' ? ' muted' : ''}`}
                >
                  {entry.countText}
                </span>
              )}
              <RightOutlined className="me-entry-arrow" />
            </button>
          ))}
        </div>
      </section>

      <section className="me-version" aria-label="版本信息">
        <span className="me-version-label">版本信息</span>
        <span className="me-version-value">{formatVersionLabel(__APP_VERSION__)}</span>
        <span className="me-version-note">{ME_VERSION_NOTE}</span>
      </section>
    </div>
  );
}
