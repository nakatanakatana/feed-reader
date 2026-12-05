import type { JSX } from "@solidjs/web";
import { render } from "@solidjs/web";
import { QueryClientProvider } from "@tanstack/solid-query";
import { HttpResponse, http } from "msw";
import { afterEach, describe, expect, it, vi } from "vitest";
import { page } from "vitest/browser";
import { queryClient } from "../lib/query";
import { ToastProvider } from "../lib/toast";
import { worker } from "../mocks/browser";
import { ItemDetailModal } from "./ItemDetailModal";

describe("ItemDetailModal Embed", () => {
  let dispose: () => void;

  afterEach(() => {
    if (dispose) dispose();
    document.body.innerHTML = "";
    queryClient.clear();
    vi.clearAllMocks();
  });

  const Wrapper = (props: { children: JSX.Element }) => (
    <QueryClientProvider client={queryClient}>
      <ToastProvider>{props.children}</ToastProvider>
    </QueryClientProvider>
  );

  it("renders a Speaker Deck iframe embed and hides duplicate hero image", async () => {
    worker.use(
      http.get("*/api/v2/items/:id", () =>
        HttpResponse.json({
          item: {
            id: "speakerdeck-item-1",
            title: "Modern Go Slides",
            description: "Talk description",
            publishedAt: "2026-03-01T00:00:00Z",
            createdAt: "2026-03-01T00:00:00Z",
            author: "Alice",
            url: "https://speakerdeck.com/alice/modern-go",
            feedId: "feed-1",
            isRead: false,
            imageUrl:
              "https://files.speakerdeck.com/presentations/5e21cf20b1c7445aacfa3e574c290467/slide_0.jpg",
            categories: "",
            embed: {
              provider: "speakerdeck",
              embedUrl:
                "https://speakerdeck.com/player/5e21cf20b1c7445aacfa3e574c290467",
              width: 560,
              height: 314,
            },
          },
        }),
      ),
    );

    dispose = render(
      () => (
        <Wrapper>
          <ItemDetailModal itemId="speakerdeck-item-1" onClose={() => {}} />
        </Wrapper>
      ),
      document.body,
    );

    await expect
      .element(page.getByText("Modern Go Slides"))
      .toBeInTheDocument();

    const iframe = document.querySelector<HTMLIFrameElement>(
      'iframe[data-testid="item-embed-iframe"]',
    );
    expect(iframe).not.toBeNull();
    expect(iframe?.getAttribute("src")).toBe(
      "https://speakerdeck.com/player/5e21cf20b1c7445aacfa3e574c290467",
    );
    expect(iframe?.getAttribute("title")).toBe(
      "Embedded presentation: Modern Go Slides",
    );

    // Duplicate hero image outside content should not be rendered when embed is shown
    const heroImg = document.querySelector(
      'img[src="https://files.speakerdeck.com/presentations/5e21cf20b1c7445aacfa3e574c290467/slide_0.jpg"]',
    );
    expect(heroImg).toBeNull();
  });

  it("ignores unsafe or untrusted embed URLs and falls back to normal content", async () => {
    worker.use(
      http.get("*/api/v2/items/:id", () =>
        HttpResponse.json({
          item: {
            id: "unsafe-embed-item",
            title: "Untrusted Embed",
            description: "Fallback body text",
            publishedAt: "2026-03-01T00:00:00Z",
            createdAt: "2026-03-01T00:00:00Z",
            author: "Bob",
            url: "https://speakerdeck.com/bob/unsafe",
            feedId: "feed-1",
            isRead: false,
            imageUrl: "",
            categories: "",
            embed: {
              provider: "speakerdeck",
              embedUrl: "https://evil.example/player/12345",
              width: 560,
              height: 314,
            },
          },
        }),
      ),
    );

    dispose = render(
      () => (
        <Wrapper>
          <ItemDetailModal itemId="unsafe-embed-item" onClose={() => {}} />
        </Wrapper>
      ),
      document.body,
    );

    await expect
      .element(page.getByText("Fallback body text"))
      .toBeInTheDocument();
    expect(
      document.querySelector('iframe[data-testid="item-embed-iframe"]'),
    ).toBeNull();
  });
});
