/**
 * config's flag store: the layered overrides (global, tenant, user), attestations, release policy
 * and platform status, and what one read saw of the global and academy layers (`SeenGlobal`).
 */
import {
  attestedOverrides,
  CONFIG_PLATFORMS,
  FLAG_CATALOGUE,
  layerFlags,
  legacyKeyOf,
  moveLegacyOverrides,
  needsAttestationRecords,
  permissiveRelease,
  withFailClosedCarvesOff,
  type AttestationRecord,
  type AppEnv,
  type ConfigPlatform,
  type EffectiveFlags,
  type FlagLayer,
  type PlatformStatus,
  type ReleasePolicy,
} from "@academorix/api";
import { fromPublicId, withGlobal, withTenant } from "@academorix/db";
import type { EntityManager } from "@mikro-orm/postgresql";
import { warn } from "encore.dev/log";

import { envConfig, type EnvName } from "#lib/env-config";
import { assertFakesAllowed } from "#lib/provider-mode";
import { withResidencyRule } from "#lib/residency-interim";
import {
  LATEST_ATTESTATIONS_SQL,
  latestAttestationsParams,
  withoutAttestationFlags,
} from "../../config/functions/attestation-read";
import { getOrm } from "../../../database/orm";

/*
 * The override store (global / tenant / user), release policy and platform status. The tenant
 * layer is tenant-owned (RLS ENABLE + FORCE) and read only inside `withTenant` with the tenant
 * from AuthData (or, for an operator write, the academy the operator names). Global tables are
 * read through `withGlobal`. An absent row is the built-in default; nothing is ever seeded.
 */

/**
 * The catalogue's environment for an environment configuration name (pure). `envConfig()` picks
 * the name by Encore environment type as well as name (`selectEnvName`): `production` and
 * `production-aws` (type production) → production; `staging`, `staging-aws` and previews → staging;
 * local and `encore test` → development.
 */
export function flagEnvFor(name: EnvName): AppEnv {
  return name === "production" ? "production" : name === "staging" ? "staging" : "development";
}

let flagEnvOverride: AppEnv | null = null;

/**
 * Test seam (`encore test` and previews only): read the catalogue as this environment would, so
 * a test can prove a production default (e.g. `ai.engine` off) end to end. `null` restores it.
 */
export function flagEnvForTest(env: AppEnv | null): void {
  if (env) assertFakesAllowed("flagEnvForTest");
  flagEnvOverride = env;
}

/** The catalogue's environment for this Encore environment (local / test → development). */
export function flagEnv(): AppEnv {
  return flagEnvOverride ?? flagEnvFor(envConfig().name);
}

type Overrides = Record<string, unknown>;
const toMap = (rows: { key: string; value: unknown }[]): Overrides =>
  Object.fromEntries(rows.map((r) => [r.key, r.value]));

/** The old-key values already logged as not carried over (once per process, not per read). */
const loggedDrops = new Set<string>();

/**
 * The global layer with the renamed keys moved (`LEGACY_FLAG_MOVES` in @academorix/api, ACA-2616:
 * `ai.bedrock.model` → `ai.model.main`, `ai.bedrock.smallModel` → `ai.model.fast`): a value stored
 * under an old key reads as the new key's until the new key is written. A stored value the new
 * flag refuses is not carried (the new key keeps its default) and is logged once: the keys and the
 * value (a model id), never a person.
 */
export function movedGlobal(raw: Overrides): Overrides {
  const moved = moveLegacyOverrides(raw);
  for (const d of moved.dropped) {
    const id = `${d.from}=${JSON.stringify(d.value)}`;
    if (loggedDrops.has(id)) continue;
    loggedDrops.add(id);
    warn(
      "config: a renamed flag's stored value is not allowed under its new key; the default applies",
      {
        from: d.from,
        to: d.to,
        value: typeof d.value === "string" ? d.value.slice(0, 120) : typeof d.value,
      },
    );
  }
  return moved.overrides;
}

export async function globalOverrides(): Promise<Overrides> {
  return withGlobal(await getOrm(), async (em) =>
    movedGlobal(toMap(await em.execute(`SELECT key, value FROM flag_overrides_global`))),
  );
}

export async function tenantOverrides(tenantID: string): Promise<Overrides> {
  return withTenant(await getOrm(), { tenantID }, async (em) =>
    toMap(
      await em.execute(`SELECT key, value FROM flag_overrides_tenant WHERE tenant_id = ?::uuid`, [
        fromPublicId("tenant", tenantID),
      ]),
    ),
  );
}

