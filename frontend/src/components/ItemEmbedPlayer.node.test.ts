import { describe, expect, it } from "vitest";
import { getSafeEmbedUrl } from "./ItemEmbedPlayer";

describe("getSafeEmbedUrl", () => {
  it("accepts canonical speakerdeck player URLs", () => {
    expect(
      getSafeEmbedUrl({
        provider: "speakerdeck",
        embedUrl:
          "https://speakerdeck.com/player/5e21cf20b1c7445aacfa3e574c290467",
      }),
    ).toBe("https://speakerdeck.com/player/5e21cf20b1c7445aacfa3e574c290467");

    expect(
      getSafeEmbedUrl({
        provider: "speakerdeck",
        embedUrl:
          "https://www.speakerdeck.com/player/22fe7ad589e24a3ab058e41337ff2573?slide=2",
      }),
    ).toBe("https://speakerdeck.com/player/22fe7ad589e24a3ab058e41337ff2573");
  });

  it("accepts canonical docswell slide embed URLs", () => {
    expect(
      getSafeEmbedUrl({
        provider: "docswell",
        embedUrl: "https://www.docswell.com/slide/LK7J5V/embed",
      }),
    ).toBe("https://www.docswell.com/slide/LK7J5V/embed");

    expect(
      getSafeEmbedUrl({
        provider: "docswell",
        embedUrl: "https://docswell.com/slide/5N1Y47/embed?page=2",
      }),
    ).toBe("https://www.docswell.com/slide/5N1Y47/embed");
  });

  it("accepts canonical google slides embed URLs", () => {
    expect(
      getSafeEmbedUrl({
        provider: "google_slides",
        embedUrl:
          "https://docs.google.com/presentation/d/1AbCdEfGhIjKlMnOpQrStUvWxYz0123456789/embed",
      }),
    ).toBe(
      "https://docs.google.com/presentation/d/1AbCdEfGhIjKlMnOpQrStUvWxYz0123456789/embed",
    );

    expect(
      getSafeEmbedUrl({
        provider: "google_slides",
        embedUrl:
          "https://docs.google.com/presentation/d/e/2PACX-1vTestPublishedId_123/embed?start=false",
      }),
    ).toBe(
      "https://docs.google.com/presentation/d/e/2PACX-1vTestPublishedId_123/embed",
    );
  });

  it("rejects non-https, unknown providers, or invalid paths", () => {
    expect(getSafeEmbedUrl(undefined)).toBeNull();
    expect(
      getSafeEmbedUrl({
        provider: "speakerdeck",
        embedUrl:
          "http://speakerdeck.com/player/5e21cf20b1c7445aacfa3e574c290467",
      }),
    ).toBeNull();
    expect(
      getSafeEmbedUrl({
        provider: "speakerdeck",
        embedUrl:
          "https://evil.example/player/5e21cf20b1c7445aacfa3e574c290467",
      }),
    ).toBeNull();
    expect(
      getSafeEmbedUrl({
        provider: "speakerdeck",
        embedUrl: "https://speakerdeck.com/alice/my-talk",
      }),
    ).toBeNull();
    expect(
      getSafeEmbedUrl({
        provider: "docswell",
        embedUrl: "https://www.docswell.com/s/ku-suke/LK7J5V-hello-docswell",
      }),
    ).toBeNull();
    expect(
      getSafeEmbedUrl({
        provider: "docswell",
        embedUrl: "https://evil.example/slide/LK7J5V/embed",
      }),
    ).toBeNull();
    expect(
      getSafeEmbedUrl({
        provider: "google_slides",
        embedUrl:
          "https://docs.google.com/presentation/d/1AbCdEfGhIjKlMnOp/edit",
      }),
    ).toBeNull();
    expect(
      getSafeEmbedUrl({
        provider: "google_slides",
        embedUrl: "https://docs.google.com/presentation/d/e/embed",
      }),
    ).toBeNull();
    expect(
      getSafeEmbedUrl({
        provider: "google_slides",
        embedUrl: "https://docs.google.com/document/d/1AbCdEfGhIjKlMnOp/embed",
      }),
    ).toBeNull();
    expect(
      getSafeEmbedUrl({
        provider: "google_slides",
        embedUrl: "https://evil.example/presentation/d/1AbCdEfGhIjKlMnOp/embed",
      }),
    ).toBeNull();
    expect(
      getSafeEmbedUrl({
        provider: "unknown",
        embedUrl:
          "https://speakerdeck.com/player/5e21cf20b1c7445aacfa3e574c290467",
      }),
    ).toBeNull();
  });
});
