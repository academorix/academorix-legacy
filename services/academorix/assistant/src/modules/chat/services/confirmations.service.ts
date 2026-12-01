import { randomBytes } from "node:crypto";

import type { AuthData } from "#lib/auth-data";
import { APIError } from "encore.dev/api";
import { warn as logWarn } from "encore.dev/log";

import { withCode } from "../../../../../../platform/service-kit/errors";
import { assertFakesAllowed } from "../../../../../../platform/service-kit/provider-mode";
import { confirmations } from "../../../infra/cache";
import { policyApprovalSourceOpen } from "../../ai_consent/functions/policy/store";
import {
  pressAllowed,
  type ConfirmBinding,
  type ConfirmChannel,
  type ConfirmedWrite,
} from "../functions/confirm-rule.function";
import {
  CONFIRM_UNAVAILABLE,
  consumeIn,
  ConfirmStoreUnavailable,
  issueIn,
  stateIn,
  type ConfirmStore,
} from "../../ai_consent/functions/confirm-store";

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
export { CONFIRM_UNAVAILABLE } from "../../ai_consent/functions/confirm-store";

/*
 * Write confirmations shared by the MCP billing tools and the chat agent (spec 058 E.42;
 * cbc6fc6270:docs/plans/ai-assistant-phases-2026-11-11.md §2.5, C16). A write tool never runs on the model's
 * say-so: the server previews it, issues a single-use token bound to the person (tenant + user),
 * the channel (`mcp` | `chat`), the tool, the exact arguments (canonical JSON), the resolved write
 * (record ids) and, in chat, the question and the model's tool call; the write runs only when
 * that token comes back from the person (the press on the chat's approval card), within 15
 * minutes, once. The token never enters a model's context in chat. On MCP the model holds the
 * token, so it proves nothing by itself (threat SA, apps/academorix/docs/src/internal/security/threat-model-ai-surface.md): the
 * write runs only after `pressConfirmation` recorded the person's approval from a control the
 * model can't operate (security/approval-source.ts). The pure rules are in confirm-rule.ts.
 *
 * ACA-2893: the tokens live on the no-eviction `strictCluster` (cache.ts), so memory pressure can
 * no longer drop one between the preview and the yes. When that cluster is full (or the store
 * fails a read), the write answers `assistant_confirmation_unavailable` (503, retryable): no
 * preview without a stored token, and a confirmed yes is never turned into a fresh preview. The
 * store round trip is confirm-store.ts (pure, unit-tested).
 */

type Caller = AuthData & { tenantID: string; userID: string };

/** Test seam (`encore test` and previews only): run against this store instead of the cache. */
let storeForTest: ConfirmStore | null = null;
export function confirmationStoreForTest(store: ConfirmStore | null): void {
  if (store) assertFakesAllowed("confirmationStoreForTest");
  storeForTest = store;
}
const store = (): ConfirmStore => storeForTest ?? confirmations;

/** The retryable error a write answers when the confirmation store could not hold or check it. */
export const confirmationUnavailable = (): APIError =>
  withCode(APIError.unavailable(CONFIRM_UNAVAILABLE), "assistant_confirmation_unavailable");

/** Whether an error is the store's refusal (any shape it reaches a caller in). */
export const isConfirmationUnavailable = (e: unknown): boolean =>
  e instanceof ConfirmStoreUnavailable ||
  (e instanceof APIError && e.code === "unavailable" && e.message === CONFIRM_UNAVAILABLE);

/**
 * Issue a token for a previewed write (the person's own, 15 minutes, single use). Throws
 * `confirmationUnavailable()` when the store refuses it (the strict cluster is full): the caller
 * shows no preview.
 */
export async function issueConfirmation(
  a: Caller,
  b: ConfirmBinding,
): Promise<{ token: string; expiresAt: number }> {
  try {
    return await issueIn(
      store(),
      { tenant: a.tenantID, user: a.userID },
      randomBytes(18).toString("base64url"),
      b,
      Date.now(),
    );
  } catch (e) {
    if (!(e instanceof ConfirmStoreUnavailable)) throw e;
    // Never the token, the arguments or the person: the channel and tool are enough to act on.
    logWarn("assistant: confirmation not stored (strict cache refused the write)", {
      channel: b.channel,
      tool: b.tool,
    });
    throw confirmationUnavailable();
  }
}

/**
 * The confirmed write once for a valid, unused token for exactly this binding (the token is then
 * gone); null when there is no such confirmation (unknown, used, expired, another person / channel
 * / tool / arguments / question / tool call). A failed store read is not "no such confirmation":
 * it throws `confirmationUnavailable()` and the token stays for the retry.
 */
export async function consumeConfirmation(
  a: Caller,
  token: string | undefined | null,
  b: ConfirmBinding,
): Promise<ConfirmedWrite | null> {
  const o = await consumeIn(store(), { tenant: a.tenantID, user: a.userID }, token, b, Date.now);
  if (o.kind === "confirmed") return o.write;
  if (o.kind === "unavailable") {
    logWarn("assistant: confirmation read failed (strict cache)", {
      channel: b.channel,
      tool: b.tool,
    });
    throw confirmationUnavailable();
  }
  return null;
}

/**
 * Where a presented token stands for exactly this binding: `none` (unknown, used, expired or for
 * something else), `waiting` (the person hasn't approved it yet) or `approved` (the next
 * `consumeConfirmation` runs the write). Reads only. ACA-2893: a failed read is not `none` (that
 * would show a fresh preview in place of the person's yes): it throws `confirmationUnavailable()`.
 */
export async function confirmationState(
  a: Caller,
  token: string | undefined | null,
  b: ConfirmBinding,
): Promise<"none" | "waiting" | "approved"> {
  const state = await stateIn(
    store(),
    { tenant: a.tenantID, user: a.userID },
    token,
    b,
    Date.now(),
  );
  if (state === "unavailable") {
    logWarn("assistant: confirmation read failed (strict cache)", {
      channel: b.channel,
      tool: b.tool,
    });
    throw confirmationUnavailable();
  }
  return state;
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
  const found = await store()
    .get(key)
    .catch(() => undefined);
  if (!found || !pressAllowed(found, source, Date.now(), channel)) return false;
  await store().set(key, { ...found, pressedBy: source });
  return true;
}

/** Drop a token the person declined (best effort; it would expire anyway). */
export async function dropConfirmation(a: Caller, token: string): Promise<void> {
  await store()
    .delete({ tenant: a.tenantID, user: a.userID, token })
    .catch(() => undefined);
}
