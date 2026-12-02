import { clsx } from "clsx";
import { useMove } from "react-aria";
import { useEffect, useRef, useState, type ReactNode } from "react";

import { useI18n, useT } from "@/components/i18n/venue-i18n";

import { growSign, resized, type PanelSpec } from "./panel-width";

/*
 * A docked panel of a work surface (W5): full height under the top bar, surface colour, one hairline on its
 * inner edge, its own scroll, no shadow. It pushes the surface instead of floating over it, opens and closes in
 * 200 ms with the surface resizing beside it (no animation under reduced motion), and closes fully (no strip).
 * Its inner edge is a window splitter: drag it, or focus it and press the arrow keys (Shift for bigger steps,
 * Home and End for the limits), so nothing depends on dragging. The panels swap sides with the rail in
 * right-to-left (the `start` side is the inline start); the plan itself never mirrors (W11).
 *
 * Why not Pro `Resizable`: it divides the whole row in percentages and mounts or unmounts its panels, so it
 * cannot give a 200 ms open and close or a pixel range of 280 to 420 beside a surface that must stay 640 px.
 */

const KEY_STEP = 16;
const KEY_STEP_BIG = 48;

export interface DockedPanelProps {
  /** Which edge of the editor it sits on: the inline start (the library) or the inline end (the aside). */
  side: "start" | "end";
  open: boolean;
  width: number;
  /** The widest it may be right now (the other panel and the surface's 640 px are accounted for). */
  max: number;
  spec: PanelSpec;
  /** The editor's width and the other open panel's, for the drag limits. */
  container: number;
  otherOpenWidth: number;
  onWidth(width: number): void;
  /** The panel's accessible name, and the handle's (the handle says "Resize <name>"). */
  label: string;
  testId?: string;
  children: ReactNode;
}

export function DockedPanel(p: DockedPanelProps) {
  const [dragging, setDragging] = useState(false);
  const edge = p.side === "start" ? "border-e" : "border-s";
  return (
    <div
      className={clsx(
        "relative h-full shrink-0",
        // width is the one thing that moves, so the surface resizes with the panel (W5); never while dragging
        !dragging &&
          "transition-[width] duration-(--motion-collapse) ease-collapse motion-reduce:transition-none",
      )}
      data-open={p.open}
      data-testid={p.testId}
      style={{ width: p.open ? p.width : 0 }}
    >
      <aside
        aria-hidden={!p.open || undefined}
        aria-label={p.label}
        className={clsx("h-full overflow-hidden border-separator bg-surface", p.open && edge)}
        inert={!p.open}
      >
        {/* a fixed width inside, so the content does not reflow while the panel opens or closes */}
        <div className="flex h-full min-h-0 flex-col" style={{ width: p.width }}>
          {p.children}
        </div>
      </aside>
      {p.open ? <Splitter {...p} onDragging={setDragging} /> : null}
    </div>
  );
}

function Splitter(p: DockedPanelProps & { onDragging(on: boolean): void }) {
  const t = useT();
  const { dir } = useI18n();
  const width = useRef(p.width);
  useEffect(() => {
    width.current = p.width;
  });
  const sign = growSign(p.side, dir === "rtl" ? "rtl" : "ltr");
  const [active, setActive] = useState(false);

  const { moveProps } = useMove({
    onMoveStart() {
      setActive(true);
      p.onDragging(true);
    },
    onMove(e) {
      // the keyboard sends one step of 1 per press: make it a useful step
      const keyboard = e.pointerType === "keyboard";
      const px = keyboard ? e.deltaX * (e.shiftKey ? KEY_STEP_BIG : KEY_STEP) : e.deltaX;
      const next = resized(p.spec, width.current, sign * px, p.container, p.otherOpenWidth);
      width.current = next;
      p.onWidth(next);
    },
    onMoveEnd() {
      setActive(false);
      p.onDragging(false);
    },
  });

  return (
    <div
      {...moveProps}
      aria-label={t("console.venueEditor.panel.resize", { name: p.label })}
      aria-orientation="vertical"
      aria-valuemax={Math.max(p.spec.min, p.max)}
      aria-valuemin={p.spec.min}
      aria-valuenow={p.width}
      aria-valuetext={t("console.venueEditor.panel.width", { n: p.width })}
      className={clsx(
        "absolute inset-y-0 w-1.5 cursor-col-resize touch-none outline-none",
        p.side === "start" ? "end-0" : "start-0",
        // the hairline thickens to the readable accent on hover, focus and while dragging
        "after:absolute after:inset-y-0 after:w-0.5 after:bg-transparent after:transition-colors motion-reduce:after:transition-none",
        p.side === "start" ? "after:end-0" : "after:start-0",
        "hover:after:bg-mark focus-visible:after:bg-mark focus-visible:ring-2 focus-visible:ring-focus",
        active && "after:bg-mark",
      )}
      data-dragging={active || undefined}
      role="separator"
      tabIndex={0}
      onKeyDown={(e) => {
        if (e.key === "Home" || e.key === "End") {
          e.preventDefault();
          const to = e.key === "Home" ? p.spec.min : Math.max(p.spec.min, p.max);
          const next = resized(p.spec, to, 0, p.container, p.otherOpenWidth);
          width.current = next;
          p.onWidth(next);
          return;
        }
        moveProps.onKeyDown?.(e);
      }}
    />
  );
}
