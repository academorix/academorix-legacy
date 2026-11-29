import type {
  ApiKey,
  ApiKeysApi,
  ApiKeysView,
  ApiKeyScope,
  ApiKeyState,
  CreatedApiKey,
} from "../contracts/api-keys";
import { API_KEY_SCOPES } from "../contracts/api-keys";
import { ApiError, type ApiFieldError } from "../core/errors";
import { sha256Hex } from "../core/sha256";
import { refuseAPerson } from "./academy-notes";
import { recordAudit } from "./admin-state";
import { LOCAL_NOW } from "./base";
import { opsOf, type StoredApiKey } from "./ops-state";
import type { Caller, FixtureRuntime } from "./runtime";

/*
 * API KEYS on sample data. The secret of a key is made here at run time (random, never written in
 * a file) and answered once; the state keeps its SHA-256 and its first characters. The sample keys
 * the demo opens with are made the same way the first time they are listed, so their secrets are
 * unknown to everyone, this file included.
 */

const DAY_MS = 86_400_000;
const MAX_ACTIVE = 10;
const MAX_LIFETIME_DAYS = 365;
const OVERLAP_DAYS = 30;
const NAME_MIN = 3;
const NAME_MAX = 60;

const refused = (message: string, reason: string) =>
  new ApiError("failed_precondition", message, [], reason);
const invalid = (details: ApiFieldError[]) =>
  new ApiError("invalid_argument", "Some fields need another look.", details);
const iso = (ms: number) => new Date(ms).toISOString();

/** A new secret: 160 random bits, in the `ak_` form. Made at run time only. */
function newSecret(): string {
  const bytes = new Uint8Array(20);
  globalThis.crypto.getRandomValues(bytes);
  return `ak_${[...bytes].map((b) => b.toString(16).padStart(2, "0")).join("")}`;
}

const prefixOf = (secret: string) => secret.slice(0, 7);

export const keyStateOf = (k: StoredApiKey, now: number): ApiKeyState =>
  k.revokedAt !== null
    ? "revoked"
    : k.expiresAt !== null && k.expiresAt <= now
      ? "expired"
      : "active";

/** The sample keys, made once per demo: unknown secrets, real hashes. */
function seed(rt: FixtureRuntime): void {
  const ops = opsOf(rt);
  if (ops.apiKeysSeeded) return;
  ops.apiKeysSeeded = true;
  const now = rt.now();
  let serial = 0;
  const make = (
    name: string,
    scopes: ApiKeyScope[],
    ageDays: number,
    over: Partial<StoredApiKey> = {},
  ): StoredApiKey => {
    const secret = newSecret();
    return {
      id: `key_${(serial += 1)}`,
      name,
      scopes,
      hash: sha256Hex(new TextEncoder().encode(secret)),
      prefix: prefixOf(secret),
      createdAt: now - ageDays * DAY_MS,
      createdBy: null,
      expiresAt: null,
      revokedAt: null,
      revokedBy: null,
      lastUsedAt: null,
      rotatedFrom: null,
      ...over,
    };
  };
  ops.apiKeys.push(
    make("Academy software: reports import", ["import_reports"], 40, {
      lastUsedAt: now - 2 * 3_600_000,
    }),
    make("Authority GIS: map data exchange", ["map_exchange"], 20, {
      lastUsedAt: now - DAY_MS,
    }),
    make("Former vendor (stopped)", ["import_reports"], 90, {
      revokedAt: now - 10 * DAY_MS,
      revokedBy: null,
      lastUsedAt: now - 11 * DAY_MS,
    }),
  );
}

function manager(rt: FixtureRuntime): Caller {
  const caller = rt.caller("settings");
  if (!caller.official.can.manageSettings)
    throw new ApiError("permission_denied", "Your role cannot manage API keys.");
  seed(rt);
  return caller;
}

const view = (caller: Caller, k: StoredApiKey, now: number): ApiKey => ({
  id: k.id,
  name: k.name,
  scopes: k.scopes,
  state: keyStateOf(k, now),
  prefix: k.prefix,
  createdAt: iso(k.createdAt),
  createdBy: k.createdBy ? caller.world.officialRef(k.createdBy) : null,
  expiresAt: k.expiresAt === null ? null : iso(k.expiresAt),
  lastUsedAt: k.lastUsedAt === null ? null : iso(k.lastUsedAt),
  revokedAt: k.revokedAt === null ? null : iso(k.revokedAt),
  revokedBy: k.revokedBy ? caller.world.officialRef(k.revokedBy) : null,
  rotatedFrom: k.rotatedFrom,
});

/**
 * The key the map exchange links are for: the newest `map_exchange` key that is active, else the
 * newest one there is (so a link says "revoked" or "expired"), else none. Not an official's call: a
 * reader of the map rules asks it through `getGisRules`.
 */
export function exchangeKeyOf(rt: FixtureRuntime): { id: string; state: ApiKeyState } | null {
  const ops = opsOf(rt);
  // The sample keys are made the first time anyone lists them; the exchange link asks the same.
  seed(rt);
  const now = rt.now();
  const own = [...ops.apiKeys].filter((k) => k.scopes.includes("map_exchange")).reverse();
  const key = own.find((k) => keyStateOf(k, now) === "active") ?? own[0];
  return key ? { id: key.id, state: keyStateOf(key, now) } : null;
}

