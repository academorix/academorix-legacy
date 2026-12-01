import { fromPublicId, newPublicId, toPublicId, withTenant } from "@academorix/db";

import { MarkRow, RegisterRow } from "../../../database/entities/entities";
import { getOrm } from "../../../database/orm";

/*
 * Test world for the season attendance read (L-C1, ACA-1452), for `encore test` suites only (never
 * called by service code): registers and marks written straight into attendance's tables, as the
 * register flow would leave them, so a suite can give a child a season of sessions.
 */

export interface SeededMark {
  status: "present" | "late" | "absent" | "excused";
  /** When the register was opened (its day). */
  at: Date;
  /** Default `confirmed`. */
  state?: string;
}

/** One register per mark, for one child of one team. Returns the session ids. */
export async function seedSeasonMarks(
  tenantId: string,
  team: { id: string; path: string },
  athleteId: string,
  marks: readonly SeededMark[],
): Promise<string[]> {
  const scopeId = toPublicId("scope", fromPublicId("team", team.id));
  const actor = newPublicId("user");
  const ids: string[] = [];
  await withTenant(await getOrm(), { tenantID: tenantId }, async (em) => {
    for (const m of marks) {
      const eventId = newPublicId("event");
      ids.push(eventId);
      em.create(RegisterRow, {
        eventId,
        tenantId,
        scopeId,
        scopePath: team.path,
        teamId: team.id,
        state: m.state ?? "confirmed",
        submittedBy: actor,
        submittedAt: m.at,
        confirmedBy: actor,
        confirmedAt: m.at,
        rejectedBy: null,
        rejectedAt: null,
        rejectReason: null,
        version: 1,
        createdAt: m.at,
        updatedAt: m.at,
      });
      em.create(MarkRow, {
        eventId,
        athleteId,
        tenantId,
        scopeId,
        scopePath: team.path,
        status: m.status,
        method: "manual",
        note: m.status === "late" ? "bus was late" : null,
        minutesLate: m.status === "late" ? 10 : null,
        revision: 0,
        recordedStatus: m.status,
        observedAt: m.at,
        updatedBy: actor,
        updatedAt: m.at,
      });
    }
    await em.flush();
  });
  return ids;
}

/** `n` marks a day apart, ending `endDaysAgo` days ago. */
export const daily = (
  n: number,
  status: SeededMark["status"],
  endDaysAgo = 1,
  state?: string,
): SeededMark[] =>
  Array.from({ length: n }, (_, i) => ({
    status,
    at: new Date(Date.now() - (endDaysAgo + i) * 86_400_000),
    ...(state ? { state } : {}),
  }));
