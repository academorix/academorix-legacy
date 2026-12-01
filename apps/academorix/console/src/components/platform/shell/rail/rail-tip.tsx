import { Tooltip } from "@heroui/react";
import type { ReactNode } from "react";

import { ShortcutKbd } from "#components/platform/command-center/shortcut-kbd";
import type { CommandShortcut } from "#components/platform/command-center/registry";

/** A tooltip for an icon-only rail button: its name and, when it has one, its key cap (ui.md, Keyboard keys). */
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
    <Tooltip delay={400}>
      {children}
      <Tooltip.Content offset={6} placement="top">
        <span className="flex items-center gap-2">
          {label}
          {shortcut ? <ShortcutKbd shortcut={shortcut} /> : null}
        </span>
      </Tooltip.Content>
    </Tooltip>
  );
}
