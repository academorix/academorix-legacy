import { describeMutationError, type MutationResult } from "@academorix/api/react";
import type { Translate } from "@academorix/i18n";
import type { AcademorixMessageKey } from "@academorix/i18n/definitions";

import { rememberFieldErrors } from "@/components/platform/errors";
import { notify } from "@/components/platform/notify";

import { runMutationWith, type RunMutationOptions } from "./run-mutation-core";

/*
 * One way to run a write on a console screen (plan F23): `await runMutation(t, () => save.mutateAsync(x),
 * { success: "console.thing.saved" })`. It toasts the result through `notify`, keeps field-level
 * problems for the open form (`takeFieldErrors`) and never throws, so a screen needs no
 * try / catch. The result says whether to close the drawer: `if (result.ok) close()`.
 *
 * The older `runWithToast` (crud/use-resource.ts) stays for `useResource`; new code uses this.
 * Used by no screen yet: the console session converts them.
 */

const KEYS = {
  generic: "console.error.generic",
  reload: "console.error.reload",
} as const satisfies Record<string, AcademorixMessageKey>;

export type { MutationResult, RunMutationOptions };

export function runMutation<R>(
  t: Translate<AcademorixMessageKey>,
  fn: () => Promise<R>,
  options: RunMutationOptions<AcademorixMessageKey>,
): Promise<MutationResult<R>> {
  return runMutationWith<AcademorixMessageKey, R>(
    {
      notifier: notify,
      describe: (error) => describeMutationError(error, KEYS),
      remember: rememberFieldErrors,
    },
    t,
    fn,
    options,
  );
}
