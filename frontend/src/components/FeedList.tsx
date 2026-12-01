import { useMutation, useQuery } from "@tanstack/solid-query";
import {
  createEffect,
  createMemo,
  createSignal,
  For,
  Loading,
  Show,
} from "solid-js";
import { css } from "../../styled-system/css";
import { flex, stack } from "../../styled-system/patterns";
import {
  exportFeeds,
  feedDelete,
  feedIgnoreWindowsQueryOptions,
  feedsQueryOptions,
  feedTagsQueryOptions,
  getFeedList,
  getTagPicker,
  getTagsWithFeedCount,
  ignoreWindowsQueryOptions,
  isIgnoreWindowActive,
  refreshFeeds,
  suspendFeeds,
  tagIgnoreWindowsQueryOptions,
  tagsQueryOptions,
} from "../lib/db";
import { type FeedSortBy, feedStore } from "../lib/feed-store";
import { fetchingState } from "../lib/fetching-state";
import { formatDate, formatRelativeDate } from "../lib/item-utils";
import { isReadOnly } from "../lib/readonly";
import { BulkActionBar } from "./BulkActionBar";
import { ManageIgnoreWindowsModal } from "./ManageIgnoreWindowsModal";
import { ManageTagsModal } from "./ManageTagsModal";
import { ActionButton } from "./ui/ActionButton";
import { Badge } from "./ui/Badge";
import { EmptyState } from "./ui/EmptyState";
import { KebabMenu } from "./ui/KebabMenu";
import { LoadingState } from "./ui/LoadingState";

