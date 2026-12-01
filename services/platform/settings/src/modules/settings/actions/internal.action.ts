import {
  fromPublicId,
  newPublicId,
  toPublicId,
  uuidv7,
  withGlobal,
  withTenant,
} from "@academorix/db";
import { checkValue, resolveKey } from "@academorix/settings";
import { api, APIError } from "encore.dev/api";

import type { AuthData } from "#lib/auth-data";
import { caller, tenantCaller } from "#lib/authz";
import { coded, guard } from "#lib/errors";
import { authAs } from "#lib/synthetic-auth";
import { publishChanged } from "../functions/audit-publish.function";
import { buildChain, buildMemberChains, parseSelector } from "../services/chain.service";
import { platformHistory } from "../services/history.service";
import { isOperator } from "../functions/operator.function";
import { isModulePrefix } from "../functions/module-prefix.function";
import { getOrm } from "../../../database/orm";
import { effectiveSet } from "../functions/read.function";
import { definitionOf, REGISTRY } from "../services/registry.service";
import { openSecret, sealSecret } from "../services/secrets.service";
import type { EffectiveSetWire } from "../functions/wire.function";
import { writeValue } from "../services/write.service";

/*
 * Internal endpoints (expose: false): callable only from other services of this app.
 */

/**
 * The Effective Set for a consuming service, for the request's own AuthData (tenant and user
 * never come from the body). `services/platform/service-kit/settings-client.ts` caches it per tenant.
 */
export const effectiveInternal = api(
  { expose: false, auth: true, method: "POST", path: "/internal/settings/effective" },
  async (req: { scope?: string }): Promise<EffectiveSetWire> =>
    guard(async () => effectiveSet(caller(), parseSelector(req.scope))),
);

/** Keys a sandbox may copy to its live academy: plain academy-scope values, never secrets or PII. */
export function copyableKeys(): string[] {
  return Object.values(REGISTRY)
    .filter(
      (d) =>
        d.sensitivity === "public" &&
        (d.scopes as readonly string[]).includes("tenant") &&
        !d.operatorOnly &&
        !d.writtenBy &&
        !d.distinctAcrossNodes &&
        !d.perTenantUser,
    )
    .map((d) => d.key);
}

/**
 * Copy the academy-scope values a SANDBOX stored onto the caller's (live) academy (row 20.28).
 * The target is the caller's own tenant (AuthData); the source tenant comes from tenancy, which
 * checks it is this academy's sandbox. Every value goes through the normal write path as the
 * caller, so permission, plan gate, locks and validation all apply; a key the caller can't set
 * is skipped, not forced. Public keys only: secrets, provider credentials and pii never move.
 * Idempotent: a value already equal on live is left alone, and each write carries a derived key.
 */
export const copyTenantValuesInternal = api(
  { expose: false, auth: true, method: "POST", path: "/internal/settings/copy-tenant-values" },
  async (req: {
    sourceTenantId: string;
    idempotencyKey: string;
  }): Promise<{ copied: string[]; skipped: string[] }> =>
    guard(async () => {
      const a = tenantCaller();
      if (req.sourceTenantId === a.tenantID)
        throw coded.invalidArgument(
          "settings_source_and_target_are_same_academy",
          "source and target are the same academy",
        );
      const sourceUuid = fromPublicId("tenant", req.sourceTenantId); // malformed: invalid_argument
      const list = `{${copyableKeys().join(",")}}`;
      const sql = `SELECT key, value FROM scope_values
          WHERE tenant_id = ?::uuid AND scope_kind = 'tenant' AND scope_ref = ''
            AND key = ANY(?::text[]) AND NOT cleared`;
      const orm = await getOrm();
      const source = await withTenant(orm, { tenantID: req.sourceTenantId }, (em) =>
        em.execute<{ key: string; value: unknown }[]>(sql, [sourceUuid, list]),
      );
      const target = await withTenant(orm, a, (em) =>
        em.execute<{ key: string; value: unknown }[]>(sql, [
          fromPublicId("tenant", a.tenantID),
          list,
        ]),
      );
      const have = new Map(target.map((r) => [r.key, JSON.stringify(r.value)]));
      const copied: string[] = [];
      const skipped: string[] = [];
      for (const r of source) {
        if (have.get(r.key) === JSON.stringify(r.value)) continue;
        try {
          await writeValue(a, {
            scope: "tenant",
            key: r.key,
            value: r.value,
            idempotencyKey: `${req.idempotencyKey}:${r.key}`,
            reset: false,
          });
          copied.push(r.key);
        } catch (e) {
          if (!(e instanceof APIError)) throw e;
          skipped.push(r.key);
        }
      }
      return { copied, skipped };
    }),
);

