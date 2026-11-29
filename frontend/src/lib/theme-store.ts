import { createMemo, createSignal } from "solid-js";
import { STORAGE_KEYS } from "./storage-utils";

export type ThemePreference = "auto" | "light" | "dark";
export type ResolvedTheme = "light" | "dark";

const DARK_MEDIA_QUERY = "(prefers-color-scheme: dark)";

function parseStoredTheme(value: string | null): ThemePreference {
  if (value === "light" || value === "dark") {
    return value;
  }
  return "auto";
}

function readStoredTheme(): ThemePreference {
  try {
    return parseStoredTheme(localStorage.getItem(STORAGE_KEYS.THEME));
  } catch {
    return "auto";
  }
}

function writeStoredTheme(preference: ThemePreference): void {
  try {
    if (preference === "auto") {
      localStorage.removeItem(STORAGE_KEYS.THEME);
    } else {
      localStorage.setItem(STORAGE_KEYS.THEME, preference);
    }
  } catch (error) {
    console.error("Failed to persist theme preference:", error);
  }
}

function readSystemTheme(): ResolvedTheme {
  if (
    typeof window === "undefined" ||
    typeof window.matchMedia !== "function"
  ) {
    return "light";
  }
  return window.matchMedia(DARK_MEDIA_QUERY).matches ? "dark" : "light";
}

function applyColorSchemeMeta(preference: ThemePreference): void {
  if (typeof document === "undefined") {
    return;
  }
  const content = preference === "auto" ? "light dark" : preference;
  let meta = document.querySelector<HTMLMetaElement>(
    'meta[name="color-scheme"]',
  );
  if (!meta) {
    meta = document.createElement("meta");
    meta.name = "color-scheme";
    document.head.appendChild(meta);
  }
  meta.content = content;
}

const [themePreferenceSignal, setThemePreferenceSignal] =
  createSignal<ThemePreference>("auto");
const [systemThemeSignal, setSystemThemeSignal] =
  createSignal<ResolvedTheme>("light");

export const themePreference = themePreferenceSignal;
export const systemTheme = systemThemeSignal;
export const resolvedTheme = createMemo<ResolvedTheme>(() => {
  const pref = themePreferenceSignal();
  return pref === "auto" ? systemThemeSignal() : pref;
});

export function setThemePreference(preference: ThemePreference): void {
  setThemePreferenceSignal(preference);
  applyColorSchemeMeta(preference);
  writeStoredTheme(preference);
}

let activeCleanup: (() => void) | undefined;

export function initThemeStore(): () => void {
  activeCleanup?.();

  const initialPref = readStoredTheme();
  setThemePreferenceSignal(initialPref);
  setSystemThemeSignal(readSystemTheme());
  applyColorSchemeMeta(initialPref);

  const cleanups: Array<() => void> = [];

  if (typeof window !== "undefined") {
    if (typeof window.matchMedia === "function") {
      const mql = window.matchMedia(DARK_MEDIA_QUERY);
      const handleMediaChange = (event: MediaQueryListEvent) => {
        setSystemThemeSignal(event.matches ? "dark" : "light");
      };
      mql.addEventListener("change", handleMediaChange);
      cleanups.push(() => mql.removeEventListener("change", handleMediaChange));
    }

    const handleStorage = (event: StorageEvent) => {
      if (event.key !== STORAGE_KEYS.THEME && event.key !== null) {
        return;
      }
      const nextPref = parseStoredTheme(event.newValue);
      setThemePreferenceSignal(nextPref);
      applyColorSchemeMeta(nextPref);
    };
    window.addEventListener("storage", handleStorage);
    cleanups.push(() => window.removeEventListener("storage", handleStorage));
  }

  const cleanup = () => {
    for (const fn of cleanups) {
      fn();
    }
    if (activeCleanup === cleanup) {
      activeCleanup = undefined;
    }
  };
  activeCleanup = cleanup;
  return cleanup;
}

if (typeof window !== "undefined") {
  initThemeStore();
}
