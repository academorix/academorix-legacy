import { withTenant } from "@academorix/db";
import { api } from "encore.dev/api";
import { warn } from "encore.dev/log";
import { tenancy } from "~encore/clients";

import { sendEmail } from "../services/channels.service";
import { academyOf } from "../services/core.service";
import { getOrm } from "../../../database/orm";
import { emailSuppressed } from "../services/suppressions.service";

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
  /**
   * `academy`: mail sent for an academy (a family invite): From the sending subdomain, ACA-2163.
   * Absent: account mail (sign-in, staff invites, founder), from the root.
   */
  sender?: "academy";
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

interface FamilyEmailRequest extends TransactionalEmailRequest {
  /** The academy the family member belongs to (the hold and the suppression list are per academy). */
  tenantId: string;
}

/**
 * Email to a family member (guardian, athlete) that has no inbox intent behind it, e.g. a
 * registration confirmation to an address typed on a public form. The one door for such mail:
 * it applies the same two holds as intent-based family notices (`deliverIntent`), so a caller
 * cannot forget them.
 *
 *   hold          the academy is in sandbox or setup mode (not live): nothing reaches a family
 *   suppression   the address hard-bounced (or complained): never emailed again
 *
 * Both answer `skipped`. Staff and founder emails use `sendTransactionalEmail`, which is not held.
 */
export const sendFamilyEmail = api(
  {
    expose: false,
    method: "POST",
    path: "/internal/notifications/family-email",
    sensitive: true,
  },
  async (req: FamilyEmailRequest): Promise<TransactionalEmailResult> => {
    const { tenantId, ...mail } = req;
    const t = (await tenancy.tenantSummaries({ ids: [tenantId] })).tenants[0];
    // An unknown academy is held too: nothing to say it is live.
    if (!t || t.sandbox || t.setupMode) return { status: "skipped" };
    const orm = await getOrm();
    const reason = await withTenant(orm, { tenantID: tenantId }, (em) =>
      emailSuppressed(em, mail.to, "registration"),
    );
    if (reason) return { status: "skipped" };
    // Mail for an academy's family: the academy sender class (sending subdomain), not sign-in mail.
    // Replies go to the academy's verified reply-to (spec 057, the same branding read every
    // academy mail takes); none: the sender class falls back to notifications@<root>.
    const academy = await academyOf(tenantId);
    const r = await sendEmail({
      ...mail,
      replyTo: mail.replyTo ?? academy.replyTo ?? undefined,
      sender: "academy",
    });
    if (r.status !== "sent") warn("family email not sent", { status: r.status, error: r.error });
    return { status: r.status };
  },
);
