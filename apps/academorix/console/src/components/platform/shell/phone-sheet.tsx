import { Sheet } from "@heroui-pro/react/sheet";
import { useState, type ReactNode } from "react";

import {
  PHONE_FULL,
  PHONE_HALF,
  phoneRestPoints,
} from "@/components/dashboard/drawer/drawer-model";

/*
 * A phone's sheet for menus and lists (R1-15): the account menu and the More sheet. A HeroUI Pro
 * Sheet from the bottom with three rest points (peek, half, full; a `fullHeight` one rests at full
 * only), a drag handle, the page dimmed behind it (solid under reduced transparency), the inner
 * body scrolling by itself, and the home indicator's safe area under the last row. Drawers use
 * `OverlaySheet`, which has the same rest points; this one is for content without a form or a stack.
 */

const SCRIM =
  "bg-background/55 backdrop-blur-[6px] " +
  "[@media(prefers-reduced-transparency:reduce)]:bg-background " +
  "[@media(prefers-reduced-transparency:reduce)]:backdrop-blur-none";

export function PhoneSheet({
  isOpen,
  onOpenChange,
  ariaLabel,
  fullHeight = false,
  initial = PHONE_HALF,
  testId,
  bare = false,
  children,
}: {
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
  ariaLabel: string;
  fullHeight?: boolean;
  /** The rest point it opens at (half by default). */
  initial?: number;
  testId?: string;
  /** The content lays itself out to the sheet's height and scrolls inside (a panel). */
  bare?: boolean;
  children: ReactNode;
}) {
  const start = fullHeight ? PHONE_FULL : initial;
  const [snap, setSnap] = useState<number | string | null>(start);
  // Opening (or a new start point while open) goes to the start point, while rendering.
  const [seen, setSeen] = useState({ isOpen, start });
  if (seen.isOpen !== isOpen || seen.start !== start) {
    setSeen({ isOpen, start });
    if (isOpen) setSnap(start);
  }
  return (
    <Sheet
      activeSnapPoint={snap}
      isOpen={isOpen}
      placement="bottom"
      snapPoints={[...phoneRestPoints(fullHeight)]}
      onActiveSnapPointChange={setSnap}
      onOpenChange={onOpenChange}
    >
      <Sheet.Backdrop className={SCRIM}>
        <Sheet.Content className="w-full">
          <Sheet.Dialog
            aria-label={ariaLabel}
            className="flex h-full flex-col shadow-overlay"
            data-testid={testId}
          >
            <Sheet.Handle />
            <div
              className={
                bare
                  ? "flex min-h-0 flex-1 flex-col overflow-x-hidden pb-[env(safe-area-inset-bottom)]"
                  : "min-h-0 flex-1 overflow-y-auto overflow-x-hidden overscroll-contain pb-[max(1rem,env(safe-area-inset-bottom))]"
              }
            >
              {children}
            </div>
          </Sheet.Dialog>
        </Sheet.Content>
      </Sheet.Backdrop>
    </Sheet>
  );
}
