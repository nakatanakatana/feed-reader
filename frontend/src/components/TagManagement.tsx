import { useQuery } from "@tanstack/solid-query";
import { createMemo, createSignal, For, Loading, Show } from "solid-js";
import { css } from "../../styled-system/css";
import { flex, stack } from "../../styled-system/patterns";
import {
  feedTagsQueryOptions,
  getTagPicker,
  getTagsWithFeedCount,
  ignoreWindowsQueryOptions,
  tagDelete,
  tagIgnoreWindowsQueryOptions,
  tagInsert,
  tagsQueryOptions,
} from "../lib/db";
import { isReadOnly } from "../lib/readonly";
import { ManageIgnoreWindowsModal } from "./ManageIgnoreWindowsModal";
import { ActionButton } from "./ui/ActionButton";
import { Badge } from "./ui/Badge";
import { EmptyState } from "./ui/EmptyState";
import { LoadingState } from "./ui/LoadingState";

export const TagManagement = () => {
  const [newTagName, setNewTagName] = createSignal("");
  const [selectedTagId, setSelectedTagId] = createSignal<string | null>(null);
  const [isIgnoreWindowsModalOpen, setIsIgnoreWindowsModalOpen] =
    createSignal(false);

  const rawTagsQuery = useQuery(() => tagsQueryOptions);
  const feedTagsQuery = useQuery(() => feedTagsQueryOptions);
  const ignoreWindowsQuery = useQuery(() => ignoreWindowsQueryOptions);
  const tagIgnoreWindowsQuery = useQuery(() => tagIgnoreWindowsQueryOptions());

  const getIgnoreWindowsForTag = (tagId: string) => {
    const allWindows = ignoreWindowsQuery.data ?? [];
    if (allWindows.length === 0) return [];
    const tagLinks = (tagIgnoreWindowsQuery.data ?? []).filter(
      (tiw) => tiw.tagId === tagId,
    );
    const tagWindowIds = new Set(tagLinks.map((tiw) => tiw.ignoreWindowId));
    return allWindows.filter((w) => tagWindowIds.has(w.id));
  };

  const tagsWithFeedCount = createMemo(() => {
    return getTagsWithFeedCount(
      rawTagsQuery.data ?? [],
      feedTagsQuery.data ?? [],
    );
  });

  const tagsSorted = createMemo(() => {
    return getTagPicker(tagsWithFeedCount());
  });

  const handleCreateTag = async (e: Event) => {
    e.preventDefault();
    if (!newTagName()) return;

    try {
      await tagInsert(newTagName());
      setNewTagName("");
    } catch (err) {
      console.error("Failed to insert tag:", err);
    }
  };

  const handleDeleteTag = async (
    id: string,
    name: string,
    feedCount: bigint,
  ) => {
    if (feedCount > 0n) {
      const confirmed = confirm(
        `Delete "${name}"? It is used by ${feedCount.toString()} feed(s).`,
      );
      if (!confirmed) return;
    }

    try {
      await tagDelete(id);
    } catch (err) {
      console.error("Failed to delete tag:", err);
    }
  };

  return (
    <div class={stack({ gap: "4", height: "full", minHeight: 0 })}>
      <Show when={!isReadOnly()}>
        <div
          class={stack({
            gap: "3",
            bg: "bg.surface",
            p: "4",
            rounded: "md",
            shadow: "sm",
            border: "1px solid",
            borderColor: "border.default",
          })}
        >
          <form
            onSubmit={handleCreateTag}
            class={flex({ gap: "3", alignItems: "center", flexWrap: "wrap" })}
          >
            <input
              type="text"
              value={newTagName()}
              onInput={(e) => setNewTagName(e.currentTarget.value)}
              placeholder="New tag name"
              class={css({
                flex: "1",
                minW: "220px",
                px: "3",
                py: "2",
                border: "1px solid",
                borderColor: "border.strong",
                bg: "bg.surface",
                color: "fg.default",
                rounded: "md",
                _focusVisible: { outlineColor: "accent.solid" },
              })}
            />
            <ActionButton type="submit" variant="primary">
              Add Tag
            </ActionButton>
          </form>
        </div>
      </Show>

      <div
        class={css({
          display: "grid",
          gridTemplateColumns: "1fr auto auto",
          gap: "3",
          fontSize: "xs",
          color: "fg.subtle",
          backgroundColor: "bg.subtle",
          borderRadius: "md",
          paddingY: "2",
          textTransform: "uppercase",
          letterSpacing: "wide",
          px: "2",
        })}
      >
        <span>Tag</span>
        <span>Feeds</span>
        <Loading
          fallback={
            <span class={css({ textAlign: "right", fontWeight: "semibold" })}>
              - tags
            </span>
          }
        >
          <span class={css({ textAlign: "right", fontWeight: "semibold" })}>
            {tagsSorted().length} tags
          </span>
        </Loading>
      </div>

      <div
        class={stack({
          gap: "3",
          bg: "bg.surface",
          p: "4",
          rounded: "md",
          shadow: "sm",
          border: "1px solid",
          borderColor: "border.default",
          flex: 1,
          minHeight: 0,
        })}
      >
        <div class={stack({ gap: "2", flex: 1, minHeight: 0 })}>
          <div
            class={stack({
              gap: "2",
              flex: 1,
              minHeight: 0,
              overflowY: "auto",
              paddingRight: "1",
            })}
          >
            <Loading fallback={<LoadingState label="Loading tags..." />}>
              <Show when={tagsSorted().length > 0}>
                <For each={tagsSorted()}>
                  {(tag) => (
                    <div
                      class={css({
                        display: "grid",
                        gridTemplateColumns: "1fr auto auto",
                        gap: "3",
                        alignItems: "center",
                        px: "3",
                        py: "2",
                        border: "1px solid",
                        borderColor: "border.subtle",
                        rounded: "md",
                        _hover: { bg: "bg.subtle" },
                      })}
                    >
                      <div
                        class={flex({
                          gap: "2",
                          alignItems: "center",
                          flexWrap: "wrap",
                        })}
                      >
                        <span class={css({ fontWeight: "medium" })}>
                          {tag.name}
                        </span>
                        <For each={getIgnoreWindowsForTag(tag.id)}>
                          {(win) => (
                            <Badge title={`Ignore window: ${win.name}`}>
                              🕒 {win.name}
                            </Badge>
                          )}
                        </For>
                      </div>
                      <Badge>feed: {tag.feedCount.toString()}</Badge>
                      <Show when={!isReadOnly()}>
                        <div class={flex({ gap: "2", alignItems: "center" })}>
                          <ActionButton
                            variant="secondary"
                            size="sm"
                            onClick={() => {
                              setSelectedTagId(tag.id);
                              setIsIgnoreWindowsModalOpen(true);
                            }}
                            ariaLabel={`Manage ignore windows for ${tag.name}`}
                          >
                            Ignore Windows
                          </ActionButton>
                          <ActionButton
                            variant="danger"
                            size="sm"
                            onClick={() =>
                              handleDeleteTag(
                                tag.id,
                                tag.name,
                                tag.feedCount ? BigInt(tag.feedCount) : 0n,
                              )
                            }
                            ariaLabel={`Delete ${tag.name}`}
                          >
                            Delete
                          </ActionButton>
                        </div>
                      </Show>
                    </div>
                  )}
                </For>
              </Show>
              <Show when={tagsSorted().length === 0}>
                <EmptyState
                  title="No tags yet."
                  description="Create one to get started."
                />
              </Show>
            </Loading>
          </div>
        </div>
      </div>

      <Show when={!isReadOnly()}>
        <ManageIgnoreWindowsModal
          isOpen={isIgnoreWindowsModalOpen()}
          onClose={() => {
            setIsIgnoreWindowsModalOpen(false);
            setSelectedTagId(null);
          }}
          targetType="tag"
          tagIds={selectedTagId() ? [selectedTagId()!] : []}
        />
      </Show>
    </div>
  );
};