export async function userOverrides(userID: string): Promise<Overrides> {
  return withGlobal(await getOrm(), async (em) =>
    toMap(
      await em.execute(`SELECT key, value FROM flag_overrides_user WHERE user_id = ?`, [
        fromPublicId("user", userID),
      ]),
    ),
  );
}

let unreachableForTest = false;

/**
 * Test seam (`encore test` and previews only): every flag-store read fails, as an unreachable
 * config database would, so a test can prove a caller fails closed on `source: "defaults"`.
 */
export function flagStoreUnreachableForTest(on: boolean): void {
  if (on) assertFakesAllowed("flagStoreUnreachableForTest");
  unreachableForTest = on;
}

let carveGuardLifted = false;

/**
 * Test seam (`encore test` and previews only): lift the carve rule (ACA-3161) so a carve's own
 * tests can switch its flag on and off again. Every other environment keeps it: a carve flag with
 * no copy-back reads off and its writes are refused (`withFailClosedCarvesOff`, `carveWriteRefusal`
 * in @academorix/api).
 */
export function liftCarveGuardForTest(on: boolean): void {
  if (on) assertFakesAllowed("liftCarveGuardForTest");
  carveGuardLifted = on;
}

/** Whether the carve rule applies (always, but inside a test that lifted it). */
export const carveGuardActive = (): boolean => !carveGuardLifted;

/** The fail-closed carve keys already logged as read off (once per process, not per read). */
const loggedCarves = new Set<string>();

/**
 * Effective flags with every carve flag that has no copy-back read OFF (ACA-3161, CTO 2 Dec): a
 * default or override that says on is not served, and one warning per key names the key only.
 */
export function failClosedCarves(values: EffectiveFlags["values"]): EffectiveFlags["values"] {
  if (!carveGuardActive()) return values;
  const r = withFailClosedCarvesOff(values);
  for (const key of r.forced) {
    if (loggedCarves.has(key)) continue;
    loggedCarves.add(key);
    warn("config: a carve flag without a copy-back is on in a default or override; it reads off", {
      key,
    });
  }
  return r.values;
}

/**
 * Whether a carve flag was ever stored on: an override history row that set it on (any layer), or
 * a stored global value that is on (a row written without history). Global tables, read through
 * withGlobal. Used only by the carve rule's OFF refusal (ACA-3161).
 */
export async function carveEverOn(key: string): Promise<boolean> {
  return withGlobal(await getOrm(), async (em) => {
    const rows = await em.execute<{ was_on: boolean }[]>(
      `SELECT (EXISTS (SELECT 1 FROM override_history WHERE key = ? AND after = 'true'::jsonb)
         OR EXISTS (SELECT 1 FROM flag_overrides_global WHERE key = ? AND value = 'true'::jsonb))
         AS was_on`,
      [key, key],
    );
    return rows[0]?.was_on === true;
  });
}

/**
 * What a read saw of the global layer as stored: `null` until (unless) it read the store. `tenant`
 * is the academy layer it read (left out when the read named no academy), so moduleFlag can say
 * whether the academy itself stores an OFF (ACA-2889 follow-up: messaging's automatic reply).
 */
export interface SeenGlobal {
  global: Readonly<Overrides> | null;
  tenant?: Readonly<Overrides> | null;
}

/**
 * Effective flags for a caller (or for nobody: the bootstrap's global flags). When the store
 * cannot be read the answer is the catalogue default with `source: "defaults"` (Requirement 9.2).
 * `seen`, when given, gets the global layer as read (moduleFlag answers a module's kill switch
 * from it, services/platform/service-kit/flag-answer.ts) and the academy layer (moduleFlag's `academyOff`); it is
 * meaningful only with `source: "store"`.
 */
export async function effectiveFlags(
  who: { tenantID: string | null; userID: string | null } | null,
  seen?: SeenGlobal,
): Promise<EffectiveFlags> {
  const env = flagEnv();
  try {
    if (unreachableForTest) throw new Error("flag store unreachable (test seam)");
    const [stored, tenant, user] = await Promise.all([
      globalOverrides(),
      who?.tenantID ? tenantOverrides(who.tenantID) : Promise.resolve({}),
      who?.userID ? userOverrides(who.userID) : Promise.resolve({}),
    ]);
    if (seen) {
      seen.global = stored;
      seen.tenant = tenant;
    }
    // ACA-2587: an attestation flag reads on only while a record holds it at the version in
    // force. The records are read only when one of those flags is switched on (rare).
    const global = needsAttestationRecords(stored) ? await attestedGlobal(stored) : stored;
    return {
      source: "store",
      // ACA-3137: `residency.interimEu` is on while the host runs in an interim place, whatever the store says.
      values: withResidencyRule(
        failClosedCarves(layerFlags(FLAG_CATALOGUE, env, { global, tenant, user })),
      ),
    };
  } catch (e) {
    warn("config: flag store unreachable, serving catalogue defaults", {
      error: e instanceof Error ? e.name : "unknown",
    });
    return {
      source: "defaults",
      values: withResidencyRule(failClosedCarves(layerFlags(FLAG_CATALOGUE, env))),
    };
  }
}

