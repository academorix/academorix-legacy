"use client";

import { Check, Display, Globe, Moon, Sun } from "@gravity-ui/icons";
import { useTheme } from "next-themes";
import { usePathname } from "next/navigation";
import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { createPortal } from "react-dom";

import { COPY } from "@/lib/copy";
import { LANG_META, LANGS, type Lang } from "@/lib/i18n";

/** The list shows at most 8 rows of 40 px (`sm:max-h-80`), then scrolls inside (the spec, Brand). */
/** More than seven options means searchable (the spec's rule); a shorter list is a plain list. */
const SEARCH_ABOVE = 7;
const PANEL_WIDTH = 300;

/** `/en/x#y` → the same article in `to`. Each language is its own root layout: a full load. */
function pathInLang(pathname: string, to: Lang): string {
  const rest = pathname.replace(/^\/(en|ar|ru)(?=\/|$)/, "");
  return `/${to}${rest}`;
}

type Option = { code: Lang; native: string; translated: string | null; haystack: string };

function normalise(value: string): string {
  return value.toLocaleLowerCase().normalize("NFKD").replace(/\p{M}/gu, "");
}

/** The browser's language when it is one of ours, for the "Suggested" group. */
function deviceLang(): Lang | null {
  if (typeof navigator === "undefined") return null;
  const base = navigator.language.toLowerCase().split("-")[0];
  return LANGS.find((l) => l === base) ?? null;
}

/**
 * The one language switcher (docs: LANGUAGE-SWITCHER-SPEC.md): a quiet secondary trigger with a
 * globe and the current language in its own name; a list with a search field first (when there
 * are more than seven languages), a "Suggested" group, then "All languages"; each row the native
 * name, then the name in the current language, muted. The current row has the lime check at the
 * inline-end edge and the slanted bar at the inline-start edge, the only lime in the list. No
 * flags, no regions. On the phone the list is a full-height sheet with the search fixed on top.
 * To be replaced by frontend-shared's component once it lands.
 */
