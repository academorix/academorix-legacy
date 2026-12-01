import { warn } from "encore.dev/log";

import { dslRota, loadSettings, teamsOf, type Em } from "../../read_model/services/core.service";
import { StaffRow } from "../../../database/entities/entities";

/*
 * Who on staff hears that an incident was reported (notification gaps audit, item 8): the welfare
 * lead and the head coach. The notice is `staff.incident_reported_staff`: mandatory, urgent,
 * kind-only (no child name, no detail, only that an incident was reported and a link), so this
 * file only decides WHO. Recipients are resolved inside the tenant from safety's own read models
 * (never from the request), and the reporter is left out: they just wrote it.
 *
 *   welfare lead  the academy's pickup/welfare alert person (`pickupPolicy.alertUserId`), else the
 *                 Designated Safeguarding Lead rota (the same people late-pickup alerts reach)
 *   head coach    a staff member titled `head_coach` who coaches the session (when the incident
 *                 is tied to one) or one of the athlete's teams
 *
 * Best effort: a lookup failure returns nobody and never fails the incident that was written.
 */
export async function incidentStaffRecipients(
  em: Em,
  tenantId: string,
  input: {
    athleteId: string;
    /** The session's own coach staff ids (empty when the incident isn't tied to a session). */
    sessionStaffIds: readonly string[];
    reporterUserId: string;
  },
): Promise<string[]> {
  try {
    const policy = (await loadSettings(em, tenantId)).pickupPolicy;
    const welfare = policy.alertUserId
      ? [policy.alertUserId as string]
      : (await dslRota(em)).map((r) => r.userId);
    const teamIds = new Set((await teamsOf(em, input.athleteId)).map((t) => t.teamId as string));
    const onSession = new Set(input.sessionStaffIds);
    const heads = (await em.find(StaffRow, { title: "head_coach" }))
      .filter(
        (s) => s.userId && (onSession.has(s.id as string) || s.teamIds.some((t) => teamIds.has(t))),
      )
      .map((s) => s.userId as string);
    return [...new Set([...welfare, ...heads])].filter((u) => u && u !== input.reporterUserId);
  } catch (e) {
    warn("safety: incident staff recipients not resolved", {
      error: e instanceof Error ? e.constructor.name : "error",
    });
    return [];
  }
}
