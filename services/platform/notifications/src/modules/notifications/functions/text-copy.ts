/*
 * FOLLOWUP-G: the words an SMS or WhatsApp message carries. Kind-only, in the recipient's
 * language: what kind of notice is waiting, never a child's name, a person's name, an amount
 * detail or any special-category fact (a status word, a diagnosis, a concern). The notification's
 * own title and body (which may name a child) never reach a text; the short link opens the app,
 * where access is checked. Pure (no Encore, no I/O) so it runs under plain vitest.
 *
 * An academy's own SMS / WhatsApp wording (2.47) still wins, but its `{{defaultTitle}}` /
 * `{{defaultBody}}` slots are filled with these kind-only words (core.ts `textNotice`).
 */

export type TextLocale = "en" | "ar" | "ru";

type Line = Record<TextLocale, string>;

/** Per kind; a kind without its own line takes its category's. */
const KIND: Record<string, Line> = {
  "safeguarding.emergency_alert": {
    en: "Emergency alert. Open the app now.",
    ar: "تنبيه طارئ. افتح التطبيق الآن.",
    ru: "Экстренное оповещение. Откройте приложение сейчас.",
  },
  "safeguarding.concern_raised": {
    en: "A safeguarding concern needs your attention. Open the app.",
    ar: "مخاوف تتعلق بالحماية تحتاج إلى انتباهك. افتح التطبيق.",
    ru: "Вопрос защиты детей требует вашего внимания. Откройте приложение.",
  },
  "safeguarding.pickup_notice": {
    en: "A pickup was recorded. Open the app for details.",
    ar: "سُجّل استلام. افتح التطبيق للتفاصيل.",
    ru: "Записан забор ребёнка. Подробности в приложении.",
  },
  "safeguarding.pickup_blocked": {
    en: "Pickup alert. Open the app now.",
    ar: "تنبيه استلام. افتح التطبيق الآن.",
    ru: "Оповещение о заборе ребёнка. Откройте приложение сейчас.",
  },
  "safeguarding.late_pickup": {
    en: "Children are still waiting for pickup. Open the app.",
    ar: "ما زال أطفال بانتظار الاستلام. افتح التطبيق.",
    ru: "Дети всё ещё ждут, когда их заберут. Откройте приложение.",
  },
  "safeguarding.incident_reported": {
    en: "An incident was reported. Open the app.",
    ar: "أُبلغ عن حادثة. افتح التطبيق.",
    ru: "Сообщено о происшествии. Откройте приложение.",
  },
  "staff.incident_reported_staff": {
    en: "An incident was reported. Open the app.",
    ar: "أُبلغ عن حادثة. افتح التطبيق.",
    ru: "Сообщено о происшествии. Откройте приложение.",
  },
  "account.new_sign_in": {
    en: "New sign-in to your account. If it wasn't you, open the app.",
    ar: "تسجيل دخول جديد إلى حسابك. إن لم يكن أنت، افتح التطبيق.",
    ru: "Новый вход в вашу учётную запись. Если это были не вы, откройте приложение.",
  },
  "account.password_changed": {
    en: "Your password was changed. If it wasn't you, open the app.",
    ar: "تغيّرت كلمة مرورك. إن لم يكن أنت، افتح التطبيق.",
    ru: "Ваш пароль изменён. Если это были не вы, откройте приложение.",
  },
  "account.access_changed": {
    en: "Your access changed. Open the app for details.",
    ar: "تغيّرت صلاحياتك. افتح التطبيق للتفاصيل.",
    ru: "Ваш доступ изменён. Подробности в приложении.",
  },
  "payments.payment_failed": {
    en: "A payment didn't go through. Open the app to pay.",
    ar: "لم تتم عملية دفع. افتح التطبيق للدفع.",
    ru: "Платёж не прошёл. Откройте приложение, чтобы оплатить.",
  },
  "payments.membership_suspended": {
    en: "A membership is on hold for an unpaid invoice. Open the app.",
    ar: "عضوية معلّقة بسبب فاتورة غير مدفوعة. افتح التطبيق.",
    ru: "Абонемент приостановлен из-за неоплаченного счёта. Откройте приложение.",
  },
  "payments.invoice_issued": {
    en: "A new invoice is ready. Open the app.",
    ar: "فاتورة جديدة جاهزة. افتح التطبيق.",
    ru: "Новый счёт готов. Откройте приложение.",
  },
  "payments.payment_due": {
    en: "A payment is due soon. Open the app to pay.",
    ar: "موعد دفعة قريب. افتح التطبيق للدفع.",
    ru: "Скоро срок оплаты. Откройте приложение, чтобы оплатить.",
  },
  "payments.payment_received": {
    en: "Payment received. Thank you.",
    ar: "تم استلام الدفعة. شكرًا لك.",
    ru: "Платёж получен. Спасибо.",
  },
  "announcements.family_invite": {
    en: "You're invited to join your family's academy on Academorix. Accept the invite:",
    ar: "أنت مدعو للانضمام إلى أكاديمية عائلتك على Academorix. اقبل الدعوة:",
    ru: "Вас приглашают присоединиться к академии вашей семьи в Academorix. Примите приглашение:",
  },
};

