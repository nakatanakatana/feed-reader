import type { JSX } from "@solidjs/web";
import { css, cx } from "../../../styled-system/css";

type BadgeVariant = "neutral" | "primary" | "warning";

interface BadgeProps {
  children: JSX.Element;
  variant?: BadgeVariant;
  class?: string;
  title?: string;
}

export function Badge(props: BadgeProps) {
  const variant = () => props.variant ?? "neutral";

  return (
    <span
      title={props.title}
      class={cx(
        css({
          fontSize: "xs",
          fontWeight: "bold",
          paddingX: "2",
          paddingY: "0.5",
          borderRadius: "full",
          minWidth: "2rem",
          textAlign: "center",
          backgroundColor:
            variant() === "primary"
              ? "accent.muted"
              : variant() === "warning"
                ? "warning.subtle"
                : "bg.muted",
          color:
            variant() === "primary"
              ? "accent.fgStrong"
              : variant() === "warning"
                ? "warning.fg"
                : "fg.secondary",
        }),
        props.class,
      )}
    >
      {props.children}
    </span>
  );
}
