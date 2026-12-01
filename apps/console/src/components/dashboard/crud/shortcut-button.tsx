import { Button } from "@heroui/react";
import type { ComponentProps, ReactNode } from "react";

import { useAriaKeyShortcuts } from "@/components/platform/command-center/shortcut-kbd";
import { ShortcutTip } from "@/components/platform/command-center/shortcut-tip";
import { SHORTCUTS, type ShortcutId } from "@/components/platform/command-center/shortcuts";
import { useShortcut } from "@/components/platform/command-center/use-shortcut";

/**
 * A button that a shortcut from the one table also presses (launch feedback #61): it binds the
 * key while mounted and enabled and announces it (`aria-keyshortcuts`). The key cap is shown in
 * its tooltip beside the label, never on the button face (ui.md "Keyboard keys"). A disabled or
 * hidden button binds nothing that fires.
 */
export function ShortcutButton({
  shortcut,
  label,
  icon,
  ...props
}: Omit<ComponentProps<typeof Button>, "children"> & {
  shortcut: ShortcutId;
  /** The button's words; the tooltip repeats them beside the key cap. */
  label: string;
  /** A leading icon (`aria-hidden`). */
  icon?: ReactNode;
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
    <ShortcutTip label={label} shortcut={s}>
      <Button aria-keyshortcuts={ariaKeys} {...props}>
        {icon}
        {label}
      </Button>
    </ShortcutTip>
  );
}
