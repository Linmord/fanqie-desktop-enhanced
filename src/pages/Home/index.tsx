import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import * as api from '@/services/api';
import InlineLoading from '@/components/InlineLoading';
import BookBadges from '@/components/BookBadges';
import AudioRankSection from './AudioRankSection';
import PlazaSection from './PlazaSection';
import type { Book, RankBoardItem, RankBoardMeta } from '@/types';
import { humanizeError } from '@/utils/toast';
import { imageSrc } from '@/utils/image';
import { isHomeRankTabBoard } from '@/utils/audioZone';
import { formatCountText } from '@/utils/searchTypes';
import {
  groupRankBoards,
  normalizeRankItem,
  rankBoardGroupKey,
  rankItemCover,
  rankItemHref,
  rankItemKind,
  rankItemTags,
  rankItemTitle,
  type RankBoardGroupKey,
} from '@/utils/v75r3';

// 每个榜的当前批次存在本地，刷新页面时原样恢复，不再重新请求
const BOARD_CACHE_KEY = 'fanqie.board.v4.';
// 上次看的榜：从书详情返回首页时不要把用户甩回「推荐榜」
const HOME_TAB_KEY = 'fanqie.home.tab';

// App 榜单里带 read_count（「xx 人在读」的原始数），转成和 App 一样的口语写法
function readCountText(n?: number): string {
  if (!n || n <= 0) return '';
  if (n >= 100000000) return `${(n / 100000000).toFixed(1).replace(/\.0$/, '')} 亿人在读`;
  if (n >= 10000) return `${(n / 10000).toFixed(1).replace(/\.0$/, '')} 万人在读`;
  return `${n} 人在读`;
}

type BoardData = { books: RankBoardItem[]; desc: string };
// 榜单集合里的两个特殊视图：听书 / 广场（各自有独立 state，不参与榜单 tab 的 active）
type HomeSpecialView = 'audio' | 'plaza';
type BoardCache = { round: number; books: RankBoardItem[]; desc: string };

function normalizeRankBooks(raw: unknown): RankBoardItem[] {
  if (!Array.isArray(raw)) return [];
  const out: RankBoardItem[] = [];
  for (const entry of raw) {
    const item = normalizeRankItem(entry);
    if (item) out.push(item);
  }
  return out;
}

function readBoardCache(id: string): BoardCache | null {
  try {
    const raw = JSON.parse(localStorage.getItem(BOARD_CACHE_KEY + id) || 'null');
    if (!raw || !Array.isArray(raw.books) || raw.books.length === 0) return null;
    const books = normalizeRankBooks(raw.books);
    if (books.length === 0) return null;
    return { round: Number(raw.round) || 0, books, desc: String(raw.desc || '') };
  } catch {
    return null;
  }
}

function writeBoardCache(id: string, round: number, books: RankBoardItem[], desc: string) {
  try {
    localStorage.setItem(
      BOARD_CACHE_KEY + id,
      JSON.stringify({ round, books: books.slice(0, 40), desc } satisfies BoardCache),
    );
  } catch {
    /* 存不下就算了，只是少了秒开 */
  }
}

function RefreshIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
      <path d="M20 12a8 8 0 1 1-2.34-5.66" strokeLinecap="round" />
      <path d="M20 4v4h-4" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export default function Home() {
  const nav = useNavigate();
  const { hash } = useLocation();
  const [boards, setBoards] = useState<RankBoardMeta[]>([]);
  const [active, setActive] = useState(() => {
    try { return localStorage.getItem(HOME_TAB_KEY) || 'recommend'; } catch { return 'recommend'; }
  });
  // 每个榜自己的第几批：切榜不动别人的批次，切回来还是原来那批
  const [rounds, setRounds] = useState<Record<string, number>>({});
  // key = 榜名@批次，同一批只拉一次
  const [store, setStore] = useState<Record<string, BoardData>>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [fadeKey, setFadeKey] = useState(0);
  // 正在拉的那几批（key 集合），既用来防重也用来驱动按钮的加载态
  const [loadingSet, setLoadingSet] = useState<Record<string, true>>({});
  // 本地缓存恢复完之前不请求，否则刷新页面会先闪一下旧数据再被新数据覆盖
  const [hydrated, setHydrated] = useState(false);
  const [boardsError, setBoardsError] = useState('');
  const [boardsRetryKey, setBoardsRetryKey] = useState(0);
  const [boardRetryTick, setBoardRetryTick] = useState(0);
  const [groupOverride, setGroupOverride] = useState<RankBoardGroupKey | null>(null);
  const [specialView, setSpecialView] = useState<HomeSpecialView | null>(null);
  const inflight = useRef<Set<string>>(new Set());
  const openSeqRef = useRef(0);

  const round = rounds[active] ?? 0;
  const key = `${active}@${round}`;
  const data = store[key];
  let previousData: BoardData | undefined;
  let previousRound = -Infinity;
  const prefix = `${active}@`;
  for (const [storeKey, value] of Object.entries(store)) {
    if (!storeKey.startsWith(prefix)) continue;
    const storeRound = Number(storeKey.slice(prefix.length));
    if (!Number.isFinite(storeRound) || storeRound === round || storeRound <= previousRound) continue;
    previousRound = storeRound;
    previousData = value;
  }
  const visibleData = data || previousData;
  const error = errors[key] || '';

  useEffect(() => {
    // 听书榜直达口播稿后会从目录页一路返回首页；此时保留 URL 上刚选过的榜，
    // 不要被 HOME_TAB_KEY 里上次缓存的榜覆盖，否则看起来像点击没生效。
    if (new URLSearchParams(window.location.search).has('fromRank')) return;
    try { localStorage.setItem(HOME_TAB_KEY, active); } catch { /* 存不了就退回默认榜 */ }
  }, [active]);

  // 旧入口 /audio、/plaza 重定向到 /#audio、/#plaza：切到榜单集合里的对应视图并定位
  useEffect(() => {
    if (hash !== '#audio' && hash !== '#plaza') return;
    const id = hash.slice(1);
    setSpecialView(id === 'audio' ? 'audio' : 'plaza');
    const scrollToAnchor = () => {
      const el = document.getElementById(id);
      if (el) el.scrollIntoView({ block: 'start', behavior: 'smooth' });
    };
    const raf = requestAnimationFrame(scrollToAnchor);
    const timer = window.setTimeout(scrollToAnchor, 240);
    return () => {
      cancelAnimationFrame(raf);
      window.clearTimeout(timer);
    };
  }, [hash, boards.length]);

  // 榜单目录 + 各榜上一次的批次，一次性从本地恢复
  useEffect(() => {
    let alive = true;
    setBoardsError('');
    setHydrated(false);
    api.rankBoards()
      .then((list) => {
        if (!alive) return;
        if (!Array.isArray(list) || list.length === 0) {
          setHydrated(true);
          return;
        }
        const restoredRounds: Record<string, number> = {};
        const restoredStore: Record<string, BoardData> = {};
        list.forEach((b) => {
          const c = readBoardCache(b.id);
          if (!c) return;
          restoredRounds[b.id] = c.round;
          restoredStore[`${b.id}@${c.round}`] = { books: c.books, desc: c.desc || b.desc };
        });
        setBoards(list);
        setRounds(restoredRounds);
        setStore(restoredStore);
        setActive((cur) => (list.some((b) => isHomeRankTabBoard(b.id) && b.id === cur) ? cur : 'recommend'));
        setHydrated(true);
      })
      .catch((e: unknown) => {
        if (!alive) return;
        // 失败不再停在无限「正在加载榜单…」，显示原因 + 点击重试
        setBoardsError(humanizeError(e, '榜单加载失败'));
        setHydrated(true);
      });
    return () => {
      alive = false;
    };
  }, [boardsRetryKey]);

  const board = boards.find((b) => b.id === active);

  useEffect(() => {
    if (!hydrated || !active || !isHomeRankTabBoard(active)) return;
    // 这一批已经有数据 / 正在拉，就什么都不做：刷新页面或切回来都不重复请求
    if (store[key] || inflight.current.has(key)) return;

    let cancelled = false;
    inflight.current.add(key);
    setLoadingSet((s) => ({ ...s, [key]: true }));
    api
      .rankBoard(active, active === 'random' || active === 'drama' || active === 'audio' ? 24 : 0)
      .then((res) => {
        if (cancelled) return;
        const desc = res.desc || board?.desc || '';
        const books = normalizeRankBooks(res.books);
        setStore((s) => ({ ...s, [key]: { books, desc } }));
        writeBoardCache(active, round, books, desc);
        setErrors((current) => {
          if (!(key in current)) return current;
          const next = { ...current };
          delete next[key];
          return next;
        });
        setFadeKey((k) => k + 1);
      })
      .catch((e: Error) => {
        if (!cancelled) setErrors((s) => ({ ...s, [key]: humanizeError(e, '加载失败') }));
      })
      .finally(() => {
        inflight.current.delete(key);
        setLoadingSet((s) => {
          const next = { ...s };
          delete next[key];
          return next;
        });
      });

    return () => {
      cancelled = true;
    };
  }, [hydrated, active, key, boardRetryTick]);

  // 听书榜/听书推荐里的书可能是纯有声版 id：不等待接口，直接用榜单带的 novelId（或原 id）进正文；
  // 有声版 id 的原小说映射由阅读页后台补。是否真人主播也由阅读页拿到音色后判断。
  const openBook = useCallback((book: Book) => {
    ++openSeqRef.current;
    if (!book.audio) {
      nav(`/book/${book.id}`);
      return;
    }
    const textId = book.novelId && book.novelId !== book.id ? book.novelId : book.id;
    nav(`/reader/${encodeURIComponent(textId)}?listen=1`);
  }, [nav]);

  // 榜单 tab：random 是换一批的兜底通道；听书数据在上方合并的「听书」区块统一呈现，不重复出 tab
  const tabs = boards.filter((b) => isHomeRankTabBoard(b.id));
  const groups = useMemo(() => groupRankBoards(tabs), [tabs]);
  const activeGroupKey = useMemo<RankBoardGroupKey>(() => {
    const found = groups.find((g) => g.boards.some((b) => b.id === active));
    return found?.key || groups[0]?.key || 'classic';
  }, [groups, active]);
  const currentGroupKey: RankBoardGroupKey =
    groupOverride && groups.some((g) => g.key === groupOverride) ? groupOverride : activeGroupKey;
  const currentGroup = groups.find((g) => g.key === currentGroupKey) || groups[0];
  const currentGroupBoards = currentGroup?.boards || [];
  const activeGroup = rankBoardGroupKey(board ?? { id: active, group: '' });

  const selectGroup = useCallback((nextKey: RankBoardGroupKey) => {
    setSpecialView(null);
    setGroupOverride(nextKey);
    const target = groups.find((g) => g.key === nextKey);
    const first = target?.boards[0];
    if (first && first.id !== active && isHomeRankTabBoard(first.id)) setActive(first.id);
  }, [groups, active]);

  const selectBoard = useCallback((id: string, groupKey: RankBoardGroupKey) => {
    setSpecialView(null);
    setGroupOverride(groupKey);
    setActive(id);
  }, []);

  const selectSpecial = useCallback((view: HomeSpecialView) => {
    setSpecialView(view);
  }, []);

  // 换一批：只把当前榜的批次加一，触发上面那个 effect 重新拉一次
  const refresh = useCallback(() => {
    setRounds((r) => ({ ...r, [active]: (r[active] ?? 0) + 1 }));
  }, [active]);

  const refreshing = !!loadingSet[key];
  const desc = visibleData?.desc || board?.desc || '';
  const isDrama = active === 'drama';
  // 短剧/漫剧榜里的是剧不是书：卡片点开是播放页，标题也不该叫「发现好书」
  const isVideoBoard = isDrama || activeGroup === 'drama' || activeGroup === 'manju';
  const heroTitle = activeGroup === 'drama' || isDrama
    ? '刷会儿短剧'
    : activeGroup === 'manju'
      ? '刷会儿漫剧'
      : activeGroup === 'audio'
        ? '听书精选'
        : activeGroup === 'short'
          ? '短篇精选'
          : '发现好书';
  // 番茄听书榜是按实时听书热度排的固定榜单，不给「换一批」
  const canRefresh = active !== 'audio_hot' && !specialView;

  return (
    <div className="rank-page">
      <header className="rank-hero">
        <div className="rank-hero-text">
          <h1 className="rank-title">{heroTitle}</h1>
          <p className="rank-sub">{desc || '\u00a0'}</p>
        </div>
        {canRefresh && (
          <button
            className={`rank-refresh${refreshing ? ' loading' : ''}`}
            onClick={refresh}
            disabled={refreshing || boards.length === 0}
            title="重新拉一次这个榜，每次都是新的一批"
          >
            <RefreshIcon />
            {refreshing ? '换着…' : '换一批'}
          </button>
        )}
      </header>

      {boards.length === 0 ? (
        !hydrated ? (
          <div className="loading">
            <InlineLoading text="正在加载榜单…" />
          </div>
        ) : (
          <div className="home-section-error" role="status">
            <span className="home-section-error-text">{boardsError || '暂时没有可用榜单'}</span>
            <button
              type="button"
              className="home-section-retry"
              onClick={() => setBoardsRetryKey((k) => k + 1)}
            >
              点击重试
            </button>
          </div>
        )
      ) : (
        <>
          {groups.length > 0 && (
            <div className="rank-groups" role="tablist" aria-label="榜单分类">
              {groups.map((g) => (
                <button
                  key={g.key}
                  type="button"
                  className={`rank-group-chip${!specialView && currentGroupKey === g.key ? ' active' : ''}`}
                  data-rank-group={g.key}
                  onClick={() => selectGroup(g.key)}
                >
                  {g.label}
                  <span className="rank-group-count">{g.boards.length}</span>
                </button>
              ))}
              <button
                type="button"
                className={`rank-group-chip${specialView === 'audio' ? ' active' : ''}`}
                data-rank-group="audio"
                onClick={() => selectSpecial('audio')}
              >
                听书
              </button>
              <button
                type="button"
                className={`rank-group-chip${specialView === 'plaza' ? ' active' : ''}`}
                data-rank-group="plaza"
                onClick={() => selectSpecial('plaza')}
              >
                广场
              </button>
            </div>
          )}

          {specialView === 'audio' ? (
            <AudioRankSection embedded />
          ) : specialView === 'plaza' ? (
            <PlazaSection embedded />
          ) : (
            <>
          <nav className="rank-tabs" aria-label="榜单列表">
            {currentGroupBoards.map((b) => (
              <button
                key={b.id}
                type="button"
                className={`rank-tab${active === b.id ? ' active' : ''}`}
                data-rank-id={b.id}
                onClick={() => selectBoard(b.id, currentGroupKey)}
              >
                {b.name}
              </button>
            ))}
          </nav>

          {error && visibleData && (
            <div className="home-refresh-error" role="alert">
              <span>刷新失败：{error}</span>
              <button type="button" onClick={refresh}>重试</button>
            </div>
          )}
          {error && !visibleData ? (
            <div className="empty-state home-board-error">
              <p>{error}</p>
              <button
                type="button"
                className="home-section-retry"
                onClick={() => setBoardRetryTick((t) => t + 1)}
              >
                点击重试
              </button>
            </div>
          ) : !visibleData ? (
            <div className="rank-grid">
              {Array.from({ length: 12 }).map((_, i) => (
                <div className="rank-item skeleton-item" key={i}>
                  <div className="skeleton-cover" />
                  <div className="skeleton-line" />
                  <div className="skeleton-line short" />
                </div>
              ))}
            </div>
          ) : visibleData.books.length === 0 ? (
            <div className="empty-state">
              <p>{isVideoBoard ? '暂时没拉到短剧或漫剧，过会儿换个再试' : '这个榜单暂时没有数据，请稍后再试'}</p>
            </div>
          ) : (
            // key 跟着批次走，换一批时整块重挂一次，触发淡入动画
            <div className="rank-grid board-fade" key={fadeKey} aria-busy={refreshing || undefined}>
              {visibleData.books.map((b, i) => {
                const kind = rankItemKind(b);
                const title = rankItemTitle(b) || '未命名';
                const cover = rankItemCover(b);
                const href = rankItemHref(b);
                const tags = rankItemTags(b);

                if (kind === 'author') {
                  const authorId = b.authorId || b.id;
                  return (
                    <article
                      key={`author:${authorId}:${i}`}
                      className="rank-item rank-item-author"
                      data-rank-kind="author"
                      title={title}
                      onClick={() => nav(`/author/${encodeURIComponent(authorId)}`)}
                    >
                      <div className="rank-cover rank-author-cover">
                        {cover ? (
                          <img
                            src={imageSrc(cover) || undefined}
                            alt={title}
                            loading="lazy"
                            onError={(e) => {
                              (e.target as HTMLImageElement).style.visibility = 'hidden';
                            }}
                          />
                        ) : (
                          <span className="rank-author-fallback" aria-hidden>
                            {(title || '作').slice(0, 1)}
                          </span>
                        )}
                        {active !== 'comic' && (
                          <span className={`rank-no${i < 3 ? ' hot' : ''}`}>{i + 1}</span>
                        )}
                      </div>
                      <h3 className="rank-name">{title}</h3>
                      {b.bookTitle && <p className="rank-meta rank-author-work">代表作《{b.bookTitle}》</p>}
                      {tags.length > 0 && (
                        <p className="rank-tags">
                          {tags.slice(0, 3).map((tag) => (
                            <span className="rank-tag" key={tag}>{tag}</span>
                          ))}
                        </p>
                      )}
                    </article>
                  );
                }

                const isVideo = kind === 'drama' || kind === 'manju';
                // 短剧/漫剧卡片显示集数 + 热度 + 评分，点开是播放页而不是书详情
                const meta = (active === 'audio_hot' ? b.rankScore : '') || (isVideo || b.drama
                  ? [
                      b.episodeCount ? `${b.episodeCount} 集` : '',
                      typeof b.playCount === 'number' && b.playCount > 0
                        ? `${formatCountText(b.playCount)}播放`
                        : (isVideo ? readCountText(b.readCount) : ''),
                      b.score ? `评分 ${b.score}` : '',
                    ].filter(Boolean).join(' · ')
                  : readCountText(b.readCount));
                const authorLine = b.author || '';
                return (
                  <article
                    key={`${kind}:${b.id || title}:${i}`}
                    className={`rank-item rank-item-${kind}`}
                    data-rank-kind={kind}
                    onClick={() => {
                      ++openSeqRef.current;
                      if (isVideo) nav(href);
                      else openBook({ ...b, title, cover });
                    }}
                    title={title}
                  >
                    <div className="rank-cover">
                      {cover ? (
                        <img
                          src={imageSrc(cover) || undefined}
                          alt={title}
                          loading="lazy"
                          onError={(e) => {
                            (e.target as HTMLImageElement).style.visibility = 'hidden';
                          }}
                        />
                      ) : (
                        <span className="rank-cover-fallback" aria-hidden>
                          {(title || '书').slice(0, 1)}
                        </span>
                      )}
                      {!isVideo && <BookBadges book={b} className="rank-badges" />}
                      {active !== 'comic' && (
                        <span className={`rank-no${i < 3 ? ' hot' : ''}`}>{i + 1}</span>
                      )}
                    </div>
                    <h3 className="rank-name">{title}</h3>
                    <p className="rank-meta">
                      {authorLine && <span className="rank-author">{authorLine}</span>}
                      {meta && (
                        <>
                          {authorLine && <i className="rank-dot" />}
                          <span>{meta}</span>
                        </>
                      )}
                    </p>
                    {isVideo && tags.length > 0 && (
                      <p className="rank-tags">
                        {tags.slice(0, 3).map((tag) => (
                          <span className="rank-tag" key={tag}>{tag}</span>
                        ))}
                      </p>
                    )}
                  </article>
                );
              })}
            </div>
          )}
            </>
          )}
        </>
      )}
    </div>
  );
}
