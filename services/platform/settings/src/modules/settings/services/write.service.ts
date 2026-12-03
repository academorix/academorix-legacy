import { fromPublicId, newPublicId, uuidv7, withGlobal, withTenant } from "@academorix/db";
import {
  checkValue,
  describeBound,
  lessStrict,
  maskForAudit,
  parentLayers,
  resolveKey,
  type SettingDefinition,
} from "@academorix/settings";
import {
  STEP_UP_ALWAYS_WINDOW_MINUTES,
  STEP_UP_POLICY_FLAG,
  STEP_UP_POLICY_SETTING_KEY,
} from "@academorix/domain";
import type { EntityManager } from "@mikro-orm/postgresql";
import { APIError } from "encore.dev/api";
import { error as logError } from "encore.dev/log";
import { config, support, tenancy } from "~encore/clients";

import type { AuthData } from "#lib/auth-data";
import { requirePermission } from "#lib/authz";
import { idempotent, idempotencyActor } from "#lib/idempotency";
import { reasonRule, requireOperatorStepUp, validOperatorReason } from "#lib/operator-authority";
import { requireFresh } from "#lib/step-up";
import { stepUpPolicyOn } from "#lib/step-up-policy";
import { publishChanged, recordAudit } from "../functions/audit-publish.function";
import { idempotencyStore } from "../../../infra/cache";
import { buildChain, parseSelector, type Chain } from "./chain.service";
import { isOperator } from "../functions/operator.function";
import { getOrm } from "../../../database/orm";
import { effectiveSet, selectorString } from "../functions/read.function";
import { definitionOf } from "./registry.service";
import { sealSecret } from "./secrets.service";
import type { EffectiveEntryWire } from "../functions/wire.function";
import { coded, withCode } from "#lib/errors";

/*
 * Writes and resets (spec 049, Requirements 2.3, 3.1, 4, 6). Order of checks — each refusal
 * leaves every row untouched (Property 4):
 *
 *   key in the Registry → scope allowed → permission at the scope (own user for user scope;
 *   for the platform scope and operator-only keys the operator rules below) → plan gate → not
 *   locked above → type check → stricter-only bound → the definition's own rule → for the Ops
 *   floor's single sign-on switch, the owner lockout of every organization it binds (ACA-2677).
 *
 * An operator write (the platform scope, or an operator-only key) changes how the platform
 * behaves for every academy, so it needs, in this order: operator authority (the Operator Flag,
 * a second factor on this sign-in, a live operator session), the roster capability
 * `platform_config` (read from support on every write), a second factor proved in the last few
 * minutes (`operator_step_up_required`, platform/service-kit/operator-authority.ts) and a typed reason whose
 * length is the platform rule `ops.reason.*` (10–500 by default). The reason is stored with the history row, and the change — masked by the key's
 * sensitivity — is written to the operator trail, which is the audit record of a platform value
 * (the audit log itself is per academy and has no row for "no academy").
 *
 * Then, idempotently per (author, key, scope, Idempotency-Key): one transaction upserts the row
 * (version + 1, a fresh settings_seq, `expectedVersion` checked under a row lock) and appends
 * one history row; after commit, one audit event (values masked by sensitivity) and one
 * `settings-changed` event (no value). A replayed key returns the stored result and does none
 * of this again.
 */

export interface WriteInput {
  scope: string;
  key: string;
  value?: unknown;
  enforced?: boolean;
  expectedVersion?: number;
  idempotencyKey: string | undefined;
  reset: boolean;
  /** Why (the `ops.reason.*` length): required for an operator write, ignored otherwise. */
  reason?: string;
}

/** The roster capability an operator write of a setting needs. */
export const SETTINGS_OPERATOR_CAPABILITY = "platform_config";

/** Whether writing `def` at `scope` is an operator write (the rules in the header apply). */
export const isOperatorWrite = (def: SettingDefinition, scope: string): boolean =>
  !!def.operatorOnly || scope === "platform";

interface Persisted {
  changed: boolean;
  before: unknown;
  after: unknown;
  version: number;
  seq: number;
}

