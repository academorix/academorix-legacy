import { Kbd } from "@heroui/react";
import { isMac } from "@react-aria/utils";

import type { CommandShortcut } from "./registry";
import { shortcutLabel } from "./shortcuts";

/** A shortcut drawn for this platform: ⌘ ⇧ glyphs on macOS, `Ctrl+Shift+K` elsewhere. */
export function ShortcutKbd({
  shortcut,
  className,
}: {
  shortcut: CommandShortcut;
  className?: string;
}) {
  if (!isMac()) {
    return (
      <Kbd className={className}>
        <Kbd.Content>{shortcutLabel(shortcut)}</Kbd.Content>
      </Kbd>
    );
  }
  return (
    <Kbd className={className}>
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
