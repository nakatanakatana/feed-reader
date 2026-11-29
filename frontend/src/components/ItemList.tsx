import type { JSX } from "@solidjs/web";
import { useQuery } from "@tanstack/solid-query";
import { useLocation, useNavigate } from "@tanstack/solid-router";
import {
  createEffect,
  createMemo,
  createSignal,
  For,
  Loading,
  onSettled,
  Show,
} from "solid-js";
import { css } from "../../styled-system/css";
import { flex, stack } from "../../styled-system/patterns";
import {
  feedTagsQueryOptions,
  getItemsQueryOptions,
  getItemsWithReadState,
  getTagUnreadCounts,
  filterVisibleListItems,
  getTotalUnreadCount,
  itemReadQueryOptions,
  tagsQueryOptions,
  updateItemReadStatus,
} from "../lib/db";
import { itemStore } from "../lib/item-store";
import { type DateFilterValue, formatUnreadCount } from "../lib/item-utils";
import { isReadOnly } from "../lib/readonly";
import { BulkActionBar } from "./BulkActionBar";
import { DateFilterSelector } from "./DateFilterSelector";
import { ItemRow } from "./ItemRow";
import { ActionButton } from "./ui/ActionButton";
import { Badge } from "./ui/Badge";
import { EmptyState } from "./ui/EmptyState";
import { HorizontalScrollList } from "./ui/HorizontalScrollList";
import { LoadingState } from "./ui/LoadingState";
import { TagChip } from "./ui/TagChip";

interface ItemListProps {
  tagId?: string;
  dateFilter?: DateFilterValue;
  fixedControls?: boolean;
  headerActions?: JSX.Element;
}

