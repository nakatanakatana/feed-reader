import type { JSX } from "@solidjs/web";
import { useQuery } from "@tanstack/solid-query";
import { createMemo, createSignal, For, Loading, Show } from "solid-js";
import { css } from "../../styled-system/css";
import { flex } from "../../styled-system/patterns";
import {
  feedInsert,
  feedTagsQueryOptions,
  getTagPicker,
  getTagsWithFeedCount,
  tagsQueryOptions,
} from "../lib/db";
import { ActionButton } from "./ui/ActionButton";
import { HorizontalScrollList } from "./ui/HorizontalScrollList";
import { TagChip } from "./ui/TagChip";

interface AddFeedFormProps {
  headerActions?: JSX.Element;
}

export function AddFeedForm(props: AddFeedFormProps) {
  const [url, setUrl] = createSignal("");
  const [selectedTagIds, setSelectedTagIds] = createSignal<string[]>([]);
  const [isPending, setIsPending] = createSignal(false);
  const [error, setError] = createSignal<Error | null>(null);

  const rawTagsQuery = useQuery(() => tagsQueryOptions);
  const feedTagsQuery = useQuery(() => feedTagsQueryOptions);

  const tagsWithFeedCount = createMemo(() => {
    if (
      rawTagsQuery.isLoading ||
      !rawTagsQuery.data ||
      feedTagsQuery.isLoading ||
      !feedTagsQuery.data
    ) {
      return [];
    }
    return getTagsWithFeedCount(rawTagsQuery.data, feedTagsQuery.data);
  });

  const tagsSorted = createMemo(() => {
    return getTagPicker(tagsWithFeedCount());
  });

  const handleSubmit = async (e: Event) => {
    e.preventDefault();
    setIsPending(true);
    setError(null);

    try {
      const tags = tagsSorted().filter((t) => selectedTagIds().includes(t.id));
      await feedInsert(url(), tags);

      setUrl("");
      setSelectedTagIds([]);
    } catch (e) {
      setError(e instanceof Error ? e : new Error("Unknown error"));
    } finally {
      setIsPending(false);
    }
  };

  const toggleTag = (id: string) => {
    if (selectedTagIds().includes(id)) {
      setSelectedTagIds(selectedTagIds().filter((t) => t !== id));
    } else {
      setSelectedTagIds([...selectedTagIds(), id]);
    }
  };

  const PlusIcon = () => (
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
      <title>Add</title>
      <line x1="12" y1="5" x2="12" y2="19" />
      <line x1="5" y1="12" x2="19" y2="12" />
    </svg>
  );

  return (
    <div class={flex({ flexDirection: "column", gap: "2", width: "full" })}>
      <form
        onSubmit={handleSubmit}
        class={flex({
          gap: { base: "2", md: "4" },
          alignItems: "flex-start",
          flexDirection: "column",
          width: "full",
          bg: "bg.surface",
          p: { base: "2", md: "4" },
          rounded: "md",
          shadow: "sm",
          border: "1px solid",
          borderColor: "border.default",
        })}
      >
        <div
          class={flex({
            gap: "2",
            width: "full",
            flexDirection: "row",
            alignItems: "center",
          })}
        >
          <input
            type="text"
            placeholder="Feed URL"
            value={url()}
            onInput={(e) => setUrl(e.currentTarget.value)}
            disabled={isPending()}
            class={css({
              border: "1px solid",
              borderColor: "border.strong",
              backgroundColor: "bg.surface",
              color: "fg.default",
              padding: "2",
              borderRadius: "md",
              flex: "1",
              minWidth: 0,
              _disabled: { opacity: 0.5 },
            })}
          />
          <ActionButton
            type="submit"
            variant="primary"
            disabled={isPending()}
            icon={<PlusIcon />}
            hideTextOnMobile
            ariaLabel="Add Feed"
          >
            {isPending() ? "Adding..." : "Add Feed"}
          </ActionButton>
          <Show when={props.headerActions}>{props.headerActions}</Show>
        </div>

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
            Tags:
          </span>
          <HorizontalScrollList>
            <Loading fallback={null}>
              <For each={tagsSorted()}>
                {(tag) => (
                  <TagChip
                    selected={selectedTagIds().includes(tag.id)}
                    onClick={() => toggleTag(tag.id)}
                  >
                    {tag.name}
                  </TagChip>
                )}
              </For>
            </Loading>
          </HorizontalScrollList>
        </div>

        {error() && (
          <p class={css({ color: "danger.fg", fontSize: "sm", width: "full" })}>
            Error: {error()?.message}
          </p>
        )}
      </form>
    </div>
  );
}
