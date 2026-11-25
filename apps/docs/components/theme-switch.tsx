"use client";

import { ThemeSwitch } from "fumadocs-ui/layouts/shared/slots/theme-switch";
import type { ComponentProps } from "react";

import { THEME_GROUP } from "./switcher-style";

/** Light, dark and system, drawn as the site's field (same height, radius, border and selected tint). */
export function HelpThemeSwitch({ className, ...props }: ComponentProps<typeof ThemeSwitch>) {
  return (
    <ThemeSwitch
      {...props}
      className={`${className ?? ""} ${THEME_GROUP}`}
      mode="light-dark-system"
    />
  );
}
