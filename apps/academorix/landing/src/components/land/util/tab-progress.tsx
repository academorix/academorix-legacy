"use client";

/**
 * The progress line inside a tab of an auto-advancing carousel or rail (apps/academorix/help/src/internal/standards/ui.md 5g.11:
 * "progress tied to tabs"). Real progress, not a selected mark: every tab has the same faint track,
 * the active tab's fill grows from none to full over the hold time, the tabs already shown are full,
 * the ones to come are empty. The fill is a transform (scaleX) on a linear curve (progress is the one
 * loop the standard allows); it stops while the carousel is held (`run` false: hover-free pause rules
 * live in the parent) and carries on from where it was; when it ends it calls `onDone`, so the line and
 * the move to the next tab can never drift apart. Under reduced motion the parent does not render it.
 */
export type TabProgressState = "done" | "active" | "idle";

export function TabProgress({
  state,
  run,
  holdMs,
  onDone,
}: {
  state: TabProgressState;
  /** Whether the carousel may move now (focus, off screen, hidden tab and Pause all make it false). */
  run: boolean;
  /** How long the active tab holds, in ms. */
  holdMs: number;
  onDone?: () => void;
}) {
  return (
    <span aria-hidden="true" className="ld-tabprog" data-state={state}>
      {state === "idle" ? null : (
        <i
          data-run={state === "active" && run ? "" : undefined}
          style={state === "active" ? { animationDuration: `${holdMs}ms` } : undefined}
          onAnimationEnd={state === "active" ? onDone : undefined}
        />
      )}
    </span>
  );
}

/** The state of tab `i` when tab `active` holds. */
export function tabProgressState(i: number, active: number): TabProgressState {
  return i < active ? "done" : i === active ? "active" : "idle";
}
