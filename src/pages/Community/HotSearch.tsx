import { useEffect, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { FireOutlined, ReloadOutlined } from '@ant-design/icons';
import ErrorRetry from '@/components/ErrorRetry';
import SubpageHeader from '@/components/SubpageHeader';
import {
  communityHotSearch,
  communitySearchPath,
  formatHotSearchStats,
  type CommunityHotSearchResult,
} from '@/services/communityApi';
import { errorText } from '@/services/messagesApi';

export default function CommunityHotSearch() {
  const nav = useNavigate();
  const location = useLocation();
  const fromCommunity = Boolean(
    (location.state as { fromCommunity?: boolean } | null)?.fromCommunity,
  );
  const [result, setResult] = useState<CommunityHotSearchResult | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [tick, setTick] = useState(0);

  const goBack = () => {
    if (fromCommunity) nav(-1);
    else nav('/community');
  };
  const retry = () => setTick((value) => value + 1);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    setError('');
    void communityHotSearch()
      .then((res) => {
        if (alive) setResult(res);
      })
      .catch((err) => {
        if (alive) setError(errorText(err, '社区热搜榜加载失败'));
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [tick]);

  const hasList = Boolean(result && result.available && result.items.length > 0);
  const hasAnyStats = Boolean(result && result.items.some((item) => formatHotSearchStats(item).hasStats));

  return (
    <div className="mp-page pl-page cm-hotsearch-page">
      <SubpageHeader
        title="社区热搜榜"
        subtitle={result?.updateDate ? `更新于 ${result.updateDate}` : '看看书友都在搜什么'}
        onBack={goBack}
        extra={(
          <button
            type="button"
            className="mp-refresh-btn"
            onClick={retry}
            disabled={loading}
          >
            <ReloadOutlined spin={loading} />
            <span>刷新</span>
          </button>
        )}
      />

      {loading && !result ? (
        <div className="cm-hotsearch-skeleton" aria-label="正在加载社区热搜榜">
          {[0, 1, 2, 3, 4, 5].map((index) => (
            <div className="cm-hotsearch-skeleton-row" key={index}>
              <span className="cm-skeleton-dot" />
              <span className="cm-skeleton-bar" />
            </div>
          ))}
        </div>
      ) : error && !result ? (
        <ErrorRetry message={error} onRetry={retry} />
      ) : hasList && result ? (
        <>
          {!hasAnyStats && <p className="cm-hotsearch-source">榜单词来自番茄热搜</p>}
          <ol className="cm-hotsearch-list">
            {result.items.map((item, index) => {
              const displayRank = item.rank > 0 ? item.rank : index + 1;
              const stats = formatHotSearchStats(item);
              return (
                <li
                  className={`cm-hotsearch-item${displayRank <= 3 ? ` top top-${displayRank}` : ''}`}
                  key={`${item.rank}-${item.title}-${index}`}
                >
                  <button
                    type="button"
                    className="cm-hotsearch-row"
                    onClick={() => nav(communitySearchPath(item.title), { state: { fromCommunity: true } })}
                    aria-label={`搜索 ${item.title}`}
                  >
                    <span className={`cm-hot-rank${displayRank <= 3 ? ' top' : ''}`}>
                      {displayRank}
                    </span>
                    <span className="cm-hotsearch-copy">
                      <strong className="cm-hotsearch-title">
                        {item.title}
                        {item.isOfficial && <span className="cm-official-badge">官方活动</span>}
                        {item.isHot && <span className="cm-hot-label hot">热</span>}
                        {item.label && item.label !== '热' && <span className="cm-hot-label">{item.label}</span>}
                      </strong>
                      {stats.hasStats && (
                        <span className="cm-hotsearch-meta">
                          {stats.heatText && <span>{stats.heatText}</span>}
                          {stats.discussText && <span>{stats.discussText}</span>}
                        </span>
                      )}
                    </span>
                  </button>
                </li>
              );
            })}
          </ol>
          {error && <ErrorRetry compact message={error} onRetry={retry} />}
        </>
      ) : (
        <>
          {error && <ErrorRetry compact message={error} onRetry={retry} />}
          <div className="empty-state mp-empty cm-hotsearch-empty">
            <FireOutlined className="mp-empty-icon" />
            <p>社区热搜榜接口待确认，接入真实数据后显示</p>
            {result?.message && result.message !== '社区热搜榜接口待确认' && (
              <p className="mp-empty-hint">{result.message}</p>
            )}
            <button type="button" className="mp-load-more" onClick={() => nav('/community')}>
              返回社区广场
            </button>
          </div>
        </>
      )}
    </div>
  );
}
