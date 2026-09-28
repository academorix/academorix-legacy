import type { ReactNode } from "react";

/** A profile tab's heading row: title + note, and the tab's one volt action. */
export function TabHeader({
  title,
  action,
  children,
}: {
  title: string;
  action?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-3">
      <div className="min-w-0">
        <h3 className="type-h3">{title}</h3>
        {children ? <p className="type-small mt-0.5 text-muted">{children}</p> : null}
      </div>
      {action ? <div className="flex shrink-0 flex-wrap gap-2 max-sm:w-full">{action}</div> : null}
    </div>
  );
}