export function ItemList(props: ItemListProps) {
  const navigate = useNavigate();
  const location = useLocation();
  const [selectedItemIds, setSelectedItemIds] = createSignal<Set<string>>(
    new Set(),
  );
  const [isBulkMarking, setIsBulkMarking] = createSignal(false);
  const [showMoreActions, setShowMoreActions] = createSignal(false);
  let moreActionsRef: HTMLDivElement | undefined;

  onSettled(() => {
    const handleClickOutside = (e: MouseEvent) => {
      const target = e.target;
      if (
        moreActionsRef &&
        target instanceof Node &&
        !moreActionsRef.contains(target)
      ) {
        setShowMoreActions(false);
      }
    };
    document.addEventListener("click", handleClickOutside);
    return () => document.removeEventListener("click", handleClickOutside);
  });

  createEffect(
    () => props.dateFilter,
    (dateFilter) => {
      if (dateFilter) {
        itemStore.setDateFilter(dateFilter);
      }
    },
  );

  const itemsQuery = useQuery(() =>
    getItemsQueryOptions(itemStore.state.showRead, itemStore.state.since),
  );
  const readsQuery = useQuery(() => itemReadQueryOptions);
  const feedTagsQuery = useQuery(() => feedTagsQueryOptions);
  const tagsQuery = useQuery(() => tagsQueryOptions);

  const itemsWithReadState = createMemo(() => {
    return getItemsWithReadState(
      itemsQuery.data ?? [],
      readsQuery.data ?? [],
      feedTagsQuery.data ?? [],
      {
        tagId: props.tagId,
      },
    );
  });

  const filteredItems = createMemo(() =>
    filterVisibleListItems(
      itemsWithReadState(),
      itemStore.state.transientRemovedIds,
    ),
  );

  const handleClearReadItems = () => {
    const readItemIds = filteredItems()
      .filter((item) => item.isRead)
      .map((item) => item.id);
    itemStore.addTransientRemovedIds(readItemIds);
    setSelectedItemIds((prev) => {
      const next = new Set(prev);
      for (const id of readItemIds) {
        next.delete(id);
      }
      return next;
    });
  };

  const totalUnread = createMemo(() => {
    const unreadList = getItemsWithReadState(
      itemsQuery.data ?? [],
      readsQuery.data ?? [],
      feedTagsQuery.data ?? [],
      { unreadOnly: true },
    );
    return getTotalUnreadCount(unreadList);
  });

  const tagUnreadCounts = createMemo(() => {
    const unreadList = getItemsWithReadState(
      itemsQuery.data ?? [],
      readsQuery.data ?? [],
      feedTagsQuery.data ?? [],
      { unreadOnly: true },
    );
    return getTagUnreadCounts(
      tagsQuery.data ?? [],
      feedTagsQuery.data ?? [],
      unreadList,
    );
  });

  const handleDateFilterSelect = (value: DateFilterValue) => {
    itemStore.setDateFilter(value);
    navigate({
      // @ts-expect-error
      search: (prev) => ({
        ...prev,
        since: value === "all" ? undefined : value,
      }),
    });
  };

  const isAllSelected = () =>
    filteredItems().length > 0 &&
    selectedItemIds().size === filteredItems().length;

  const handleToggleAll = (checked: boolean) => {
    if (checked) {
      setSelectedItemIds(new Set<string>(filteredItems().map((i) => i.id)));
    } else {
      setSelectedItemIds(new Set<string>());
    }
  };

  const handleToggleItem = (itemId: string, selected: boolean) => {
    const next = new Set<string>(selectedItemIds());
    if (selected) {
      next.add(itemId);
    } else {
      next.delete(itemId);
    }
    setSelectedItemIds(next);
  };

  const handleItemClick = (itemId: string) => {
    const isItemDetailOpen = location().pathname.includes("/items/");
    navigate({
      to: "/items/$itemId",
      params: { itemId },
      search: {
        tagId: props.tagId,
        since: props.dateFilter,
      },
      replace: isItemDetailOpen,
    });
  };

  const handleTagClick = (tagId: string | undefined) => {
    navigate({
      to: ".",
      search: { tagId },
    });
  };

  const handleBulkMarkAsRead = async () => {
    const ids = Array.from(selectedItemIds());
    if (ids.length === 0) return;

    setIsBulkMarking(true);

    // Yield to the event loop immediately to ensure UI updates (like showing "Processing...")
    // are rendered before we start the heavy lifting.
    // Use setTimeout(0) instead of requestAnimationFrame to avoid hanging in background tabs.
    await new Promise((resolve) => setTimeout(resolve, 0));

    try {
      // Perform a single bulk update so that any onUpdate side effects
      // (such as server synchronization) are invoked only once.
      // We update the local store and await the completion of the side effect.
      await updateItemReadStatus(ids, true);

      // Clear the selection after the update to match the PR description's claim of visual feedback,
      // while keeping the BulkActionBar mounted during the operation.
      setSelectedItemIds(new Set<string>());
    } finally {
      setIsBulkMarking(false);
    }
  };

  const controls = (
    <div class={stack({ gap: "2", width: "full" })}>
      {/* Row 1: Tag Filters */}
      <div
        class={flex({
          gap: "2",
          alignItems: "center",
          width: "full",
          minWidth: 0,
        })}
      >
        <span
          class={css({
            fontSize: "sm",
            color: "fg.muted",
            whiteSpace: "nowrap",
          })}
        >
          Filter by Tag:
        </span>
        <HorizontalScrollList>
          <TagChip
            selected={props.tagId === undefined}
            onClick={() => handleTagClick(undefined)}
          >
            All
            <Loading fallback={null}>
              <Show when={totalUnread() > 0n}>
                <Badge
                  variant={props.tagId === undefined ? "primary" : "neutral"}
                  class={css({
                    ml: "1.5",
                    fontSize: "10px",
                    minWidth: "1.5rem",
                  })}
                >
                  {formatUnreadCount(Number(totalUnread()))}
                </Badge>
              </Show>
            </Loading>
          </TagChip>
          <Loading fallback={null}>
            <For each={tagUnreadCounts()}>
              {(tag) => (
                <TagChip
                  selected={props.tagId === tag.id}
                  onClick={() => handleTagClick(tag.id)}
                >
                  {tag.name}
                  <Show when={(tag.unreadCount ?? 0n) > 0n}>
                    <Badge
                      variant={props.tagId === tag.id ? "primary" : "neutral"}
                      class={css({
                        ml: "1.5",
                        fontSize: "10px",
                        minWidth: "1.5rem",
                      })}
                    >
                      {formatUnreadCount(Number(tag.unreadCount))}
                    </Badge>
                  </Show>
                </TagChip>
              )}
            </For>
          </Loading>
        </HorizontalScrollList>
      </div>

      {/* Row 2: Actions and other filters */}
      <div
        class={flex({
          justifyContent: "space-between",
          alignItems: "center",
          gap: "2",
          flexWrap: "nowrap",
        })}
      >
        <div
          class={flex({
            gap: "2",
            alignItems: "center",
            flexShrink: 0,
            minW: 0,
          })}
        >
          {props.headerActions}
        </div>

        <div
          class={flex({
            gap: { base: "2", md: "4" },
            alignItems: "center",
            flexShrink: 0,
          })}
        >
          {/* Desktop Actions */}
          <div
            class={flex({
              display: { base: "none", md: "flex" },
              gap: "4",
              alignItems: "center",
            })}
          >
            <Loading
              fallback={
                <ActionButton
                  size="sm"
                  variant="secondary"
                  disabled={true}
                  ariaLabel="Clear read items from current view"
                >
                  Clear Read Items
                </ActionButton>
              }
            >
              <ActionButton
                size="sm"
                variant="secondary"
                onClick={handleClearReadItems}
                disabled={!filteredItems().some((item) => item.isRead)}
                ariaLabel="Clear read items from current view"
              >
                Clear Read Items
              </ActionButton>
            </Loading>
            <DateFilterSelector
              value={itemStore.state.since}
              onSelect={handleDateFilterSelect}
            />
            <div class={flex({ gap: "2", alignItems: "center" })}>
              <input
                id="show-read-toggle"
                type="checkbox"
                checked={itemStore.state.showRead}
                onChange={(e) => itemStore.setShowRead(e.currentTarget.checked)}
                class={css({ cursor: "pointer" })}
              />
              <label
                for="show-read-toggle"
                class={css({
                  fontSize: "sm",
                  color: "fg.muted",
                  cursor: "pointer",
                  whiteSpace: "nowrap",
                })}
              >
                Show Read
              </label>
            </div>
            <Show when={!isReadOnly()}>
              <Loading
                fallback={
                  <div class={flex({ gap: "2", alignItems: "center" })}>
                    <input
                      id="select-all-checkbox"
                      type="checkbox"
                      disabled={true}
                      class={css({ cursor: "not-allowed" })}
                    />
                    <label
                      for="select-all-checkbox"
                      class={css({
                        fontSize: "sm",
                        color: "fg.muted",
                        cursor: "not-allowed",
                        whiteSpace: "nowrap",
                      })}
                    >
                      Select All
                    </label>
                  </div>
                }
              >
                <div class={flex({ gap: "2", alignItems: "center" })}>
                  <input
                    id="select-all-checkbox"
                    type="checkbox"
                    checked={isAllSelected()}
                    onChange={(e) => handleToggleAll(e.currentTarget.checked)}
                    class={css({ cursor: "pointer" })}
                  />
                  <label
                    for="select-all-checkbox"
                    class={css({
                      fontSize: "sm",
                      color: "fg.muted",
                      cursor: "pointer",
                      whiteSpace: "nowrap",
                    })}
                  >
                    Select All
                  </label>
                </div>
              </Loading>
            </Show>
          </div>

          {/* Mobile Actions */}
          <div
            class={flex({
              display: { base: "flex", md: "none" },
              gap: "2",
              alignItems: "center",
            })}
          >
            <DateFilterSelector
              value={itemStore.state.since}
              onSelect={handleDateFilterSelect}
            />
            <div
              class={css({ position: "relative" })}
              ref={(el) => {
                moreActionsRef = el;
              }}
            >
              <ActionButton
                size="sm"
                variant="secondary"
                onClick={() => setShowMoreActions(!showMoreActions())}
                ariaLabel="More actions"
                icon={
                  <svg
                    xmlns="http://www.w3.org/2000/svg"
                    width="16"
                    height="16"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    stroke-width="2"
                    stroke-linecap="round"
                    stroke-linejoin="round"
                  >
                    <title>More actions</title>
                    <circle cx="12" cy="12" r="1" />
                    <circle cx="12" cy="5" r="1" />
                    <circle cx="12" cy="19" r="1" />
                  </svg>
                }
              >
                More
              </ActionButton>
              <Show when={showMoreActions()}>
                <div
                  class={css({
                    position: "absolute",
                    top: "100%",
                    right: 0,
                    mt: "1",
                    bg: "bg.surface",
                    border: "1px solid",
                    borderColor: "border.default",
                    borderRadius: "md",
                    boxShadow: "lg",
                    zIndex: 100,
                    minW: "160px",
                    display: "flex",
                    flexDirection: "column",
                    padding: "1",
                    gap: "1",
                  })}
                >
                  <Loading
                    fallback={
                      <button
                        type="button"
                        disabled={true}
                        class={css({
                          display: "flex",
                          alignItems: "center",
                          px: "3",
                          py: "2",
                          fontSize: "sm",
                          color: "fg.secondary",
                          borderRadius: "sm",
                          textAlign: "left",
                          cursor: "not-allowed",
                          opacity: 0.5,
                        })}
                      >
                        Clear Read Items
                      </button>
                    }
                  >
                    <button
                      type="button"
                      onClick={() => {
                        handleClearReadItems();
                        setShowMoreActions(false);
                      }}
                      disabled={!filteredItems().some((item) => item.isRead)}
                      class={css({
                        display: "flex",
                        alignItems: "center",
                        px: "3",
                        py: "2",
                        fontSize: "sm",
                        color: "fg.secondary",
                        borderRadius: "sm",
                        textAlign: "left",
                        cursor: "pointer",
                        _hover: { bg: "bg.subtle" },
                        _disabled: {
                          opacity: 0.5,
                          cursor: "not-allowed",
                          _hover: { bg: "transparent" },
                        },
                      })}
                    >
                      Clear Read Items
                    </button>
                  </Loading>
                  <label
                    class={css({
                      display: "flex",
                      alignItems: "center",
                      gap: "2",
                      px: "3",
                      py: "2",
                      fontSize: "sm",
                      color: "fg.secondary",
                      borderRadius: "sm",
                      cursor: "pointer",
                      _hover: { bg: "bg.subtle" },
                    })}
                  >
                    <input
                      type="checkbox"
                      checked={itemStore.state.showRead}
                      onChange={(e) => {
                        itemStore.setShowRead(e.currentTarget.checked);
                      }}
                      class={css({ cursor: "pointer" })}
                    />
                    <span>Show Read</span>
                  </label>
                  <Show when={!isReadOnly()}>
                    <Loading
                      fallback={
                        <label
                          class={css({
                            display: "flex",
                            alignItems: "center",
                            gap: "2",
                            px: "3",
                            py: "2",
                            fontSize: "sm",
                            color: "fg.secondary",
                            borderRadius: "sm",
                            cursor: "not-allowed",
                            opacity: 0.5,
                          })}
                        >
                          <input
                            type="checkbox"
                            disabled={true}
                            class={css({ cursor: "pointer" })}
                          />
                          <span>Select All</span>
                        </label>
                      }
                    >
                      <label
                        class={css({
                          display: "flex",
                          alignItems: "center",
                          gap: "2",
                          px: "3",
                          py: "2",
                          fontSize: "sm",
                          color: "fg.secondary",
                          borderRadius: "sm",
                          cursor: "pointer",
                          _hover: { bg: "bg.subtle" },
                        })}
                      >
                        <input
                          type="checkbox"
                          checked={isAllSelected()}
                          onChange={(e) => {
                            handleToggleAll(e.currentTarget.checked);
                          }}
                          class={css({ cursor: "pointer" })}
                        />
                        <span>Select All</span>
                      </label>
                    </Loading>
                  </Show>
                </div>
              </Show>
            </div>
          </div>
        </div>
      </div>

      <Show when={!isReadOnly()}>
        <BulkActionBar
          selectedCount={selectedItemIds().size}
          onClear={() => setSelectedItemIds(new Set())}
        >
          <ActionButton
            size="sm"
            variant="primary"
            onClick={handleBulkMarkAsRead}
            disabled={isBulkMarking()}
          >
            {isBulkMarking() ? "Processing..." : "Mark as Read"}
          </ActionButton>
        </BulkActionBar>
      </Show>
    </div>
  );

  const listBody = (
    <Loading fallback={<LoadingState label="Loading items..." />}>
      <div
        class={stack({
          gap: "4",
          padding: "0",
          paddingBottom: selectedItemIds().size > 0 ? "24" : "0",
        })}
      >
        <div class={stack({ gap: "2", padding: "0" })}>
          <For each={filteredItems()}>
            {(item) => (
              <ItemRow
                item={item}
                onClick={() => handleItemClick(item.id)}
                selected={
                  isReadOnly() ? undefined : selectedItemIds().has(item.id)
                }
                onToggleSelection={
                  isReadOnly()
                    ? undefined
                    : (selected) => handleToggleItem(item.id, selected)
                }
              />
            )}
          </For>
        </div>

        <Show when={filteredItems().length === 0}>
          <EmptyState title="No items found." />
        </Show>
      </div>
    </Loading>
  );

  return (
    <div
      class={stack({
        gap: "4",
        width: "full",
        position: "relative",
        minHeight: 0,
        flex: "1",
        height: "full",
      })}
    >
      {controls}
      <Show when={props.fixedControls} fallback={listBody}>
        <div
          class={css({
            flex: "1",
            minHeight: 0,
            overflow: "auto",
            display: "flex",
            flexDirection: "column",
            backgroundColor: "bg.surface",
          })}
        >
          {listBody}
        </div>
      </Show>
    </div>
  );
}