const json = (v: unknown) => (v === undefined || v === null ? null : JSON.stringify(v));

function checkVersion(current: number, expected: number | undefined) {
  if (expected !== undefined && expected !== current)
    throw coded.aborted(
      "settings_setting_changed_since_it_was_loaded",
      `the setting changed since it was loaded (version ${current}); reload`,
    );
}

async function authorise(a: AuthData, def: SettingDefinition, chain: Chain) {
  const scope = chain.target.scope;
  if (isOperatorWrite(def, scope)) {
    if (!isOperator(a))
      throw coded.permissionDenied(
        "settings_is_changed_by_operators_only",
        `${def.key} is changed by operators only`,
      );
    const { capabilities } = await support.operatorCapabilities({ userId: a.userID });
    if (!capabilities.includes(SETTINGS_OPERATOR_CAPABILITY))
      throw coded.permissionDenied(
        "operator_capability_required",
        `${def.key} is changed by operators with the platform configuration capability`,
      );
    requireOperatorStepUp(a);
    return;
  }
  if (scope === "user") {
    if (chain.target.ref !== a.userID)
      throw coded.permissionDenied("settings_not_your_own_setting", "not your own setting");
    return;
  }
  const perm = def.permission[scope as "tenant" | "node"];
  if (!perm)
    throw coded.permissionDenied("settings_has_no_editor", `${def.key} has no editor at ${scope}`);
  requirePermission(a, perm as never, chain.scopePath);
  // ACA-3565: the academy's "Confirm it's you" rows are themselves changed only after a fresh
  // passkey or app code (again after 10 min), so a borrowed session can't switch them off first.
  if (def.key === STEP_UP_POLICY_SETTING_KEY && (await stepUpPolicyOn(policyFlag)))
    await requireFresh(a, "strong", { windowMinutes: STEP_UP_ALWAYS_WINDOW_MINUTES });
}

/** The platform flag `security.stepUpPolicy` (an unreadable flag applies the policy). */
const policyFlag = {
  flag: () => config.platformCapabilityFlag({ key: STEP_UP_POLICY_FLAG }),
};

function validateValue(def: SettingDefinition, input: WriteInput, parent: unknown): unknown {
  if (input.enforced && !def.lockable)
    throw coded.invalidArgument(
      "settings_cannot_be_locked_for_lower_scopes",
      `${def.key} cannot be locked for lower scopes`,
    );
  if (def.sensitivity === "secret") {
    if (typeof input.value !== "string" || !input.value.trim() || input.value.length > 8192)
      throw coded.invalidArgument(
        "settings_needs_non_empty_value",
        `${def.key} needs a non-empty value`,
      );
    return input.value;
  }
  // The parent bound first: "at least 10 (the academy's)" says more than the static range.
  if (
    def.stricterOnly &&
    lessStrict(
      def.stricterOnly.kind,
      input.value,
      parent,
      def.ui?.options?.map((o) => o.id),
    )
  )
    throw withCode(
      APIError.failedPrecondition(
        `${def.key} can only be made stricter here: it must be ${describeBound(def.stricterOnly.kind, parent)}`,
      ).withDetails({
        fields: [{ field: def.key, message: describeBound(def.stricterOnly.kind, parent) }],
      }),
      "settings_can_only_be_made_stricter_here",
    );
  const why = checkValue(def, input.value);
  if (why) throw coded.invalidArgument("settings_invalid_argument", `${def.key} ${why}`);
  const rule = def.validate?.(input.value, { parent });
  if (rule) throw coded.invalidArgument("settings_invalid_argument", `${def.key}: ${rule}`);
  return input.value;
}

