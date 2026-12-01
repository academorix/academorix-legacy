// Academorix file contract:
// Purpose: Handles a data_processing withdrawal of the first-use family consent: closes the child's open connect attempts and pauses their live Footbar links through purgeConnection (tokens deleted, the Footbar user mapping removed, the connector told).
// Boundary: what family-withdrawal.listener declares and nothing the rest of the wearables module owns.
// Runtime: node
// Governing contract: apps/academorix/help/src/internal/standards/member-standard-2026-11.md
import { fromPublicId, withGlobal, withTenant } from "@academorix/db";
import { FAMILY_CONSENT_KIND } from "@academorix/domain";

import type { ConsentChangedV1 } from "../../../../../../care/safety/src/infra/topics";
import { recordSystemAudit } from "../functions/audit-publish.function";
import { purgeConnection } from "../actions/connect.action";
import { ConnectionRow } from "../../../database/entities/entities";
import { wearableConnectionChanged } from "../events/wearable-events.event";
import { familyConsented } from "../services/family-consent.service";
import { getOrm } from "../../../database/orm";

/*
 * The first-use family consent withdrawn (owner decision of 27 Nov 2026; round-1 review D4d):
 * safety announces `consent-changed` (kind `data_processing`, granted false) and the child's Footbar
 * link is paused through the existing disconnect path (`purgeConnection`): the OAuth tokens are
 * deleted, the link reads revoked with the reason below, the Footbar user mapping goes, and the
 * guardian who connected is told (`wearable-connection-changed`, ids and the reason only). Imported
 * sessions stay under the academy's retention choice, as after a disconnect that keeps them. The
 * family reconnects once they consent again. Tokens are never logged, returned or audited.
 */

/** The reason the link shows (and the audit line carries): no name, no consent text. */
export const FAMILY_WITHDRAWN_REASON = "Family data consent withdrawn";

/** Links that hold, or may hold, tokens: a pending connect has none yet. */
const LIVE = ["connected", "needs_reconnect"];

/**
 * Close the athlete's open connect attempts (round-2 review): every unfinished OAuth state ends
 * as failed, so a callback that arrives later can't exchange its code; returns how many closed.
 */
export async function expireOpenAttempts(tenantId: string, athleteId: string): Promise<number> {
  const orm = await getOrm();
  const rows = await withGlobal(orm, (em) =>
    em.execute<{ state_hash: string }[]>(
      `UPDATE oauth_states SET completed_at = now(), expires_at = now(), outcome = 'failed'
        WHERE tenant_id = ? AND athlete_id = ? AND completed_at IS NULL
        RETURNING state_hash`,
      [fromPublicId("tenant", tenantId), fromPublicId("athlete", athleteId)],
    ),
  );
  return rows.length;
}

/**
 * Pause every live Footbar link of one athlete and end its pending ones (a connect that never
 * finished holds no tokens; it ends revoked with the same reason, without a notice or an audit
 * line, since nothing was ever connected); returns how many live links were paused.
 */
export async function pauseForFamilyWithdrawal(
  tenantId: string,
  athleteId: string,
): Promise<number> {
  await expireOpenAttempts(tenantId, athleteId);
  const orm = await getOrm();
  const now = new Date();
  const paused = await withTenant(orm, { tenantID: tenantId }, async (em) => {
    // An academy holds a few live links at most per athlete and a few hundred in all.
    const mine = (await em.find(ConnectionRow, { status: { $in: [...LIVE, "pending"] } })).filter(
      (c) => c.athleteId === athleteId,
    );
    const live = mine
      .filter((c) => c.status !== "pending")
      .map((c) => ({ id: c.id, connectedBy: c.connectedBy }));
    for (const c of mine) await purgeConnection(em, c, FAMILY_WITHDRAWN_REASON, now);
    await em.flush();
    return live;
  });
  for (const c of paused) {
    await withGlobal(orm, (em) =>
      em.execute("DELETE FROM footbar_users WHERE connection_id = ?", [
        fromPublicId("connection", c.id),
      ]),
    );
    await wearableConnectionChanged.publish({
      version: 1,
      dedupeKey: `xcn:${c.id}:revoked:${now.getTime()}`,
      tenantId,
      connectionId: c.id,
      athleteId,
      provider: "footbar",
      kind: "revoked",
      reason: FAMILY_WITHDRAWN_REASON,
      notifyUserIds: [c.connectedBy],
      occurredAt: now.toISOString(),
    });
    await recordSystemAudit(tenantId, "Family data consent", {
      action: "wearable_connection.revoked",
      scopePath: "root",
      target: { type: "wearable_connection", id: c.id, athleteId, label: "Footbar" },
      reason: FAMILY_WITHDRAWN_REASON,
    });
  }
  return paused.length;
}

/**
 * The `wearables-family-consent` handler. Only a `data_processing` withdrawal counts, and only
 * while it still stands (a redelivery after the family consented again pauses nothing).
 * Idempotent: a redelivery finds no live link.
 */
export async function onFamilyConsentChanged(msg: ConsentChangedV1): Promise<{ paused: number }> {
  if (msg.version !== 1 || msg.granted || msg.kind !== FAMILY_CONSENT_KIND) return { paused: 0 };
  if ((await familyConsented(msg.tenantId, [msg.athleteId])).has(msg.athleteId))
    return { paused: 0 };
  return { paused: await pauseForFamilyWithdrawal(msg.tenantId, msg.athleteId) };
}

/** The subscription's handler (the generated subscriptions.ts wires it). */
export async function handleFamilyConsentChanged(msg: ConsentChangedV1): Promise<void> {
  await onFamilyConsentChanged(msg);
}
