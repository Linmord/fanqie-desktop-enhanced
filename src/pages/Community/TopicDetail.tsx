import { useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate, useParams } from 'react-router-dom';
import {
  CommentOutlined,
  FireOutlined,
  InfoCircleOutlined,
  MessageOutlined,
  PictureOutlined,
  RightOutlined,
  StarOutlined,
} from '@ant-design/icons';
import CommunityCardView from '@/components/CommunityCard';
import ErrorRetry from '@/components/ErrorRetry';
import InlineLoading from '@/components/InlineLoading';
import SafeImage from '@/components/SafeImage';
import SubpageHeader from '@/components/SubpageHeader';
import {
  appendCommunityTopicFeedPage,
  communityPostPath,
  communityTopicDetail,
  communityTopicFeed,
  DEFAULT_TOPIC_TAGS,
  type CommunityCard,
  type CommunityHighlightTag,
  type CommunityTopic,
  type CommunityTopicDetailResult,
  type CommunityTopicFeedResult,
} from '@/services/communityApi';
import { errorText, formatRelativeTime } from '@/services/messagesApi';

function safeDecode(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

function topicTags(topic: CommunityTopic | null): CommunityHighlightTag[] {
  if (topic && topic.highlightTags.length > 0) return topic.highlightTags;
  return DEFAULT_TOPIC_TAGS;
}

export default function CommunityTopicDetail() {
  const nav = useNavigate();
  const location = useLocation();
  const params = useParams();
  const topicId = safeDecode(params.topicId || '');
  const fromCommunity = Boolean(
    (location.state as { fromCommunity?: boolean } | null)?.fromCommunity,
  );

  const [detail, setDetail] = useState<CommunityTopicDetailResult | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [tick, setTick] = useState(0);
  const [activeTagId, setActiveTagId] = useState('1');
  const [feed, setFeed] = useState<CommunityTopicFeedResult | null>(null);
  const [feedLoading, setFeedLoading] = useState(false);
  const [feedError, setFeedError] = useState('');
  const [feedLoadingMore, setFeedLoadingMore] = useState(false);
  const [feedMoreError, setFeedMoreError] = useState('');

  const tagSeqRef = useRef(0);
  const feedRef = useRef(feed);
  feedRef.current = feed;
  const moreBusyRef = useRef(false);

  const goBack = () => {
    if (fromCommunity) nav(-1);
    else nav('/community');
  };
  const retry = () => setTick((value) => value + 1);

  useEffect(() => {
    let alive = true;
    tagSeqRef.current += 1;
    moreBusyRef.current = false;
    setLoading(true);
    setError('');
    setDetail(null);
    setFeed(null);
    setFeedLoading(false);
    setFeedError('');
    setFeedMoreError('');
    setFeedLoadingMore(false);
    if (!topicId) {
      setLoading(false);
      return () => {
        alive = false;
      };
    }
    void communityTopicDetail({ topicId })
      .then((res) => {
        if (!alive) return;
        setDetail(res);
        setFeed(res.feed);
        feedRef.current = res.feed;
        const tags = topicTags(res.topic);
        const preferred = res.feed.activeTagId
          || res.topic?.highlightTags[0]?.tagId
          || tags[0]?.tagId
          || '1';
        setActiveTagId(preferred);
      })
      .catch((err) => {
        if (alive) setError(errorText(err, '话题详情加载失败'));
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [topicId, tick]);

  // 切换子筛选：清空当前列表并重新拉取
  const selectTag = (tagId: string, force = false) => {
    if (!force && tagId === activeTagId) return;
    const seq = ++tagSeqRef.current;
    moreBusyRef.current = false;
    setFeedLoadingMore(false);
    setFeedMoreError('');
    setActiveTagId(tagId);
    setFeed(null);
    feedRef.current = null;
    setFeedError('');
    setFeedLoading(true);
    void communityTopicFeed({ topicId, tagId })
      .then((res) => {
        if (tagSeqRef.current !== seq) return;
        const nextFeed = res.activeTagId ? res : { ...res, activeTagId: tagId };
        feedRef.current = nextFeed;
        setFeed(nextFeed);
        if (nextFeed.activeTagId) setActiveTagId(nextFeed.activeTagId);
      })
      .catch((err) => {
        if (tagSeqRef.current === seq) {
          setFeedError(errorText(err, '话题帖子加载失败'));
        }
      })
      .finally(() => {
        if (tagSeqRef.current === seq) setFeedLoading(false);
      });
  };

  const loadMoreFeed = async () => {
    const current = feedRef.current;
    if (!current || !current.hasMore || feedLoading || feedLoadingMore || moreBusyRef.current) return;
    const seq = tagSeqRef.current;
    moreBusyRef.current = true;
    setFeedLoadingMore(true);
    setFeedMoreError('');
    try {
      const res = await communityTopicFeed({
        topicId,
        tagId: activeTagId,
        offset: current.cursor.offset,
        sessionId: current.cursor.sessionId || undefined,
      });
      if (tagSeqRef.current !== seq) return;
      const merged = appendCommunityTopicFeedPage(current, res);
      feedRef.current = merged;
      setFeed(merged);
    } catch (err) {
      if (tagSeqRef.current === seq) {
        setFeedMoreError(errorText(err, '加载更多失败'));
      }
    } finally {
      if (tagSeqRef.current === seq) {
        moreBusyRef.current = false;
        setFeedLoadingMore(false);
      }
    }
  };

  const openCard = (item: CommunityCard) => {
    if (item.type === 'post' && item.id) {
      nav(communityPostPath(item.id), { state: { fromCommunity: true } });
      return;
    }
    if (item.type === 'topic' && item.id) {
      nav(`/community/topic/${encodeURIComponent(item.id)}`, { state: { fromCommunity: true } });
      return;
    }
    if (item.type === 'booklist') {
      const firstBook = item.books[0];
      if (firstBook?.id) nav(`/book/${encodeURIComponent(firstBook.id)}`);
    }
  };

  const topic = detail?.topic || null;
  const tags = topicTags(topic);
  const rankBooks = detail?.rankBooks;
  const showRank = Boolean(rankBooks && rankBooks.show && rankBooks.books.length > 0);

  return (
    <div className="mp-page pl-page cm-topic-page">
      <SubpageHeader
        title={topic?.title || '话题详情'}
        subtitle="当前仅支持浏览，不支持发帖、评论或点赞"
        onBack={goBack}
      />

      {loading && !detail ? (
        <div className="loading">
          <InlineLoading text="正在加载话题详情…" />
        </div>
      ) : error && !detail ? (
        <ErrorRetry message={error} onRetry={retry} />
      ) : detail && !topic ? (
        <div className="empty-state mp-empty">
          <FireOutlined className="mp-empty-icon" />
          <p>话题不存在或已删除</p>
          <button type="button" className="mp-load-more" onClick={goBack}>返回社区广场</button>
        </div>
      ) : topic ? (
        <>
          <header className="cm-topic-hero">
            {topic.cover && (
              <div className="cm-topic-hero-cover">
                <SafeImage
                  src={topic.cover}
                  alt=""
                  fallback={<span className="pl-image-fallback"><PictureOutlined /></span>}
                />
              </div>
            )}
            <div className="cm-topic-hero-copy">
              <h1 className="cm-topic-hero-title">{topic.title || '话题'}</h1>
              {topic.content && <p className="cm-topic-hero-desc">{topic.content}</p>}
              <div className="cm-topic-hero-stats">
                <span><MessageOutlined /> {topic.commentCount} 讨论</span>
                <span><FireOutlined /> {topic.diggCount} 热度</span>
                {topic.postCount > 0 && <span>{topic.postCount} 帖子</span>}
              </div>
              {topic.tags.length > 0 && (
                <div className="cm-tags">
                  {topic.tags.slice(0, 5).map((tag, index) => (
                    <span className="cm-tag" key={`${tag}-${index}`}>#{tag}</span>
                  ))}
                </div>
              )}
              {topic.forum && (
                <button
                  type="button"
                  className={`pl-forum-card cm-topic-forum${topic.forum.id ? ' clickable' : ''}`}
                  disabled={!topic.forum.id}
                  onClick={() => {
                    if (!topic.forum?.id) return;
                    nav(`/circle/${encodeURIComponent(topic.forum.id)}`, {
                      state: {
                        forum: {
                          id: topic.forum.id,
                          name: topic.forum.title,
                          avatar: topic.forum.avatar,
                          description: '',
                          memberCount: topic.forum.joinCount,
                          postCount: 0,
                          discussionCount: topic.forum.discussionCount,
                          viewCount: topic.forum.viewCount,
                          updatedAt: topic.forum.updatedAt,
                          schema: '',
                        },
                      },
                    });
                  }}
                  aria-label={`进入${topic.forum.title || '圈子'}`}
                >
                  <span className="pl-forum-cover">
                    <SafeImage
                      src={topic.forum.avatar || topic.forum.cover}
                      alt=""
                      fallback={<CommentOutlined />}
                    />
                  </span>
                  <span className="pl-forum-copy">
                    <span className="pl-forum-kicker">话题 / 圈子</span>
                    <strong>{topic.forum.title || '圈子'}</strong>
                    <span className="pl-forum-stats">
                      {[
                        topic.forum.viewCount > 0 ? `${topic.forum.viewCount} 浏览` : '',
                        topic.forum.discussionCount > 0 ? `${topic.forum.discussionCount} 讨论` : '',
                        topic.forum.updatedAt > 0 ? `${formatRelativeTime(topic.forum.updatedAt)}更新` : '',
                      ].filter(Boolean).join(' · ') || '暂无统计'}
                    </span>
                  </span>
                  {topic.forum.id && (
                    <span className="pl-forum-arrow" aria-hidden>
                      <RightOutlined />
                    </span>
                  )}
                </button>
              )}
            </div>
          </header>

          {showRank && rankBooks && (
            <section className="cm-rank-section" aria-label="书友热读榜">
              <header className="cm-section-head">
                <h2 className="cm-section-title"><StarOutlined /> 书友热读榜</h2>
              </header>
              <div className="cm-rank-scroll">
                {rankBooks.books.slice(0, 4).map((book, index) => {
                  const clickable = !!book.id;
                  return (
                    <button
                      type="button"
                      className={`cm-rank-book${clickable ? ' clickable' : ''}`}
                      key={`${book.id || book.title}-${index}`}
                      disabled={!clickable}
                      onClick={() => {
                        if (book.id) nav(`/book/${encodeURIComponent(book.id)}`);
                      }}
                    >
                      <span className={`cm-rank-no${index < 3 ? ' top' : ''}`}>{index + 1}</span>
                      <span className="cm-rank-cover">
                        <SafeImage
                          src={book.cover}
                          alt=""
                          fallback={<span>{book.title.slice(0, 1) || '书'}</span>}
                        />
                      </span>
                      <span className="cm-rank-title">{book.title || '未命名书籍'}</span>
                      <span className="cm-rank-author">{book.author || '作者未知'}</span>
                      {book.score > 0 && (
                        <span className="cm-book-score"><StarOutlined /> {book.score.toFixed(1)}</span>
                      )}
                    </button>
                  );
                })}
              </div>
            </section>
          )}

          <div className="cm-filter-tabs" role="tablist" aria-label="帖子筛选">
            {tags.map((tag) => (
              <button
                key={tag.tagId || tag.tagName}
                type="button"
                role="tab"
                aria-selected={tag.tagId === activeTagId}
                className={`cm-filter-tab${tag.tagId === activeTagId ? ' active' : ''}`}
                onClick={() => selectTag(tag.tagId)}
              >
                {tag.tagName || `标签 ${tag.tagId}`}
                {tag.totalCount > 0 && <span className="cm-filter-count">{tag.totalCount}</span>}
              </button>
            ))}
          </div>

          {feedLoading && !feed ? (
            <div className="loading">
              <InlineLoading text="正在加载话题帖子…" />
            </div>
          ) : feedError && !feed ? (
            <ErrorRetry message={feedError} onRetry={() => selectTag(activeTagId, true)} />
          ) : feed && feed.items.length === 0 ? (
            <div className="empty-state mp-empty">
              <FireOutlined className="mp-empty-icon" />
              <p>暂无内容</p>
              <button
                type="button"
                className="mp-load-more"
                onClick={() => selectTag(activeTagId, true)}
              >
                刷新看看
              </button>
            </div>
          ) : feed ? (
            <>
              <div className="pl-feed cm-feed">
                {feed.items.map((item, index) => (
                  <CommunityCardView
                    key={`${item.type}:${item.id || item.title}:${index}`}
                    item={item}
                    tone={index}
                    clickable={!!item.id}
                    onOpen={openCard}
                  />
                ))}
              </div>
              <div className="mp-list-footer">
                {feedMoreError && (
                  <ErrorRetry compact message={feedMoreError} onRetry={() => void loadMoreFeed()} />
                )}
                {feedLoadingMore && <InlineLoading text="正在加载更多…" inline />}
                {!feedLoadingMore && !feedMoreError && feed.hasMore && feed.items.length > 0 && (
                  <button type="button" className="mp-load-more" onClick={() => void loadMoreFeed()}>
                    加载更多
                  </button>
                )}
                {!feedLoadingMore && !feedMoreError && feed.items.length > 0 && !feed.hasMore && (
                  <span className="mp-list-end">已经到底啦</span>
                )}
              </div>
            </>
          ) : null}

          <div className="pl-readonly-note" role="note">
            <InfoCircleOutlined />
            <span>当前仅支持浏览，不支持点赞/评论/发帖</span>
          </div>
        </>
      ) : null}
    </div>
  );
}
