import { StructKeyspace, expireInHours, expireInMinutes } from "encore.dev/storage/cache";

import { cluster } from "../../lib/cache-cluster";

import type { IdempotencyKey, IdempotencyRecord } from "../../lib/idempotency";

export interface GrantsCacheKey {
  tenant: string;
  user: string;
}

export interface GrantsCacheEntry {
  version: number;
  /** JSON of GrantData[] (lib/auth-data.ts). */
  grants: string;
}

/** Grants per (user, tenant). An entry is used only while its version equals grant_versions. */
export const grantsCache = new StructKeyspace<GrantsCacheKey, GrantsCacheEntry>(cluster, {
  keyPattern: "iam/grants/:tenant/:user",
  defaultExpiry: expireInMinutes(10),
});

export const idempotencyStore = new StructKeyspace<IdempotencyKey, IdempotencyRecord>(cluster, {
  keyPattern: "iam/idem/:tenant/:op/:key",
  defaultExpiry: expireInHours(24),
});
