import type { SiteLocale } from "@academorix/domain";

import type { EmbedWidget } from "@/lib/embed";

/*
 * Words the embeddable widgets say themselves (canvas EmbedTrialHost, EmbedCatalogue,
 * EmbedFallback). The academy's own words (group names, places, its button labels) come from its
 * published site; the loader on the host page has its own short list (public/embed/v1/loader.js).
 * Arabic and Russian are drafts for the owner's native read.
 */
export interface WidgetStrings {
  /** The widget's heading: what it is. The academy's name follows it for screen readers. */
  title: Record<EmbedWidget, string>;
  /** The link under a list to the same list on the academy's own site. */
  seeAll: Record<EmbedWidget, string>;
  /** The trial hand-off button when the academy set no label of its own. */
  bookTrial: string;
  /** Said under the hand-off button. */
  bookNote: string;
  /** The open-day banner's button when the academy set no label. */
  bookPlace: string;
  /** A programme card's button when the academy set no label. */
  register: string;
  /** Nothing chosen for this widget on the academy's site yet. */
  nothing: string;
  /** The link to the academy's site home, under "nothing" and the unavailable line. */
  visitSite: string;
  /** Rate limited, with the academy's own phone number. */
  limitedCall: string;
  /** Rate limited, without a phone number on the site. */
  limited: string;
  /** "Call us on {phone}" (a tel: link). */
  call: string;
  /** A trial that can't be booked online right now. */
  full: string;
  /** The week list's hidden caption. */
  week: string;
  /** The tag in the head of a frame opened with a test key (canvas SiteStates "Test-key widget"). */
  testTag: string;
  /** The line under it: what a test key does. */
  testLine: string;
}

export const WIDGETS: Record<SiteLocale, WidgetStrings> = {
  en: {
    title: {
      timetable: "Training times",
      programmes: "Programmes",
      "open-day": "Next trial session",
      trial: "Book a trial",
      branches: "Our branches",
      results: "Fixtures and results",
      register: "Register with {name}",
      enquiry: "Ask us a question",
    },
    seeAll: {
      timetable: "The full timetable on our website",
      programmes: "All programmes on our website",
      "open-day": "All trial dates on our website",
      trial: "All trial dates on our website",
      branches: "Our branches on our website",
      results: "All fixtures and results on our website",
      register: "Register on our website",
      enquiry: "Contact us on our website",
    },
    bookTrial: "Book a trial",
    bookNote: "Booking opens on our website in a new tab.",
    bookPlace: "Book a place",
    register: "Register",
    nothing: "Nothing to show here yet.",
    visitSite: "Visit our website",
    limitedCall: "Too many requests from this network. Please call us on {phone}.",
    limited: "Too many requests from this network. Please try again in a few minutes.",
    call: "Call us on {phone}",
    full: "Full",
    week: "Training times each week",
    testTag: "Test key",
    testLine: "Test key: every check runs, nothing is saved and no one is told.",
  },
  ar: {
    title: {
      timetable: "مواعيد التدريب",
      programmes: "البرامج",
      "open-day": "أقرب حصة تجريبية",
      trial: "احجز حصة تجريبية",
      branches: "فروعنا",
      results: "المباريات والنتائج",
      register: "سجّل في {name}",
      enquiry: "اسألنا",
    },
    seeAll: {
      timetable: "الجدول الكامل على موقعنا",
      programmes: "كل البرامج على موقعنا",
      "open-day": "كل مواعيد الحصص التجريبية على موقعنا",
      trial: "كل مواعيد الحصص التجريبية على موقعنا",
      branches: "فروعنا على موقعنا",
      results: "كل المباريات والنتائج على موقعنا",
      register: "سجّلوا على موقعنا",
      enquiry: "تواصلوا معنا عبر موقعنا",
    },
    bookTrial: "احجز حصة تجريبية",
    bookNote: "يُفتح الحجز على موقعنا في علامة تبويب جديدة.",
    bookPlace: "احجز مكانًا",
    register: "سجّل الآن",
    nothing: "لا يوجد ما يُعرض هنا بعد.",
    visitSite: "زوروا موقعنا",
    limitedCall: "طلبات كثيرة من هذه الشبكة. يُرجى الاتصال بنا على {phone}.",
    limited: "طلبات كثيرة من هذه الشبكة. يُرجى المحاولة بعد دقائق.",
    call: "اتصلوا بنا على {phone}",
    full: "مكتمل",
    week: "مواعيد التدريب الأسبوعية",
    testTag: "مفتاح تجريبي",
    testLine: "مفتاح تجريبي: تُجرى كل الفحوص، ولا يُحفظ شيء ولا يُبلَّغ أحد.",
  },
  ru: {
    title: {
      timetable: "Расписание тренировок",
      programmes: "Программы",
      "open-day": "Ближайшее пробное занятие",
      trial: "Записаться на пробное занятие",
      branches: "Наши филиалы",
      results: "Матчи и результаты",
      register: "Запись в {name}",
      enquiry: "Задайте нам вопрос",
    },
    seeAll: {
      timetable: "Полное расписание на нашем сайте",
      programmes: "Все программы на нашем сайте",
      "open-day": "Все даты пробных занятий на нашем сайте",
      trial: "Все даты пробных занятий на нашем сайте",
      branches: "Наши филиалы на нашем сайте",
      results: "Все матчи и результаты на нашем сайте",
      register: "Записаться на нашем сайте",
      enquiry: "Связаться с нами на нашем сайте",
    },
    bookTrial: "Записаться на пробное",
    bookNote: "Запись откроется на нашем сайте в новой вкладке.",
    bookPlace: "Записаться",
    register: "Записаться",
    nothing: "Здесь пока ничего нет.",
    visitSite: "Перейти на наш сайт",
    limitedCall: "Слишком много запросов из этой сети. Позвоните нам: {phone}.",
    limited: "Слишком много запросов из этой сети. Попробуйте через несколько минут.",
    call: "Позвонить нам: {phone}",
    full: "Мест нет",
    week: "Расписание тренировок на неделю",
    testTag: "Тестовый ключ",
    testLine:
      "Тестовый ключ: все проверки выполняются, но ничего не сохраняется и никто не получает уведомлений.",
  },
};
