import {
  AI_ACADEMY_FEATURES,
  AI_CAPABILITY_PERMISSION,
  AI_NEVER,
  AI_PERMISSION_PRESETS,
  isAiPermissionId,
  parseAiAcademyFeatures,
  parseAiPermissions,
  resolveAiPermissions,
  type AiAcademyFeatures,
  type AiAudience,
  type AiNeverAction,
  type AiPermissionGroupId,
  type AiPermissionId,
  type AiPermissionKind,
  type AiPermissionPreset,
  type AiPermissionsResolution,
  type AiPermissionsSetting,
} from "@academorix/domain";
import { api, type Header } from "encore.dev/api";
import { ai, config, settings } from "~encore/clients";

import type { AuthData } from "#lib/auth-data";
import { tenantCaller } from "#lib/authz";
import { guard, coded } from "#lib/errors";
import { idempotent, idempotencyActor } from "#lib/idempotency";
import { profileOf, type AgentProfile } from "../../chat/functions/profile.function";
import { recordAudit } from "../../assistant/functions/audit-publish.function";
import { idempotencyStore } from "../../../infra/cache";
import { callerIsMinorAthlete } from "../../ai_consent/functions/minors.function";
import { aiRoleExcluded } from "../../ai_consent/functions/role-rule.function";
import { ACADEMY_FEATURES_KEY, PREFERENCE_KEYS } from "../functions/settings.function";

/*
 * AI permissions: what Academorix AI may do for me (plan ai-full-scope §14), behind
 * `ai.permissions` (on in staging and production, off in development, `onFromLaunch` in
 * packages/academorix/api/src/core/flags.ts; off = every caller below changes nothing).
 *
 *   GET /assistant/permissions         the effective view: groups by role, counts, rows the academy
 *                                      locked, the never-list
 *   PUT /assistant/permissions         the person's preset (+ Custom switches); a user setting,
 *                                      audited `assistant.permissions_changed` (ids + counts)
 *   GET /assistant/academy-features    the academy's AI ceiling (owners / admins)
 *   PUT /assistant/academy-features    set it (a tenant setting; audited)
 *
 * `aiPermissionsFor` is THE check: the chat agent's tool list (agent/profile.ts), card capabilities
 * (run.ts), scheduled briefs (workflows/runner.ts), web search and Studio proposals
 * (chat-agent.ts) all ask it. It resolves ceiling → the caller's own grants (their server profile)
 * → their choice, so it only ever narrows: a tool the caller's grants lack is never offered
 * whatever they chose, and every tool still runs AS the caller. Approvals stay server-side.
 */

type Caller = AuthData & { tenantID: string };

/** The audiences of a server profile (never a client field). */
export function audiencesOf(p: AgentProfile): AiAudience[] {
  const out: AiAudience[] = [];
  if (p.staff) out.push("staff");
  if (p.family) out.push("family");
  if (p.athlete) out.push("athlete");
  return out;
}

/** The academy's ceiling, read as the academy (the tenant is the caller's session tenant). */
export async function academyFeatures(tenantId: string): Promise<AiAcademyFeatures> {
  const { entries } = await settings.tenantValuesInternal({ tenantId, prefix: "ai." });
  return parseAiAcademyFeatures(entries.find((e) => e.key === ACADEMY_FEATURES_KEY)?.value);
}

/** The caller's own stored choice (default: Ask before acting). */
async function personSetting(a: AuthData): Promise<AiPermissionsSetting> {
  const { entries } = await settings.userValuesInternal(
    { keys: [PREFERENCE_KEYS.permissions] },
    { authData: a },
  );
  return parseAiPermissions(entries[0]?.value);
}

/** Whether `ai.permissions` is on for this caller's academy. */
export async function permissionsOn(a: AuthData): Promise<boolean> {
  return (await config.capabilityFlag({ key: "ai.permissions" }, { authData: a })).on;
}

/**
 * What the AI may do for this caller, or null while `ai.permissions` is off (callers then keep
 * today's behaviour exactly). Read on every use, so a change applies at once.
 */
export async function aiPermissionsFor(a: Caller): Promise<AiPermissionsResolution | null> {
  if (!(await permissionsOn(a))) return null;
  const [setting, features] = await Promise.all([personSetting(a), academyFeatures(a.tenantID)]);
  return resolveAiPermissions({ setting, features, audiences: audiencesOf(profileOf(a)) });
}

/** One permission for this caller (true while the flag is off). */
export async function aiPermits(a: Caller, id: AiPermissionId): Promise<boolean> {
  const r = await aiPermissionsFor(a);
  return !r || r.allowed.has(id);
}

export const NOT_PERMITTED =
  "Your AI permissions don't allow this. Change them in Sidekick settings → Permissions.";

