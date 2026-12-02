import type { AiConnectorAreaScope } from "@academorix/domain";
import { resolvePermissions } from "@academorix/iam";
import { config, settings } from "~encore/clients";

import type { AuthData } from "../../../../../../platform/service-kit/auth-data";
import { toIamGrants } from "../../../../../../platform/service-kit/authz";
import { GENERATED_TOOLS } from "../../assistant/generated/tool-table";
import { callerIsMinorAthlete } from "../../ai_consent/functions/minors.function";
import { aiPermissionsFor } from "../../sidekick/actions/permissions.action";
import { aiRoleExcluded } from "../../ai_consent/functions/role-rule.function";
import { policyGeneratedToolsFor } from "../../ai_consent/functions/policy/store";
import {
  GENERATED_TOOLS_ON_KEY,
  parseGeneratedToolsOn,
} from "../../sidekick/functions/settings.function";
import {
  GENERATED_TOOLS_FLAG,
  offeredGeneratedTools,
  type GeneratedGate,
  type GeneratedToolSpec,
} from "./generated";

/*
 * The gate of the generated AI tools (ACA-2721), read from the session on every use: never cached,
 * never from tool input or message text. The academy is the session's (`a.tenantID`, set by
 * identity.switchTenant or the academy host's hint checked against the caller's memberships,
 * AGENTS.md rule 10); a connector call passes the scopes its grant holds now (connectors.ts).
 *
 *   flagOn        `ai.tools.generated` for this academy (off in production: nothing below is read)
 *   academyOn     the academy's `ai.tools.generated.on` (empty by default: every tool off)
 *   policyOn      the tools the academy's AI policy has on for the caller's roles (ACA-2744; null
 *                 while `ai.policies` is off: no narrowing). A failed read fails the call.
 *   holds         the caller's iam permissions from their AuthData (conditional holds count: the
 *                 endpoint checks the condition on every call)
 *   aiAllowed     the caller's AI permissions in force (null while `ai.permissions` is off)
 *   callerExcluded  an athlete under 18, or a member whose only roles get no AI
 *
 * The MCP server module (ACA-2725) calls `generatedToolsFor` for tools/list and the gate again on
 * each tools/call (generated.ts `runGeneratedRead` / `runGeneratedWrite`).
 */

type Caller = AuthData & { tenantID: string };

/** Everything off: what a caller sees while the flag is off (no other read is made). */
const OFF = (grantScopes: ReadonlySet<AiConnectorAreaScope> | null): GeneratedGate => ({
  callerExcluded: false,
  flagOn: false,
  academyOn: new Set(),
  policyOn: null,
  holds: () => false,
  aiAllowed: null,
  grantScopes,
});

/** The gate for this caller in their session's academy. */
export async function generatedGateFor(
  a: Caller,
  grantScopes: ReadonlySet<AiConnectorAreaScope> | null,
): Promise<GeneratedGate> {
  const { on } = await config.capabilityFlag({ key: GENERATED_TOOLS_FLAG }, { authData: a });
  if (!on) return OFF(grantScopes);
  const [{ entries }, ai, minor, policyTools] = await Promise.all([
    // The whole `ai.` module: the endpoint takes a module prefix, the key is picked below.
    settings.tenantValuesInternal({ tenantId: a.tenantID, prefix: "ai." }),
    aiPermissionsFor(a),
    callerIsMinorAthlete(a),
    policyGeneratedToolsFor(a),
  ]);
  const held = new Set<string>(resolvePermissions(toIamGrants(a), null).list());
  return {
    callerExcluded: minor || aiRoleExcluded(a.grants),
    flagOn: true,
    academyOn: parseGeneratedToolsOn(entries.find((e) => e.key === GENERATED_TOOLS_ON_KEY)?.value),
    policyOn: policyTools === null ? null : new Set(policyTools),
    holds: (p) => held.has(p),
    aiAllowed: ai ? ai.allowed : null,
    grantScopes,
  };
}

/** The generated tools this caller is offered now (tools/list), in table order. */
export async function generatedToolsFor(
  a: Caller,
  grantScopes: ReadonlySet<AiConnectorAreaScope> | null,
): Promise<GeneratedToolSpec[]> {
  return offeredGeneratedTools(GENERATED_TOOLS, await generatedGateFor(a, grantScopes));
}