async function persistPlatform(
  em: EntityManager,
  a: AuthData,
  def: SettingDefinition,
  input: WriteInput,
  value: unknown,
): Promise<Persisted> {
  const [row] = await em.execute<{ value: unknown; cleared: boolean; version: number }[]>(
    `SELECT value, cleared, version FROM platform_values WHERE key = ? FOR UPDATE`,
    [def.key],
  );
  const current = row && !row.cleared ? row.version : 0;
  checkVersion(current, input.expectedVersion);
  if (input.reset && !current)
    return { changed: false, before: null, after: null, version: 0, seq: 0 };
  const version = (row?.version ?? 0) + 1;
  const [out] = await em.execute<{ seq: string }[]>(
    `INSERT INTO platform_values (key, value, cleared, enforced, version, seq, updated_by, updated_at)
     VALUES (?, ?::jsonb, ?, ?, ?, nextval('settings_seq'), ?, now())
     ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, cleared = EXCLUDED.cleared,
       enforced = EXCLUDED.enforced, version = EXCLUDED.version, seq = EXCLUDED.seq,
       updated_by = EXCLUDED.updated_by, updated_at = EXCLUDED.updated_at
     RETURNING seq`,
    [def.key, json(value), input.reset, !input.reset && !!input.enforced, version, a.userID],
  );
  const before = row && !row.cleared ? row.value : null;
  await em.execute(
    `INSERT INTO global_history (id, layer, ref, key, before, after, version, actor, reason, at)
     VALUES (?::uuid, 'platform', '', ?, ?::jsonb, ?::jsonb, ?, ?, ?, now())`,
    [
      uuidv7(),
      def.key,
      json(maskForAudit(def, before)),
      json(maskForAudit(def, value)),
      version,
      a.userID,
      input.reason ?? null,
    ],
  );
  return { changed: true, before, after: value, version, seq: Number(out!.seq) };
}

async function persistUser(
  em: EntityManager,
  a: AuthData,
  def: SettingDefinition,
  input: WriteInput,
  value: unknown,
): Promise<Persisted> {
  const userUuid = fromPublicId("user", a.userID);
  const [row] = await em.execute<{ value: unknown; cleared: boolean; version: number }[]>(
    `SELECT value, cleared, version FROM user_values WHERE user_id = ?::uuid AND key = ? FOR UPDATE`,
    [userUuid, def.key],
  );
  const current = row && !row.cleared ? row.version : 0;
  checkVersion(current, input.expectedVersion);
  if (input.reset && !current)
    return { changed: false, before: null, after: null, version: 0, seq: 0 };
  const version = (row?.version ?? 0) + 1;
  const [out] = await em.execute<{ seq: string }[]>(
    `INSERT INTO user_values (user_id, key, value, cleared, version, seq, updated_at)
     VALUES (?::uuid, ?, ?::jsonb, ?, ?, nextval('settings_seq'), now())
     ON CONFLICT (user_id, key) DO UPDATE SET value = EXCLUDED.value, cleared = EXCLUDED.cleared,
       version = EXCLUDED.version, seq = EXCLUDED.seq, updated_at = EXCLUDED.updated_at
     RETURNING seq`,
    [userUuid, def.key, json(value), input.reset, version],
  );
  const before = row && !row.cleared ? row.value : null;
  await em.execute(
    `INSERT INTO global_history (id, layer, ref, key, before, after, version, actor, at)
     VALUES (?::uuid, 'user', ?, ?, ?::jsonb, ?::jsonb, ?, ?, now())`,
    [
      uuidv7(),
      userUuid,
      def.key,
      json(maskForAudit(def, before)),
      json(maskForAudit(def, value)),
      version,
      a.userID,
    ],
  );
  return { changed: true, before, after: value, version, seq: Number(out!.seq) };
}

/** The caller's tenant as a uuid, from AuthData only (the explicit predicate beside RLS). */
function tenantUuidOf(a: AuthData): string {
  if (!a.tenantID)
    throw coded.failedPrecondition(
      "settings_no_active_tenant_switch_tenant_first",
      "no active tenant; switch tenant first",
    );
  return fromPublicId("tenant", a.tenantID);
}

