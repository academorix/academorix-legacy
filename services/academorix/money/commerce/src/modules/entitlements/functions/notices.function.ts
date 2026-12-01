import { crossedLowUnits, entitlementNotice, type EntitlementNotice } from "@academorix/domain";
import { toPublicId } from "@academorix/db";

import type { Tx } from "../../commerce/services/op.service";
import { lowUnitsAt } from "../../settings/listeners/settings-read.listener";

/*
 * Spec 058 E.29 — the session-units notices commerce owes the payer. Staged in the write's own
 * transaction through the outbox (`entitlement-notice`), so a notice exists exactly when its fact
 * committed; the dedupe key is the fact's own key, so a replayed message notifies once. Ids,
 * counts and amounts only; notifications renders the words in the payer's language.
 */

const T = "NULLIF(current_setting('app.tenant_id', true), '')::uuid";

type Notice = Pick<EntitlementNotice, "kind" | "dedupeKey"> & Partial<EntitlementNotice>;

/** Stage one notice for the payer (uuid ids in, public ids out). */
export async function stageNotice(
  tx: Tx,
  payerUuid: string,
  athleteUuid: string,
  n: Notice,
): Promise<void> {
  await tx.emit({
    topic: "entitlement-notice",
    message: {
      version: 1,
      tenantId: tx.tenantID,
      ...entitlementNotice({
        ...n,
        recipientUserId: toPublicId("user", payerUuid),
        athleteId: toPublicId("athlete", athleteUuid),
        occurredAt: tx.now.toISOString(),
      }),
    },
  });
}

/** Usable units of the athlete's lots held by this payer: unexpired today, available now. */
export async function usableUnits(tx: Tx, athleteUuid: string, payerUuid: string): Promise<number> {
  const rows = await tx.em.execute<{ n: string }[]>(
    `SELECT COALESCE(SUM(e.units), 0)::text AS n
       FROM entitlement_grants g
       JOIN entitlement_entries e ON e.grant_id = g.id AND e.tenant_id = g.tenant_id
      WHERE g.tenant_id = ${T} AND g.athlete_id = ? AND g.payer_user_id = ?
        AND e.bucket = 'available' AND g.valid_from <= ?::date
        AND (g.expires_on IS NULL OR g.expires_on >= ?::date)`,
    [athleteUuid, payerUuid, tx.today, tx.today],
  );
  return Number(rows[0]?.n ?? 0);
}

/**
 * After units left the available bucket (a reserve, a direct consumption): tell the payer once
 * when this change crossed the academy's low mark (`credits.lowBalanceAt`; 0 = never).
 * `taken` is how many units this write moved out of available.
 */
export async function noticeLowUnits(
  tx: Tx,
  athleteUuid: string,
  payerUuid: string,
  taken: number,
  factKey: string,
): Promise<void> {
  if (taken <= 0) return;
  const at = await lowUnitsAt(tx.tenantID);
  if (at <= 0) return;
  const after = await usableUnits(tx, athleteUuid, payerUuid);
  if (!crossedLowUnits(after + taken, after, at)) return;
  await stageNotice(tx, payerUuid, athleteUuid, {
    kind: "units_low",
    dedupeKey: `units_low:${factKey}`,
    available: after,
  });
}
