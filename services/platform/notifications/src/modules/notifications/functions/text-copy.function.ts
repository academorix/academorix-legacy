/**
 * The text channels' words (SMS, WhatsApp): the kind-only lines of every notice, the kind-only push
 * titles and bodies, and the automatic reply to a family who writes while the academy has messaging
 * off (ACA-2889 follow-up). Pure. The notice lines are en / ar / ru; the automatic reply is written
 * in all fifteen languages (ACA-2908).
 */

/*
 * FOLLOWUP-G: the words an SMS or WhatsApp message carries. Kind-only, in the recipient's
 * language: what kind of notice is waiting, never a child's name, a person's name, an amount
 * detail or any special-category fact (a status word, a diagnosis, a concern). The notification's
 * own title and body (which may name a child) never reach a text; the short link opens the app,
 * where access is checked. Pure (no Encore, no I/O) so it runs under plain vitest.
 *
 * An academy's own SMS / WhatsApp wording (2.47) still wins, but its `{{defaultTitle}}` /
 * `{{defaultBody}}` slots are filled with these kind-only words (core.ts `textNotice`).
 *
 * A member's own account-recovery texts (ACA-2768) are the one exception to "three languages": they
 * may be the only channel the person holding the mailbox doesn't, so they are written in all fifteen
 * (`accountRecoveryNotice` in @academorix/emails, the same words as the devices' notice) and say how
 * to stop it without the email; core.ts appends the request's own "This wasn't me" short link.
 */

import {
  accountRecoveryNotice,
  emailLocale,
  type AccountRecoveryNoticeStage,
  type FullCopy,
} from "@academorix/emails";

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
    ar: "أنت مدعو للانضمام إلى أكاديمية عائلتك على أكاديموريكس. اقبل الدعوة:",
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

/*
 * The automatic reply (ACA-2889 follow-up, CTO 30 Nov 2026): sent at most once a day to a family
 * member whose WhatsApp reply arrives while the academy has messaging switched off itself (never
 * during an outage or under the kill switch: messaging decides, whatsapp-inbound.ts). Generic on
 * purpose: no child's name, no person, no academy detail (the in-window session text names no one;
 * the WhatsApp template, if Meta's window has closed, adds only the academy's display name as its
 * {{1}}, as for every text). Never edited per academy: it is not a notice kind, so no academy copy
 * reaches it.
 *
 * ACA-2908: written in all fifteen languages (`FullCopy`, checked by the type), so no family reads
 * English by fallback. The English, Arabic and Russian lines are the CTO-approved originals; the other
 * twelve use the academy word each language's email catalogue already uses (学院, Akademie, akademya
 * ...) and the same register (formal "Sie" / "vous" in de / fr, informal "tú" in es).
 */
const INBOUND_AUTO_REPLY: FullCopy<string> = {
  en: "This academy isn't receiving messages here right now. Please contact them directly.",
  ar: "هذه الأكاديمية لا تستقبل الرسائل هنا حاليًا. يُرجى التواصل معها مباشرةً.",
  hi: "यह अकादमी अभी यहाँ संदेश स्वीकार नहीं कर रही है। कृपया उनसे सीधे संपर्क करें।",
  ur: "یہ اکیڈمی فی الحال یہاں پیغامات وصول نہیں کر رہی۔ براہِ کرم ان سے براہِ راست رابطہ کریں۔",
  bn: "এই একাডেমি এখন এখানে বার্তা গ্রহণ করছে না। অনুগ্রহ করে তাদের সঙ্গে সরাসরি যোগাযোগ করুন।",
  ml: "ഈ അക്കാദമി ഇപ്പോൾ ഇവിടെ സന്ദേശങ്ങൾ സ്വീകരിക്കുന്നില്ല. ദയവായി അവരെ നേരിട്ട് ബന്ധപ്പെടുക.",
  fil: "Hindi tumatanggap ng mga mensahe rito ang akademyang ito sa ngayon. Mangyaring direktang makipag-ugnayan sa kanila.",
  fa: "این آکادمی در حال حاضر پیام‌ها را در اینجا دریافت نمی‌کند. لطفاً مستقیماً با آن تماس بگیرید.",
  ru: "Сейчас академия не принимает здесь сообщения. Пожалуйста, свяжитесь с ней напрямую.",
  "zh-Hans": "该学院目前不在此处接收消息，请直接与其联系。",
  fr: "Cette académie ne reçoit pas de messages ici pour le moment. Veuillez la contacter directement.",
  es: "Esta academia no está recibiendo mensajes por aquí en este momento. Por favor, contáctala directamente.",
  "pt-BR":
    "Esta academia não está recebendo mensagens aqui no momento. Entre em contato com ela diretamente.",
  de: "Diese Akademie nimmt hier derzeit keine Nachrichten entgegen. Bitte wenden Sie sich direkt an sie.",
  tr: "Bu akademi şu anda burada mesaj almıyor. Lütfen doğrudan akademiyle iletişime geçin.",
};

