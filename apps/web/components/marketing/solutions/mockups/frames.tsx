"use client";

import { cn } from "@heroui/styles";
import type { ReactNode } from "react";

import { useTx } from "@/components/site/use-tx";

/**
 * A console window drawn in CSS: a title bar with the page path, then the page. Pure
 * illustration — the figure carries the description, everything inside is hidden.
 */
export function ConsoleFrame({
  label,
  path,
  children,
  className,
}: {
  label: string;
  path: string;
  children: ReactNode;
  className?: string;
}) {
  const tx = useTx();
  return (
    <figure aria-label={label} className={cn("w-full max-w-[560px] min-w-0", className)} role="img">
      <div
        aria-hidden
        className="overflow-hidden rounded-[6px] bg-surface shadow-[0_0_0_1px_var(--separator),0_24px_48px_-24px_oklch(0_0_0/0.35)]"
      >
        <div className="flex items-center gap-3 border-b border-separator bg-surface-secondary px-4 py-2.5">
          <span className="flex gap-1.5">
            <span className="size-2.5 rounded-full bg-default" />
            <span className="size-2.5 rounded-full bg-default" />
            <span className="size-2.5 rounded-full bg-default" />
          </span>
          <span className="truncate rounded-(--radius) bg-surface px-2 py-0.5 text-[11px] text-muted">
            {tx("console · {path}", { path: tx(path) })}
          </span>
        </div>
        <div className="flex flex-col gap-3 p-4 text-[12px] sm:p-5">{children}</div>
      </div>
    </figure>
  );
}

/** Small surface tile used inside mockups. */
export const tile = "rounded-[6px] bg-surface-secondary p-3";

/** Skewed brand marker (the "lean" bar). */
export function Lean({ className }: { className?: string }) {
  return (
    <span
      aria-hidden
      className={cn(
        "inline-block h-1 w-3 shrink-0 bg-mark [transform:skewX(var(--lean))]",
        className,
      )}
    />
  );
}

/** Horizontal meter: value 0–100 with a coloured fill. */
export function Meter({ value, className }: { value: number; className?: string }) {
  return (
    <span className="block h-1.5 w-full overflow-hidden rounded-full bg-default">
      <span
        className={cn("block h-full rounded-full bg-mark", className)}
        style={{ width: `${value}%` }}
      />
    </span>
  );
}

/** Abstract avatar: initial on a tinted disc (never a photo). */
export function Avatar({ name, className }: { name: string; className?: string }) {
  return (
    <span
      className={cn(
        "flex size-7 shrink-0 items-center justify-center rounded-full bg-accent-soft text-[11px] font-semibold text-accent-soft-foreground",
        className,
      )}
    >
      {name.charAt(0)}
    </span>
  );
}
