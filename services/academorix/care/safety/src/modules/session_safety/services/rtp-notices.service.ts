import { returnToPlayIntents } from "@academorix/domain";
import { withTenant } from "@academorix/db";
import { warn } from "encore.dev/log";

import {
  guardiansOf,
  notify,
  teamsOf,
  type Caller,
  type Em,
} from "../../read_model/services/core.service";
import { StaffRow } from "../../../database/entities/entities";
import { getOrm } from "../../../database/orm";

/*
 * A return-to-play step or a clearance was recorded (notification gaps audit, 2026-11-11): the
 * athlete's guardians and the coaches of their teams hear a STATUS WORD ("a step was recorded",
 * "cleared"): in-app + push, never an email. No child name, no stage name, no restriction, no
 * clinician, no reference: those stay in the record, behind the medical access rules and the
 * access log. Recipients are resolved here, inside the tenant, after the write committed; the
 * person who recorded it is left out. Best effort: a failure here never undoes the record.
 */

export async function rtpRecipients(
  em: Em,
  athleteId: string,
  exceptUserId: string,
): Promise<string[]> {
  const guardians = (await guardiansOf(em, [athleteId])).get(athleteId) ?? [];
  const teamIds = new Set((await teamsOf(em, athleteId)).map((t) => t.teamId as string));
  const coaches = (await em.find(StaffRow, {}))
    .filter((s) => s.userId && s.teamIds.some((t) => teamIds.has(t)))
    .map((s) => s.userId as string);
  return [...new Set([...guardians, ...coaches])].filter((u) => u && u !== exceptUserId);
}

export async function notifyRtp(
  a: Caller,
  l: { recordId: string; athleteId: string; status: "step" | "cleared" },
): Promise<void> {
  try {
    const recipientUserIds = await withTenant(await getOrm(), a, (em) =>
      rtpRecipients(em, l.athleteId, a.userID),
    );
    await notify(
      returnToPlayIntents({
        recordId: l.recordId,
        athleteId: l.athleteId,
        status: l.status,
        recipientUserIds,
        at: new Date().toISOString(),
      }),
    );
  } catch (e) {
    warn("safety: return-to-play notice not sent", {
      error: e instanceof Error ? e.constructor.name : "error",
    });
  }
}