async function persistScoped(
  em: EntityManager,
  a: AuthData,
  def: SettingDefinition,
  input: WriteInput,
  value: unknown,
  kind: "tenant" | "node" | "user",
  ref: string,
): Promise<Persisted> {
  const tenantUuid = tenantUuidOf(a);
  const [row] = await em.execute<{ value: unknown; cleared: boolean; version: number }[]>(
    `SELECT value, cleared, version FROM scope_values
     WHERE tenant_id = ?::uuid AND scope_kind = ? AND scope_ref = ? AND key = ? FOR UPDATE`,
    [tenantUuid, kind, ref, def.key],
  );
  const current = row && !row.cleared ? row.version : 0;
  checkVersion(current, input.expectedVersion);
  if (input.reset && !current)
    return { changed: false, before: null, after: null, version: 0, seq: 0 };
  // shortcut: two concurrent writes of the same value can both pass; fine for an admin-edited prefix.
  if (def.distinctAcrossNodes && !input.reset && kind !== "user") {
    const [clash] = await em.execute<{ one: number }[]>(
      `SELECT 1 AS one FROM scope_values
       WHERE tenant_id = ?::uuid AND key = ? AND NOT cleared AND scope_kind IN ('tenant', 'node')
         AND value = ?::jsonb AND NOT (scope_kind = ? AND scope_ref = ?)
       LIMIT 1`,
      [tenantUuid, def.key, json(value), kind, ref],
    );
    if (clash)
      throw coded.failedPrecondition(
        "settings_another_branch_already_uses_this_value",
        `${def.key}: another branch already uses this value`,
      );
  }
  const version = (row?.version ?? 0) + 1;
  const [out] = await em.execute<{ seq: string }[]>(
    `INSERT INTO scope_values (tenant_id, scope_kind, scope_ref, key, value, cleared, enforced,
       version, seq, updated_by, updated_at)
     VALUES (?::uuid, ?, ?, ?, ?::jsonb, ?, ?, ?, nextval('settings_seq'), ?, now())
     ON CONFLICT (tenant_id, scope_kind, scope_ref, key) DO UPDATE SET value = EXCLUDED.value,
       cleared = EXCLUDED.cleared, enforced = EXCLUDED.enforced, version = EXCLUDED.version,
       seq = EXCLUDED.seq, updated_by = EXCLUDED.updated_by, updated_at = EXCLUDED.updated_at
     RETURNING seq`,
    [
      tenantUuid,
      kind,
      ref,
      def.key,
      json(value),
      input.reset,
      !input.reset && !!input.enforced,
      version,
      a.userID,
    ],
  );
  const before = row && !row.cleared ? row.value : null;
  await em.execute(
    `INSERT INTO value_history (id, tenant_id, scope_kind, scope_ref, key, before, after, version, actor, at)
     VALUES (?::uuid, ?::uuid, ?, ?, ?, ?::jsonb, ?::jsonb, ?, ?, now())`,
    [
      uuidv7(),
      tenantUuid,
      kind,
      ref,
      def.key,
      json(maskForAudit(def, before)),
      json(maskForAudit(def, value)),
      version,
      a.userID,
    ],
  );
  return { changed: true, before, after: value, version, seq: Number(out!.seq) };
}

async function persistSecret(
  em: EntityManager,
  a: AuthData,
  tenantId: string,
  def: SettingDefinition,
  input: WriteInput,
  value: unknown,
): Promise<Persisted> {
  const tenantUuid = fromPublicId("tenant", tenantId);
  const [row] = await em.execute<{ is_set: boolean }[]>(
    `SELECT ciphertext IS NOT NULL AS is_set FROM secret_values
     WHERE tenant_id = ?::uuid AND key = ? FOR UPDATE`,
    [tenantUuid, def.key],
  );
  const wasSet = !!row?.is_set;
  if (input.reset && !wasSet)
    return { changed: false, before: null, after: null, version: 0, seq: 0 };
  const ciphertext = input.reset ? null : await sealSecret(em, tenantId, def.key, value as string);
  const [out] = await em.execute<{ seq: string }[]>(
    `INSERT INTO secret_values (tenant_id, key, ciphertext, seq, set_by, set_at)
     VALUES (?::uuid, ?, ?, nextval('settings_seq'), ?, now())
     ON CONFLICT (tenant_id, key) DO UPDATE SET ciphertext = EXCLUDED.ciphertext, seq = EXCLUDED.seq,
       set_by = EXCLUDED.set_by, set_at = EXCLUDED.set_at
     RETURNING seq`,
    [tenantUuid, def.key, ciphertext, a.userID],
  );
  const masked = (set: boolean) => json(set ? "set" : "cleared");
  await em.execute(
    `INSERT INTO value_history (id, tenant_id, scope_kind, scope_ref, key, before, after, version, actor, at)
     VALUES (?::uuid, ?::uuid, 'tenant', '', ?, ?::jsonb, ?::jsonb, 0, ?, now())`,
    [uuidv7(), tenantUuid, def.key, wasSet ? masked(true) : null, masked(!input.reset), a.userID],
  );
  return {
    changed: true,
    before: wasSet ? "set" : null,
    after: input.reset ? null : "set",
    version: 0,
    seq: Number(out!.seq),
  };
}

