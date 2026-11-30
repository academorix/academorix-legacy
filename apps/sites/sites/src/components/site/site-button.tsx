import type { ButtonHTMLAttributes, ReactNode } from "react";

/*
 * The one button of the academy site (ui.md "Public academy sites: library-free", CTO 27 Nov 2026):
 * a plain `<button>` in plain markup, no component library, so the page stays light and works
 * before any script. `packages/academorix/cli/src/core/scripts/check/check-pressables.script.mjs` names this file, `nav-link.tsx` and `ext.tsx`
 * as the sites' primitives: a raw `<button>` or `onClick` anywhere else in the sites fails it.
 *
 *   - Keyboard: the native button, so Enter and Space press it (as the shared pressable), and a
 *     disabled one is skipped.
 *   - Focus: the brand's focus ring (`.ax :focus-visible`, src/styles/v3/10-brand.css) on keyboard focus.
 *   - Name: `children` is required (the words, or an icon with `aria-label`).
 *   - `type` is "button" unless the caller asks for "submit" or "reset"; `onPress` is the press (the
 *     event stays here). Without `onPress` it is still a button for an enhancer (`data-*`), a form
 *     or a popover (`popoverTarget`).
 *
 * No "use client": a server component draws it without a handler, a client component with one.
 * The look is the caller's class from the theming kit (`st-btn`, `st-link`, …).
 */
export function SiteButton({
  onPress,
  type = "button",
  children,
  ...rest
}: Omit<ButtonHTMLAttributes<HTMLButtonElement>, "onClick" | "type" | "children"> & {
  /** What a press does (pointer, Enter or Space). */
  onPress?: () => void;
  type?: "button" | "submit" | "reset";
  children: ReactNode;
}) {
  return (
    <button {...rest} onClick={onPress ? () => onPress() : undefined} type={type}>
      {children}
    </button>
  );
}