export interface UserValueWire {
  key: string;
  /** The caller's stored value, else the default. */
  value: unknown;
  /** A value is stored for the caller. */
  stored: boolean;
  updatedAt: string | null;
}

/**
 * The caller's own values of user-scope public keys (the user from AuthData, never the body),
 * for a module that edits them on its own page (identity's appearance preference). Cheaper
 * than the full Effective Set: one global-table read, no chain.
 */
export const userValuesInternal = api(
  { expose: false, auth: true, method: "POST", path: "/internal/settings/user-values" },
  async (req: { keys: string[] }): Promise<{ entries: UserValueWire[] }> =>
    guard(async () => {
      if (req.keys.length > 50)
        throw coded.invalidArgument(
          "settings_50_keys_per_call_at_most",
          "50 keys per call at most",
        );
      const defs = req.keys.map(definitionOf);
      for (const d of defs)
        if (d.sensitivity !== "public" || d.perTenantUser || !d.scopes.includes("user"))
          throw coded.invalidArgument(
            "settings_is_not_public_user_scope_setting",
            `${d.key} is not a public user-scope setting`,
          );
      const a = caller();
      const rows = await withGlobal(await getOrm(), (em) =>
        em.execute<{ key: string; value: unknown; updated_at: Date }[]>(
          `SELECT key, value, updated_at FROM user_values
            WHERE user_id = ?::uuid AND key = ANY(?::text[]) AND NOT cleared`,
          [fromPublicId("user", a.userID), `{${defs.map((d) => d.key).join(",")}}`],
        ),
      );
      return {
        entries: defs.map((d) => {
          const r = rows.find((x) => x.key === d.key);
          return {
            key: d.key,
            value: r ? r.value : d.default,
            stored: !!r,
            updatedAt: r ? new Date(r.updated_at).toISOString() : null,
          };
        }),
      };
    }),
);

/** At most this many members per `memberDigitsInternal` call (a bulk send asks in parts). */
const MEMBER_DIGITS_PER_CALL = 500;

/**
 * Several members' effective `appearance.digits` in the CALLER's academy, in one call (ACA-2242: a
 * bulk notice renders dates and amounts in each recipient's digits, and used to ask once per
 * recipient). The same answer as `effectiveInternal({ scope: "user" })` read as each member: their
 * own value, else the academy's (an academy lock wins), else the default. One public key only,
 * never another academy; at most 500 members (the rest are ignored); an unreadable member answers
 * Latin, like the single read.
 *
 * The members' chains come from one read of the academy's side and one of every member's own
 * values (`buildMemberChains`, ACA-2630 r8), not a whole chain per member. Should that read fail,
 * each member is read on their own as before, ten at a time.
 */
export const memberDigitsInternal = api(
  { expose: false, auth: true, method: "POST", path: "/internal/settings/member-digits" },
  async (req: {
    userIds: string[];
  }): Promise<{ members: { userId: string; digits: "latn" | "arab" }[] }> =>
    guard(async () => {
      const a = tenantCaller();
      const def = definitionOf("appearance.digits");
      const sel = parseSelector("user");
      const users = [...new Set(req.userIds)].slice(0, MEMBER_DIGITS_PER_CALL).filter((id) => {
        try {
          fromPublicId("user", id);
          return true;
        } catch {
          return false;
        }
      });
      // A member whose value can't be resolved answers Latin, like the single read.
      const digitsOf = (
        layers: Parameters<typeof resolveKey>[1],
        planHas: (gate: string) => boolean,
      ): "latn" | "arab" => {
        try {
          return resolveKey(def, layers, { planHas }).value === "arab" ? "arab" : "latn";
        } catch {
          return "latn";
        }
      };
      const chains = await buildMemberChains(a.tenantID, users).catch(() => null);
      if (chains)
        return {
          members: users.map((userId) => {
            const chain = chains.get(userId);
            return {
              userId,
              digits: chain ? digitsOf(chain.layers, chain.planHas) : ("latn" as const),
            };
          }),
        };
      const members: { userId: string; digits: "latn" | "arab" }[] = [];
      // The batch read failed: ten members at a time, each member's own chain, as before.
      for (let i = 0; i < users.length; i += 10)
        members.push(
          ...(await Promise.all(
            users.slice(i, i + 10).map(async (userId) => {
              try {
                const chain = await buildChain(
                  authAs({ tenantID: a.tenantID, userID: userId, name: "Notifications" }),
                  sel,
                );
                return { userId, digits: digitsOf(chain.layers, chain.planHas) };
              } catch {
                return { userId, digits: "latn" as const };
              }
            }),
          )),
        );
      return { members };
    }),
);

