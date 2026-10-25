import { Kbd } from "@heroui/react";
import { isMac } from "@react-aria/utils";

import type { CommandShortcut } from "./registry";
import { shortcutLabel } from "./shortcuts";

/**
 * A shortcut drawn for this platform: ⌘ ⇧ glyphs on macOS, `Ctrl+Shift+K` elsewhere.
 * `decorative`: inside a button that announces it with `aria-keyshortcuts` — kept out of the
 * button's name ("Add team", not "Add team C").
 */
export function ShortcutKbd({
  shortcut,
  className,
  decorative,
}: {
  shortcut: CommandShortcut;
  className?: string;
  decorative?: boolean;
}) {
  const hidden = decorative || undefined;
  if (!isMac()) {
    return (
      <Kbd aria-hidden={hidden} className={className}>
        <Kbd.Content>{shortcutLabel(shortcut)}</Kbd.Content>
      </Kbd>
    );
  }
  return (
    <Kbd aria-hidden={hidden} className={className}>
      {shortcut.mod ? <Kbd.Abbr keyValue="command" /> : null}
      {shortcut.shift ? <Kbd.Abbr keyValue="shift" /> : null}
      {shortcut.key === "Enter" ? (
        <Kbd.Abbr keyValue="enter" />
      ) : (
        <Kbd.Content>{shortcut.key}</Kbd.Content>
      )}
    </Kbd>
  );
}
