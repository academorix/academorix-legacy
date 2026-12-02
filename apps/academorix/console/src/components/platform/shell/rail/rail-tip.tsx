import { RailTip as SharedRailTip } from "@academorix/web-ui/rail";
import type { ReactNode } from "react";

import { ShortcutKbd } from "../../command-center/shortcut-kbd";
import type { CommandShortcut } from "../../command-center/registry";

/**
 * A tooltip for an icon-only rail button: its name and, when it has one, its key cap (ui.md, Keyboard keys).
 * The tooltip itself is `@academorix/web-ui/rail` (ACA-2653 R2); the console passes the key cap of its own
 * shortcut system.
 */
export function RailTip({
  label,
  shortcut,
  children,
}: {
  label: string;
  shortcut?: CommandShortcut;
  /** One pressable element (a Button). */
  children: ReactNode;
}) {
  return (
    <SharedRailTip hint={shortcut ? <ShortcutKbd shortcut={shortcut} /> : undefined} label={label}>
      {children}
    </SharedRailTip>
  );
}
