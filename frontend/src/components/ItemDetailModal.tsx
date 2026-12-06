import type { JSX } from "@solidjs/web";
import { useMutation, useQuery, useQueryClient } from "@tanstack/solid-query";
import {
  createEffect,
  createMemo,
  createSignal,
  For,
  onCleanup,
  Show,
} from "solid-js";
import { css } from "../../styled-system/css";
import { flex } from "../../styled-system/patterns";
import { itemBlockRuleInsert } from "../lib/block-db";
import { itemReadQueryOptions, urlParsingRulesQueryOptions } from "../lib/db";
import { getItem, type Item } from "../lib/item-db";
import { ITEM_STALE_TIME } from "../lib/item-query-constants";
import { updateItemReadStatus } from "../lib/item-read-db";
import {
  extractHostname,
  formatDate,
  normalizeCategories,
} from "../lib/item-utils";
import { isReadOnly } from "../lib/readonly";
import { ToastViewport, useToast, toast } from "../lib/toast";
import { URLParser } from "../lib/url-parser";
import { useSwipe } from "../lib/use-swipe";
import { getSafeEmbedUrl, ItemEmbedPlayer } from "./ItemEmbedPlayer";
import { MarkdownRenderer } from "./MarkdownRenderer";
import { ActionButton } from "./ui/ActionButton";
import {
  FeedIcon,
  GlobeIcon,
  PublishedIcon,
  ReceivedIcon,
  TagIcon,
  UserIcon,
} from "./ui/Icons";
import { KebabMenu } from "./ui/KebabMenu";
import { Modal } from "./ui/Modal";

interface ItemDetailModalProps {
  itemId: string | undefined;
  onClose: () => void;
  prevItemId?: string;
  nextItemId?: string;
  onPrev?: () => void;
  onNext?: () => void;
  onSkipNext?: () => void;
  footerExtras?: JSX.Element;
}

type BlockRuleInput = {
  ruleType: string;
  value: string;
  domain?: string;
};

type BlockRuleMutationRequest = {
  rules: BlockRuleInput[];
};

function formatBlockRuleSuccessMessage(req: BlockRuleMutationRequest) {
  const rule = req.rules[0];
  if (!rule) return "Block rule added successfully";

  switch (rule.ruleType) {
    case "domain":
      return `Blocked domain: ${rule.value}`;
    case "user_domain":
      return `Blocked user @ domain: ${rule.value}@${rule.domain ?? ""}`;
    case "user":
      return `Blocked user: ${rule.value}`;
    default:
      return "Block rule added successfully";
  }
}

function extractTextContent(node: Node): string[] {
  const parts: string[] = [];
  for (const child of Array.from(node.childNodes)) {
    if (
      child.nodeType === Node.TEXT_NODE ||
      child.nodeType === Node.CDATA_SECTION_NODE
    ) {
      const val = child.textContent?.trim();
      if (val) {
        parts.push(val);
      }
    } else if (child.nodeType === Node.ELEMENT_NODE) {
      parts.push(...extractTextContent(child));
    }
  }
  return parts;
}

function formatAuthorText(author: string): string {
  const trimmedAuthor = author.trim();
  if (!trimmedAuthor.includes("<") || !trimmedAuthor.includes(">")) {
    return trimmedAuthor.replace(/\s+/g, " ");
  }

  const parser = new DOMParser();
  const parsedDoc = parser.parseFromString(
    `<author>${trimmedAuthor}</author>`,
    "application/xml",
  );

  if (parsedDoc.querySelector("parsererror")) {
    return trimmedAuthor.replace(/\s+/g, " ");
  }

  const root = parsedDoc.documentElement;
  const parts = extractTextContent(root);
  return parts.join(" ").replace(/\s+/g, " ").trim();
}

