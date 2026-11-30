import { randomBytes } from "node:crypto";

import { APIError } from "encore.dev/api";
import { warn as logWarn } from "encore.dev/log";

import type { AuthData } from "../../lib/auth-data";
import { withCode } from "../../lib/errors";
import { assertFakesAllowed } from "../../lib/provider-mode";
import { confirmations } from "./cache";
import { type ConfirmBinding, type ConfirmedWrite } from "./confirm-rule";
import {
  CONFIRM_UNAVAILABLE,
  consumeIn,
  ConfirmStoreUnavailable,
  issueIn,
  type ConfirmStore,
} from "./confirm-store";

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
export { CONFIRM_UNAVAILABLE } from "./confirm-store";

/*
 * Write confirmations shared by the MCP billing tools and the chat agent (spec 058 E.42;
 * docs/plans/ai-assistant-phases-2026-11-11.md §2.5, C16). A write tool never runs on the model's
 * say-so: the server previews it, issues a single-use token bound to the person (tenant + user),
 * the channel (`mcp` | `chat`), the tool, the exact arguments (canonical JSON), the resolved write
 * (record ids) and, in chat, the question and the model's tool call; the write runs only when
 * that token comes back from the person (the MCP client's second call, or the press on the chat's
 * approval card), within 15 minutes, once. The token never enters a model's context in chat. The
 * pure rules are in confirm-rule.ts.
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

/** Drop a token the person declined (best effort; it would expire anyway). */
export async function dropConfirmation(a: Caller, token: string): Promise<void> {
  await store()
    .delete({ tenant: a.tenantID, user: a.userID, token })
    .catch(() => undefined);
}
