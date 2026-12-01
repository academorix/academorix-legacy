import {
  CONFIRM_MS,
  confirmationApproved,
  confirmationMatches,
  confirmedWrite,
  type ConfirmBinding,
  type ConfirmedWrite,
  type StoredConfirmation,
} from "../../chat/functions/confirm-rule.function";

/*
 * ACA-2893: the store round trip of write confirmations, kept free of Encore so it is unit-tested
 * directly (confirm-store.test.ts). confirmations.ts runs it against the `assistant/confirm`
 * keyspace on the no-eviction `strictCluster`, so a confirmation the person was shown is never
 * dropped under memory pressure. What this file adds is the difference between "no such
 * confirmation" and "the store could not answer":
 *
 *   - issue: a refused write (the strict cluster is full, or unreachable) throws
 *     `ConfirmStoreUnavailable`; the caller answers a clear, retryable error and shows no preview
 *     (a preview without a stored token could never be confirmed).
 *   - consume: a missing, used, expired or mismatched token is `missing` / `mismatch` (the person
 *     is asked again, as before); a read that failed is `unavailable`, never a silent miss, so a
 *     confirmed action is not turned into a fresh preview.
 */

/** The person's key in the store (tenant + user + token). */
export interface ConfirmStoreKey {
  tenant: string;
  user: string;
  token: string;
}

/** The keyspace calls the round trip needs (Encore's `StructKeyspace` has these). */
export interface ConfirmStore {
  set(key: ConfirmStoreKey, value: StoredConfirmation): Promise<void>;
  /** The stored value; `undefined` when there is none. A failed read throws. */
  get(key: ConfirmStoreKey): Promise<StoredConfirmation | undefined>;
  /** The stored value, deleted in the same step; `undefined` when there is none. */
  getAndDelete(key: ConfirmStoreKey): Promise<StoredConfirmation | undefined>;
  delete(key: ConfirmStoreKey): Promise<unknown>;
}

/** What the person sees when the store could not hold or check a confirmation. Retryable. */
export const CONFIRM_UNAVAILABLE =
  "Your confirmation could not be saved or checked just now, so nothing has changed. Try again in a minute.";

/** The confirmation store refused a write or failed a read (never a plain "not found"). */
export class ConfirmStoreUnavailable extends Error {
  readonly op: "issue" | "consume";
  constructor(op: "issue" | "consume", cause?: unknown) {
    super(CONFIRM_UNAVAILABLE, cause === undefined ? undefined : { cause });
    this.name = "ConfirmStoreUnavailable";
    this.op = op;
  }
}

/**
 * Encore reports an absent key as `undefined`; a `CacheMiss` (thrown by its `getOrThrow`-style
 * calls) means the same. Anything else thrown is a failed read.
 */
const isMiss = (e: unknown): boolean => e instanceof Error && e.name === "CacheMiss";

async function read(
  run: () => Promise<StoredConfirmation | undefined>,
): Promise<{ ok: true; value: StoredConfirmation | undefined } | { ok: false; error: unknown }> {
  try {
    return { ok: true, value: await run() };
  } catch (e) {
    return isMiss(e) ? { ok: true, value: undefined } : { ok: false, error: e };
  }
}

/** Store a confirmation for a previewed write; throws `ConfirmStoreUnavailable` when refused. */
export async function issueIn(
  store: ConfirmStore,
  who: { tenant: string; user: string },
  token: string,
  b: ConfirmBinding,
  now: number,
): Promise<{ token: string; expiresAt: number }> {
  const expiresAt = now + CONFIRM_MS;
  try {
    await store.set(
      { tenant: who.tenant, user: who.user, token },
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
  } catch (e) {
    throw new ConfirmStoreUnavailable("issue", e);
  }
  return { token, expiresAt };
}

/** The outcome of presenting a token. */
export type ConsumeOutcome =
  /** Valid, unused, exactly this binding: now taken (single use). */
  | { kind: "confirmed"; write: ConfirmedWrite }
  /** No such token for this person: never issued, used, or expired. */
  | { kind: "missing" }
  /** A token for something else (another tool, arguments, question): left for the right call. */
  | { kind: "mismatch" }
  /**
   * ACA-2754: a token for a channel that needs the person's press (MCP and the chat apps) that
   * nobody has pressed yet: left waiting for the press.
   */
  | { kind: "waiting" }
  /** The store failed the read: the person's yes is neither used nor lost; they retry. */
  | { kind: "unavailable"; error: unknown };

/** Whether a token is well formed enough to look up (never a store call otherwise). */
export const tokenShapeOk = (token: unknown): token is string =>
  typeof token === "string" && token.length > 0 && token.length <= 64;

/**
 * Present a token: `confirmed` once for a valid, unused token for exactly this binding; a missing
 * token and a failed read are told apart.
 */
export async function consumeIn(
  store: ConfirmStore,
  who: { tenant: string; user: string },
  token: string | undefined | null,
  b: ConfirmBinding,
  now: () => number,
): Promise<ConsumeOutcome> {
  if (!tokenShapeOk(token)) return { kind: "missing" };
  const key = { tenant: who.tenant, user: who.user, token };
  const found = await read(() => store.get(key));
  if (!found.ok) return { kind: "unavailable", error: found.error };
  if (!found.value || found.value.expiresAt < now()) return { kind: "missing" };
  // A mismatch leaves the token for the right arguments (the MCP client may correct a call).
  if (!confirmationMatches(found.value, b, now())) return { kind: "mismatch" };
  // ACA-2754: an unapproved MCP / channel token stays waiting for the person's press.
  if (!confirmationApproved(found.value)) return { kind: "waiting" };
  // Single use, atomically: of two presses racing, only the one that takes the value runs.
  const taken = await read(() => store.getAndDelete(key));
  if (!taken.ok) return { kind: "unavailable", error: taken.error };
  if (!taken.value) return { kind: "missing" }; // the other press took it
  if (!confirmationMatches(taken.value, b, now())) return { kind: "mismatch" };
  if (!confirmationApproved(taken.value)) return { kind: "waiting" };
  return { kind: "confirmed", write: confirmedWrite(token, b) };
}

/** Where a presented token stands (reads only); a failed read is never "none". */
export type ConfirmState = "none" | "waiting" | "approved" | "unavailable";

/**
 * Where a presented token stands for exactly this binding, without taking it: `none` (unknown,
 * used, expired or for something else), `waiting` (the person hasn't pressed yet), `approved`
 * (the next consume runs the write) or `unavailable` (ACA-2893: the read failed; the caller
 * answers retryable and never shows a fresh preview in place of the person's yes).
 */
export async function stateIn(
  store: ConfirmStore,
  who: { tenant: string; user: string },
  token: string | undefined | null,
  b: ConfirmBinding,
  now: number,
): Promise<ConfirmState> {
  if (!tokenShapeOk(token)) return "none";
  const found = await read(() => store.get({ tenant: who.tenant, user: who.user, token }));
  if (!found.ok) return "unavailable";
  if (!confirmationMatches(found.value, b, now)) return "none";
  return confirmationApproved(found.value) ? "approved" : "waiting";
}
