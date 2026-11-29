import { staffIntents } from "@academorix/domain";
import { renderEmail } from "@academorix/emails";
import { warn } from "encore.dev/log";
import { iam, notifications, tenancy } from "~encore/clients";

import { academyFrame } from "../../../../../../lib/academy-mail";
import { authAs } from "../../../../../../lib/synthetic-auth";
import { publicEmailAllowed } from "./rate-limit";

/*
 * Who is told when a registration request arrives or is declined (notification gaps audit, items
 * 3, 4 and 5). Every send is best effort: a failure is logged without an address or a name and
 * never fails the request or the decision it follows.
 *
 *   arrives    the staff who can review it in its scope (`registrations.review` holders whose grant
 *              covers the request's scope) → in-app + push + email (`staff.registration_submitted`, kind
 *              only); the guardian → a confirmation email, from the public link as well (no account).
 *   declined   a guardian WITH an account is told by `registration-decided` (notifications); one
 *              without an account (public link) gets the email here, the only way to reach them.
 *
 * The guardian emails carry no text typed into the form: no guardian name, no child, no reason. The
 * address of a public request is typed by whoever fills the form, so anything typed could be a
 * phishing sentence under the academy's logo. They go through `notifications.sendFamilyEmail`,
 * which holds them while the academy is in setup mode or sandbox and skips a suppressed address.
 */

export interface NoticeRegistration {
  id: string;
  scopePath: string;
  guardian: { userId?: string | null; firstName: string; email: string };
}

export type NoticeSend = (req: {
  to: string;
  subject: string;
  html: string;
  text: string;
  idempotencyKey: string;
}) => Promise<{ status: string }>;

const system = (tenantId: string) => ({
  authData: authAs({ tenantID: tenantId, name: "Registrations" }),
});

/** The reviewing staff: in-app + push + email, kind only (no child, no guardian). */
export async function notifyReviewers(tenantId: string, r: NoticeRegistration): Promise<number> {
  try {
    const as = system(tenantId);
    const { holders } = await iam.permissionHolders(
      { permission: "registrations.review", coversPath: r.scopePath },
      as,
    );
    const intents = staffIntents({
      kind: "registration_submitted",
      recordId: r.id,
      data: { registrationId: r.id },
      recipientUserIds: holders.map((h) => h.userId),
      at: new Date().toISOString(),
    });
    if (!intents.length) return 0;
    await notifications.emitIntents(
      {
        intents: intents.map((i) => ({
          category: i.category,
          kind: i.kind,
          dedupeKey: i.dedupeKey,
          recipientUserId: i.recipientUserId,
          athleteId: null,
          title: i.title,
          body: i.body,
          createdAt: i.createdAt,
          // Push as well (row 15.12): a tap opens the request under the staff persona.
          channels: ["in_app", "push", "email"],
          data: i.data as unknown as Record<string, string | number | boolean | null>,
        })),
      },
      as,
    );
    return intents.length;
  } catch (e) {
    warn("registration: reviewers not notified", {
      error: e instanceof Error ? e.constructor.name : "error",
    });
    return 0;
  }
}

/**
 * The guardian's email: `received` for every request; `declined` only for a guardian without an
 * account (the caller checks). Returns whether it went out.
 */
export async function emailGuardian(
  tenantId: string,
  r: NoticeRegistration,
  kind: "received" | "declined",
  send: NoticeSend = (x) => notifications.sendFamilyEmail({ ...x, tenantId }, system(tenantId)),
): Promise<boolean> {
  try {
    // No account = an address typed on a public form: capped per address across academies.
    if (!r.guardian.userId && !(await publicEmailAllowed(r.guardian.email))) {
      warn("registration: guardian email held by the per-address cap", { registration: r.id });
      return false;
    }
    const { frame, locale } = await academyFrame(tenantId, (q) => tenancy.brandingFor(q));
    const mail = await renderEmail("registration-notice", {
      academy: frame,
      kind,
      // Nothing typed into the form goes into the email: the address may be a stranger's, and the
      // academy's logo sits on it. A generic greeting, always.
      recipientFirstName: null,
      locale,
    });
    const out = await send({
      to: r.guardian.email,
      ...mail,
      idempotencyKey: `registration-${kind}-${r.id}`,
    });
    if (out.status === "sent") return true;
    // `skipped`: held (setup mode / sandbox), suppressed address, or no provider configured.
    warn("registration: guardian email not sent", { registration: r.id, status: out.status });
  } catch (e) {
    warn("registration: guardian email failed", {
      registration: r.id,
      error: e instanceof Error ? e.constructor.name : "error",
    });
  }
  return false;
}

/** After a request is saved: tell the reviewers and confirm to the guardian. */
export async function notifySubmitted(tenantId: string, r: NoticeRegistration): Promise<void> {
  await notifyReviewers(tenantId, r);
  await emailGuardian(tenantId, r, "received");
}

/** After a decline: a guardian without an account is emailed (others get the in-app notice). */
export async function notifyDeclined(tenantId: string, r: NoticeRegistration): Promise<void> {
  if (r.guardian.userId) return;
  await emailGuardian(tenantId, r, "declined");
}
