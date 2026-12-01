import { Card, Skeleton, Spinner } from "@heroui/react";
import { clsx } from "clsx";
import { lazy, Suspense, type ReactNode } from "react";

import { ErrorState } from "@/components/platform/error-state";
import { useT } from "@/components/i18n/i18n";

import { TitleWithHelp } from "./help/page-help";
import type { PageHelpId } from "./help/registry";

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

/** A line's height without words: a hold keeps the real line box of its type. */
const LINE = "\u00a0";

/**
 * Where a `PageHeader` with a description and actions will paint, at its height: the same rows
 * (the title's line and help button, the description's line, the actions) with skeletons in them,
 * so the header that replaces it moves nothing below. Inert: nothing in it can be reached.
 */
export function PageHeaderHold() {
  return (
    <header
      inert
      className="flex flex-wrap items-end justify-between gap-4"
      data-testid="page-header-hold"
    >
      <div className="min-w-0">
        <TitleWithHelp>
          {/* The title's own element (an h1, as PageHeader's), so the hold has its line box; inert and hidden. */}
          <h1 aria-hidden className="relative w-56 max-w-full type-title leading-none italic">
            <span className="invisible">{LINE}</span>
            <Skeleton className="absolute inset-0 rounded-control" />
          </h1>
        </TitleWithHelp>
        <div className="relative mt-2 w-40 max-w-full type-small">
          <span className="invisible">{LINE}</span>
          <Skeleton className="absolute inset-x-0 inset-y-1 rounded-control" />
        </div>
      </div>
      <Skeleton className="h-8 w-28 rounded-control" />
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
      {/* Card padding is the density token (1rem = the old px-4 / pt-4 / pb-4 when comfortable). */}
      <div className="flex items-start justify-between gap-3 px-(--density-card-p) pt-(--density-card-p) pb-3">
        <div className="min-w-0">
          <h2 className="type-h3">{title}</h2>
          {description ? <p className="type-small text-muted">{description}</p> : null}
        </div>
        {action}
      </div>
      <div className={clsx("min-w-0 px-(--density-card-p) pb-(--density-card-p)", bodyClassName)}>
        {children}
      </div>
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
          <Skeleton className="size-8 shrink-0" />
          <Skeleton className="h-3 flex-1" />
          <Skeleton className="h-3 w-20" />
        </div>
      ))}
    </div>
  );
}

/**
 * One placeholder block shaped by the caller (a title bar, a preview tile). The only place a
 * screen gets a bare skeleton from, so the implementation can change in this file.
 */
export function SkeletonBlock({ className }: { className?: string }) {
  return <Skeleton className={className} />;
}

/**
 * A short wait inside a step or panel ("Checking eligibility…"): the library spinner beside the
 * sentence that says what is being checked, in one status region (backlog T2).
 */
export function CheckingLine({ children }: { children: ReactNode }) {
  return (
    <p aria-busy="true" className="flex items-center gap-2 type-small text-muted" role="status">
      <Spinner aria-hidden className="shrink-0" size="sm" />
      <span>{children}</span>
    </p>
  );
}

type SkeletonProps = { rows?: number; label?: string };

/** Busy wrapper shared by the page-shaped skeletons (one status region, one accessible name). */
function SkeletonFrame({
  label,
  className,
  children,
}: {
  label?: string;
  className?: string;
  children: ReactNode;
}) {
  const t = useT();
  return (
    <div
      aria-busy="true"
      aria-label={label ?? t("console.state.loading")}
      className={className}
      role="status"
    >
      {children}
    </div>
  );
}

// The KPI primitive pulls HeroUI Pro's chart kit (recharts, ~125 KiB gzip) and the page skeleton
// renders on the first load: load its tiles on demand, with plain tiles until then (row 30).
const KpiStripSkeleton = lazy(() =>
  import("./analytics/kpi-strip").then((m) => ({ default: m.KpiStripSkeleton })),
);

function PlainKpiTiles() {
  return (
    <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
      {Array.from({ length: 4 }, (_, i) => (
        <div key={i} className="space-y-3 rounded-surface bg-surface p-4">
          <Skeleton className="h-3 w-24" />
          <Skeleton className="h-7 w-20" />
        </div>
      ))}
    </div>
  );
}

/** A dashboard / overview: a row of KPI tiles, then `rows` list rows. */
export function KpiSkeleton({ rows = 5, label }: SkeletonProps) {
  const t = useT();
  return (
    <SkeletonFrame className="space-y-6 py-2" label={label}>
      {/* The tiles are the KPI primitive's own loading state (E23), not hand-drawn frames. */}
      <Suspense fallback={<PlainKpiTiles />}>
        <KpiStripSkeleton label={label ?? t("console.state.loading")} />
      </Suspense>
      <div className="space-y-3">
        {Array.from({ length: rows }, (_, i) => (
          <div key={i} className="flex items-center gap-3">
            <Skeleton className="h-3 flex-1" />
            <Skeleton className="h-3 w-20" />
          </div>
        ))}
      </div>
    </SkeletonFrame>
  );
}

/** A record page: avatar + title block, then `rows` label / value pairs. */
export function DetailSkeleton({ rows = 6, label }: SkeletonProps) {
  return (
    <SkeletonFrame className="space-y-6 py-2" label={label}>
      <div className="flex items-center gap-4">
        <Skeleton className="size-14 shrink-0" />
        <div className="flex-1 space-y-2">
          <Skeleton className="h-5 w-48 max-w-full" />
          <Skeleton className="h-3 w-32" />
        </div>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        {Array.from({ length: rows }, (_, i) => (
          <div key={i} className="space-y-2">
            <Skeleton className="h-3 w-20" />
            <Skeleton className="h-4 w-40 max-w-full" />
          </div>
        ))}
      </div>
    </SkeletonFrame>
  );
}

/** A settings / edit form: `rows` label + input pairs and a button. */
export function FormSkeleton({ rows = 5, label }: SkeletonProps) {
  return (
    <SkeletonFrame className="max-w-xl space-y-5 py-2" label={label}>
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="space-y-2">
          <Skeleton className="h-3 w-28" />
          <Skeleton className="h-10 w-full" />
        </div>
      ))}
      <Skeleton className="h-10 w-28" />
    </SkeletonFrame>
  );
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
        "inline-flex size-8 shrink-0 items-center justify-center rounded-full bg-surface-secondary type-caption font-semibold text-surface-secondary-foreground",
        className,
      )}
    >
      {text}
    </span>
  );
}
