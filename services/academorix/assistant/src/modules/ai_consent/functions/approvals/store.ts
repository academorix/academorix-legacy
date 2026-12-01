import { randomUUID } from "node:crypto";

import { fromPublicId, withTenant } from "@academorix/db";
import type { InferEntity } from "@mikro-orm/core";
import { appMeta } from "encore.dev";
import { secret } from "encore.dev/config";
import { config } from "~encore/clients";

import type { AuthData } from "../../../../../../../platform/service-kit/auth-data";
import { presentSecret, readAppSecret } from "../../../../../../../platform/service-kit/secrets";
import { recordAudit } from "../../../assistant/functions/audit-publish.function";
import { pendingApprovalOf } from "../../../chat/services/chat-agent.service";
import { specialTerms } from "../../../capabilities/functions/checks.function";
import { dropConfirmation, pressConfirmation } from "../../../chat/services/confirmations.service";
import { AssistantApprovalSetRow } from "../../../../database/entities/entities";
import { getOrm } from "../../../../database/orm";
import { policyApprovalSourceOpen, policyChannelOpen } from "../policy/store";
import { contactDetailsIn } from "../security/exfiltration-rules";
import type { AssistantChannel } from "../security/channel-rules";
import { CONTROL_CHANNELS, type ControlAction, type ControlOutcome } from "./control-rule";
import { assistantApprovalDecided } from "./events";
import { approvalLinkKeyFrom } from "./link-signature";
import {
  issueControls,
  peekControl,
  redeemControl,
  viewLink,
  type ApprovalAuditEvent,
  type ApprovalDeps,
  type IssueInput,
  type IssueResult,
  type LinkView,
  type RedeemPress,
  type RedeemResult,
  type StoredSetRow,
} from "./redeem";
import { approvalWords } from "./words";

/*
 * The approval controls' store and wiring (ACA-2724): assistant_approval_sets
 * (29_approval_sets.up.sql, RLS by the caller's academy), the person's paused question
 * (chat-agent.ts), the confirmation store (confirmations.ts), the audit log and the decision topic.
 * The order and the checks are redeem.ts's; nothing here decides.
 *
 * The channel adapters call `issueApprovalControls` when a question pauses on a write (ACA-2735
 * WhatsApp, ACA-2737 Telegram, ACA-2739 Apple, ACA-2738 email) and `redeemApprovalControl` with a
 * press read from the channel's reply fields (never its text), as the linked person (the channel
 * link names the academy and the member, AGENTS.md rule 10). The email page calls the link
 * endpoints (approvals/api.ts) as the signed-in member. Each refuses while the channel's flag
 * (`ai.channels.<channel>`, off in production) is off for the academy.
 *
 * The email link key is the application secret `AssistantApprovalLinkKey` (value set by a human per
 * environment). Local runs and tests use a fixed, obviously non-secret development key; anywhere
 * else an unset key (empty, or the reserved "unset" while the feature is off, ACA-2736) offers no
 * email links (the email then says to approve in the app): link-signature.ts `approvalLinkKeyFrom`.
 */

type Caller = AuthData & { tenantID: string; userID: string };

const linkKeySecret = secret("AssistantApprovalLinkKey");

let testLinkKey: string | null | undefined;
/** Tests only: the link key to use (null = unset), or undefined for the environment's. */
export function setApprovalLinkKeyForTests(k: string | null | undefined): void {
  testLinkKey = k;
}

function linkKey(): string | null {
  if (testLinkKey !== undefined) return presentSecret(testLinkKey) ?? null;
  return approvalLinkKeyFrom(readAppSecret(linkKeySecret), appMeta().environment);
}

const scopePath = (a: AuthData) => a.grantedPaths[0]?.split(".")[0] ?? "academy";

const channelOf = (v: string): AssistantChannel | null =>
  CONTROL_CHANNELS.find((c) => c === v) ?? null;

