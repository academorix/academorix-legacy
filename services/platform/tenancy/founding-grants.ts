import { uuidv7, withGlobal, withTenant } from "@academorix/db";
import {
  FOUNDING_OFFERS,
  foundingOffer,
  offerGrantRefusal,
  type FoundingOffer,
  type OfferGrantRefusal,
} from "@academorix/domain";
import { coded } from "../../lib/errors";

import { billingCatalogue } from "./billing-catalogue";
import { db } from "./db";
import { TenantPlanRow, TenantRow } from "./entities";
import { getOrm } from "./orm";

/*
 * Founding offer grants (L13 review, finding 2). The cap (`maxGrants`) counts the academies that hold
 * an offer plus open, unexpired invites carrying it; nothing is granted after `grantableUntil`. Every
 * check-and-write runs in one transaction under an advisory lock per offer, so two operators (or a
 * redemption and an issue) can never both take the last place.
 */

export type GrantTx = Awaited<ReturnType<typeof db.begin>>;

let clock: () => Date = () => new Date();

/**
 * The time the grant rules (cap and deadline) are judged at. A test seam only (provider-fakes
 * brief, like `overrideHeicDecoder`): tests that cover the deadline set it instead of moving the
 * process clock, so they never silently skip once the real date passes the deadline.
 */
export const offerNow = (): Date => clock();

export function overrideOfferClock(now: (() => Date) | null): void {
  clock = now ?? (() => new Date());
}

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

/**
 * Academies holding the offer plus open offer invites, leaving out the caller's own row. A reader: the cap check
 * passes its locked transaction, a plain count (`foundingPlaces`) passes `db`.
 */
export async function offersHeld(
  tx: Pick<GrantTx, "queryRow">,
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
export function offerRefusalMessage(
  key: string,
  refusal: OfferGrantRefusal,
  offers: Readonly<Record<string, FoundingOffer>> = FOUNDING_OFFERS,
): string {
  const o = foundingOffer(key, offers);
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
): Promise<string> {
  // The cap and the deadline are the catalogue's (the stored version in force, else the code's).
  const { foundingOffers } = await billingCatalogue(now);
  const refusal = offerGrantRefusal(key, await offersHeld(tx, key, exclude), now, foundingOffers);
  if (refusal)
    throw coded.failedPrecondition(
      "tenancy_founding_grants_failed_precondition",
      offerRefusalMessage(key, refusal, foundingOffers),
    );
  return key;
}

/** Record a grant (redemption: `inviteId`; operator: `tenantId`). Returns the grant id. */
export async function recordGrant(
  tx: GrantTx,
  g: {
    key: string;
    by: string;
    inviteId?: string | null;
    tenantId?: string | null;
    /** The grant time to record (the plan row's `offer_granted_at`), so both say the same instant. */
    at?: Date | null;
  },
): Promise<string> {
  const id = uuidv7();
  await tx.exec`
    INSERT INTO founding_offer_grants (id, offer, tenant_id, invite_id, granted_by, granted_at)
    VALUES (${id}, ${g.key}, ${g.tenantId ?? null}, ${g.inviteId ?? null}, ${g.by},
            COALESCE(${g.at ?? null}::timestamptz, now()))`;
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
 * An academy entering erasure keeps its founding offer place: "the first ten" means ten academies
 * ever, so an erased academy never frees a place for an eleventh (L13 confirming read). Its grants
 * keep only ids (offer key, academy public id, invite id, times); the person who redeemed or set
 * them does not outlive the academy, so `granted_by` becomes `erased`. Idempotent. Called after the
 * sweep's own transaction has committed (erasure.ts).
 */
export async function anonymiseErasedTenantGrant(tenantId: string): Promise<void> {
  await db.exec`
    UPDATE founding_offer_grants SET granted_by = 'erased'
     WHERE tenant_id = ${tenantId} AND granted_by <> 'erased'`;
}

/**
 * Free the place of a grant that no academy's plan holds, by invite id (operator). Two cases:
 * founding failed after the code was used, so the grant names no academy; or the academy exists
 * but its plan record does not carry the offer (L13 confirming read: a plan row written before the
 * offer reached it). A grant whose academy's plan holds the offer is never cleared here. Answers
 * whether one was. Under the offer's lock, like every other change to the count.
 */
export async function releaseOrphanGrant(inviteId: string): Promise<boolean> {
  const g = await db.queryRow<{ offer: string }>`
    SELECT offer FROM founding_offer_grants
     WHERE invite_id = ${inviteId}::uuid AND cleared_at IS NULL`;
  if (!g) return false;
  return withOfferLock(g.offer, async (tx) => {
    const grant = await tx.queryRow<{ id: string; tenant_id: string | null }>`
      SELECT id, tenant_id FROM founding_offer_grants
       WHERE invite_id = ${inviteId}::uuid AND cleared_at IS NULL FOR UPDATE`;
    if (!grant) return false;
    if (grant.tenant_id) {
      const tenantId = grant.tenant_id;
      // "The first ten" is ten academies ever: an academy that is being erased (or is gone) keeps
      // its place, even though erasure deletes its plan row (H review). Only a live academy whose
      // plan does not carry the offer frees one.
      const tenant = await withGlobal(await getOrm(), (em) =>
        em.findOne(TenantRow, { id: tenantId as never }, { fields: ["status"] }),
      );
      if (!tenant || tenant.status === "erasing" || tenant.status === "erased") return false;
      const held = await withTenant(await getOrm(), { tenantID: tenantId }, async (em) => {
        const plan = await em.findOne(TenantPlanRow, {});
        return plan?.offer === g.offer;
      });
      if (held) return false;
    }
    await tx.exec`UPDATE founding_offer_grants SET cleared_at = now() WHERE id = ${grant.id}`;
    return true;
  });
}
