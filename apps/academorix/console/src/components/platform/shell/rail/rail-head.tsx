import { useTenantContext } from "@academorix/api/react";
import { ChevronsExpandVertical, Magnifier } from "@gravity-ui/icons";
import { Button, Skeleton } from "@heroui/react";
import { clsx } from "clsx";
import { useEffect, useRef, useState } from "react";

import { BrandLogo } from "@/components/appearance/brand-logo";
import {
  useScopeSeasonLine,
  WorkspaceSwitcher,
} from "@/components/dashboard/workspace/workspace-switcher";
import { useT } from "@/components/i18n/i18n";
import { useTenant } from "@academorix/tenancy";

import { OPEN_PALETTE_EVENT } from "#components/platform/events";
import { guideAttrs } from "#components/platform/guide-anchor";
import { ShortcutKbd, useAriaKeyShortcuts } from "#components/platform/command-center/shortcut-kbd";
import { SHORTCUTS } from "#components/platform/command-center/shortcuts";
import { useShortcut } from "#components/platform/command-center/use-shortcut";
import { OPEN_ACADEMY_SWITCHER_EVENT } from "#components/platform/ui-tools/runner-model";

import { NewMenu } from "./new-menu";
import { RailTip } from "./rail-tip";

/*
 * The rail head, two rows like Linear (ui.md 5g.3): the academy switcher with the compose pencil (a
 * 52 px row, the switcher 40 px, quiet until pointed at), then search (⌘K) at full width. The academy
 * shows as its own: its logo, or its crest in the academy colour; nothing else of the theme changes
 * with the academy. The switcher opens the academy
 * switcher (`WorkspaceSwitcher`), which lists who the person works for. Search is not rebuilt here: it
 * opens the command center. Folded, the head is three icons in a column.
 */

/** The academy's crest (the board's shield, 22 x 25), in the academy colour, for an academy with no logo. */
function Crest() {
  return (
    <svg aria-hidden className="h-[25px] w-[22px] shrink-0" viewBox="0 0 36 40">
      <path
        d="M2 2h32v20c0 9-7 14-16 17C9 36 2 31 2 22z"
        style={{ fill: "var(--academy-accent, var(--accent))" }}
      />
      <path
        d="M12 28l6-17 6 17h-4l-2-6-2 6z"
        style={{ fill: "var(--academy-accent-foreground, var(--accent-foreground))" }}
      />
    </svg>
  );
}

function AcademySwitcher({ folded }: { folded: boolean }) {
  const ctx = useTenantContext();
  const { tenant } = useTenant();
  const t = useT();
  const [open, setOpen] = useState(false);
  const self = useRef<HTMLButtonElement>(null);
  // ADR 0037 switch_academy (after the person's yes): the visible copy of the switcher opens.
  useEffect(() => {
    const on = () => {
      if (self.current?.offsetParent) setOpen(true);
    };
    window.addEventListener(OPEN_ACADEMY_SWITCHER_EVENT, on);
    return () => window.removeEventListener(OPEN_ACADEMY_SWITCHER_EVENT, on);
  }, []);
  const line = useScopeSeasonLine();
  const academy = tenant ?? ctx.data?.tenant ?? null;
  const logoSize = 25;
  return (
    <>
      <button
        ref={self}
        aria-haspopup="dialog"
        className={clsx(
          "flex min-w-0 items-center rounded-control bg-transparent text-start text-foreground hover:bg-surface-secondary focus-visible:outline-2 focus-visible:outline-focus",
          folded ? "size-9 shrink-0 justify-center" : "h-10 flex-1 gap-2 px-1.5",
        )}
        data-testid="rail-academy"
        {...guideAttrs("header.scopeSwitcher")}
        type="button"
        onClick={() => setOpen(true)}
      >
        {academy ? (
          <BrandLogo fallback={<Crest />} size={logoSize} />
        ) : (
          <Skeleton className="h-[25px] w-[22px]" />
        )}
        {/* The name comes from the words inside (label-in-name): folded, they are screen-reader only. */}
        {folded ? (
          <span className="sr-only">
            {t("console.shell.switchAcademy", { academy: academy?.name ?? t("common.academy") })}
          </span>
        ) : (
          <span className="sr-only">{t("console.shell.switchAcademyHint")}</span>
        )}
        {folded ? null : (
          <>
            <span className="min-w-0 flex-1">
              {academy ? (
                <span className="bidi-name block truncate type-small font-semibold" dir="auto">
                  {academy.name}
                </span>
              ) : (
                <Skeleton className="h-4 w-24" />
              )}
              <span className="block truncate type-caption text-muted">
                {line ? line : ctx.isPending ? " " : t("console.shell.noActiveSeason")}
              </span>
            </span>
            <ChevronsExpandVertical aria-hidden className="size-3 shrink-0 text-muted" />
          </>
        )}
      </button>
      <WorkspaceSwitcher anchor={self} isOpen={open} onOpenChange={setOpen} />
    </>
  );
}

function SearchButton({ folded }: { folded: boolean }) {
  const t = useT();
  const open = () => window.dispatchEvent(new Event(OPEN_PALETTE_EVENT));
  const keys = useAriaKeyShortcuts(SHORTCUTS.palette, SHORTCUTS.quickSearch);
  // `/` opens search when no field has focus (the shortcut table never fires inside a field).
  useShortcut(SHORTCUTS.quickSearch, open);
  const button = (
    <Button
      aria-keyshortcuts={keys}
      aria-label={t("console.rail.search")}
      className={
        folded
          ? "size-9 shrink-0"
          : "h-8 min-h-8 w-full justify-start gap-2 border border-field-border bg-field-background px-2.5 text-[13.5px] font-normal text-field-placeholder"
      }
      data-testid="rail-search"
      {...guideAttrs("header.search")}
      isIconOnly={folded}
      size="sm"
      variant={folded ? "secondary" : "outline"}
      onPress={open}
    >
      <Magnifier aria-hidden className="size-4 shrink-0 text-muted" />
      {folded ? null : (
        <>
          <span className="flex-1 truncate text-start">{t("console.rail.search")}</span>
          <ShortcutKbd className="ms-auto" shortcut={SHORTCUTS.palette} />
        </>
      )}
    </Button>
  );
  return folded ? (
    <RailTip label={t("console.rail.search")} shortcut={SHORTCUTS.palette}>
      {button}
    </RailTip>
  ) : (
    button
  );
}

export function RailHead({ folded }: { folded: boolean }) {
  return (
    // The header the rail draws is inset 6 px; the head runs edge to edge and sets its own inset: the
    // switcher row 8 / 12 px, the search row 12 px (the board's `.rh-head`, `.rh-find`).
    <div
      className={clsx("flex flex-col", folded ? "gap-1" : "-mx-1.5 -mb-2")}
      data-tauri-drag-region
    >
      <div className={clsx("flex items-center gap-1", folded ? "flex-col" : "h-13 ps-2 pe-3")}>
        <AcademySwitcher folded={folded} />
        <NewMenu className="size-9 shrink-0 text-muted" />
      </div>
      <div className={folded ? undefined : "px-3 pb-2"}>
        <SearchButton folded={folded} />
      </div>
    </div>
  );
}
