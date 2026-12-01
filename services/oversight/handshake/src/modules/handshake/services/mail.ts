import { warn } from "encore.dev/log";
import { notifications } from "~encore/clients";

import type { ContactCodeToSend } from "../functions/store";
import type { ContactLanguage } from "../functions/rules";

/*
 * The one-time code to the contact on an academy's licence (Oversight ask A14), sent as account mail
 * through notifications' transactional email. The message carries the code and nothing else: no
 * inspector, no child, no visit detail, no link (the page is already open on the inspector's phone or
 * the academy's screen). The address and the code are never logged.
 */

const COPY: Record<
  ContactLanguage,
  { subject: string; intro: string; expiry: string; ignore: string }
> = {
  en: {
    subject: "Your code to confirm an inspection visit",
    intro:
      "An inspector from your licensing authority is at your academy. Enter this code on the confirmation page:",
    expiry: "The code works once and expires in 10 minutes.",
    ignore: "If nobody from your academy asked for it, you can ignore this email.",
  },
  ar: {
    subject: "رمز تأكيد زيارة التفتيش",
    intro: "مفتش من جهة الترخيص موجود الآن في أكاديميتك. أدخل هذا الرمز في صفحة التأكيد:",
    expiry: "يُستخدم الرمز مرة واحدة وتنتهي صلاحيته بعد 10 دقائق.",
    ignore: "إذا لم يطلبه أحد من أكاديميتك، يمكنك تجاهل هذه الرسالة.",
  },
  ru: {
    subject: "Код для подтверждения инспекционного визита",
    intro:
      "Инспектор вашего лицензирующего органа находится в вашей академии. Введите этот код на странице подтверждения:",
    expiry: "Код действует один раз и истекает через 10 минут.",
    ignore: "Если никто из вашей академии его не запрашивал, просто проигнорируйте это письмо.",
  },
};

/** The message for one code, in the contact's language. Pure, for the tests. */
export function contactCodeMessage(language: ContactLanguage, code: string) {
  const c = COPY[language];
  const dir = language === "ar" ? "rtl" : "ltr";
  const grouped = `${code.slice(0, 3)} ${code.slice(3)}`;
  return {
    subject: c.subject,
    text: `${c.intro}\n\n${grouped}\n\n${c.expiry}\n${c.ignore}\n`,
    html:
      `<div dir="${dir}" lang="${language}"><p>${c.intro}</p>` +
      `<p style="font-size:28px;font-weight:700;letter-spacing:4px" dir="ltr">${grouped}</p>` +
      `<p>${c.expiry}</p><p>${c.ignore}</p></div>`,
  };
}

/** Sends the code. Best effort: a failed send is logged with the provider status only. */
export async function sendContactCode(send: ContactCodeToSend): Promise<void> {
  try {
    const r = await notifications.sendTransactionalEmail({
      to: send.email,
      ...contactCodeMessage(send.language, send.code),
      idempotencyKey: `inspection-handshake-code-${send.codeId}`,
    });
    if (r.status !== "sent")
      warn("inspection handshake code not sent", {
        status: r.status,
        handshakeId: send.handshakeId,
      });
  } catch {
    warn("inspection handshake code not sent", { status: "error", handshakeId: send.handshakeId });
  }
}
