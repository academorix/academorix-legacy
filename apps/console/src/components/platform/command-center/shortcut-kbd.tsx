import { Kbd } from "@heroui/react";
import { isMac } from "@react-aria/utils";

import type { CommandShortcut } from "./registry";
import { shortcutText } from "./shortcuts";

/**
 * A shortcut drawn for this platform by the one formatter (`formatShortcut`): ⌘ ⇧ glyphs on
 * macOS, `Ctrl+Shift+K` elsewhere. Every key hint in the console goes through here.
 */
export function ShortcutKbd({
  shortcut,
  className,
}: {
  shortcut: CommandShortcut & { ctrl?: boolean; alt?: boolean };
  className?: string;
}) {
  return (
    <Kbd className={className}>
      <Kbd.Content>{shortcutText(shortcut, isMac() ? "mac" : "other")}</Kbd.Content>
    </Kbd>
  );
}
