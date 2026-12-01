import {
  connectorNow,
  connectorScopesInEffect,
  dataRegion,
  DEFAULT_AI_PERMISSIONS,
  resolveAiPermissions,
  type AiConnectorLayers,
  type AiConnectorNow,
  type AiConnectorScopesInEffect,
  type AiPermissionId,
} from "@academorix/domain";
import { ai, config, tenancy } from "~encore/clients";

import type { AuthData } from "../../../../../../../platform/service-kit/auth-data";
import { holdsAsStaff } from "../../../../../../../platform/service-kit/authz";
import { currentRegion } from "../../../../../../../platform/service-kit/env-config";
import { profileOf } from "../../../chat/functions/profile.function";
import { callerIsMinorAthlete } from "../minors.function";
import {
  academyFeatures,
  aiPermissionsFor,
  audiencesOf,
} from "../../../sidekick/actions/permissions.action";
import { aiRoleExcluded } from "../role-rule.function";
import { staffSwitchOn } from "./switch-store";

/*
 * The four layers of an outside assistant's access (ACA-2716, AI surface plan §5), read on the
 * server for one person in one academy on every use (a consent screen, a grant, each tool call,
 * each OAuth introspection), never cached and never taken from a client:
 *
 *   1. the academy's ceiling   the academy's AI switch (`ai.availability`), its data region (one
 *                              this cell serves, ADR 0046), the family side's switch
 *                              (`ai.connectors.consent`) and the staff side's switch: the flag
 *                              `ai.connectors.staff` AND the owner's academy switch
 *                              (switch-store.ts); the AI feature ceiling is in layer 3's answer
 *   2. the role and grants     the person's server profile (agent/profile.ts) and the iam
 *                              permissions they hold as staff (`holdsAsStaff`); a minor athlete or
 *                              a role with no AI (medical / safeguarding only) is excluded
 *   3. their AI permissions    `aiPermissionsFor` (ceiling ∩ role ∩ choice); while `ai.permissions`
 *                              is off, the default choice (Ask before acting) under the ceiling
 *   4. the grant's scopes      applied by the caller with `grantScopesInEffect` (@academorix/domain)
 *
 * The decision itself is pure (`connectorScopesInEffect` in @academorix/domain); this file only
 * reads. Any read that fails counts as off: a layer that cannot be read never widens access.
 */

/** The family side's flag (guardians and adult athletes). */
export const CONNECTORS_FAMILY_FLAG = "ai.connectors.consent";
/** The staff side's flag (off everywhere; the owner's academy switch must be on as well). */
export const CONNECTORS_STAFF_FLAG = "ai.connectors.staff";

type Caller = AuthData & { tenantID: string };

/** A capability flag for this caller's academy; unreadable = off. */
export async function connectorFlagOn(a: AuthData, key: string): Promise<boolean> {
  return config
    .capabilityFlag({ key }, { authData: a })
    .then((r) => r.on)
    .catch(() => false);
}

/** What another service answers, behind one object so tests can stand in for it. */
export const connectorDeps = {
  /** The academy's data region, from tenancy (null = unknown). */
  tenantRegion: async (tenantID: string): Promise<string | null> =>
    (await tenancy.tenantSummaries({ ids: [tenantID] })).tenants[0]?.dataRegion ?? null,
};

/** Whether the academy's data region is one this cell serves; unknown or unreadable = no. */
export async function connectorRegionServed(tenantID: string): Promise<boolean> {
  const region = await connectorDeps.tenantRegion(tenantID).catch(() => null);
  const facts = region ? dataRegion(region) : undefined;
  return !!facts && facts.status === "live" && facts.id === currentRegion().id;
}

const NOTHING: ReadonlySet<AiPermissionId> = new Set();

/** Layer 3: the AI permissions the person's setting allows under the ceiling; unreadable = none. */
async function aiAllowedFor(a: Caller): Promise<ReadonlySet<AiPermissionId>> {
  try {
    const resolution = await aiPermissionsFor(a);
    if (resolution) return resolution.allowed;
    return resolveAiPermissions({
      setting: DEFAULT_AI_PERMISSIONS,
      features: await academyFeatures(a.tenantID),
      audiences: audiencesOf(profileOf(a)),
    }).allowed;
  } catch {
    return NOTHING;
  }
}

/** Layers 1 to 3 for this caller, every value read from the server now. */
export async function connectorLayers(a: Caller): Promise<AiConnectorLayers> {
  const [aiOn, region, familyOn, staffFlag, staffSwitch, minor, aiAllowed] = await Promise.all([
    ai
      .availability({ authData: a })
      .then((r) => r.on)
      .catch(() => false),
    connectorRegionServed(a.tenantID),
    connectorFlagOn(a, CONNECTORS_FAMILY_FLAG),
    connectorFlagOn(a, CONNECTORS_STAFF_FLAG),
    staffSwitchOn(a.tenantID).catch(() => false),
    // Unreadable age: treated as a minor (no AI), never as an adult.
    callerIsMinorAthlete(a).catch(() => true),
    aiAllowedFor(a),
  ]);
  return {
    switches: { ai: aiOn && region, family: familyOn, staff: staffFlag && staffSwitch },
    profile: profileOf(a),
    excluded: minor || aiRoleExcluded(a.grants),
    staffPermission: (p) => holdsAsStaff(a, p),
    aiAllowed,
  };
}

/** The area scopes in force for this caller now (layers 1 to 3), with the side each comes through. */
export async function connectorScopesFor(a: Caller): Promise<AiConnectorScopesInEffect> {
  return connectorScopesInEffect(await connectorLayers(a));
}

/** Layers 1 to 3 and the staff side's switch, for one stored grant's use (`storedGrantInEffect`). */
export async function connectorNowFor(a: Caller): Promise<AiConnectorNow> {
  return connectorNow(await connectorLayers(a));
}
