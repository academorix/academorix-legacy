import { cn } from "@heroui/styles";
import type { ReactNode } from "react";

import type { IconKey } from "@/lib/marketing/content";

import { Badge } from "../../badge";
import { Icon } from "../../icon";
import { cardCls } from "../../sections/shell";

/** The window every assistant mockup sits in: title bar with the assistant and a status badge. */
export function MockFrame({
  title,
  context,
  badge = "Coming soon",
  icon = "sparkles",
  children,
  className,
}: {
  title: string;
  context?: string;
  badge?: string;
  icon?: IconKey;
  children: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn(cardCls, "flex w-full flex-col overflow-hidden", className)}>
      <div className="flex items-center justify-between gap-3 border-b border-separator bg-surface-secondary/60 px-4 py-3">
        <div className="flex min-w-0 items-center gap-2">
          <span className="flex size-7 shrink-0 items-center justify-center rounded-(--radius) bg-default">
            <Icon className="size-4 text-mark" name={icon} />
          </span>
          <span className="flex min-w-0 flex-col">
            <span className="truncate text-sm font-semibold">{title}</span>
            {context ? <span className="type-caption truncate text-muted">{context}</span> : null}
          </span>
        </div>
        <Badge>{badge}</Badge>
      </div>
      <div className="flex flex-col gap-4 p-4 sm:p-5">{children}</div>
    </div>
  );
}

/** Explainability line: every insight in a mockup shows the data it used. */
export function BasedOn({
  children,
  label = "Based on:",
}: {
  children: ReactNode;
  label?: string;
}) {
  return (
    <p className="flex items-start gap-1.5 text-xs text-muted">
      <Icon className="mt-px size-3.5 shrink-0" name="bulb" />
      <span>
        <span className="font-semibold text-foreground">{label}</span> {children}
      </span>
    </p>
  );
}

/** Small block heading inside a mockup. */
export function MockHeading({ children }: { children: ReactNode }) {
  return <p className="type-label text-muted">{children}</p>;
}
