import { Button } from "@heroui/react";
import type { ComponentProps, ReactNode } from "react";

import {
  ShortcutKbd,
  useAriaKeyShortcuts,
} from "@/components/platform/command-center/shortcut-kbd";
import { SHORTCUTS, type ShortcutId } from "@/components/platform/command-center/shortcuts";
import { useShortcut } from "@/components/platform/command-center/use-shortcut";

/**
 * A button that a shortcut from the one table also presses (launch feedback #61): it binds the
 * key while mounted and enabled, draws the `<Kbd>` hint, and announces it (`aria-keyshortcuts`).
 * A disabled or hidden button binds nothing that fires.
 */
export function ShortcutButton({
  shortcut,
  hideKbd,
  children,
  ...props
}: Omit<ComponentProps<typeof Button>, "children"> & {
  shortcut: ShortcutId;
  hideKbd?: boolean;
  children: ReactNode;
}) {
  const s = SHORTCUTS[shortcut];
  const enabled = !props.isDisabled && !props.isPending;
  const ariaKeys = useAriaKeyShortcuts(s);
  useShortcut(
    s,
    () => {
      // Something open over the page (a drawer, a dialog) owns the keyboard.
      if (!document.querySelector('[role="dialog"], [role="alertdialog"]'))
        props.onPress?.(undefined as never);
    },
    enabled && Boolean(props.onPress),
  );
  return (
    <Button aria-keyshortcuts={ariaKeys} {...props}>
      {children}
      {hideKbd ? null : <ShortcutKbd className="ms-1 max-sm:hidden" shortcut={s} />}
    </Button>
  );
}