/** A card capability (run.ts): refused when the caller's AI permissions don't allow it. */
export async function assertCapabilityPermitted(a: Caller, capability: string): Promise<void> {
  const r = await aiPermissionsFor(a);
  if (!r) return;
  const p = AI_CAPABILITY_PERMISSION[capability];
  if (!p || !r.allowed.has(p))
    throw coded.permissionDenied("assistant_not_permitted", NOT_PERMITTED);
}

// --- wire ----------------------------------------------------------------------------------------

export interface AiPermissionRowWire {
  id: AiPermissionId;
  kind: AiPermissionKind;
  /** The person's own choice. */
  chosen: boolean;
  /** What the AI may do (academy ceiling ∩ role ∩ choice). */
  allowed: boolean;
  /** "academy" when the academy switched the area off (the row can't be turned on). */
  locked: string | null;
}

export interface AiPermissionGroupWire {
  id: AiPermissionGroupId;
  allowed: number;
  total: number;
  permissions: AiPermissionRowWire[];
}

export interface AiPermissionsWire {
  preset: AiPermissionPreset;
  groups: AiPermissionGroupWire[];
  allowed: number;
  total: number;
  /** Rows the academy switched off. */
  lockedByAcademy: number;
  /** Never on any setting (the "Never on any setting" line). */
  never: AiNeverAction[];
}

/** The academy's ceiling switches (spelled out for the Encore parser). */
export interface AcademyFeaturesWire {
  chat: boolean;
  familyBilling: boolean;
  studio: boolean;
  scheduledBriefs: boolean;
  webSearch: boolean;
  uiTools: boolean;
  guides: boolean;
}

export interface AcademyFeaturesResponse {
  features: AcademyFeaturesWire;
}

function permissionsWire(
  setting: AiPermissionsSetting,
  r: AiPermissionsResolution,
): AiPermissionsWire {
  const groups = r.groups.map((g) => ({
    id: g.id,
    allowed: g.allowed,
    total: g.total,
    permissions: g.permissions.map((p) => ({ ...p })),
  }));
  return {
    preset: setting.preset,
    groups,
    allowed: groups.reduce((n, g) => n + g.allowed, 0),
    total: groups.reduce((n, g) => n + g.total, 0),
    lockedByAcademy: r.lockedByAcademy,
    never: [...AI_NEVER],
  };
}

/** AI is not for this member (minor athlete, medical / safeguarding staff only). */
async function aiNotForCaller(a: AuthData): Promise<boolean> {
  return aiRoleExcluded(a.grants) || (await callerIsMinorAthlete());
}

/** not_found while the flag is off or AI is not for this member. */
async function assertOpen(a: AuthData): Promise<void> {
  if (!(await permissionsOn(a)) || (await aiNotForCaller(a)))
    throw coded.notFound("assistant_not_found", "not found");
}

async function view(
  a: Caller,
): Promise<{ setting: AiPermissionsSetting; wire: AiPermissionsWire }> {
  const [setting, features] = await Promise.all([personSetting(a), academyFeatures(a.tenantID)]);
  const r = resolveAiPermissions({ setting, features, audiences: audiencesOf(profileOf(a)) });
  return { setting, wire: permissionsWire(setting, r) };
}

export const aiPermissions = api(
  { expose: true, sensitive: true, auth: true, method: "GET", path: "/assistant/permissions" },
  async (): Promise<AiPermissionsWire> =>
    guard(async () => {
      const a = tenantCaller();
      await assertOpen(a);
      return (await view(a)).wire;
    }),
);

interface SetPermissionsRequest {
  idempotencyKey: Header<"Idempotency-Key">;
  preset: string;
  /** Custom switches (merged over the stored ones; kept while another preset is chosen). */
  custom?: Record<string, boolean>;
}

const offIds = (w: AiPermissionsWire): string[] =>
  w.groups.flatMap((g) => g.permissions.filter((p) => !p.allowed).map((p) => p.id));

