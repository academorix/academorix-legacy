import { clsx } from "clsx";
import type { ReactNode } from "react";

/*
 * A person's own written words shown as written: the reason of a request or an appeal, a note, a
 * script to read out. A quiet tinted block, kept line for line (`whitespace-pre-wrap`). It is not
 * a message of the product (a tip, a warning, an error is a `Notice`), which is why it has no icon
 * and no status; `scripts/check-console-rules.mjs` lists this file as the one place the tint
 * lives.
 */
export function TextBlock({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <p
      className={clsx(
        "rounded-control bg-surface-secondary px-3 py-2 whitespace-pre-wrap",
        className,
      )}
    >
      {children}
    </p>
  );
}
