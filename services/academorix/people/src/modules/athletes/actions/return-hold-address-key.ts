/**
 * @file return-hold-address-key.ts
 * @description The address key of a guardian's return hold, people's database side (ACA-2769 k1,
 * SAFEGUARDING + privacy, CTO 1 Dec 2026). A guardian who deleted their account and comes back as
 * a NEW account with the same address is held in the academy until staff confirm the return; the
 * hold finds them by a keyed HMAC of the academy and the address (rules in
 * return-hold-address-key-rule.ts), never by the address and never by a plain hash.
 *
 *   - `keyReturnHold`: on an account deletion, keys the person's open hold (once: the expiry, 12
 *     months after the hold opened, is written with the key and never moved).
 *   - `carryReturnHoldByAddress`: every guardian write and the own-login acceptance call it before
 *     any link exists; a LIVE key that matches (current derivation, or the previous one during a
 *     rotation, then re-keyed in the same transaction) opens a hold on the new account. It only
 *     ever ADDS a hold: no match (another address, a purged or expired key, a rotation without the
 *     previous secret) never restores a link by itself; links come back only through an invite
 *     staff confirmed (invites.ts `confirmGuardianReturn`, then the acceptance's `closeReturnHold`).
 *   - `clearAddressKeysOnReturn`: a CONFIRMED return (the hold closes) clears the key at once, on the
 *     person's hold and on the deleted account's hold the address matched (ADDITION 2 (a)).
 *   - The daily purge (return-hold-address-key-purge.ts) clears keys past their expiry.
 *
 * The key's base is the deployed `BetterAuthSecret`, read ONLY through `readAppSecret`, plus the
 * older bases `previousBaseSecrets()` returns during a rotation (none today: no previous secret is
 * declared, so promo2 needs no new owner-set value; ACA-2769 k2); HKDF with the label
 * `academorix/people/guardian-return-address-key/v1` keeps it apart from every other use. Under
 * `encore test` and local runs a fixed, obviously non-secret base is used; anywhere else an unset
 * secret throws at first use (fail closed), never a plain hash.
 *
 * Purpose: write, match, re-key and clear the address key.
 * Boundary: statements run inside the caller's tenant transaction (RLS). The key, the address and
 * the derivation never reach a log, an audit entry or an answer.
 * Runtime: Encore service (people).
 * Governing contract: Linear ACA-2769; services/academorix/people/AGENTS.md (PII, secrets runbook line).
 */
import { fromPublicId } from "@academorix/db";
import type { EntityManager } from "@mikro-orm/postgresql";
import { appMeta } from "encore.dev";
import { secret } from "encore.dev/config";

import { readAppSecret } from "../../../../../../platform/service-kit/secrets";
import {
  ADDRESS_KEY_RETENTION_MONTHS,
  addressKeyCandidates,
  matchedAddressKey,
  needsRekey,
  resolveAddressKeyDerivations,
  type AddressKeyCandidate,
  type AddressKeyDerivation,
} from "./return-hold-address-key-rule";

/*
 * The base secret. `BetterAuthSecret` is required outside local / test (identity refuses to run
 * without it), so no new owner-set secret is needed.
 */
const baseSecret = secret("BetterAuthSecret");

/**
 * The bases `BetterAuthSecret` had before a rotation, newest first: a hold keyed under one of them
 * still matches and is re-keyed to the current base in the same transaction. Empty today: no
 * previous secret is declared (ACA-2769 k2, so promo2 deploys need no new owner-set value).
 *
 * At a rotation (runbook: apps/academorix/docs/src/internal/runbooks/integrations-and-secrets.md), the rotation PR declares
 * `BetterAuthSecretPrevious` with Encore's secret() at module level next to `baseSecret`, lists it
 * in services/platform/config/src/modules/bootstrap/services/sentinel.service.ts and packages/academorix/cli/src/config/secrets/manifest.yaml, and returns its
 * value from here (read only through `readAppSecret`, unset values dropped); the owner sets it to
 * the old value; then the current secret is rotated. Both are removed 12 months later.
 *
 * @returns The previous bases (none today).
 */
function previousBaseSecrets(): string[] {
  return [];
}

/** True only under `encore test` or a local run. */
function isLocal(): boolean {
  const env = appMeta().environment;
  return env.cloud === "local" || env.type === "test";
}

/** Test-only bases (a rotation case); refused anywhere but `encore test`. */
let testBases: { current: string; previous?: readonly string[] } | null = null;

/**
 * Encore tests only: use these bases instead of the local one and `previousBaseSecrets()` (to
 * exercise a rotation with made-up values, never a real secret). Throws outside `encore test`, so
 * no deployed code path can set a key.
 *
 * @param bases - The current base and the previous ones (newest first), or null to go back to the
 *   local base.
 * @throws Error outside `encore test`.
 */
export function setAddressKeyBasesForTest(
  bases: { current: string; previous?: readonly string[] } | null,
): void {
  if (appMeta().environment.type !== "test")
    throw new Error("address key bases can be set in encore test only");
  testBases = bases;
}

