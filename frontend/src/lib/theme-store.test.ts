import { flush } from "solid-js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { STORAGE_KEYS } from "./storage-utils";
import {
  initThemeStore,
  resolvedTheme,
  setThemePreference,
  systemTheme,
  themePreference,
} from "./theme-store";

type MediaQueryListener = (event: MediaQueryListEvent) => void;

function createMockMatchMedia(initialDark: boolean) {
  let matches = initialDark;
  const listeners = new Set<MediaQueryListener>();

  const mql = {
    get matches() {
      return matches;
    },
    media: "(prefers-color-scheme: dark)",
    onchange: null,
    addEventListener: vi.fn((type: string, cb: MediaQueryListener) => {
      if (type === "change") listeners.add(cb);
    }),
    removeEventListener: vi.fn((type: string, cb: MediaQueryListener) => {
      if (type === "change") listeners.delete(cb);
    }),
    addListener: vi.fn(),
    removeListener: vi.fn(),
    dispatchEvent: vi.fn(),
  };

  const mock = vi.fn().mockReturnValue(mql);

  return {
    mock,
    setDark(nextDark: boolean) {
      matches = nextDark;
      const event = {
        matches: nextDark,
        media: mql.media,
      } as MediaQueryListEvent;
      for (const listener of listeners) {
        listener(event);
      }
    },
  };
}

describe("theme-store", () => {
  let mockMedia: ReturnType<typeof createMockMatchMedia>;
  let cleanup: (() => void) | undefined;

  beforeEach(() => {
    localStorage.clear();
    document.head.innerHTML =
      '<meta name="color-scheme" content="light dark" />';
    mockMedia = createMockMatchMedia(false);
    vi.stubGlobal("matchMedia", mockMedia.mock);
  });

  afterEach(() => {
    cleanup?.();
    cleanup = undefined;
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("defaults to auto mode following the system theme", () => {
    cleanup = initThemeStore();
    flush();

    expect(themePreference()).toBe("auto");
    expect(systemTheme()).toBe("light");
    expect(resolvedTheme()).toBe("light");
    expect(
      document
        .querySelector('meta[name="color-scheme"]')
        ?.getAttribute("content"),
    ).toBe("light dark");
  });

  it("initializes from stored dark preference in localStorage", () => {
    localStorage.setItem(STORAGE_KEYS.THEME, "dark");
    cleanup = initThemeStore();
    flush();

    expect(themePreference()).toBe("dark");
    expect(resolvedTheme()).toBe("dark");
    expect(
      document
        .querySelector('meta[name="color-scheme"]')
        ?.getAttribute("content"),
    ).toBe("dark");
  });

  it("falls back to auto when localStorage contains an invalid value", () => {
    localStorage.setItem(STORAGE_KEYS.THEME, "sepia");
    cleanup = initThemeStore();
    flush();

    expect(themePreference()).toBe("auto");
    expect(
      document
        .querySelector('meta[name="color-scheme"]')
        ?.getAttribute("content"),
    ).toBe("light dark");
  });

  it("updates signal, meta tag, and localStorage when switching themes", () => {
    cleanup = initThemeStore();

    setThemePreference("dark");
    flush();
    expect(themePreference()).toBe("dark");
    expect(resolvedTheme()).toBe("dark");
    expect(localStorage.getItem(STORAGE_KEYS.THEME)).toBe("dark");
    expect(
      document
        .querySelector('meta[name="color-scheme"]')
        ?.getAttribute("content"),
    ).toBe("dark");

    setThemePreference("light");
    flush();
    expect(themePreference()).toBe("light");
    expect(resolvedTheme()).toBe("light");
    expect(localStorage.getItem(STORAGE_KEYS.THEME)).toBe("light");
    expect(
      document
        .querySelector('meta[name="color-scheme"]')
        ?.getAttribute("content"),
    ).toBe("light");

    setThemePreference("auto");
    flush();
    expect(themePreference()).toBe("auto");
    expect(localStorage.getItem(STORAGE_KEYS.THEME)).toBeNull();
    expect(
      document
        .querySelector('meta[name="color-scheme"]')
        ?.getAttribute("content"),
    ).toBe("light dark");
  });

  it("still applies theme in memory and DOM when localStorage throws", () => {
    cleanup = initThemeStore();
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("QuotaExceededError");
    });

    setThemePreference("dark");
    flush();

    expect(themePreference()).toBe("dark");
    expect(
      document
        .querySelector('meta[name="color-scheme"]')
        ?.getAttribute("content"),
    ).toBe("dark");
  });

  it("reacts to OS theme changes in auto mode without clearing explicit overrides", () => {
    cleanup = initThemeStore();
    flush();
    expect(resolvedTheme()).toBe("light");

    mockMedia.setDark(true);
    flush();
    expect(systemTheme()).toBe("dark");
    expect(resolvedTheme()).toBe("dark");

    // Pin to dark explicitly; changing OS to dark and back to light must keep dark pinned
    setThemePreference("dark");
    flush();
    mockMedia.setDark(false);
    flush();

    expect(systemTheme()).toBe("light");
    expect(themePreference()).toBe("dark");
    expect(resolvedTheme()).toBe("dark");
    expect(localStorage.getItem(STORAGE_KEYS.THEME)).toBe("dark");
  });

  it("syncs theme preference across tabs via storage events", () => {
    cleanup = initThemeStore();
    flush();

    window.dispatchEvent(
      new StorageEvent("storage", {
        key: STORAGE_KEYS.THEME,
        newValue: "dark",
      }),
    );
    flush();

    expect(themePreference()).toBe("dark");
    expect(
      document
        .querySelector('meta[name="color-scheme"]')
        ?.getAttribute("content"),
    ).toBe("dark");

    window.dispatchEvent(
      new StorageEvent("storage", {
        key: STORAGE_KEYS.THEME,
        newValue: null,
      }),
    );
    flush();

    expect(themePreference()).toBe("auto");
    expect(
      document
        .querySelector('meta[name="color-scheme"]')
        ?.getAttribute("content"),
    ).toBe("light dark");
  });
});