/*
 * Settings of a module switched off for the caller's academy are not written (review
 * 2026-11-12, F2, matching the console's `settingOffered`): the console never offers them, and
 * a direct call is refused the same way. The one exception is what an owner prepares before a
 * Platform Operator switches the module on: the community's moderation contact.
 */
const MODULE_SETTING_PREFIXES: readonly (readonly [prefix: string, module: string])[] = [
  ["community.", "community"],
];
const PREPARE_FIRST_KEYS: ReadonlySet<string> = new Set(["community.moderationContact"]);
export const MODULE_OFF_SETTING = (module: string) =>
  module === "community"
    ? "The community isn't switched on for this academy, so its settings can't be changed yet"
    : `The ${module} module isn't switched on for this academy, so its settings can't be changed yet`;

/** The module whose switch gates writing `key` (null: none, or a prepare-first key). */
export function settingModule(key: string): string | null {
  if (PREPARE_FIRST_KEYS.has(key)) return null;
  for (const [prefix, module] of MODULE_SETTING_PREFIXES) if (key.startsWith(prefix)) return module;
  return null;
}

/** The academy's Buffer token (`services/community/community/src/modules/community/functions/settings-definitions.function.ts`). */
export const EXTERNAL_TOKEN_SETTING = "community.externalPublishing.buffer.token";
export const EXTERNAL_PUBLISHING_OFF =
  "Sharing to outside social channels isn't available yet, so a Buffer token can't be saved. It opens once the consent wording has been reviewed.";

/**
 * Decision CD-22: publishing to outside social channels stays off until a lawyer has read the
 * consent wording. The platform flag `community.externalPublishing.available` (off everywhere)
 * must be on before an academy's Buffer token is stored; unreadable counts as off.
 */
async function requireExternalPublishingAvailable(key: string, scope: string): Promise<void> {
  if (key !== EXTERNAL_TOKEN_SETTING || scope === "platform") return;
  let on = false;
  try {
    const f = await config.capabilityFlag({ key: "community.externalPublishing.available" });
    on = f.on && f.source === "store";
  } catch {
    on = false;
  }
  if (!on)
    throw coded.failedPrecondition("settings_external_publishing_off", EXTERNAL_PUBLISHING_OFF);
}

/** Refuses a write of a module's setting while that module is off for the caller's academy. */
async function requireModuleOn(a: AuthData, key: string, scope: string): Promise<void> {
  await requireExternalPublishingAvailable(key, scope);
  const module = settingModule(key);
  if (!module || scope === "platform") return;
  // The caller's own answer, as the console shows it (a config failure is not read as "on").
  const { on } = await config.moduleFlag({ key: module }, { authData: a });
  if (!on) throw coded.failedPrecondition("settings_module_is_off", MODULE_OFF_SETTING(module));
}

/**
 * The operator trail's row for an operator write (support owns the trail). The value and its
 * history row (with the reason) are already committed, so a trail that can't be written is
 * tried once more and then logged as an error, never thrown: failing the request would make the
 * operator write the value a second time.
 */
