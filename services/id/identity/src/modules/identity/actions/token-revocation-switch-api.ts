import { uuidv7 } from "@academorix/db";
import { api } from "encore.dev/api";
import { info, warn } from "encore.dev/log";
import { iam, notifications, tenancy } from "~encore/clients";

import type { AuthData } from "../../../../../../platform/service-kit/auth-data";
import { caller } from "../../../../../../platform/service-kit/authz";
import { coded, guard } from "../../../../../../platform/service-kit/errors";
import { sendIntents } from "../../../../../../platform/service-kit/notify-intents";
import {
  OPERATOR_STEP_UP_CODE,
  OPERATOR_STEP_UP_REQUIRED,
} from "../../../../../../platform/service-kit/operator-authority";
import { hasFreshSecondFactor } from "../../../../../../platform/service-kit/step-up";
import { authAs } from "../../../../../../platform/service-kit/synthetic-auth";
import { db } from "../../../database/database";
import { recordSecurityEventIn } from "../../security/services/security-events-store.service";
import {
  forgetPauseReading,
  PAUSE_COLUMNS,
  pauseOf,
  readFlag,
  readPause,
  staleReadCounts,
  type PauseRow,
} from "./token-revocation-switch";
import {
  checkEnforced,
  pauseHolds,
  pauseOwnerIntents,
  pauseRefusal,
  pauseResumesAt,
  resumeRefusal,
  type CheckPause,
  type SwitchCaller,
  type SwitchRefusal,
} from "./token-revocation-switch-rule";

/*
 * The revoked-before check's switch (ACA-2919 kill switch, CTO FIG-88 30 Nov): the rule is
 * token-revocation-switch-rule.ts, the reads token-revocation-switch.ts. This file writes the
 * pause and answers its state (its own file: it reads the session, which the authHandler's
 * imports must never reach).
 *
 *   POST /internal/identity/token-revocation-check/pause    an operator pauses the check (the Ops
 *                                                           endpoint support/ops-revocation-check.ts
 *                                                           checks `platform_config`, the fresh
 *                                                           factor and the reason first and writes
 *                                                           the operator trail); identity checks the
 *                                                           operator and the factor again, writes the
 *                                                           pause (ends by itself after 60 minutes)
 *                                                           and a security event, and tells every
 *                                                           academy's owners
 *   POST /internal/identity/token-revocation-check/resume   an operator ends the pause sooner
 *   POST /internal/identity/token-revocation-check/state    the flag, whether the check runs, the pause
 *
 * `token_revocation_check_pauses` (migration 58) holds ids and times only: the reason lives in the
 * operator trail. Global by design: the check is platform-wide.
 */

/** The Ops realm of the security events (the act is an operator's, not an academy's). */
const OPS_REALM = { kind: "ops", id: null } as const;

const switchCaller = (a: AuthData): SwitchCaller => ({
  operator: a.operator === true,
  actingFor: !!a.actingFor,
  freshFactor: hasFreshSecondFactor(a),
});

/** A refusal word as the error the caller sees (an operator-only route answers not_found). */
function refusalError(r: SwitchRefusal) {
  switch (r) {
    case "not_operator":
      return coded.notFound("identity_not_found", "not found");
    case "step_up_required":
      return coded.permissionDenied(OPERATOR_STEP_UP_CODE, OPERATOR_STEP_UP_REQUIRED);
    case "reason_required":
      return coded.invalidArgument(
        "identity_token_revocation_check_reason_required",
        "Say why the check is paused",
      );
    case "check_not_on":
      return coded.failedPrecondition(
        "identity_token_revocation_check_not_on",
        "The check is off on this platform: there is nothing to pause",
      );
  }
}

export interface TokenRevocationCheckPauseWire {
  id: string;
  /** ISO times: when it began and when the check turns back on by itself (60 minutes later). */
  pausedAt: string;
  resumesAt: string;
}

const wire = (p: CheckPause): TokenRevocationCheckPauseWire => ({
  id: p.id,
  pausedAt: new Date(p.pausedAt).toISOString(),
  resumesAt: new Date(p.resumesAt).toISOString(),
});

export interface PauseTokenRevocationCheckResult {
  pause: TokenRevocationCheckPauseWire;
  /** A pause already held: it was returned as it is, never extended. */
  alreadyPaused: boolean;
}

