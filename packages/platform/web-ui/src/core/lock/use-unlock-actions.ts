import {
  useConfirmSecondFactor,
  useConfirmSecondFactorWithPasskey,
  usePasskeyStepUpOptions,
  useRequestSecondFactorCode,
} from "@academorix/api/react";
import { useMemo } from "react";

import type { UnlockActions } from "./unlock-flow";
import { getPasskeyAssertion } from "./webauthn";

/*
 * The lock screen's server calls, wired once for the console and Ops: every unlock is a step-up on
 * THIS session (`POST /identity/me/step-up`, `/step-up/code`, `/step-up/passkey/*`), so the session,
 * its academy and every other tab carry on. The mutation hooks add the idempotency key.
 */
export function useUnlockActions(): UnlockActions {
  const options = usePasskeyStepUpOptions();
  const verify = useConfirmSecondFactorWithPasskey();
  const confirm = useConfirmSecondFactor();
  const sendCode = useRequestSecondFactorCode();
  const { mutateAsync: getOptions } = options;
  const { mutateAsync: sendAssertion } = verify;
  const { mutateAsync: confirmCode } = confirm;
  const { mutateAsync: emailCode } = sendCode;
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
    }),
    [getOptions, sendAssertion, confirmCode, emailCode],
  );
}
