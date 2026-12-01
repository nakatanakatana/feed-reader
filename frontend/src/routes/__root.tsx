import { useQuery } from "@tanstack/solid-query";
import { createRootRoute, Link, Outlet } from "@tanstack/solid-router";
import { createMemo, Loading } from "solid-js";
import { css } from "../../styled-system/css";
import { DynamicFavicon } from "../components/DynamicFavicon";
import { PwaBadge } from "../components/PwaBadge";
import { ThemeToggle } from "../components/ThemeToggle";
import { LoadingState } from "../components/ui/LoadingState";
import {
  feedTagsQueryOptions,
  getItemsQueryOptions,
  getItemsWithReadState,
  itemReadQueryOptions,
} from "../lib/db";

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
  const feedTagsQuery = useQuery(() => feedTagsQueryOptions);

  const unreadItemsCount = createMemo(() => {
    const unreadList = getItemsWithReadState(
      itemsQuery.data ?? [],
      readsQuery.data ?? [],
      feedTagsQuery.data ?? [],
      { unreadOnly: true },
    );
    return unreadList.length;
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
        <Link
          to="/url-rules"
          class={linkStyle}
          activeProps={{
            class: activeLinkStyle,
          }}
        >
          URL Rules
        </Link>
        <Link
          to="/block-rules"
          class={linkStyle}
          activeProps={{
            class: activeLinkStyle,
          }}
        >
          Block Rules
        </Link>
        <Link
          to="/ignore-windows"
          class={linkStyle}
          activeProps={{
            class: activeLinkStyle,
          }}
        >
          Ignore Windows
        </Link>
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