/** Internal: pause the check for 60 minutes (see the header). */
export const pauseTokenRevocationCheck = api(
  {
    expose: false,
    auth: true,
    method: "POST",
    path: "/internal/identity/token-revocation-check/pause",
  },
  async (req: { reason: string }): Promise<PauseTokenRevocationCheckResult> =>
    guard(async () => {
      const a = caller();
      const flagOn = await readFlag(Date.now());
      const refused = pauseRefusal(switchCaller(a), { reason: req.reason, flagOn });
      if (refused) throw refusalError(refused);
      const tx = await db.begin();
      let out: PauseTokenRevocationCheckResult;
      try {
        // One pause at a time, platform-wide: two operators pausing at once get the same one.
        await tx.exec`SELECT pg_advisory_xact_lock(hashtext('identity.token_revocation_check'))`;
        const open = pauseOf(
          await tx.rawQueryRow<PauseRow>(
            `SELECT ${PAUSE_COLUMNS} FROM token_revocation_check_pauses
              WHERE resumed_at IS NULL AND resumes_at > now()
              ORDER BY paused_at DESC LIMIT 1`,
          ),
        );
        if (open && pauseHolds(open, Date.now())) {
          await tx.commit();
          return { pause: wire(open), alreadyPaused: true };
        }
        const pausedAt = Date.now();
        const pause: CheckPause = {
          id: uuidv7(),
          pausedAt,
          resumesAt: pauseResumesAt(pausedAt),
        };
        await tx.exec`
          INSERT INTO token_revocation_check_pauses (id, paused_by, paused_at, resumes_at)
          VALUES (${pause.id}::uuid, ${a.userID}, ${new Date(pause.pausedAt)},
                  ${new Date(pause.resumesAt)})`;
        await recordSecurityEventIn(tx, {
          action: "token_revocation_check.paused",
          actorId: a.userID,
          realm: OPS_REALM,
          details: { pause: pause.id, minutes: 60 },
        });
        await tx.commit();
        out = { pause: wire(pause), alreadyPaused: false };
      } catch (e) {
        await tx.rollback().catch(() => undefined);
        throw e;
      }
      forgetPauseReading();
      info("token revocation check paused", { by: a.userID, until: out.pause.resumesAt });
      // Every academy's owners, after the commit; best effort and never awaited by the operator.
      void tellOwners(out.pause).catch((e: unknown) =>
        warn("token revocation check: owners not told", {
          error: e instanceof Error ? e.name : "error",
        }),
      );
      return out;
    }),
);

/** Internal: end the pause now (the check runs again on every instance within 5 s). */
export const resumeTokenRevocationCheck = api(
  {
    expose: false,
    auth: true,
    method: "POST",
    path: "/internal/identity/token-revocation-check/resume",
  },
  async (req: { reason: string }): Promise<{ resumed: boolean }> =>
    guard(async () => {
      const a = caller();
      const refused = resumeRefusal(switchCaller(a), { reason: req.reason });
      if (refused) throw refusalError(refused);
      const tx = await db.begin();
      let resumed = false;
      try {
        await tx.exec`SELECT pg_advisory_xact_lock(hashtext('identity.token_revocation_check'))`;
        const ended = await tx.queryRow<{ id: string }>`
          UPDATE token_revocation_check_pauses
             SET resumed_at = now(), resumed_by = ${a.userID}
           WHERE resumed_at IS NULL AND resumes_at > now()
          RETURNING id::text AS id`;
        resumed = ended !== null;
        if (ended)
          await recordSecurityEventIn(tx, {
            action: "token_revocation_check.resumed",
            actorId: a.userID,
            realm: OPS_REALM,
            details: { pause: ended.id, early: true },
          });
        await tx.commit();
      } catch (e) {
        await tx.rollback().catch(() => undefined);
        throw e;
      }
      forgetPauseReading();
      return { resumed };
    }),
);

export interface TokenRevocationCheckState {
  /** The platform flag as this instance reads it. */
  flagOn: boolean;
  /** Whether the authHandler runs the check right now. */
  enforced: boolean;
  pause: TokenRevocationCheckPauseWire | null;
  /** This instance's stale-while-error answers since it started (the metric's local count). */
  staleReads: { stamps: number; session: number };
}

/** Internal: the switch as it stands, for Ops (operators only). */
export const tokenRevocationCheckState = api(
  {
    expose: false,
    auth: true,
    method: "POST",
    path: "/internal/identity/token-revocation-check/state",
  },
  async (): Promise<TokenRevocationCheckState> =>
    guard(async () => {
      const a = caller();
      if (a.operator !== true || a.actingFor) throw refusalError("not_operator");
      const now = Date.now();
      forgetPauseReading();
      const [flagOn, pause] = await Promise.all([readFlag(now), readPause(now)]);
      return {
        flagOn,
        enforced: checkEnforced({ flagOn, pause, now }),
        pause: pause && pauseHolds(pause, now) ? wire(pause) : null,
        staleReads: staleReadCounts(),
      };
    }),
);

/** The permission only an academy's owners hold (tenancy/account-notices.ts uses the same). */
const OWNERS = "settings.ownership.transfer";

/** Tell every academy's owners that the check is paused: one notice per owner and pause. */
async function tellOwners(pause: TokenRevocationCheckPauseWire): Promise<void> {
  let after: string | null = null;
  let academies = 0;
  let notices = 0;
  do {
    const page: { ids: string[]; next: string | null } = await tenancy.academiesForNotice({
      after,
      limit: 200,
    });
    for (const tenantId of page.ids) {
      try {
        const { holders } = await iam.permissionHolders(
          { permission: OWNERS },
          { authData: authAs({ tenantID: tenantId, name: "Sign-in safety check" }) },
        );
        const intents = pauseOwnerIntents({
          owners: holders.map((h) => h.userId),
          pauseId: pause.id,
          pausedAt: pause.pausedAt,
        });
        await sendIntents((r, o) => notifications.emitIntents(r, o), intents, "identity", {
          tenantId,
        });
        academies += 1;
        notices += intents.length;
      } catch (e) {
        warn("token revocation check: an academy's owners not told", {
          error: e instanceof Error ? e.name : "error",
        });
      }
    }
    after = page.next;
  } while (after);
  info("token revocation check paused: owners told", { academies, notices });
}
