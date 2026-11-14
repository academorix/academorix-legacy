import type { EntityRef } from "@academorix/oversight-api";
import { clsx } from "clsx";
import type { ReactNode } from "react";

import { useDrawers } from "@/lib/drawer";

/**
 * A thing that opens its drawer when pressed: an academy's name, an area, an alert, a visit.
 * A real button, so it has the hand, a focus ring and a keyboard path; it reads as the text it
 * wraps. With `block`, the whole row is the target.
 */
export function EntityLink({
  entity,
  children,
  className,
  block = false,
  label,
}: {
  entity: EntityRef;
  children: ReactNode;
  className?: string;
  block?: boolean;
  /** An accessible name when the content alone does not say what opens. */
  label?: string;
}) {
  const { open } = useDrawers();
  return (
    <button
      aria-haspopup="dialog"
      aria-label={label}
      className={clsx(
        "rounded-sm text-start outline-offset-2 focus-visible:outline-2 focus-visible:outline-focus",
        block ? "block w-full hover:bg-surface-secondary" : "underline-offset-2 hover:underline",
        className,
      )}
      type="button"
      onClick={() => open(entity)}
    >
      {children}
    </button>
  );
}
