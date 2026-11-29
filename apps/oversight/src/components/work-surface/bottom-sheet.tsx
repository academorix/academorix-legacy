import { clsx } from "clsx";
import { useRef, type PointerEvent, type ReactNode } from "react";

import { Pressable } from "@/components/pressable/pressable";
import { useI18n } from "@/components/i18n/i18n";

/*
 * The phone's secondary sidebar (UI standard W10): a sheet at the bottom of the screen with
 * three heights, a peek that carries the count, half, and full. The map above it stays usable,
 * so it is not a modal: no scrim, nothing goes inert. The handle is one button (a press moves
 * to the next height; a drag up or down moves one step), so the keyboard and a screen reader
 * reach every height. Hand-built: HeroUI Pro's Sheet is a modal overlay with a scrim, and the
 * map has to stay in reach behind this one.
 */

export type SheetSnap = "peek" | "half" | "full";
const NEXT: Record<SheetSnap, SheetSnap> = { peek: "half", half: "full", full: "peek" };
const UP: Record<SheetSnap, SheetSnap> = { peek: "half", half: "full", full: "full" };
const DOWN: Record<SheetSnap, SheetSnap> = { peek: "peek", half: "peek", full: "half" };

export function BottomSheet({
  label,
  peek,
  snap,
  onSnap,
  children,
}: {
  label: string;
  /** The height while it only shows its head. */
  peek: string;
  snap: SheetSnap;
  onSnap: (snap: SheetSnap) => void;
  /** The head (count, sort or the details' back button) first, then the scrolling body. */
  children: ReactNode;
}) {
  const { t } = useI18n();
  const start = useRef<number | null>(null);
  const moved = useRef(false);
  const down = (e: PointerEvent<HTMLElement>) => {
    start.current = e.clientY;
    moved.current = false;
  };
  const move = (e: PointerEvent<HTMLElement>) => {
    if (start.current === null) return;
    const dy = e.clientY - start.current;
    if (Math.abs(dy) < 36) return;
    start.current = null;
    moved.current = true;
    onSnap(dy < 0 ? UP[snap] : DOWN[snap]);
  };
  const up = () => {
    start.current = null;
  };
  return (
    <section
      aria-label={label}
      className={clsx(
        "bottom-sheet absolute inset-x-0 bottom-0 z-20 flex flex-col rounded-t-surface border-t border-separator bg-surface",
        snap === "full" && "rounded-t-none",
      )}
      data-snap={snap}
      style={{ height: snap === "peek" ? peek : snap === "half" ? "50%" : "100%" }}
    >
      <div
        className="bottom-sheet__handle grid h-6 w-full shrink-0 touch-none place-items-center"
        onPointerCancel={up}
        onPointerDown={down}
        onPointerMove={move}
        onPointerUp={up}
      >
        <Pressable
          className="grid h-6 w-full place-items-center"
          label={t(
            snap === "full" ? "oversight.surface.sheet.lower" : "oversight.surface.sheet.raise",
          )}
          onPress={() => {
            if (!moved.current) onSnap(NEXT[snap]);
            moved.current = false;
          }}
        >
          <span aria-hidden className="h-1 w-10 rounded-full bg-separator" />
        </Pressable>
      </div>
      <div className="flex min-h-0 flex-1 flex-col">{children}</div>
    </section>
  );
}
