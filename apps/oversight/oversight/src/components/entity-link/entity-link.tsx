import type { EntityRef } from "@academorix/oversight-api";
import { Button } from "@heroui/react";
import { clsx } from "clsx";
import type { ReactNode } from "react";

import { Pressable } from "@/components/pressable/pressable";
import { useDrawers } from "@/functions/drawer.function";

/**
 * A thing that opens its drawer when pressed: an academy's name, an area, an alert, a visit.
 * It has the hand, every state and a keyboard path. Inline it reads as the text it wraps (the
 * shared pressable); with `block`, the whole row is the target and it is the library's ghost
 * button, so the hover and pressed steps come from the theme.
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
  if (block)
    return (
      <Button
        fullWidth
        aria-haspopup="dialog"
        aria-label={label}
        className={clsx(
          "h-auto min-h-0 justify-start rounded-none text-start font-normal [&>*]:min-w-0 [&>*]:flex-1",
          className,
        )}
        variant="ghost"
        onPress={() => open(entity)}
      >
        {children}
      </Button>
    );
  return (
    <Pressable
      className={className}
      label={label}
      look="text"
      popup="dialog"
      onPress={() => open(entity)}
    >
      {children}
    </Pressable>
  );
}