export interface MemberAnswersRequest {
  /** ten_… — named by the calling service from its caller's session, never a client. */
  tenantId: string;
  /** A public per-academy user key (`perTenantUser`), e.g. `marketing.website.showMe`. */
  key: string;
  /** usr_… — at most 50. */
  userIds: string[];
}

export interface MemberAnswerWire {
  userId: string;
  /** The member's own stored answer, or null when they never answered (the default applies). */
  value: unknown;
  /** When they last answered; null when never. */
  at: string | null;
}

/**
 * The only keys `memberAnswers` reads. It answers as the system for any member of an academy, so
 * the list is closed: a key joins it only when a service has to read other members' own answers
 * to it (the website reads each coach's "Show me on the academy website"; tenancy reads which
 * staff members acknowledged the staff photo notice line, ACA-683, before a family sees their
 * photo). Never a consent, privacy, medical or AI key.
 */
export const MEMBER_ANSWER_KEYS = [
  "marketing.website.showMe",
  "staff.photo.noticeAcknowledged",
] as const;

/** True when `memberAnswers` may read `key` (an exact match: no prefix, no case folding). */
export const memberAnswerKeyAllowed = (key: unknown): boolean =>
  typeof key === "string" && (MEMBER_ANSWER_KEYS as readonly string[]).includes(key);

/**
 * Several members' own answers to one public per-academy user key, with when they answered
 * (the Website editor's coach chips: "Shown", "Asked, waiting", "Said no"). Read as the system
 * for one academy: only stored values, never another academy's, never a pii or secret key, and
 * only the keys in `MEMBER_ANSWER_KEYS`.
 */
export const memberAnswers = api(
  { expose: false, method: "POST", path: "/internal/settings/member-answers" },
  async (req: MemberAnswersRequest): Promise<{ answers: MemberAnswerWire[] }> =>
    guard(async () => {
      if (!memberAnswerKeyAllowed(req.key))
        throw coded.invalidArgument(
          "settings_is_not_public_user_scope_setting",
          "That setting's answers are not readable this way",
        );
      if (req.userIds.length > 50)
        throw coded.invalidArgument(
          "settings_50_keys_per_call_at_most",
          "50 members per call at most",
        );
      const d = definitionOf(req.key);
      if (d.sensitivity !== "public" || !d.perTenantUser)
        throw coded.invalidArgument(
          "settings_is_not_public_user_scope_setting",
          `${d.key} is not a public user-scope setting`,
        );
      const users = [...new Set(req.userIds)].flatMap((id) => {
        try {
          return [{ id, uuid: fromPublicId("user", id) }];
        } catch {
          return [];
        }
      });
      if (!users.length) return { answers: [] };
      const rows = await withTenant(await getOrm(), { tenantID: req.tenantId }, (em) =>
        em.execute<{ scope_ref: string; value: unknown; updated_at: Date }[]>(
          `SELECT scope_ref, value, updated_at FROM scope_values
            WHERE tenant_id = ?::uuid AND scope_kind = 'user' AND key = ? AND NOT cleared
              AND scope_ref = ANY(?::text[])`,
          [fromPublicId("tenant", req.tenantId), d.key, `{${users.map((u) => u.uuid).join(",")}}`],
        ),
      );
      const byUser = new Map(rows.map((r) => [r.scope_ref, r]));
      return {
        answers: users.map((u) => {
          const r = byUser.get(u.uuid);
          return {
            userId: u.id,
            value: r ? r.value : null,
            at: r ? new Date(r.updated_at).toISOString() : null,
          };
        }),
      };
    }),
);

export interface TenantValuesRequest {
  /** ten_… — at most 50 per call. */
  tenantIds: string[];
  /** Public keys only (never pii or secret). */
  keys: string[];
}

export interface TenantValuesResponse {
  tenants: { tenantId: string; values: Record<string, unknown> }[];
}

/**
 * The academy-scope Effective Values of public keys for several academies, for work that runs
 * outside a member's request: identity applying each academy's security policy to a person who
 * belongs to several, and system jobs (crons) of the module that declared the key. The tenant
 * ids come from the calling service (its own memberships or tenant rows), never from a client;
 * pii and secret keys are refused here.
 */
