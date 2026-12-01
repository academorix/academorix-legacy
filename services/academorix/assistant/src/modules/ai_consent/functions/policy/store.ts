import { withGlobal, withTenant } from "@academorix/db";
import {
  DEFAULT_AI_POLICY,
  DEFAULT_AI_POLICY_CEILING,
  aiPolicyApprovalSourceAllowed,
  aiPolicyBriefFor,
  aiPolicyChannelOn,
  aiPolicyMayConnect,
  aiPolicyRolesOf,
  aiPolicyToolsFor,
  parseAiPolicy,
  parseAiPolicyCeiling,
  type AiApprovalMode,
  type AiPolicy,
  type AiPolicyCeiling,
  type AiPolicyChannel,
} from "@academorix/domain";
import { config, tenancy } from "~encore/clients";

import type { AuthData } from "../../../../../../../platform/service-kit/auth-data";
import { coded } from "../../../../../../../platform/service-kit/errors";
import { authAs } from "../../../../../../../platform/service-kit/synthetic-auth";
import {
  AssistantAiPolicyCeilingRow,
  AssistantAiPolicyRow,
} from "../../../../database/entities/entities";
import { getOrm } from "../../../../database/orm";
import {
  POLICY_CHANNEL_OFF,
  POLICY_FLAG,
  POLICY_ROLE_CANNOT_CONNECT,
  chatPolicyVerdict,
  effectivePolicy,
  type ChatPolicyRefusal,
} from "./rules";

/*
 * The academy's AI policy, read on the server on every call (ACA-2744). Nothing here is cached:
 * a change applies to the next message, tool call, approval press or brief.
 *
 *   aiPolicyFor(a)                 the policy in effect for the caller's academy (session tenant),
 *                                  or null while `ai.policies` is off there (nothing changes then)
 *   assertPolicyConnect(a, ch)     refuse connecting or using channel `ch` (MCP, a chat app) when
 *                                  the channel is off or the caller's roles may not connect
 *   policyChannelOpen(a, ch)       the same, as a yes / no (chat-app sends and presses)
 *   policyChatGate(a, ch, brief)   THE chat-channel gate's check (consent-channels.ts
 *                                  `channelDelivery`): every message and send; fails closed
 *   policyApprovalSourceOpen(a, s) whether an approval from source `s` counts (approval mode)
 *   policyBriefOpen(a)             whether the morning brief may run for the caller
 *   policyGeneratedToolsFor(a)     the generated tools on for the caller's roles, or null while off
 *                                  (no narrowing: ACA-2721's own switches decide alone)
 *   policyApprovalModeFor(a)       the approval mode in effect (ACA-2723 takes the stricter of it
 *                                  and its own `ai.approvals.mode`), or null while off
 *   policyTranscriptDaysFor(t)     the academy's transcript days, or null while off
 *
 * The roles come from the caller's own grants (AuthData), never a client field; the academy from
 * the session; the organization from tenancy. A read that fails fails the caller's operation, and
 * so does a saved policy or ceiling that is not valid (`AiPolicyUnreadableError`): it is never read
 * as the default policy or as no ceiling, which would open up what the academy or its organization
 * switched off. Only a row that was never saved reads as the default.
 */

type Caller = AuthData & { tenantID: string };

const SYSTEM = "Academorix AI policy";

/** Whether `ai.policies` is on for this caller's academy. Unreadable: on (the policy only narrows). */
export async function policyFlagOn(a: AuthData): Promise<boolean> {
  try {
    return (await config.capabilityFlag({ key: POLICY_FLAG }, { authData: a })).on;
  } catch {
    return true;
  }
}

/**
 * Whether `ai.policies` is on in any of these academies (an organization's ceiling: the caller's
 * own session may be outside every academy of the organization).
 */
export async function policyFlagOnInAny(tenantIds: readonly string[]): Promise<boolean> {
  for (const tenantId of tenantIds)
    if (await policyFlagOn(authAs({ tenantID: tenantId, name: SYSTEM }))) return true;
  return false;
}

export interface StoredPolicy {
  policy: AiPolicy;
  /** 0 = never saved (the default policy). */
  version: number;
  updatedAt: string | null;
}

/**
 * The academy's saved policy (the default only when none was saved), read as the academy. A saved
 * row that is not valid throws `AiPolicyUnreadableError`.
 */
export async function storedPolicy(tenantId: string): Promise<StoredPolicy> {
  const row = await withTenant(await getOrm(), { tenantID: tenantId }, (em) =>
    em.findOne(AssistantAiPolicyRow, {}),
  );
  if (!row) return { policy: parseAiPolicy(DEFAULT_AI_POLICY), version: 0, updatedAt: null };
  return {
    policy: parseAiPolicy(row.policy),
    version: row.version,
    updatedAt: row.updatedAt.toISOString(),
  };
}

/** The organization an academy belongs to (tenancy decides), or null. */
export async function organizationOf(tenantId: string): Promise<string | null> {
  return (await tenancy.academyOrganization({ tenantId })).accountId;
}

export interface StoredCeiling {
  ceiling: AiPolicyCeiling;
  /** 0 = never saved (no ceiling). */
  version: number;
  updatedAt: string | null;
}

/**
 * An organization's saved ceiling (no ceiling only when there is no organization or none was
 * saved). A saved row that is not valid throws `AiPolicyUnreadableError`.
 */
