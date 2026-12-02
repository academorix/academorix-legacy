import { createHash } from "node:crypto";

import { warn } from "encore.dev/log";
import { notifications } from "~encore/clients";

import { db } from "../../../database/database";

/*
 * The emails an operator gets about the DECISION on their own recovery request (ACA-2707). Asking
 * for recovery is an account change, told by the account-change email (ACA-2772,
 * account-events.ts `recovery.started`). Words only: no link
 * that signs anyone in, no code, no factor, no other operator's name or address. "Not you?" is in
 * every one, because someone holding the inbox may have asked. Best effort: a delivery problem is
 * logged (the kind only) and never undoes the step it reports.
 */

export type RecoveryNoticeEvent = "approved" | "declined";

const COPY: Record<
  "en" | "ar",
  Record<RecoveryNoticeEvent, (when: string) => { subject: string; body: string }>
> = {
  en: {
    approved: (when) => ({
      subject: "Your Ops recovery was approved",
      body: `Another operator approved your recovery. Your old passkeys, authenticator app and backup codes were removed and you were signed out everywhere. Sign in to Ops again with the email link and set up a new passkey or authenticator app before ${when}. You'll get new backup codes. If this wasn't you, tell the Ops team now.`,
    }),
    declined: () => ({
      subject: "Your Ops recovery was declined",
      body: "Another operator declined the recovery request for your account. Nothing changed. If you still can't sign in, talk to the Ops team.",
    }),
  },
  ar: {
    approved: (when) => ({
      subject: "تمت الموافقة على استعادة الوصول إلى Ops",
      body: `وافق مشغّل آخر على طلب الاستعادة. أُزيلت مفاتيح المرور وتطبيق المصادقة والرموز الاحتياطية القديمة، وسُجّل خروجك من كل الأجهزة. سجّل الدخول إلى Ops مجددًا برابط البريد وأعدّ مفتاح مرور أو تطبيق مصادقة جديدًا قبل ${when}. ستحصل على رموز احتياطية جديدة. إن لم تكن أنت، فأبلغ فريق Ops الآن.`,
    }),
    declined: () => ({
      subject: "رُفض طلب استعادة الوصول إلى Ops",
      body: "رفض مشغّل آخر طلب الاستعادة لحسابك. لم يتغيّر شيء. إن كنت لا تزال غير قادر على تسجيل الدخول، فتحدّث إلى فريق Ops.",
    }),
  },
};

/** Pure: the notice for one event, in English or Arabic. */
export function recoveryNotice(
  event: RecoveryNoticeEvent,
  locale: string | null,
  at: Date | null,
): { subject: string; body: string } {
  const lang = locale === "ar" ? "ar" : "en";
  const when = at ? `${at.toISOString().replace("T", " ").slice(0, 16)} UTC` : "";
  return COPY[lang][event](when);
}

const escapeHtml = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/** Email the requester (their own address, read here; the request carries none). */
export async function notifyRequester(
  userUuid: string,
  requestId: string,
  event: RecoveryNoticeEvent,
  at: Date | null,
): Promise<void> {
  try {
    const user = await db.queryRow<{ email: string; locale: string | null }>`
      SELECT email, locale FROM "user" WHERE id = ${userUuid}`;
    if (!user) return;
    const n = recoveryNotice(event, user.locale, at);
    await notifications.sendTransactionalEmail({
      to: user.email,
      subject: n.subject,
      html: `<p>${escapeHtml(n.body)}</p>`,
      text: n.body,
      idempotencyKey: createHash("sha256")
        .update(`operator-recovery:${requestId}:${event}`)
        .digest("hex"),
    });
  } catch (e) {
    warn("operator recovery: requester email not sent", {
      event,
      error: e instanceof Error ? e.name : "error",
    });
  }
}
