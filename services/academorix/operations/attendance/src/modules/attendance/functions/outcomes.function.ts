// Academorix file contract:
// Purpose: outcomes function, part of the attendance module.
// Boundary: what outcomes.function declares and nothing the rest of the attendance module owns.
// Runtime: node
// Governing contract: apps/academorix/help/src/internal/standards/member-standard-2026-11.md
import { createHash } from "node:crypto";

/*
 * Per-athlete outcomes for commerce (spec 058 E.13, §5.5). Once a register is submitted, every
 * mark's status is published once (`recorded`); a later change of a recorded status bumps the
 * mark's revision and publishes a `corrected` that supersedes the previous outcome id.
 */

export type MarkStatus = "present" | "late" | "absent" | "excused";

/** Stable outcome id: the same mark at the same revision always maps to the same id. */
export function attendanceEventId(eventId: string, athleteId: string, revision: number): string {
  return createHash("sha256")
    .update(`${eventId}:${athleteId}:${revision}`)
    .digest("hex")
    .slice(0, 32);
}

/** The session was used (commerce consumes); absent / excused are not chargeable. */
export const chargeable = (status: string): boolean => status === "present" || status === "late";

export interface SettleMark {
  athleteId: string;
  status: string;
  revision: number;
  recordedStatus?: string | null;
}

export type Outcome =
  | { kind: "recorded"; athleteId: string; status: MarkStatus; revision: number; id: string }
  | {
      kind: "corrected";
      athleteId: string;
      status: MarkStatus;
      previousStatus: MarkStatus;
      revision: number;
      id: string;
      supersedesId: string;
    };

/**
 * What each mark of a submitted register owes commerce. Mutates the marks (revision,
 * recordedStatus) so the caller flushes them in the same transaction as the write.
 */
export function settle(eventId: string, marks: SettleMark[]): Outcome[] {
  const out: Outcome[] = [];
  for (const m of marks) {
    const status = m.status as MarkStatus;
    if (m.recordedStatus == null) {
      m.recordedStatus = status;
      out.push({
        kind: "recorded",
        athleteId: m.athleteId,
        status,
        revision: m.revision,
        id: attendanceEventId(eventId, m.athleteId, m.revision),
      });
    } else if (m.recordedStatus !== status) {
      const supersedesId = attendanceEventId(eventId, m.athleteId, m.revision);
      const previousStatus = m.recordedStatus as MarkStatus;
      m.revision += 1;
      m.recordedStatus = status;
      out.push({
        kind: "corrected",
        athleteId: m.athleteId,
        status,
        previousStatus,
        revision: m.revision,
        id: attendanceEventId(eventId, m.athleteId, m.revision),
        supersedesId,
      });
    }
  }
  return out;
}
