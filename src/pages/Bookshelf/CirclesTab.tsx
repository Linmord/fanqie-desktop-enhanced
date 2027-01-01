import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { RightOutlined, UsergroupAddOutlined } from '@ant-design/icons';
import ErrorRetry from '@/components/ErrorRetry';
import InlineLoading from '@/components/InlineLoading';
import SafeImage from '@/components/SafeImage';
import * as api from '@/services/api';
import { humanizeError } from '@/utils/toast';
import {
  mergeCircleSyncPage,
  normalizeCircleSync,
  syncedCircleMeta,
} from '@/utils/circleSync';
import { circlePath } from '@/services/circlesApi';
import type { SyncedCircle } from '@/types';

const PAGE_SIZE = 20;

/** 书架「圈子」Tab：展示已同步圈子 + 「更多」展开完整列表（不占独立路由） */
export default function CirclesTab() {
  const nav = useNavigate();
  const [items, setItems] = useState<SyncedCircle[]>([]);
  const [cursor, setCursor] = useState('');
  const [hasMore, setHasMore] = useState(false);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [moreLoading, setMoreLoading] = useState(false);
  const [moreError, setMoreError] = useState('');
  const [expanded, setExpanded] = useState(false);

  const itemsRef = useRef<SyncedCircle[]>([]);
  const cursorRef = useRef('');
  const seqRef = useRef(0);

  const loadFirst = useCallback(async () => {
    const seq = ++seqRef.current;
    itemsRef.current = [];
    cursorRef.current = '';
    setItems([]);
    setCursor('');
    setHasMore(false);
    setTotal(0);
    setMoreError('');
    setMoreLoading(false);
    setLoading(true);
    setError('');
    try {
      const res = normalizeCircleSync(await api.circleSync('', PAGE_SIZE));
      if (seq !== seqRef.current) return;
      itemsRef.current = res.items;
      cursorRef.current = res.cursor;
      setItems(res.items);
      setCursor(res.cursor);
      setHasMore(res.hasMore);
      setTotal(res.total);
    } catch (err) {
      if (seq === seqRef.current) setError(humanizeError(err, '加载已同步圈子失败'));
    } finally {
      if (seq === seqRef.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadFirst();
    return () => {
      seqRef.current += 1;
    };
  }, [loadFirst]);

  const loadMore = useCallback(async () => {
    if (moreLoading || !hasMore || !cursorRef.current) return;
    const seq = seqRef.current;
    setMoreLoading(true);
    setMoreError('');
    try {
      const res = normalizeCircleSync(await api.circleSync(cursorRef.current, PAGE_SIZE));
      if (seq !== seqRef.current) return;
      const merged = mergeCircleSyncPage(itemsRef.current, cursorRef.current, res);
      itemsRef.current = merged.items;
      cursorRef.current = merged.cursor;
      setItems(merged.items);
      setCursor(merged.cursor);
      setHasMore(merged.hasMore);
      setTotal(merged.total);
    } catch (err) {
      if (seq === seqRef.current) setMoreError(humanizeError(err, '加载更多圈子失败'));
    } finally {
      if (seq === seqRef.current) setMoreLoading(false);
    }
  }, [moreLoading, hasMore]);

  if (loading) {
    return (
      <div className="shelf-circles-panel">
        <div className="shelf-circles-loading">
          <InlineLoading text="正在加载已同步圈子" />
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="shelf-circles-panel">
        <ErrorRetry message={error} onRetry={() => void loadFirst()} />
      </div>
    );
  }

  if (items.length === 0) {
    return (
      <div className="shelf-circles-panel">
        <div className="empty-state shelf-circles-empty">
          <UsergroupAddOutlined className="shelf-circles-empty-icon" />
          <p>暂未加入圈子</p>
          <p className="empty-sub">在社区广场发现的圈子会同步显示在这里</p>
        </div>
      </div>
    );
  }

  return (
    <div className="shelf-circles-panel">
      <div className="shelf-circles-head">
        <span className="shelf-circles-count">已同步 {total || items.length} 个圈子</span>
        <button
          type="button"
          className="shelf-circles-more"
          onClick={() => setExpanded((value) => !value)}
        >
          {expanded ? '收起' : '更多'}
          <RightOutlined className={`shelf-circles-more-arrow${expanded ? ' expanded' : ''}`} />
        </button>
      </div>

      {!expanded && (
        <div className="shelf-circles-strip" aria-label="已同步圈子">
          {items.map((circle) => (
            <button
              type="button"
              key={circle.id}
              className="shelf-circle-chip"
              onClick={() => nav(circlePath(circle.id))}
              title={circle.name}
            >
              <span className="shelf-circle-avatar">
                <SafeImage
                  src={circle.avatar}
                  alt=""
                  fallback={<span>{circle.name.slice(0, 1) || '圈'}</span>}
                />
              </span>
              <span className="shelf-circle-name">{circle.name}</span>
            </button>
          ))}
          <button
            type="button"
            className="shelf-circle-more-tile"
            onClick={() => setExpanded(true)}
          >
            <span className="shelf-circle-more-circle">
              <RightOutlined />
            </span>
            <span className="shelf-circle-name">更多</span>
          </button>
        </div>
      )}

      {expanded && (
        <div className="shelf-circles-full" aria-label="完整已同步圈子列表">
          <div className="shelf-circles-grid">
            {items.map((circle) => {
              const meta = syncedCircleMeta(circle);
              return (
                <button
                  type="button"
                  key={circle.id}
                  className="shelf-circle-card"
                  onClick={() => nav(circlePath(circle.id))}
                >
                  <span className="shelf-circle-card-avatar">
                    <SafeImage
                      src={circle.avatar}
                      alt=""
                      fallback={<span>{circle.name.slice(0, 1) || '圈'}</span>}
                    />
                  </span>
                  <span className="shelf-circle-card-copy">
                    <strong className="shelf-circle-card-name">{circle.name}</strong>
                    {meta && <span className="shelf-circle-card-meta">{meta}</span>}
                  </span>
                </button>
              );
            })}
          </div>
          <div className="reviews-footer">
            {moreError && <ErrorRetry compact message={moreError} onRetry={() => void loadMore()} />}
            {expanded && hasMore && (
              <button
                type="button"
                className="discover-more-btn"
                disabled={moreLoading}
                onClick={() => void loadMore()}
              >
                {moreLoading ? '加载中…' : '加载更多圈子'}
              </button>
            )}
            {!hasMore && (
              <span className="discover-end">
                已显示全部圈子{total > 0 && cursor ? ` · 共 ${total} 个` : ''}
              </span>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