export async function storedCeiling(accountId: string | null): Promise<StoredCeiling> {
  const none: StoredCeiling = {
    ceiling: parseAiPolicyCeiling(DEFAULT_AI_POLICY_CEILING),
    version: 0,
    updatedAt: null,
  };
  if (!accountId) return none;
  const row = await withGlobal(await getOrm(), (em) =>
    em.findOne(AssistantAiPolicyCeilingRow, { accountId }),
  );
  if (!row) return none;
  return {
    ceiling: parseAiPolicyCeiling(row.ceiling),
    version: row.version,
    updatedAt: row.updatedAt.toISOString(),
  };
}

/** The policy in effect for an academy (the flag is not read here). */
export async function effectivePolicyOf(tenantId: string): Promise<AiPolicy> {
  const [stored, ceiling] = await Promise.all([
    storedPolicy(tenantId),
    organizationOf(tenantId).then(storedCeiling),
  ]);
  return effectivePolicy(stored.policy, ceiling.ceiling);
}

/** The policy in effect for the caller's academy, or null while `ai.policies` is off there. */
export async function aiPolicyFor(a: Caller): Promise<AiPolicy | null> {
  if (!(await policyFlagOn(a))) return null;
  return effectivePolicyOf(a.tenantID);
}

/** The same for a job that runs without a person (the transcript purge). */
export async function aiPolicyForTenant(tenantId: string): Promise<AiPolicy | null> {
  return aiPolicyFor({ ...authAs({ tenantID: tenantId, name: SYSTEM }), tenantID: tenantId });
}

/** Why the policy refuses this caller on channel `channel`, or null (also null while off). */
export async function policyConnectRefusal(
  a: Caller,
  channel: AiPolicyChannel,
): Promise<"channel_off" | "role_cannot_connect" | null> {
  const p = await aiPolicyFor(a);
  if (!p) return null;
  if (!aiPolicyChannelOn(p, channel)) return "channel_off";
  if (!aiPolicyMayConnect(p, aiPolicyRolesOf(a.grants))) return "role_cannot_connect";
  return null;
}

/** Refuse connecting or using `channel` when the academy's policy does not allow it. */
export async function assertPolicyConnect(a: Caller, channel: AiPolicyChannel): Promise<void> {
  const refusal = await policyConnectRefusal(a, channel);
  if (refusal === "channel_off")
    throw coded.failedPrecondition("assistant_policy_channel_off", POLICY_CHANNEL_OFF);
  if (refusal === "role_cannot_connect")
    throw coded.permissionDenied(
      "assistant_policy_role_cannot_connect",
      POLICY_ROLE_CANNOT_CONNECT,
    );
}

/** Whether the policy lets this caller use `channel` (true while `ai.policies` is off). */
export async function policyChannelOpen(a: Caller, channel: AiPolicyChannel): Promise<boolean> {
  return (await policyConnectRefusal(a, channel)) === null;
}

/**
 * THE chat-channel gate's policy check (`chatPolicyVerdict`): every inbound message and every
 * send on a chat channel, the brief's email included. Null while `ai.policies` is off. A policy or
 * ceiling that can't be read closes the channel (`channel_off`): the gate refuses, never the open
 * default.
 */
export async function policyChatGate(
  a: Caller,
  channel: AiPolicyChannel,
  brief: boolean,
): Promise<ChatPolicyRefusal | null> {
  let p: AiPolicy | null;
  try {
    p = await aiPolicyFor(a);
  } catch {
    return "channel_off";
  }
  return chatPolicyVerdict(p, channel, aiPolicyRolesOf(a.grants), brief);
}

/** Whether an approval from `source` counts under the academy's approval mode. */
export async function policyApprovalSourceOpen(a: Caller, source: unknown): Promise<boolean> {
  const p = await aiPolicyFor(a);
  if (!p) return true;
  return typeof source === "string" && aiPolicyApprovalSourceAllowed(p, source);
}

/** Whether the morning brief may run for this caller (true while `ai.policies` is off). */
export async function policyBriefOpen(a: Caller): Promise<boolean> {
  const p = await aiPolicyFor(a);
  return !p || aiPolicyBriefFor(p, aiPolicyRolesOf(a.grants));
}

/** Whether channel `channel` may carry anything here (no role check; true while off). */
export async function policyChannelOnFor(a: Caller, channel: AiPolicyChannel): Promise<boolean> {
  const p = await aiPolicyFor(a);
  return !p || aiPolicyChannelOn(p, channel);
}

/**
 * The generated tools on for this caller's roles, or null while `ai.policies` is off. With it on,
 * none an admin has not picked for one of the caller's roles (opt-in, ADR 0054): the generated
 * tools (ACA-2721, agent/tools/generated-gate.ts) offer only these, on top of their own switches.
 */
export async function policyGeneratedToolsFor(a: Caller): Promise<string[] | null> {
  const p = await aiPolicyFor(a);
  return p ? aiPolicyToolsFor(p, aiPolicyRolesOf(a.grants)) : null;
}

/** The approval mode in effect (with the organization's ceiling), or null while off. */
export async function policyApprovalModeFor(a: Caller): Promise<AiApprovalMode | null> {
  return (await aiPolicyFor(a))?.approvalMode ?? null;
}

/** The academy's transcript days, or null while `ai.policies` is off there. */
export async function policyTranscriptDaysFor(tenantId: string): Promise<number | null> {
  return (await aiPolicyForTenant(tenantId))?.transcriptDays ?? null;
}