/** The usable derivations, current first (fails closed outside local / test with no secret). */
function derivations(): AddressKeyDerivation[] {
  if (testBases && appMeta().environment.type === "test")
    return resolveAddressKeyDerivations({
      current: testBases.current,
      previous: testBases.previous ?? [],
      local: true,
    });
  return resolveAddressKeyDerivations({
    current: readAppSecret(baseSecret),
    previous: previousBaseSecrets(),
    local: isLocal(),
  });
}

/**
 * The keys of an address in an academy under every usable derivation, current first. Named apart
 * from identity's `addressKeyFor` (a plain rate-limit bucket): this one is a keyed HMAC.
 *
 * @param tenantId - The academy (`ten_…`), from the caller's AuthData.
 * @param email - The address.
 * @returns One candidate per derivation.
 */
export function guardianReturnKeysOf(tenantId: string, email: string): AddressKeyCandidate[] {
  return addressKeyCandidates(derivations(), fromPublicId("tenant", tenantId), email);
}

/**
 * Key the person's OPEN hold by their address (an account deletion). Once only: a hold that ever
 * had a key (live, purged or cleared by a confirmed return) is never keyed again, so neither a
 * repeat (the erase backstop) nor a re-open can move the expiry. The expiry is 12 months after the
 * hold opened; a hold opened more than 12 months ago gets no key.
 *
 * @param em - Inside the caller's tenant transaction.
 * @param tenantId - The academy (`ten_…`).
 * @param subjectUuid - The person's user uuid.
 * @param email - The academy's copy of their address.
 */
export async function keyReturnHold(
  em: EntityManager,
  tenantId: string,
  subjectUuid: string,
  email: string,
): Promise<void> {
  const [current] = guardianReturnKeysOf(tenantId, email);
  await em.execute(
    `UPDATE guardian_return_holds
        SET address_key = ?, address_key_version = ?,
            address_key_expires_at = ended_at + make_interval(months => ?)
      WHERE tenant_id = ?::uuid AND user_id = ?::uuid AND cleared_at IS NULL
        AND address_key IS NULL AND address_key_expires_at IS NULL
        AND ended_at + make_interval(months => ?) > now()`,
    [
      current!.key,
      current!.version,
      ADDRESS_KEY_RETENTION_MONTHS,
      fromPublicId("tenant", tenantId),
      subjectUuid,
      ADDRESS_KEY_RETENTION_MONTHS,
    ],
  );
}

/** A stored key the address matched (live), as read for a carry or a confirmed return. */
interface KeyedHold {
  /** The hold's user uuid. */
  userUuid: string;
  /** Whether the hold is still open. */
  open: boolean;
  /** Whether it is the caller's own hold. */
  self: boolean;
  /** The earlier end's category as stored (decides who may confirm a return that closes it). */
  endCause: string;
  /** The candidate it matched. */
  matched: AddressKeyCandidate;
}

/**
 * Every hold in the academy whose LIVE key matches the address under a usable derivation (same
 * version AND same key), newest end first. A stored version is never taken from input.
 */
async function liveKeyedHolds(
  em: EntityManager,
  tenantUuid: string,
  userUuid: string,
  candidates: readonly AddressKeyCandidate[],
): Promise<KeyedHold[]> {
  const rows = await em.execute<
    {
      user_id: string;
      address_key: string | null;
      address_key_version: number | null;
      live: boolean;
      open: boolean;
      self: boolean;
      end_cause: string;
    }[]
  >(
    `SELECT user_id::text AS user_id, address_key, address_key_version,
            address_key_expires_at > now() AS live, cleared_at IS NULL AS open,
            user_id = ?::uuid AS self, end_cause
       FROM guardian_return_holds
      WHERE tenant_id = ?::uuid AND address_key = ANY(?::text[])
        AND address_key_expires_at > now()
      ORDER BY ended_at DESC
      FOR UPDATE`,
    [userUuid, tenantUuid, `{${candidates.map((c) => c.key).join(",")}}`],
  );
  const out: KeyedHold[] = [];
  for (const r of rows) {
    const matched = matchedAddressKey(
      {
        addressKey: r.address_key,
        addressKeyVersion: r.address_key_version === null ? null : Number(r.address_key_version),
        live: r.live,
      },
      candidates,
    );
    if (matched)
      out.push({
        userUuid: r.user_id,
        open: r.open,
        self: r.self,
        endCause: r.end_cause,
        matched,
      });
  }
  return out;
}

/**
 * ACA-2769 c1 (SAFEGUARDING, CTO ruling 1 Dec 2026), k1: a guardian who deleted their account and
 * comes back as a NEW account with the same address is the same person to the academy. When this
 * academy holds an open return of a deleted account whose LIVE address key matches, the new
 * account gets an open hold too (the earlier end's time and category), before any link of theirs
 * is written: migration 32's trigger then keeps every link pending and their invite waits for staff
 * to confirm the return. A person who already has a hold here keeps it as it is. A key matched
 * under the previous base secret (a rotation) is re-keyed to the current one in the same
 * transaction; its expiry stays. Only ever adds a hold: it never closes one or restores a link.
 *
 * @param em - Inside the caller's tenant transaction.
 * @param tenantId - The academy (`ten_…`).
 * @param userId - The new account (`usr_…`).
 * @param email - The address being written, or null (nothing to match).
 */
