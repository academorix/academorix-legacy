import { appMeta } from "encore.dev";
import { api, type Header } from "encore.dev/api";
import { info, warn } from "encore.dev/log";
import { identity } from "~encore/clients";

import type { AuthData } from "../../../../../service-kit/auth-data";
import { guard } from "../../../../../service-kit/errors";
import { idempotent, idempotencyActor } from "../../../../../service-kit/idempotency";
import { operatorWith } from "../../operator_roster/services/authority.service";
import { idempotencyStore } from "../../../infra/cache";
import { emailOperators, operatorsHolding } from "./operator-recovery";
import { postOpsSlack } from "../../ops_monitoring/services/ops-slack.service";
import { OPERATOR_CAPABILITIES } from "../functions/policy.function";
import {
  pauseOperatorNotice,
  pauseOpsAlert,
  REVOCATION_CHECK_CAPABILITY,
  runPause,
  runResume,
  type PauseOutcome,
  type SwitchSteps,
} from "./revocation-check-rule";
import { operatorReason } from "../../support_chat/services/settings-read.service";
import { logOperatorAction } from "../../operator_roster/services/trail.service";

/*
 * The incident escape of the revoked-before check (ACA-2919 kill switch, CTO FIG-88 30 Nov). Once
 * the platform flag identity.tokenRevocationCheck is on, turning the check off is this pause and
 * nothing else (the flag store refuses a plain "off"). API-only until the Ops screen exists:
 *
 *   GET  /support/operator/token-revocation-check          the flag, whether the check runs, the pause
 *   POST /support/operator/token-revocation-check/pause    pause it for 60 minutes; it turns back on by
 *                                                          itself (identity's rule never holds longer)
 *   POST /support/operator/token-revocation-check/resume   end the pause sooner
 *
 * The rules (CTO addendum 3, r4b), in the order revocation-check-rule.ts `runPause` / `runResume`
 * fixes: operators holding `platform_config` only (anyone else: not_found), a fresh second factor
 * (`operator_step_up_required`) and a reason (`ops.reason.*`), before anything is read or written;
 * identity checks the operator and the factor again, writes the pause with its security event in one
 * transaction and tells every academy's owners; each write is an operator trail row (the audit:
 * who, when, until when, why); a pause, and an early end, is emailed to every operator (the one who
 * paused it included: a stolen session pausing it reaches the real operator's mailbox too) and
 * posted to the Ops alerts channel. Pausing while a pause holds returns it, never extended.
 */

type Idem = { idempotencyKey: Header<"Idempotency-Key"> };

export interface TokenRevocationCheckView {
  flagOn: boolean;
  /** Whether the authHandler runs the check right now. */
  enforced: boolean;
  pause: { id: string; pausedAt: string; resumesAt: string } | null;
  /** The answering instance's stale-while-error reads since it started. */
  staleReads: { stamps: number; session: number };
}

export const operatorTokenRevocationCheck = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "GET",
    path: "/support/operator/token-revocation-check",
  },
  async (): Promise<TokenRevocationCheckView> =>
    guard(async () => {
      await operatorWith(REVOCATION_CHECK_CAPABILITY);
      return identity.tokenRevocationCheckState();
    }),
);

/** The steps both writes share: the gate, the reason, the idempotency wrapper, the trail and Ops. */
function switchSteps(op: "pause" | "resume", idempotencyKey: string): SwitchSteps<AuthData> {
  return {
    gate: () => operatorWith(REVOCATION_CHECK_CAPABILITY, { stepUp: true }),
    reason: (raw) => operatorReason(raw),
    once: (a, run) =>
      idempotent(
        idempotencyStore,
        {
          tenant: null,
          actor: idempotencyActor(a),
          op: `${op}TokenRevocationCheck:${a.userID}`,
          key: idempotencyKey,
        },
        run,
      ),
    trail: (a, entry) => logOperatorAction(a, null, entry.action, entry.body),
    tellOps: async (a, what) => {
      if (what.paused)
        info("support: revoked-before check paused", {
          operator: a.userID,
          until: what.pause.resumesAt,
        });
      const alert = pauseOpsAlert(
        appMeta().environment.name,
        what.paused
          ? { paused: true, resumesAt: what.pause.resumesAt }
          : { paused: false, resumed: true },
      );
      await Promise.all([
        alert ? postOpsSlack(alert, "token_revocation_check") : undefined,
        what.paused ? emailEveryOperator(what.pause) : undefined,
      ]);
    },
  };
}

/** Every operator on the roster, the one who paused it included. Best effort: never throws. */
async function emailEveryOperator(pause: PauseOutcome["pause"]): Promise<void> {
  try {
    await emailOperators(
      await operatorsHolding(OPERATOR_CAPABILITIES, []),
      (locale) => pauseOperatorNotice(locale, pause.resumesAt),
      `token-revocation-check-paused:${pause.id}`,
    );
  } catch (e) {
    warn("support: operators not told of the check pause", {
      error: e instanceof Error ? e.name : "error",
    });
  }
}

export const operatorPauseTokenRevocationCheck = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/support/operator/token-revocation-check/pause",
  },
  async (
    req: Idem & { reason: string },
  ): Promise<{
    pause: { id: string; pausedAt: string; resumesAt: string };
    alreadyPaused: boolean;
  }> =>
    guard(() =>
      runPause(req.reason, {
        ...switchSteps("pause", req.idempotencyKey),
        pause: (reason) => identity.pauseTokenRevocationCheck({ reason }),
      }),
    ),
);

export const operatorResumeTokenRevocationCheck = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/support/operator/token-revocation-check/resume",
  },
  async (req: Idem & { reason: string }): Promise<{ resumed: boolean }> =>
    guard(() =>
      runResume(req.reason, {
        ...switchSteps("resume", req.idempotencyKey),
        resume: (reason) => identity.resumeTokenRevocationCheck({ reason }),
      }),
    ),
);
