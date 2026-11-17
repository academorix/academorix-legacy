import type { MutationFailure, MutationResult } from "@academorix/api/react";

/*
 * The testable half of `runMutation` (plan F23): the flow of one write with its toasts, with
 * the toast helper and the error reader passed in. No React, no HeroUI, no catalogue import, so
 * a node:test file can run it. `run-mutation.ts` binds it to `notify` and to the shared core in
 * `@academorix/api/react`.
 */

type Values = Readonly<Record<string, string | number>>;

/** The part of `notify` a mutation uses. */
export interface MutationNotifier {
  success(message: string): unknown;
  danger(message: string): unknown;
  /** A failed request, worded by the console's error vocabulary (reload action on a conflict). */
  apiError(error: unknown): unknown;
}

export interface MutationDeps<K extends string> {
  notifier: MutationNotifier;
  /** `describeMutationError` of `@academorix/api/react`, with this app's two keys bound. */
  describe(error: unknown): MutationFailure<K>;
  /** Keep a failure's field-level problems for the form that submitted it (`rememberFieldErrors`). */
  remember?(error: unknown): void;
}

export interface RunMutationOptions<K extends string> {
  /** Catalogue key of the success toast. */
  success: K;
  /**
   * Catalogue key for a failure that is not an API answer (a dropped connection, a thrown Error).
   * An API refusal always shows the console's own wording for it, with a Reload action when the
   * record changed underneath the person. Without a key those failures use the same wording too.
   */
  failure?: K;
  /** Values for both messages. */
  params?: Values;
}

/**
 * Run `fn` (a `mutateAsync` call or any write). Success toasts `success`; a failure toasts once,
 * keeps the form's field errors and resolves `{ ok: false }`. It never throws.
 */
export async function runMutationWith<K extends string, R>(
  deps: MutationDeps<K>,
  t: (key: K, values?: Values) => string,
  fn: () => Promise<R>,
  options: RunMutationOptions<K>,
): Promise<MutationResult<R>> {
  let value: R;
  try {
    value = await fn();
  } catch (error) {
    deps.remember?.(error);
    const failure = deps.describe(error);
    if (failure.kind === "generic" && options.failure)
      deps.notifier.danger(t(options.failure, options.params));
    else deps.notifier.apiError(error);
    return { ok: false, error };
  }
  deps.notifier.success(t(options.success, options.params));
  return { ok: true, value };
}
