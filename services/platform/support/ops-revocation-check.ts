import { api, type Header } from "encore.dev/api";
import { info, warn } from "encore.dev/log";
import { identity } from "~encore/clients";

import { guard } from "../../lib/errors";
import { idempotent, idempotencyActor } from "../../lib/idempotency";
import { operatorWith } from "./authority";
import { idempotencyStore } from "./cache";
import { emailOperators, operatorsHolding } from "./operator-recovery";
import {
  pauseOperatorNotice,
  pauseTrailEntry,
  resumeTrailEntry,
  REVOCATION_CHECK_CAPABILITY,
} from "./revocation-check-rule";
import { operatorReason } from "./settings-read";
import { logOperatorAction } from "./trail";
import { OPERATOR_CAPABILITIES } from "./policy";

/*
 * The incident escape of the revoked-before check (ACA-2919 kill switch, CTO FIG-88 30 Nov). Once
 * the platform flag identity.tokenRevocationCheck is on, turning the check off is this pause and
 * nothing else (the flag store refuses a plain "off"):
 *
 *   GET  /support/operator/token-revocation-check          the flag, whether the check runs, the pause
 *   POST /support/operator/token-revocation-check/pause    pause it for 60 minutes; it turns back on by
 *                                                          itself (identity's rule never holds longer)
 *   POST /support/operator/token-revocation-check/resume   end the pause sooner
 *
 * Operators holding `platform_config` only (anyone else: not_found), with a fresh second factor and
 * a reason (`ops.reason.*`). Each write is an operator trail row (the audit: who, when, until when,
 * why) and identity records a security event; a pause also emails every other operator and tells
 * every academy's owners (identity). Pausing while a pause holds returns it, never extended.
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
  { expose: true, auth: true, method: "GET", path: "/support/operator/token-revocation-check" },
  async (): Promise<TokenRevocationCheckView> =>
    guard(async () => {
      await operatorWith(REVOCATION_CHECK_CAPABILITY);
      return identity.tokenRevocationCheckState();
    }),
);

export const operatorPauseTokenRevocationCheck = api(
  {
    expose: true,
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
    guard(async () => {
      const a = await operatorWith(REVOCATION_CHECK_CAPABILITY, { stepUp: true });
      const reason = await operatorReason(req.reason);
      return idempotent(
        idempotencyStore,
        {
          tenant: null,
          actor: idempotencyActor(a),
          op: `pauseTokenRevocationCheck:${a.userID}`,
          key: req.idempotencyKey,
        },
        async () => {
          const out = await identity.pauseTokenRevocationCheck({ reason });
          // The audit row: who paused it, until when and why (the trail is the operator's record).
          const entry = pauseTrailEntry({
            reason,
            resumesAt: out.pause.resumesAt,
            alreadyPaused: out.alreadyPaused,
          });
          await logOperatorAction(a, null, entry.action, entry.body);
          if (!out.alreadyPaused) {
            info("support: revoked-before check paused", {
              operator: a.userID,
              until: out.pause.resumesAt,
            });
            await emailOperators(
              await operatorsHolding(OPERATOR_CAPABILITIES, [a.userID]),
              (locale) => pauseOperatorNotice(locale, out.pause.resumesAt),
              `token-revocation-check-paused:${out.pause.id}`,
            ).catch((e: unknown) =>
              warn("support: operators not told of the check pause", {
                error: e instanceof Error ? e.name : "error",
              }),
            );
          }
          return out;
        },
      );
    }),
);

export const operatorResumeTokenRevocationCheck = api(
  {
    expose: true,
    auth: true,
    method: "POST",
    path: "/support/operator/token-revocation-check/resume",
  },
  async (req: Idem & { reason: string }): Promise<{ resumed: boolean }> =>
    guard(async () => {
      const a = await operatorWith(REVOCATION_CHECK_CAPABILITY, { stepUp: true });
      const reason = await operatorReason(req.reason);
      return idempotent(
        idempotencyStore,
        {
          tenant: null,
          actor: idempotencyActor(a),
          op: `resumeTokenRevocationCheck:${a.userID}`,
          key: req.idempotencyKey,
        },
        async () => {
          const out = await identity.resumeTokenRevocationCheck({ reason });
          const entry = resumeTrailEntry({ reason, resumed: out.resumed });
          await logOperatorAction(a, null, entry.action, entry.body);
          return out;
        },
      );
    }),
);
