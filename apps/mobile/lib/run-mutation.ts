import { describeMutationError, type MutationResult } from "@academorix/api/react";

import * as Haptics from "./haptics";
import type { AcademorixMessageKey, T } from "./message";

/*
 * One way to run a write in the app (plan F23), the twin of the console's `runMutation`:
 * `await runMutation(toast, t, () => save.mutateAsync(x), { success: "mobile.x.saved", failure: "mobile.x.failed" })`.
 * A success is felt (success haptic) and seen (toast); a failure the same with the error haptic
 * (AGENTS.md rule 7). It never throws: `if (result.ok) router.back()`.
 *
 * `toast` is the value of `useToast().toast` from `@/lib/toast` (a hook's value, so it is the
 * first argument here). The failure toast's label is `failure`; its description is the server's
 * own words for an API answer, the "changed in the meantime" line when the record changed
 * (`aborted`, AGENTS.md rule 4) and the generic line for anything else. A screen that has
 * friendlier words for a stable code passes `describe` (e.g. `familySafeMessage` from
 * components/commerce/feedback).
 *
 * Used by no screen yet: the mobile session converts them.
 */

export interface MutationToast {
  show: (o: { variant: "success" | "danger"; label: string; description?: string }) => unknown;
}

export interface RunMutationOptions {
  /** Label of the success toast. */
  success: AcademorixMessageKey;
  /** Label of the failure toast (what failed, e.g. "Couldn't save the booking"). */
  failure: AcademorixMessageKey;
  /** Description of the success toast. */
  successDescription?: AcademorixMessageKey;
  /** Words for a failure with a stable code; null falls through to the server's message. */
  describe?: (error: unknown) => string | null;
}

const KEYS = {
  generic: "mobile.feedback.wentWrong",
  reload: "mobile.feedback.changedMeanwhile",
} as const satisfies Record<string, AcademorixMessageKey>;

export async function runMutation<R>(
  toast: MutationToast,
  t: T,
  fn: () => Promise<R>,
  options: RunMutationOptions,
): Promise<MutationResult<R>> {
  let value: R;
  try {
    value = await fn();
  } catch (error) {
    const failure = describeMutationError(error, KEYS);
    void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
    toast.show({
      variant: "danger",
      label: t(options.failure),
      description:
        failure.kind === "reload"
          ? t(failure.key)
          : (options.describe?.(error) ??
            (failure.kind === "message" ? failure.message : t(failure.key))),
    });
    return { ok: false, error };
  }
  void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
  toast.show({
    variant: "success",
    label: t(options.success),
    description: options.successDescription ? t(options.successDescription) : undefined,
  });
  return { ok: true, value };
}
