import { render } from "@solidjs/web";
import { flush } from "solid-js";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { STORAGE_KEYS } from "../lib/storage-utils";
import { initThemeStore } from "../lib/theme-store";
import { ThemeToggle } from "./ThemeToggle";

describe("ThemeToggle", () => {
  let dispose: (() => void) | undefined;
  let cleanupTheme: (() => void) | undefined;

  beforeEach(() => {
    localStorage.clear();
    document.body.innerHTML = "";
    const meta = document.querySelector<HTMLMetaElement>(
      'meta[name="color-scheme"]',
    );
    if (meta) {
      meta.content = "light dark";
    }
    cleanupTheme = initThemeStore();
    flush();
  });

  afterEach(() => {
    dispose?.();
    dispose = undefined;
    cleanupTheme?.();
    cleanupTheme = undefined;
    document.body.innerHTML = "";
  });

  it("renders a 3-button segmented control with Auto selected by default", () => {
    dispose = render(() => <ThemeToggle />, document.body);
    flush();

    const group = document.querySelector('[role="group"][aria-label="Theme"]');
    expect(group).not.toBeNull();

    const autoBtn = document.querySelector<HTMLButtonElement>(
      'button[data-theme-option="auto"]',
    );
    const lightBtn = document.querySelector<HTMLButtonElement>(
      'button[data-theme-option="light"]',
    );
    const darkBtn = document.querySelector<HTMLButtonElement>(
      'button[data-theme-option="dark"]',
    );

    expect(autoBtn).not.toBeNull();
    expect(lightBtn).not.toBeNull();
    expect(darkBtn).not.toBeNull();

    expect(autoBtn?.getAttribute("aria-pressed")).toBe("true");
    expect(lightBtn?.getAttribute("aria-pressed")).toBe("false");
    expect(darkBtn?.getAttribute("aria-pressed")).toBe("false");
    expect(autoBtn?.getAttribute("aria-label")).toMatch(
      /Auto theme \(currently (light|dark)\)/,
    );
  });

  it("switches between dark, light, and auto when buttons are clicked", () => {
    dispose = render(() => <ThemeToggle />, document.body);
    flush();

    const autoBtn = document.querySelector<HTMLButtonElement>(
      'button[data-theme-option="auto"]',
    )!;
    const lightBtn = document.querySelector<HTMLButtonElement>(
      'button[data-theme-option="light"]',
    )!;
    const darkBtn = document.querySelector<HTMLButtonElement>(
      'button[data-theme-option="dark"]',
    )!;

    darkBtn.click();
    flush();
    expect(darkBtn.getAttribute("aria-pressed")).toBe("true");
    expect(autoBtn.getAttribute("aria-pressed")).toBe("false");
    expect(localStorage.getItem(STORAGE_KEYS.THEME)).toBe("dark");
    expect(
      document
        .querySelector('meta[name="color-scheme"]')
        ?.getAttribute("content"),
    ).toBe("dark");

    lightBtn.click();
    flush();
    expect(lightBtn.getAttribute("aria-pressed")).toBe("true");
    expect(darkBtn.getAttribute("aria-pressed")).toBe("false");
    expect(localStorage.getItem(STORAGE_KEYS.THEME)).toBe("light");
    expect(
      document
        .querySelector('meta[name="color-scheme"]')
        ?.getAttribute("content"),
    ).toBe("light");

    autoBtn.click();
    flush();
    expect(autoBtn.getAttribute("aria-pressed")).toBe("true");
    expect(lightBtn.getAttribute("aria-pressed")).toBe("false");
    expect(localStorage.getItem(STORAGE_KEYS.THEME)).toBeNull();
    expect(
      document
        .querySelector('meta[name="color-scheme"]')
        ?.getAttribute("content"),
    ).toBe("light dark");
  });
});
