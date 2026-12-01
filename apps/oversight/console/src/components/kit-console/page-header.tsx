// Local copy: to be replaced by the shared UI kit after launch (see apps/academorix/console/src/components/dashboard/ui.tsx and apps/academorix/console/src/components/dashboard/layout/page-shell.tsx)
import { clsx } from "clsx";
import type { ReactNode } from "react";

import { InlineHelp, type InlineHelpContent } from "./inline-help";

/*
 * The page frame and the page's one header (apps/academorix/help/src/internal/standards/ui.md 5g.2: "One PageShell frame per
 * page ... one PageHeader"; page widths: document 720, list up to 1600).
 *
 *   document  a record's detail, a form, a report to read: one centred column, 720 px
 *   list      tables, card grids, dashboards: the full work area, up to 1600 px
 *
 * The console's third frame, `canvas`, is the map workspace here and has its own shell.
 */

export type PageShellVariant = "document" | "list";

export function PageShell({
  variant,
  className,
  children,
}: {
  variant: PageShellVariant;
  className?: string;
  children: ReactNode;
}) {
  return (
    <div
      className={clsx(
        "mx-auto w-full min-w-0 space-y-5",
        variant === "document" ? "max-w-[720px]" : "max-w-[1600px]",
        className,
      )}
      data-page-layout={variant}
    >
      {children}
    </div>
  );
}

/** Page title row: the title in the authority's heading face, a description, actions. */
export function PageHeader({
  title,
  count,
  description,
  actions,
  help,
}: {
  title: string;
  /** A figure right after the title (the register's total), already formatted. */
  count?: ReactNode;
  description?: ReactNode;
  /** Buttons at the end of the row. ONE primary. */
  actions?: ReactNode;
  /** An info icon beside the title that explains the page. */
  help?: InlineHelpContent;
}) {
  return (
    <header className="flex flex-wrap items-end justify-between gap-4" data-slot="page-header">
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <h1 className="type-page-title flex flex-wrap items-baseline gap-x-3">
            {title}
            {count !== undefined && count !== null ? (
              <span className="text-muted">{count}</span>
            ) : null}
          </h1>
          {help ? <InlineHelp label={title} {...help} /> : null}
        </div>
        {description ? (
          <div className="mt-2 max-w-3xl text-sm text-muted">{description}</div>
        ) : null}
      </div>
      {actions ? (
        <div className="flex max-w-full min-w-0 flex-wrap items-center gap-2">{actions}</div>
      ) : null}
    </header>
  );
}
