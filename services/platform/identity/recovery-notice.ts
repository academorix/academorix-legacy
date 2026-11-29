import { createHash } from "node:crypto";

import { warn } from "encore.dev/log";
import { notifications } from "~encore/clients";

import { db } from "./db";

/*
 * The emails an operator gets about their own recovery request (ACA-2707). Words only: no link
 * that signs anyone in, no code, no factor, no other operator's name or address. "Not you?" is in
 * every one, because someone holding the inbox may have asked. Best effort: a delivery problem is
 * logged (the kind only) and never undoes the step it reports.
 */

export type RecoveryNoticeEvent = "requested" | "approved" | "declined";

const COPY: Record<
  "en" | "ar",
  Record<RecoveryNoticeEvent, (when: string) => { subject: string; body: string }>
> = {
  en: {
    requested: (when) => ({
      subject: "You asked for second-factor recovery in Academorix Ops",
      body: `We received a request to recover access to Ops for your account. Nothing changes until another operator checks with you and approves it, no sooner than ${when}. If this wasn't you, tell the Ops team now.`,
    }),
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
    requested: (when) => ({
      subject: "طلبتَ استعادة عامل التحقق الثاني في Academorix Ops",
      body: `تلقّينا طلبًا لاستعادة الوصول إلى Ops لحسابك. لن يتغيّر شيء حتى يتحقّق منك مشغّل آخر ويوافق، ولن يكون ذلك قبل ${when}. إن لم تكن أنت، فأبلغ فريق Ops الآن.`,
    }),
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
