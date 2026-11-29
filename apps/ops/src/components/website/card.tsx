import type { ReactNode } from "react";

/*
 * The card the Ops Website boards draw around every panel: a 6 px surface, a header row (14 px
 * semibold title, an optional lit icon square before it, an aside at the end) with a rule under it,
 * and a padded body. `header` replaces the title row when a panel writes its own (a title with a
 * status chip and a key under it).
 */
export function Card({
  label,
  title,
  icon,
  aside,
  header,
  className,
  bodyClassName,
  children,
}: {
  /** The region's accessible name (defaults to `title`). */
  label?: string;
  title?: string;
  icon?: ReactNode;
  aside?: ReactNode;
  header?: ReactNode;
  className?: string;
  bodyClassName?: string;
  children: ReactNode;
}) {
  return (
    <section
      aria-label={label ?? title}
      className={`min-w-0 overflow-hidden rounded-surface border border-separator bg-surface ${className ?? ""}`}
    >
      <div className="flex items-center justify-between gap-3 border-b border-separator px-4 py-3.5">
        {header ?? (
          <h2 className="flex min-w-0 items-center gap-2 type-small font-semibold">
            {icon ? (
              <span
                aria-hidden
                className="grid size-7 shrink-0 place-items-center rounded-control bg-accent-soft text-accent-soft-foreground shadow-[inset_0_0_0_1px_color-mix(in_oklab,var(--mark)_55%,transparent)]"
              >
                {icon}
              </span>
            ) : null}
            <span className="truncate">{title}</span>
          </h2>
        )}
        {aside}
      </div>
      <div className={bodyClassName ?? "p-4"}>{children}</div>
    </section>
  );
}