export const tenantValues = api(
  { expose: false, method: "POST", path: "/internal/settings/tenant-values" },
  async (req: TenantValuesRequest): Promise<TenantValuesResponse> =>
    guard(async () => {
      if (req.tenantIds.length > 50)
        throw coded.invalidArgument(
          "settings_50_academies_per_call_at_most",
          "50 academies per call at most",
        );
      const defs = req.keys.map(definitionOf);
      for (const d of defs)
        if (d.sensitivity !== "public")
          throw coded.invalidArgument(
            "settings_is_not_public_setting",
            `${d.key} is not a public setting`,
          );
      const tenants: TenantValuesResponse["tenants"] = [];
      for (const tenantId of new Set(req.tenantIds)) {
        // Server-built reader for one academy's tenant scope: no grants, no user values.
        const set = await effectiveSet(systemReader(tenantId), { scope: "tenant" });
        const byKey = new Map(set.entries.map((e) => [e.key, e.value]));
        tenants.push({
          tenantId,
          values: Object.fromEntries(defs.map((d) => [d.key, byKey.get(d.key) ?? d.default])),
        });
      }
      return { tenants };
    }),
);

/**
 * The platform-scope values of public keys (the stored platform value, else the default), for
 * work that has no academy behind it: identity's authHandler reading the operator session
 * policy. System-only; pii and secret keys are refused, and a key that has no platform scope is
 * `invalid_argument`.
 */
export const platformValues = api(
  { expose: false, method: "POST", path: "/internal/settings/platform-values" },
  async (req: { keys: string[] }): Promise<{ values: Record<string, unknown> }> =>
    guard(async () => {
      const defs = req.keys.map(definitionOf);
      for (const d of defs)
        if (d.sensitivity !== "public" || !(d.scopes as readonly string[]).includes("platform"))
          throw coded.invalidArgument(
            "settings_is_not_public_setting",
            `${d.key} is not a public platform setting`,
          );
      const rows = await withGlobal(await getOrm(), (em) =>
        em.execute<{ key: string; value: unknown }[]>(
          `SELECT key, value FROM platform_values WHERE key = ANY(?::text[]) AND NOT cleared`,
          [`{${defs.map((d) => d.key).join(",")}}`],
        ),
      );
      const stored = new Map(rows.map((r) => [r.key, r.value]));
      return {
        values: Object.fromEntries(
          defs.map((d) => [d.key, stored.has(d.key) ? stored.get(d.key) : d.default]),
        ),
      };
    }),
);

/**
 * The platform layer's change history across keys, for the operator's Change history (support
 * composes it with config's and its own trail). The caller's AuthData must carry operator
 * authority; values are the masked ones the history stores.
 */
export const platformHistoryInternal = api(
  { expose: false, auth: true, method: "POST", path: "/internal/settings/platform-history" },
  async (req: {
    key?: string;
    actorId?: string;
    limit?: number;
  }): Promise<{ entries: PlatformHistoryWire[] }> =>
    guard(async () => {
      if (!isOperator(caller()))
        throw coded.permissionDenied(
          "settings_platform_settings_are_for_operators",
          "platform settings are for operators",
        );
      const rows = await platformHistory({
        key: req.key ?? null,
        actor: req.actorId ?? null,
        limit: req.limit ?? 200,
      });
      const text = (v: unknown) => (v === null || v === undefined ? null : JSON.stringify(v));
      return {
        entries: rows.map((r) => ({
          key: r.key,
          before: text(r.before),
          after: text(r.after),
          version: r.version,
          actorId: r.actor,
          at: r.at,
          reason: r.reason,
        })),
      };
    }),
);

export interface PlatformHistoryWire {
  key: string;
  /** JSON text of the masked value before / after (null = none / reset). */
  before: string | null;
  after: string | null;
  version: number;
  actorId: string;
  at: string;
  reason: string | null;
}

const SYSTEM_READER = "00000000-0000-7000-8000-000000000000";

/**
 * NOT a person: a synthetic caller (fixed all-zero user id, no grants, no session) built only
 * to run the academy-scope read for `tenantValues`. `method: "bearer"` is there because
 * AuthData has no system method; it never leaves this function — never pass it to audit,
 * authz or any client call, and never treat SYSTEM_READER as a real user.
 */
function systemReader(tenantId: string): AuthData {
  fromPublicId("tenant", tenantId); // a malformed id answers invalid_argument
  return {
    userID: toPublicId("user", SYSTEM_READER),
    displayName: "system",
    personID: null,
    method: "bearer",
    sessionID: null,
    tenantID: tenantId,
    activeScopePath: null,
    grants: [],
    grantedPaths: [],
    permissions: [],
    grantsVersion: 0,
  };
}

interface ReadSecretRequest {
  /** The calling service — must be the module that declared the key. */
  caller: string;
  key: string;
}

/**
 * A secret's plaintext for the caller's academy, to the module that declared the key only
 * (e.g. notifications reading a provider credential). Never exposed; never logged; `sensitive`
 * keeps the response out of traces.
 */
