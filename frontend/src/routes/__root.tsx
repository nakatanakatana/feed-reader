import { useQuery } from "@tanstack/solid-query";
import {
  createRootRoute,
  Link,
  Outlet,
  useLocation,
} from "@tanstack/solid-router";
import { createMemo, Loading } from "solid-js";
import { css } from "../../styled-system/css";
import { DynamicFavicon } from "../components/DynamicFavicon";
import { PwaBadge } from "../components/PwaBadge";
import { ThemeToggle } from "../components/ThemeToggle";
import { LoadingState } from "../components/ui/LoadingState";
import { NavDropdown } from "../components/ui/NavDropdown";
import {
  countUnreadItems,
  getItemsQueryOptions,
  itemReadQueryOptions,
} from "../lib/db";

const RULES_NAV_ITEMS = [
  { label: "URL Rules", to: "/url-rules" },
  { label: "Block Rules", to: "/block-rules" },
  { label: "Ignore Windows", to: "/ignore-windows" },
];

export const Route = createRootRoute({
  component: RootComponent,
  notFoundComponent: () => {
    return (
      <div>
        <p>This is the notFoundComponent configured on root route</p>
        <Link to="/">Start Over</Link>
      </div>
    );
  },
});

function RootComponent() {
  const itemsQuery = useQuery(() => getItemsQueryOptions(false, "30d"));
  const readsQuery = useQuery(() => itemReadQueryOptions);
  const location = useLocation();

  const unreadItemsCount = createMemo(() =>
    countUnreadItems(itemsQuery.data ?? [], readsQuery.data ?? []),
  );

  const isRulesRouteActive = createMemo(() => {
    const pathname = location().pathname;
    return RULES_NAV_ITEMS.some(
      (item) => pathname === item.to || pathname.startsWith(`${item.to}/`),
    );
  });

  const headerStyle = css({
    paddingX: "4",
    paddingY: "2",
    display: "flex",
    alignItems: "center",
    borderBottomWidth: "1px",
    borderBottomStyle: "solid",
    borderBottomColor: "border.subtle",
    gap: "6",
    fontSize: "md",
    backgroundColor: "bg.surface",
    position: "sticky",
    top: 0,
    zIndex: 10,
    overflowX: "auto",
    whiteSpace: "nowrap",
    scrollbarWidth: "none",
    "&::-webkit-scrollbar": {
      display: "none",
    },
  });

  const navStyle = css({
    display: "flex",
    alignItems: "center",
    gap: "6",
  });

  const linkStyle = css({
    position: "relative",
    paddingX: "3",
    paddingY: "1.5",
    borderRadius: "md",
    color: "fg.subtle",
    transition: "all 0.2s",
    fontWeight: "medium",
    fontSize: "sm",
    _hover: {
      backgroundColor: "bg.subtle",
      color: "fg.default",
    },
  });

  const activeLinkStyle = css({
    fontWeight: "semibold",
    color: "accent.fgStrong !important",
    backgroundColor: "accent.subtle !important",
    borderBottomWidth: "2px",
    borderBottomStyle: "solid",
    borderBottomColor: "accent.solid",
    borderBottomRadius: "0",
  });

  const themeToggleWrapperStyle = css({
    marginLeft: "auto",
    flexShrink: 0,
  });

  return (
    <>
      <Loading fallback={null}>
        <DynamicFavicon unreadCount={unreadItemsCount()} />
        <PwaBadge unreadCount={unreadItemsCount()} />
      </Loading>
      <header class={headerStyle}>
        <nav aria-label="Primary" class={navStyle}>
          <Link
            to="/"
            class={linkStyle}
            activeProps={{
              class: activeLinkStyle,
            }}
            activeOptions={{ exact: true }}
          >
            Home
          </Link>
          <Link
            to="/feeds"
            class={linkStyle}
            activeProps={{
              class: activeLinkStyle,
            }}
          >
            Feeds
          </Link>
          <Link
            to="/tags"
            class={linkStyle}
            activeProps={{
              class: activeLinkStyle,
            }}
          >
            Tags
          </Link>
          <NavDropdown
            id="rules-nav-menu"
            label="Rules"
            items={RULES_NAV_ITEMS}
            isActive={isRulesRouteActive()}
            triggerClass={linkStyle}
            activeTriggerClass={activeLinkStyle}
          />
        </nav>
        <div class={themeToggleWrapperStyle}>
          <ThemeToggle />
        </div>
      </header>
      <Loading fallback={<LoadingState label="Loading page..." />}>
        <Outlet />
      </Loading>
      {/* Start rendering router matches */}
    </>
  );
}
