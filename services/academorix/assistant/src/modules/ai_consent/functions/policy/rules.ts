import {
  AI_POLICY_TRANSCRIPT_MAX_DAYS,
  AI_POLICY_TRANSCRIPT_MIN_DAYS,
  aiPolicyAboveCeiling,
  aiPolicyChannelOn,
  aiPolicyMayConnect,
  applyAiPolicyCeiling,
  type AiApprovalMode,
  type AiGeneratedToolKind,
  type AiGeneratedToolsCeiling,
  type AiPolicy,
  type AiPolicyCeiling,
  type AiPolicyChannel,
  type AiPolicyRole,
} from "@academorix/domain";

import { generatedToolRefusal, type GeneratedToolSpec } from "../../../agent/functions/generated";
import { GENERATED_TOOLS } from "../../../assistant/generated/tool-table";

/*
 * The academy's AI policy on the server (ACA-2744): pure parts. The policy's shape and its
 * decisions are @academorix/domain `ai-policy.ts`; this file adds what only the server knows (the
 * generated tools an admin can switch on by role, the wire shapes) and the fixed words.
 */

export const POLICY_FLAG = "ai.policies";

export const POLICY_UNAVAILABLE = "AI policies aren't available here";
export const POLICY_INVALID = "The AI policy isn't valid";
export const POLICY_ABOVE_CEILING =
  "Your organization doesn't allow part of this AI policy. Choose within its limits.";
export const POLICY_CHANGED_ELSEWHERE =
  "Someone changed the AI policy since you opened it. Reload to see their change.";
export const POLICY_NOTHING_TO_CHANGE = "Choose something to change";
export const POLICY_CHANNEL_OFF = "Your academy's AI policy has this channel switched off";
export const POLICY_ROLE_CANNOT_CONNECT =
  "Your academy's AI policy doesn't let your role connect an assistant here";
export const CEILING_INVALID = "The AI ceiling isn't valid";

/**
 * The generated tools an admin can switch on by role: ACA-2721's table (`pnpm academorix gen ai-tool-table`),
 * each row checked against the safety lines again here (`generatedToolRefusal`), so a row the
 * lines refuse can never be stored in a policy, whatever the table says.
 */
export const POLICY_TOOLS: readonly GeneratedToolSpec[] = GENERATED_TOOLS.filter(
  (spec) => generatedToolRefusal(spec) === null,
);

const TOOL_KIND: ReadonlyMap<string, AiGeneratedToolKind> = new Map(
  POLICY_TOOLS.map((spec) => [spec.name, spec.kind]),
);

/** A generated tool's kind, or null when it is no tool an admin can switch on. */
export function generatedToolKind(name: string): AiGeneratedToolKind | null {
  return TOOL_KIND.get(name) ?? null;
}

/** The policy in effect: the academy's choice inside its organization's ceiling. */
export function effectivePolicy(policy: AiPolicy, ceiling: AiPolicyCeiling): AiPolicy {
  return applyAiPolicyCeiling(policy, ceiling, generatedToolKind);
}

/** The parts of a chosen policy its ceiling does not allow (field codes). */
export function policyLocks(policy: AiPolicy, ceiling: AiPolicyCeiling): string[] {
  return aiPolicyAboveCeiling(policy, ceiling, generatedToolKind).map((l) => l.field);
}

/**
 * The transcript cutoff for one academy: the platform window, shortened by the academy's policy
 * (never lengthened: the policy range ends at 90 days and the window may be longer).
 */
/** Why the policy closes a chat channel to a person, or null. */
export type ChatPolicyRefusal = "channel_off" | "role_cannot_connect";

/**
 * THE chat-channel gate's policy verdict (consent-channels.ts `channelDelivery`, every inbound
 * message and every send on WhatsApp, Telegram, email and Apple Messages): the channel must be
 * on, and a conversation needs one of the person's roles to be one that may connect. A morning
 * brief checks the channel only: who gets the brief is the policy's brief roles
 * (`policyBriefOpen`, read by the runner and the settings). `policy` null = `ai.policies` off.
 */