export const readSecret = api(
  {
    expose: false,
    auth: true,
    method: "POST",
    path: "/internal/settings/read-secret",
    sensitive: true,
  },
  async (req: ReadSecretRequest): Promise<{ value: string | null }> =>
    guard(async () => plaintextOf(tenantCaller().tenantID, ownSecret(req))),
);

/** The secret key `req.key`, refused unless `req.caller` is the module that declared it. */
function ownSecret(req: ReadSecretRequest) {
  const def = definitionOf(req.key);
  if (def.sensitivity !== "secret")
    throw coded.invalidArgument("settings_is_not_secret", `${req.key} is not a secret`);
  if (def.module !== req.caller)
    throw coded.permissionDenied(
      "settings_is_readable_by_only",
      `${req.key} is readable by ${def.module} only`,
    );
  return def;
}

async function plaintextOf(tenantId: string, def: { key: string }) {
  return withTenant(await getOrm(), { tenantID: tenantId }, async (em) => {
    const [row] = await em.execute<{ ciphertext: string | null }[]>(
      `SELECT ciphertext FROM secret_values WHERE tenant_id = ?::uuid AND key = ?`,
      [fromPublicId("tenant", tenantId), def.key],
    );
    if (!row?.ciphertext) return { value: null };
    return { value: await openSecret(em, tenantId, def.key, row.ciphertext) };
  });
}

/*
 * The same secrets for the declaring module's system paths with no member behind the call (a
 * delivery worker, a provider webhook, a scheduled send): the tenant is the job's own (its
 * stored row), never client input — the same rule as `tenantValuesInternal` below.
 */
interface ModuleSecretRequest extends ReadSecretRequest {
  /** ten_… */
  tenantId: string;
}

/** A secret's plaintext for a system path of the declaring module (null = not set). */
export const moduleSecret = api(
  { expose: false, method: "POST", path: "/internal/settings/module-secret", sensitive: true },
  async (req: ModuleSecretRequest): Promise<{ value: string | null }> =>
    guard(async () => plaintextOf(req.tenantId, ownSecret(req))),
);

export interface SecretStatusWire {
  set: boolean;
  setAt: string | null;
  /** usr_… of the member who set it; null when unknown or set by a system move. */
  setBy: string | null;
}

/** "Set on <date> by <name>" of a secret, never its value (the module's own admin view). */
export const moduleSecretStatus = api(
  { expose: false, method: "POST", path: "/internal/settings/module-secret-status" },
  async (req: ModuleSecretRequest): Promise<SecretStatusWire> =>
    guard(async () => {
      const def = ownSecret(req);
      return withTenant(await getOrm(), { tenantID: req.tenantId }, async (em) => {
        const [row] = await em.execute<{ set_at: Date; set_by: string }[]>(
          `SELECT set_at, set_by FROM secret_values
            WHERE tenant_id = ?::uuid AND key = ? AND ciphertext IS NOT NULL`,
          [fromPublicId("tenant", req.tenantId), def.key],
        );
        return row
          ? {
              set: true,
              setAt: new Date(row.set_at).toISOString(),
              setBy: row.set_by.startsWith("usr_") ? row.set_by : null,
            }
          : { set: false, setAt: null, setBy: null };
      });
    }),
);

interface ImportSecretRequest extends ModuleSecretRequest {
  /** The plaintext, opened by the module from its former store. */
  value: string;
  /** When and by whom the former store says it was set (usr_… or `system:<move>`). */
  setAt: string;
  setBy: string;
}

/**
 * Move a secret from its module's former store (notifications' `provider_credentials`) into
 * Setting Values. Never overwrites: a value already stored here is newer, so the call is a
 * no-op answering `moved: false` — two racing moves write once.
 */
export const importModuleSecret = api(
  {
    expose: false,
    method: "POST",
    path: "/internal/settings/import-module-secret",
    sensitive: true,
  },
  async (req: ImportSecretRequest): Promise<{ moved: boolean }> =>
    guard(async () => {
      const def = ownSecret(req);
      if (!req.value.trim() || req.value.length > 8192)
        throw coded.invalidArgument(
          "settings_needs_non_empty_value",
          `${def.key} needs a non-empty value`,
        );
      return withTenant(await getOrm(), { tenantID: req.tenantId }, async (em) => {
        const ciphertext = await sealSecret(em, req.tenantId, def.key, req.value);
        const rows = await em.execute<{ seq: string }[]>(
          `INSERT INTO secret_values (tenant_id, key, ciphertext, seq, set_by, set_at)
           VALUES (?::uuid, ?, ?, nextval('settings_seq'), ?, ?::timestamptz)
           ON CONFLICT (tenant_id, key) DO NOTHING RETURNING seq`,
          [fromPublicId("tenant", req.tenantId), def.key, ciphertext, req.setBy, req.setAt],
        );
        return { moved: rows.length > 0 };
      });
    }),
);