/**
 * The global layer with each switched-on attestation flag checked against its newest record. A
 * ledger that can't be read never takes the other flags with it (ACA-2630, 22d round 4b): the
 * store's answer stands with every attestation flag at its catalogue default (off), and one warn
 * line names the error's class only.
 */
async function attestedGlobal(stored: Overrides): Promise<Overrides> {
  try {
    return attestedOverrides(stored, await latestAttestations());
  } catch (e) {
    warn("config: attestation records unreadable, attestation flags read off", {
      error: e instanceof Error ? e.name : "unknown",
    });
    return withoutAttestationFlags(stored);
  }
}

// --- attestations (ACA-2587; migration 6) ---------------------------------------------------

/** The newest attestation row of one key, with who and when. */
export interface AttestationRow extends AttestationRecord {
  id: string;
  key: string;
  /** The operator, a uuid. */
  actor: string;
  at: string;
}

const asState = (v: string): AttestationRecord["state"] =>
  v === "attested" ? "attested" : "withdrawn";

/** The newest row of every attestation key that has one. Global table, read through withGlobal. */
export async function latestAttestationRows(): Promise<AttestationRow[]> {
  const rows = await withGlobal(await getOrm(), (em) =>
    em.execute<
      {
        id: string;
        key: string;
        state: string;
        version: string;
        actor: string;
        at: Date | string;
      }[]
    >(
      // One array literal, never a JavaScript array: em.execute writes an array parameter into the
      // SQL as a comma list ('a', 'b') and Postgres answers 42601 (./attestation-read.ts).
      LATEST_ATTESTATIONS_SQL,
      latestAttestationsParams(),
    ),
  );
  return rows.map((r) => ({
    id: r.id,
    key: r.key,
    state: asState(r.state),
    version: r.version,
    actor: r.actor,
    at: new Date(r.at).toISOString(),
  }));
}

/** The newest record per key, as the flag layering reads it. */
export async function latestAttestations(): Promise<Record<string, AttestationRecord>> {
  return Object.fromEntries(
    (await latestAttestationRows()).map((r) => [r.key, { state: r.state, version: r.version }]),
  );
}

/**
 * Append one attestation row inside the override write's transaction (`em`): who, when, which
 * version, and the override_history row it belongs to. Never updates: the table is append-only.
 */
export async function writeAttestation(
  em: EntityManager,
  w: {
    id: string;
    key: string;
    state: AttestationRecord["state"];
    version: string;
    historyId: string;
    actorUuid: string;
  },
): Promise<void> {
  await em.execute(
    `INSERT INTO flag_attestations (id, key, state, version, history_id, actor, at)
     VALUES (?, ?, ?, ?, ?, ?, now())`,
    [w.id, w.key, w.state, w.version, w.historyId, w.actorUuid],
  );
}

interface PolicyRow {
  platform: string;
  minimum_version: string;
  force_update_below: string;
  update_url: string | null;
}

export async function releasePolicies(): Promise<ReleasePolicy[]> {
  const rows = await withGlobal(await getOrm(), (em) =>
    em.execute<PolicyRow[]>(
      `SELECT platform, minimum_version, force_update_below, update_url FROM release_policies`,
    ),
  );
  return CONFIG_PLATFORMS.map((platform) => {
    const r = rows.find((x) => x.platform === platform);
    return r
      ? {
          platform,
          minimumVersion: r.minimum_version,
          forceUpdateBelow: r.force_update_below,
          updateUrl: r.update_url,
        }
      : permissiveRelease(platform);
  });
}

export async function platformStatus(): Promise<PlatformStatus> {
  const rows = await withGlobal(await getOrm(), (em) =>
    em.execute<{ state: string; message: string | null; until: Date | string | null }[]>(
      `SELECT state, message, until FROM platform_status WHERE id = 1`,
    ),
  );
  const r = rows[0];
  if (!r) return { state: "operational", message: null, until: null };
  return {
    state: r.state === "maintenance" ? "maintenance" : "operational",
    message: r.message,
    until: r.until ? new Date(r.until).toISOString() : null,
  };
}

