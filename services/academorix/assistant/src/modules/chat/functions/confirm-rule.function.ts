import { createHash } from "node:crypto";

import {
  approvalSourceAccepted,
  channelNeedsPress,
  type AcceptedApprovalSource,
} from "../../ai_consent/functions/security/approval-source";
import type { AssistantChannel } from "../../ai_consent/functions/security/channel-rules";

/*
 * The pure rules of write confirmations (confirmations.ts): what a token is bound to, when a
 * stored confirmation matches, and the check every write runs before it calls the owning
 * service. No Encore import, so it is unit-tested directly.
 */

export const CONFIRM_MS = 15 * 60_000;

/**
 * Where a confirmation was issued: `chat` (the in-app approval card, the token's return is the
 * press), `mcp` (an outside assistant), or a chat app the assistant answers in (ACA-2724 approval
 * controls; ACA-2717: a turn on WhatsApp, Telegram, email or Apple binds its cards to its channel).
 * Every channel but `chat` needs a press recorded from an accepted source before the write runs
 * (`channelNeedsPress`).
 */
export type ConfirmChannel = "mcp" | "chat" | AssistantChannel;

export interface ConfirmBinding {
  channel: ConfirmChannel;
  tool: string;
  /** The exact arguments that were previewed (`canonicalArgs`). */
  args: string;
  /**
   * What the write will do, resolved to record ids (`canonicalArgs` of the write's own input,
   * e.g. `BookingArgs`): the write path re-checks it before it runs (`assertConfirmed`).
   */
  subject: string;
  /** chat: the question and the model's tool call the approval card belongs to. */
  turnId?: string | null;
  toolCallId?: string | null;
}

/** A pending confirmation as stored (cache.ts `Confirmation`). */
export interface StoredConfirmation {
  channel: string;
  tool: string;
  args: string;
  subject: string;
  turnId: string | null;
  toolCallId: string | null;
  expiresAt: number;
  /**
   * The control the person approved with, recorded by `pressConfirmation` (confirmations.ts) on a
   * channel whose pending id the model can see (`channelNeedsPress`); absent / null = not yet.
   */
  pressedBy?: string | null;
}

/** The arguments a confirmation is bound to: everything but the token, keys sorted. */
export const canonicalArgs = (args: Record<string, unknown>): string =>
  JSON.stringify(
    Object.keys(args)
      .filter((k) => k !== "confirmationToken" && args[k] !== undefined)
      .sort()
      .map((k) => [k, args[k]]),
  );

/** The write's Idempotency-Key, derived from the single-use token: a retried call replays. */
export const writeKey = (token: string, channel: ConfirmChannel = "mcp"): string =>
  `${channel}-${createHash("sha256").update(token).digest("hex").slice(0, 40)}`;

/** Whether a stored confirmation is this binding's, unexpired. */
export function confirmationMatches(
  found: StoredConfirmation | undefined,
  b: ConfirmBinding,
  now: number,
): boolean {
  if (!found || found.expiresAt < now) return false;
  return (
    found.channel === b.channel &&
    found.tool === b.tool &&
    found.args === b.args &&
    found.subject === b.subject &&
    (found.turnId ?? null) === (b.turnId ?? null) &&
    (found.toolCallId ?? null) === (b.toolCallId ?? null)
  );
}

/**
 * Threat SA (apps/academorix/docs/src/internal/security/threat-model-ai-surface.md): whether a matching confirmation carries the
 * person's approval. In chat the token's return is the in-app press (the model never sees it);
 * on every other channel (MCP today) the model holds the id, so the write also needs a press
 * recorded from an accepted source. A token in tool input is never one.
 */
export function confirmationApproved(found: StoredConfirmation | undefined): boolean {
  if (!found) return false;
  return !channelNeedsPress(found.channel) || approvalSourceAccepted(found.pressedBy);
}

/**
 * Whether a press from this source may be recorded on this stored confirmation now: an accepted
 * source (never tool input, chat text, model text or a typed channel message), a channel that
 * needs one, unexpired, and not pressed already. A control that names its channel (ACA-2724: a
 * WhatsApp button presses only a WhatsApp question's confirmation) presses nothing else.
 */
export function pressAllowed(
  found: StoredConfirmation | undefined,
  source: unknown,
  now: number,
  channel?: string,
): source is AcceptedApprovalSource {
  if (!found || found.expiresAt < now) return false;
  if (!channelNeedsPress(found.channel) || found.pressedBy) return false;
  if (channel !== undefined && found.channel !== channel) return false;
  return approvalSourceAccepted(source);
}

declare const confirmed: unique symbol;

/**
 * A write the person confirmed: only `consumeConfirmation` (confirmations.ts) makes one, and the
 * write functions (agent/tools/billing.ts) take nothing else, so no code path reaches a write
 * without a valid, unused token for exactly these arguments.
 */
export interface ConfirmedWrite {
  readonly token: string;
  readonly binding: ConfirmBinding;
  readonly [confirmed]: true;
}

/** Made only by `consumeConfirmation` after the stored token matched and was deleted. */
export const confirmedWrite = (token: string, b: ConfirmBinding): ConfirmedWrite =>
  Object.freeze({ token, binding: Object.freeze({ ...b }) }) as ConfirmedWrite;

/** Thrown by a write that was handed no confirmation, or one for something else. */
export const NOT_CONFIRMED = "This change needs the person's confirmation first";

/**
 * Inside every write: the confirmation is for this tool and exactly this resolved write. A
 * mismatch throws (the write never runs), whatever the caller passed. Returns the token (for
 * the Idempotency-Key).
 */
export function assertConfirmed(
  c: ConfirmedWrite | null | undefined,
  tool: string,
  subject: Record<string, unknown>,
): string {
  if (!c || typeof c.token !== "string" || !c.token || c.binding?.tool !== tool)
    throw new Error(NOT_CONFIRMED);
  if (c.binding.subject !== canonicalArgs(subject)) throw new Error(NOT_CONFIRMED);
  return c.token;
}
