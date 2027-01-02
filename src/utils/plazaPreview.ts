import type { BookCard, CommunityCard } from '@/services/communityApi';
import type { FeedItem } from '@/services/messagesApi';

/**
 * 把原「广场」(`/plaza`) 的 feed 条目映射为「社区广场」(`CommunityCard`) 卡片数据，
 * 让融合进发现页的广场区块直接复用社区广场的卡片版式，不重复造一套卡片样式。
 */
export function plazaItemToCommunityCard(item: FeedItem): CommunityCard {
  const rawType: string = item.type;
  const type: CommunityCard['type'] =
    rawType === 'topic' || rawType === 'booklist' || rawType === 'forum' ? (rawType as CommunityCard['type']) : 'post';
  const books: BookCard[] = (item.books || []).map((book) => ({
    id: book.id || '',
    title: book.title || '',
    author: book.author || '',
    cover: book.cover || '',
    score: 0,
    category: '',
    status: '',
    readCountText: '',
    abstract: '',
  }));
  const collectCount = 'collectCount' in item && typeof item.collectCount === 'number' ? item.collectCount : 0;
  const forumTitle = 'forumTitle' in item && typeof item.forumTitle === 'string' ? item.forumTitle : '';
  const authorId = ('authorId' in item && typeof item.authorId === 'string' && item.authorId)
    || ('userId' in item && typeof item.userId === 'string' && item.userId)
    || '';
  return {
    type,
    id: item.id || '',
    postType: '',
    title: item.title || '',
    text: item.text || '',
    authorName: item.authorName || '',
    authorAvatar: item.authorAvatar || '',
    authorId,
    userId: authorId,
    cover: item.cover || '',
    images: Array.isArray(item.images) ? item.images : [],
    replyCount: item.replyCount || 0,
    diggCount: item.diggCount || 0,
    collectCount,
    postCount: 0,
    discussCount: 0,
    time: item.createTime || 0,
    tags: [],
    books,
    forumId: item.forumId || '',
    forumTitle,
    schema: item.schema || '',
    url: '',
    kind: type,
    topicType: 0,
    tagName: '',
    groupId: '',
    serviceId: 0,
    bookId: '',
  };
}
