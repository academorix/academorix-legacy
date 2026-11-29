/**
 * The contract between the Academorix AI sidekick section's shell and its four role demos
 * (ACA-2386). The shell owns the play order, the in-view rule and Replay / Skip; each demo only
 * plays its own script from these props and reports when it has finished.
 */

/** The four roles, in play order; after Vision the loop goes back to Owner. */
export type SidekickRole = "owner" | "coach" | "family" | "vision";

export const SIDEKICK_ROLES: readonly SidekickRole[] = ["owner", "coach", "family", "vision"];

export interface DemoProps {
  /** True while the demo may advance: the section is in view, not hovered or focused, the tab is
   * visible and motion is allowed. When it turns false the demo holds its current frame. */
  playing: boolean;
  /** Reduced motion (and the server render): show the finished answer and never advance alone.
   * Chips, tabs and buttons inside the demo still work. */
  reduced: boolean;
  /** Goes up on Replay and when the section comes back into view: the demo restarts its script. */
  round: number;
  /** True after "Skip to the answer": the demo jumps to its finished answer at once. */
  skip: boolean;
  /** The page's locale (the section's copy exists in English and Arabic; others read English). */
  locale: string;
  /** Called once when the demo's script has finished, so the shell can move to the next role. */
  onDone: () => void;
  /** Called on the demo's first visible change (the motion check's `data-demo-change`). */
  markChange?: () => void;
}