export function chatPolicyVerdict(
  policy: AiPolicy | null,
  channel: AiPolicyChannel,
  roles: readonly AiPolicyRole[],
  brief: boolean,
): ChatPolicyRefusal | null {
  if (!policy) return null;
  if (!aiPolicyChannelOn(policy, channel)) return "channel_off";
  if (!brief && !aiPolicyMayConnect(policy, roles)) return "role_cannot_connect";
  return null;
}

export function transcriptCutoff(windowCutoff: Date, now: Date, policyDays: number | null): Date {
  if (policyDays === null) return windowCutoff;
  const days = Math.min(
    AI_POLICY_TRANSCRIPT_MAX_DAYS,
    Math.max(AI_POLICY_TRANSCRIPT_MIN_DAYS, Math.floor(policyDays)),
  );
  const policyCutoff = new Date(now.getTime() - days * 86_400_000);
  return policyCutoff > windowCutoff ? policyCutoff : windowCutoff;
}

// --- wire shapes (explicit: the Encore parser reads them) ----------------------------------------
// What the server answers is typed with the domain's unions; what a client sends is plain strings,
// so a bad value gets this service's own refusal (`assistant_policy_invalid`), never a parse error.

export interface AiPolicyChannelsWire {
  mcp: boolean;
  whatsapp: boolean;
  telegram: boolean;
  email: boolean;
  apple: boolean;
}

export interface AiPolicyChannelsPatchWire {
  mcp?: boolean;
  whatsapp?: boolean;
  telegram?: boolean;
  email?: boolean;
  apple?: boolean;
}

export interface AiPolicyRoleToolsWire {
  role: AiPolicyRole;
  /** Generated tool names. */
  tools: string[];
}

/** A client's tools entry: plain strings, checked by the server. */
export interface AiPolicyRoleToolsInputWire {
  /** owner | admin | finance | front_desk | coach | guardian | athlete */
  role: string;
  /** Generated tool names. */
  tools: string[];
}

export interface AiPolicyBriefWire {
  enabled: boolean;
  roles: AiPolicyRole[];
}

export interface AiPolicyWire {
  channels: AiPolicyChannelsWire;
  connectRoles: AiPolicyRole[];
  tools: AiPolicyRoleToolsWire[];
  /** ACA-2723's words: elicitation_or_app | app_only | off */
  approvalMode: AiApprovalMode;
  brief: AiPolicyBriefWire;
  transcriptDays: number;
}

export interface AiPolicyCeilingWire {
  channels: AiPolicyChannelsWire;
  connectRoles: AiPolicyRole[];
  generatedTools: AiGeneratedToolsCeiling;
  /** The most open mode an academy may choose. */
  approvalMode: AiApprovalMode;
  brief: boolean;
  transcriptDaysMax: number;
}

/** A client's whole ceiling: plain strings, checked by the server (`validateAiPolicyCeiling`). */
export interface AiPolicyCeilingInputWire {
  channels: AiPolicyChannelsWire;
  connectRoles: string[];
  /** off | reads | reads_and_acts */
  generatedTools: string;
  /** elicitation_or_app | app_only | off */
  approvalMode: string;
  brief: boolean;
  transcriptDaysMax: number;
}

export interface GeneratedToolWire {
  name: string;
  /** The catalogue's service (`attendance`). */
  service: string;
  kind: AiGeneratedToolKind;
}

export const policyWire = (p: AiPolicy): AiPolicyWire => ({
  channels: { ...p.channels },
  connectRoles: [...p.connectRoles],
  tools: p.tools.map((t) => ({ role: t.role, tools: [...t.tools] })),
  approvalMode: p.approvalMode,
  brief: { enabled: p.brief.enabled, roles: [...p.brief.roles] },
  transcriptDays: p.transcriptDays,
});

export const ceilingWire = (c: AiPolicyCeiling): AiPolicyCeilingWire => ({
  channels: { ...c.channels },
  connectRoles: [...c.connectRoles],
  generatedTools: c.generatedTools,
  approvalMode: c.approvalMode,
  brief: c.brief,
  transcriptDaysMax: c.transcriptDaysMax,
});

export const generatedToolsWire = (): GeneratedToolWire[] =>
  POLICY_TOOLS.map((spec) => ({
    name: spec.name,
    service: spec.key.split(".")[0] ?? "",
    kind: spec.kind,
  }));
