import { useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate, useParams } from 'react-router-dom';
import {
  CommentOutlined,
  FireOutlined,
  MessageOutlined,
  PictureOutlined,
  RightOutlined,
  SearchOutlined,
  StarOutlined,
} from '@ant-design/icons';
import CommunityCardView from '@/components/CommunityCard';
import ErrorRetry from '@/components/ErrorRetry';
import InlineLoading from '@/components/InlineLoading';
import SafeImage from '@/components/SafeImage';
import SubpageHeader from '@/components/SubpageHeader';
import {
  appendCommunityTopicFeedPage,
  communityCommentPath,
  communityForumPath,
  communityPostPath,
  hasVisibleRichHtml,
  communitySearchPath,
  communityTopicDetail,
  communityTopicFeed,
  communityTopicPath,
  DEFAULT_TOPIC_TAGS,
  formatBookMeta,
  formatCommunityCount,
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
  const navState = (location.state || {}) as {
    fromCommunity?: boolean;
    kind?: string;
    tagName?: string;
    topicType?: number;
  };
  const fromCommunity = Boolean(navState.fromCommunity);
  const topicQuery = new URLSearchParams(location.search || '');
  const hintKind = safeDecode(topicQuery.get('kind') || navState.kind || '');
  const hintTagName = safeDecode(topicQuery.get('tagName') || navState.tagName || '');
  const hintTopicType = Number(topicQuery.get('topicType') || navState.topicType || 0) || 0;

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
  const activeKind = detail?.topic?.kind || hintKind;
  const activeTagName = detail?.topic?.tagName || hintTagName;
  const activeTopicType = detail?.topic?.topicType || hintTopicType;
  const feedHint = {
    kind: activeKind || undefined,
    tagName: activeTagName || undefined,
    topicType: activeTopicType || undefined,
  };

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
    void communityTopicDetail({
      topicId,
      kind: hintKind || undefined,
      tagName: hintTagName || undefined,
      topicType: hintTopicType || undefined,
    })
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
  }, [topicId, hintKind, hintTagName, hintTopicType, tick]);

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
    void communityTopicFeed({ topicId, tagId, ...feedHint })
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
        ...feedHint,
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
    if (item.type === 'post') {
      if (!item.id) return;
      if (item.kind === 'comment') {
        nav(communityCommentPath({
          id: item.id,
          groupId: item.groupId,
          bookId: item.bookId,
          serviceId: item.serviceId,
        }), { state: { fromCommunity: true } });
        return;
      }
      nav(communityPostPath(item.id), { state: { fromCommunity: true } });
      return;
    }
    if (item.type === 'forum') {
      const forumId = item.forumId || item.id;
      if (forumId) nav(communityForumPath(forumId));
      return;
    }
    if (item.id) {
      nav(communityTopicPath(item.id), {
        state: {
          fromCommunity: true,
          kind: item.kind || undefined,
          tagName: item.tagName || undefined,
          topicType: item.topicType || undefined,
        },
      });
    }
  };

  const topic = detail?.topic || null;
  const tags = topicTags(topic);
  const rankBooks = detail?.rankBooks;
  const showRank = Boolean(rankBooks && rankBooks.show && rankBooks.books.length > 0);
  const richHtml = topic?.richContent?.html || '';
  const showRichContent = hasVisibleRichHtml(richHtml);
  const searchQuery = (topic?.title || '').trim();
  const forum = topic?.forum || null;
  const forumStats = forum ? [
    forum.viewCount > 0 ? `${formatCommunityCount(forum.viewCount)} 浏览` : '',
    forum.joinCount > 0 ? `${formatCommunityCount(forum.joinCount)} 加入` : '',
    forum.discussionCount > 0 ? `${formatCommunityCount(forum.discussionCount)} 讨论` : '',
    forum.updatedAt > 0 ? `${formatRelativeTime(forum.updatedAt)}更新` : '',
  ].filter(Boolean).join(' · ') : '';
  const discussCount = feed?.total && feed.total > 0 ? feed.total : (topic?.commentCount || 0);
  const topicStats = topic ? [
    discussCount > 0 ? `${formatCommunityCount(discussCount)} 讨论` : '',
    topic.postCount > 0 && topic.postCount !== discussCount ? `${formatCommunityCount(topic.postCount)} 帖子` : '',
  ].filter(Boolean) : [];

  return (
    <div className="mp-page pl-page cm-topic-page">
      <SubpageHeader
        title="话题详情"
        onBack={goBack}
      />

      {loading && !detail ? (
        <div className="cm-topic-skeleton" aria-label="正在加载话题详情">
          <div className="cm-skeleton-hero" />
          <div className="cm-skeleton-line" />
          <div className="cm-skeleton-line short" />
          <div className="cm-skeleton-grid">
            {[0, 1].map((index) => (
              <div className="cm-skeleton-card" key={index}>
                <div className="cm-skeleton-media" />
                <div className="cm-skeleton-line" />
                <div className="cm-skeleton-line short" />
              </div>
            ))}
          </div>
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
            <div className="cm-topic-hero-main">
              <div className="cm-topic-hero-thumb">
                {topic.cover ? (
                  <SafeImage
                    src={topic.cover}
                    alt=""
                    fallback={<span className="pl-image-fallback"><PictureOutlined /></span>}
                  />
                ) : (
                  <span className="pl-image-fallback"><PictureOutlined /></span>
                )}
              </div>
              <div className="cm-topic-hero-copy">
                <span className="cm-topic-kicker"><FireOutlined /> 话题</span>
                <h1 className="cm-topic-hero-title">{topic.title || '话题'}</h1>
                {topicStats.length > 0 && (
                  <div className="cm-topic-hero-stats">
                    <span><MessageOutlined /> {topicStats.join(' · ')}</span>
                  </div>
                )}
                {topic.tags.length > 0 && (
                  <div className="cm-tags">
                    {topic.tags.slice(0, 5).map((tag, index) => (
                      <span className="cm-tag" key={`${tag}-${index}`}>#{tag}</span>
                    ))}
                  </div>
                )}
              </div>
            </div>

            {showRichContent && (
              <div
                className="cm-rich-content"
                // 已由 buildTopicRichContent 做白名单标签清洗、属性剥离与图片占位替换
                dangerouslySetInnerHTML={{ __html: richHtml }}
              />
            )}

            {forum && (
              <button
                type="button"
                className={`pl-forum-card cm-topic-forum${forum.id ? ' clickable' : ''}`}
                disabled={!forum.id}
                onClick={() => {
                  if (!forum.id) return;
                  nav(`/circle/${encodeURIComponent(forum.id)}`, {
                    state: {
                      forum: {
                        id: forum.id,
                        name: forum.title,
                        avatar: forum.avatar,
                        description: '',
                        memberCount: forum.joinCount,
                        postCount: 0,
                        discussionCount: forum.discussionCount,
                        viewCount: forum.viewCount,
                        updatedAt: forum.updatedAt,
                        schema: '',
                      },
                    },
                  });
                }}
                aria-label={`进入${forum.title || '圈子'}`}
              >
                <span className="pl-forum-cover">
                  <SafeImage
                    src={forum.avatar || forum.cover}
                    alt=""
                    fallback={<CommentOutlined />}
                  />
                </span>
                <span className="pl-forum-copy">
                  <span className="pl-forum-kicker">相关圈子</span>
                  <strong>{forum.title || '圈子'}</strong>
                  {forumStats && <span className="pl-forum-stats">{forumStats}</span>}
                </span>
                {forum.id && (
                  <span className="pl-forum-arrow" aria-hidden>
                    <RightOutlined />
                  </span>
                )}
              </button>
            )}
          </header>

          {showRank && rankBooks && (
            <section className="cm-rank-section" aria-label="书友热读榜">
              <header className="cm-section-head">
                <h2 className="cm-section-title"><StarOutlined /> 书友热读榜</h2>
              </header>
              <div className="cm-rank-scroll">
                {rankBooks.books.slice(0, 4).map((book, index) => {
                  const clickable = !!book.id;
                  const meta = formatBookMeta(book);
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
                      {book.author && <span className="cm-rank-author">{book.author}</span>}
                      {(meta.scoreText || meta.readCountText) && (
                        <span className="cm-rank-meta">
                          {meta.scoreText && (
                            <span className="cm-book-score"><StarOutlined /> {meta.scoreText}</span>
                          )}
                          {meta.readCountText && <span>{meta.readCountText}</span>}
                        </span>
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
                {tag.totalCount > 0 && <span className="cm-filter-count">{formatCommunityCount(tag.totalCount)}</span>}
              </button>
            ))}
          </div>

          {feedLoading && !feed ? (
            <div className="cm-skeleton-grid" aria-label="正在加载话题帖子">
              {[0, 1].map((index) => (
                <div className="cm-skeleton-card" key={index}>
                  <div className="cm-skeleton-media" />
                  <div className="cm-skeleton-line" />
                  <div className="cm-skeleton-line short" />
                </div>
              ))}
            </div>
          ) : feedError && !feed ? (
            <ErrorRetry message={feedError} onRetry={() => selectTag(activeTagId, true)} />
          ) : feed && feed.items.length === 0 ? (
            <>
              {feed.related.length > 0 && (
                <section className="cm-related-section" aria-label="相关话题">
                  <header className="cm-section-head">
                    <h2 className="cm-section-title"><FireOutlined /> 相关话题</h2>
                  </header>
                  <div className="pl-feed cm-feed">
                    {feed.related.map((item, index) => (
                      <CommunityCardView
                        key={`related:${item.type}:${item.id || item.title}:${index}`}
                        item={item}
                        tone={index}
                        clickable={!!item.id}
                        onOpen={openCard}
                      />
                    ))}
                  </div>
                </section>
              )}
              <div className="empty-state mp-empty cm-topic-empty">
                <FireOutlined className="mp-empty-icon" />
                <p>{feed.kind === 'tag' ? '该标签下暂无帖子，先看看相关话题' : '暂无内容，去看看相关搜索'}</p>
                {searchQuery && (
                  <button
                    type="button"
                    className="mp-load-more"
                    onClick={() => nav(communitySearchPath(searchQuery), { state: { fromCommunity: true } })}
                  >
                    <SearchOutlined /> 搜索「{searchQuery}」
                  </button>
                )}
                <button type="button" className="cm-link-btn" onClick={() => selectTag(activeTagId, true)}>
                  刷新看看
                </button>
              </div>
            </>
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
        </>
      ) : null}
    </div>
  );
}
