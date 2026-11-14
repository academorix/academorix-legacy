import type { SiteLocale } from "@academorix/domain";

/*
 * Words the sections the academy writes say themselves (text, features, numbers, questions, call to
 * action, contact, events; canvas SiteSectionsText, SiteHome, SiteAbout, SiteLegal, SiteEvents,
 * SiteContact, SiteStates). The academy's own words come from its document; these are only the
 * frame's labels around them. Arabic and Russian are drafts for the owner's native read.
 */
export interface SectionStrings {
  /**
   * The quiet line when some of a page's words are not in the visited language yet, keyed by the
   * language they fall back to (SiteStates, "Untranslated text").
   */
  fallback: Record<SiteLocale, string>;
  /** The numbers band's accessible name. */
  numbers: string;
  /** The link from the questions to the page with the academy's contact details. */
  contactUs: string;
  /** A long text page's side contents list. */
  onThisPage: string;
  /** The card under that list. */
  aQuestion: string;
  writeToUs: string;
  /** Contact cards. */
  call: string;
  email: string;
  visit: string;
  follow: string;
  /** "Get directions to {place}" (the link also says it opens a new tab). */
  directionsTo: string;
  /** An action that names what it is for: "Book a place, Winter camp". */
  actionFor: string;
  /** Events. The end of a multi-day date block: "to 24". */
  until: string;
  /** "{time} each day" under a multi-day event's dates. */
  eachDay: string;
  /** "4 days", by plural category. */
  days: Partial<Record<Intl.LDMLPluralRule, string>> & { other: string };
  cancelledNote: string;
}

export const SECTIONS: Record<SiteLocale, SectionStrings> = {
  en: {
    fallback: {
      en: "Some of this page isn't in English yet.",
      ar: "Some of this page isn't in English yet, so it shows in Arabic.",
      ru: "Some of this page isn't in English yet, so it shows in Russian.",
    },
    numbers: "The academy in numbers",
    contactUs: "Contact us",
    onThisPage: "On this page",
    aQuestion: "A question about this page?",
    writeToUs: "Write to us",
    call: "Call us",
    email: "Email us",
    visit: "Visit us",
    follow: "Follow us",
    directionsTo: "Get directions to {place}",
    actionFor: "{action}, {title}",
    until: "to {day}",
    eachDay: "{time} each day",
    days: { one: "{n} day", other: "{n} days" },
    cancelledNote: "This event will not take place.",
  },
  ar: {
    fallback: {
      en: "بعض محتوى هذه الصفحة غير متوفر بالعربية بعد، فيظهر بالإنجليزية.",
      ar: "بعض محتوى هذه الصفحة غير متوفر بالعربية بعد.",
      ru: "بعض محتوى هذه الصفحة غير متوفر بالعربية بعد، فيظهر بالروسية.",
    },
    numbers: "الأكاديمية بالأرقام",
    contactUs: "تواصل معنا",
    onThisPage: "في هذه الصفحة",
    aQuestion: "لديك سؤال عن هذه الصفحة؟",
    writeToUs: "راسلنا",
    call: "اتصل بنا",
    email: "راسلنا بالبريد",
    visit: "زُرنا",
    follow: "تابعنا",
    directionsTo: "احصل على الاتجاهات إلى {place}",
    actionFor: "{action}، {title}",
    until: "حتى {day}",
    eachDay: "{time} كل يوم",
    days: {
      zero: "{n} يوم",
      one: "يوم واحد",
      two: "يومان",
      few: "{n} أيام",
      many: "{n} يومًا",
      other: "{n} يوم",
    },
    cancelledNote: "لن تُقام هذه الفعالية.",
  },
  ru: {
    fallback: {
      en: "Часть этой страницы ещё не переведена на русский, поэтому показана на английском.",
      ar: "Часть этой страницы ещё не переведена на русский, поэтому показана на арабском.",
      ru: "Часть этой страницы ещё не переведена на русский.",
    },
    numbers: "Академия в цифрах",
    contactUs: "Связаться с нами",
    onThisPage: "На этой странице",
    aQuestion: "Есть вопрос по этой странице?",
    writeToUs: "Напишите нам",
    call: "Позвоните нам",
    email: "Напишите на почту",
    visit: "Приходите к нам",
    follow: "Мы в соцсетях",
    directionsTo: "Как добраться: {place}",
    actionFor: "{action}, {title}",
    until: "по {day}",
    eachDay: "{time} каждый день",
    days: { one: "{n} день", few: "{n} дня", many: "{n} дней", other: "{n} дня" },
    cancelledNote: "Это событие не состоится.",
  },
};
