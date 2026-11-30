import {
  useConfirmSecondFactor,
  useConfirmSecondFactorWithPasskey,
  usePasskeyStepUpOptions,
  useReportPasskeyFailure,
  useRequestSecondFactorCode,
} from "@academorix/api/react";
import { useMemo } from "react";

import type { UnlockActions } from "./unlock-flow";
import { getPasskeyAssertion } from "./webauthn";

/*
 * The lock screen's server calls, wired once for the console and Ops: every unlock is a step-up on
 * THIS session (`POST /identity/me/step-up`, `/step-up/code`, `/step-up/passkey/*`), so the session,
 * its academy and every other tab carry on. The mutation hooks add the idempotency key. A passkey
 * ceremony that fails in the browser is reported by its error name (`/step-up/passkey/failed`,
 * ACA-2707), so the failure shows in the sign-in trail; the report never changes the page.
 */
export function useUnlockActions(): UnlockActions {
  const options = usePasskeyStepUpOptions();
  const verify = useConfirmSecondFactorWithPasskey();
  const confirm = useConfirmSecondFactor();
  const sendCode = useRequestSecondFactorCode();
  const report = useReportPasskeyFailure();
  const { mutateAsync: getOptions } = options;
  const { mutateAsync: sendAssertion } = verify;
  const { mutateAsync: confirmCode } = confirm;
  const { mutateAsync: emailCode } = sendCode;
  const { mutate: reportFailure } = report;
  return useMemo<UnlockActions>(
    () => ({
      async passkey(signal) {
        const { options: request } = await getOptions();
        signal.throwIfAborted();
        const response = await getPasskeyAssertion(request, signal);
        await sendAssertion({ response });
      },
      async code(_kind, value) {
        await confirmCode({ code: value });
      },
      sendEmailCode: () => emailCode({}),
      reportPasskeyFailure: (code) => reportFailure({ code }),
    }),
    [getOptions, sendAssertion, confirmCode, emailCode, reportFailure],
  );
}
