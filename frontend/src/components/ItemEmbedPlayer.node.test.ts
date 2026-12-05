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
        provider: "unknown",
        embedUrl:
          "https://speakerdeck.com/player/5e21cf20b1c7445aacfa3e574c290467",
      }),
    ).toBeNull();
  });
});