const CATEGORY: Record<string, Line> = {
  schedule: {
    en: "A session or match changed. Open the app for details.",
    ar: "تغيّر موعد حصة أو مباراة. افتح التطبيق للتفاصيل.",
    ru: "Изменилось занятие или матч. Подробности в приложении.",
  },
  rsvp: {
    en: "Please answer for an upcoming session. Open the app.",
    ar: "يُرجى الرد بخصوص حصة قادمة. افتح التطبيق.",
    ru: "Ответьте насчёт предстоящего занятия. Откройте приложение.",
  },
  attendance: {
    en: "An attendance update is waiting. Open the app.",
    ar: "تحديث حضور بانتظارك. افتح التطبيق.",
    ru: "Есть новости о посещаемости. Откройте приложение.",
  },
  progress: {
    en: "A progress update is waiting. Open the app.",
    ar: "تحديث تقدّم بانتظارك. افتح التطبيق.",
    ru: "Есть новости о прогрессе. Откройте приложение.",
  },
  payments: {
    en: "A payment update is waiting. Open the app.",
    ar: "تحديث دفع بانتظارك. افتح التطبيق.",
    ru: "Есть новости об оплате. Откройте приложение.",
  },
  announcements: {
    en: "News from the academy. Open the app.",
    ar: "أخبار من الأكاديمية. افتح التطبيق.",
    ru: "Новости от академии. Откройте приложение.",
  },
  documents: {
    en: "A document needs your attention. Open the app.",
    ar: "مستند يحتاج إلى انتباهك. افتح التطبيق.",
    ru: "Документ требует вашего внимания. Откройте приложение.",
  },
  safeguarding: {
    en: "A safeguarding notice is waiting. Open the app.",
    ar: "إشعار حماية بانتظارك. افتح التطبيق.",
    ru: "Ожидает уведомление о защите детей. Откройте приложение.",
  },
};

const FALLBACK: Line = {
  en: "You have a new notification. Open the app.",
  ar: "لديك إشعار جديد. افتح التطبيق.",
  ru: "У вас новое уведомление. Откройте приложение.",
};

export const textLocale = (l: string | null | undefined): TextLocale =>
  l === "ar" ? "ar" : l === "ru" ? "ru" : "en";

/** The kind-only line an SMS / WhatsApp message carries for this kind. */
export function textNotice(
  n: { category: string; kind: string },
  locale: string | null | undefined,
): string {
  const l = textLocale(locale);
  return (KIND[`${n.category}.${n.kind}`] ?? CATEGORY[n.category] ?? FALLBACK)[l];
}

/** An SMS names its academy first (WhatsApp's template carries it as its own parameter). */
export const smsText = (academyName: string, line: string): string =>
  academyName ? `${academyName}: ${line}` : line;
