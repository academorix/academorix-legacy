"use client";

import { cn } from "@heroui/styles";
import { usePathname } from "next/navigation";

import { LOCALE_META, localeOfPath, switchLocalePath } from "@/lib/i18n/locale";
import { ui } from "@/lib/i18n/ui";

import { linkFocus } from "./nav-utils";

/**
 * Link to this page in the other language. A plain `<a>`: EN and AR are separate root layouts
 * (`lang`/`dir` differ), so the switch is a full document load by design.
 */
export function LanguageSwitch({ className }: { className?: string }) {
  const pathname = usePathname() ?? "/";
  const locale = localeOfPath(pathname);
  const other = locale === "ar" ? "en" : "ar";
  const t = ui(locale);
  return (
    <a
      aria-label={t.switchToLabel}
      className={cn(
        "inline-flex h-10 items-center rounded-(--radius) px-2 text-sm font-semibold whitespace-nowrap hover:text-mark",
        linkFocus,
        className,
      )}
      href={switchLocalePath(pathname, other)}
      hrefLang={LOCALE_META[other].htmlLang}
      lang={LOCALE_META[other].htmlLang}
    >
      {t.switchTo}
    </a>
  );
}