export async function carryReturnHoldByAddress(
  em: EntityManager,
  tenantId: string,
  userId: string,
  email: string | null,
): Promise<void> {
  if (!email) return;
  const userUuid = fromPublicId("user", userId);
  const tenantUuid = fromPublicId("tenant", tenantId);
  const candidates = guardianReturnKeysOf(tenantId, email);
  const current = candidates[0]!;
  let carryFrom: string | null = null;
  for (const h of await liveKeyedHolds(em, tenantUuid, userUuid, candidates)) {
    if (needsRekey(h.matched, current))
      await em.execute(
        `UPDATE guardian_return_holds SET address_key = ?, address_key_version = ?
          WHERE tenant_id = ?::uuid AND user_id = ?::uuid
            AND address_key = ? AND address_key_version = ?`,
        [current.key, current.version, tenantUuid, h.userUuid, h.matched.key, h.matched.version],
      );
    if (carryFrom === null && h.open && !h.self) carryFrom = h.userUuid;
  }
  if (carryFrom === null) return;
  await em.execute(
    `INSERT INTO guardian_return_holds (tenant_id, user_id, ended_at, end_cause, ended_by)
     SELECT h.tenant_id, ?::uuid, h.ended_at, h.end_cause, NULL
       FROM guardian_return_holds h
      WHERE h.tenant_id = ?::uuid AND h.user_id = ?::uuid
     ON CONFLICT (tenant_id, user_id) DO NOTHING`,
    [userUuid, tenantUuid, carryFrom],
  );
}

/**
 * ACA-2769 k1v: the categories of every OPEN hold of another account whose live key the address
 * matches: exactly the holds a confirmed return of `userId` with this address closes too
 * (`clearAddressKeysOnReturn`). Staff confirming the return must be allowed to confirm each of
 * them (invites.ts `requireReturnConfirmer`), so a person whose own hold is a weaker category (say
 * `left`) can't close a deleted account's `removed` hold behind a front-desk confirmation.
 * Categories only, never a key or an address.
 *
 * @param em - Inside the caller's tenant transaction.
 * @param tenantId - The academy (`ten_…`).
 * @param userId - The person whose return is being confirmed (`usr_…`).
 * @param email - The invite's address, or null (no other hold can be closed).
 * @returns The matched open holds' categories (empty when none).
 */
export async function addressMatchedReturnCauses(
  em: EntityManager,
  tenantId: string,
  userId: string,
  email: string | null,
): Promise<string[]> {
  if (!email) return [];
  const holds = await liveKeyedHolds(
    em,
    fromPublicId("tenant", tenantId),
    fromPublicId("user", userId),
    guardianReturnKeysOf(tenantId, email),
  );
  return holds.filter((h) => h.open && !h.self).map((h) => h.endCause);
}

/**
 * ADDITION 2 (a), CTO 1 Dec 2026: a CONFIRMED return closes the hold and clears its address key at
 * once. Runs in the same transaction as `closeReturnHold` (the person took up an invite staff
 * confirmed): the person's own hold loses its key, and so does every OPEN hold of a deleted
 * account whose live key the invite's address matches (the hold that was carried onto the person),
 * which is closed by the same confirmation. The expiry stays as the record that a key existed, so
 * no later write keys that row again. A declined or revoked re-link never comes here: its hold and
 * key stay until the 12-month window ends.
 *
 * @param em - Inside the caller's tenant transaction.
 * @param tenantId - The academy (`ten_…`).
 * @param userId - The person whose return was confirmed (`usr_…`).
 * @param email - The confirmed invite's address, or null (only the person's own hold is cleared).
 * @param by - The staff member who confirmed (`usr_…`), or null.
 * @param now - The close time.
 */
export async function clearAddressKeysOnReturn(
  em: EntityManager,
  tenantId: string,
  userId: string,
  email: string | null,
  by: string | null,
  now: Date,
): Promise<void> {
  const tenantUuid = fromPublicId("tenant", tenantId);
  const userUuid = fromPublicId("user", userId);
  await em.execute(
    `UPDATE guardian_return_holds SET address_key = NULL, address_key_version = NULL
      WHERE tenant_id = ?::uuid AND user_id = ?::uuid AND address_key IS NOT NULL`,
    [tenantUuid, userUuid],
  );
  if (!email) return;
  const sources = (
    await liveKeyedHolds(em, tenantUuid, userUuid, guardianReturnKeysOf(tenantId, email))
  ).filter((h) => h.open && !h.self);
  for (const h of sources)
    await em.execute(
      `UPDATE guardian_return_holds
          SET address_key = NULL, address_key_version = NULL,
              cleared_at = ?, cleared_by = ?::uuid
        WHERE tenant_id = ?::uuid AND user_id = ?::uuid AND cleared_at IS NULL`,
      [now, by ? fromPublicId("user", by) : null, tenantUuid, h.userUuid],
    );
}
