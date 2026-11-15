import type { EntityRef } from "@academorix/oversight-api";
import type { ReactNode } from "react";

import { Pressable } from "@/components/pressable";
import { useDrawers } from "@/lib/drawer";

/**
 * A thing that opens its drawer when pressed: an academy's name, an area, an alert, a visit.
 * The shared pressable, so it has the hand, every state and a keyboard path; it reads as the
 * text it wraps. With `block`, the whole row is the target.
 */
export function EntityLink({
  entity,
  children,
  className,
  block = false,
  label,
  on,
}: {
  entity: EntityRef;
  children: ReactNode;
  className?: string;
  block?: boolean;
  /** An accessible name when the content alone does not say what opens. */
  label?: string;
  /** The surface the row sits on when it is not a plain surface (`block` only). */
  on?: "surface" | "secondary";
}) {
  const { open } = useDrawers();
  return (
    <Pressable
      className={className}
      label={label}
      look={block ? "row" : "text"}
      on={on}
      popup="dialog"
      onPress={() => open(entity)}
    >
      {children}
    </Pressable>
  );
}
