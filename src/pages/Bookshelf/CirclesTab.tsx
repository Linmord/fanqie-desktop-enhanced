import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { RightOutlined, UsergroupAddOutlined } from '@ant-design/icons';
import ErrorRetry from '@/components/ErrorRetry';
import FeedPostCard from '@/components/FeedPostCard';
import InlineLoading from '@/components/InlineLoading';
import NameAvatar from '@/components/NameAvatar';
import * as api from '@/services/api';
import {
  appendCircleFeedPage,
  circleFeed,
  type CircleFeedResult,
  type CircleSort,
} from '@/services/circlesApi';
import { communityPostPath, communityTopicPath } from '@/services/communityApi';
import { errorText } from '@/services/messagesApi';
import { humanizeError } from '@/utils/toast';
import { normalizeCircleSync } from '@/utils/circleSync';
import type { SyncedCircle } from '@/types';

const PAGE_SIZE = 20;
const SORT_OPTIONS: { value: CircleSort; label: string }[] = [
  { value: 'recommend', label: '推荐' },
  { value: 'hot', label: '最热' },
  { value: 'new', label: '最新' },
];

function circleForumId(circle: SyncedCircle): string {
  return String(circle.id || '').trim();
}

/** 书架「圈子」Tab：已同步圈子横排（可切换）+ 选中圈子真实帖子流 */
export default function CirclesTab() {
  const nav = useNavigate();
  const [circles, setCircles] = useState<SyncedCircle[]>([]);
  const [syncLoading, setSyncLoading] = useState(true);
  const [syncError, setSyncError] = useState('');
  const [syncTick, setSyncTick] = useState(0);
  const [selectedId, setSelectedId] = useState('');
  const [sort, setSort] = useState<CircleSort>('recommend');
  const [feed, setFeed] = useState<CircleFeedResult | null>(null);
  const [feedLoading, setFeedLoading] = useState(false);
  const [feedError, setFeedError] = useState('');
  const [feedTick, setFeedTick] = useState(0);
  const [moreLoading, setMoreLoading] = useState(false);
  const [moreError, setMoreError] = useState('');
  const syncSeqRef = useRef(0);
  const feedSeqRef = useRef(0);
  const moreBusyRef = useRef(false);
  const feedRef = useRef<CircleFeedResult | null>(null);
  feedRef.current = feed;

  useEffect(() => {
    let alive = true;
    const seq = ++syncSeqRef.current;
    setSyncLoading(true);
    setSyncError('');
    void api.circleSync('', 50)
      .then((raw) => {
        if (!alive || syncSeqRef.current !== seq) return;
        const res = normalizeCircleSync(raw);
        setCircles(res.items);
        setSelectedId((prev) => {
          if (prev && res.items.some((circle) => circleForumId(circle) === prev)) return prev;
          return circleForumId(res.items[0] || ({} as SyncedCircle));
        });
      })
      .catch((err) => {
        if (alive && syncSeqRef.current === seq) {
          setSyncError(humanizeError(err, '加载已同步圈子失败'));
        }
      })
      .finally(() => {
        if (alive && syncSeqRef.current === seq) setSyncLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [syncTick]);

  useEffect(() => {
    let alive = true;
    const seq = ++feedSeqRef.current;
    moreBusyRef.current = false;
    setMoreLoading(false);
    setMoreError('');
    setFeedError('');
    setFeed(null);
    if (!selectedId) {
      setFeedLoading(false);
      return () => {
        alive = false;
      };
    }
    setFeedLoading(true);
    void circleFeed({ forumId: selectedId, sort, limit: PAGE_SIZE })
      .then((res) => {
        if (!alive || feedSeqRef.current !== seq) return;
        setFeed(res);
      })
      .catch((err) => {
        if (alive && feedSeqRef.current === seq) {
          setFeedError(errorText(err, '圈子帖子加载失败'));
        }
      })
      .finally(() => {
        if (alive && feedSeqRef.current === seq) setFeedLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [selectedId, sort, feedTick]);

  const loadMore = async () => {
    const current = feedRef.current;
    if (!current || !selectedId || feedLoading || moreLoading || moreBusyRef.current) return;
    if (!current.hasMore || !current.cursor) return;
    const seq = feedSeqRef.current;
    moreBusyRef.current = true;
    setMoreLoading(true);
    setMoreError('');
    try {
      const res = await circleFeed({
        forumId: selectedId,
        sort,
        limit: PAGE_SIZE,
        cursor: current.cursor,
      });
      if (feedSeqRef.current !== seq) return;
      setFeed((prev) => (prev ? appendCircleFeedPage(prev, res) : prev));
    } catch (err) {
      if (feedSeqRef.current === seq) setMoreError(errorText(err, '加载更多失败'));
    } finally {
      if (feedSeqRef.current === seq) {
        moreBusyRef.current = false;
        setMoreLoading(false);
      }
    }
  };

  const selectCircle = (id: string) => {
    if (!id || id === selectedId) return;
    setSelectedId(id);
  };

  const changeSort = (next: CircleSort) => {
    if (next === sort) return;
    setSort(next);
  };

  const openItem = (item: CircleFeedResult['items'][number]) => {
    const kind = item.kind || item.type;
    if (kind === 'topic') {
      const topicId = item.topicId || item.id;
      if (topicId) nav(communityTopicPath(topicId), { state: { fromCircle: true } });
      return;
    }
    const postId = item.postId || item.id;
    if (!postId) return;
    nav(communityPostPath(postId), {
      state: {
        fromCircle: true,
        bookId: item.forumBookId || item.books[0]?.id || '',
      },
    });
  };

  const selectedCircle = circles.find((circle) => circleForumId(circle) === selectedId) || null;

  return (
    <div className="shelf-circles-panel">
      {syncLoading && circles.length === 0 ? (
        <div className="shelf-circles-loading">
          <InlineLoading text="正在加载圈子…" />
        </div>
      ) : syncError && circles.length === 0 ? (
        <ErrorRetry message={syncError} onRetry={() => setSyncTick((value) => value + 1)} />
      ) : circles.length === 0 ? (
        <div className="empty-state shelf-circles-empty">
          <UsergroupAddOutlined className="shelf-circles-empty-icon" />
          <p>暂未加入圈子</p>
          <button type="button" className="mp-load-more" onClick={() => nav('/circles')}>
            去圈子广场看看
          </button>
        </div>
      ) : (
        <>
          <div className="shelf-circles-strip" role="tablist" aria-label="已同步圈子">
            {circles.map((circle) => {
              const id = circleForumId(circle);
              const selected = id === selectedId;
              return (
                <button
                  key={id || circle.name}
                  type="button"
                  role="tab"
                  aria-selected={selected}
                  className={`shelf-circle-chip${selected ? ' is-selected' : ''}`}
                  onClick={() => selectCircle(id)}
                  title={circle.name || '圈子'}
                >
                  <NameAvatar name={circle.name || '圈'} src={circle.avatar} size={62} />
                  <span className="shelf-circle-name">{circle.name || '圈子'}</span>
                </button>
              );
            })}
            <button
              type="button"
              className="shelf-circle-more-tile"
              onClick={() => nav('/circles')}
              aria-label="更多圈子"
            >
              <span className="shelf-circle-more-circle">
                <RightOutlined />
              </span>
              <span className="shelf-circle-name">更多</span>
            </button>
          </div>

          <div className="circle-sort-tabs shelf-circle-sort" role="tablist" aria-label="帖子排序">
            {SORT_OPTIONS.map((option) => (
              <button
                key={option.value}
                type="button"
                role="tab"
                aria-selected={sort === option.value}
                className={`circle-sort-tab${sort === option.value ? ' active' : ''}`}
                onClick={() => changeSort(option.value)}
              >
                {option.label}
              </button>
            ))}
          </div>

          {feedLoading && !feed ? (
            <div className="loading">
              <InlineLoading text="正在加载圈子帖子…" />
            </div>
          ) : feedError && !feed ? (
            <ErrorRetry message={feedError} onRetry={() => setFeedTick((value) => value + 1)} />
          ) : feed && feed.items.length === 0 ? (
            <div className="empty-state mp-empty">
              <p>{selectedCircle?.name || '这个圈子'}里还没有内容</p>
              <button type="button" className="mp-load-more" onClick={() => setFeedTick((value) => value + 1)}>
                刷新看看
              </button>
            </div>
          ) : feed ? (
            <>
              <div className="pl-feed circle-feed">
                {feed.items.map((item, index) => {
                  const kind = item.kind || item.type;
                  const clickable = kind === 'topic'
                    ? !!(item.topicId || item.id)
                    : !!(item.postId || item.id);
                  return (
                    <FeedPostCard
                      key={`${item.kind || item.type}:${item.id || index}:${index}`}
                      item={item}
                      tone={index}
                      clickable={clickable}
                      onOpen={() => openItem(item)}
                      titleFallback="圈子动态"
                      authorFallback="圈友"
                    />
                  );
                })}
              </div>
              <div className="mp-list-footer">
                {moreError && <ErrorRetry compact message={moreError} onRetry={() => void loadMore()} />}
                {moreLoading && <InlineLoading text="正在加载更多…" inline />}
                {!moreLoading && !moreError && feed.hasMore && feed.cursor && feed.items.length > 0 && (
                  <button type="button" className="mp-load-more" onClick={() => void loadMore()}>
                    加载更多
                  </button>
                )}
                {!moreLoading && !moreError && feed.items.length > 0 && (!feed.hasMore || !feed.cursor) && (
                  <span className="mp-list-end">已经到底啦</span>
                )}
              </div>
            </>
          ) : null}
        </>
      )}
    </div>
  );
}