export const setAiPermissions = api(
  { expose: true, sensitive: true, auth: true, method: "PUT", path: "/assistant/permissions" },
  async (req: SetPermissionsRequest): Promise<AiPermissionsWire> =>
    guard(async () => {
      const a = tenantCaller();
      await assertOpen(a);
      if (!AI_PERMISSION_PRESETS.includes(req.preset as AiPermissionPreset))
        throw coded.invalidArgument(
          "assistant_unknown_permission_preset",
          `preset is ${AI_PERMISSION_PRESETS.join(" | ")}`,
        );
      for (const [k, v] of Object.entries(req.custom ?? {}))
        if (!isAiPermissionId(k) || typeof v !== "boolean")
          throw coded.invalidArgument(
            "assistant_unknown_permission_or_value",
            "unknown permission or value",
          );
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: `assistantPermissions:${a.userID}`,
          key: req.idempotencyKey,
        },
        async () => {
          const before = await view(a);
          const next: AiPermissionsSetting = {
            preset: req.preset as AiPermissionPreset,
            custom: { ...before.setting.custom, ...req.custom },
          };
          // The settings service validates the value (settings.ts) as the caller's own.
          await settings.putValue({
            idempotencyKey: req.idempotencyKey,
            scope: "user",
            key: PREFERENCE_KEYS.permissions,
            value: next,
          });
          const after = await view(a);
          // Ids and counts only (never anything the person typed).
          await recordAudit(a, a.tenantID, {
            action: "assistant.permissions_changed",
            scopePath: a.grantedPaths[0]?.split(".")[0] ?? "academy",
            target: { type: "ai_permissions", id: a.userID ?? "member" },
            changes: [
              {
                field: "preset",
                before: before.setting.preset,
                after: next.preset,
                class: "internal",
              },
              {
                field: "allowed",
                before: before.wire.allowed,
                after: after.wire.allowed,
                class: "internal",
              },
              { field: "off", after: offIds(after.wire), class: "internal" },
            ],
            idempotencyKey: req.idempotencyKey,
          });
          return after.wire;
        },
      );
    }),
);

// --- the academy's ceiling -----------------------------------------------------------------------

/** Owners / admins: whoever may edit the academy's AI settings (the engine's own answer). */
async function assertAcademyManager(a: AuthData): Promise<void> {
  await assertOpen(a);
  if (!(await ai.aiSettings()).canManage)
    throw coded.permissionDenied(
      "assistant_only_academys_owners_and_admins_can_change",
      "only the academy's owners and admins can change this",
    );
}

const featuresWire = (f: AiAcademyFeatures): AcademyFeaturesWire => ({ ...f });

export const academyAiFeatures = api(
  { expose: true, sensitive: true, auth: true, method: "GET", path: "/assistant/academy-features" },
  async (): Promise<AcademyFeaturesResponse> =>
    guard(async () => {
      const a = tenantCaller();
      await assertAcademyManager(a);
      return { features: featuresWire(await academyFeatures(a.tenantID)) };
    }),
);

/** Only the switches to change. */
export interface AcademyFeaturesPatch {
  chat?: boolean;
  familyBilling?: boolean;
  studio?: boolean;
  scheduledBriefs?: boolean;
  webSearch?: boolean;
  uiTools?: boolean;
  guides?: boolean;
}

interface SetAcademyFeaturesRequest {
  idempotencyKey: Header<"Idempotency-Key">;
  features: AcademyFeaturesPatch;
}

export const setAcademyAiFeatures = api(
  { expose: true, sensitive: true, auth: true, method: "PUT", path: "/assistant/academy-features" },
  async (req: SetAcademyFeaturesRequest): Promise<AcademyFeaturesResponse> =>
    guard(async () => {
      const a = tenantCaller();
      await assertAcademyManager(a);
      const changes = Object.entries(req.features ?? {}).filter(([, v]) => v !== undefined);
      if (!changes.length)
        throw coded.invalidArgument(
          "assistant_choose_something_to_change",
          "Choose something to change",
        );
      for (const [k, v] of changes)
        if (!AI_ACADEMY_FEATURES.includes(k as keyof AiAcademyFeatures) || typeof v !== "boolean")
          throw coded.invalidArgument(
            "assistant_unknown_feature_or_value",
            "unknown feature or value",
          );
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "assistantAcademyFeatures",
          key: req.idempotencyKey,
        },
        async () => {
          const before = await academyFeatures(a.tenantID);
          const next = { ...before, ...Object.fromEntries(changes) } as AiAcademyFeatures;
          // The settings service checks settings.tenant.edit again and validates the value.
          await settings.putValue({
            idempotencyKey: req.idempotencyKey,
            scope: "tenant",
            key: ACADEMY_FEATURES_KEY,
            value: next,
          });
          const changed = AI_ACADEMY_FEATURES.filter((k) => before[k] !== next[k]);
          if (changed.length)
            await recordAudit(a, a.tenantID, {
              action: "assistant.academy_features_changed",
              scopePath: a.grantedPaths[0]?.split(".")[0] ?? "academy",
              target: { type: "ai_academy_features", id: a.tenantID, label: "AI features" },
              changes: changed.map((k) => ({
                field: k,
                before: before[k],
                after: next[k],
                class: "internal",
              })),
              idempotencyKey: req.idempotencyKey,
            });
          return { features: featuresWire(next) };
        },
      );
    }),
);
