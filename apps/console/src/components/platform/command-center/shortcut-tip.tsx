import { Tooltip } from "@heroui/react";
import type { ReactElement, ReactNode } from "react";

import { useSingleKeyShortcuts } from "../preferences";

import type { CommandShortcut } from "./registry";
import { ShortcutKbd } from "./shortcut-kbd";
import { shortcutLive } from "./shortcuts";

/**
 * Where a button's shortcut is shown (ui.md "Keyboard keys"): in its tooltip, beside its name,
 * never on the button face. The button keeps its own `aria-keyshortcuts`, so the key is still
 * announced; the tooltip is for pointer and keyboard users who look for it. A single-key
 * shortcut the person turned off has no tooltip (it would not work), unless `always`.
 *
 *   <ShortcutTip label={label} shortcut={SHORTCUTS.primary}>
 *     <Button aria-keyshortcuts={keys} onPress={save}>{label}</Button>
 *   </ShortcutTip>
 */
export function ShortcutTip({
  label,
  shortcut,
  always = false,
  children,
}: {
  /** The button's name, repeated beside the key cap. */
  label: ReactNode;
  shortcut: CommandShortcut & { ctrl?: boolean; alt?: boolean };
  /** Show the key even when single-key shortcuts are off (a key that always works, like Enter). */
  always?: boolean;
  /** One pressable element (a Button): React Aria hands it the tooltip's trigger props. */
  children: ReactElement;
}) {
  const on = useSingleKeyShortcuts();
  if (!always && !shortcutLive(shortcut, on)) return children;
  return (
    <Tooltip delay={300}>
      {children}
      <Tooltip.Content placement="top">
        <span className="flex items-center gap-2">
          {label}
          <ShortcutKbd always={always} shortcut={shortcut} />
        </span>
      </Tooltip.Content>
    </Tooltip>
  );
}
