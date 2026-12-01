import {
  useConfirmSecondFactor,
  useConfirmSecondFactorWithPasskey,
  usePasskeyStepUpOptions,
  useReportPasskeyFailure,
  useRequestSecondFactorCode,
} from "@academorix/api/react";
import {
  passkeyBreadcrumb,
  passkeyFailureReport,
  type PasskeyApp,
  type PasskeyBreadcrumb,
} from "@academorix/api";
import { useMemo } from "react";

import type { UnlockActions } from "./unlock-flow";
import { getPasskeyAssertion } from "./webauthn";

/*
 * The lock screen's server calls, wired once for the console and Ops: every unlock is a step-up on
 * THIS session (`POST /identity/me/step-up`, `/step-up/code`, `/step-up/passkey/*`), so the session,
 * its academy and every other tab carry on. The mutation hooks add the idempotency key. A passkey
 * ceremony that fails in the browser is reported value-free (ACA-2765: `POST
 * /identity/passkey/client-failed` with the ceremony, the error name and the app) and handed to the
 * app's error reporting as one breadcrumb; the report never changes the page.
 */

export interface UnlockActionsOptions {
  /** Which app this lock screen is in (the report's `app`). */
  app: PasskeyApp;
  /** The app's Sentry breadcrumb, where it reports errors (Ops has none). */
  breadcrumb?: (crumb: PasskeyBreadcrumb) => void;
}

export function useUnlockActions({ app, breadcrumb }: UnlockActionsOptions): UnlockActions {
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
      reportPasskeyFailure: (name) => {
        const facts = passkeyFailureReport(name, "step_up", app);
        reportFailure(facts);
        breadcrumb?.(passkeyBreadcrumb(facts));
      },
    }),
    [getOptions, sendAssertion, confirmCode, emailCode, reportFailure, app, breadcrumb],
  );
}
