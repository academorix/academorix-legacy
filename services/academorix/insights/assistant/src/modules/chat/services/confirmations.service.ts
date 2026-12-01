import { randomBytes } from "node:crypto";

import type { AuthData } from "#lib/auth-data";
import { confirmations } from "../../../infra/cache";
import {
  CONFIRM_MS,
  confirmationMatches,
  confirmedWrite,
  type ConfirmBinding,
  type ConfirmedWrite,
} from "../functions/confirm-rule.function";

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
} from "../functions/confirm-rule.function";

/*
 * Write confirmations shared by the MCP billing tools and the chat agent (spec 058 E.42;
 * cbc6fc6270:docs/plans/ai-assistant-phases-2026-11-11.md §2.5, C16). A write tool never runs on the model's
 * say-so: the server previews it, issues a single-use token bound to the person (tenant + user),
 * the channel (`mcp` | `chat`), the tool, the exact arguments (canonical JSON), the resolved write
 * (record ids) and, in chat, the question and the model's tool call; the write runs only when
 * that token comes back from the person (the MCP client's second call, or the press on the chat's
 * approval card), within 15 minutes, once. The token never enters a model's context in chat. The
 * pure rules are in confirm-rule.ts.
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
  // A mismatch leaves the token for the right arguments (the MCP client may correct a call).
  if (!confirmationMatches(found, b, Date.now())) return null;
  // Single use, atomically: of two presses racing, only the one that takes the value runs.
  const taken = await confirmations.getAndDelete(key).catch(() => undefined);
  if (!confirmationMatches(taken, b, Date.now())) return null;
  return confirmedWrite(token, b);
}

/** Drop a token the person declined (best effort; it would expire anyway). */
export async function dropConfirmation(a: Caller, token: string): Promise<void> {
  await confirmations.delete({ tenant: a.tenantID, user: a.userID, token }).catch(() => undefined);
}
