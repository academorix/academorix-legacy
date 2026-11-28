// Academorix file contract:
// Purpose: the Assistant hand-off (console revamp R1-29, board `AiHandoff`): what a page hands over
//   and where the handed-over turn stands, for the panel's "Working on" strip.
// Boundary: pure functions only; no React, no API client.
// Runtime: node --test (handoff-model.test.ts).

/** What a page handed to the Assistant ("5 overdue invoices", "8 import rows"). */
export interface AssistantHandoff {
  /** The words for the work, shown as "Working on: <label>". Plain text, never a child's detail. */
  label: string;
}

/** The longest label the strip shows; a longer one ends in an ellipsis. */
export const HANDOFF_LABEL_MAX = 80;

/** Trims a hand-off label to one line; an empty label means no hand-off. */
export function handoffLabel(label: string | null | undefined): string | null {
  const one = (label ?? "").replace(/\s+/g, " ").trim();
  if (!one) return null;
  return one.length > HANDOFF_LABEL_MAX ? `${one.slice(0, HANDOFF_LABEL_MAX - 1).trimEnd()}…` : one;
}

/**
 * Where the handed-over turn stands:
 * - `waiting`: the panel has not started it yet (the first-open choice is still being made);
 * - `working`: the Assistant is reading and drafting (the person can keep working, or stop it);
 * - `needsAnswer`: it asked one question and waits for the person;
 * - `needsApproval`: the hand-back, a server-built draft the person confirms (nothing sent yet);
 * - `ready`: the answer is in the panel;
 * - `stopped`: the person stopped it, or it failed. Nothing was changed.
 */
export type HandoffPhase =
  | "waiting"
  | "working"
  | "needsAnswer"
  | "needsApproval"
  | "ready"
  | "stopped";

/** The turn fields the phase reads (a `Turn` from `@academorix/api`). */
export interface HandoffTurn {
  status: "streaming" | "paused" | "done" | "failed" | "cancelled";
  ask?: unknown;
  approval?: unknown;
}

export function handoffPhase(turn: HandoffTurn | null | undefined): HandoffPhase {
  if (!turn) return "waiting";
  if (turn.status === "failed" || turn.status === "cancelled") return "stopped";
  if (turn.approval) return "needsApproval";
  if (turn.ask) return "needsAnswer";
  if (turn.status === "streaming" || turn.status === "paused") return "working";
  return "ready";
}

/** Only a running hand-off can be stopped from the strip. */
export const handoffCanStop = (phase: HandoffPhase) =>
  phase === "working" || phase === "needsAnswer" || phase === "needsApproval";