/** What an academy's software (or the authority's GIS) gets when it sends a key: the import API's own codes. */
export function simulateKeyRequest(
  rt: FixtureRuntime,
  secret: string,
  scope: ApiKeyScope,
): { outcome: "accepted" | "key_revoked" | "key_expired" | "unknown_key" | "wrong_scope" } {
  const ops = opsOf(rt);
  const hash = sha256Hex(new TextEncoder().encode(String(secret ?? "")));
  const key = ops.apiKeys.find((k) => k.hash === hash);
  if (!key) return { outcome: "unknown_key" };
  const state = keyStateOf(key, rt.now());
  if (state === "revoked") return { outcome: "key_revoked" };
  if (state === "expired") return { outcome: "key_expired" };
  if (!key.scopes.includes(scope)) return { outcome: "wrong_scope" };
  key.lastUsedAt = rt.now();
  return { outcome: "accepted" };
}

export function apiKeysFixture(rt: FixtureRuntime): ApiKeysApi {
  const audit = (caller: Caller, key: string, params: Record<string, string | number>) =>
    recordAudit(rt, caller, LOCAL_NOW, {
      kind: "settings",
      what: { key, params },
      academy: "all",
    });

  return {
    listApiKeys: () =>
      rt.read("listApiKeys", (): ApiKeysView => {
        const caller = manager(rt);
        const now = rt.now();
        return {
          keys: [...opsOf(rt).apiKeys].reverse().map((k) => view(caller, k, now)),
          limits: {
            maxActive: MAX_ACTIVE,
            maxLifetimeDays: MAX_LIFETIME_DAYS,
            overlapDays: OVERLAP_DAYS,
          },
          can: { manage: caller.official.can.manageSettings },
        };
      }),

    createApiKey: ({ idempotencyKey, ...input }) =>
      rt.write("createApiKey", idempotencyKey, (): CreatedApiKey => {
        const caller = manager(rt);
        const ops = opsOf(rt);
        const now = rt.now();
        const name = String(input.name ?? "")
          .trim()
          .replace(/\s+/g, " ");
        refuseAPerson("name", name);
        const details: ApiFieldError[] = [];
        if (name.length < NAME_MIN || name.length > NAME_MAX)
          details.push({ field: "name", message: "Use 3 to 60 characters." });
        const scopes = Array.isArray(input.scopes) ? [...new Set(input.scopes)] : [];
        if (!scopes.length || scopes.some((s) => !API_KEY_SCOPES.includes(s)))
          details.push({ field: "scopes", message: "Choose what the key may do." });
        let expiresAt: number | null = null;
        if (input.expiresAt !== undefined) {
          expiresAt = Date.parse(input.expiresAt);
          if (!Number.isFinite(expiresAt) || expiresAt <= now)
            details.push({ field: "expiresAt", message: "Choose a time after now." });
          else if (expiresAt > now + MAX_LIFETIME_DAYS * DAY_MS)
            details.push({ field: "expiresAt", message: "A key lasts a year at most." });
        }
        if (details.length) throw invalid(details);
        const active = ops.apiKeys.filter((k) => keyStateOf(k, now) === "active").length;
        if (active >= MAX_ACTIVE)
          throw refused("The authority has the most keys it may.", "too_many_keys");
        const secret = newSecret();
        const stored: StoredApiKey = {
          id: `key_${ops.apiKeys.length + 1}`,
          name,
          scopes: scopes as ApiKeyScope[],
          hash: sha256Hex(new TextEncoder().encode(secret)),
          prefix: prefixOf(secret),
          createdAt: now,
          createdBy: caller.official.key,
          expiresAt,
          revokedAt: null,
          revokedBy: null,
          lastUsedAt: null,
          rotatedFrom: null,
        };
        ops.apiKeys.push(stored);
        audit(caller, "created_api_key", { prefix: stored.prefix });
        return { key: view(caller, stored, now), secret };
      }),

    revokeApiKey: ({ id, idempotencyKey }) =>
      rt.write("revokeApiKey", idempotencyKey, (): ApiKey => {
        const caller = manager(rt);
        const now = rt.now();
        const key = opsOf(rt).apiKeys.find((k) => k.id === id);
        if (!key) throw new ApiError("not_found", "Not found.");
        if (key.revokedAt === null) {
          key.revokedAt = now;
          key.revokedBy = caller.official.key;
          audit(caller, "revoked_api_key", { prefix: key.prefix });
        }
        return view(caller, key, now);
      }),

    rotateApiKey: ({ id, idempotencyKey }) =>
      rt.write("rotateApiKey", idempotencyKey, (): CreatedApiKey => {
        const caller = manager(rt);
        const ops = opsOf(rt);
        const now = rt.now();
        const old = ops.apiKeys.find((k) => k.id === id);
        if (!old) throw new ApiError("not_found", "Not found.");
        if (keyStateOf(old, now) !== "active")
          throw refused("This key is no longer active.", "key_not_active");
        const secret = newSecret();
        const fresh: StoredApiKey = {
          id: `key_${ops.apiKeys.length + 1}`,
          name: old.name,
          scopes: [...old.scopes],
          hash: sha256Hex(new TextEncoder().encode(secret)),
          prefix: prefixOf(secret),
          createdAt: now,
          createdBy: caller.official.key,
          expiresAt: null,
          revokedAt: null,
          revokedBy: null,
          lastUsedAt: null,
          rotatedFrom: old.id,
        };
        // The old key runs for the overlap, so what uses it can be moved, and then ends by itself.
        const overlapEnd = now + OVERLAP_DAYS * DAY_MS;
        if (old.expiresAt === null || old.expiresAt > overlapEnd) old.expiresAt = overlapEnd;
        ops.apiKeys.push(fresh);
        audit(caller, "rotated_api_key", { prefix: old.prefix });
        return { key: view(caller, fresh, now), secret };
      }),
  };
}
