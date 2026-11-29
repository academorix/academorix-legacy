import { uuidv7, withGlobal, withTenant } from "@academorix/db";
import {
  FOUNDING_OFFER_KEY,
  foundingOffer,
  offerGrantRefusal,
  type FoundingOffer,
  type FoundingOfferKey,
  type OfferGrantRefusal,
} from "@academorix/domain";
import { coded } from "../../../../../../lib/errors";

import { billingCatalogue } from "../../billing/services/billing-catalogue";
import { db } from "../../../infra/database";
import { TenantPlanRow, TenantRow } from "../../../database/entities/entities";
import { getOrm } from "../../../database/orm";

/*
 * Founding offer grants (L13 review, finding 2; ACA-2135). The places (`foundingOffer.places`, an
 * Ops-global setting, default 10) count the academies that hold the offer plus open, unexpired
 * invites carrying it. There is no closing date: Ops can grant while places remain, and a grant
 * past the places is refused with `tenancy_founding_offer_places_full`. Every check-and-write runs
 * in one transaction under an advisory lock per offer, so two operators (or a redemption and an
 * issue) can never both take the last place.
 */

/** The coded error a grant past the places answers (its message says the rule). */
export const PLACES_FULL_CODE = "tenancy_founding_offer_places_full";

export type GrantTx = Awaited<ReturnType<typeof db.begin>>;

let clock: () => Date = () => new Date();

/**
 * The time offer rules (the months, the notice) are judged at. A test seam only (provider-fakes
 * brief, like `overrideHeicDecoder`): tests set it instead of moving the process clock.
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
  terms?: FoundingOffer,
): string {
  const o = foundingOffer(key, terms);
  if (refusal === "unknown_offer" || !o) return "unknown founding offer";
  return `All ${o.maxGrants} founding academy places are taken: academies holding the offer plus open invites carrying it. Revoke an open offer invite, clear the offer from an academy that has not subscribed yet, or raise the places setting (foundingOffer.places) to grant another.`;
}

/**
 * Refuse unless one more grant is allowed now: `failed_precondition` with
 * `tenancy_founding_offer_places_full` (places used up) or the unknown-offer code, the rule in words.
 */
export async function assertGrantable(
  tx: GrantTx,
  key: string,
  terms: FoundingOffer,
  exclude: { inviteId?: string | null; tenantId?: string | null } = {},
): Promise<FoundingOfferKey> {
  const refusal = offerGrantRefusal(key, await offersHeld(tx, key, exclude), terms);
  if (refusal)
    throw coded.failedPrecondition(
      refusal === "offer_full" ? PLACES_FULL_CODE : "tenancy_founding_grants_failed_precondition",
      offerRefusalMessage(key, refusal, terms),
    );
  // offerGrantRefusal answers `unknown_offer` for any other key, so this one is the offer's.
  return key as FoundingOfferKey;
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

/**
 * ACA-2135: a new self-serve academy claims a founding place automatically while places remain.
 * The count and the grant row are written in ONE transaction under the offer's advisory lock (the
 * same lock operator grants, invites and redemptions take), so two concurrent sign-ups for the last
 * place are serialised: the first commits its grant, the second counts it and gets none. Answers the
 * offer key and the grant time on success; null (with the reason) when the places are used up, in
 * which case the academy starts the standard trial.
 *
 * ACA-2161: sign-up claims BEFORE it provisions the academy, with no academy named yet (`tenantId`
 * null, as an invite's grant is until `attachGrantToTenant`): a claim that fails then leaves
 * nothing behind to undo, and a provisioning that fails gives the place back (`releaseClaim`).
 * `grantId` names the row for `attachClaimToTenant` / `releaseClaim`.
 */
export async function claimFoundingPlace(
  tenantId: string | null,
  by: string,
  terms: FoundingOffer,
  at: Date,
): Promise<
  | { offer: FoundingOfferKey; grantedAt: Date; grantId: string; refused: null }
  | { offer: null; grantedAt: null; grantId: null; refused: OfferGrantRefusal }
> {
  const key = FOUNDING_OFFER_KEY;
  return withOfferLock(key, async (tx) => {
    const refusal = offerGrantRefusal(key, await offersHeld(tx, key, { tenantId }), terms);
    if (refusal) return { offer: null, grantedAt: null, grantId: null, refused: refusal };
    const grantId = await recordGrant(tx, { key, by, tenantId, at });
    return { offer: key, grantedAt: at, grantId, refused: null };
  });
}

/** ACA-2161: the academy exists now: the place claimed before it names it. */
export async function attachClaimToTenant(grantId: string, tenantId: string): Promise<void> {
  await db.exec`
    UPDATE founding_offer_grants SET tenant_id = ${tenantId}
     WHERE id = ${grantId} AND tenant_id IS NULL AND cleared_at IS NULL`;
}

/**
 * ACA-2161: sign-up failed after the place was claimed and before an academy held it: the place is
 * free again. Under the offer's lock like every other change to the count; only a grant that
 * names no academy is cleared, so a place an academy holds is never given back here.
 */
export async function releaseClaim(grantId: string): Promise<boolean> {
  const row = await db.queryRow<{ offer: string }>`
    SELECT offer FROM founding_offer_grants
     WHERE id = ${grantId} AND tenant_id IS NULL AND cleared_at IS NULL`;
  if (!row) return false;
  return withOfferLock(row.offer, async (tx) => {
    const g = await tx.queryRow<{ id: string }>`
      SELECT id FROM founding_offer_grants
       WHERE id = ${grantId} AND tenant_id IS NULL AND cleared_at IS NULL FOR UPDATE`;
    if (!g) return false;
    await tx.exec`UPDATE founding_offer_grants SET cleared_at = now() WHERE id = ${grantId}`;
    return true;
  });
}

let autoFounding: boolean | null = null;

/**
 * Test seam (`encore test` only): whether sign-up claims founding places automatically. In
 * production code it always does; `encore test` runs it off unless a test turns it on, so the many
 * suites that found academies never take (or race for) the shared places they don't test.
 */
export function overrideAutoFounding(on: boolean | null): void {
  autoFounding = on;
}

/** Whether a self-serve sign-up claims a founding place now (always, outside `encore test`). */
export function autoFoundingOn(isTest: boolean): boolean {
  return autoFounding ?? !isTest;
}

/*
 * Local only (`POST /dev/tenancy/founding-choice`, founding-places.ts): whether the next self-serve
 * academy an address founds takes a founding place (`true`, even with the places used up) or gets the
 * standard 15-day trial (`false`, as if they were). Keyed by the lower-cased address and used once, so
 * parallel e2e journeys never see each other's choice and no Ops setting is written. Sign-up reads it
 * only when `localDevOnly` (lib/dev-only.ts) says the backend is local.
 */
const devChoices = new Map<string, boolean>();

export function setDevFoundingChoice(email: string, founding: boolean | null): void {
  const k = email.trim().toLowerCase();
  if (founding === null) devChoices.delete(k);
  else devChoices.set(k, founding);
}

/** The address's local-only choice, once (it is forgotten as it is read); null without one. */
export function takeDevFoundingChoice(email: string): boolean | null {
  const k = email.trim().toLowerCase();
  const v = devChoices.get(k);
  devChoices.delete(k);
  return v ?? null;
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