/*
 * The tenant-scope values of one module's keys for a tenant with no member behind the call (a
 * delivery worker, a scheduled send): the academy's stored value, else the platform's, else the
 * default. System-only, like the moves below — the tenant is the job's own, never request input.
 * Plan gates and node / user scopes are not resolved here (there is no member and no chain).
 */
export interface TenantValueWire {
  key: string;
  value: unknown;
  /** Version of the academy's stored row (0 = none). */
  rowVersion: number;
  updatedBy: string | null;
  updatedAt: string | null;
}

export const tenantValuesInternal = api(
  { expose: false, method: "POST", path: "/internal/settings/tenant-module-values" },
  async (req: { tenantId: string; prefix: string }): Promise<{ entries: TenantValueWire[] }> =>
    guard(async () => {
      if (!isModulePrefix(req.prefix))
        throw coded.invalidArgument(
          "settings_prefix_must_be_module_prefix_such",
          "prefix must be a module prefix such as `marketing.`",
        );
      const defs = Object.values(REGISTRY).filter((d) => d.key.startsWith(req.prefix));
      const keys = `{${defs.map((d) => d.key).join(",")}}`;
      const orm = await getOrm();
      const platform = await withGlobal(orm, (em) =>
        em.execute<{ key: string; value: unknown }[]>(
          `SELECT key, value FROM platform_values WHERE key = ANY(?::text[]) AND NOT cleared`,
          [keys],
        ),
      );
      const tenant = await withTenant(orm, { tenantID: req.tenantId }, (em) =>
        em.execute<
          {
            key: string;
            value: unknown;
            version: number;
            updated_by: string | null;
            updated_at: Date;
          }[]
        >(
          `SELECT key, value, version, updated_by, updated_at FROM scope_values
            WHERE tenant_id = ?::uuid AND scope_kind = 'tenant' AND scope_ref = ''
              AND key = ANY(?::text[]) AND NOT cleared`,
          [fromPublicId("tenant", req.tenantId), keys],
        ),
      );
      return {
        entries: defs.map((d) => {
          const t = tenant.find((r) => r.key === d.key);
          const p = platform.find((r) => r.key === d.key);
          return {
            key: d.key,
            value: t ? t.value : p ? p.value : d.default,
            rowVersion: t?.version ?? 0,
            updatedBy: t?.updated_by ?? null,
            updatedAt: t ? new Date(t.updated_at).toISOString() : null,
          };
        }),
      };
    }),
);

/*
 * Moves into Setting Values: spec 042's transitional override tables
 * (`flag_overrides_global | _tenant | _user`, the platform status / release policy rows) and
 * marketing's former `marketing_settings` rows (marketing/settings.ts moves an academy's row on
 * first read, then writes through here as the member who saved). `compareLegacy` proves
 * equality per academy per key (spec 049 criterion 9.3). System-only: the tenant arrives in the
 * row because this runs outside any request, the same way tenancy's internal provisioning does.
 */

export interface LegacyOverrideRow {
  /** 042's layer names. */
  layer: "global" | "tenant" | "node" | "user";
  /** ten_… (tenant and node layers). */
  tenantId?: string;
  /** scp_… (node layer): the branch, team … the value is stored at. */
  nodeId?: string;
  /** usr_… (user layer). */
  userId?: string;
  /** The Setting Key (`modules.<key>`, `platform.status`, `marketing.quietHours`, …). */
  key: string;
  /** JSON value of the key's type (null = clear). */
  value: unknown;
}

function legacyKey(row: LegacyOverrideRow) {
  const def = definitionOf(row.key);
  const scope = row.layer === "global" ? "platform" : row.layer;
  if (row.layer === "node" && !row.nodeId)
    throw coded.invalidArgument("settings_node_rows_need_nodeid", "node rows need nodeId");
  if (!(def.scopes as readonly string[]).includes(scope))
    throw coded.invalidArgument(
      "settings_cannot_be_set_at_scope",
      `${row.key} cannot be set at the ${scope} scope`,
    );
  if (row.value !== null) {
    const why = checkValue(def, row.value);
    if (why) throw coded.invalidArgument("settings_invalid_argument", `${row.key} ${why}`);
  }
  return { def, scope };
}

