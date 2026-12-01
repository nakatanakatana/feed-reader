import { createSignal, For, Show } from "solid-js";
import { css } from "../../styled-system/css";
import { flex, stack } from "../../styled-system/patterns";
import { feedsImportOpml } from "../lib/api/generated/client/feedsImportOpml";
import { mapImportOpmlRequest } from "../lib/api/mutation-mappers";
import { queryClient } from "../lib/query";
import { ActionButton } from "./ui/ActionButton";
import { LoadingState } from "./ui/LoadingState";
import { Modal } from "./ui/Modal";

interface ImportOpmlModalProps {
  isOpen: boolean;
  onClose: () => void;
}

interface ImportFailedFeed {
  url: string;
  errorMessage: string;
}

interface ImportResult {
  total: number;
  success: number;
  skipped: number;
  failedFeeds: ImportFailedFeed[];
}

export function ImportOpmlModal(props: ImportOpmlModalProps) {
  const [isPending, setIsPending] = createSignal(false);
  const [error, setError] = createSignal<string | null>(null);
  const [result, setResult] = createSignal<ImportResult | null>(null);

  const handleFileChange = async (e: Event) => {
    const input = e.target;
    if (!(input instanceof HTMLInputElement)) return;
    const file = input.files?.[0];
    if (!file) return;

    setIsPending(true);
    setError(null);
    setResult(null);

    try {
      const reader = new FileReader();
      const content = await new Promise<Uint8Array>((resolve, reject) => {
        reader.onload = () => {
          if (!(reader.result instanceof ArrayBuffer)) {
            reject(new Error("Failed to read OPML file"));
            return;
          }
          resolve(new Uint8Array(reader.result));
        };
        reader.onerror = reject;
        reader.readAsArrayBuffer(file);
      });

      const res = await feedsImportOpml({
        body: mapImportOpmlRequest(content),
      });
      setResult({
        total: res.total,
        success: res.success,
        skipped: res.skipped,
        failedFeeds: res.failedFeeds.map((f) => ({
          url: f.url,
          errorMessage: f.errorMessage,
        })),
      });

      // Invalidate feeds list query
      queryClient.invalidateQueries({ queryKey: ["feeds"] });
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to import OPML");
    } finally {
      setIsPending(false);
      // Reset input
      input.value = "";
    }
  };

  return (
    <Modal
      isOpen={props.isOpen}
      onClose={props.onClose}
      size="standard"
      title="Import OPML"
      disableBackdropClose={isPending()}
      ariaLabel="Import OPML"
    >
      <Show when={!result() && !isPending()}>
        <p class={css({ color: "fg.muted", fontSize: "sm" })}>
          Select an .opml or .xml file to import your feed subscriptions.
        </p>
        <input
          type="file"
          accept=".opml,.xml"
          onChange={handleFileChange}
          class={css({
            width: "full",
            padding: "2",
            border: "1px dashed",
            borderColor: "border.strong",
            borderRadius: "md",
            cursor: "pointer",
          })}
        />
      </Show>

      <Show when={isPending()}>
        <LoadingState label="Processing OPML file..." />
      </Show>

      <Show when={error()}>
        <p class={css({ color: "danger.fg", fontSize: "sm" })}>
          Error: {error()}
        </p>
      </Show>

      <Show when={result()}>
        {(res) => (
          <div class={stack({ gap: "4" })}>
            <div
              class={css({
                padding: "3",
                backgroundColor: "accent.subtle",
                borderRadius: "md",
                border: "1px solid",
                borderColor: "accent.border",
              })}
            >
              <p
                class={css({
                  fontWeight: "bold",
                  color: "accent.fgStrong",
                  marginBottom: "2",
                })}
              >
                Import Summary
              </p>
              <ul
                class={flex({
                  gap: "4",
                  fontSize: "sm",
                  color: "accent.fgStrong",
                  flexWrap: "wrap",
                })}
              >
                <li>Total: {res().total}</li>
                <li>Success: {res().success}</li>
                <li>Skipped: {res().skipped}</li>
                <li>Failed: {res().failedFeeds.length}</li>
              </ul>
            </div>

            <Show when={res().failedFeeds.length > 0}>
              <div class={stack({ gap: "2" })}>
                <p
                  class={css({
                    fontSize: "sm",
                    fontWeight: "bold",
                    color: "danger.fg",
                  })}
                >
                  Failed Items
                </p>
                <div
                  class={stack({
                    gap: "2",
                    maxHeight: "60",
                    overflowY: "auto",
                    padding: "1",
                  })}
                >
                  <For each={res().failedFeeds}>
                    {(failed) => (
                      <div
                        class={css({
                          padding: "3",
                          border: "1px solid",
                          borderColor: "danger.border",
                          borderRadius: "md",
                          backgroundColor: "danger.subtle",
                        })}
                      >
                        <p
                          class={css({
                            fontSize: "xs",
                            fontWeight: "medium",
                            color: "danger.fg",
                            wordBreak: "break-all",
                          })}
                        >
                          {failed.url}
                        </p>
                        <p
                          class={css({
                            fontSize: "xs",
                            color: "danger.fg",
                            marginTop: "1",
                          })}
                        >
                          {failed.errorMessage}
                        </p>
                      </div>
                    )}
                  </For>
                </div>
              </div>
            </Show>

            <ActionButton variant="primary" onClick={props.onClose}>
              Done
            </ActionButton>
          </div>
        )}
      </Show>
    </Modal>
  );
}
