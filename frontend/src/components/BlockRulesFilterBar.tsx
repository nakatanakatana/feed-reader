import { For } from "solid-js";
import { css } from "../../styled-system/css";
import { flex } from "../../styled-system/patterns";

interface BlockRulesFilterBarProps {
  domains: string[];
  typeFilter: string | null;
  setTypeFilter: (type: string | null) => void;
  domainFilter: string | null;
  setDomainFilter: (domain: string | null) => void;
}

export function BlockRulesFilterBar(props: BlockRulesFilterBarProps) {
  return (
    <div
      class={css({
        display: "flex",
        justifyContent: "flex-start",
        alignItems: "center",
        flexWrap: "wrap",
        columnGap: "4",
        rowGap: "2",
        backgroundColor: "bg.subtle",
        padding: "2",
        rounded: "md",
        border: "1px solid",
        borderColor: "border.default",
      })}
    >
      <div class={flex({ gap: "2", alignItems: "center" })}>
        <label
          for="filter-type"
          class={css({ fontSize: "sm", color: "fg.muted" })}
        >
          Filter:
        </label>
        <select
          id="filter-type"
          value={props.typeFilter || "ALL_TYPES"}
          onInput={(e) => {
            const val = e.currentTarget.value;
            props.setTypeFilter(val === "ALL_TYPES" ? null : val);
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
            minW: "8rem",
          })}
        >
          <option value="ALL_TYPES">All Types</option>
          <option value="user">User</option>
          <option value="domain">Domain</option>
          <option value="user_domain">User @ Domain</option>
          <option value="keyword">Keyword</option>
        </select>
      </div>

      <div class={flex({ gap: "2", alignItems: "center" })}>
        <label
          for="filter-domain"
          class={css({ fontSize: "sm", color: "fg.muted" })}
        >
          Domain:
        </label>
        <select
          id="filter-domain"
          value={props.domainFilter || "ALL_DOMAINS"}
          onInput={(e) => {
            const val = e.currentTarget.value;
            props.setDomainFilter(val === "ALL_DOMAINS" ? null : val);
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
          <option value="ALL_DOMAINS">All Domains</option>
          <For each={props.domains}>
            {(domain) => <option value={domain}>{domain}</option>}
          </For>
        </select>
      </div>
    </div>
  );
}
