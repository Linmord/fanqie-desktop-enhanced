import { useEffect, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { FireOutlined, InfoCircleOutlined, ReloadOutlined } from '@ant-design/icons';
import ErrorRetry from '@/components/ErrorRetry';
import InlineLoading from '@/components/InlineLoading';
import SubpageHeader from '@/components/SubpageHeader';
import {
  communityHotSearch,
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

  return (
    <div className="mp-page pl-page cm-hotsearch-page">
      <SubpageHeader
        title="社区热搜榜"
        subtitle={result?.updateDate ? `更新于 ${result.updateDate}` : '当前仅支持浏览'}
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
        <div className="loading">
          <InlineLoading text="正在加载社区热搜榜…" />
        </div>
      ) : error && !result ? (
        <ErrorRetry message={error} onRetry={retry} />
      ) : hasList && result ? (
        <>
          <div className="cm-hotsearch-head">
            <h1 className="mp-title"><span className="mp-title-icon"><FireOutlined /></span>社区热搜榜</h1>
            {result.updateDate && <span className="cm-update-date">更新于 {result.updateDate}</span>}
          </div>
          <ol className="cm-hotsearch-list">
            {result.items.map((item, index) => (
              <li className="cm-hotsearch-item" key={`${item.rank}-${item.title}-${index}`}>
                <span className={`cm-hot-rank${item.rank > 0 && item.rank <= 3 ? ' top' : ''}`}>
                  {item.rank > 0 ? item.rank : index + 1}
                </span>
                <span className="cm-hotsearch-copy">
                  <strong className="cm-hotsearch-title">
                    {item.title}
                    {item.isOfficial && <span className="cm-official-badge">官方活动</span>}
                  </strong>
                  <span className="cm-hotsearch-meta">
                    {item.heatValue && <span>热度 {item.heatValue}</span>}
                    <span>{item.discussCount} 讨论</span>
                  </span>
                </span>
              </li>
            ))}
          </ol>
          {error && <ErrorRetry compact message={error} onRetry={retry} />}
        </>
      ) : (
        <>
          {error && <ErrorRetry compact message={error} onRetry={retry} />}
          <div className="empty-state mp-empty cm-hotsearch-empty">
            <FireOutlined className="mp-empty-icon" />
            <p>社区热搜榜接口待确认，接入真实数据后显示</p>
            {result?.message && <p className="mp-empty-hint">{result.message}</p>}
            <button type="button" className="mp-load-more" onClick={() => nav('/community')}>
              返回社区广场
            </button>
          </div>
        </>
      )}

      <div className="pl-readonly-note" role="note">
        <InfoCircleOutlined />
        <span>当前仅支持浏览，不支持点赞/评论/发帖</span>
      </div>
    </div>
  );
}
