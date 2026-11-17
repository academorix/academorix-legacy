"use client";

import { Check, ChevronDown } from "@gravity-ui/icons";
import { cn } from "@heroui/styles";
import { usePathname } from "next/navigation";
import { useEffect, useId, useRef, useState } from "react";

import { LOCALES, LOCALE_META, localeOfPath, switchLocalePath } from "@/lib/i18n/locale";

import { Status } from "../kit/base";
import { useSiteCopy } from "../util/site-copy";

/**
 * The header's language menu (LandNavMega, 15 Nov): the current language as a word in its own
 * script with a chevron, a quiet button; the other languages as plain links to this page in that language (a full load: each locale is its own
 * document with its own `lang` and `dir`). A language is never shown as a flag. Fifteen languages:
 * the list scrolls on a short screen, and a language no native reader has read yet carries a
 * "Beta" chip (`siteSettings.land.status.beta`, in the page's language).
 */
export function LanguageMenu({ className }: { className?: string }) {
  const pathname = usePathname() ?? "/";
  const locale = localeOfPath(pathname);
  const { preferences, land } = useSiteCopy().settings;
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const id = useId();

  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      if (!root.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      setOpen(false);
      root.current?.querySelector("button")?.focus();
    };
    document.addEventListener("pointerdown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  return (
    <div
      ref={root}
      className={cn("relative", className)}
      data-shell-lang=""
      // Tab out of the list onto another element closes it (focus never stays behind an open menu).
      onBlur={(e) => {
        const to = e.relatedTarget as Node | null;
        if (open && to && !root.current?.contains(to)) setOpen(false);
      }}
    >
      <button
        aria-controls={id}
        aria-expanded={open}
        aria-label={`${preferences.languageLabel}: ${LOCALE_META[locale].label}`}
        className="inline-flex h-10 items-center gap-1.5 rounded-(--radius) px-2.5 text-[15px] font-medium hover:bg-default active:bg-surface-tertiary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
        type="button"
        onClick={() => setOpen((o) => !o)}
      >
        <span lang={LOCALE_META[locale].htmlLang}>{LOCALE_META[locale].label}</span>
        <ChevronDown
          aria-hidden="true"
          className={cn("size-3.5 text-muted transition-transform", open && "rotate-180")}
        />
      </button>
      <ul
        className={cn(
          "absolute end-0 top-[calc(100%+8px)] z-50 max-h-[min(32rem,calc(100dvh-5rem))] w-max min-w-full flex-col gap-1 overflow-y-auto overscroll-contain rounded-(--radius-lg) bg-overlay p-1.5 shadow-(--overlay-shadow)",
          open ? "flex" : "hidden",
        )}
        id={id}
      >
        {LOCALES.map((l) => (
          <li key={l}>
            <a
              aria-current={l === locale ? "true" : undefined}
              className={cn(
                "flex min-h-10 items-center gap-2 rounded-(--radius) ps-3 pe-4 text-[15px] focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus",
                // Selected carries its mark (tint + check); hovered only the lighter surface.
                l === locale
                  ? "bg-accent-soft font-semibold text-accent-soft-foreground"
                  : "hover:bg-default active:bg-surface-tertiary",
              )}
              href={switchLocalePath(pathname, l)}
              hrefLang={LOCALE_META[l].htmlLang}
              lang={LOCALE_META[l].htmlLang}
              // Keep the query and the #section when the language changes (the href alone drops them).
              onClick={(e) => {
                const { search, hash } = window.location;
                if (!search && !hash) return;
                e.preventDefault();
                window.location.assign(`${switchLocalePath(pathname, l)}${search}${hash}`);
              }}
            >
              <span className="grid size-4 place-items-center">
                {l === locale ? <Check aria-hidden="true" className="size-4 text-mark" /> : null}
              </span>
              {LOCALE_META[l].label}
              {LOCALE_META[l].beta ? (
                <Status className="ms-auto" kind="beta">
                  {land.status.beta}
                </Status>
              ) : null}
            </a>
          </li>
        ))}
      </ul>
    </div>
  );
}
