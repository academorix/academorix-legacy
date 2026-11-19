import { useTenantContext } from "@academorix/api/react";
import { ChevronsExpandVertical, Magnifier } from "@gravity-ui/icons";
import { Button, Skeleton } from "@heroui/react";
import { clsx } from "clsx";
import { useEffect, useRef, useState } from "react";

import { BrandLogo } from "@/components/appearance/brand-logo";
import { WorkspaceLogo } from "@/components/dashboard/workspace/workspace-picker";
import {
  useScopeSeasonLine,
  WorkspaceSwitcher,
} from "@/components/dashboard/workspace/workspace-switcher";
import { useT } from "@/lib/i18n";
import { useTenant } from "@academorix/tenancy";

import { OPEN_PALETTE_EVENT } from "../../events";
import { guideAttrs } from "../../guide-anchor";
import { ShortcutKbd, useAriaKeyShortcuts } from "../../command-center/shortcut-kbd";
import { SHORTCUTS } from "../../command-center/shortcuts";
import { useShortcut } from "../../command-center/use-shortcut";
import { OPEN_ACADEMY_SWITCHER_EVENT } from "../../ui-tools/runner-model";

import { NewMenu } from "./new-menu";
import { RailTip } from "./rail-tip";

/*
 * The rail head, two rows like Linear (ui.md 5g.3): the academy switcher with the compose pencil, then
 * search (⌘K) at full width. The academy shows as its own: its crest, its band behind the name and
 * its keyline; nothing else of the theme changes with the academy. The switcher opens the academy
 * switcher (`WorkspaceSwitcher`), which lists who the person works for. Search is not rebuilt here: it
 * opens the command center. Folded, the head is three icons in a column.
 */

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
  const logoSize = folded ? 28 : 32;
  return (
    <>
      <button
        ref={self}
        aria-haspopup="dialog"
        className={clsx(
          "flex min-w-0 items-center rounded-control text-start hover:bg-default focus-visible:outline-2 focus-visible:outline-focus",
          folded
            ? "size-9 shrink-0 justify-center"
            : "flex-1 gap-2 border-s-[3px] border-s-keyline bg-academy-accent-soft px-2 py-1.5 text-academy-accent-soft-foreground",
        )}
        data-testid="rail-academy"
        {...guideAttrs("header.scopeSwitcher")}
        type="button"
        onClick={() => setOpen(true)}
      >
        {academy ? (
          <BrandLogo
            fallback={<WorkspaceLogo size={logoSize} workspace={academy} />}
            size={logoSize}
          />
        ) : (
          <Skeleton className={folded ? "size-7" : "size-8"} />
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
              <span className="block truncate type-caption">
                {line ? line : ctx.isPending ? " " : t("console.shell.noActiveSeason")}
              </span>
            </span>
            <ChevronsExpandVertical aria-hidden className="size-4 shrink-0" />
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
      className={folded ? "size-9 shrink-0" : "min-h-9 w-full justify-start gap-2 text-muted"}
      data-testid="rail-search"
      {...guideAttrs("header.search")}
      isIconOnly={folded}
      size="sm"
      variant="secondary"
      onPress={open}
    >
      <Magnifier aria-hidden className="size-4 shrink-0" />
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
    <div className="flex flex-col gap-1" data-tauri-drag-region>
      <div className={clsx("flex items-center gap-1", folded && "flex-col")}>
        <AcademySwitcher folded={folded} />
        <NewMenu />
      </div>
      <SearchButton folded={folded} />
    </div>
  );
}
