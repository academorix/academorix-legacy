"use client";

import { ChevronDown, Globe } from "@gravity-ui/icons";
import { Button, Drawer, ListBox, Modal, SearchField } from "@heroui/react";
import { cn } from "@heroui/styles";
import { usePathname } from "next/navigation";
import { useId, useMemo, useState } from "react";

import {
  LOCALES,
  LOCALE_META,
  localeOfPath,
  switchLocalePath,
  type Locale,
} from "@/lib/i18n/locale";

import { Status } from "@/components/land/kit/base";
import { useSiteCopy } from "@/components/site/site-copy";
import { usePhone } from "./use-phone";

/**
 * The one language control (ACA-2285), the landing's copy of the console's (`LanguageMenu`, R1-23,
 * ui.md "Picker"): a quiet button with a globe, the current language in its own name and a small
 * arrow, in the same three places (header, phone menu, footer). Fifteen languages are more than
 * seven, so it opens a searchable list: a dialog on a wide screen, a bottom sheet with the search
 * pinned at its top on a phone. Each row is the language in its own script with its name in the
 * page's language under it, the Beta chip after it and the check at the end of the chosen row. No
 * flags: a flag is a country. Choosing loads this page in that language (`switchLocalePath`,
 * keeping the query and hash): a full load by design, each locale is its own root layout.
 *
 * It also carries the good parts of website-a's cut (a7e524a4f2, superseded): the search is
 * keyboard first (ArrowDown moves into the list, Enter takes the first match), a Beta row says
 * "Translated, being read by native speakers" under its name on a phone and to a screen reader
 * everywhere (ui.md "Picker"), and "No matches" repeats the typed words.
 */

interface Row {
  id: Locale;
  label: string;
  lang: string;
  /** The language's name in the page's language ("Arabic" on an English page). */
  name: string;
  beta: boolean;
  search: string;
}

/** Case and diacritic insensitive (Arabic and Russian included: marks are dropped, not letters). */
const fold = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLocaleLowerCase();

function names(locale: string) {
  try {
    return new Intl.DisplayNames([locale], { type: "language" });
  } catch {
    return undefined;
  }
}