async function trailOperatorWrite(
  a: AuthData,
  w: {
    tenantId: string | null;
    reset: boolean;
    key: string;
    selector: string;
    before: unknown;
    after: unknown;
    reason: string;
  },
): Promise<void> {
  const entry = {
    tenantId: w.tenantId,
    action: w.reset ? "setting.platform_reset" : "setting.platform_changed",
    body: `${w.key} @ ${w.selector} — ${w.reason}`,
    key: w.key,
    before: w.before ?? null,
    after: w.after ?? null,
  };
  for (let attempt = 1; attempt <= 2; attempt++)
    try {
      await support.recordOperatorAction(entry, { authData: a });
      return;
    } catch (e) {
      if (attempt === 2)
        logError("settings: operator write not in the operator trail", {
          key: w.key,
          scope: w.selector,
          operator: a.userID,
          error: e instanceof Error ? e.name : "unknown",
        });
    }
}

/** The Ops floor's single sign-on switch (identity's `SIGN_IN_KEYS.ssoRequired`). */
export const SSO_FLOOR_SETTING = "security.signIn.sso.required";

/**
 * The owner lockout on the Ops floor (ACA-2677 item 2; CTO ruling, 28 Nov 2026): turning
 * `security.signIn.sso.required` on at the platform scope requires single sign-on for every
 * organization that allows it (identity holds their policies to the floor), so it is refused
 * while it would lock out an owner or admin of any of them, the same rule as an organization's own
 * switch (tenancy org-sso-floor.ts). Only turning it on is checked: a value already on, a reset,
 * a tenant value (an academy is not an organization) or `false` changes nobody's way in. The
 * refusal names organizations by id and counts people (no name, no address). A check that can't
 * be made throws, so the write is refused (never fail open).
 */
async function requireSsoFloorKeepsOwners(
  key: string,
  scope: string,
  value: unknown,
  current: unknown,
): Promise<void> {
  if (key !== SSO_FLOOR_SETTING || scope !== "platform" || value !== true || current === true)
    return;
  const { problem } = await tenancy.ssoFloorLockoutCheck();
  if (problem) throw coded.failedPrecondition("settings_sso_floor_would_lock_out_owners", problem);
}

