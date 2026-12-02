import { fromPublicId, newPublicId, toPublicId, tryFromPublicId, withTenant } from "@academorix/db";
import { api } from "encore.dev/api";

import { tenantCaller } from "../../../../../../platform/service-kit/authz";
import { coded, guard } from "../../../../../../platform/service-kit/errors";
import { isGuardianOf, primaryRole } from "../../read_model/services/core.service";
import { AccessRow } from "../../../database/entities/entities";
import { getOrm } from "../../../database/orm";
import { callerName } from "../functions/caller-name";

/*
 * The family access-log line for a guardian's help back into a minor's own login (ACA-2776; people
 * own-login-help.ts, after its own checks and the change): "who touched my child's data" shows that
 * a guardian signed the athlete out everywhere, removed their passkeys and sent a new sign-in
 * invite. One line per help (each is an act, never folded into a ten-minute window), as an edit of
 * the athlete's profile, shown to the child's guardians and console staff in the access log.
 *
 * The guardian is the caller (their session, forwarded by people), never a request field; a caller
 * who is not a guardian of the athlete here writes nothing (not_found). Ids and two booleans in, a
 * count out. The line is English, as the access log is stored in English, and names no address or
 * number.
 */

/** The access-log line (the `reason` column). Pure. */
export function loginHelpLine(
  guardian: string,
  done: { passkeysRemoved: boolean; invite: boolean },
): string {
  const who = guardian.replace(/\s+/g, " ").trim().slice(0, 80) || "A guardian";
  const parts = [
    "signed the athlete out everywhere",
    ...(done.passkeysRemoved ? ["removed their passkeys"] : []),
    ...(done.invite ? ["sent a new sign-in invite"] : []),
  ];
  return `${who} (guardian) helped the athlete back into their own login: ${parts.join(", ")}`;
}

export const recordLoginHelp = api(
  { expose: false, auth: true, method: "POST", path: "/internal/safety/login-help-access" },
  async (req: {
    athleteId: string;
    passkeysRemoved: boolean;
    invite: boolean;
  }): Promise<{ written: number }> =>
    guard(async () => {
      const a = tenantCaller();
      const athleteUuid = tryFromPublicId("athlete", req.athleteId);
      if (!athleteUuid) throw coded.notFound("safety_login_help_not_found", "athlete not found");
      const athleteId = toPublicId("athlete", athleteUuid);
      return withTenant(await getOrm(), a, async (em) => {
        if (!(await isGuardianOf(em, a.userID, athleteId)))
          throw coded.notFound("safety_login_help_not_found", "athlete not found");
        em.create(AccessRow, {
          id: newPublicId("accessLogEntry"),
          tenantId: toPublicId("tenant", fromPublicId("tenant", a.tenantID)),
          athleteId,
          actorUserId: toPublicId("user", fromPublicId("user", a.userID)),
          actorName: await callerName(a),
          actorRole: primaryRole(a),
          resource: "profile",
          action: "edit",
          at: new Date(),
          reason: loginHelpLine(await callerName(a), {
            passkeysRemoved: req.passkeysRemoved === true,
            invite: req.invite === true,
          }),
          eventId: null,
        });
        await em.flush();
        return { written: 1 };
      });
    }),
);
