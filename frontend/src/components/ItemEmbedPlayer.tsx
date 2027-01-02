import { Show } from "solid-js";
import { css } from "../../styled-system/css";
import type { ItemEmbed } from "../lib/item-db";

const SPEAKERDECK_PLAYER_PATH_RE = /^\/player\/[a-zA-Z0-9_-]+$/;
const DOCSWELL_EMBED_PATH_RE = /^\/slide\/[a-zA-Z0-9_-]+\/embed$/;
const GOOGLE_SLIDES_EMBED_PATH_RE =
  /^\/presentation\/d\/(?:e\/[a-zA-Z0-9_-]+|(?!e\/)[a-zA-Z0-9_-]+)\/embed$/;

/**
 * Validates that an embed URL belongs to an explicitly allowed provider and origin.
 * Extend this registry as additional iframe-based oEmbed providers are supported.
 */
export function getSafeEmbedUrl(embed?: ItemEmbed): string | null {
  if (!embed?.embedUrl || !embed.provider) return null;

  let parsed: URL;
  try {
    parsed = new URL(embed.embedUrl);
  } catch {
    return null;
  }

  if (parsed.protocol !== "https:") return null;

  const host = parsed.hostname.toLowerCase();
  switch (embed.provider) {
    case "speakerdeck": {
      if (host !== "speakerdeck.com" && host !== "www.speakerdeck.com") {
        return null;
      }
      if (!SPEAKERDECK_PLAYER_PATH_RE.test(parsed.pathname)) {
        return null;
      }
      return `https://speakerdeck.com${parsed.pathname}`;
    }
    case "docswell": {
      if (host !== "docswell.com" && host !== "www.docswell.com") {
        return null;
      }
      if (!DOCSWELL_EMBED_PATH_RE.test(parsed.pathname)) {
        return null;
      }
      return `https://www.docswell.com${parsed.pathname}`;
    }
    case "google_slides": {
      if (host !== "docs.google.com") {
        return null;
      }
      if (!GOOGLE_SLIDES_EMBED_PATH_RE.test(parsed.pathname)) {
        return null;
      }
      return `https://docs.google.com${parsed.pathname}`;
    }
    default:
      return null;
  }
}

interface ItemEmbedPlayerProps {
  embed?: ItemEmbed;
  title?: string;
}

export function ItemEmbedPlayer(props: ItemEmbedPlayerProps) {
  const safeUrl = () => getSafeEmbedUrl(props.embed);

  const aspectRatio = () => {
    const width = props.embed?.width;
    const height = props.embed?.height;
    if (width && height && width > 0 && height > 0) {
      return `${width} / ${height}`;
    }
    return "16 / 9";
  };

  const iframeTitle = () =>
    props.title
      ? `Embedded presentation: ${props.title}`
      : "Embedded presentation";

  return (
    <Show when={safeUrl()}>
      {(url) => (
        <div
          data-testid="item-embed-container"
          class={css({
            width: "full",
            maxHeight: "70vh",
            borderRadius: "md",
            overflow: "hidden",
            backgroundColor: "bg.subtle",
            border: "1px solid",
            borderColor: "border.subtle",
            my: "2",
          })}
          style={{
            "aspect-ratio": aspectRatio(),
          }}
        >
          <iframe
            data-testid="item-embed-iframe"
            src={url()}
            title={iframeTitle()}
            loading="lazy"
            allowfullscreen
            referrerpolicy="strict-origin-when-cross-origin"
            sandbox="allow-scripts allow-same-origin allow-popups allow-presentation"
            class={css({
              width: "full",
              height: "full",
              border: "none",
              display: "block",
            })}
          />
        </div>
      )}
    </Show>
  );
}
