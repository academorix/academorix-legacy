import { Plus } from "@gravity-ui/icons";
import { Chip } from "@heroui/react";
import { clsx } from "clsx";
import type { ReactNode } from "react";
import { useLocation } from "react-router";

import { useShellChrome } from "../layout/shell-layout";

import { PageHelpButton } from "../help/page-help";
import type { PageHelpId } from "../help/registry";
import { MODULES, type ModuleId, type NavStatus } from "../nav";
import { GatedButton } from "./gated-button";

const STATUS_LABEL: Record<NavStatus, string> = {
  live: "Live",
  partial: "Read-only",
  planned: "Planned",
  soon: "Coming soon",
};

/** Module chip: "M4 · Planned". Soft, word + number — never colour alone. */
export function ModuleChip({ module, status }: { module: ModuleId; status?: NavStatus }) {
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
 * volt primary action ("Add athlete" — gated until its module's API exists), quieter
 * secondary actions, and an optional filters row underneath.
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
  /** The one volt action on the page. Omit `onPress` to gate it. */
  primary?: { label: string; onPress?: () => void; module: ModuleId };
  secondary?: ReactNode;
  children?: ReactNode;
}) {
  useShellChrome("list");
  const { pathname } = useLocation();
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
            {help ? <PageHelpButton className="-ms-1" page={help} /> : null}
            {count !== undefined && count !== null ? (
              <span className="type-data rounded-sm bg-surface-secondary px-1.5 py-0.5 text-sm text-muted">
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
            {primary ? (
              <GatedButton
                className="max-sm:flex-1"
                module={primary.module}
                variant="primary"
                onPress={primary.onPress}
              >
                <Plus aria-hidden className="size-4" />
                {primary.label}
              </GatedButton>
            ) : null}
          </div>
        ) : null}
      </div>
      {children}
    </header>
  );
}
