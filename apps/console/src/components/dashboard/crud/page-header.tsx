
import { Plus } from "@gravity-ui/icons";
import { Chip } from "@heroui/react";
import type { ReactNode } from "react";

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
 */
export function ResourcePageHeader({
  title,
  count,
  description,
  module,
  status,
  primary,
  secondary,
  children,
}: {
  title: string;
  count?: number | null;
  description?: ReactNode;
  module?: ModuleId;
  status?: NavStatus;
  /** The one volt action on the page. Omit `onPress` to gate it. */
  primary?: { label: string; onPress?: () => void; module: ModuleId };
  secondary?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <header className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-x-4 gap-y-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="type-title text-[26px] leading-none italic sm:text-[28px]">{title}</h1>
            {count !== undefined && count !== null ? (
              <span className="type-data rounded-sm bg-surface-secondary px-1.5 py-0.5 text-sm text-muted">
                {count}
              </span>
            ) : null}
            {module ? <ModuleChip module={module} status={status} /> : null}
          </div>
          {description ? <p className="type-small mt-2 max-w-prose text-muted">{description}</p> : null}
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
