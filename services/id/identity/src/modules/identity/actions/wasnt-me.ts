import { fromPublicId } from "@academorix/db";
import { api, type Header } from "encore.dev/api";

import { caller } from "../../../../../../platform/service-kit/authz";
import { coded, guard } from "../../../../../../platform/service-kit/errors";
import { idempotent, idempotencyActor } from "../../../../../../platform/service-kit/idempotency";
import { requireFreshSecondFactor } from "../../../../../../platform/service-kit/step-up";
import { recordAuditWithClient } from "../functions/audit-publish.function";
import { idempotencyStore } from "../../../infra/cache";
import { db } from "../../../database/database";
import { clientHashes, emailUnlockKey, endEverySession } from "./email-unlock";
import { linkIdHash, readWasntMeToken } from "./email-unlock-rule";
import { recordSecurityEvent } from "../../security/services/security-events-store.service";
import { emailStepUpGate } from "../../step_up/actions/step-up.action";

/*
 * `POST /identity/me/wasnt-me` (ACA-2901 f4): the "This wasn't me" link of an email-unlock notice
 * (email-unlock.ts). The console's `/security/wasnt-me?token=…` page sends the token after the
 * member signed in; the endpoint then, in this order:
 *
 *   flag        `identity.emailStepUpForEnrolled` off → `not_found` (production: none of this runs)
 *   token       signature, then expiry (`identity_wasnt_me_link_invalid` / `…_expired`); a link of
 *               another member answers `invalid` as well: no member learns about another
 *   check       a second factor proved in the last few minutes: a sign-in with a factor or a
 *               step-up (`step_up_required` opens the console's "Confirm it's you"), the same
 *               check as every other sensitive member action; never inside a support session
 *   single use  the link's row is marked used in the same statement that checks it
 *               (`identity_wasnt_me_link_used` the second time)
 *   end         every session of the member ends (`endEverySession`), this one too; a security
 *               event and an audit line (ids, the count and hashed IP / UA) are written
 *
 * Only the member's own sessions are touched, by the member's id from the verified session: the
 * token's member must be the caller. Answers how many sessions ended; the page then shows its
 * confirmation and sends the member to sign in again.
 */

interface WasntMeRequest {
  idempotencyKey: Header<"Idempotency-Key">;
  /** The token from the notice's link. A credential: never logged. */
  token: string;
}

/** The answer of `POST /identity/me/wasnt-me`. */
export interface WasntMeResponse {
  /** How many sessions ended (this one included). */
  sessionsEnded: number;
}

const INVALID = "this link isn't valid";
const EXPIRED = "this link has expired";
const USED = "this link was already used";

const rootOf = (a: { grantedPaths: string[] }) => a.grantedPaths[0]?.split(".")[0] ?? "root";

/** `POST /identity/me/wasnt-me`: end every session of the caller from a notice's link (see the header). */
export const wasntMe = api(
  {
    expose: true,
    auth: true,
    method: "POST",
    path: "/identity/me/wasnt-me",
    tags: ["personal"],
    sensitive: true,
  },
  async (req: WasntMeRequest): Promise<WasntMeResponse> =>
    guard(async () => {
      const a = caller();
      if (a.actingFor)
        throw coded.permissionDenied(
          "identity_not_available_in_support_session",
          "not available in a support session",
        );
      // With the flag off nothing of the email-unlock notice exists, its link included.
      if (!(await emailStepUpGate.read()))
        throw coded.notFound("identity_wasnt_me_link_invalid", INVALID);
      const reading = readWasntMeToken(req.token, emailUnlockKey(), Math.floor(Date.now() / 1000));
      if (!reading.ok)
        throw reading.reason === "expired"
          ? coded.failedPrecondition("identity_wasnt_me_link_expired", EXPIRED)
          : coded.notFound("identity_wasnt_me_link_invalid", INVALID);
      // Another member's link reads exactly like a broken one.
      if (reading.claims.userId !== a.userID)
        throw coded.notFound("identity_wasnt_me_link_invalid", INVALID);
      // The sign-in or step-up check: a factor proved on this session in the last few minutes.
      requireFreshSecondFactor(a);
      return idempotent(
        idempotencyStore,
        {
          tenant: null,
          actor: idempotencyActor(a),
          op: `wasntMe:${a.userID}`,
          key: req.idempotencyKey,
        },
        async () => {
          const uid = fromPublicId("user", a.userID);
          const id = linkIdHash(reading.claims.linkId);
          const used = await db.queryRow<{ surface: string }>`
            UPDATE wasnt_me_links SET used_at = now()
             WHERE id = ${id} AND user_id = ${uid} AND used_at IS NULL AND expires_at > now()
            RETURNING surface`;
          if (!used) {
            const row = await db.queryRow<{ used: boolean }>`
              SELECT used_at IS NOT NULL AS used FROM wasnt_me_links
               WHERE id = ${id} AND user_id = ${uid}`;
            if (row?.used) throw coded.failedPrecondition("identity_wasnt_me_link_used", USED);
            if (row) throw coded.failedPrecondition("identity_wasnt_me_link_expired", EXPIRED);
            throw coded.notFound("identity_wasnt_me_link_invalid", INVALID);
          }
          const client = clientHashes();
          const sessionsEnded = await endEverySession(a.userID);
          await recordSecurityEvent({
            action: "session.revoked",
            actorId: a.userID,
            realm: a.realm ?? null,
            details: { via: "wasnt_me", count: sessionsEnded },
          });
          if (a.tenantID)
            await recordAuditWithClient(
              a,
              a.tenantID,
              {
                action: "session.ended_everywhere",
                scopePath: rootOf(a),
                target: { type: "user", id: a.userID, label: "wasnt_me" },
                changes: [
                  { field: "sessions", after: sessionsEnded, class: "internal" },
                  { field: "surface", after: used.surface, class: "internal" },
                ],
                dedupeKey: `session.ended_everywhere:${a.userID}:${id}`,
              },
              client,
            ).catch(() => undefined);
          return { sessionsEnded };
        },
      );
    }),
);
