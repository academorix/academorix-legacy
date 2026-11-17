import { isApiError, type ApiErrorCode } from "../errors";

/*
 * The pure core of the one-mutation helper (plan F23): what a failed write says to the person.
 * The two app helpers (`apps/console/src/lib/run-mutation.ts`, `apps/mobile/lib/run-mutation.ts`)
 * add their own toast and haptics on top. No React, no I/O, so it runs under a plain unit test.
 *
 *   an ApiError            its own message (the server words it: a field, a rule, a missing grant)
 *   aborted                "reload": the record changed underneath the person (AGENTS.md rule 4);
 *                          the app offers a reload, not a retry
 *   anything else          a generic message key, translated by the app
 */

/** What a failed write means for the screen. */
export type MutationFailure<K extends string = string> =
  /** An ApiError other than `aborted`: show `message` as is. */
  | { kind: "message"; message: string; code: ApiErrorCode }
  /** `aborted`: the record changed underneath the person. Offer a reload; `key` words it. */
  | { kind: "reload"; key: K; code: "aborted" }
  /** Not an API answer (a network fault, a thrown Error): show `key`. */
  | { kind: "generic"; key: K };

/** The message keys of the app's own catalogue that this core hands back. */
export interface MutationMessageKeys<K extends string = string> {
  /** Shown when the error is not an ApiError. */
  generic: K;
  /** Shown when the record changed underneath the person (`aborted`). */
  reload: K;
}

/** Turn anything thrown by a write into the one thing the screen should say. */
export function describeMutationError<K extends string>(
  error: unknown,
  keys: MutationMessageKeys<K>,
): MutationFailure<K> {
  if (isApiError(error)) {
    if (error.code === "aborted") return { kind: "reload", key: keys.reload, code: "aborted" };
    const message = error.message.trim();
    if (message) return { kind: "message", message, code: error.code };
  }
  return { kind: "generic", key: keys.generic };
}

/** The outcome of a write that never throws: what the app helpers return to the screen. */
export type MutationResult<R> = { ok: true; value: R } | { ok: false; error: unknown };

/** Run `fn` and fold a throw into a `MutationResult` (the apps' helpers build on it). */
export async function settleMutation<R>(fn: () => Promise<R>): Promise<MutationResult<R>> {
  try {
    return { ok: true, value: await fn() };
  } catch (error) {
    return { ok: false, error };
  }
}
