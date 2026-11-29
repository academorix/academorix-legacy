import { emailLocale, renderEmail } from "@academorix/emails";
import { warn } from "encore.dev/log";
import { notifications } from "~encore/clients";

/*
 * The two emails of an account deletion (notification gaps audit, 2026-11-11): "we received your
 * request" (with the 30-day grace) and "your account was erased". Account mail from Academorix,
 * to the member's own address, through the transactional door (not held by setup mode: it is about
 * the member's own account, not an academy's family notice). Best effort: a failed send is logged
 * (the status only, never the address) and never fails the deletion or the erasure.
 *
 * The erasure mail needs the address BEFORE the account is anonymised, so the erase job reads it
 * first (`contactOf`) and sends after the erasure committed.
 */

export interface DeletionContact {
  email: string;
  name: string;
  locale: string | null;
}

const firstName = (name: string) => name.trim().split(/\s+/)[0] || null;

export async function sendDeletionMail(
  kind: "account_deletion_requested" | "account_erased",
  to: DeletionContact | null,
  /** `<user id>:<kind>`: dedupes a provider-side retry. */
  key: string,
): Promise<void> {
  // An already-anonymised address (`deleted+…@invalid…`) is never mailed.
  if (!to?.email || to.email.endsWith("@invalid.academorix.com")) return;
  try {
    const mail = await renderEmail("event-notice", {
      academy: null,
      kind,
      recipientFirstName: firstName(to.name),
      locale: emailLocale(to.locale),
    });
    const r = await notifications.sendTransactionalEmail({
      to: to.email,
      ...mail,
      idempotencyKey: `account-deletion:${key}`,
    });
    if (r.status !== "sent") warn("account deletion email not sent", { status: r.status, kind });
  } catch (e) {
    warn("account deletion email failed", {
      kind,
      error: e instanceof Error ? e.constructor.name : "error",
    });
  }
}