export function LanguageSwitch({ lang }: { lang: Lang }) {
  const copy = COPY[lang].switchers;
  const pathname = usePathname() ?? `/${lang}`;
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const [place, setPlace] = useState<{ ix: number; iy: number; up: boolean } | null>(null);
  const [suggestedDevice, setSuggestedDevice] = useState<Lang | null>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const field = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const id = useId();
  const searchable = LANGS.length > SEARCH_ABOVE;

  const options = useMemo<Option[]>(() => {
    const all = LANGS.map((code) => {
      const native = LANG_META[code].label;
      const translated = copy.languageNames[code];
      return {
        code,
        native,
        translated: translated === native ? null : translated,
        haystack: normalise(`${native} ${translated} ${code}`),
      };
    });
    // Sorted by the reader's language (Arabic order in Arabic).
    return all.sort((a, b) =>
      (a.translated ?? a.native).localeCompare(b.translated ?? b.native, lang),
    );
  }, [copy.languageNames, lang]);

  const needle = normalise(query.trim());
  const matches = options.filter((o) => !needle || o.haystack.includes(needle));
  const suggested = useMemo(() => {
    if (!searchable || needle) return [];
    const codes = [...new Set([lang, suggestedDevice].filter((c): c is Lang => c !== null))];
    return options.filter((o) => codes.includes(o.code));
  }, [searchable, needle, lang, suggestedDevice, options]);
  // The rows in reading order: the suggested ones, then all of them (a suggested language shows twice).
  const rows = [
    ...suggested.map((o) => ({ o, group: "s" })),
    ...matches.map((o) => ({ o, group: "a" })),
  ];

  useEffect(() => {
    if (!open) return;
    setSuggestedDevice(deviceLang());
    (searchable ? field.current : list.current)?.focus();
    const onDown = (e: PointerEvent) => {
      const t = e.target as Node;
      if (!trigger.current?.contains(t) && !document.getElementById(`${id}-panel`)?.contains(t)) {
        setOpen(false);
      }
    };
    document.addEventListener("pointerdown", onDown);
    return () => document.removeEventListener("pointerdown", onDown);
  }, [open, searchable, id]);

  useEffect(() => {
    const current = rows.findIndex((r) => r.o.code === lang && r.group === "a");
    setActive(Math.max(0, current));
    // Reset the cursor when the open state or the filter changes, not on every render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, needle]);

  useEffect(() => {
    document.getElementById(`${id}-row-${active}`)?.scrollIntoView({ block: "nearest" });
  }, [active, id]);

  function show() {
    const rect = trigger.current?.getBoundingClientRect();
    if (rect) {
      const rtl = document.documentElement.dir === "rtl";
      const edge = rtl ? window.innerWidth - rect.right : rect.left;
      const ix = Math.max(8, Math.min(edge, window.innerWidth - PANEL_WIDTH - 8));
      const up = rect.top > window.innerHeight / 2;
      setPlace({ ix, iy: up ? window.innerHeight - rect.top + 8 : rect.bottom + 8, up });
    }
    setQuery("");
    setOpen(true);
  }

  function close() {
    setOpen(false);
    trigger.current?.focus();
  }

  function choose(code: Lang) {
    if (code === lang) return close();
    const { search, hash } = window.location;
    window.location.assign(`${pathInLang(pathname, code)}${search}${hash}`);
  }

  function onKeyDown(e: KeyboardEvent) {
    if (e.key === "Escape") {
      e.preventDefault();
      close();
    } else if (e.key === "ArrowDown") {
      e.preventDefault();
      setActive((i) => Math.min(rows.length - 1, i + 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActive((i) => Math.max(0, i - 1));
    } else if (e.key === "Home" && !searchable) {
      setActive(0);
    } else if (e.key === "End" && !searchable) {
      setActive(rows.length - 1);
    } else if (e.key === "Enter") {
      e.preventDefault();
      const row = rows[active];
      if (row) choose(row.o.code);
    }
  }

  const current = LANG_META[lang].label;
  const panel =
    open && place
      ? createPortal(
          <div
            id={`${id}-panel`}
            role="dialog"
            aria-label={copy.languageLabel}
            dir={LANG_META[lang].dir}
            lang={lang}
            style={{ "--ix": `${place.ix}px`, "--iy": `${place.iy}px` } as React.CSSProperties}
            className={[
              "fixed z-50 flex flex-col overflow-hidden border border-fd-border bg-fd-popover text-fd-popover-foreground",
              // Phone: a full-height sheet. Larger screens: a 300 px list beside the trigger.
              "max-sm:inset-0 sm:inset-s-(--ix) sm:w-75 sm:rounded-surface sm:shadow-lg",
              place.up ? "sm:bottom-(--iy)" : "sm:top-(--iy)",
            ].join(" ")}
            onKeyDown={onKeyDown}
          >
            <div className="flex items-center gap-2 border-b border-fd-border px-3 py-2 sm:hidden">
              <span className="flex-1 text-sm font-semibold">{copy.languageLabel}</span>
              <button
                aria-label={copy.languageClose}
                className="h-10 rounded-control px-3 text-sm text-fd-muted-foreground hover:bg-fd-accent hover:text-fd-accent-foreground focus-visible:outline-2 focus-visible:outline-fd-ring"
                type="button"
                onClick={close}
              >
                ×
              </button>
            </div>
            {searchable ? (
              <div className="border-b border-fd-border p-2">
                <input
                  ref={field}
                  aria-activedescendant={rows[active] ? `${id}-row-${active}` : undefined}
                  aria-controls={`${id}-list`}
                  aria-label={copy.languageSearch}
                  className="h-10 w-full rounded-(--field-radius) bg-(--field-background) px-3 text-base text-fd-foreground shadow-[inset_0_0_0_1px_var(--field-border)] outline-none placeholder:text-fd-muted-foreground focus-visible:outline-2 focus-visible:outline-fd-ring"
                  placeholder={copy.languageSearch}
                  role="combobox"
                  aria-expanded="true"
                  type="search"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                />
              </div>
            ) : null}
            <ul
              ref={list}
              id={`${id}-list`}
              aria-activedescendant={
                !searchable && rows[active] ? `${id}-row-${active}` : undefined
              }
              aria-label={copy.languageLabel}
              className="min-h-0 flex-1 overflow-y-auto outline-none sm:max-h-80 sm:flex-none"
              role="listbox"
              tabIndex={searchable ? -1 : 0}
            >
              {rows.length === 0 ? (
                <li
                  className="px-4 py-6 text-center text-sm text-fd-muted-foreground"
                  role="presentation"
                >
                  {copy.languageNoMatches}
                </li>
              ) : null}
              {rows.map((row, i) => {
                const first = i === 0 || rows[i - 1].group !== row.group;
                const heading = row.group === "s" ? copy.languageSuggested : copy.languageAll;
                const showHeading = first && (suggested.length > 0 || false);
                const selected = row.o.code === lang;
                return (
                  <li key={`${row.group}-${row.o.code}`} role="presentation">
                    {showHeading ? (
                      <div
                        aria-hidden
                        className="flex items-center gap-1.5 px-4 pt-3 pb-1 text-[11px] font-semibold tracking-[0.08em] text-fd-muted-foreground uppercase rtl:tracking-normal rtl:normal-case"
                      >
                        <span className="text-(--mark)">/</span>
                        {heading}
                      </div>
                    ) : null}
                    <div
                      id={`${id}-row-${i}`}
                      aria-label={`${row.o.native}${row.o.translated ? `, ${row.o.translated}` : ""}`}
                      aria-selected={selected}
                      className={[
                        "relative flex h-10 cursor-pointer items-center gap-2 border-t border-fd-border/60 px-4 first:border-t-0",
                        i === active ? "bg-fd-accent" : "hover:bg-fd-muted",
                      ].join(" ")}
                      role="option"
                      tabIndex={-1}
                      onClick={() => choose(row.o.code)}
                      onPointerMove={() => setActive(i)}
                    >
                      {selected ? (
                        <span
                          aria-hidden
                          className="absolute inset-s-1.5 top-1/2 h-5 w-0.75 -translate-y-1/2 -skew-x-10 bg-(--accent) rtl:skew-x-10"
                        />
                      ) : null}
                      <span
                        className="text-[15px] text-fd-foreground"
                        dir={LANG_META[row.o.code].dir}
                        lang={row.o.code}
                      >
                        {row.o.native}
                      </span>
                      {row.o.translated ? (
                        <span className="text-[13px] text-fd-muted-foreground">
                          {row.o.translated}
                        </span>
                      ) : null}
                      {selected ? (
                        <>
                          <Check aria-hidden className="ms-auto size-4 text-(--mark)" />
                          <span className="sr-only">{copy.languageSelected}</span>
                        </>
                      ) : null}
                    </div>
                  </li>
                );
              })}
            </ul>
          </div>,
          document.body,
        )
      : null;

  return (
    <>
      <button
        ref={trigger}
        aria-controls={open ? `${id}-panel` : undefined}
        aria-expanded={open}
        aria-haspopup="dialog"
        aria-label={`${copy.languageLabel}: ${current}`}
        className="flex h-9 w-full items-center gap-2 rounded-control bg-fd-secondary/50 px-3 text-start text-sm text-fd-muted-foreground shadow-[inset_0_0_0_1px_var(--field-border)] transition-colors hover:bg-fd-accent hover:text-fd-accent-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-fd-ring"
        type="button"
        onClick={() => (open ? close() : show())}
      >
        <Globe aria-hidden className="size-4 shrink-0" />
        <span dir={LANG_META[lang].dir} lang={lang}>
          {current}
        </span>
      </button>
      {panel}
    </>
  );
}

const MODES = [
  { id: "light", Icon: Sun },
  { id: "dark", Icon: Moon },
  { id: "system", Icon: Display },
] as const;

/**
 * Light / Dark / System as a segmented control (a radio group: one is always chosen), the same
 * control as the landing's `ThemeSwitch`. Nothing is marked as chosen until mounted, so the
 * server and the first client render agree.
 */
export function ModeSwitch({ lang }: { lang: Lang }) {
  const copy = COPY[lang].switchers;
  const { theme, setTheme } = useTheme();
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  return (
    <div
      aria-label={copy.themeLabel}
      className="inline-flex w-full gap-0.5 rounded-surface bg-(--field-background) p-0.5 shadow-[inset_0_0_0_1px_var(--field-border)]"
      role="radiogroup"
    >
      {MODES.map(({ id, Icon }) => {
        const on = mounted && theme === id;
        return (
          <button
            key={id}
            aria-checked={on}
            className={[
              "inline-flex h-9 flex-1 items-center justify-center gap-1.5 rounded-[3px] px-2 text-[13px] font-medium whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-fd-ring md:h-7",
              // The chosen one keeps its tint while hovered; the others show hover and press.
              on
                ? "bg-fd-accent font-semibold text-fd-accent-foreground"
                : "text-fd-muted-foreground hover:bg-fd-muted hover:text-fd-foreground active:bg-fd-secondary",
            ].join(" ")}
            role="radio"
            type="button"
            onClick={() => setTheme(id)}
          >
            <Icon aria-hidden className="size-3.5 shrink-0" />
            {copy[id]}
          </button>
        );
      })}
    </div>
  );
}

/** The sidebar's foot, in the desktop sidebar and in the phone drawer: language, then mode. */
export function SidebarFoot({ lang }: { lang: Lang }) {
  return (
    <div className="flex flex-col gap-2">
      <LanguageSwitch lang={lang} />
      <ModeSwitch lang={lang} />
    </div>
  );
}