/**
 * The automatic reply's words in the recipient's language: any of the fifteen (`ar-SA` reads `ar`,
 * `zh-CN` reads `zh-Hans`, `tl` reads `fil`); an unknown tag or none reads English.
 */
export const inboundAutoReplyText = (locale: string | null | undefined): string =>
  INBOUND_AUTO_REPLY[emailLocale(locale)];

export const textLocale = (l: string | null | undefined): TextLocale =>
  l === "ar" ? "ar" : l === "ru" ? "ru" : "en";

/** The recovery kinds and the stage of `accountRecoveryNotice` each one speaks for. */
const RECOVERY_STAGE: Readonly<Record<string, AccountRecoveryNoticeStage>> = {
  "account.member_recovery_requested": "requested",
  "account.member_recovery_completed": "completed",
};

/** Is this a member's own account-recovery notice (ACA-2768)? */
export const isMemberRecoveryNotice = (n: { category: string; kind: string }): boolean =>
  Object.prototype.hasOwnProperty.call(RECOVERY_STAGE, `${n.category}.${n.kind}`);

/** The kind-only line an SMS / WhatsApp message carries for this kind. */
export function textNotice(
  n: { category: string; kind: string },
  locale: string | null | undefined,
): string {
  const key = `${n.category}.${n.kind}`;
  if (Object.prototype.hasOwnProperty.call(RECOVERY_STAGE, key))
    return accountRecoveryNotice(RECOVERY_STAGE[key] ?? "requested", emailLocale(locale)).text;
  const l = textLocale(locale);
  return (KIND[`${n.category}.${n.kind}`] ?? CATEGORY[n.category] ?? FALLBACK)[l];
}

/*
 * Spec 050 Requirement 15.2: a push shows on the lock screen, so for these categories it carries
 * kind-only words too: a pickup, a check-in stage, an incident, a document reminder, a clearance or
 * a milestone story would otherwise name the child (and a pickup the person who collected them).
 * The inbox row inside the app keeps the producer's text, behind the app's access checks.
 */
const KIND_ONLY_PUSH = new Set(["safeguarding", "attendance", "documents", "progress"]);

/**
 * The one kind in those categories that keeps its producer's words: an emergency alert's title and
 * message are the academy's broadcast (weather, lightning, facility), name no child, and must be
 * readable without opening the app.
 */
const PRODUCER_PUSH = new Set(["safeguarding.emergency_alert"]);

/*
 * Match Day goals (ACA-368, CTO ruling 28 Nov) are not kind-only: the team-family goal
 * (`schedule.match_goal`) keeps its producer's words, "Goal! <team> <score>", which name no child
 * and carry no athlete id (`matchIntents` builds them from the team and score only). Only the
 * scorer's own guardians and the scorer themself are addressed the named
 * `schedule.match_goal_own_child`, decided per recipient on the server.
 */

/** Does this kind's push carry kind-only words (never the notice's own title and body)? */
export const kindOnlyPush = (n: { category: string; kind: string }): boolean =>
  KIND_ONLY_PUSH.has(n.category) && !PRODUCER_PUSH.has(`${n.category}.${n.kind}`);