export async function writeValue(a: AuthData, input: WriteInput): Promise<EffectiveEntryWire> {
  const def = definitionOf(input.key);
  // A key its module writes through its own endpoint (with checks of its own) is never
  // written here: not by PUT / DELETE /settings/values, not by the sandbox copy.
  if (def.writtenBy)
    throw coded.failedPrecondition(
      "settings_key_written_by_its_owner",
      `${def.key} is changed through ${def.writtenBy}`,
    );
  const sel = parseSelector(input.scope);
  if (!(def.scopes as readonly string[]).includes(sel.scope))
    throw coded.invalidArgument(
      "settings_cannot_be_set_at_scope",
      `${def.key} cannot be set at the ${sel.scope} scope`,
    );
  if (sel.scope === "user" && input.enforced)
    throw coded.invalidArgument(
      "settings_user_scope_value_cannot_be_locked",
      "a user-scope value cannot be locked",
    );
  const chain = await buildChain(a, sel);
  await authorise(a, def, chain);
  const operatorWrite = isOperatorWrite(def, sel.scope);
  // After the authority checks, so only an operator who may make the change is asked for one.
  // The rule is the platform settings `ops.reason.minLength` / `.maxLength` (the platform layer is
  // always the first layer of the chain); out of bounds or unset = 10 / 500.
  const platformValues = chain.layers.find((l) => l.scope === "platform")?.values ?? {};
  const reason = operatorWrite
    ? validOperatorReason(
        input.reason,
        reasonRule(
          platformValues["ops.reason.minLength"]?.value,
          platformValues["ops.reason.maxLength"]?.value,
        ),
      )
    : undefined;
  input = { ...input, reason };
  await requireModuleOn(a, def.key, sel.scope);
  if (!input.reset && def.planGate && !chain.planHas(def.planGate))
    throw withCode(
      APIError.failedPrecondition(`${def.key} needs the ${def.planGate} plan`).withDetails({
        fields: [{ field: "plan_gate", message: def.planGate }],
      }),
      "settings_needs_plan",
    );
  const parent = resolveKey(def, parentLayers(chain.layers, chain.target), {
    planHas: chain.planHas,
  });
  if (parent.locked)
    throw coded.failedPrecondition(
      "settings_is_locked_at_scope",
      `${def.key} is locked at the ${parent.locked.scope} scope`,
    );
  const value = input.reset ? null : validateValue(def, input, parent.value);
  if (!input.reset)
    await requireSsoFloorKeepsOwners(def.key, sel.scope, value, platformValues[def.key]?.value);
  if (def.distinctAcrossNodes && sel.scope === "node" && !input.reset) {
    // the academy's value may be an unstored default the persist-time check cannot see
    const academy = resolveKey(
      def,
      chain.layers.slice(0, chain.layers.findIndex((l) => l.scope === "tenant") + 1),
      { planHas: chain.planHas },
    );
    if (value === parent.value || value === academy.value)
      throw coded.failedPrecondition(
        "settings_branch_needs_its_own_value",
        `${def.key}: a branch needs its own value, not the inherited one`,
      );
  }
  const selector = selectorString(sel);

  return idempotent(
    idempotencyStore,
    {
      tenant: chain.tenantId,
      actor: idempotencyActor(a),
      op: `put:${a.userID}:${selector}:${def.key}:${input.reset ? "reset" : "set"}`,
      key: input.idempotencyKey,
    },
    async () => {
      const orm = await getOrm();
      const userGlobal = sel.scope === "user" && !(def.perTenantUser && chain.tenantId);
      if (sel.scope === "user" && def.perTenantUser && !chain.tenantId)
        throw coded.failedPrecondition(
          "settings_no_active_tenant_switch_tenant_first",
          "no active tenant; switch tenant first",
        );
      let p: Persisted;
      if (sel.scope === "platform")
        p = await withGlobal(orm, (em) => persistPlatform(em, a, def, input, value));
      else if (userGlobal) p = await withGlobal(orm, (em) => persistUser(em, a, def, input, value));
      else if (def.sensitivity === "secret")
        p = await withTenant(orm, a, (em) =>
          persistSecret(em, a, chain.tenantId!, def, input, value),
        );
      else {
        const kind = sel.scope as "tenant" | "node" | "user";
        const ref =
          kind === "tenant"
            ? ""
            : kind === "node"
              ? chain.nodes.at(-1)!.uuid
              : fromPublicId("user", a.userID);
        p = await withTenant(orm, a, (em) => persistScoped(em, a, def, input, value, kind, ref));
      }

      if (p.changed) {
        if (chain.tenantId && sel.scope !== "platform")
          await recordAudit(a, chain.tenantId, {
            action: input.reset ? "setting.reset" : "setting.changed",
            scopePath: chain.scopePath ?? a.grantedPaths[0]?.split(".")[0] ?? "root",
            target: { type: "setting", id: `${def.key}@${selector}`, label: def.key },
            changes: [
              {
                field: def.key,
                before: maskForAudit(def, p.before) as never,
                after: maskForAudit(def, p.after) as never,
                class: def.sensitivity === "public" ? "public" : "pii",
              },
            ],
            idempotencyKey: input.idempotencyKey ?? null,
          });
        if (operatorWrite)
          await trailOperatorWrite(a, {
            tenantId: sel.scope === "platform" ? null : chain.tenantId,
            reset: input.reset,
            key: def.key,
            selector,
            before: maskForAudit(def, p.before),
            after: maskForAudit(def, p.after),
            reason: reason!,
          });
        await publishChanged({
          version: 1,
          dedupeKey: newPublicId("event"),
          tenantId: sel.scope === "platform" ? null : chain.tenantId,
          scope: sel.scope,
          ref: chain.target.ref,
          key: def.key,
          seq: p.seq,
          occurredAt: new Date().toISOString(),
        });
      }
      const set = await effectiveSet(a, sel);
      return set.entries.find((e) => e.key === def.key)!;
    },
  );
}
