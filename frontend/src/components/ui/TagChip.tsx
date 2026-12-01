import type { JSX } from "@solidjs/web";
import { css, cx } from "../../../styled-system/css";

interface TagChipProps {
  children: JSX.Element;
  selected?: boolean;
  onClick?: () => void;
  class?: string;
}

export function TagChip(props: TagChipProps) {
  return (
    <button
      type="button"
      onClick={props.onClick}
      class={cx(
        css({
          px: "3",
          py: "1",
          minH: "8",
          rounded: "full",
          fontSize: "xs",
          cursor: "pointer",
          border: "1px solid",
          display: "inline-flex",
          alignItems: "center",
          gap: "1.5",
          transition: "all 0.2s",
          ...(props.selected
            ? {
                bg: "accent.solid",
                borderColor: "accent.solid",
                color: "fg.inverted",
              }
            : {
                bg: "transparent",
                borderColor: "border.strong",
                color: "fg.muted",
              }),
        }),
        props.class,
      )}
    >
      {props.children}
    </button>
  );
}
