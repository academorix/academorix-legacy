import { Card, Skeleton } from "@heroui/react";
import { clsx } from "clsx";
import type { ReactNode } from "react";

import { EmptyState } from "@/components/platform/empty-state";
import { ErrorState } from "@/components/platform/error-state";
import { useT } from "@/lib/i18n";

import { TitleWithHelp } from "./help/page-help";
import type { PageHelpId } from "./help/registry";
import type { SpotName } from "./spot-illustration";

/** Page title row: upright-italic title (≤ 28px in operator surfaces), description, actions. */
export function PageHeader({
  title,
  description,
  actions,
  help,
}: {
  title: string;
  description?: ReactNode;
  actions?: ReactNode;
  /** An ⓘ beside the title that opens the page's help drawer. */
  help?: PageHelpId;
}) {
  return (
    <header className="flex flex-wrap items-end justify-between gap-4">
      <div className="min-w-0">
        <TitleWithHelp help={help}>
          <h1 className="type-title text-[28px] leading-none italic">{title}</h1>
        </TitleWithHelp>
        {description ? <p className="type-small mt-2 text-muted">{description}</p> : null}
      </div>
      {actions ? <div className="flex flex-wrap items-center gap-2">{actions}</div> : null}
    </header>
  );
}

/** Card section with a title row. */
export function Panel({
  title,
  description,
  action,
  children,
  className,
  bodyClassName,
}: {
  title: string;
  description?: ReactNode;
  action?: ReactNode;
  children: ReactNode;
  className?: string;
  bodyClassName?: string;
}) {
  return (
    <Card className={clsx("min-w-0 gap-0 p-0", className)}>
      <div className="flex items-start justify-between gap-3 px-4 pt-4 pb-3">
        <div className="min-w-0">
          <h2 className="type-h3">{title}</h2>
          {description ? <p className="type-small text-muted">{description}</p> : null}
        </div>
        {action}
      </div>
      <div className={clsx("min-w-0 px-4 pb-4", bodyClassName)}>{children}</div>
    </Card>
  );
}

export function RowsSkeleton({ rows = 6, label }: { rows?: number; label?: string }) {
  const t = useT();
  return (
    <div
      aria-busy="true"
      aria-label={label ?? t("console.state.loading")}
      className="space-y-3 py-2"
      role="status"
    >
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="flex items-center gap-3">
          <Skeleton className="size-8 shrink-0 rounded-full" />
          <Skeleton className="h-3 flex-1 rounded-sm" />
          <Skeleton className="h-3 w-20 rounded-sm" />
        </div>
      ))}
    </div>
  );
}

export function EmptyNote({
  title,
  children,
  illustration,
  action,
}: {
  title: string;
  children?: ReactNode;
  /** A brand spot illustration in place of the pictogram (schedule, attendance, payments…). */
  illustration?: SpotName;
  /** The primary action that fills this list (an Add button, a link to the place it is made). */
  action?: ReactNode;
}) {
  return <EmptyState action={action} illustration={illustration} title={title} why={children} />;
}

/** Error card with a retry. Delegates to the platform ErrorState: 409 / `aborted` offers a reload. */
export function ErrorNote({ error, onRetry }: { error: unknown; onRetry?: () => void }) {
  return <ErrorState error={error} onRetry={onRetry} />;
}

/** Initials avatar — photos are not shown in the console yet. */
export function InitialsAvatar({ text, className }: { text: string; className?: string }) {
  return (
    <span
      aria-hidden
      className={clsx(
        "inline-flex size-8 shrink-0 items-center justify-center rounded-full bg-surface-secondary text-xs font-semibold text-surface-secondary-foreground",
        className,
      )}
    >
      {text}
    </span>
  );
}
