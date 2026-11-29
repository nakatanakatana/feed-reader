import { QueryClientProvider } from "@tanstack/solid-query";
import { HttpResponse, http } from "msw";
import type { JSX } from "@solidjs/web";
import { render } from "@solidjs/web";
import { afterEach, describe, expect, it, vi } from "vitest";
import { dateToTimestamp } from "../lib/item-utils";
import { queryClient } from "../lib/query";
import { setThemePreference } from "../lib/theme-store";
import { ToastProvider } from "../lib/toast";
import { worker } from "../mocks/browser";
import {
  create,
  GetItemResponseSchema,
  ItemSchema,
  toJson,
} from "../test-utils/json-identity";
import { ItemDetailModal } from "./ItemDetailModal";

describe("ItemDetailModal Color Mode Support", () => {
  let dispose: () => void;

  afterEach(() => {
    if (dispose) dispose();
    setThemePreference("auto");
    document.body.innerHTML = "";
    vi.clearAllMocks();
  });

  const setupMockData = (content: string) => {
    worker.use(
      http.all("*/api/v2/items/:id", () => {
        const msg = create(GetItemResponseSchema, {
          item: create(ItemSchema, {
            id: "test-id",
            title: "Test Item",
            description: content,
            publishedAt: dateToTimestamp(new Date("2026-03-01T00:00:00Z")),
            createdAt: dateToTimestamp(new Date("2026-03-01T00:00:00Z")),
            author: "Test Author",
            url: "http://example.com",
            isRead: false,
          }),
        });
        return HttpResponse.json(toJson(GetItemResponseSchema, msg));
      }),
    );
  };

  const Wrapper = (props: { children: JSX.Element }) => (
    <QueryClientProvider client={queryClient}>
      <ToastProvider>{props.children}</ToastProvider>
    </QueryClientProvider>
  );

  const content = `Test content with images:

[![](https://example.com/light.png)](https://example.com/image.png#gh-light-mode-only)
[![](https://example.com/dark.png)](https://example.com/image.png#gh-dark-mode-only)`;

  it("renders content with color mode links and images in the DOM", async () => {
    setupMockData(content);

    dispose = render(
      () => (
        <Wrapper>
          <ItemDetailModal itemId="test-id" onClose={() => {}} />
        </Wrapper>
      ),
      document.body,
    );

    // Wait for content to load
    await expect
      .poll(() => document.querySelector('a[href*="#gh-light-mode-only"]'))
      .not.toBeNull();

    // Verify links exist with correct href patterns
    const lightLink = document.querySelector('a[href*="#gh-light-mode-only"]');
    const darkLink = document.querySelector('a[href*="#gh-dark-mode-only"]');

    expect(darkLink).not.toBeNull();

    // Verify images exist inside the links
    const lightImg = lightLink?.querySelector("img");
    const darkImg = darkLink?.querySelector("img");

    expect(lightImg).not.toBeNull();
    expect(darkImg).not.toBeNull();
  });

  it("verifies that CSS media queries are applied in the component styles", async () => {
    setupMockData(content);

    dispose = render(
      () => (
        <Wrapper>
          <ItemDetailModal itemId="test-id" onClose={() => {}} />
        </Wrapper>
      ),
      document.body,
    );

    // Wait for content to load (style tags should be present)
    await expect
      .poll(() => document.querySelectorAll("style").length)
      .toBeGreaterThan(0);

    // Check if any style tag or stylesheet contains the media queries we added
    const styleTags = Array.from(document.querySelectorAll("style"));
    let hasLightMediaQuery = styleTags.some((s) =>
      s.innerHTML.includes("prefers-color-scheme: light"),
    );
    let hasDarkMediaQuery = styleTags.some((s) =>
      s.innerHTML.includes("prefers-color-scheme: dark"),
    );
    let hasLightImgSelector = styleTags.some(
      (s) =>
        s.innerHTML.includes('href*="#gh-light-mode-only"') &&
        s.innerHTML.includes("img"),
    );
    let hasDarkImgSelector = styleTags.some(
      (s) =>
        s.innerHTML.includes('href*="#gh-dark-mode-only"') &&
        s.innerHTML.includes("img"),
    );

    if (
      !(
        hasLightMediaQuery &&
        hasDarkMediaQuery &&
        hasLightImgSelector &&
        hasDarkImgSelector
      )
    ) {
      for (const sheet of Array.from(document.styleSheets)) {
        try {
          for (const rule of Array.from(sheet.cssRules)) {
            const cssText = rule.cssText;
            if (cssText.includes("prefers-color-scheme: light"))
              hasLightMediaQuery = true;
            if (cssText.includes("prefers-color-scheme: dark"))
              hasDarkMediaQuery = true;
            if (
              cssText.includes("#gh-light-mode-only") &&
              cssText.includes("img")
            )
              hasLightImgSelector = true;
            if (
              cssText.includes("#gh-dark-mode-only") &&
              cssText.includes("img")
            )
              hasDarkImgSelector = true;
          }
        } catch (_e) {
          // Ignore cross-origin stylesheet access errors
        }
      }
    }

    expect(hasLightMediaQuery).toBe(true);
    expect(hasDarkMediaQuery).toBe(true);
    expect(hasLightImgSelector).toBe(true);
    expect(hasDarkImgSelector).toBe(true);
  });

  it("toggles #gh-light-mode-only and #gh-dark-mode-only images on manual theme override", async () => {
    setupMockData(content);

    dispose = render(
      () => (
        <Wrapper>
          <ItemDetailModal itemId="test-id" onClose={() => {}} />
        </Wrapper>
      ),
      document.body,
    );

    await expect
      .poll(() => document.querySelector('a[href*="#gh-light-mode-only"] img'))
      .not.toBeNull();

    const lightImg = document.querySelector<HTMLImageElement>(
      'a[href*="#gh-light-mode-only"] img',
    )!;
    const darkImg = document.querySelector<HTMLImageElement>(
      'a[href*="#gh-dark-mode-only"] img',
    )!;

    setThemePreference("dark");
    await expect
      .poll(() => getComputedStyle(darkImg).display)
      .toBe("inline-block");
    expect(getComputedStyle(lightImg).display).toBe("none");

    setThemePreference("light");
    await expect
      .poll(() => getComputedStyle(lightImg).display)
      .toBe("inline-block");
    expect(getComputedStyle(darkImg).display).toBe("none");
  });
});