// --- writes (operator only; internal.ts checks the Operator Flag) ----------------------------

const TABLE: Record<FlagLayer, string> = {
  global: "flag_overrides_global",
  tenant: "flag_overrides_tenant",
  user: "flag_overrides_user",
};

/**
 * Subject column + value for the layer. The tenant layer names its tenant explicitly (from
 * AuthData via the caller) as well as running under RLS: both layers, always.
 */
function subjectWhere(
  layer: FlagLayer,
  userUuid: string | null,
  tenantUuid: string | null,
): { sql: string; args: unknown[] } {
  if (layer === "user") return { sql: " AND user_id = ?", args: [userUuid] };
  if (layer === "tenant") return { sql: " AND tenant_id = ?::uuid", args: [tenantUuid] };
  return { sql: "", args: [] };
}

/**
 * Set (value) or remove (null) one override inside `em`'s transaction and append the history
 * row. Returns the value before (null = none).
 */
export async function writeOverride(
  em: EntityManager,
  w: {
    layer: FlagLayer;
    tenantUuid: string | null;
    userUuid: string | null;
    key: string;
    value: unknown;
    actorUuid: string;
    reason: string;
    idempotencyKey: string | null;
    historyId: string;
  },
): Promise<{ before: unknown }> {
  const t = TABLE[w.layer];
  const where = subjectWhere(w.layer, w.userUuid, w.tenantUuid);
  const prev = await em.execute<{ value: unknown }[]>(
    `SELECT value FROM ${t} WHERE key = ?${where.sql} FOR UPDATE`,
    [w.key, ...where.args],
  );
  // A renamed flag (ACA-2616): until the new key is written, the old key's row is what applied,
  // so it is the "before"; the write then removes the old row, in this transaction, so it can never
  // read through again (not even after the new key's override is removed).
  const legacy = w.layer === "global" ? legacyKeyOf(w.key) : null;
  let before = prev[0]?.value ?? null;
  if (legacy) {
    const old = await em.execute<{ value: unknown }[]>(
      `SELECT value FROM flag_overrides_global WHERE key = ? FOR UPDATE`,
      [legacy],
    );
    if (before === null && old[0]) before = movedGlobal({ [legacy]: old[0].value })[w.key] ?? null;
    if (old[0]) await em.execute(`DELETE FROM flag_overrides_global WHERE key = ?`, [legacy]);
  }
  if (w.value === null) {
    await em.execute(`DELETE FROM ${t} WHERE key = ?${where.sql}`, [w.key, ...where.args]);
  } else if (w.layer === "global") {
    await em.execute(
      `INSERT INTO flag_overrides_global (key, value, updated_by, updated_at)
       VALUES (?, ?::jsonb, ?, now())
       ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_by = EXCLUDED.updated_by,
         updated_at = now()`,
      [w.key, JSON.stringify(w.value), w.actorUuid],
    );
  } else if (w.layer === "tenant") {
    await em.execute(
      `INSERT INTO flag_overrides_tenant (tenant_id, key, value, updated_by, updated_at)
       VALUES (NULLIF(current_setting('app.tenant_id', true), '')::uuid, ?, ?::jsonb, ?, now())
       ON CONFLICT (tenant_id, key) DO UPDATE SET value = EXCLUDED.value,
         updated_by = EXCLUDED.updated_by, updated_at = now()`,
      [w.key, JSON.stringify(w.value), w.actorUuid],
    );
  } else {
    await em.execute(
      `INSERT INTO flag_overrides_user (user_id, key, value, updated_by, updated_at)
       VALUES (?, ?, ?::jsonb, ?, now())
       ON CONFLICT (user_id, key) DO UPDATE SET value = EXCLUDED.value,
         updated_by = EXCLUDED.updated_by, updated_at = now()`,
      [w.userUuid, w.key, JSON.stringify(w.value), w.actorUuid],
    );
  }
  await em.execute(
    `INSERT INTO override_history (id, layer, subject, key, before, after, reason, actor,
       idempotency_key, at)
     VALUES (?, ?, ?, ?, ?::jsonb, ?::jsonb, ?, ?, ?, now())`,
    [
      w.historyId,
      w.layer,
      w.layer === "tenant" ? w.tenantUuid : w.layer === "user" ? w.userUuid : null,
      w.key,
      before === null ? null : JSON.stringify(before),
      w.value === null ? null : JSON.stringify(w.value),
      w.reason,
      w.actorUuid,
      w.idempotencyKey,
    ],
  );
  return { before };
}

