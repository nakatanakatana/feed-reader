import { useQuery } from "@tanstack/solid-query";
import { useNavigate } from "@tanstack/solid-router";
import { createEffect, createMemo } from "solid-js";
import {
  feedTagsQueryOptions,
  filterItemsByTag,
  filterVisibleListItems,
  getItemsQueryOptions,
  sortListItems,
  updateItemReadStatus,
} from "../lib/db";
import { getPrefetchIds, prefetchItems } from "../lib/item-prefetch";
import { itemStore } from "../lib/item-store";
import type { DateFilterValue } from "../lib/item-utils";
import { isReadOnly } from "../lib/readonly";
import { ItemDetailModal } from "./ItemDetailModal";

interface ItemDetailRouteViewProps {
  itemId: string | undefined;
  tagId?: string;
  since?: DateFilterValue;
}

export function ItemDetailRouteView(props: ItemDetailRouteViewProps) {
  const navigate = useNavigate();

  const isEndOfList = () => props.itemId === "end-of-list";

  const itemsQuery = useQuery(() =>
    getItemsQueryOptions(itemStore.state.showRead, itemStore.state.since),
  );
  const feedTagsQuery = useQuery(() => feedTagsQueryOptions);

  const sortedItems = createMemo(() => sortListItems(itemsQuery.data ?? []));

  const taggedItems = createMemo(() =>
    filterItemsByTag(sortedItems(), feedTagsQuery.data ?? [], props.tagId),
  );

  const filteredItems = createMemo(() =>
    filterVisibleListItems(taggedItems(), itemStore.state.transientRemovedIds),
  );

  const currentIndexMemo = createMemo(() => {
    const items = filteredItems();
    if (!items || items.length === 0 || !props.itemId) return -1;
    return items.findIndex((i) => i.id === props.itemId);
  });

  createEffect(
    () => props.since,
    (since) => {
      if (since) {
        itemStore.setDateFilter(since);
      }
    },
  );

  createEffect(
    () => ({ idx: currentIndexMemo(), all: filteredItems() }),
    ({ idx, all }) => {
      if (idx >= 0 && all && all.length > 0) {
        const ids = getPrefetchIds(idx, all);
        prefetchItems(ids);
      }
    },
  );

  const getLinkProps = (targetItemId: string | undefined) => {
    if (!targetItemId) return undefined;
    const to = "/items/$itemId";
    const params = { itemId: targetItemId };
    const search = { tagId: props.tagId, since: props.since };
    return { to, params, search };
  };

  const prevItem = () => {
    const items = filteredItems();
    const index = currentIndexMemo();
    return items && index > 0 ? items[index - 1] : undefined;
  };

  const nextItem = () => {
    const items = filteredItems();
    const index = currentIndexMemo();
    return items && index >= 0 && index < items.length - 1
      ? items[index + 1]
      : undefined;
  };

  const navigateTo = (targetId: string | undefined) => {
    const linkProps = getLinkProps(targetId);
    if (linkProps) {
      navigate({
        to: "/items/$itemId",
        params: linkProps.params,
        search: linkProps.search,
        replace: true,
      });
    }
  };

  const handleNavigateNext = (markAsRead: boolean) => {
    const currentId = props.itemId;
    if (isEndOfList()) {
      if (markAsRead) {
        markItemAsRead(currentId);
      }
      return;
    }

    const next = nextItem();
    if (next) {
      navigateTo(next.id);
    } else {
      const items = filteredItems();
      const index = currentIndexMemo();
      if (items && items.length > 0 && index === items.length - 1) {
        // Transition to virtual end-of-list state
        navigateTo("end-of-list");
      }
    }

    if (markAsRead) {
      markItemAsRead(currentId);
    }
  };

  const handleNext = () => handleNavigateNext(true);

  const handleSkipNext = () => handleNavigateNext(false);

  const handlePrev = () => {
    const currentId = props.itemId;
    if (isEndOfList()) {
      const items = filteredItems();
      const lastItem =
        items && items.length > 0 ? items[items.length - 1] : undefined;
      if (lastItem) {
        navigateTo(lastItem.id);
      }
      return;
    }

    const prev = prevItem();
    if (prev) {
      navigateTo(prev.id);
    }
    markItemAsRead(currentId);
  };

  const markItemAsRead = (itemId: string | undefined) => {
    if (isReadOnly() || !itemId || itemId === "end-of-list") return;
    void updateItemReadStatus([itemId], true).catch((error) => {
      console.error("Failed to update item read status", error);
    });
  };

  const prevItemIdMemo = createMemo(() => {
    if (isEndOfList()) {
      const items = filteredItems();
      return items && items.length > 0
        ? items[items.length - 1]?.id
        : undefined;
    }
    return prevItem()?.id;
  });

  const nextItemIdMemo = createMemo(() => {
    const items = filteredItems();
    if (
      !isEndOfList() &&
      items &&
      items.length > 0 &&
      currentIndexMemo() === items.length - 1
    ) {
      return "end-of-list";
    }
    return nextItem()?.id;
  });

  return (
    <ItemDetailModal
      itemId={props.itemId}
      onClose={() => {
        navigate({
          to: "/",
          search: {
            tagId: props.tagId,
            since: props.since,
          },
          replace: true,
        });
      }}
      prevItemId={prevItemIdMemo()}
      nextItemId={nextItemIdMemo()}
      onPrev={handlePrev}
      onNext={handleNext}
      onSkipNext={handleSkipNext}
    />
  );
}
