import { render } from "@solidjs/web";
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  Outlet,
  RouterProvider,
} from "@tanstack/solid-router";
import { flush } from "solid-js";
import { afterEach, describe, expect, it, vi } from "vitest";
import { NavDropdown } from "./NavDropdown";

function renderWithRouter(
  ui: () => ReturnType<typeof NavDropdown>,
  initialPath = "/",
) {
  const rootRoute = createRootRoute({
    component: () => (
      <div>
        {ui()}
        <Outlet />
      </div>
    ),
  });
  const indexRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: "/",
    component: () => <div>Home</div>,
  });
  const urlRulesRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: "/url-rules",
    component: () => <div>URL Rules Page</div>,
  });
  const blockRulesRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: "/block-rules",
    component: () => <div>Block Rules Page</div>,
  });
  const ignoreWindowsRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: "/ignore-windows",
    component: () => <div>Ignore Windows Page</div>,
  });

  const routeTree = rootRoute.addChildren([
    indexRoute,
    urlRulesRoute,
    blockRulesRoute,
    ignoreWindowsRoute,
  ]);
  const history = createMemoryHistory({ initialEntries: [initialPath] });
  const router = createRouter({ routeTree, history });

  const dispose = render(
    () => <RouterProvider router={router} />,
    document.body,
  );
  return { dispose, router };
}

const sampleItems = [
  { label: "URL Rules", to: "/url-rules" },
  { label: "Block Rules", to: "/block-rules" },
  { label: "Ignore Windows", to: "/ignore-windows" },
] as const;

describe("NavDropdown", () => {
  let dispose: (() => void) | undefined;

  afterEach(() => {
    dispose?.();
    dispose = undefined;
  });

  it("renders a trigger button with popovertarget, aria-controls, and aria-expanded=false", async () => {
    const rendered = renderWithRouter(() => (
      <NavDropdown id="rules-nav-menu" label="Rules" items={[...sampleItems]} />
    ));
    dispose = rendered.dispose;

    await vi.waitFor(() => {
      flush();
      const button = document.querySelector("button");
      expect(button).not.toBeNull();
      expect(button?.textContent?.trim()).toBe("Rules");
    });

    const button = document.querySelector("button")!;
    const popoverId = button.getAttribute("popovertarget");
    expect(popoverId).toBe("rules-nav-menu");
    expect(button.getAttribute("aria-controls")).toBe(popoverId);
    expect(button.getAttribute("aria-expanded")).toBe("false");
    expect(button.hasAttribute("aria-haspopup")).toBe(false);

    const list = document.getElementById(popoverId!);
    expect(list).not.toBeNull();
    expect(list?.tagName).toBe("UL");
    expect(list?.getAttribute("popover")).toBe("auto");
    expect(list?.getAttribute("role")).toBeNull();
    expect(button.nextElementSibling).toBe(list);

    const links = Array.from(list!.querySelectorAll("a"));
    expect(links.map((a) => a.textContent?.trim())).toEqual([
      "URL Rules",
      "Block Rules",
      "Ignore Windows",
    ]);
  });

  it("updates aria-expanded when the popover toggles", async () => {
    const rendered = renderWithRouter(() => (
      <NavDropdown label="Rules" items={[...sampleItems]} />
    ));
    dispose = rendered.dispose;

    await vi.waitFor(() => {
      flush();
      expect(document.querySelector("button")).not.toBeNull();
    });

    const button = document.querySelector("button")!;
    const list = document.getElementById(
      button.getAttribute("popovertarget")!,
    )!;

    const openEvent = new Event("toggle") as Event & { newState: string };
    Object.defineProperty(openEvent, "newState", { value: "open" });
    list.dispatchEvent(openEvent);
    flush();

    expect(button.getAttribute("aria-expanded")).toBe("true");

    const closeEvent = new Event("toggle") as Event & { newState: string };
    Object.defineProperty(closeEvent, "newState", { value: "closed" });
    list.dispatchEvent(closeEvent);
    flush();

    expect(button.getAttribute("aria-expanded")).toBe("false");
  });

  it("closes the popover when a dropdown link is clicked", async () => {
    const rendered = renderWithRouter(() => (
      <NavDropdown label="Rules" items={[...sampleItems]} />
    ));
    dispose = rendered.dispose;

    await vi.waitFor(() => {
      flush();
      expect(document.querySelector("a")).not.toBeNull();
    });

    const button = document.querySelector("button")!;
    const list = document.getElementById(
      button.getAttribute("popovertarget")!,
    )!;
    const hidePopover = vi.fn();
    Object.defineProperty(list, "hidePopover", {
      value: hidePopover,
      configurable: true,
    });

    const urlRulesLink = Array.from(list.querySelectorAll("a")).find(
      (a) => a.textContent?.trim() === "URL Rules",
    )!;
    urlRulesLink.click();
    flush();

    expect(hidePopover).toHaveBeenCalledTimes(1);
  });

  it("applies activeTriggerClass when isActive is true", async () => {
    const rendered = renderWithRouter(
      () => (
        <NavDropdown
          label="Rules"
          items={[...sampleItems]}
          isActive={true}
          triggerClass="base-trigger"
          activeTriggerClass="active-trigger"
        />
      ),
      "/url-rules",
    );
    dispose = rendered.dispose;

    await vi.waitFor(() => {
      flush();
      const button = document.querySelector("button");
      expect(button).not.toBeNull();
      expect(button?.classList.contains("base-trigger")).toBe(true);
      expect(button?.classList.contains("active-trigger")).toBe(true);
    });
  });

  it("closes the popover when focus leaves the dropdown container", async () => {
    const rendered = renderWithRouter(() => (
      <NavDropdown label="Rules" items={[...sampleItems]} />
    ));
    dispose = rendered.dispose;

    await vi.waitFor(() => {
      flush();
      expect(document.querySelector("button")).not.toBeNull();
    });

    const button = document.querySelector("button")!;
    const list = document.getElementById(
      button.getAttribute("popovertarget")!,
    )!;
    const hidePopover = vi.fn();
    Object.defineProperty(list, "hidePopover", {
      value: hidePopover,
      configurable: true,
    });

    // Simulate open state first
    const openEvent = new Event("toggle") as Event & { newState: string };
    Object.defineProperty(openEvent, "newState", { value: "open" });
    list.dispatchEvent(openEvent);
    flush();

    // Moving focus to a link inside the dropdown should NOT close it
    const firstLink = list.querySelector("a")!;
    button.dispatchEvent(
      new FocusEvent("focusout", { bubbles: true, relatedTarget: firstLink }),
    );
    expect(hidePopover).not.toHaveBeenCalled();

    // Moving focus outside the dropdown should close it
    const outsideButton = document.createElement("button");
    document.body.appendChild(outsideButton);
    firstLink.dispatchEvent(
      new FocusEvent("focusout", {
        bubbles: true,
        relatedTarget: outsideButton,
      }),
    );
    expect(hidePopover).toHaveBeenCalledTimes(1);
  });
});
