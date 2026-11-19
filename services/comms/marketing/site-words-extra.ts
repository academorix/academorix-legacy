import type { SiteWordText } from "@academorix/domain";

/** English, Arabic and Russian are written here; the twelve other languages come with the translation wave. */
type CoreWords = Pick<Required<SiteWordText>, "en" | "ar" | "ru"> & SiteWordText;

/*
 * Phrases the platform catalogue holds that no file of the sites app ever had: the words of the
 * family emails (sites revamp wave 3g; they lived in `site-forms.ts` COPY) and the trial price rows.
 * They join the seed file's phrases when the catalogue is first filled (site-words.ts). Placeholders:
 * `{academy}` the academy's name, `{group}` / `{when}` / `{place}` the booked session, `{ref}` the
 * reference, `{price}` the trial's price as the academy set it. Arabic and Russian are drafts for a
 * native read; the twelve other languages are added to `seed/site-words.json` by the translation wave
 * and a family in such a language gets these words in English until then. The translation wave puts
 * those under the same key in the seed file (an entry holding only the new language keys); the
 * catalogue joins the two (`catalogueSeed`).
 */
export interface ExtraWord {
  key: string;
  text: CoreWords;
  usedIn: string[];
  /** The characters English may use (Arabic the same, Russian a quarter more). */
  limit: number;
}

const email = (key: string, limit: number, text: CoreWords): ExtraWord => ({
  key: `email.${key}`,
  text,
  usedIn: ["email/family"],
  limit,
});

export const EXTRA_WORDS: readonly ExtraWord[] = [
  email("booked", 60, {
    en: "Your trial is booked",
    ar: "تم حجز حصتك التجريبية",
    ru: "Ваше пробное занятие забронировано",
  }),
  email("booked.free", 60, {
    en: "Your free trial is booked",
    ar: "تم حجز حصتك التجريبية المجانية",
    ru: "Ваше бесплатное пробное занятие забронировано",
  }),
  email("trial", 60, {
    en: "We have your trial request",
    ar: "وصلنا طلب الحصة التجريبية",
    ru: "Мы получили вашу заявку на пробное занятие",
  }),
  email("register", 60, {
    en: "We have your registration",
    ar: "وصلنا طلب التسجيل",
    ru: "Мы получили вашу заявку на регистрацию",
  }),
  email("enquiry", 60, {
    en: "We have your question",
    ar: "وصلنا سؤالك",
    ru: "Мы получили ваш вопрос",
  }),
  email("bookedLine", 160, {
    en: "Your place in {group} is booked: {when} at {place}.",
    ar: "تم حجز مكانك في {group}: {when} في {place}.",
    ru: "Ваше место в группе {group} забронировано: {when}, {place}.",
  }),
  email("bookedLineNoPlace", 160, {
    en: "Your place in {group} is booked: {when}.",
    ar: "تم حجز مكانك في {group}: {when}.",
    ru: "Ваше место в группе {group} забронировано: {when}.",
  }),
  email("cantCome", 160, {
    en: "Can't come? Reply to this email and we free the place for another family.",
    ar: "لا تستطيع الحضور؟ رد على هذه الرسالة لنتيح المكان لعائلة أخرى.",
    ru: "Не сможете прийти? Ответьте на это письмо, и мы освободим место для другой семьи.",
  }),
  email("requestLine", 160, {
    en: "This is a request, not a booking yet. {academy} confirms it within one working day.",
    ar: "هذا طلب وليس حجزًا بعد. تؤكده {academy} خلال يوم عمل واحد.",
    ru: "Это заявка, а не бронь. {academy} подтвердит её в течение одного рабочего дня.",
  }),
  email("answerLine", 160, {
    en: "{academy} answers within one working day.",
    ar: "ترد {academy} خلال يوم عمل واحد.",
    ru: "{academy} ответит в течение одного рабочего дня.",
  }),
  email("reference", 60, {
    en: "Reference {ref}",
    ar: "الرقم المرجعي {ref}",
    ru: "Номер заявки {ref}",
  }),
  email("closing", 100, {
    en: "Changed your mind? Reply to this email.",
    ar: "غيّرت رأيك؟ رُدّ على هذا البريد.",
    ru: "Передумали? Ответьте на это письмо.",
  }),
  email("priceRow", 60, {
    en: "Price: {price}",
    ar: "السعر: {price}",
    ru: "Цена: {price}",
  }),
  email("priceFree", 60, {
    en: "Price: free",
    ar: "السعر: مجاني",
    ru: "Цена: бесплатно",
  }),
  // The text message that carries the sign-in code of a website form (the code, the academy and
  // how long it works): read from the catalogue by the form's language, so it exists in every one.
  email("smsCode", 160, {
    en: "{code} is your code for {academy}. It works for {minutes} minutes. Never share it.",
    ar: "{code} هو رمزك لدى {academy}. يعمل لمدة {minutes} دقائق. لا تشاركه مع أحد.",
    ru: "{code} — ваш код для {academy}. Он действует {minutes} минут. Никому его не сообщайте.",
  }),
];