/** Copy 042 override rows into Setting Values (idempotent: an equal value is left alone). */
export const importLegacyOverrides = api(
  { expose: false, method: "POST", path: "/internal/settings/import-042" },
  async (req: {
    rows: LegacyOverrideRow[];
    /** Recorded as the writer (`usr_…` or `system:<move>`); default `system:042-import`. */
    actor?: string;
  }): Promise<{ written: number; unchanged: number }> =>
    guard(async () => {
      if (req.rows.length > 1000)
        throw coded.invalidArgument(
          "settings_1000_rows_per_batch_at_most",
          "1000 rows per batch at most",
        );
      for (const r of req.rows) legacyKey(r);
      const orm = await getOrm();
      let written = 0;
      let unchanged = 0;
      for (const row of req.rows) {
        const { scope } = legacyKey(row);
        const value = row.value === null ? null : JSON.stringify(row.value);
        const actor = req.actor ?? "system:042-import";
        let seq: number | null = null;
        if (scope === "platform" || scope === "user") {
          seq = await withGlobal(orm, async (em) => {
            const table = scope === "platform" ? "platform_values" : "user_values";
            const where = scope === "platform" ? "key = ?" : "user_id = ?::uuid AND key = ?";
            const args =
              scope === "platform" ? [row.key] : [fromPublicId("user", row.userId ?? ""), row.key];
            const [cur] = await em.execute<{ value: unknown; cleared: boolean; version: number }[]>(
              `SELECT value, cleared, version FROM ${table} WHERE ${where} FOR UPDATE`,
              args,
            );
            if (cur && !cur.cleared && JSON.stringify(cur.value) === value) return null;
            if (!cur && value === null) return null;
            const version = (cur?.version ?? 0) + 1;
            const [out] =
              scope === "platform"
                ? await em.execute<{ seq: string }[]>(
                    `INSERT INTO platform_values (key, value, cleared, enforced, version, seq, updated_by, updated_at)
                     VALUES (?, ?::jsonb, ?, false, ?, nextval('settings_seq'), ?, now())
                     ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, cleared = EXCLUDED.cleared,
                       version = EXCLUDED.version, seq = EXCLUDED.seq, updated_by = EXCLUDED.updated_by,
                       updated_at = EXCLUDED.updated_at RETURNING seq`,
                    [row.key, value, value === null, version, actor],
                  )
                : await em.execute<{ seq: string }[]>(
                    `INSERT INTO user_values (user_id, key, value, cleared, version, seq, updated_at)
                     VALUES (?::uuid, ?, ?::jsonb, ?, ?, nextval('settings_seq'), now())
                     ON CONFLICT (user_id, key) DO UPDATE SET value = EXCLUDED.value, cleared = EXCLUDED.cleared,
                       version = EXCLUDED.version, seq = EXCLUDED.seq, updated_at = EXCLUDED.updated_at
                     RETURNING seq`,
                    [args[0], row.key, value, value === null, version],
                  );
            await em.execute(
              `INSERT INTO global_history (id, layer, ref, key, before, after, version, actor, at)
               VALUES (?::uuid, ?, ?, ?, ?::jsonb, ?::jsonb, ?, ?, now())`,
              [
                uuidv7(),
                scope,
                scope === "platform" ? "" : args[0],
                row.key,
                cur && !cur.cleared ? JSON.stringify(cur.value) : null,
                value,
                version,
                actor,
              ],
            );
            return Number(out!.seq);
          });
        } else {
          if (!row.tenantId)
            throw coded.invalidArgument(
              "settings_tenant_rows_need_tenantid",
              "tenant rows need tenantId",
            );
          const tenantUuid = fromPublicId("tenant", row.tenantId);
          const kind = scope === "node" ? "node" : "tenant";
          const ref = scope === "node" ? fromPublicId("scope", row.nodeId ?? "") : "";
          seq = await withTenant(orm, { tenantID: row.tenantId }, async (em) => {
            const [cur] = await em.execute<{ value: unknown; cleared: boolean; version: number }[]>(
              `SELECT value, cleared, version FROM scope_values
               WHERE tenant_id = ?::uuid AND scope_kind = ? AND scope_ref = ? AND key = ?
               FOR UPDATE`,
              [tenantUuid, kind, ref, row.key],
            );
            if (cur && !cur.cleared && JSON.stringify(cur.value) === value) return null;
            if (!cur && value === null) return null;
            const version = (cur?.version ?? 0) + 1;
            const [out] = await em.execute<{ seq: string }[]>(
              `INSERT INTO scope_values (tenant_id, scope_kind, scope_ref, key, value, cleared, enforced,
                 version, seq, updated_by, updated_at)
               VALUES (?::uuid, ?, ?, ?, ?::jsonb, ?, false, ?, nextval('settings_seq'), ?,
                 now())
               ON CONFLICT (tenant_id, scope_kind, scope_ref, key) DO UPDATE SET value = EXCLUDED.value,
                 cleared = EXCLUDED.cleared, version = EXCLUDED.version, seq = EXCLUDED.seq,
                 updated_by = EXCLUDED.updated_by, updated_at = EXCLUDED.updated_at
               RETURNING seq`,
              [tenantUuid, kind, ref, row.key, value, value === null, version, actor],
            );
            await em.execute(
              `INSERT INTO value_history (id, tenant_id, scope_kind, scope_ref, key, before, after, version, actor, at)
               VALUES (?::uuid, ?::uuid, ?, ?, ?, ?::jsonb, ?::jsonb, ?, ?, now())`,
              [
                uuidv7(),
                tenantUuid,
                kind,
                ref,
                row.key,
                cur && !cur.cleared ? JSON.stringify(cur.value) : null,
                value,
                version,
                actor,
              ],
            );
            return Number(out!.seq);
          });
        }
        if (seq === null) {
          unchanged++;
          continue;
        }
        written++;
        await publishChanged({
          version: 1,
          dedupeKey: newPublicId("event"),
          tenantId: scope === "tenant" || scope === "node" ? row.tenantId! : null,
          scope: scope as "platform" | "tenant" | "node" | "user",
          ref:
            scope === "user"
              ? (row.userId ?? null)
              : scope === "node"
                ? (row.nodeId ?? null)
                : null,
          key: row.key,
          seq,
          occurredAt: new Date().toISOString(),
        });
      }
      return { written, unchanged };
    }),
);

