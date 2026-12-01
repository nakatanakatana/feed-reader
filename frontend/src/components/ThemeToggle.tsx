import { css } from "../../styled-system/css";
import {
  setThemePreference,
  systemTheme,
  type ThemePreference,
  themePreference,
} from "../lib/theme-store";
import { MonitorIcon, MoonIcon, SunIcon } from "./ui/Icons";

export function ThemeToggle() {
  const options = (): Array<{
    value: ThemePreference;
    label: string;
    icon: () => ReturnType<typeof MonitorIcon>;
  }> => [
    {
      value: "auto",
      label: `Auto theme (currently ${systemTheme()})`,
      icon: () => <MonitorIcon size={15} />,
    },
    {
      value: "light",
      label: "Light theme",
      icon: () => <SunIcon size={15} />,
    },
    {
      value: "dark",
      label: "Dark theme",
      icon: () => <MoonIcon size={15} />,
    },
  ];

  const groupStyle = css({
    display: "inline-flex",
    alignItems: "center",
    gap: "0.5",
    padding: "0.5",
    borderRadius: "md",
    backgroundColor: "bg.muted",
    borderWidth: "1px",
    borderStyle: "solid",
    borderColor: "border.default",
    flexShrink: 0,
  });

  const buttonBase = css({
    display: "inline-flex",
    alignItems: "center",
    justifyContent: "center",
    width: "7",
    height: "7",
    borderRadius: "sm",
    border: "none",
    cursor: "pointer",
    transition: "background-color 0.15s, color 0.15s",
    _focusVisible: {
      outline: "2px solid",
      outlineColor: "accent.solid",
      outlineOffset: "1px",
    },
  });

  const activeButtonStyle = css({
    backgroundColor: "bg.surface",
    color: "fg.default",
    boxShadow: "xs",
  });

  const inactiveButtonStyle = css({
    backgroundColor: "transparent",
    color: "fg.muted",
    _hover: {
      color: "fg.default",
    },
  });

  return (
    <div role="group" aria-label="Theme" class={groupStyle}>
      {options().map((option) => {
        const isSelected = () => themePreference() === option.value;
        return (
          <button
            type="button"
            data-theme-option={option.value}
            aria-label={option.label}
            title={option.label}
            aria-pressed={isSelected() ? "true" : "false"}
            onClick={() => setThemePreference(option.value)}
            class={`${buttonBase} ${
              isSelected() ? activeButtonStyle : inactiveButtonStyle
            }`}
          >
            {option.icon()}
          </button>
        );
      })}
    </div>
  );
}
