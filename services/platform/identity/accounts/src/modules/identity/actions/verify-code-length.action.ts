import { appMeta } from "encore.dev";
import { api } from "encore.dev/api";
import { error, warn } from "encore.dev/log";

import {
  DEFAULT_PHONE_CODE_LENGTH,
  phoneCodeLength,
  readVerifyCodeLength,
} from "../services/phone-verify.service";

/*
 * ACA-721 (ID-D25): identity checks the SMS Verify code length itself, at start-up and hourly
 * (jobs.ts), instead of anyone checking the Twilio console by hand. A length other than six raises
 * the value-free alert `identity.verify_code_length_mismatch`; the phone challenge announces the
 * length read either way (better-auth.ts, `codeLength` on send-otp), so the apps' fields follow it.
 * The Ops health page reads the last check through `verifyCodeLengthStatus`.
 * Logs carry the length and codes only, never a credential or a number.
 */

export interface VerifyCodeLengthStatus {
  /** The length last read from Verify, or null when nothing could be read yet. */
  codeLength: number | null;
  /** What the phone sign-in expects (six). */
  expected: number;
  /** True when the length read is six; null while nothing was read. */
  matches: boolean | null;
  /** The length the phone challenge announces right now (the read one, else six). */
  announced: number;
  /** When the last check ran (ISO), or null before the first. */
  checkedAt: string | null;
}

let last: { codeLength: number | null; checkedAt: string } | null = null;

/** What a check found, as the status the Ops health page shows. */
export function codeLengthStatus(
  read: { codeLength: number | null; checkedAt: string } | null,
  announced: number,
): VerifyCodeLengthStatus {
  const codeLength = read?.codeLength ?? null;
  return {
    codeLength,
    expected: DEFAULT_PHONE_CODE_LENGTH,
    matches: codeLength === null ? null : codeLength === DEFAULT_PHONE_CODE_LENGTH,
    announced,
    checkedAt: read?.checkedAt ?? null,
  };
}

/** Read the length, keep it, and alert when it is not six (or log when it could not be read). */
export async function checkVerifyCodeLengthNow(
  f: typeof fetch = fetch,
): Promise<VerifyCodeLengthStatus> {
  const codeLength = await readVerifyCodeLength(f);
  last = { codeLength, checkedAt: new Date().toISOString() };
  if (codeLength === null) warn("identity.verify_code_length_unread");
  else if (codeLength !== DEFAULT_PHONE_CODE_LENGTH)
    error("identity.verify_code_length_mismatch", {
      codeLength,
      expected: DEFAULT_PHONE_CODE_LENGTH,
    });
  return codeLengthStatus(last, phoneCodeLength());
}

/** Internal: the hourly cron's endpoint (jobs.ts). */
export const checkVerifyCodeLength = api(
  { expose: false, method: "POST", path: "/internal/identity/verify-code-length/check" },
  async (): Promise<VerifyCodeLengthStatus> => checkVerifyCodeLengthNow(),
);

/** Internal: the last check, for the Ops health page. No credential, no number. */
export const verifyCodeLengthStatus = api(
  { expose: false, method: "GET", path: "/internal/identity/verify-code-length" },
  async (): Promise<VerifyCodeLengthStatus> => codeLengthStatus(last, phoneCodeLength()),
);

// Start-up check: once per instance, after load (never at import, never under `encore test`).
if (appMeta().environment.type !== "test")
  setTimeout(() => void checkVerifyCodeLengthNow().catch(() => undefined), 0);
