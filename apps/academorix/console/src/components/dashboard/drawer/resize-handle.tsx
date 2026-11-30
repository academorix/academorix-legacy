import { useRef, type KeyboardEvent, type PointerEvent } from "react";

import { useT } from "@/components/i18n/i18n";
import { DRAWER_MIN_WIDTH, draggedWidth, maxWidthFor, nextSnap, snapWidth } from "./drawer-model";

/*
 * The drawer's resize handle (R1-39): a vertical separator on the edge that faces the page. Drag
 * it (snaps to 560 / 760 / 1040 near them), move it with the arrow keys (a step to the next
 * snap), double-click or press Home to go back to the size the drawer was built for.
 * HeroUI Pro's `Resizable` splits sibling panels inside one container; a drawer is one
 * fixed-position panel, so this is the same separator pattern on a single edge.
 */
export function ResizeHandle({
  width,
  side,
  fallback,
  onPreview,
  onCommit,
}: {
  width: number;
  /** The physical edge the drawer is docked to. */
  // rtl-physical: the caller derives the physical edge from the page direction (pointer maths)
  side: "left" | "right";
  fallback: number;
  onPreview: (w: number) => void;
  onCommit: (w: number) => void;
}) {
  const t = useT();
  const drag = useRef<{ x: number; start: number } | null>(null);
  const viewport = () => window.innerWidth;

  const onPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = { x: e.clientX, start: width };
  };
  const onPointerMove = (e: PointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    if (d) onPreview(draggedWidth(d.start, d.x, e.clientX, side, viewport()));
  };
  const end = (e: PointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    if (!d) return;
    drag.current = null;
    onCommit(snapWidth(draggedWidth(d.start, d.x, e.clientX, side, viewport()), viewport()));
  };
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    // "Wider" is toward the page: the inline-start arrow on the right, the other on the left.
    const wider = side === "right" ? "ArrowLeft" : "ArrowRight";
    const narrower = side === "right" ? "ArrowRight" : "ArrowLeft";
    if (e.key === wider) onCommit(nextSnap(width, 1, viewport()));
    else if (e.key === narrower) onCommit(nextSnap(width, -1, viewport()));
    else if (e.key === "Home") onCommit(fallback);
    else return;
    e.preventDefault();
    e.stopPropagation();
  };

  return (
    <div
      aria-label={t("console.drawer.resize")}
      aria-orientation="vertical"
      aria-valuemax={maxWidthFor(viewport())}
      aria-valuemin={DRAWER_MIN_WIDTH}
      aria-valuenow={width}
      className="group absolute inset-y-0 start-0 z-10 hidden w-3 cursor-col-resize touch-none items-center justify-center outline-none md:flex"
      data-slot="drawer-resize-handle"
      role="separator"
      tabIndex={0}
      onDoubleClick={() => onCommit(fallback)}
      onKeyDown={onKeyDown}
      onPointerCancel={end}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={end}
    >
      {/* The bar shows only while pointed at or focused; the separator itself stays reachable. */}
      <span className="h-10 w-1 rounded-control bg-separator opacity-0 transition-[opacity,background-color] group-hover:bg-accent group-hover:opacity-100 group-focus-visible:bg-accent group-focus-visible:opacity-100 group-focus-visible:ring-2 group-focus-visible:ring-focus motion-reduce:transition-none" />
    </div>
  );
}