/** Rows whose stored Setting Value differs from the legacy value (empty = the move is exact). */
export const compareLegacyOverrides = api(
  { expose: false, method: "POST", path: "/internal/settings/compare-042" },
  async (req: { rows: LegacyOverrideRow[] }): Promise<{ mismatches: LegacyOverrideRow[] }> =>
    guard(async () => {
      const orm = await getOrm();
      const mismatches: LegacyOverrideRow[] = [];
      for (const row of req.rows.slice(0, 1000)) {
        const { scope } = legacyKey(row);
        const want = row.value === null ? null : JSON.stringify(row.value);
        const read = async (): Promise<unknown> => {
          if (scope === "platform")
            return withGlobal(orm, (em) =>
              em.execute<{ value: unknown; cleared: boolean }[]>(
                `SELECT value, cleared FROM platform_values WHERE key = ?`,
                [row.key],
              ),
            );
          if (scope === "user")
            return withGlobal(orm, (em) =>
              em.execute<{ value: unknown; cleared: boolean }[]>(
                `SELECT value, cleared FROM user_values WHERE user_id = ?::uuid AND key = ?`,
                [fromPublicId("user", row.userId ?? ""), row.key],
              ),
            );
          if (!row.tenantId)
            throw coded.invalidArgument(
              "settings_tenant_rows_need_tenantid",
              "tenant rows need tenantId",
            );
          const tenantUuid = fromPublicId("tenant", row.tenantId);
          const kind = scope === "node" ? "node" : "tenant";
          const ref = scope === "node" ? fromPublicId("scope", row.nodeId ?? "") : "";
          return withTenant(orm, { tenantID: row.tenantId }, (em) =>
            em.execute<{ value: unknown; cleared: boolean }[]>(
              `SELECT value, cleared FROM scope_values
               WHERE tenant_id = ?::uuid AND scope_kind = ? AND scope_ref = ? AND key = ?`,
              [tenantUuid, kind, ref, row.key],
            ),
          );
        };
        const [cur] = (await read()) as { value: unknown; cleared: boolean }[];
        const have = cur && !cur.cleared ? JSON.stringify(cur.value) : null;
        if (have !== want) mismatches.push(row);
      }
      return { mismatches };
    }),
);

/**
 * The member's own stored user-scope values (spec 057 V.30, the account data export): every key
 * they set, except `secret` keys (never exported). Called by identity's export job only, for the
 * member's own request; the user comes from that job, never a client.
 */
export const userExportInternal = api(
  { expose: false, method: "POST", path: "/internal/settings/user-export" },
  async (req: {
    userId: string;
  }): Promise<{ entries: { key: string; value: unknown; updatedAt: string }[] }> =>
    guard(async () => {
      const rows = await withGlobal(await getOrm(), (em) =>
        em.execute<{ key: string; value: unknown; updated_at: Date }[]>(
          `SELECT key, value, updated_at FROM user_values
            WHERE user_id = ?::uuid AND NOT cleared ORDER BY key`,
          [fromPublicId("user", req.userId)],
        ),
      );
      return {
        entries: rows
          .filter((r) => REGISTRY[r.key] && REGISTRY[r.key]!.sensitivity !== "secret")
          .map((r) => ({
            key: r.key,
            value: r.value,
            updatedAt: new Date(r.updated_at).toISOString(),
          })),
      };
    }),
);