function rowToSet(r: InferEntity<typeof AssistantApprovalSetRow>): StoredSetRow | null {
  const channel = channelOf(r.channel);
  if (!channel) return null;
  return {
    id: r.id,
    tenantId: r.tenantId,
    userId: r.userId,
    channel,
    senderHash: r.senderHash,
    approveHash: r.approveHash,
    changeHash: r.changeHash,
    cancelHash: r.cancelHash,
    expiresAt: r.expiresAt.getTime(),
    usedAt: r.usedAt ? r.usedAt.getTime() : null,
    turnId: r.turnId,
    toolCallId: r.toolCallId,
    tool: r.tool,
    confirmationHash: r.confirmationHash,
    locale: r.locale,
    preview:
      typeof r.previewTitle !== "string"
        ? null
        : {
            title: r.previewTitle,
            lines: (r.previewLines ?? []).filter((l): l is string => typeof l === "string"),
            amount:
              typeof r.previewAmountMinor === "number" && r.previewCurrency
                ? { amountMinor: r.previewAmountMinor, currency: r.previewCurrency }
                : null,
          },
  };
}

const decidedAction = (o: ControlOutcome): string =>
  o === "approved"
    ? "assistant.approval_approved"
    : o === "change"
      ? "assistant.approval_changed"
      : "assistant.approval_cancelled";

async function audit(a: Caller, e: ApprovalAuditEvent): Promise<void> {
  await recordAudit(a, a.tenantID, {
    action: e.kind === "decided" ? decidedAction(e.outcome) : "assistant.approval_refused",
    // A set is decided once; a refusal is one fact per press.
    ...(e.kind === "decided" ? { dedupeKey: `assistant-approval:${e.setId}` } : {}),
    scopePath: scopePath(a),
    target: { type: "ai_approval", id: e.setId, label: e.tool },
    changes: [
      { field: "channel", after: e.channel, class: "internal" },
      { field: "tool", after: e.tool, class: "internal" },
      e.kind === "decided"
        ? { field: "outcome", after: e.outcome, class: "internal" }
        : { field: "reason", after: e.reason, class: "internal" },
    ],
  });
}

/** The wiring redeem.ts runs on. Exported for the Encore tests. */
export const approvalDeps: ApprovalDeps<Caller> = {
  now: () => Date.now(),
  personOf: (a) => ({ tenantId: a.tenantID, userId: a.userID }),
  insertSet: async (a, row) => {
    const id = randomUUID();
    await withTenant(await getOrm(), { tenantID: a.tenantID }, async (em) => {
      // The sweep and member erasure visit every academy listed here.
      await em.execute(
        "INSERT INTO known_tenants (tenant_id, first_seen_at) VALUES (?, now()) ON CONFLICT DO NOTHING",
        [fromPublicId("tenant", a.tenantID)],
      );
      em.create(AssistantApprovalSetRow, {
        id,
        tenantId: a.tenantID,
        userId: a.userID,
        channel: row.channel,
        senderHash: row.senderHash,
        turnId: row.turnId,
        toolCallId: row.toolCallId,
        tool: row.tool,
        confirmationHash: row.confirmationHash,
        approveHash: row.approveHash,
        changeHash: row.changeHash,
        cancelHash: row.cancelHash,
        locale: row.locale,
        previewTitle: row.preview.title,
        previewLines: [...row.preview.lines],
        previewAmountMinor: row.preview.amount?.amountMinor ?? null,
        previewCurrency: row.preview.amount?.currency ?? null,
        createdAt: new Date(row.createdAt),
        expiresAt: new Date(row.expiresAt),
        usedAt: null,
        outcome: null,
      });
      await em.flush();
    });
    return id;
  },
  findSet: async (a, idHash) => {
    const r = await withTenant(await getOrm(), { tenantID: a.tenantID }, (em) =>
      em.findOne(AssistantApprovalSetRow, {
        $or: [{ approveHash: idHash }, { changeHash: idHash }, { cancelHash: idHash }],
      }),
    );
    return r ? rowToSet(r) : null;
  },
  takeSet: async (a, setId, outcome, now) => {
    // One statement: of two presses racing, only one updates the row.
    const n = await withTenant(await getOrm(), { tenantID: a.tenantID }, (em) =>
      em.nativeUpdate(
        AssistantApprovalSetRow,
        { id: setId, usedAt: null, expiresAt: { $gt: new Date(now) } },
        {
          usedAt: new Date(now),
          outcome,
          previewTitle: null,
          previewLines: null,
          previewAmountMinor: null,
          previewCurrency: null,
        },
      ),
    );
    return n === 1;
  },
  pendingApproval: (a, turnId) => pendingApprovalOf(a, turnId),
  press: (a, token, source, channel) => pressConfirmation(a, token, source, channel),
  drop: (a, token) => dropConfirmation(a, token),
  audit,
  publish: async (a, d) => {
    await assistantApprovalDecided.publish({
      version: 1,
      dedupeKey: d.setId,
      tenantId: a.tenantID,
      userId: a.userID,
      channel: d.channel,
      setId: d.setId,
      turnId: d.turnId,
      toolCallId: d.toolCallId,
      outcome: d.outcome,
      decidedAt: new Date().toISOString(),
    });
  },
  linkKey,
  heldReasons: (text) => [
    ...(contactDetailsIn(text).length ? ["contact_details"] : []),
    ...(specialTerms(text).length ? ["special_category"] : []),
  ],
};

