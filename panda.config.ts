import { defineConfig } from "@pandacss/dev";

export default defineConfig({
  presets: ["@pandacss/preset-base", "@pandacss/preset-panda"],

  // Whether to use css reset
  preflight: true,

  // Where to look for your css declarations
  include: [
    "./frontend/src/**/*.{js,jsx,ts,tsx}",
    "./frontend/pages/**/*.{js,jsx,ts,tsx}",
  ],

  // Files to exclude
  exclude: [],

  // Useful for theme customization
  theme: {
    extend: {
      breakpoints: {
        sm: "640px",
        md: "768px",
        lg: "1024px",
        xl: "1280px",
        "2xl": "1536px",
        xs: "480px",
        itemDetailModal: "960px",
      },
      semanticTokens: {
        colors: {
          bg: {
            canvas: { value: "var(--theme-bg-canvas)" },
            surface: { value: "var(--theme-bg-surface)" },
            subtle: { value: "var(--theme-bg-subtle)" },
            muted: { value: "var(--theme-bg-muted)" },
            hover: { value: "var(--theme-bg-hover)" },
            overlay: { value: "var(--theme-bg-overlay)" },
          },
          fg: {
            default: { value: "var(--theme-fg-default)" },
            secondary: { value: "var(--theme-fg-secondary)" },
            muted: { value: "var(--theme-fg-muted)" },
            subtle: { value: "var(--theme-fg-subtle)" },
            inverted: { value: "var(--theme-fg-inverted)" },
          },
          border: {
            default: { value: "var(--theme-border-default)" },
            subtle: { value: "var(--theme-border-subtle)" },
            strong: { value: "var(--theme-border-strong)" },
          },
          accent: {
            solid: { value: "var(--theme-accent-solid)" },
            hover: { value: "var(--theme-accent-hover)" },
            fg: { value: "var(--theme-accent-fg)" },
            fgStrong: { value: "var(--theme-accent-fg-strong)" },
            subtle: { value: "var(--theme-accent-subtle)" },
            muted: { value: "var(--theme-accent-muted)" },
            border: { value: "var(--theme-accent-border)" },
          },
          danger: {
            solid: { value: "var(--theme-danger-solid)" },
            hover: { value: "var(--theme-danger-hover)" },
            fg: { value: "var(--theme-danger-fg)" },
            subtle: { value: "var(--theme-danger-subtle)" },
            muted: { value: "var(--theme-danger-muted)" },
            border: { value: "var(--theme-danger-border)" },
          },
          warning: {
            fg: { value: "var(--theme-warning-fg)" },
            subtle: { value: "var(--theme-warning-subtle)" },
            border: { value: "var(--theme-warning-border)" },
          },
          success: {
            solid: { value: "var(--theme-success-solid)" },
            fg: { value: "var(--theme-success-fg)" },
            subtle: { value: "var(--theme-success-subtle)" },
            border: { value: "var(--theme-success-border)" },
          },
        },
      },
    },
  },

  // The output directory for your css system
  outdir: "frontend/styled-system",
});
