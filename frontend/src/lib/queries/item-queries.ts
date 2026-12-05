import type { FeedTag } from "../feed-db";
import type { ListItem } from "../item-db";
import type { ItemRead } from "../item-read-db";
import type { Tag } from "../tag-db";

export interface MergedItem extends ListItem {
  isRead: boolean;
}

export interface TagUnreadCount {
  id: string;
  name: string;
  unreadCount: bigint;
}

const mergedItemCache = new WeakMap<ListItem, MergedItem>();

const isMergedItemEqual = (
  cached: MergedItem,
  item: ListItem,
  isRead: boolean,
): boolean => {
  if (cached.isRead !== isRead) return false;

  let itemKeyCount = 0;
  for (const key in item) {
    if (!Object.hasOwn(item, key) || key === "isRead") continue;
    itemKeyCount++;
    if (!Object.hasOwn(cached, key)) return false;
    const cachedVal = Reflect.get(cached, key);
    const itemVal = Reflect.get(item, key);
    if (cachedVal instanceof Date && itemVal instanceof Date) {
      if (cachedVal.getTime() !== itemVal.getTime()) return false;
      continue;
    }
    if (cachedVal !== itemVal) {
      return false;
    }
  }

  let cachedKeyCount = 0;
  for (const key in cached) {
    if (!Object.hasOwn(cached, key) || key === "isRead") continue;
    cachedKeyCount++;
  }
  return itemKeyCount === cachedKeyCount;
};

export const sortListItems = <T extends ListItem>(itemsList: T[]): T[] => {
  if (itemsList.length <= 1) return [...itemsList];

  return [...itemsList].sort((a, b) => {
    const timeA = a.publishedAt?.getTime() ?? Number.MAX_SAFE_INTEGER;
    const timeB = b.publishedAt?.getTime() ?? Number.MAX_SAFE_INTEGER;
    if (timeA !== timeB) return timeA - timeB;

    const createA = a.createdAt?.getTime() ?? 0;
    const createB = b.createdAt?.getTime() ?? 0;
    return createA - createB;
  });
};

export const filterItemsByTag = <T extends { feedId: string }>(
  itemsList: T[],
  feedTagsList: FeedTag[],
  tagId: string | undefined,
): T[] => {
  if (!tagId) return itemsList;

  const feedIdsWithTag = new Set<string>();
  for (const ft of feedTagsList) {
    if (ft.tagId === tagId) {
      feedIdsWithTag.add(ft.feedId);
    }
  }
  return itemsList.filter((item) => feedIdsWithTag.has(item.feedId));
};

const buildReadMap = (readsList: ItemRead[]): Map<string, boolean> => {
  const readMap = new Map<string, boolean>();
  for (const r of readsList) {
    readMap.set(r.id, r.isRead);
  }
  return readMap;
};

export const getUnreadItems = <T extends Pick<ListItem, "id" | "isRead">>(
  itemsList: T[],
  readsList: ItemRead[],
): T[] => {
  if (itemsList.length === 0) return [];
  const readMap = buildReadMap(readsList);
  const unread: T[] = [];
  for (const item of itemsList) {
    const isRead = readMap.get(item.id) ?? item.isRead;
    if (!isRead) {
      unread.push(item);
    }
  }
  return unread;
};

export const countUnreadItems = (
  itemsList: Pick<ListItem, "id" | "isRead">[],
  readsList: ItemRead[],
): number => {
  if (itemsList.length === 0) return 0;
  const readMap = buildReadMap(readsList);
  let count = 0;
  for (const item of itemsList) {
    const isRead = readMap.get(item.id) ?? item.isRead;
    if (!isRead) {
      count++;
    }
  }
  return count;
};

export const getItemsWithReadState = (
  itemsList: ListItem[],
  readsList: ItemRead[],
  feedTagsList: FeedTag[],
  options: {
    tagId?: string;
    itemId?: string;
    unreadOnly?: boolean;
    preSorted?: boolean;
  } = {},
): MergedItem[] => {
  if (itemsList.length === 0) return [];

  let candidates = options.preSorted ? itemsList : sortListItems(itemsList);

  if (options.itemId) {
    candidates = candidates.filter((item) => item.id === options.itemId);
  }

  if (options.tagId) {
    candidates = filterItemsByTag(candidates, feedTagsList, options.tagId);
  }

  const readMap = buildReadMap(readsList);
  const result: MergedItem[] = [];

  for (const item of candidates) {
    const isRead = readMap.get(item.id) ?? item.isRead;
    if (options.unreadOnly && isRead) continue;

    const cached = mergedItemCache.get(item);
    if (cached && isMergedItemEqual(cached, item, isRead)) {
      result.push(cached);
      continue;
    }
    const merged: MergedItem = { ...item, isRead };
    mergedItemCache.set(item, merged);
    result.push(merged);
  }

  return result;
};

/** Items visible in ItemList and eligible for modal prev/next navigation. */
export const filterVisibleListItems = <T extends { id: string }>(
  items: T[],
  transientRemovedIds: Record<string, boolean>,
): T[] => items.filter((item) => !transientRemovedIds[item.id]);

export const getTagUnreadCounts = (
  tagsList: Tag[],
  feedTagsList: FeedTag[],
  unreadItemsList: { feedId: string }[],
): TagUnreadCount[] => {
  const unreadCountByFeed = new Map<string, number>();
  for (const item of unreadItemsList) {
    unreadCountByFeed.set(
      item.feedId,
      (unreadCountByFeed.get(item.feedId) ?? 0) + 1,
    );
  }

  return tagsList.map((tag) => {
    const matchedFeedIds = feedTagsList
      .filter((ft) => ft.tagId === tag.id)
      .map((ft) => ft.feedId);
    let countVal = 0n;
    for (const feedId of matchedFeedIds) {
      countVal += BigInt(unreadCountByFeed.get(feedId) ?? 0);
    }
    return {
      id: tag.id,
      name: tag.name,
      unreadCount: countVal,
    };
  });
};

export const getTotalUnreadCount = (
  unreadItemsList: readonly unknown[],
): bigint => {
  return BigInt(unreadItemsList.length);
};