/**
 * Whether the assistant may answer in this chat app for the caller's academy: the channel's flag
 * (`ai.channels.*`), then the academy's AI policy (ACA-2744), read on every call: the channel on,
 * the caller's role may link it, and approvals outside the app allowed. Unreadable: no.
 */
export async function channelOn(a: Caller, channel: AssistantChannel): Promise<boolean> {
  try {
    if (!(await config.capabilityFlag({ key: `ai.channels.${channel}` }, { authData: a })).on)
      return false;
    return (
      (await policyChannelOpen(a, channel)) && (await policyApprovalSourceOpen(a, "channel_button"))
    );
  } catch {
    return false;
  }
}

/**
 * Draw and store the approval controls for a question paused on a write in a chat app. While the
 * channel is off for the academy, no controls: approve in the app.
 */
export async function issueApprovalControls(a: Caller, input: IssueInput): Promise<IssueResult> {
  if (!(await channelOn(a, input.channel)))
    return { kind: "in_app", text: approvalWords(input.locale).inApp, reason: "invalid" };
  return issueControls(approvalDeps, a, input);
}

/**
 * Redeem one press as the linked person. While the channel is off for the academy, every press
 * answers the fixed expired message and nothing is read.
 */
export async function redeemApprovalControl(a: Caller, press: RedeemPress): Promise<RedeemResult> {
  if (!(await channelOn(a, press.channel)))
    return { kind: "refused", reason: "unknown", reply: approvalWords(press.locale).expired };
  return redeemControl(approvalDeps, a, press);
}

/**
 * ACA-2737: which control a press would be, as the linked person, without taking it (null while the
 * channel is off, or when the press would be refused). Reads only.
 */
export async function peekApprovalControl(
  a: Caller,
  press: RedeemPress,
): Promise<ControlAction | null> {
  if (!(await channelOn(a, press.channel))) return null;
  return peekControl(approvalDeps, a, press);
}

/** The email page's read (approvals/api.ts). */
export async function viewApprovalLink(
  a: Caller,
  link: { id: unknown; signature: unknown; locale?: string | null },
): Promise<LinkView> {
  if (!(await channelOn(a, "email")))
    return { state: "closed", message: approvalWords(link.locale).expired };
  return viewLink(approvalDeps, a, link);
}
