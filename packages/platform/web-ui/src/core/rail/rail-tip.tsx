import { Tooltip } from "@heroui/react";
import type { ReactNode } from "react";

/**
 * A tooltip for an icon-only rail button: its name and, when it has one, its key cap (ui.md, Keyboard keys).
 * The key cap is drawn by the app (`hint`): the console passes its shortcut system's `ShortcutKbd`; an app
 * with no shortcuts passes none.
 */
export function RailTip({
  label,
  hint,
  children,
}: {
  label: string;
  /** The key cap shown after the name (a node, so this part names no shortcut system). */
  hint?: ReactNode;
  /** One pressable element (a Button). */
  children: ReactNode;
}) {
  return (
    <Tooltip delay={400}>
      {children}
      <Tooltip.Content offset={6} placement="top">
        <span className="flex items-center gap-2">
          {label}
          {hint}
        </span>
      </Tooltip.Content>
    </Tooltip>
  );
}
