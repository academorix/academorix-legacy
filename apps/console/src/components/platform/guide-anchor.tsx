import type { ReactNode } from "react";

/*
 * Guide anchors (plan ai-full-scope §15): a stable name on a key control, `data-guide-id`, that
 * the guide player and AI spotlight find it by. The Sidekick never reads the page's markup: it
 * knows anchors only from the build-time manifest (`packages/academorix/cli/src/core/scripts/gen/guide-anchors-gen.script.mjs` collects
 * every `guideId="…"` literal). Shared wrappers (page header actions, drawer headers, tabs, table
 * rows, fields) take a `guideId` prop and render it with `guideAttrs`; anything else wraps the
 * control in `<GuideAnchor guideId="…">`. Playwright finds the same anchors (`[data-guide-id=…]`).
 */

/** The attribute a guide anchor renders as. */
export const GUIDE_ATTR = "data-guide-id";

/** Spread on an element: `{...guideAttrs(guideId)}` (nothing when there is no anchor). */
export const guideAttrs = (guideId: string | null | undefined): Record<string, string> =>
  guideId ? { [GUIDE_ATTR]: guideId } : {};

/** The element an anchor is on, or null. */
export const findAnchor = (guideId: string): HTMLElement | null =>
  typeof document === "undefined"
    ? null
    : document.querySelector<HTMLElement>(`[${GUIDE_ATTR}="${CSS.escape(guideId)}"]`);

/** Wraps a control that has no `guideId` prop of its own; keeps its layout (inline-flex). */
export function GuideAnchor({
  guideId,
  className,
  children,
}: {
  guideId: string;
  className?: string;
  children: ReactNode;
}) {
  return (
    <span className={className ?? "inline-flex shrink-0"} {...guideAttrs(guideId)}>
      {children}
    </span>
  );
}
