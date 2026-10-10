import { isApiError, isNotAvailable } from "@academorix/api";
import { ArrowRotateLeft, TriangleExclamation, Tray } from "@gravity-ui/icons";
import { Button, Card, Skeleton } from "@heroui/react";
import { clsx } from "clsx";
import type { ReactNode } from "react";

import { useT } from "@/lib/i18n";

import { TitleWithHelp } from "./help/page-help";
import type { PageHelpId } from "./help/registry";
import { isHttpError } from "./refine/http-error";
import { SpotIllustration, type SpotName } from "./spot-illustration";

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

/** A dashboard / overview: a row of KPI tiles, then `rows` list rows. */
export function KpiSkeleton({ rows = 5, label }: SkeletonProps) {
  return (
    <SkeletonFrame className="space-y-6 py-2" label={label}>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {Array.from({ length: 4 }, (_, i) => (
          <div key={i} className="space-y-3 rounded-2xl bg-surface p-4">
            <Skeleton className="h-3 w-24 rounded-sm" />
            <Skeleton className="h-7 w-20 rounded-sm" />
          </div>
        ))}
      </div>
      <div className="space-y-3">
        {Array.from({ length: rows }, (_, i) => (
          <div key={i} className="flex items-center gap-3">
            <Skeleton className="h-3 flex-1 rounded-sm" />
            <Skeleton className="h-3 w-20 rounded-sm" />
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
        <Skeleton className="size-14 shrink-0 rounded-full" />
        <div className="flex-1 space-y-2">
          <Skeleton className="h-5 w-48 max-w-full rounded-sm" />
          <Skeleton className="h-3 w-32 rounded-sm" />
        </div>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        {Array.from({ length: rows }, (_, i) => (
          <div key={i} className="space-y-2">
            <Skeleton className="h-3 w-20 rounded-sm" />
            <Skeleton className="h-4 w-40 max-w-full rounded-sm" />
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
          <Skeleton className="h-3 w-28 rounded-sm" />
          <Skeleton className="h-10 w-full rounded-xl" />
        </div>
      ))}
      <Skeleton className="h-10 w-28 rounded-xl" />
    </SkeletonFrame>
  );
}

export function EmptyNote({
  title,
  children,
  illustration,
}: {
  title: string;
  children?: ReactNode;
  /** A brand spot illustration in place of the tray icon (schedule, attendance, payments…). */
  illustration?: SpotName;
}) {
  return (
    <div className="flex flex-col items-center justify-center gap-2 px-4 py-10 text-center">
      {illustration ? (
        <SpotIllustration className="mb-2 max-w-[220px]" name={illustration} />
      ) : (
        <Tray aria-hidden className="size-6 text-muted" />
      )}
      <p className="font-semibold">{title}</p>
      {children ? <p className="type-small max-w-sm text-muted">{children}</p> : null}
    </div>
  );
}

/** Error card with a retry. `aborted` means the data changed underneath us — reload. */
export function ErrorNote({ error, onRetry }: { error: unknown; onRetry?: () => void }) {
  const t = useT();
  // "Not available yet" is a build decision, not a fault: say so, and don't offer a retry.
  const notYet = isNotAvailable(error) || (isHttpError(error) && error.notAvailable === true);
  const message = notYet
    ? t("console.state.unavailable")
    : isApiError(error)
      ? error.code === "permission_denied"
        ? t("console.state.noAccess")
        : error.code === "unavailable"
          ? t("console.state.offline")
          : error.message
      : t("console.state.loadFailedBody");
  return (
    <div
      className="flex flex-col items-center justify-center gap-3 px-4 py-10 text-center"
      data-testid={notYet ? "not-available" : "error-note"}
      role="alert"
    >
      <TriangleExclamation aria-hidden className="size-6 text-danger" />
      <p className="font-semibold">
        {notYet ? t("common.comingSoon") : t("console.state.loadFailed")}
      </p>
      <p className="type-small max-w-sm text-muted">{message}</p>
      {onRetry && !notYet ? (
        <Button size="sm" variant="secondary" onPress={onRetry}>
          <ArrowRotateLeft aria-hidden className="size-4" />
          {t("console.state.retry")}
        </Button>
      ) : null}
    </div>
  );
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
