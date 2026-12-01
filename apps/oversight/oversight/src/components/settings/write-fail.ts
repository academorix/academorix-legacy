import { useCallback } from "react";

import { failureMessageOf } from "@/functions/failure-message.function";
import { useI18n } from "@/components/i18n/i18n";
import { notify } from "@/components/notify/notify";
import { writeFailureOf, type WriteFailure } from "@/functions/write-failure.function";

/*
 * How a refused write of a screen is said. The failure is read once (`writeFailureOf`) and handed back,
 * so a form can mark its own fields; a kind the form handles itself (`handled`) raises no toast. A
 * step-up refusal raises none either: the step-up sheet opens by itself and the person presses again
 * after the code. The sentence is `lib/failure-message.ts`'s, the one the whole app uses, and the words
 * are the catalogue's, never the server's: `<prefix><reason>` for a refusal with a reason, else the
 * call's family. No connection, a wait to count down and "not available" are also said by the app's
 * own announcer (`FailureHost`), which hushes this toast for the same press: nothing is said twice.
 */
export function useWriteFail(prefix: string = "") {
  const { t, td } = useI18n();
  return useCallback(
    (error: unknown, handled: readonly WriteFailure["kind"][] = []): WriteFailure | null => {
      const failure = writeFailureOf(error);
      if (!failure || handled.includes(failure.kind)) return failure;
      const message = failureMessageOf(failure, prefix);
      if (!message) return failure;
      const fallback = td(message.key, t("oversight.settings.error.generic"), message.values);
      notify.error(message.tryFirst ? td(message.tryFirst, fallback) : fallback);
      return failure;
    },
    [t, td, prefix],
  );
}
