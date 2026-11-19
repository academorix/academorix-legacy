import { Kbd } from "@heroui/react";
import { isMac } from "@react-aria/utils";

import { useSingleKeyShortcuts } from "../preferences";

import type { CommandShortcut } from "./registry";
import { ariaKeyShortcuts, shortcutLive, shortcutText } from "./shortcuts";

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
 * A shortcut drawn for this platform by the one formatter (`formatShortcut`): ⌘ ⇧ glyphs on
 * macOS, `Ctrl+Shift+K` elsewhere. Every key hint in the console goes through here. A
 * single-key shortcut the person turned off draws nothing (it would not work), unless `always`
 * (the shortcuts sheet lists every key and says which are off).
 *
 * The hint is decoration by default: it is `aria-hidden`, so a button that shows it keeps its label as its
 * accessible name ("Import", not "Import Ctrl+Enter": `getByRole("button", { name: /^Import$/ })`
 * finds it). The shortcut itself is announced by the button's own `aria-keyshortcuts`
 * (`useAriaKeyShortcuts`, `ariaKeyShortcuts`: "Control+Enter", "Meta+Enter"). Where the hint IS the
 * content (the shortcuts sheet, the desktop shortcut list, the welcome tour that teaches a key) the
 * caller passes `decorative={false}` and it stays readable.
 */
export function ShortcutKbd({
  shortcut,
  className,
  always = false,
  decorative = true,
}: {
  shortcut: CommandShortcut & { ctrl?: boolean; alt?: boolean };
  className?: string;
  always?: boolean;
  /** False where the key text is the content, not a hint beside a label (see above). */
  decorative?: boolean;
}) {
  const on = useSingleKeyShortcuts();
  if (!always && !shortcutLive(shortcut, on)) return null;
  return (
    <Kbd aria-hidden={decorative ? true : undefined} className={className}>
      <Kbd.Content>{shortcutText(shortcut, isMac() ? "mac" : "other")}</Kbd.Content>
    </Kbd>
  );
}