/** Run a write for the layer: tenant through withTenant (RLS), the others through withGlobal. */
export async function inLayer<T>(
  layer: FlagLayer,
  tenantID: string | null,
  fn: (em: EntityManager) => Promise<T>,
): Promise<T> {
  const orm = await getOrm();
  return layer === "tenant" ? withTenant(orm, { tenantID }, fn) : withGlobal(orm, fn);
}

export async function listOverrides(
  layer: FlagLayer,
  tenantID: string | null,
  userUuid: string | null,
): Promise<{ key: string; value: unknown; updatedAt: string }[]> {
  const where = subjectWhere(layer, userUuid, tenantID ? fromPublicId("tenant", tenantID) : null);
  const rows = await inLayer(layer, tenantID, (em) =>
    em.execute<{ key: string; value: unknown; updated_at: Date | string }[]>(
      `SELECT key, value, updated_at FROM ${TABLE[layer]} WHERE true${where.sql} ORDER BY key`,
      where.args,
    ),
  );
  const list = rows.map((r) => ({
    key: r.key,
    value: r.value,
    updatedAt: new Date(r.updated_at).toISOString(),
  }));
  if (layer !== "global") return list;
  // The renamed keys as the flags read them (`movedGlobal`): a carried value under its new key.
  const moved = movedGlobal(Object.fromEntries(list.map((r) => [r.key, r.value])));
  const at = new Map(list.map((r) => [r.key, r.updatedAt]));
  return Object.keys(moved)
    .sort()
    .map((key) => ({
      key,
      value: moved[key],
      updatedAt: at.get(key) ?? at.get(legacyKeyOf(key) ?? "") ?? new Date(0).toISOString(),
    }));
}

/** What a release-policy / platform-status write needs for its history row. */
interface ChangeMeta {
  actorUuid: string;
  reason: string;
  idempotencyKey: string | null;
  historyId: string;
}

async function appendPlatformChange(
  em: EntityManager,
  kind: "release_policy" | "platform_status",
  subject: string,
  before: unknown,
  after: unknown,
  m: ChangeMeta,
): Promise<void> {
  await em.execute(
    `INSERT INTO platform_change_history (id, kind, subject, before, after, reason, actor,
       idempotency_key, at)
     VALUES (?, ?, ?, ?::jsonb, ?::jsonb, ?, ?, ?, now())`,
    [
      m.historyId,
      kind,
      subject,
      before === null ? null : JSON.stringify(before),
      JSON.stringify(after),
      m.reason,
      m.actorUuid,
      m.idempotencyKey,
    ],
  );
}

/**
 * Set one platform's release policy and append its history row in the same transaction.
 * Returns the policy stored before (null = none: the permissive default applied).
 */
export async function writeReleasePolicy(
  p: ReleasePolicy & ChangeMeta,
): Promise<{ before: ReleasePolicy | null }> {
  return withGlobal(await getOrm(), async (em) => {
    const prev = await em.execute<PolicyRow[]>(
      `SELECT platform, minimum_version, force_update_below, update_url FROM release_policies
       WHERE platform = ? FOR UPDATE`,
      [p.platform],
    );
    const before: ReleasePolicy | null = prev[0]
      ? {
          platform: p.platform,
          minimumVersion: prev[0].minimum_version,
          forceUpdateBelow: prev[0].force_update_below,
          updateUrl: prev[0].update_url,
        }
      : null;
    await em.execute(
      `INSERT INTO release_policies (platform, minimum_version, force_update_below, update_url,
         updated_by, updated_at)
       VALUES (?, ?, ?, ?, ?, now())
       ON CONFLICT (platform) DO UPDATE SET minimum_version = EXCLUDED.minimum_version,
         force_update_below = EXCLUDED.force_update_below, update_url = EXCLUDED.update_url,
         updated_by = EXCLUDED.updated_by, updated_at = now()`,
      [p.platform, p.minimumVersion, p.forceUpdateBelow, p.updateUrl, p.actorUuid],
    );
    const after: ReleasePolicy = {
      platform: p.platform,
      minimumVersion: p.minimumVersion,
      forceUpdateBelow: p.forceUpdateBelow,
      updateUrl: p.updateUrl,
    };
    await appendPlatformChange(em, "release_policy", p.platform, before, after, p);
    return { before };
  });
}

