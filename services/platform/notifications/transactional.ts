import { api } from "encore.dev/api";
import { warn } from "encore.dev/log";

import { sendEmail } from "./channels";

/*
 * Transactional email for other services (identity's verification + magic-link emails).
 * Internal only. No inbox row, no preferences: these are account-security messages the user
 * asked for. The body is built by the caller; this endpoint only delivers it through Resend
 * (`ResendApiKey`; missing ⇒ logged redacted and `skipped`, which is what local / test do).
 * Never logs the address or the body (they carry a sign-in link).
 */

interface TransactionalEmailRequest {
  to: string;
  subject: string;
  html: string;
  text: string;
  /** Dedupes provider-side retries of the same message. */
  idempotencyKey: string;
  /** Reply-To (marketing's website leads: the visitor who filled the form). */
  replyTo?: string;
}

interface TransactionalEmailResult {
  status: "sent" | "failed" | "bounced" | "skipped";
}

export const sendTransactionalEmail = api(
  {
    expose: false,
    method: "POST",
    path: "/internal/notifications/transactional-email",
    sensitive: true,
  },
  async (req: TransactionalEmailRequest): Promise<TransactionalEmailResult> => {
    const r = await sendEmail(req);
    // The provider code only (e.g. "resend:validation_error"), never the address or the body.
    if (r.status !== "sent")
      warn("transactional email not sent", { status: r.status, error: r.error });
    return { status: r.status };
  },
);