/** A kind-only push title per kind; a kind without its own takes its category's. */
const PUSH_TITLE_KIND: Record<string, Line> = {
  "safeguarding.pickup_notice": {
    en: "Pickup recorded",
    ar: "تم تسجيل الاستلام",
    ru: "Забор ребёнка записан",
  },
  "safeguarding.pickup_blocked": {
    en: "Pickup alert",
    ar: "تنبيه استلام",
    ru: "Оповещение о заборе ребёнка",
  },
  "safeguarding.late_pickup": {
    en: "Still waiting for pickup",
    ar: "بانتظار الاستلام",
    ru: "Ребёнка ещё не забрали",
  },
  "safeguarding.incident_reported": {
    en: "Incident report",
    ar: "تقرير حادثة",
    ru: "Отчёт о происшествии",
  },
  "safeguarding.concern_raised": {
    en: "Safeguarding concern",
    ar: "مخاوف تتعلق بالحماية",
    ru: "Вопрос защиты детей",
  },
  "attendance.checked_in": {
    en: "Check-in recorded",
    ar: "تم تسجيل الحضور",
    ru: "Приход отмечен",
  },
  "documents.document_expiring": {
    en: "A document is expiring",
    ar: "مستند يقترب من انتهاء صلاحيته",
    ru: "Срок действия документа истекает",
  },
  "progress.story_posted": {
    en: "A new story",
    ar: "قصة جديدة",
    ru: "Новая история",
  },
};

const PUSH_TITLE_CATEGORY: Record<string, Line> = {
  safeguarding: {
    en: "Safeguarding notice",
    ar: "إشعار حماية",
    ru: "Уведомление о защите детей",
  },
  attendance: {
    en: "Attendance update",
    ar: "تحديث الحضور",
    ru: "Новости о посещаемости",
  },
  documents: {
    en: "Document update",
    ar: "تحديث مستند",
    ru: "Новости о документе",
  },
  progress: {
    en: "Progress update",
    ar: "تحديث التقدّم",
    ru: "Новости о прогрессе",
  },
};

const PUSH_TITLE_FALLBACK: Line = {
  en: "New notification",
  ar: "إشعار جديد",
  ru: "Новое уведомление",
};

/**
 * The kind-only push for this kind in the recipient's language: a title naming the kind of notice
 * and the same line an SMS carries. Never a child's or a person's name, never a status, a
 * diagnosis, a document label or a time.
 */
export function pushNotice(
  n: { category: string; kind: string },
  locale: string | null | undefined,
): { title: string; body: string } {
  const l = textLocale(locale);
  const title = PUSH_TITLE_KIND[`${n.category}.${n.kind}`] ?? PUSH_TITLE_CATEGORY[n.category];
  return { title: (title ?? PUSH_TITLE_FALLBACK)[l], body: textNotice(n, locale) };
}

/** An SMS names its academy first (WhatsApp's template carries it as its own parameter). */
export const smsText = (academyName: string, line: string): string =>
  academyName ? `${academyName}: ${line}` : line;

/** The recovery page's path after the sign-in host: a 256-bit token in the fragment. */
const RECOVERY_PATH = /^\/recover\/cancel#t=[A-Za-z0-9_-]{43}$/;
/** A recovery text's short link never outlives this (the longest wait, 720 hours, plus two days). */
const RECOVERY_LINK_MAX_MS = 32 * 86_400_000;

/**
 * ACA-2768: what a member's recovery text links to (a secure short link, core.ts `messageText`):
 * the notice's own "This wasn't me" page, only on this environment's sign-in host (`authUrl`), and
 * until the notice's `expiresAt` (at most 32 days on, never in the past). Null for anything else, so
 * a notice can't make the shortener point a text at another page or host.
 */
export function memberRecoveryTextLink(
  data: unknown,
  authUrl: string,
  now: Date,
): { target: string; expiresAt: Date } | null {
  if (typeof data !== "object" || data === null) return null;
  const link = "link" in data ? data.link : null;
  const expires = "expiresAt" in data ? data.expiresAt : null;
  if (typeof link !== "string" || typeof expires !== "string") return null;
  let origin: string;
  try {
    origin = new URL(authUrl).origin;
  } catch {
    return null;
  }
  if (!link.startsWith(origin) || !RECOVERY_PATH.test(link.slice(origin.length))) return null;
  const at = Date.parse(expires);
  if (!Number.isFinite(at) || at <= now.getTime()) return null;
  return {
    target: link,
    expiresAt: new Date(Math.min(at, now.getTime() + RECOVERY_LINK_MAX_MS)),
  };
}
