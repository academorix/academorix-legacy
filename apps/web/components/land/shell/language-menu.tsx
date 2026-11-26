"use client";

import { cn } from "@heroui/styles";

import { LanguageSwitch } from "../util/preferences/language-switch";

/**
 * The header's language control: the shared switcher (`@academorix/i18n/web`) as the quiet
 * bordered control, globe and the current language in its own name, never lime. The plain public
 * shell finds it by `[data-shell-lang]` (styles/land/flows.css) and keeps it at every width.
 */
export function LanguageMenu({ className }: { className?: string }) {
  return (
    <div className={cn("relative", className)} data-shell-lang="">
      <LanguageSwitch variant="header" />
    </div>
  );
}
