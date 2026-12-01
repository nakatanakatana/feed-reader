import { css } from "../../styled-system/css";
import { flex } from "../../styled-system/patterns";
import type { DateFilterValue } from "../lib/item-utils";

interface DateFilterSelectorProps {
  value: DateFilterValue;
  onSelect: (value: DateFilterValue) => void;
}

export function DateFilterSelector(props: DateFilterSelectorProps) {
  return (
    <div class={flex({ gap: "2", alignItems: "center" })}>
      <label
        for="date-filter-select"
        class={css({
          fontSize: "sm",
          color: "fg.muted",
          fontWeight: "medium",
        })}
      >
        Date:
      </label>
      <select
        id="date-filter-select"
        value={props.value}
        onChange={(e) => {
          const val = e.currentTarget.value;
          const isDateFilterValue = (v: string): v is DateFilterValue => {
            return ["all", "24h", "7d", "30d", "90d", "365d"].includes(v);
          };
          if (isDateFilterValue(val)) {
            props.onSelect(val);
          }
        }}
        class={css({
          padding: "1",
          paddingInline: "2",
          fontSize: "sm",
          border: "1px solid",
          borderColor: "border.strong",
          borderRadius: "md",
          backgroundColor: "bg.surface",
          color: "fg.default",
          cursor: "pointer",
          _focus: {
            outline: "none",
            borderColor: "accent.solid",
            boxShadow: "0 0 0 1px rgba(59, 130, 246, 0.5)",
          },
        })}
      >
        <option value="all">All Time</option>
        <option value="24h">Past 24 Hours</option>
        <option value="7d">Past 7 Days</option>
        <option value="30d">Past 30 Days</option>
        <option value="90d">Past 90 Days</option>
        <option value="365d">Past 365 Days</option>
      </select>
    </div>
  );
}
