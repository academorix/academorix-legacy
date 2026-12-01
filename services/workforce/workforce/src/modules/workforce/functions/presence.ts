import type { withTenant } from "@academorix/db";
import { LockMode } from "@mikro-orm/core";

import { PresenceProofRow, type PresenceProofEntity } from "../../../database/entities/entities";
import {
  proofUseVerdict,
  type PresenceMethod,
  type PresencePurpose,
  type ProofUseVerdict,
} from "./rules-presence";

/*
 * Spending a presence proof (ACA-1975): the one place a proof is checked and marked used, inside the caller's own transaction, so
 * the thing it proves (a clock event, an inspection visit) and the spend commit together or not at all. The rules are
 * `rules-presence.ts` `proofUseVerdict`; this file only reads the row under a lock and writes `spent_at` / `spent_ref`.
 *
 *   spendProof(em, input): Promise<{ verdict: "ok"; proof: SpentProof } | { verdict: Exclude<ProofUseVerdict, "ok"> }>
 *   clockProofOf(p: SpentProof): ClockProof                  what a clock event keeps in its `proof` column
 */

type Em = Parameters<Parameters<typeof withTenant>[2]>[0];

export interface SpentProof {
  proofId: string;
  method: PresenceMethod;
  verified: boolean;
  deviceId: string | null;
  at: Date;
}

/** A clock event's `proof` column (version 1): ids, the yes and the time; never the signature. */
export interface ClockProof {
  v: 1;
  proofId: string;
  deviceId: string | null;
  verified: boolean;
  at: string;
}

export async function spendProof(
  em: Em,
  input: {
    proofId: string;
    callerId: string;
    purpose: PresencePurpose;
    subject: string | null;
    /** The public id of what the proof proves (`wck_…`, or the visit's subject). */
    ref: string;
    now: Date;
    acceptManual: boolean;
  },
): Promise<{ verdict: "ok"; proof: SpentProof } | { verdict: Exclude<ProofUseVerdict, "ok"> }> {
  const row: PresenceProofEntity | null = await em.findOne(
    PresenceProofRow,
    { id: input.proofId as never },
    { lockMode: LockMode.PESSIMISTIC_WRITE },
  );
  const verdict = proofUseVerdict({
    proof: row
      ? {
          staffId: (row.staffId as string | null) ?? null,
          method: row.method as PresenceMethod,
          verified: row.verified,
          purpose: row.purpose as PresencePurpose,
          subject: row.subject ?? null,
          at: row.at,
          spentAt: row.spentAt ?? null,
        }
      : null,
    callerId: input.callerId,
    purpose: input.purpose,
    subject: input.subject,
    now: input.now,
    acceptManual: input.acceptManual,
  });
  if (verdict !== "ok" || !row) return { verdict: verdict === "ok" ? "not_found" : verdict };
  row.spentAt = input.now;
  row.spentRef = input.ref;
  await em.flush();
  return {
    verdict: "ok",
    proof: {
      proofId: row.id as string,
      method: row.method as PresenceMethod,
      verified: row.verified,
      deviceId: (row.deviceId as string | null) ?? null,
      at: row.at,
    },
  };
}

export const clockProofOf = (p: SpentProof): ClockProof => ({
  v: 1,
  proofId: p.proofId,
  deviceId: p.deviceId,
  verified: p.verified,
  at: p.at.toISOString(),
});
