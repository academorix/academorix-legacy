import { uuidv7 } from "@academorix/db";
import {
  foundingOffer,
  offerGrantRefusal,
  type FoundingOfferKey,
  type OfferGrantRefusal,
} from "@academorix/domain";
import { APIError } from "encore.dev/api";

import { db } from "./db";

/*
 * Founding offer grants (L13 review, finding 2). The cap (`maxGrants`) counts the academies that hold
 * an offer plus open, unexpired invites carrying it; nothing is granted after `grantableUntil`. Every
 * check-and-write runs in one transaction under an advisory lock per offer, so two operators (or a
 * redemption and an issue) can never both take the last place.
 */

export type GrantTx = Awaited<ReturnType<typeof db.begin>>;

/** Run `fn` in a transaction holding the offer's advisory lock. */
export async function withOfferLock<T>(key: string, fn: (tx: GrantTx) => Promise<T>): Promise<T> {
  const tx = await db.begin();
  try {
    await tx.exec`SELECT pg_advisory_xact_lock(hashtextextended(${`founding_offer:${key}`}, 0))`;
    const out = await fn(tx);
    await tx.commit();
    return out;
  } catch (e) {
    await tx.rollback();
    throw e;
  }
}

/** Academies holding the offer plus open offer invites, leaving out the caller's own row. */
export async function offersHeld(
  tx: GrantTx,
  key: string,
  exclude: { inviteId?: string | null; tenantId?: string | null } = {},
): Promise<number> {
  const grants = await tx.queryRow<{ n: number }>`
    SELECT count(*)::int AS n FROM founding_offer_grants
     WHERE offer = ${key} AND cleared_at IS NULL
       AND (${exclude.tenantId ?? null}::text IS NULL OR tenant_id IS DISTINCT FROM ${exclude.tenantId ?? null})`;
  const invites = await tx.queryRow<{ n: number }>`
    SELECT count(*)::int AS n FROM academy_invites
     WHERE offer = ${key} AND redeemed_at IS NULL AND revoked_at IS NULL AND expires_at > now()
       AND (${exclude.inviteId ?? null}::uuid IS NULL OR id <> ${exclude.inviteId ?? null}::uuid)`;
  return (grants?.n ?? 0) + (invites?.n ?? 0);
}

/** The operator's sentence for a refusal: the rule, not only "no". */
export function offerRefusalMessage(key: string, refusal: OfferGrantRefusal): string {
  const o = foundingOffer(key);
  if (refusal === "unknown_offer" || !o) return "unknown founding offer";
  if (refusal === "offer_closed")
    return `The ${key} offer could be granted until ${o.grantableUntil.slice(0, 10)} (end of day, Gulf Standard Time). It is closed now.`;
  return `All ${o.maxGrants} places on the ${key} offer are taken: academies holding it plus open invites carrying it. Revoke an open offer invite, or clear the offer from an academy that has not paid yet, to free a place.`;
}

/** Refuse (failed_precondition, the rule in words) unless one more grant is allowed now. */
export async function assertGrantable(
  tx: GrantTx,
  key: string,
  now: Date,
  exclude: { inviteId?: string | null; tenantId?: string | null } = {},
): Promise<FoundingOfferKey> {
  const refusal = offerGrantRefusal(key, await offersHeld(tx, key, exclude), now);
  if (refusal) throw APIError.failedPrecondition(offerRefusalMessage(key, refusal));
  return key as FoundingOfferKey;
}

/** Record a grant (redemption: `inviteId`; operator: `tenantId`). Returns the grant id. */
export async function recordGrant(
  tx: GrantTx,
  g: { key: string; by: string; inviteId?: string | null; tenantId?: string | null },
): Promise<string> {
  const id = uuidv7();
  await tx.exec`
    INSERT INTO founding_offer_grants (id, offer, tenant_id, invite_id, granted_by)
    VALUES (${id}, ${g.key}, ${g.tenantId ?? null}, ${g.inviteId ?? null}, ${g.by})`;
  return id;
}

/** Founding finished: the grant made at redemption now names its academy. */
export async function attachGrantToTenant(inviteId: string, tenantId: string): Promise<void> {
  await db.exec`
    UPDATE founding_offer_grants SET tenant_id = ${tenantId}
     WHERE invite_id = ${inviteId} AND cleared_at IS NULL`;
}

/** An academy's offer cleared by an operator: the place is free again. */
export async function clearTenantGrant(tx: GrantTx, tenantId: string): Promise<void> {
  await tx.exec`
    UPDATE founding_offer_grants SET cleared_at = now()
     WHERE tenant_id = ${tenantId} AND cleared_at IS NULL`;
}

/**
 * An academy entering erasure (no way back) gives back its founding offer place (L13 review), so
 * the cap is never held by an academy that no longer exists. Idempotent.
 */
export async function releaseErasedTenantGrant(tenantId: string): Promise<void> {
  await db.exec`
    UPDATE founding_offer_grants SET cleared_at = now()
     WHERE tenant_id = ${tenantId} AND cleared_at IS NULL`;
}
