/*
 * RESULTS THAT MUST NOT SIT IN A CACHE. A write whose answer holds a named record (a request's
 * shared record, an evidence page), a secret (an API key shown once), a signed link or a single-use
 * sign-in handle (a passkey challenge, a step-up challenge) would stay in react-query's mutation
 * cache after it settles, for the cache's default 5 minutes, readable by every observer of the
 * cache and by its devtools. Pure and dependency-free so it runs without React and is tested alone.
 *
 * `createWithheld` parks the answer under the input object of the call (a WeakMap, so nothing is
 * kept once the call and its mutation are gone) and gives the cache `undefined` instead. The hook
 * that owns the screen's state hands the answer to the caller through `mutate`'s callbacks, the
 * promise of `mutateAsync` and its own `data`, which is dropped by `reset()` and with the screen.
 */

import type { OversightCalls } from "../contracts/api";

/**
 * The calls whose answer holds a named record, a secret, a signed link or a single-use sign-in
 * handle. Every hook over one of them (`useOversightWrite`, `useAuthCall`) withholds its answer
 * from the mutation cache: the screen gets it in `mutate`'s callbacks, the promise of
 * `mutateAsync` and the hook's own `data`, and nowhere else. A new call of this kind is added
 * here (the spec's table of privacy rules lists the same set).
 */
export const WITHHELD_CALLS = [
  // A named record (level D) and an evidence page: the shared record of a request, a document page.
  "openRequestView",
  "openEvidenceDocument",
  // A secret shown once.
  "createApiKey",
  "rotateApiKey",
  // Signed links: bytes in, bytes out.
  "createUpload",
  "createDownload",
  "createPreview",
  "createExportDownload",
  // A SCIM token shown once, and the provider's start address of a sign-in test (a single-use link).
  "setProvisioning",
  "runSignInTest",
  // Single-use sign-in handles, provider links and passkey / step-up challenges.
  "acceptInvitation",
  "beginSignIn",
  "completeSignIn",
  "beginPasskeyAuthentication",
  "finishPasskeyAuthentication",
  "submitSecondFactor",
  "beginPasskeyRegistration",
  "beginStepUp",
  "beginSsoStepUp",
  "beginPortalSignIn",
  "completePortalSignIn",
  "startSignIn",
  // The inspection spine: a one-time challenge, a binding's challenge, the seed of the handshake's changing code
  // (and the public token), and the one-time code of a supervisor's start approval.
  "issuePresenceChallenge",
  "beginDeviceBinding",
  "beginHandshake",
  "approveVisitStart",
] as const satisfies readonly (keyof OversightCalls)[];

export type WithheldCall = (typeof WITHHELD_CALLS)[number];

/** Whether the answer of this call is withheld from the mutation cache. */
export const isWithheldCall = (method: string): method is WithheldCall =>
  (WITHHELD_CALLS as readonly string[]).includes(method);

export interface Withheld<R> {
  /**
   * `run` for the mutation cache: the answer is parked under `input` and `keep` is told it (the
   * screen's own state); the cache is given `undefined`. A failed call parks nothing.
   */
  withhold<I extends object>(
    run: (input: I) => Promise<R>,
    keep?: (answer: R) => void,
  ): (input: I) => Promise<undefined>;
  /** The answer parked for this input, if the call has succeeded and it is not released. */
  peek(input: object): R | undefined;
  /** Forgets the answer parked for this input. */
  release(input: object): void;
}

export function createWithheld<R>(): Withheld<R> {
  const parked = new WeakMap<object, { answer: R }>();
  return {
    withhold: (run, keep) => async (input) => {
      const answer = await run(input);
      parked.set(input, { answer });
      keep?.(answer);
      return undefined;
    },
    peek: (input) => parked.get(input)?.answer,
    release: (input) => {
      parked.delete(input);
    },
  };
}

/** The callbacks of one `mutate` call, as react-query hands them over. */
interface Callbacks<R, V> {
  onSuccess?: (data: R, variables: V, context: never) => unknown;
  onError?: (error: unknown, variables: V, context: never) => unknown;
  onSettled?: (data: R | undefined, error: unknown, variables: V, context: never) => unknown;
}

/**
 * The callbacks of a `mutate` call for a withheld write: `onSuccess` and `onSettled` get the real
 * answer (the cache's own is `undefined`), and the parked answer is released once the call is
 * settled, whether or not the caller passed a callback.
 */
export function deliverWithheld<R, V extends object, C extends Callbacks<R, V>>(
  parked: Withheld<R>,
  input: V,
  callbacks: C,
): C {
  return {
    ...callbacks,
    onSuccess: (_cached: R, variables: V, context: never) =>
      callbacks.onSuccess?.(parked.peek(input) as R, variables, context),
    onSettled: (_cached: R | undefined, error: unknown, variables: V, context: never) => {
      try {
        return callbacks.onSettled?.(parked.peek(input), error, variables, context);
      } finally {
        parked.release(input);
      }
    },
  };
}

/**
 * `mutateAsync` for a withheld write: the real answer comes back from the promise and the caller's
 * callbacks are run here, after the answer is read, so the park is released at one known moment
 * (react-query does not say whether its own callbacks or the promise come first).
 */
export async function settleWithheld<R, V extends object, C extends Callbacks<R, V>>(
  parked: Withheld<R>,
  input: V,
  call: Promise<unknown>,
  callbacks: C = {} as C,
): Promise<R> {
  let answer: R | undefined;
  let failure: unknown;
  let failed = false;
  try {
    await call;
    answer = parked.peek(input);
  } catch (error) {
    failed = true;
    failure = error;
  } finally {
    // The caller gets the answer now; leaving it parked would be a second copy.
    parked.release(input);
  }
  if (failed) {
    await callbacks.onError?.(failure, input, undefined as never);
    await callbacks.onSettled?.(undefined, failure, input, undefined as never);
    throw failure;
  }
  await callbacks.onSuccess?.(answer as R, input, undefined as never);
  await callbacks.onSettled?.(answer, null, input, undefined as never);
  return answer as R;
}
