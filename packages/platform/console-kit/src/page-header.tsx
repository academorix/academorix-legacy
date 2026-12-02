/*
 * The page frame and the page's one header (apps/academorix/docs/src/internal/standards/ui.md 5g.2: "One PageShell frame per
 * page ... one PageHeader"; page widths: document 720, list up to 1600).
 *
 *   document  a record's detail, a form, a report to read: one centred column, 720 px
 *   list      tables, card grids, dashboards: the full work area, up to 1600 px
 *
 * The Academorix console's own shell (with its `canvas` frame and Refine wiring) stays in the
 * console. Moved from apps/oversight/oversight/src/components/kit-console/page-header.tsx (ACA-1292).
 */
import { clsx } from "clsx";
import type { ReactNode } from "react";

import { InlineHelp, type InlineHelpContent } from "./inline-help";

export type PageShellVariant = "document" | "list";

/**
 * The frame of one page.
 *
 * @param props.variant - `document` (one 720 px column) or `list` (up to 1600 px)
 * @param props.className - extra classes
 * @param props.children - the page
 */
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

/**
 * The page's title row: the title in the heading face, a description, actions.
 *
 * @param props.title - the page title
 * @param props.count - a figure right after the title (the register's total), already formatted
 * @param props.description - a line under the title
 * @param props.actions - buttons at the end of the row; ONE primary
 * @param props.help - an info button beside the title that explains the page
 */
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
