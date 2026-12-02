import { emailLocale, renderEmail } from "@academorix/emails";
import { warn } from "encore.dev/log";
import { notifications } from "~encore/clients";

/*
 * The emails of an account deletion (notification gaps audit, 2026-11-11): "we received your
 * request" (erased within 30 days) and "your account was erased"; and, for a request made on the
 * website (ACA-2557), "confirm the deletion" with the single-use link. Account mail from Academorix,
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

/**
 * The website's deletion link (ACA-2557): "confirm you want to delete your account", with the
 * single-use link, to the account's own address only (never an address the visitor typed that has
 * no account). In the language the request was made in, else the account's. Best effort like the
 * others: a failed send is logged with its status only. `key` dedupes a provider-side retry of
 * the same link (the link's stored identifier, which carries no address).
 */
export async function sendDeletionConfirmMail(
  to: DeletionContact,
  url: string,
  locale: string | null,
  key: string,
): Promise<void> {
  if (!to.email || to.email.endsWith("@invalid.academorix.com")) return;
  try {
    const mail = await renderEmail("event-notice", {
      academy: null,
      kind: "account_deletion_confirm",
      recipientFirstName: firstName(to.name),
      url,
      locale: emailLocale(locale ?? to.locale),
    });
    const r = await notifications.sendTransactionalEmail({
      to: to.email,
      ...mail,
      idempotencyKey: `account-deletion-confirm:${key}`,
    });
    if (r.status !== "sent")
      warn("account deletion email not sent", {
        status: r.status,
        kind: "account_deletion_confirm",
      });
  } catch (e) {
    warn("account deletion email failed", {
      kind: "account_deletion_confirm",
      error: e instanceof Error ? e.constructor.name : "error",
    });
  }
}
