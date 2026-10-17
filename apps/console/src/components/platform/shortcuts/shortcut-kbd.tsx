import { Kbd } from "@heroui/react";
import { clsx } from "clsx";

import { comboGlyphs, SHORTCUTS, type KeyCombo, type ShortcutId } from "./shortcuts";
import { useIsApplePlatform } from "./use-shortcut";

/**
 * A registry shortcut drawn with HeroUI `Kbd` (⌘K, ⌘↵, Esc). Decorative — the control it sits
 * in carries `aria-keyshortcuts` — and hidden on touch-only devices, where there is no keyboard
 * to press it on. Pass `id` for a registry entry, or `combo` for a command's own chord.
 */
export function ShortcutKbd({
  id,
  combo,
  className,
  always,
}: {
  id?: ShortcutId;
  combo?: KeyCombo;
  className?: string;
  /** Show on touch devices too (the "?" sheet lists keys for an attached keyboard). */
  always?: boolean;
}) {
  const mac = useIsApplePlatform();
  const c = combo ?? (id ? SHORTCUTS[id].combo : null);
  if (!c) return null;
  const { glyphs, text } = comboGlyphs(c, mac);
  return (
    <Kbd
      aria-hidden
      className={clsx("bidi-ltr", !always && "hidden pointer-fine:inline-flex", className)}
    >
      {glyphs.map((g) => (
        <Kbd.Abbr key={g} keyValue={g} />
      ))}
      {text ? <Kbd.Content>{text}</Kbd.Content> : null}
    </Kbd>
  );
}
