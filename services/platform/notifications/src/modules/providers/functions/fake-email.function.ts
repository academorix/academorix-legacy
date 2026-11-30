import { fakeRecorder } from "@academorix/backend-kit/fake-recorder";

import {
  overrideEmailSender,
  type EmailInput,
} from "../../notifications/services/channels.service";

/*
 * Email (Resend) fake for `encore test`: records every `sendEmail` (typed with `EmailInput`)
 * instead of calling Resend or Mailpit. `failNext("bounced")` scripts a hard bounce,
 * `failNext("failed")` a retryable failure — the outcomes the real adapter returns.
 * Usage: `const mail = fakeEmail(); … mail.assertSent({ to, subject: "Invoice" }); afterEach(mail.restore)`.
 */

export interface EmailMatch {
  to?: string;
  /** Substring of the subject. */
  subject?: string;
  /** Substring of the plain-text body. */
  contains?: string;
}

const matches = (r: EmailInput, m: EmailMatch) =>
  (m.to === undefined || r.to === m.to) &&
  (m.subject === undefined || r.subject.includes(m.subject)) &&
  (m.contains === undefined || r.text.includes(m.contains));

export function fakeEmail() {
  const rec = fakeRecorder<EmailInput, EmailMatch, "failed" | "bounced">("email", matches);
  overrideEmailSender(async (input) => {
    const f = rec.takeFailure(input);
    if (f) return { status: f, error: `fake:${f}` };
    return { status: "sent", providerRef: `fake_${rec.record(input)}` };
  });
  return { ...rec.api, restore: () => overrideEmailSender(null) };
}
