import { Kbd } from "@heroui/react";
import { isMac } from "@react-aria/utils";

import { useSingleKeyShortcuts } from "../preferences";

import type { CommandShortcut } from "./registry";
import { ariaKeyShortcuts, shortcutLabel, shortcutLive } from "./shortcuts";

/**
 * `aria-keyshortcuts` for a button the given shortcuts also press, leaving out single-key ones the
 * person turned off (WCAG 2.1.4); undefined when none is live.
 */
export function useAriaKeyShortcuts(...shortcuts: CommandShortcut[]): string | undefined {
  const on = useSingleKeyShortcuts();
  const live = shortcuts.filter((s) => shortcutLive(s, on));
  return live.length ? live.map(ariaKeyShortcuts).join(" ") : undefined;
}

/**
 * A shortcut drawn for this platform: ⌘ ⇧ glyphs on macOS, `Ctrl+Shift+K` elsewhere. A
 * single-key shortcut the person turned off draws nothing (it would not work), unless `always`
 * (the shortcuts sheet lists every key and says which are off).
 */
export function ShortcutKbd({
  shortcut,
  className,
  always = false,
}: {
  shortcut: CommandShortcut;
  className?: string;
  always?: boolean;
}) {
  const on = useSingleKeyShortcuts();
  if (!always && !shortcutLive(shortcut, on)) return null;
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
