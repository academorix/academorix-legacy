import {
  DEFAULT_UNVERSIONED_PHOTO_POLICY,
  PHOTO_REASK_SETTING,
  type Iso,
  type UnversionedPhotoPolicy,
} from "@academorix/domain";
import { fromPublicId } from "@academorix/db";
import { warn } from "encore.dev/log";
import { settings } from "~encore/clients";

import { getOrm } from "../../../database/orm";

/*
 * ACA-1883 (CTO decision on x-20, the protective option): how an academy reads a photo yes given
 * before the photo wording had a version. `consent.photo.reaskUnversioned` (academy scope, default
 * on) asks it again with the current wording at the next app open; the old yes counts for 30 days
 * from when the re-ask began, then counts as no until the guardian answers again (the domain's
 * `readUnversionedPhoto` / `consentInForce`). The new answer is stamped with the version and
 * audited by `setConsent`, as every versioned decision is.
 *
 * The start of the 30 days is the academy's re-ask window: `known_tenants.photo_reask_opened_at`,
 * set once the first time the policy is read with the setting on, or the time the academy last
 * saved the setting on, whichever is later (a re-ask turned off and on again starts afresh).
 *
 * Read on every consent answer and photo gate, so it is cached per academy for FRESH_MS and dropped
 * on `settings-changed` (settings-read.ts). On a Settings outage the last known policy is used,
 * else the default with the grace running from now (the old yes still counts).
 */

const FRESH_MS = 30_000;

const cache = new Map<string, { at: number; value: UnversionedPhotoPolicy }>();

/** Drop the cached policy (one academy, or every one for a platform change). */
export function dropConsentPolicy(tenantId: string | null): void {
  if (tenantId === null) cache.clear();
  else cache.delete(tenantId);
}

/**
 * The policy from the setting's tenant value and the recorded window (pure; exported for tests).
 * An unreadable value is the default (on). A value the academy saved itself (`rowVersion` > 0) as
 * on moves the start of the window to the time it was saved, when that is later.
 */
export function photoPolicyFrom(
  entry: { value: unknown; rowVersion?: number; updatedAt?: string | null } | undefined,
  windowOpenedAt: string | null,
): UnversionedPhotoPolicy {
  const reask = typeof entry?.value === "boolean" ? entry.value : true;
  if (!reask) return { reask: false, openedAt: null };
  const saved = entry?.rowVersion && entry.updatedAt ? Date.parse(entry.updatedAt) : NaN;
  const opened = windowOpenedAt ? Date.parse(windowOpenedAt) : NaN;
  const start = Math.max(
    Number.isNaN(saved) ? -Infinity : saved,
    Number.isNaN(opened) ? -Infinity : opened,
  );
  return {
    reask: true,
    openedAt: Number.isFinite(start) ? (new Date(start).toISOString() as Iso) : null,
  };
}

/** The academy's re-ask window start, recorded on first read (global table, ids and times only). */
async function reaskWindow(tenantId: string): Promise<string> {
  const conn = (await getOrm()).em.fork().getConnection();
  const raw = fromPublicId("tenant", tenantId);
  const read = () =>
    conn.execute<{ opened_at: Date | string | null }[]>(
      "SELECT photo_reask_opened_at AS opened_at FROM known_tenants WHERE tenant_id = ?::uuid",
      [raw],
    );
  const [have] = await read();
  if (have?.opened_at) return new Date(have.opened_at).toISOString();
  await conn.execute(
    `INSERT INTO known_tenants (tenant_id, first_seen_at, photo_reask_opened_at)
     VALUES (?::uuid, now(), now())
     ON CONFLICT (tenant_id) DO UPDATE SET photo_reask_opened_at = now()
      WHERE known_tenants.photo_reask_opened_at IS NULL`,
    [raw],
  );
  // Read back: a racing first read may have set it a moment earlier; that one stands.
  const [now] = await read();
  return new Date(now?.opened_at ?? Date.now()).toISOString();
}

/** The academy's policy for photo yeses with no wording version (cached). */
export async function unversionedPhotoPolicy(tenantId: string): Promise<UnversionedPhotoPolicy> {
  const hit = cache.get(tenantId);
  if (hit && Date.now() - hit.at < FRESH_MS) return hit.value;
  try {
    const { entries } = await settings.tenantValuesInternal({ tenantId, prefix: "consent." });
    const entry = entries.find((e) => e.key === PHOTO_REASK_SETTING);
    const on = typeof entry?.value === "boolean" ? entry.value : true;
    const value = photoPolicyFrom(entry, on ? await reaskWindow(tenantId) : null);
    cache.set(tenantId, { at: Date.now(), value });
    return value;
  } catch (e) {
    warn("safety: photo consent policy not read; using the last known or the default", {
      error: e instanceof Error ? e.name : "unknown",
    });
    return hit?.value ?? DEFAULT_UNVERSIONED_PHOTO_POLICY;
  }
}
