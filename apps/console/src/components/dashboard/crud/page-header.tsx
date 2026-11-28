import { Plus } from "@gravity-ui/icons";
import { Button, Chip } from "@heroui/react";
import { clsx } from "clsx";
import type { ReactNode } from "react";
import { createPortal } from "react-dom";
import { useLocation } from "react-router";

import { useAriaKeyShortcuts } from "@/components/platform/command-center/shortcut-kbd";
import { ShortcutTip } from "@/components/platform/command-center/shortcut-tip";
import { SHORTCUTS } from "@/components/platform/command-center/shortcuts";
import { useShortcut } from "@/components/platform/command-center/use-shortcut";
import { PageInfoCard } from "@/components/platform/page-info/page-info-card";
import { SetupChip } from "@/components/platform/page-info/setup-chip";
import { useShellV2 } from "@/components/platform/page-info/shell-v2";

import { PageActionsSlot, useShellChrome } from "../layout/shell-layout";

import { guideAttrs } from "@/components/platform/guide-anchor";

import { CoachMark, type CoachMarkId } from "../help/coach-mark";
import { RouteHelpButton } from "../help/page-help";
import type { PageHelpId } from "../help/registry";
import { MODULES, type ModuleId, type NavStatus } from "../nav";
import { useMediaQuery } from "./use-media-query";

const STATUS_LABEL: Record<NavStatus, string> = { live: "Live" };

/** Module chip: "M4 · Planned". Soft, word + number — never colour alone. */
export function ModuleChip({ module, status }: { module: ModuleId; status?: NavStatus }) {
  // Internal milestone ids are not for customers: only behind VITE_SHOW_MODULE_CHIP=true (dev/internal).
  if (import.meta.env.VITE_SHOW_MODULE_CHIP !== "true") return null;
  return (
    <Chip size="sm" variant="soft">
      <Chip.Label className="tabular-nums">
        {MODULES[module].label}
        {status ? ` · ${STATUS_LABEL[status]}` : ""}
      </Chip.Label>
    </Chip>
  );
}

/**
 * The console page header: italic title (≤28px), count, module chip, the page's single
 * volt primary action ("Add athlete"), quieter secondary actions, and an optional
 * filters row underneath.
 *
 * It is the `list` layout of PageShell for the table pages built on it: the shell frame
 * goes wide and the title/actions row sticks under the top bar while the table scrolls
 * (not inside Settings, whose column brings its own frame).
 */
export function ResourcePageHeader({
  title,
  count,
  description,
  module,
  status,
  primary,
  secondary,
  help,
  children,
}: {
  title: string;
  /** An ⓘ beside the title that opens the page's help drawer. */
  help?: PageHelpId;
  count?: number | null;
  description?: ReactNode;
  module?: ModuleId;
  status?: NavStatus;
  /** The one volt action on the page. */
  primary?: {
    label: string;
    onPress: () => void;
    module?: ModuleId; // ignored; callers still pass it, removed by a later codemod
    /** A first-visit hint on this action (#56). */
    coachMark?: CoachMarkId;
    /** Its guide anchor (plan ai-full-scope §15): guides and AI spotlight find it by this. */
    guideId?: string;
  };
  secondary?: ReactNode;
  children?: ReactNode;
}) {
  useShellChrome("list");
  const v2 = useShellV2();
  const { pathname } = useLocation();
  const phone = useMediaQuery("(max-width: 639px)");
  // ⌘↵ / Ctrl+↵ = the page's Add, only while nothing is open over the page (a drawer's own
  // primary, mounted later, owns the key while it is open; this also checks at press time).
  useShortcut(
    SHORTCUTS.primary,
    () => {
      if (!document.querySelector('[role="dialog"], [role="alertdialog"]')) primary?.onPress();
    },
    Boolean(primary),
  );
  // C = the same primary action, Linear-style (#61); a plain key, so never inside a field.
  useShortcut(
    SHORTCUTS.pageCreate,
    () => {
      if (!document.querySelector('[role="dialog"], [role="alertdialog"]')) primary?.onPress();
    },
    Boolean(primary),
  );
  const primaryKeys = useAriaKeyShortcuts(SHORTCUTS.pageCreate, SHORTCUTS.primary);
  const sticky = !pathname.startsWith("/settings");
  return (
    <header className="space-y-4">
      <div
        className={clsx(
          "flex flex-wrap items-end justify-between gap-x-4 gap-y-3",
          sticky &&
            "sticky top-[calc(3.5rem+env(safe-area-inset-top))] z-10 -mx-4 -mt-2 bg-background/90 px-4 py-2 backdrop-blur sm:-mx-6 sm:px-6 lg:-mx-8 lg:px-8",
        )}
        data-slot="page-toolbar"
      >
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="type-title text-[26px] leading-none italic sm:text-[28px]">{title}</h1>
            {/* New shell: one "i" info card (R1-10) and the Setup chip; old shell: the help drawer button. */}
            {v2 ? (
              <>
                <PageInfoCard help={help} title={title} />
                <SetupChip />
              </>
            ) : (
              <RouteHelpButton className="-ms-1" help={help} />
            )}
            {count !== undefined && count !== null ? (
              <span className="type-data rounded-control bg-surface-secondary px-1.5 py-0.5 type-small text-muted">
                {count}
              </span>
            ) : null}
            {module ? <ModuleChip module={module} status={status} /> : null}
          </div>
          {description ? (
            <p className="type-small mt-2 max-w-prose text-muted">{description}</p>
          ) : null}
        </div>
        {primary || secondary ? (
          <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
            {secondary}
            <PageActionsSlot />
            {primary && !phone
              ? (() => {
                  const button = (done?: () => void) => (
                    <ShortcutTip label={primary.label} shortcut={SHORTCUTS.pageCreate}>
                      <Button
                        aria-keyshortcuts={primaryKeys}
                        className="max-sm:flex-1"
                        variant="primary"
                        {...guideAttrs(primary.guideId)}
                        onPress={() => {
                          done?.();
                          primary.onPress();
                        }}
                      >
                        <Plus aria-hidden className="size-4" />
                        {primary.label}
                      </Button>
                    </ShortcutTip>
                  );
                  return primary.coachMark ? (
                    <CoachMark id={primary.coachMark}>{button}</CoachMark>
                  ) : (
                    button()
                  );
                })()
              : null}
          </div>
        ) : (
          <PageActionsSlot />
        )}
      </div>
      {children}
      {/* Reserve space for the sticky primary bar on phone so content isn't hidden. */}
      {phone && primary ? <div aria-hidden className="h-16 sm:hidden" /> : null}
      {/* Sticky primary action bar on phone: full-width button at the bottom, respects safe area. */}
      {phone && primary
        ? createPortal(
            <div
              className="fixed inset-x-0 bottom-0 z-20 border-t border-separator bg-background/95 px-4 pt-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))] backdrop-blur"
              data-slot="page-primary-bar"
            >
              <Button
                className="w-full"
                variant="primary"
                {...guideAttrs(primary.guideId)}
                onPress={primary.onPress}
              >
                <Plus aria-hidden className="size-4" />
                {primary.label}
              </Button>
            </div>,
            document.body,
          )
        : null}
    </header>
  );
}