export function ItemDetailModal(props: ItemDetailModalProps) {
  let modalRef: HTMLDialogElement | undefined;
  let swipeContainerRef: HTMLDivElement | undefined;
  const queryClient = useQueryClient();
  const [announcement, setAnnouncement] = createSignal("");
  let announcementTimeout: ReturnType<typeof setTimeout> | undefined;
  const [isSkipping, setIsSkipping] = createSignal(false);
  let skipTimeoutId: ReturnType<typeof setTimeout> | undefined;
  let skipRecoveryTimeoutId: ReturnType<typeof setTimeout> | undefined;
  let touchStartY = 0;
  let touchThresholdY = 0;
  let disposed = false;

  onCleanup(() => {
    disposed = true;
    if (announcementTimeout !== undefined) clearTimeout(announcementTimeout);
    if (skipTimeoutId !== undefined) clearTimeout(skipTimeoutId);
    if (skipRecoveryTimeoutId !== undefined)
      clearTimeout(skipRecoveryTimeoutId);
  });

  const { x, y, isSwiping, handlers } = useSwipe({
    onSwipeLeft: () => {
      if (props.onNext && props.nextItemId && props.itemId !== "end-of-list") {
        props.onNext();
      }
    },
    onSwipeRight: () => {
      if (props.onPrev && props.prevItemId) {
        props.onPrev();
      }
    },
    onSwipeUp: () => {
      if (
        props.onSkipNext &&
        props.nextItemId &&
        props.itemId !== "end-of-list"
      ) {
        // Only allow swipe-up if it started in the bottom 30% of the container
        if (swipeContainerRef) {
          const rect = swipeContainerRef.getBoundingClientRect();
          const thresholdY = rect.top + rect.height * 0.7;
          if (touchStartY < thresholdY) {
            return;
          }
        }
        handleSkip();
      }
    },
    isAtBottomBoundary: () => {
      const container = swipeContainerRef;
      if (!container) return true;

      const isAtBottom =
        Math.abs(
          container.scrollHeight - container.scrollTop - container.clientHeight,
        ) < 5;

      if (isAtBottom) return true;

      // Also allow skip mid-article if touch started in the bottom 10%
      if (touchStartY >= touchThresholdY) {
        return true;
      }

      return false;
    },
    isAtTopBoundary: () => {
      const container = swipeContainerRef;
      if (!container) return true;
      return container.scrollTop < 5;
    },
    threshold: 100, // Use a higher threshold than the hook default (50px) to reduce accidental swipes
    disabled: () => props.itemId === "end-of-list",
    onTouchStart: (e) => {
      const isSwipeDisabled = props.itemId === "end-of-list";
      if (!isSwipeDisabled && e.touches && e.touches.length === 1) {
        touchStartY = e.touches[0].clientY;
        if (swipeContainerRef) {
          const rect = swipeContainerRef.getBoundingClientRect();
          touchThresholdY = rect.top + rect.height * 0.9; // 10% from bottom
        }
      }
    },
  });

  // Determine if we can navigate
  const canSwipeLeft = () =>
    !!(props.onNext && props.nextItemId && props.itemId !== "end-of-list");
  const canSwipeRight = () => !!(props.onPrev && props.prevItemId);
  const canSwipeUp = () =>
    !!(props.onSkipNext && props.nextItemId && props.itemId !== "end-of-list");

  // Apply a "bounce" effect at boundaries (resist dragging)
  const displayX = () => {
    const rawX = x();
    if (rawX > 0 && !canSwipeRight()) return rawX ** 0.7;
    if (rawX < 0 && !canSwipeLeft()) return -(Math.abs(rawX) ** 0.7);
    return rawX;
  };

  const displayY = () => {
    const rawY = y();
    if (rawY < 0 && !canSwipeUp()) return -(Math.abs(rawY) ** 0.7);
    // We don't have swipe down action, so apply resistance for all positive Y
    if (rawY > 0) return rawY ** 0.7;
    return rawY;
  };

  const handleSkip = (animate = true) => {
    if (!props.onSkipNext || isSkipping()) return;

    if (animate) {
      setIsSkipping(true);
      if (skipTimeoutId !== undefined) clearTimeout(skipTimeoutId);
      if (skipRecoveryTimeoutId !== undefined)
        clearTimeout(skipRecoveryTimeoutId);

      // Wait for animation to finish before calling onSkipNext
      skipTimeoutId = setTimeout(() => {
        if (disposed) return;

        // Set a safety recovery timer in case navigation is blocked or no-ops.
        // Schedule it BEFORE calling onSkipNext so it can be cleared if onSkipNext causes an unmount/route change.
        if (skipRecoveryTimeoutId !== undefined)
          clearTimeout(skipRecoveryTimeoutId);
        skipRecoveryTimeoutId = setTimeout(() => {
          if (!disposed) {
            setIsSkipping(false);
          }
          skipRecoveryTimeoutId = undefined;
        }, 1000);

        props.onSkipNext?.();
        skipTimeoutId = undefined;
      }, 200);
    } else {
      props.onSkipNext?.();
    }
  };

  const itemQuery = useQuery(() => ({
    queryKey: ["item", props.itemId],
    queryFn: async () => {
      if (!props.itemId || props.itemId === "end-of-list") return null;
      return await getItem(props.itemId);
    },
    enabled: !!props.itemId && props.itemId !== "end-of-list",
    staleTime: ITEM_STALE_TIME,
  }));

  const item = () => itemQuery.data ?? null;
  const isLoading = () => itemQuery.isPending;
  const isEndOfList = () => props.itemId === "end-of-list";

  const modalFocusKey = () => {
    const id = props.itemId;
    if (!id) return undefined;
    if (id === "end-of-list") return id;
    if (isLoading() || !item()) return undefined;
    return id;
  };

  createEffect(
    () => props.itemId,
    () => {
      // Reset skipping state and clear any pending skip recovery timer when itemId changes
      setIsSkipping(false);
      if (skipRecoveryTimeoutId !== undefined) {
        clearTimeout(skipRecoveryTimeoutId);
        skipRecoveryTimeoutId = undefined;
      }
      toast.clear();
    },
  );

  createEffect(
    () => {
      // Track itemId and item data to detect images when content changes
      const id = props.itemId;
      const itemData = item();
      const loading = id === "end-of-list" ? false : isLoading();
      return { id, itemData, loading };
    },
    ({ id, itemData, loading }) => {
      if (id && !loading && (itemData || id === "end-of-list") && modalRef) {
        const currentModalRef = modalRef;
        const cleanupTasks: (() => void)[] = [];

        // Detect image layout and set data-layout attribute immediately
        const imgs = currentModalRef.querySelectorAll("img");
        for (const img of imgs) {
          const updateLayout = () => {
            const naturalHeight = img.naturalHeight;
            let layout = "other";
            // Avoid division by zero or invalid ratios for malformed/edge-case images
            if (!naturalHeight) {
              img.setAttribute("data-layout", layout);
              return;
            }
            const ratio = img.naturalWidth / naturalHeight;
            if (ratio > 1.1) {
              layout = "hero";
            } else if (ratio >= 0.9 && ratio <= 1.1) {
              layout = "icon";
            }
            img.setAttribute("data-layout", layout);
          };

          if (img.complete) {
            updateLayout();
          } else {
            img.addEventListener("load", updateLayout, { once: true });
            cleanupTasks.push(() =>
              img.removeEventListener("load", updateLayout),
            );
          }
        }

        return () => {
          for (const task of cleanupTasks) task();
        };
      }
    },
  );

  const readsQuery = useQuery(() => itemReadQueryOptions);

  const prioritizedItem = createMemo<Item | null>(() => {
    const data = item();
    if (!data) return null;
    const reads = readsQuery.data ?? [];
    const readState = reads.find((r) => r.id === data.id);
    return {
      ...data,
      isRead: readState ? readState.isRead : data.isRead,
    };
  });

  // URL Parsing and Blocking Logic
  const rulesQuery = useQuery(() => urlParsingRulesQueryOptions);

  const parser = createMemo(() => new URLParser(rulesQuery.data ?? []));

  const extractedInfo = createMemo(() => {
    const data = item();
    if (!data?.url) return null;
    const p = parser();
    return p ? p.extractUserInfo(data.url) : null;
  });

  const { show } = useToast();

  const blockMutation = useMutation(() => ({
    mutationFn: async (req: BlockRuleMutationRequest) => {
      await itemBlockRuleInsert(req.rules);
    },
    onSuccess: (_data, variables) => {
      show(formatBlockRuleSuccessMessage(variables), "success");
    },
    onError: () => {
      show("Failed to add block rule", "error");
    },
  }));

  const handleBlock = async (req: BlockRuleMutationRequest) => {
    try {
      await blockMutation.mutate(req);
    } catch {
      // onError callback already handles displaying the error toast
    }
  };

  const menuActions = createMemo(() => {
    const data = item();
    const info = extractedInfo();
    const actions = [];

    if (!isReadOnly()) {
      if (data?.url) {
        const hostname = extractHostname(data.url);
        if (hostname) {
          actions.push({
            label: `Block Domain (${hostname})`,
            onClick: () => {
              handleBlock({
                rules: [
                  {
                    ruleType: "domain",
                    value: hostname,
                    domain: hostname,
                  },
                ],
              });
            },
          });
        }
      }

      if (info) {
        actions.push({
          label: `Block User (@${info.domain})`,
          onClick: () => {
            handleBlock({
              rules: [
                {
                  ruleType: "user_domain",
                  value: info.user,
                  domain: info.domain,
                },
              ],
            });
          },
        });

        actions.push({
          label: `Block User (${info.user})`,
          onClick: () => {
            handleBlock({
              rules: [
                {
                  ruleType: "user",
                  value: info.user,
                  domain: "",
                },
              ],
            });
          },
        });
      }

      const rawAuthor = data?.author;
      const formattedAuthor = rawAuthor
        ? formatAuthorText(rawAuthor).trim()
        : null;
      if (formattedAuthor) {
        const isSameAsUrlUser = info && info.user === formattedAuthor;
        if (!isSameAsUrlUser) {
          const targetDomain =
            info?.domain ?? (data?.url ? extractHostname(data.url) : null);
          if (targetDomain) {
            actions.push({
              label: `Block Author (@${targetDomain})`,
              onClick: () => {
                handleBlock({
                  rules: [
                    {
                      ruleType: "user_domain",
                      value: formattedAuthor,
                      domain: targetDomain,
                    },
                  ],
                });
              },
            });
          }

          actions.push({
            label: `Block Author (${formattedAuthor})`,
            onClick: () => {
              handleBlock({
                rules: [
                  {
                    ruleType: "user",
                    value: formattedAuthor,
                    domain: "",
                  },
                ],
              });
            },
          });
        }
      }
    }

    actions.push({
      label: "Close",
      onClick: props.onClose,
    });

    return actions;
  });

  const handleToggleRead = async () => {
    const currentItem = prioritizedItem();
    if (!currentItem || isEndOfList()) return;

    const newIsRead = !currentItem.isRead;

    // Always update the individual item query cache for immediate UI feedback in the modal.
    // This handles both the collection and fallback cases.
    queryClient.setQueryData(
      ["item", props.itemId],
      (old: Item | null | undefined) => {
        if (!old) return old;
        return { ...old, isRead: newIsRead };
      },
    );

    try {
      // Use the authoritative updateItemReadStatus for delta sync and mixed state handling
      await updateItemReadStatus([currentItem.id], newIsRead);

      setAnnouncement(newIsRead ? "Marked as read" : "Marked as unread");
      // Clear announcement after a short delay so it can be re-announced if toggled again
      if (announcementTimeout) clearTimeout(announcementTimeout);
      announcementTimeout = setTimeout(() => {
        setAnnouncement("");
        announcementTimeout = undefined;
      }, 1000);
    } catch (e) {
      console.error("Failed to update item status", e);
      // Rollback cache on error
      queryClient.setQueryData(
        ["item", props.itemId],
        (old: Item | null | undefined) => {
          if (!old) return old;
          return { ...old, isRead: currentItem.isRead };
        },
      );
    }
  };

  const handleKeyDown = (e: KeyboardEvent) => {
    const target = e.target;
    if (!(target instanceof HTMLElement)) return;
    if (
      target.tagName === "INPUT" ||
      target.tagName === "TEXTAREA" ||
      target.isContentEditable
    ) {
      return;
    }
    if (
      e.key === "ArrowLeft" ||
      e.key === "k" ||
      e.key === "K" ||
      e.key === "h" ||
      e.key === "H"
    ) {
      const prevId = props.prevItemId;
      if (props.onPrev && prevId) {
        e.preventDefault();
        props.onPrev();
      }
    } else if (
      e.key === "ArrowRight" ||
      e.key === "j" ||
      e.key === "J" ||
      e.key === "l" ||
      e.key === "L"
    ) {
      const nextId = props.nextItemId;
      if (!isEndOfList() && props.onNext && nextId) {
        e.preventDefault();
        props.onNext();
      }
    } else if ((e.key === "m" || e.key === "M") && !isReadOnly()) {
      e.preventDefault();
      handleToggleRead();
    } else if (e.key === "n" || e.key === "N") {
      if (canSwipeUp()) {
        e.preventDefault();
        handleSkip(false);
      }
    }
  };

  createEffect(
    () => props.itemId,
    (itemId) => {
      if (!itemId) return;

      const handleDocumentKeyDown = (e: KeyboardEvent) => {
        const target = e.target;
        if (target instanceof Node && modalRef?.contains(target)) return;
        handleKeyDown(e);
      };

      document.addEventListener("keydown", handleDocumentKeyDown);
      return () => {
        document.removeEventListener("keydown", handleDocumentKeyDown);
      };
    },
  );

  const footer = () => {
    if (props.footerExtras) return props.footerExtras;
    if (isEndOfList()) {
      return (
        <ActionButton variant="primary" onClick={props.onClose}>
          Back to List
        </ActionButton>
      );
    }
    return undefined;
  };

  return (
    <Show when={!!props.itemId}>
      <Modal
        ref={(el) => {
          modalRef = el;
        }}
        isOpen={!!props.itemId}
        onClose={props.onClose}
        size="full"
        hideClose
        ariaLabel={isEndOfList() ? "End of list reached" : "Item details"}
        onKeyDown={handleKeyDown}
        bodyPadding={false}
        footer={footer()}
        focusKey={modalFocusKey()}
      >
        <ToastViewport />
        <div
          class={flex({
            justifyContent: "space-between",
            alignItems: "center",
            padding: "2",
            borderBottom: "1px solid",
            borderColor: "border.subtle",
          })}
        >
          <h2
            class={css({
              fontSize: "md",
              fontWeight: "bold",
              flex: 1,
              minWidth: 0,
            })}
          >
            <Show when={isEndOfList()}>
              <span>End of List</span>
            </Show>
            <Show when={!isEndOfList()}>
              <Show when={item()} fallback="Loading...">
                {(itemData) => (
                  <a
                    href={itemData().url}
                    target="_blank"
                    rel="noopener noreferrer"
                    class={css({
                      color: "inherit",
                      textDecoration: "none",
                      display: "-webkit-box",
                      overflow: "hidden",
                      lineClamp: 2,
                      wordBreak: "normal",
                      lineBreak: "auto",
                      textWrap: "wrap",
                      _hover: {
                        textDecoration: "underline",
                        color: "accent.fg",
                      },
                    })}
                  >
                    {itemData().title}
                  </a>
                )}
              </Show>
            </Show>
          </h2>
          <div class={flex({ gap: "2", alignItems: "center" })}>
            <KebabMenu actions={menuActions()} portalMount={() => modalRef} />
          </div>
        </div>

        <Show when={!isEndOfList() && item() && !isReadOnly()}>
          <div
            class={css({
              position: "absolute",
              bottom: { base: "6", md: "8" },
              right: { base: "6", md: "8" },
              zIndex: 10,
            })}
          >
            {/* ARIA Live Region for read/unread toggle announcements */}
            <output
              aria-live="polite"
              class={css({
                position: "absolute",
                width: "1px",
                height: "1px",
                padding: "0",
                margin: "-1px",
                overflow: "hidden",
                clip: "rect(0, 0, 0, 0)",
                whiteSpace: "nowrap",
                borderWidth: "0",
              })}
            >
              {announcement()}
            </output>
            <button
              type="button"
              onClick={handleToggleRead}
              title={
                prioritizedItem()?.isRead ? "Mark as Unread" : "Mark as Read"
              }
              aria-label={
                prioritizedItem()?.isRead ? "Mark as Unread" : "Mark as Read"
              }
              aria-pressed={prioritizedItem()?.isRead ? "true" : "false"}
              class={css({
                width: "14",
                height: "14",
                borderRadius: "full",
                bg: prioritizedItem()?.isRead ? "bg.surface" : "accent.solid",
                color: prioritizedItem()?.isRead ? "accent.fg" : "fg.inverted",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                boxShadow: "lg",
                cursor: "pointer",
                border: "1px solid",
                borderColor: prioritizedItem()?.isRead
                  ? "accent.solid"
                  : "transparent",
                transition: "all 0.2s",
                _hover: {
                  transform: "scale(1.05)",
                  bg: prioritizedItem()?.isRead
                    ? "accent.subtle"
                    : "accent.hover",
                },
                _active: {
                  transform: "scale(0.95)",
                },
              })}
            >
              <Show
                when={prioritizedItem()?.isRead}
                fallback={
                  <svg
                    xmlns="http://www.w3.org/2000/svg"
                    width="24"
                    height="24"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    stroke-width="2"
                    stroke-linecap="round"
                    stroke-linejoin="round"
                    aria-hidden="true"
                  >
                    <path d="M20 6L9 17l-5-5" />
                  </svg>
                }
              >
                <svg
                  xmlns="http://www.w3.org/2000/svg"
                  width="24"
                  height="24"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  stroke-width="2"
                  stroke-linecap="round"
                  stroke-linejoin="round"
                  aria-hidden="true"
                >
                  <path d="M18 6L6 18M6 6l12 12" />
                </svg>
              </Show>
            </button>
          </div>
        </Show>

        <div
          id="swipe-instruction"
          class={css({
            position: "absolute",
            width: "1px",
            height: "1px",
            padding: "0",
            margin: "-1px",
            overflow: "hidden",
            clip: "rect(0, 0, 0, 0)",
            whiteSpace: "nowrap",
            borderWidth: "0",
          })}
        >
          <Show
            when={canSwipeLeft() || canSwipeRight() || canSwipeUp()}
            fallback="Swipe navigation not available."
          >
            {(() => {
              const parts: string[] = [];
              if (canSwipeLeft()) {
                parts.push("left for next item");
              }
              if (canSwipeRight()) {
                parts.push("right for previous");
              }
              if (canSwipeUp()) {
                parts.push("up to skip");
              }
              if (parts.length === 0) {
                return null;
              }
              return `Swipe ${parts.join(", ")}.`;
            })()}
          </Show>
        </div>

        <div
          ref={(el) => {
            swipeContainerRef = el;
          }}
          data-testid="swipe-container"
          aria-describedby="swipe-instruction"
          class={flex({
            flexDirection: "column",
            gap: "4",
            padding: "6",
            paddingTop: "0",
            pb: "24",
            overflowY: "auto",
            height: "full",
          })}
          style={{
            transform: isSkipping()
              ? "translateY(-100%)"
              : `translate(${displayX()}px, ${displayY()}px)`,
            transition: isSkipping()
              ? "transform 0.2s ease-in, opacity 0.2s ease-in"
              : isSwiping()
                ? "none"
                : "transform 0.2s ease-out",
            "will-change":
              canSwipeLeft() || canSwipeRight() || canSwipeUp()
                ? "transform"
                : undefined,
            ...(isSkipping() && {
              opacity: 0,
            }),
          }}
          {...handlers}
        >
          <Show when={isEndOfList()}>
            <div
              class={flex({
                flexDirection: "column",
                alignItems: "center",
                justifyContent: "center",
                height: "full",
                gap: "6",
                textAlign: "center",
              })}
            >
              <div
                class={css({
                  fontSize: "4xl",
                  color: "fg.subtle",
                })}
                aria-hidden="true"
              >
                🎉
              </div>
              <div>
                <h3
                  class={css({
                    fontSize: "xl",
                    fontWeight: "bold",
                    color: "fg.secondary",
                    mb: "2",
                  })}
                >
                  You've reached the end of the list!
                </h3>
                <p class={css({ color: "fg.subtle" })}>
                  You've caught up with all the items in this view.
                </p>
              </div>
            </div>
          </Show>

          <Show when={isLoading() && !isEndOfList()}>
            <div
              class={css({
                textAlign: "center",
                padding: "10",
                color: "fg.subtle",
              })}
            >
              Loading content...
            </div>
          </Show>

          <Show when={!isEndOfList() && item()}>
            {(itemData) => {
              const isImageInContent = () => {
                const data = itemData();
                const imageUrl = data.imageUrl;
                if (!imageUrl) return false;
                const content = data.content || data.description || "";
                return content.includes(imageUrl);
              };
              const hasValidEmbed = () => !!getSafeEmbedUrl(itemData().embed);

              return (
                <>
                  <div
                    class={flex({
                      columnGap: "4",
                      rowGap: "2",
                      fontSize: "sm",
                      color: "fg.subtle",
                      flexWrap: "wrap",
                      alignItems: "center",
                    })}
                    data-testid="item-metadata"
                  >
                    <Show when={itemData().url}>
                      <span
                        class={flex({ gap: "1", alignItems: "center" })}
                        title="Source Domain"
                      >
                        <GlobeIcon />
                        <span>{extractHostname(itemData().url || "")}</span>
                      </span>
                    </Show>
                    <Show
                      when={(() => {
                        const raw = itemData().author;
                        return raw ? formatAuthorText(raw).trim() : undefined;
                      })()}
                    >
                      {(formattedAuthor) => (
                        <span
                          class={flex({ gap: "1", alignItems: "center" })}
                          title="Author"
                        >
                          <UserIcon />
                          <span>{formattedAuthor()}</span>
                        </span>
                      )}
                    </Show>
                    <Show
                      when={(() => {
                        const feedTitles = (itemData().feeds ?? [])
                          .map((feed) => feed.title)
                          .filter(Boolean);
                        return feedTitles.length > 0 ? feedTitles : undefined;
                      })()}
                    >
                      {(feedTitles) => (
                        <span
                          class={flex({ gap: "1", alignItems: "center" })}
                          title="Feed"
                        >
                          <FeedIcon />
                          <span>{feedTitles()[0]}</span>
                          <Show when={feedTitles().length > 1}>
                            <span
                              class={css({
                                px: "1.5",
                                py: "0.5",
                                bg: "bg.muted",
                                rounded: "full",
                                fontSize: "10px",
                                color: "fg.muted",
                                lineHeight: "1",
                              })}
                              title={feedTitles().join(", ")}
                              aria-label={`${feedTitles().length - 1} more feeds`}
                            >
                              +{feedTitles().length - 1}
                            </span>
                          </Show>
                        </span>
                      )}
                    </Show>
                    <Show when={!!itemData().publishedAt}>
                      <span
                        class={flex({ gap: "1", alignItems: "center" })}
                        title="Published Date"
                      >
                        <PublishedIcon />
                        <span
                          class={css({
                            display: "none",
                          })}
                        >
                          Published:
                        </span>
                        {formatDate(itemData().publishedAt)}
                      </span>
                    </Show>
                    <span
                      class={flex({ gap: "1", alignItems: "center" })}
                      title="Received Date"
                    >
                      <span
                        class={css({
                          display: "none",
                        })}
                      >
                        Received:
                      </span>
                      <ReceivedIcon />
                      {formatDate(itemData().createdAt)}
                    </span>
                    <Show when={itemData().categories}>
                      <div
                        class={flex({
                          gap: "1",
                          flexWrap: "wrap",
                          alignItems: "center",
                        })}
                        title="Labels"
                      >
                        <TagIcon />
                        <For
                          each={normalizeCategories(
                            itemData().categories ?? "",
                          )}
                        >
                          {(cat) => (
                            <span
                              class={css({
                                px: "2",
                                py: "0.5",
                                bg: "bg.muted",
                                rounded: "full",
                                fontSize: "10px",
                                color: "fg.muted",
                                border: "1px solid",
                                borderColor: "border.default",
                              })}
                            >
                              {cat}
                            </span>
                          )}
                        </For>
                      </div>
                    </Show>
                  </div>

                  <Show when={hasValidEmbed()}>
                    <ItemEmbedPlayer
                      embed={itemData().embed}
                      title={itemData().title}
                    />
                  </Show>

                  <Show
                    when={
                      !hasValidEmbed() &&
                      itemData().imageUrl &&
                      !isImageInContent()
                    }
                  >
                    <div class={css({ my: "4" })}>
                      <img
                        src={itemData().imageUrl}
                        alt=""
                        class={css({
                          maxWidth: "full",
                          height: "auto",
                          borderRadius: "md",
                          boxShadow: "sm",
                          opacity: 0,
                          transition: "opacity 0.2s",
                          maxHeight: "10vh",
                          "&[data-layout]": { opacity: 1 },
                          "&[data-layout='hero']": { maxHeight: "30vh" },
                          "&[data-layout='icon']": { maxHeight: "5vh" },
                          "&[data-layout='other']": { maxHeight: "10vh" },
                        })}
                      />
                    </div>
                  </Show>

                  <div
                    class={css({
                      lineHeight: "relaxed",
                      "& a": {
                        color: "accent.fg",
                        textDecoration: "underline",
                        "&:has(img)": {
                          display: "inline-block",
                          maxWidth: "full",
                          verticalAlign: "bottom",
                        },
                      },
                      "& p": {
                        marginBottom: "4",
                      },
                      "& p:has(img + img), & p:has(a + a), & p:has(img + a), & p:has(a + img)":
                        {
                          display: "flex",
                          flexWrap: "wrap",
                          gap: "2",
                          alignItems: "center",
                        },
                      "& img": {
                        maxWidth: "full",
                        height: "auto",
                        my: "4",
                        opacity: 0,
                        transition: "opacity 0.2s",
                        maxHeight: "10vh",
                        "&[data-layout]": { opacity: 1 },
                        "&[data-layout='hero']": { maxHeight: "30vh" },
                        "&[data-layout='icon']": { maxHeight: "5vh" },
                        "&[data-layout='other']": { maxHeight: "10vh" },
                      },
                      "& pre": {
                        overflowX: "auto",
                        maxWidth: "full",
                        backgroundColor: "bg.subtle",
                        padding: "4",
                        borderRadius: "md",
                        border: "1px solid",
                        borderColor: "border.default",
                        my: "4",
                      },
                      "& code": {
                        fontFamily: "mono",
                        fontSize: "0.9em",
                        backgroundColor: "bg.muted",
                        padding: "0.2em 0.4em",
                        borderRadius: "sm",
                      },
                      "& pre code": {
                        backgroundColor: "transparent",
                        padding: 0,
                        borderRadius: 0,
                        fontSize: "sm",
                      },
                      // Target images inside links with color mode markers
                      // Support both raw (#gh-*) and URL-encoded (%23gh-*) variants
                      '& a:is([href*="#gh-light-mode-only"], [href*="%23gh-light-mode-only"]) img':
                        {
                          display: "inline-block",
                        },
                      '& a:is([href*="#gh-dark-mode-only"], [href*="%23gh-dark-mode-only"]) img':
                        {
                          display: "none",
                        },
                      "@media (prefers-color-scheme: dark)": {
                        '& a:is([href*="#gh-light-mode-only"], [href*="%23gh-light-mode-only"]) img':
                          {
                            display: "none !important",
                          },
                        '& a:is([href*="#gh-dark-mode-only"], [href*="%23gh-dark-mode-only"]) img':
                          {
                            display: "inline-block !important",
                          },
                      },
                      "@media (prefers-color-scheme: light)": {
                        '& a:is([href*="#gh-light-mode-only"], [href*="%23gh-light-mode-only"]) img':
                          {
                            display: "inline-block !important",
                          },
                        '& a:is([href*="#gh-dark-mode-only"], [href*="%23gh-dark-mode-only"]) img':
                          {
                            display: "none !important",
                          },
                      },
                    })}
                  >
                    <MarkdownRenderer
                      content={
                        itemData().content || itemData().description || ""
                      }
                    />
                  </div>
                </>
              );
            }}
          </Show>
        </div>
      </Modal>
    </Show>
  );
}