/** Set the platform status and append its history row in the same transaction. */
export async function writePlatformStatus(
  s: PlatformStatus & ChangeMeta,
): Promise<{ before: PlatformStatus | null }> {
  return withGlobal(await getOrm(), async (em) => {
    const prev = await em.execute<
      { state: string; message: string | null; until: Date | string | null }[]
    >(`SELECT state, message, until FROM platform_status WHERE id = 1 FOR UPDATE`);
    const before: PlatformStatus | null = prev[0]
      ? {
          state: prev[0].state === "maintenance" ? "maintenance" : "operational",
          message: prev[0].message,
          until: prev[0].until ? new Date(prev[0].until).toISOString() : null,
        }
      : null;
    await em.execute(
      `INSERT INTO platform_status (id, state, message, until, updated_by, updated_at)
       VALUES (1, ?, ?, ?, ?, now())
       ON CONFLICT (id) DO UPDATE SET state = EXCLUDED.state, message = EXCLUDED.message,
         until = EXCLUDED.until, updated_by = EXCLUDED.updated_by, updated_at = now()`,
      [s.state, s.message, s.until, s.actorUuid],
    );
    const after: PlatformStatus = { state: s.state, message: s.message, until: s.until };
    await appendPlatformChange(em, "platform_status", "", before, after, s);
    return { before };
  });
}

// --- change history (operators only; internal.ts checks the Operator Flag) --------------------

export interface ChangeHistoryRow {
  id: string;
  /** flag | release_policy | platform_status */
  kind: string;
  /** The flag key, `release.<platform>` or `platform.status`. */
  key: string;
  /** global | tenant | user for a flag; null otherwise. */
  layer: string | null;
  /** The academy (tenant layer) or account (user layer) uuid; null otherwise. */
  subject: string | null;
  before: unknown;
  after: unknown;
  reason: string;
  actor: string;
  at: string;
}

export interface ChangeHistoryFilter {
  /** `flags` = override_history; `platform` = release policy + platform status. */
  source: "flags" | "platform";
  /** Exact key, or a prefix when it ends with `*`. */
  key?: string | null;
  tenantUuid?: string | null;
  actorUuid?: string | null;
  limit: number;
}

const likeEscape = (v: string) => v.replace(/[\\%_]/g, (c) => `\\${c}`);

/** Newest first. Both tables are global and append-only; every filter is a bound parameter. */
export async function changeHistory(f: ChangeHistoryFilter): Promise<ChangeHistoryRow[]> {
  const where: string[] = [];
  const args: unknown[] = [];
  const keyExpr =
    f.source === "flags"
      ? "key"
      : "(CASE kind WHEN 'release_policy' THEN 'release.' || subject ELSE 'platform.status' END)";
  const key = f.key?.trim();
  if (key) {
    if (key.endsWith("*")) {
      where.push(`${keyExpr} LIKE ? ESCAPE '\\'`);
      args.push(`${likeEscape(key.slice(0, -1))}%`);
    } else {
      where.push(`${keyExpr} = ?`);
      args.push(key);
    }
  }
  if (f.actorUuid) {
    where.push("actor = ?::uuid");
    args.push(f.actorUuid);
  }
  if (f.tenantUuid) {
    // Only a flag change can belong to an academy; the platform source has none.
    if (f.source !== "flags") return [];
    where.push("layer = 'tenant' AND subject = ?::uuid");
    args.push(f.tenantUuid);
  }
  const cond = where.length ? `WHERE ${where.join(" AND ")}` : "";
  const sql =
    f.source === "flags"
      ? `SELECT id::text AS id, 'flag' AS kind, key, layer, subject::text AS subject, before, after,
           reason, actor::text AS actor, at
         FROM override_history ${cond} ORDER BY at DESC, id DESC LIMIT ?`
      : `SELECT id::text AS id, kind, ${keyExpr} AS key, NULL AS layer, NULL AS subject, before,
           after, reason, actor::text AS actor, at
         FROM platform_change_history ${cond} ORDER BY at DESC, id DESC LIMIT ?`;
  const rows = await withGlobal(await getOrm(), (em) =>
    em.execute<(Omit<ChangeHistoryRow, "at"> & { at: Date | string })[]>(sql, [...args, f.limit]),
  );
  return rows.map((r) => ({ ...r, at: new Date(r.at).toISOString() }));
}

export const isPlatform = (p: string): p is ConfigPlatform =>
  (CONFIG_PLATFORMS as readonly string[]).includes(p);