export function LanguageSwitch({
  className,
  popoverClassName,
  variant = "ghost",
}: {
  className?: string;
  /** E.g. `dark` inside the (always dark) mobile menu: the list is portalled to `<body>`. */
  popoverClassName?: string;
  /** `secondary` gives the trigger a field look (footer); `ghost` suits the header and menu. */
  variant?: "ghost" | "secondary";
}) {
  const pathname = usePathname() ?? "/";
  const locale = localeOfPath(pathname);
  const { preferences, land } = useSiteCopy().settings;
  const phone = usePhone();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const headingId = useId();

  const rows = useMemo<Row[]>(() => {
    const here = names(LOCALE_META[locale].htmlLang);
    const en = names("en");
    return LOCALES.map((l) => {
      const m = LOCALE_META[l];
      const name = here?.of(m.htmlLang) ?? m.label;
      return {
        id: l,
        label: m.label,
        lang: m.htmlLang,
        name,
        beta: m.beta,
        search: fold(`${l} ${m.htmlLang} ${m.label} ${name} ${en?.of(m.htmlLang) ?? ""}`),
      };
    });
  }, [locale]);
  const q = fold(query.trim());
  const visible = q ? rows.filter((r) => r.search.includes(q)) : rows;
  const current = rows.find((r) => r.id === locale) ?? rows[0];

  const go = (to: string) => {
    setOpen(false);
    const target = LOCALES.find((l) => l === to);
    if (!target || target === locale) return;
    const { search, hash } = window.location;
    window.location.assign(`${switchLocalePath(pathname, target)}${search}${hash}`);
  };

  const search = (
    <SearchField
      autoFocus={!phone}
      aria-label={preferences.languageSearch}
      value={query}
      variant="secondary"
      onChange={setQuery}
      // Enter takes the first row the search still shows.
      onSubmit={() => {
        if (visible[0]) go(visible[0].id);
      }}
    >
      <SearchField.Group>
        <SearchField.SearchIcon />
        {/* 16 px on a phone so the page never zooms. */}
        <SearchField.Input
          className="max-md:text-base"
          placeholder={preferences.languageSearch}
          // Keyboard first (ui.md "Picker"): ArrowDown from the search moves into the list.
          onKeyDown={(e) => {
            if (e.key !== "ArrowDown") return;
            const first = e.currentTarget
              .closest("[role=dialog]")
              ?.querySelector<HTMLElement>(".ld-langs [role=option]");
            if (first) {
              e.preventDefault();
              first.focus();
            }
          }}
        />
        <SearchField.ClearButton />
      </SearchField.Group>
    </SearchField>
  );

  const list = (
    <ListBox
      aria-labelledby={headingId}
      className="ld-langs"
      disallowEmptySelection
      renderEmptyState={() => (
        <p className="type-small px-3 py-2 text-muted" role="status">
          {preferences.languageNoMatches.replace("{query}", query.trim())}
        </p>
      )}
      selectedKeys={new Set([locale])}
      selectionMode="single"
      onSelectionChange={(keys) => {
        const key = keys === "all" ? null : [...keys][0];
        if (key !== null && key !== undefined) go(String(key));
      }}
    >
      {visible.map((r) => (
        <ListBox.Item
          key={r.id}
          className="max-md:min-h-11"
          id={r.id}
          textValue={r.beta ? `${r.label} ${r.name} (${land.status.beta})` : `${r.label} ${r.name}`}
          // The chosen row is not a change, so the list reports no selection: pressing it still closes.
          onPress={() => {
            if (r.id === locale) setOpen(false);
          }}
        >
          <span className="flex min-w-0 flex-1 items-center gap-3">
            <span className="flex min-w-0 flex-col">
              <span className="truncate text-sm font-medium" lang={r.lang}>
                {r.label}
              </span>
              {r.name === r.label ? null : (
                <span className="truncate text-xs text-muted">{r.name}</span>
              )}
              {/* The Beta line: under the name on a phone, read out with the row everywhere. */}
              {r.beta ? (
                <span className="text-xs text-muted md:sr-only">
                  {preferences.languageBetaNote}
                </span>
              ) : null}
            </span>
            {r.beta ? (
              <Status className="ms-auto" kind="beta">
                {land.status.beta}
              </Status>
            ) : null}
          </span>
          <ListBox.ItemIndicator />
        </ListBox.Item>
      ))}
    </ListBox>
  );

  // Said once above the list on a wide screen (each Beta row also reads it out); a phone shows it
  // under each Beta row instead (ui.md "Picker"). Hidden from screen readers: the rows say it.
  const betaNote = (
    <p aria-hidden className="flex items-center gap-2 text-xs text-muted">
      <Status kind="beta">{land.status.beta}</Status>
      <span>{preferences.languageBetaNote}</span>
    </p>
  );

  return (
    <>
      <Button
        aria-haspopup="dialog"
        aria-label={preferences.languageCurrent.replace("{language}", current.label)}
        className={cn("ld-lang-btn gap-2 max-md:min-h-11", className)}
        data-testid="language-menu"
        size="sm"
        variant={variant}
        onPress={() => {
          setQuery("");
          setOpen(true);
        }}
      >
        <Globe aria-hidden className="size-4 shrink-0" />
        <span className="truncate" lang={current.lang}>
          {current.label}
        </span>
        <ChevronDown aria-hidden className="size-3.5 shrink-0 text-muted" />
      </Button>

      <Modal.Backdrop isOpen={open && !phone} onOpenChange={setOpen}>
        <Modal.Container className={popoverClassName} size="sm">
          <Modal.Dialog aria-labelledby={headingId}>
            <Modal.CloseTrigger aria-label={land.pbar.close} />
            <Modal.Header>
              <Modal.Heading className="ld-h4 font-semibold" id={headingId}>
                {preferences.languageLabel}
              </Modal.Heading>
            </Modal.Header>
            <Modal.Body className="flex flex-col gap-3">
              {search}
              {betaNote}
              <div className="max-h-[min(26rem,60dvh)] overflow-y-auto">{list}</div>
            </Modal.Body>
          </Modal.Dialog>
        </Modal.Container>
      </Modal.Backdrop>

      <Drawer.Backdrop isOpen={open && phone} onOpenChange={setOpen}>
        <Drawer.Content className={popoverClassName} placement="bottom">
          <Drawer.Dialog aria-labelledby={headingId} className="flex max-h-[85dvh] flex-col">
            <Drawer.Handle />
            <Drawer.CloseTrigger aria-label={land.pbar.close} />
            <Drawer.Header className="flex flex-col gap-3">
              <Drawer.Heading className="ld-h4 font-semibold" id={headingId}>
                {preferences.languageLabel}
              </Drawer.Heading>
              {search}
            </Drawer.Header>
            <Drawer.Body className="min-h-0 flex-1 overflow-y-auto p-0 pb-[max(0.5rem,env(safe-area-inset-bottom))]">
              {list}
            </Drawer.Body>
          </Drawer.Dialog>
        </Drawer.Content>
      </Drawer.Backdrop>
    </>
  );
}