export function FeedList() {
  const refreshMutation = useMutation(() => ({
    mutationFn: refreshFeeds,
  }));
  const suspendMutation = useMutation(() => ({
    mutationFn: (params: { ids: string[]; seconds: number }) =>
      suspendFeeds(params.ids, params.seconds),
  }));
  const [selectedFeedIds, setSelectedFeedIds] = createSignal<string[]>([]);
  const [isManageModalOpen, setIsManageModalOpen] = createSignal(false);
  const [isManageIgnoreWindowsModalOpen, setIsManageIgnoreWindowsModalOpen] =
    createSignal(false);
  const [selectAllRef, setSelectAllRef] = createSignal<
    HTMLInputElement | undefined
  >(undefined);
  let tagSelectRef: HTMLSelectElement | undefined;

  const feedsQuery = useQuery(() => feedsQueryOptions);
  const tagsQuery = useQuery(() => tagsQueryOptions);
  const feedTagsQuery = useQuery(() => feedTagsQueryOptions);
  const ignoreWindowsQuery = useQuery(() => ignoreWindowsQueryOptions);
  const feedIgnoreWindowsQuery = useQuery(() =>
    feedIgnoreWindowsQueryOptions(),
  );
  const tagIgnoreWindowsQuery = useQuery(() => tagIgnoreWindowsQueryOptions());

  const getIgnoreWindowsForFeed = (
    feedId: string,
    feedTagsList?: { id: string }[],
  ) => {
    const allWindows = ignoreWindowsQuery.data ?? [];
    if (allWindows.length === 0) return [];

    const feedLinks = (feedIgnoreWindowsQuery.data ?? []).filter(
      (fiw) => fiw.feedId === feedId,
    );
    const directWindowIds = new Set(feedLinks.map((fiw) => fiw.ignoreWindowId));

    const tagIds = new Set((feedTagsList ?? []).map((t) => t.id));
    const tagLinks = (tagIgnoreWindowsQuery.data ?? []).filter((tiw) =>
      tagIds.has(tiw.tagId),
    );
    const tagWindowIds = new Set(tagLinks.map((tiw) => tiw.ignoreWindowId));

    return allWindows.filter(
      (w) => directWindowIds.has(w.id) || tagWindowIds.has(w.id),
    );
  };

  const tagsWithFeedCount = createMemo(() => {
    if (
      tagsQuery.isLoading ||
      !tagsQuery.data ||
      feedTagsQuery.isLoading ||
      !feedTagsQuery.data
    ) {
      return [];
    }
    return getTagsWithFeedCount(tagsQuery.data, feedTagsQuery.data);
  });

  const tagsSorted = createMemo(() => {
    return getTagPicker(tagsWithFeedCount());
  });

  const feedList = createMemo(() => {
    return getFeedList(feedsQuery.data ?? [], feedTagsQuery.data ?? [], {
      tagId: feedStore.state.selectedTagId,
      sortBy: feedStore.state.sortBy,
    });
  });

  // Force sync the select value to DOM because browser might reset it if options are not ready
  createEffect(
    () => {
      // Track tagsSorted so that when options are added to the DOM, we re-apply the targetValue
      tagsSorted();
      return feedStore.state.selectedTagId === null
        ? "untagged"
        : (feedStore.state.selectedTagId ?? "all");
    },
    (targetValue) => {
      if (tagSelectRef && tagSelectRef.value !== targetValue) {
        tagSelectRef.value = targetValue;
      }
    },
  );

  // Ensure selectedTagId is valid once tags load
  createEffect(
    () => {
      if (
        tagsQuery.isLoading ||
        !tagsQuery.data ||
        feedTagsQuery.isLoading ||
        !feedTagsQuery.data
      ) {
        return { tags: [], currentTagId: undefined, isReady: false };
      }
      return {
        tags: tagsSorted(),
        currentTagId: feedStore.state.selectedTagId,
        isReady: true,
      };
    },
    ({ tags, currentTagId, isReady }) => {
      if (isReady && tags.length > 0 && typeof currentTagId === "string") {
        const exists = tags.some((t) => t.id === currentTagId);
        if (!exists) {
          // Tag no longer exists, reset to all
          feedStore.setSelectedTagId(undefined);
        }
      }
    },
  );

  const allVisibleSelected = () => {
    const visibleFeeds = feedList();
    if (visibleFeeds.length === 0) return false;
    return visibleFeeds.every((f) => selectedFeedIds().includes(f.id));
  };

  const isIndeterminate = () => {
    const visibleFeeds = feedList();
    if (visibleFeeds.length === 0) return false;
    const selectedCount = visibleFeeds.filter((f) =>
      selectedFeedIds().includes(f.id),
    ).length;
    return selectedCount > 0 && selectedCount < visibleFeeds.length;
  };

  createEffect(
    () => {
      const el = selectAllRef();
      if (!el) return { el: undefined, indeterminate: false };
      return {
        el,
        indeterminate: isIndeterminate(),
      };
    },
    ({ el, indeterminate }) => {
      if (el) {
        el.indeterminate = indeterminate;
      }
    },
  );

  const toggleSelectAll = () => {
    const visibleFeeds = feedList();
    if (allVisibleSelected()) {
      // Deselect all visible
      const visibleIds = visibleFeeds.map((f) => f.id);
      setSelectedFeedIds(
        selectedFeedIds().filter((id) => !visibleIds.includes(id)),
      );
    } else {
      // Select all visible
      const currentSelected = selectedFeedIds();
      const newSelected = [...currentSelected];
      for (const f of visibleFeeds) {
        if (!newSelected.includes(f.id)) {
          newSelected.push(f.id);
        }
      }
      setSelectedFeedIds(newSelected);
    }
  };

  const [deleteError, setDeleteError] = createSignal<Error | null>(null);

  const handleDelete = async (id: string) => {
    setDeleteError(null);
    try {
      await feedDelete(id);
    } catch (e) {
      setDeleteError(
        e instanceof Error ? e : new Error("Failed to delete feed"),
      );
    }
  };

  const handleSuspend = async (ids: string[], seconds: number) => {
    try {
      await suspendMutation.mutate({ ids, seconds });
    } catch (e) {
      console.error("Failed to suspend feeds:", e);
    }
  };

  const handleRefresh = async (feedIds: string[]) => {
    try {
      await refreshMutation.mutate(feedIds);
    } catch (e) {
      console.error("Failed to refresh feeds:", e);
    }
  };

  const toggleFeedSelection = (id: string) => {
    if (selectedFeedIds().includes(id)) {
      setSelectedFeedIds(selectedFeedIds().filter((u) => u !== id));
    } else {
      setSelectedFeedIds([...selectedFeedIds(), id]);
    }
  };

  return (
    <div
      class={css({
        display: "flex",
        flexDirection: "column",
        gap: "4",
        flex: "1",
        minHeight: 0,
        width: "100%",
        minWidth: 0,
      })}
    >
      <div
        class={css({
          display: "flex",
          justifyContent: "space-between",
          alignItems: "stretch",
          flexDirection: "column",
          gap: "2",
          position: "sticky",
          top: 0,
          zIndex: 2,
          backgroundColor: "bg.canvas",
          paddingBottom: "1",
          md: {
            alignItems: "center",
            flexDirection: "row",
          },
        })}
      >
        <div
          class={css({
            display: "flex",
            gap: "2",
            alignItems: "center",
            flexWrap: "nowrap",
            justifyContent: "flex-start",
            width: "100%",
            minWidth: 0,
            md: {
              justifyContent: "flex-end",
            },
          })}
        >
          <div class={flex({ gap: "2", alignItems: "center", mr: "auto" })}>
            <Show when={!isReadOnly()}>
              <Loading
                fallback={
                  <input
                    type="checkbox"
                    id="select-all-visible"
                    aria-label="Select all visible feeds"
                    disabled={true}
                    class={css({ cursor: "not-allowed" })}
                  />
                }
              >
                <input
                  type="checkbox"
                  id="select-all-visible"
                  aria-label="Select all visible feeds"
                  checked={allVisibleSelected()}
                  ref={(el) => {
                    setSelectAllRef(el);
                  }}
                  onChange={() => toggleSelectAll()}
                  class={css({ cursor: "pointer" })}
                />
              </Loading>
            </Show>
          </div>
          <label
            for="sort-by"
            class={css({ fontSize: "sm", color: "fg.muted" })}
          >
            Sort by:
          </label>
          <select
            id="sort-by"
            aria-label="Sort by"
            value={feedStore.state.sortBy}
            onInput={(e) => {
              const val = e.currentTarget.value;
              const isFeedSortBy = (v: string): v is FeedSortBy => {
                return [
                  "title_asc",
                  "title_desc",
                  "last_fetched",
                  "next_fetch",
                ].includes(v);
              };
              if (isFeedSortBy(val)) {
                feedStore.setSortBy(val);
              }
            }}
            class={css({
              fontSize: "xs",
              px: "2",
              py: "1.5",
              rounded: "md",
              border: "1px solid",
              borderColor: "border.strong",
              bg: "bg.surface",
              color: "fg.default",
            })}
          >
            <option value="title_asc">Title (A-Z)</option>
            <option value="title_desc">Title (Z-A)</option>
            <option value="last_fetched">Last Fetched</option>
            <option value="next_fetch">Next Fetch</option>
          </select>
          <span class={css({ fontSize: "sm", color: "fg.muted", ml: "2" })}>
            Filter:
          </span>
          <select
            ref={(el) => {
              tagSelectRef = el;
            }}
            aria-label="Filter by tag"
            value={
              feedStore.state.selectedTagId === null
                ? "untagged"
                : (feedStore.state.selectedTagId ?? "all")
            }
            disabled={tagsQuery.isLoading || feedTagsQuery.isLoading}
            onInput={(e) => {
              const value = e.currentTarget.value;
              if (value === "all") {
                feedStore.setSelectedTagId(undefined);
              } else if (value === "untagged") {
                feedStore.setSelectedTagId(null);
              } else {
                feedStore.setSelectedTagId(value);
              }
            }}
            class={css({
              fontSize: "xs",
              px: "2",
              py: "1.5",
              rounded: "md",
              border: "1px solid",
              borderColor: "border.strong",
              bg: "bg.surface",
              color: "fg.default",
              minW: "10rem",
            })}
          >
            <Show when={tagsQuery.isLoading || feedTagsQuery.isLoading}>
              <option value={feedStore.state.selectedTagId ?? "all"}>
                Loading...
              </option>
            </Show>
            <option value="all">All</option>
            <option value="untagged">Untagged</option>
            <For each={tagsSorted()}>
              {(tag) => (
                <option value={tag.id}>
                  {tag.name}
                  {` (${tag.feedCount ?? 0})`}
                </option>
              )}
            </For>
          </select>
        </div>
      </div>

      <div
        class={css({
          display: "flex",
          flexDirection: "column",
          gap: "2",
          flex: "1",
          minHeight: 0,
          backgroundColor: "bg.surface",
        })}
      >
        <Show when={deleteError()}>
          <p class={css({ color: "danger.fg" })}>
            Delete Error: {deleteError()?.message}
          </p>
        </Show>
        <Loading fallback={<LoadingState label="Loading feeds..." />}>
          <Show when={feedList().length === 0}>
            <EmptyState title="No feeds found." />
          </Show>
          <div
            class={css({
              flex: "1",
              minHeight: 0,
              overflowY: "auto",
              overflowX: "hidden",
              pr: "1",
              width: "100%",
            })}
          >
            <ul class={stack({ gap: "2", width: "full" })}>
              <For each={feedList()}>
                {(feed) => (
                  <li
                    onClick={() => {
                      if (!isReadOnly()) toggleFeedSelection(feed.id);
                    }}
                    onKeyDown={(e) => {
                      if (isReadOnly()) return;
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        toggleFeedSelection(feed.id);
                      }
                    }}
                    class={flex({
                      justifyContent: "space-between",
                      alignItems: "center",
                      padding: "3",
                      border: "1px solid",
                      borderColor: "border.subtle",
                      borderRadius: "md",
                      gap: "3",
                      cursor: isReadOnly() ? "default" : "pointer",
                      _hover: { backgroundColor: "bg.subtle" },
                    })}
                  >
                    <div
                      class={flex({
                        gap: "3",
                        alignItems: "center",
                        flex: 1,
                        minWidth: 0,
                      })}
                    >
                      <Show when={!isReadOnly()}>
                        <input
                          type="checkbox"
                          checked={selectedFeedIds().includes(feed.id)}
                          onChange={(e) => {
                            e.stopPropagation();
                            toggleFeedSelection(feed.id);
                          }}
                          onClick={(e) => e.stopPropagation()}
                          class={css({ cursor: "pointer" })}
                        />
                      </Show>
                      <div class={stack({ gap: "1", flex: 1, minWidth: 0 })}>
                        <div
                          class={flex({
                            gap: "2",
                            alignItems: "center",
                            width: "full",
                          })}
                        >
                          <a
                            href={feed.link || feed.url}
                            target="_blank"
                            rel="noopener noreferrer"
                            onClick={(e) => e.stopPropagation()}
                            class={css({
                              fontWeight: "medium",
                              whiteSpace: "nowrap",
                              overflow: "hidden",
                              textOverflow: "ellipsis",
                              minWidth: 0,
                              _hover: {
                                textDecoration: "underline",
                                color: "accent.fg",
                              },
                            })}
                          >
                            {feed.title || "Untitled Feed"}
                          </a>
                          <Show
                            when={feed.unreadCount && feed.unreadCount > 0n}
                          >
                            <Badge
                              variant="primary"
                              class={css({ flexShrink: 0 })}
                            >
                              {feed.unreadCount?.toString()}
                            </Badge>
                          </Show>
                          <For each={feed.tags}>
                            {(tag) => (
                              <Badge class={css({ flexShrink: 0 })}>
                                {tag.name}
                              </Badge>
                            )}
                          </For>
                          <For
                            each={getIgnoreWindowsForFeed(feed.id, feed.tags)}
                          >
                            {(window) => (
                              <Badge
                                variant={
                                  isIgnoreWindowActive(window)
                                    ? "warning"
                                    : "neutral"
                                }
                                class={css({ flexShrink: 0 })}
                                title={
                                  isIgnoreWindowActive(window)
                                    ? `Quiet hours active: ${window.name}`
                                    : `Ignore window: ${window.name}`
                                }
                              >
                                {isIgnoreWindowActive(window)
                                  ? `💤 ${window.name}`
                                  : `🕒 ${window.name}`}
                              </Badge>
                            )}
                          </For>
                          <div class={flex({ gap: "2", alignItems: "center" })}>
                            <Show when={fetchingState.isFetching(feed.id)}>
                              <div
                                class={css({
                                  width: "4",
                                  height: "4",
                                  border: "2px solid",
                                  borderColor: "accent.border",
                                  borderTopColor: "accent.solid",
                                  borderRadius: "full",
                                  animation: "spin 1s linear infinite",
                                })}
                                title="Fetching..."
                              />
                            </Show>
                            <Show when={fetchingState.error(feed.id)}>
                              <div
                                class={css({
                                  color: "danger.fg",
                                  cursor: "help",
                                  display: "flex",
                                  alignItems: "center",
                                })}
                                title={fetchingState.error(feed.id)}
                              >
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
                                  <title>Error fetching feed</title>
                                  <circle cx="12" cy="12" r="10" />
                                  <line x1="12" y1="8" x2="12" y2="12" />
                                  <line x1="12" y1="16" x2="12.01" y2="16" />
                                </svg>
                              </div>
                            </Show>
                          </div>
                        </div>
                        <div
                          class={flex({
                            gap: "2",
                            alignItems: "center",
                            minWidth: 0,
                          })}
                        >
                          <span
                            class={css({
                              fontSize: "xs",
                              color: "fg.subtle",
                              whiteSpace: "nowrap",
                              overflow: "hidden",
                              textOverflow: "ellipsis",
                              minWidth: 0,
                            })}
                          >
                            {feed.url}
                          </span>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              navigator.clipboard.writeText(feed.url);
                              const btn = e.currentTarget;
                              const originalHTML = btn.innerHTML;
                              btn.innerHTML = `<svg xmlns="http://www.w3.org/2000/svg" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="lucide lucide-check"><polyline points="20 6 9 17 4 12"/></svg>`;
                              btn.classList.add(css({ color: "success.fg!" }));
                              setTimeout(() => {
                                btn.innerHTML = originalHTML;
                                btn.classList.remove(
                                  css({ color: "success.fg!" }),
                                );
                              }, 2000);
                            }}
                            title="Copy URL"
                            class={css({
                              color: "fg.subtle",
                              cursor: "pointer",
                              flexShrink: 0,
                              _hover: { color: "fg.muted" },
                              display: "inline-flex",
                              alignItems: "center",
                              transition: "all 0.2s",
                            })}
                          >
                            <svg
                              xmlns="http://www.w3.org/2000/svg"
                              width="12"
                              height="12"
                              viewBox="0 0 24 24"
                              fill="none"
                              stroke="currentColor"
                              stroke-width="2"
                              stroke-linecap="round"
                              stroke-linejoin="round"
                            >
                              <title>Copy URL</title>
                              <rect
                                width="14"
                                height="14"
                                x="8"
                                y="8"
                                rx="2"
                                ry="2"
                              />
                              <path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2" />
                            </svg>
                          </button>
                        </div>
                        <div
                          class={flex({
                            gap: "4",
                            alignItems: "center",
                            flexWrap: "wrap",
                          })}
                          data-testid="feed-timestamps"
                        >
                          <span
                            class={css({ fontSize: "xs", color: "fg.subtle" })}
                          >
                            Last fetched:{" "}
                            {feed.lastFetchedAt
                              ? formatDate(feed.lastFetchedAt)
                              : "Not fetched yet"}
                          </span>
                          <Show when={feed.nextFetchAt}>
                            {(nextFetchAt) => {
                              const isFuture =
                                nextFetchAt().getTime() > Date.now();
                              return (
                                <span
                                  class={css({
                                    fontSize: "xs",
                                    color: "warning.fg",
                                    fontWeight: "medium",
                                  })}
                                >
                                  Next fetch:{" "}
                                  {isFuture
                                    ? formatRelativeDate(nextFetchAt())
                                    : "Soon"}
                                </span>
                              );
                            }}
                          </Show>
                        </div>
                      </div>
                    </div>
                    <Show when={!isReadOnly()}>
                      <div
                        class={flex({
                          gap: "2",
                          alignItems: "center",
                          flexShrink: 0,
                        })}
                      >
                        <div
                          class={flex({
                            gap: "2",
                            alignItems: "center",
                            display: { base: "none", md: "flex" },
                          })}
                        >
                          <div class={css({ position: "relative" })}>
                            <select
                              aria-label="Suspend fetching"
                              onChange={(e) => {
                                e.stopPropagation();
                                const seconds = Number(e.currentTarget.value);
                                if (seconds > 0) {
                                  handleSuspend([feed.id], seconds);
                                }
                                e.currentTarget.value = "0"; // reset
                              }}
                              onClick={(e) => e.stopPropagation()}
                              class={css({
                                fontSize: "xs",
                                px: "2",
                                py: "1.5",
                                rounded: "md",
                                border: "1px solid",
                                borderColor: "border.strong",
                                bg: "bg.surface",
                                color: "fg.default",
                                cursor: "pointer",
                                _hover: { borderColor: "fg.subtle" },
                              })}
                            >
                              <option value="0">Suspend...</option>
                              <option value="86400">1 Day</option>
                              <option value="259200">3 Days</option>
                              <option value="604800">1 Week</option>
                              <option value="2592000">1 Month</option>
                            </select>
                          </div>
                          <ActionButton
                            size="sm"
                            variant="ghost"
                            onClickEvent={(e) => {
                              e.stopPropagation();
                              handleRefresh([feed.id]);
                            }}
                            disabled={fetchingState.isFetching(feed.id)}
                          >
                            {fetchingState.isFetching(feed.id)
                              ? "Fetching..."
                              : "Fetch"}
                          </ActionButton>
                          <ActionButton
                            size="sm"
                            variant="danger"
                            onClickEvent={(e) => {
                              e.stopPropagation();
                              handleDelete(feed.id);
                            }}
                          >
                            Delete
                          </ActionButton>
                        </div>
                        <div
                          class={css({
                            display: { base: "block", md: "none" },
                          })}
                        >
                          <KebabMenu
                            ariaLabel={`Actions for ${feed.title}`}
                            actions={[
                              {
                                label: fetchingState.isFetching(feed.id)
                                  ? "Fetching..."
                                  : "Fetch",
                                onClick: () => handleRefresh([feed.id]),
                              },
                              {
                                label: "Suspend 1 Day",
                                onClick: () => handleSuspend([feed.id], 86400),
                              },
                              {
                                label: "Suspend 3 Days",
                                onClick: () => handleSuspend([feed.id], 259200),
                              },
                              {
                                label: "Suspend 1 Week",
                                onClick: () => handleSuspend([feed.id], 604800),
                              },
                              {
                                label: "Suspend 1 Month",
                                onClick: () =>
                                  handleSuspend([feed.id], 2592000),
                              },
                              {
                                label: "Delete",
                                variant: "danger",
                                onClick: () => handleDelete(feed.id),
                              },
                            ]}
                          />
                        </div>
                      </div>
                    </Show>
                  </li>
                )}
              </For>
            </ul>
          </div>
        </Loading>
      </div>

      <Show when={!isReadOnly()}>
        <ManageTagsModal
          isOpen={isManageModalOpen()}
          onClose={() => {
            setIsManageModalOpen(false);
            setSelectedFeedIds([]);
          }}
          feedIds={selectedFeedIds()}
        />

        <ManageIgnoreWindowsModal
          isOpen={isManageIgnoreWindowsModalOpen()}
          onClose={() => {
            setIsManageIgnoreWindowsModalOpen(false);
            setSelectedFeedIds([]);
          }}
          targetType="feed"
          feedIds={selectedFeedIds()}
        />

        <BulkActionBar
          selectedCount={selectedFeedIds().length}
          unit="feeds"
          onClear={() => setSelectedFeedIds([])}
          onExport={async () => {
            try {
              await exportFeeds(selectedFeedIds());
            } catch (e) {
              alert(`Failed to export feeds: ${e}`);
            }
          }}
        >
          <div class={flex({ gap: "2", alignItems: "center" })}>
            <select
              aria-label="Suspend selected feeds"
              onChange={(e) => {
                const seconds = Number(e.currentTarget.value);
                if (seconds > 0) {
                  handleSuspend(selectedFeedIds(), seconds);
                  setSelectedFeedIds([]);
                }
                e.currentTarget.value = "0";
              }}
              class={css({
                fontSize: "xs",
                px: "2",
                py: "1.5",
                rounded: "md",
                border: "1px solid",
                borderColor: "border.strong",
                bg: "bg.surface",
                color: "fg.default",
                cursor: "pointer",
              })}
            >
              <option value="0">Suspend Selected...</option>
              <option value="86400">1 Day</option>
              <option value="259200">3 Days</option>
              <option value="604800">1 Week</option>
              <option value="2592000">1 Month</option>
            </select>
          </div>
          <ActionButton
            size="sm"
            variant="secondary"
            onClick={() => handleRefresh(selectedFeedIds())}
            disabled={refreshMutation.isPending}
          >
            {refreshMutation.isPending ? "Fetching..." : "Fetch Selected"}
          </ActionButton>
          <ActionButton
            size="sm"
            variant="primary"
            onClick={() => setIsManageModalOpen(true)}
          >
            Manage Tags
          </ActionButton>
          <ActionButton
            size="sm"
            variant="primary"
            onClick={() => setIsManageIgnoreWindowsModalOpen(true)}
          >
            Ignore Windows
          </ActionButton>
        </BulkActionBar>
      </Show>
    </div>
  );
}
