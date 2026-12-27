import { Link } from "@tanstack/solid-router";
import { createSignal, createUniqueId, For } from "solid-js";
import { css, cx } from "../../../styled-system/css";
import { ChevronDownIcon } from "./Icons";

export interface NavDropdownItem {
  label: string;
  to: string;
}

interface NavDropdownProps {
  id?: string;
  label: string;
  items: NavDropdownItem[];
  isActive?: boolean;
  triggerClass?: string;
  activeTriggerClass?: string;
}

const supportsAnchorPositioning = () =>
  typeof CSS !== "undefined" &&
  typeof CSS.supports === "function" &&
  CSS.supports("position-area", "block-end");

export function NavDropdown(props: NavDropdownProps) {
  const generatedId = `nav-dropdown-${createUniqueId()}`;
  const popoverId = () => props.id ?? generatedId;
  const [isOpen, setIsOpen] = createSignal(false);
  let containerRef: HTMLDivElement | undefined;
  let triggerRef: HTMLButtonElement | undefined;
  let popoverRef: HTMLUListElement | undefined;

  const positionFallback = () => {
    if (!triggerRef || !popoverRef || supportsAnchorPositioning()) return;
    const triggerRect = triggerRef.getBoundingClientRect();
    const menuRect = popoverRef.getBoundingClientRect();
    const gap = 6;
    const margin = 8;

    let top = triggerRect.bottom + gap;
    if (top + menuRect.height > window.innerHeight - margin) {
      top = Math.max(margin, triggerRect.top - menuRect.height - gap);
    }

    let left = triggerRect.left;
    const maxLeft = Math.max(
      margin,
      window.innerWidth - menuRect.width - margin,
    );
    if (left > maxLeft) {
      left = maxLeft;
    }
    if (left < margin) {
      left = margin;
    }

    popoverRef.style.top = `${top}px`;
    popoverRef.style.left = `${left}px`;
  };

  const closePopover = () => {
    if (popoverRef && typeof popoverRef.hidePopover === "function") {
      try {
        popoverRef.hidePopover();
      } catch {
        // Ignore if the popover is already closed.
      }
    }
    setIsOpen(false);
  };

  const handleToggle = (event: Event) => {
    const open = "newState" in event && event.newState === "open";
    setIsOpen(open);
    if (open) {
      positionFallback();
    }
  };

  const handleFocusOut = (event: FocusEvent) => {
    if (!isOpen()) return;
    const nextTarget = event.relatedTarget;
    if (
      nextTarget instanceof Node &&
      containerRef &&
      !containerRef.contains(nextTarget)
    ) {
      closePopover();
    }
  };

  const containerStyle = css({
    display: "inline-flex",
    alignItems: "center",
    flexShrink: 0,
  });

  const triggerInnerStyle = css({
    display: "inline-flex",
    alignItems: "center",
    gap: "1",
    cursor: "pointer",
    backgroundColor: "transparent",
    border: "none",
    _focusVisible: {
      outline: "2px solid",
      outlineColor: "accent.solid",
      outlineOffset: "1px",
    },
  });

  const chevronStyle = css({
    display: "inline-flex",
    alignItems: "center",
    transition: "transform 0.15s ease",
  });

  const chevronOpenStyle = css({
    transform: "rotate(180deg)",
  });

  const itemLinkStyle = css({
    display: "block",
    paddingX: "3",
    paddingY: "2",
    borderRadius: "sm",
    color: "fg.subtle",
    fontSize: "sm",
    fontWeight: "medium",
    textDecoration: "none",
    whiteSpace: "nowrap",
    transition: "background-color 0.15s, color 0.15s",
    _hover: {
      backgroundColor: "bg.subtle",
      color: "fg.default",
    },
    _focusVisible: {
      outline: "2px solid",
      outlineColor: "accent.solid",
      outlineOffset: "-2px",
    },
  });

  const activeItemLinkStyle = css({
    fontWeight: "semibold",
    color: "accent.fgStrong !important",
    backgroundColor: "accent.subtle !important",
  });

  return (
    <div
      ref={(el) => {
        containerRef = el;
      }}
      class={containerStyle}
      onFocusOut={handleFocusOut}
    >
      <button
        ref={(el) => {
          triggerRef = el;
        }}
        type="button"
        popovertarget={popoverId()}
        popovertargetaction="toggle"
        aria-controls={popoverId()}
        aria-expanded={isOpen() ? "true" : "false"}
        class={cx(
          triggerInnerStyle,
          props.triggerClass,
          props.isActive ? props.activeTriggerClass : undefined,
        )}
      >
        <span>{props.label}</span>
        <span class={cx(chevronStyle, isOpen() ? chevronOpenStyle : undefined)}>
          <ChevronDownIcon size={14} />
        </span>
      </button>

      <ul
        id={popoverId()}
        ref={(el) => {
          popoverRef = el;
        }}
        popover="auto"
        class="nav-dropdown-popover"
        onToggle={handleToggle}
      >
        <For each={props.items}>
          {(item) => (
            <li>
              <Link
                to={item.to}
                class={itemLinkStyle}
                activeProps={{
                  class: activeItemLinkStyle,
                }}
                onClick={() => closePopover()}
              >
                {item.label}
              </Link>
            </li>
          )}
        </For>
      </ul>
    </div>
  );
}
