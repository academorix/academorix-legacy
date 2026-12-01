import { randomBytes } from "node:crypto";

import type { AuthData } from "../../lib/auth-data";
import { confirmations } from "./cache";
import { policyApprovalSourceOpen } from "./policy/store";
import {
  CONFIRM_MS,
  confirmationApproved,
  confirmationMatches,
  confirmedWrite,
  pressAllowed,
  type ConfirmBinding,
  type ConfirmChannel,
  type ConfirmedWrite,
} from "./confirm-rule";

export {
  assertConfirmed,
  canonicalArgs,
  CONFIRM_MS,
  confirmationMatches,
  NOT_CONFIRMED,
  writeKey,
  type ConfirmBinding,
  type ConfirmChannel,
  type ConfirmedWrite,
} from "./confirm-rule";

/*
 * Write confirmations shared by the MCP billing tools and the chat agent (spec 058 E.42;
 * docs/plans/ai-assistant-phases-2026-11-11.md §2.5, C16). A write tool never runs on the model's
 * say-so: the server previews it, issues a single-use token bound to the person (tenant + user),
 * the channel (`mcp` | `chat`), the tool, the exact arguments (canonical JSON), the resolved write
 * (record ids) and, in chat, the question and the model's tool call; the write runs only when
 * that token comes back from the person (the press on the chat's approval card), within 15
 * minutes, once. The token never enters a model's context in chat. On MCP the model holds the
 * token, so it proves nothing by itself (threat SA, docs/security/threat-model-ai-surface.md): the
 * write runs only after `pressConfirmation` recorded the person's approval from a control the
 * model can't operate (security/approval-source.ts). The pure rules are in confirm-rule.ts.
 */

type Caller = AuthData & { tenantID: string; userID: string };

/** Issue a token for a previewed write (the person's own, 15 minutes, single use). */
export async function issueConfirmation(
  a: Caller,
  b: ConfirmBinding,
): Promise<{ token: string; expiresAt: number }> {
  const token = randomBytes(18).toString("base64url");
  const expiresAt = Date.now() + CONFIRM_MS;
  await confirmations.set(
    { tenant: a.tenantID, user: a.userID, token },
    {
      channel: b.channel,
      tool: b.tool,
      args: b.args,
      subject: b.subject,
      turnId: b.turnId ?? null,
      toolCallId: b.toolCallId ?? null,
      expiresAt,
    },
  );
  return { token, expiresAt };
}

/**
 * The confirmed write once for a valid, unused token for exactly this binding (the token is then
 * gone); null otherwise (unknown, used, expired, another person / channel / tool / arguments /
 * question / tool call).
 */
export async function consumeConfirmation(
  a: Caller,
  token: string | undefined | null,
  b: ConfirmBinding,
): Promise<ConfirmedWrite | null> {
  if (!token || typeof token !== "string" || token.length > 64) return null;
  const key = { tenant: a.tenantID, user: a.userID, token };
  const found = await confirmations.get(key).catch(() => undefined);
  // A mismatch leaves the token for the right arguments (the MCP client may correct a call), and
  // an unapproved MCP token stays waiting for the person's press.
  if (!confirmationMatches(found, b, Date.now()) || !confirmationApproved(found)) return null;
  // Single use, atomically: of two presses racing, only the one that takes the value runs.
  const taken = await confirmations.getAndDelete(key).catch(() => undefined);
  if (!confirmationMatches(taken, b, Date.now()) || !confirmationApproved(taken)) return null;
  return confirmedWrite(token, b);
}

/**
 * Where a presented token stands for exactly this binding: `none` (unknown, used, expired or for
 * something else), `waiting` (the person hasn't approved it yet) or `approved` (the next
 * `consumeConfirmation` runs the write). Reads only.
 */
export async function confirmationState(
  a: Caller,
  token: string | undefined | null,
  b: ConfirmBinding,
): Promise<"none" | "waiting" | "approved"> {
  if (!token || typeof token !== "string" || token.length > 64) return "none";
  const found = await confirmations
    .get({ tenant: a.tenantID, user: a.userID, token })
    .catch(() => undefined);
  if (!confirmationMatches(found, b, Date.now())) return "none";
  return confirmationApproved(found) ? "approved" : "waiting";
}

/**
 * Record the person's approval of their own pending write, from a control the model can't
 * operate (the in-app approval list, an MCP elicitation form, a channel button, a push): ACA-2723
 * and ACA-2724 call this from those controls. False when the token is not this person's, has
 * expired, was already pressed, needs no press (chat), belongs to another channel than the one the
 * control names (`channel`, ACA-2724 approvals/store.ts), or the source is one the model could
 * produce (tool input, chat text, model text, a typed channel message).
 */
export async function pressConfirmation(
  a: Caller,
  token: string,
  source: unknown,
  channel?: ConfirmChannel,
): Promise<boolean> {
  if (!token || typeof token !== "string" || token.length > 64) return false;
  // ACA-2744: the academy's approval mode, read on every press (app_only and off: a press in the
  // app only). A failed read refuses the press.
  if (!(await policyApprovalSourceOpen(a, source).catch(() => false))) return false;
  const key = { tenant: a.tenantID, user: a.userID, token };
  const found = await confirmations.get(key).catch(() => undefined);
  if (!found || !pressAllowed(found, source, Date.now(), channel)) return false;
  await confirmations.set(key, { ...found, pressedBy: source });
  return true;
}

/** Drop a token the person declined (best effort; it would expire anyway). */
export async function dropConfirmation(a: Caller, token: string): Promise<void> {
  await confirmations.delete({ tenant: a.tenantID, user: a.userID, token }).catch(() => undefined);
}
