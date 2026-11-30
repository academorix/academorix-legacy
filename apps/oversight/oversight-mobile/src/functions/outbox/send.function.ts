import { ApiError, OVERSIGHT_METHOD_DOMAINS, OVERSIGHT_WRITES } from "@academorix/oversight-api";

import type { OutboxItem } from "../../types/outbox/types.type";

/*
 * How an outbox item reaches the contract: the item names a write of the contract and carries its
 * input; the idempotency key is the item's own. Only a write of the contract may be queued, and not
 * one of the session's (signing in or out, a session's devices: those happen at once or not at all).
 * The answer is not kept: the outbox only needs to know the server has it, and the screens read the
 * record again.
 */

/** Calls whose answer holds a signed link, a secret or a one-time handle: never sent from a queue. */
const NOT_QUEUED = new Set([
  "createUpload",
  "createDownload",
  "createPreview",
  "createExportDownload",
  "createApiKey",
  "rotateApiKey",
  "issuePresenceChallenge",
  "beginDeviceBinding",
  "beginHandshake",
  "approveVisitStart",
  "openRequestView",
  "openEvidenceDocument",
]);

export function isQueueableCall(call: string): boolean {
  if (NOT_QUEUED.has(call)) return false;
  const write = OVERSIGHT_WRITES.find((w) => w === call);
  if (write === undefined) return false;
  return OVERSIGHT_METHOD_DOMAINS[write] !== "session";
}

/** The outbox's `send`, through the app's client (the contract's calls, found by name). */
export function sendThrough(api: object) {
  return async (item: OutboxItem, signal: AbortSignal): Promise<unknown> => {
    if (!isQueueableCall(item.call))
      throw new ApiError(
        "invalid_argument",
        "This change cannot wait in the outbox.",
        [],
        "not_queueable",
      );
    const call: unknown = Reflect.get(api, item.call);
    if (typeof call !== "function")
      throw new ApiError(
        "invalid_argument",
        "This change cannot wait in the outbox.",
        [],
        "not_queueable",
      );
    const result: unknown = await Reflect.apply(call, api, [
      { ...item.input, idempotencyKey: item.idempotencyKey },
      { signal },
    ]);
    return result;
  };
}
