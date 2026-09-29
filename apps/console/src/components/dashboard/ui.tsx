import { isApiError } from "@academorix/api";
import { ArrowRotateLeft, TriangleExclamation, Tray } from "@gravity-ui/icons";
import { Button, Card, Skeleton } from "@heroui/react";
import { clsx } from "clsx";
import type { ReactNode } from "react";

import { SpotIllustration, type SpotName } from "./spot-illustration";

/** Page title row: upright-italic title (≤ 28px in operator surfaces), description, actions. */
export function PageHeader({
  title,
  description,
  actions,
}: {
  title: string;
  description?: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <header className="flex flex-wrap items-end justify-between gap-4">
      <div className="min-w-0">
        <h1 className="type-title text-[28px] leading-none italic">{title}</h1>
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

/** Brand stat tile: a 3px mark rule on the inline-start edge, tabular data numerals. */
export function StatTile({
  label,
  value,
  detail,
  tone,
}: {
  label: string;
  value: ReactNode;
  detail?: ReactNode;
  tone?: "danger" | "warning";
}) {
  return (
    <Card className="min-w-0 p-3 sm:p-4">
      <dl className="flex flex-col border-s-[3px] border-(--mark) ps-3.5">
        <dt className="type-label order-2 mt-2 text-muted">{label}</dt>
        <dd className="order-1 text-xl leading-[1.1] font-semibold tabular-nums [overflow-wrap:anywhere] sm:text-[26px]">
          {value}
        </dd>
        {detail ? (
          <dd
            className={clsx(
              "type-small order-3 mt-1",
              tone === "danger"
                ? "text-danger"
                : tone === "warning"
                  ? "text-warning"
                  : "text-muted",
            )}
          >
            {detail}
          </dd>
        ) : null}
      </dl>
    </Card>
  );
}

export function StatTileSkeleton() {
  return (
    <Card className="p-4">
      <div className="space-y-3 border-s-[3px] border-separator ps-3.5">
        <Skeleton className="h-7 w-24 rounded-sm" />
        <Skeleton className="h-3 w-32 rounded-sm" />
      </div>
    </Card>
  );
}

export function RowsSkeleton({ rows = 6, label = "Loading" }: { rows?: number; label?: string }) {
  return (
    <div aria-busy="true" aria-label={label} className="space-y-3 py-2" role="status">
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
  const message = isApiError(error)
    ? error.code === "permission_denied"
      ? "Your role can't see this section."
      : error.message
    : "Something went wrong loading this section.";
  return (
    <div
      className="flex flex-col items-center justify-center gap-3 px-4 py-10 text-center"
      role="alert"
    >
      <TriangleExclamation aria-hidden className="size-6 text-danger" />
      <p className="font-semibold">Couldn&apos;t load this</p>
      <p className="type-small max-w-sm text-muted">{message}</p>
      {onRetry ? (
        <Button size="sm" variant="secondary" onPress={onRetry}>
          <ArrowRotateLeft aria-hidden className="size-4" />
          Try again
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
