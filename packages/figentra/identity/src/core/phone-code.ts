/*
 * ACA-721 (ID-D25): the phone code's length is the SMS Verify service's setting. Identity reads it
 * (services/platform/identity/accounts/src/modules/identity/actions/verify-code-length.action.ts) and the phone challenge answers it as
 * `codeLength`; the apps' code fields follow that answer instead of assuming six. An answer
 * without a usable length (an older server, a fixture) keeps the default, six.
 */

/** The length the phone sign-in expects; the code fields' default. */
export const DEFAULT_PHONE_CODE_LENGTH = 6;

/** What a phone code request answers: how many digits the code that was sent has. */
export interface PhoneChallenge {
  codeLength: number;
}

/** The code length in a send-otp answer: 4 to 10 digits (Verify's range), else six. */
export function phoneCodeLengthOf(answer: unknown): number {
  const v = (answer as { codeLength?: unknown } | null | undefined)?.codeLength;
  return typeof v === "number" && Number.isInteger(v) && v >= 4 && v <= 10
    ? v
    : DEFAULT_PHONE_CODE_LENGTH;
}
