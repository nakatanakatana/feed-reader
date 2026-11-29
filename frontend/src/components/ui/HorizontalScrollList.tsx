import type { JSX } from "@solidjs/web";
import { createSignal, onSettled, Show } from "solid-js";
import { css, cx } from "../../../styled-system/css";
import { flex } from "../../../styled-system/patterns";

interface HorizontalScrollListProps {
  children: JSX.Element;
  class?: string;
}

export function HorizontalScrollList(props: HorizontalScrollListProps) {
  let scrollContainer: HTMLElement | undefined;
  const [showLeftArrow, setShowLeftArrow] = createSignal(false);
  const [showRightArrow, setShowRightArrow] = createSignal(false);

  const checkScroll = () => {
    if (!scrollContainer) return;
    const { scrollLeft, scrollWidth, clientWidth } = scrollContainer;
    setShowLeftArrow(scrollLeft > 0);
    setShowRightArrow(scrollLeft < scrollWidth - clientWidth - 1);
  };

  onSettled(() => {
    checkScroll();
    scrollContainer?.addEventListener("scroll", checkScroll);
    window.addEventListener("resize", checkScroll);
    return () => {
      scrollContainer?.removeEventListener("scroll", checkScroll);
      window.removeEventListener("resize", checkScroll);
    };
  });

  const scroll = (direction: "left" | "right") => {
    if (!scrollContainer) return;
    const scrollAmount = scrollContainer.clientWidth * 0.8;
    scrollContainer.scrollBy({
      left: direction === "left" ? -scrollAmount : scrollAmount,
      behavior: "smooth",
    });
  };

  return (
    <div
      class={cx(
        css({
          position: "relative",
          width: "full",
          display: "flex",
          alignItems: "center",
          minWidth: 0,
        }),
        props.class,
      )}
    >
      <Show when={showLeftArrow()}>
        <button
          type="button"
          class={css({
            position: "absolute",
            left: 0,
            zIndex: 1,
            height: "full",
            width: "8",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            background:
              "linear-gradient(to right, var(--theme-bg-surface) 60%, transparent)",
            cursor: "pointer",
            border: "none",
            color: "fg.muted",
            _hover: { color: "fg.default" },
          })}
          onClick={() => scroll("left")}
          aria-label="Scroll left"
        >
          <svg
            xmlns="http://www.w3.org/2000/svg"
            width="20"
            height="20"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            stroke-width="2"
            stroke-linecap="round"
            stroke-linejoin="round"
          >
            <title>Scroll left</title>
            <path d="m15 18-6-6 6-6" />
          </svg>
        </button>
      </Show>

      <section
        ref={(el) => {
          scrollContainer = el;
        }}
        onMouseEnter={checkScroll}
        data-testid="horizontal-scroll-container"
        aria-label="Scrollable content"
        class={flex({
          gap: "2",
          overflowX: "auto",
          flexWrap: "nowrap",
          width: "full",
          alignItems: "center",
          scrollbarWidth: "none", // Hide scrollbar for cleaner look
          "&::-webkit-scrollbar": { display: "none" },
          paddingX: "1",
          minWidth: 0,
        })}
      >
        {props.children}
      </section>

      <Show when={showRightArrow()}>
        <button
          type="button"
          class={css({
            position: "absolute",
            right: 0,
            zIndex: 1,
            height: "full",
            width: "8",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            background:
              "linear-gradient(to left, var(--theme-bg-surface) 60%, transparent)",
            cursor: "pointer",
            border: "none",
            color: "fg.muted",
            _hover: { color: "fg.default" },
          })}
          onClick={() => scroll("right")}
          aria-label="Scroll right"
        >
          <svg
            xmlns="http://www.w3.org/2000/svg"
            width="20"
            height="20"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            stroke-width="2"
            stroke-linecap="round"
            stroke-linejoin="round"
          >
            <title>Scroll right</title>
            <path d="m9 18 6-6-6-6" />
          </svg>
        </button>
      </Show>
    </div>
  );
}
