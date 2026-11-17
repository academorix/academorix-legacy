import { useCallback } from "react";

import { useFmt } from "@/lib/format";
import { useI18n } from "@/lib/i18n";
import { notify } from "@/lib/notify";
import { writeFailureOf, type WriteFailure } from "@/lib/write-failure";

/*
 * How a refused write of the settings screens is said. The failure is read once
 * (`writeFailureOf`) and handed back, so a form can mark its own fields; a kind the form handles
 * itself (`handled`) raises no toast. A step-up refusal raises none either: the step-up sheet opens
 * by itself and the person presses again after the code. The words are the catalogue's, never the
 * server's: `<prefix><reason>` for a refusal with a reason, else the call's family.
 */
export function useWriteFail(prefix: string) {
  const { t, td } = useI18n();
  const { n } = useFmt();
  return useCallback(
    (error: unknown, handled: readonly WriteFailure["kind"][] = []): WriteFailure | null => {
      const failure = writeFailureOf(error);
      if (!failure || handled.includes(failure.kind)) return failure;
      switch (failure.kind) {
        case "step_up":
        case "second_factor":
          break;
        case "not_available":
          notify.error(t("oversight.kit.error.not_available.title"));
          break;
        case "stale":
          notify.error(t("oversight.settings.error.aborted"));
          break;
        case "refused":
          notify.error(
            td(`${prefix}${failure.reason}`, t("oversight.settings.error.failed_precondition")),
          );
          break;
        case "permission":
          notify.error(t("oversight.settings.error.permission_denied"));
          break;
        case "limited":
          notify.error(
            failure.retryAfterSeconds
              ? t("oversight.settings.error.limitedFor", { seconds: n(failure.retryAfterSeconds) })
              : t("oversight.settings.error.resource_exhausted"),
          );
          break;
        case "offline":
          notify.error(t("oversight.settings.error.unavailable"));
          break;
        case "fields":
        case "person":
          notify.error(t("oversight.settings.error.invalid_argument"));
          break;
        case "other":
          notify.error(t("oversight.settings.error.generic"));
          break;
      }
      return failure;
    },
    [t, td, n, prefix],
  );
}
