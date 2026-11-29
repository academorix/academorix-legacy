import type { Idempotent, IsoDateTime, OfficialRef } from "./common";

/*
 * API KEYS (section 4, SETTINGS): the keys an authority gives to what talks to it without a
 * person: an academy's software sending its figures (the import API, `import_reports`) and the
 * authority's own GIS reading the map's layers (the map data exchange, `map_exchange`).
 *
 * - **The secret is returned once**, in the answer of `createApiKey` (and of `rotateApiKey`), and
 *   never again: no read carries it, and the server keeps only a hash and the first characters.
 *   A replay of the same idempotency key inside the idempotency window answers the first
 *   response again (the same secret); after that the secret is gone for good: a lost key is
 *   revoked and replaced.
 * - A key is read-only for the map exchange and write-only-for-figures for the import API; it
 *   carries no authority id and no role: the server knows both from the key.
 * - A key that is revoked or past its end answers the vendor with `key_revoked` / `key_expired`
 *   (the import API's error codes, section 4 PORTAL).
 * - Needs `can.manageSettings`. Every write is a line of the audit log.
 */

export type ApiKeyScope = "import_reports" | "map_exchange";
export const API_KEY_SCOPES: readonly ApiKeyScope[] = ["import_reports", "map_exchange"];

/**
 * `active`, `revoked` (by an official; for good) or `expired` (its end passed, or a rotation's
 * overlap ended). The server moves a key to `expired` by its clock.
 */
export type ApiKeyState = "active" | "revoked" | "expired";

export interface ApiKey {
  id: string;
  name: string;
  scopes: readonly ApiKeyScope[];
  state: ApiKeyState;
  /** The first characters of the secret, to tell keys apart (`ak_7f3a`). Never the secret. */
  prefix: string;
  createdAt: IsoDateTime;
  createdBy: OfficialRef | null;
  /** The day it ends by itself, or none. After a rotation: the end of the old key's overlap. */
  expiresAt: IsoDateTime | null;
  /** When it was last used by a request, or `null` when never. Moved by the server, a read never. */
  lastUsedAt: IsoDateTime | null;
  revokedAt: IsoDateTime | null;
  revokedBy: OfficialRef | null;
  /** The key this one replaced (a rotation). */
  rotatedFrom: string | null;
}

export interface ApiKeysView {
  keys: readonly ApiKey[];
  /** The longest a key may be given to live, and how long a rotated key overlaps its successor. */
  limits: { maxActive: number; maxLifetimeDays: number; overlapDays: number };
  can: { manage: boolean };
}

export interface CreateApiKeyInput extends Idempotent {
  /** 3 to 60 characters. What the key is for; never a person. */
  name: string;
  /** At least one. */
  scopes: readonly ApiKeyScope[];
  /** When it ends by itself: a time after now and within `limits.maxLifetimeDays`. Absent: it does not end. */
  expiresAt?: IsoDateTime;
}

/** What creating (or rotating) answers: the key, and its secret this once. */
export interface CreatedApiKey {
  key: ApiKey;
  /** Shown once. The caller keeps it; the server has only its hash. */
  secret: string;
}

export interface RevokeApiKeyInput extends Idempotent {
  id: string;
}

export interface RotateApiKeyInput extends Idempotent {
  id: string;
}

export interface ApiKeysApi {
  /** The authority's keys, newest first, with their states and when each was last used. */
  listApiKeys(): Promise<ApiKeysView>;
  /**
   * Makes a key. `invalid_argument` (fields `name`, `scopes`, `expiresAt`); `failed_precondition`
   * with reason `too_many_keys` past `limits.maxActive`. Answers the secret once.
   */
  createApiKey(input: CreateApiKeyInput): Promise<CreatedApiKey>;
  /** Ends a key now, for good. `not_found` for an id that is not the authority's; a key already revoked answers itself. */
  revokeApiKey(input: RevokeApiKeyInput): Promise<ApiKey>;
  /**
   * Makes a new key with the same name and scopes (answering its secret once) and lets the old one
   * run for `limits.overlapDays` more, so what uses it can be moved. `failed_precondition` with
   * reason `key_not_active` for a key that is revoked or expired.
   */
  rotateApiKey(input: RotateApiKeyInput): Promise<CreatedApiKey>;
}
