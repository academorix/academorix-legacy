"use client";

import { Check, ChevronDown, Globe } from "@gravity-ui/icons";
import { cn } from "@heroui/styles";
import { usePathname } from "next/navigation";
import { useEffect, useId, useRef, useState } from "react";

import { LOCALES, LOCALE_META, localeOfPath, switchLocalePath } from "@/lib/i18n/locale";

import { useSiteCopy } from "../util/site-copy";

/**
 * The header's language menu: a globe, the current language in its own script, and the other
 * languages as plain links to this page in that language (a full load: each locale is its own
 * document with its own `lang` and `dir`). A language is never shown as a flag.
 */
export function LanguageMenu({ className }: { className?: string }) {
  const pathname = usePathname() ?? "/";
  const locale = localeOfPath(pathname);
  const { preferences } = useSiteCopy().settings;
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
    <div ref={root} className={cn("relative", className)}>
      <button
        aria-controls={id}
        aria-expanded={open}
        aria-label={`${preferences.languageLabel}: ${LOCALE_META[locale].label}`}
        className="inline-flex h-10 items-center gap-1.5 rounded-(--radius) px-2.5 text-[15px] font-medium hover:bg-default focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
        type="button"
        onClick={() => setOpen((o) => !o)}
      >
        <Globe aria-hidden="true" className="size-4" />
        <span className="max-[1535px]:hidden" lang={LOCALE_META[locale].htmlLang}>
          {LOCALE_META[locale].label}
        </span>
        <ChevronDown
          aria-hidden="true"
          className={cn("size-3.5 text-muted transition-transform", open && "rotate-180")}
        />
      </button>
      <ul
        className={cn(
          "absolute end-0 top-[calc(100%+6px)] z-50 w-52 rounded-(--radius-lg) bg-overlay p-1.5 shadow-(--overlay-shadow)",
          !open && "hidden",
        )}
        id={id}
      >
        {LOCALES.map((l) => (
          <li key={l}>
            <a
              aria-current={l === locale ? "true" : undefined}
              className={cn(
                "flex min-h-11 items-center gap-2 rounded-(--radius) px-3 text-[15px] hover:bg-default focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus",
                l === locale && "bg-default font-semibold",
              )}
              href={switchLocalePath(pathname, l)}
              hrefLang={LOCALE_META[l].htmlLang}
              lang={LOCALE_META[l].htmlLang}
            >
              <span className="grid size-4 place-items-center">
                {l === locale ? <Check aria-hidden="true" className="size-4 text-mark" /> : null}
              </span>
              {LOCALE_META[l].label}
              <span className="ms-auto text-xs font-medium text-muted uppercase" lang="en">
                {l}
              </span>
            </a>
          </li>
        ))}
      </ul>
    </div>
  );
}
