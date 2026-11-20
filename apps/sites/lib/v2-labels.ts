import type { SiteCadence } from "@academorix/domain";

import { classicTable, type ClassicSiteLocale } from "./labels.ts";

/*
 * The few words the redesigned site frame says itself (everything else is the academy's own
 * content). Arabic and Russian are DRAFTS for the owner's native read (Stage 1 report).
 */
export interface V2Labels {
  menu: string;
  ages: string;
  agesUpTo: string;
  cadence: Record<SiteCadence, string>;
  availability: { open: string; few: string; full: string };
  bookable: string;
  unavailable: string;
  group: string;
  rest: string;
  /** The schedule when no chosen group has a weekly time. */
  scheduleNone: string;
  noTrials: string;
  directions: string;
  /** Said (visually hidden) after a link that opens a new tab. */
  newTab: string;
  /** The list of sports a branch offers (names from the sport registry). */
  sports: string;
  visit: string;
  contact: string;
  follow: string;
  links: string;
  scheduleCaption: string;
}

const CLASSIC_V2_LABELS: Record<ClassicSiteLocale, V2Labels> = {
  en: {
    menu: "Menu",
    ages: "Ages {min} to {max}",
    agesUpTo: "Up to age {max}",
    cadence: { monthly: "a month", termly: "a term", annual: "a year" },
    availability: { open: "Places available", few: "Few places left", full: "Full" },
    bookable: "Places open",
    unavailable: "This list isn't available right now. Please try again later.",
    group: "Group",
    rest: "Rest",
    scheduleNone: "Ask us for this term's training times.",
    noTrials: "No upcoming dates right now. Check back soon.",
    directions: "Get directions",
    newTab: "(opens in a new tab)",
    sports: "Sports",
    visit: "Visit",
    contact: "Contact",
    follow: "Follow",
    links: "Links",
    scheduleCaption: "Training times each week",
  },
  ar: {
    menu: "القائمة",
    ages: "الأعمار من {min} إلى {max}",
    agesUpTo: "حتى سن {max}",
    cadence: { monthly: "شهريًا", termly: "لكل فصل دراسي", annual: "سنويًا" },
    availability: { open: "الأماكن متاحة", few: "أماكن قليلة متبقية", full: "مكتمل" },
    bookable: "الحجز متاح",
    unavailable: "هذه القائمة غير متاحة الآن. يُرجى المحاولة لاحقًا.",
    group: "المجموعة",
    rest: "راحة",
    scheduleNone: "اسألونا عن مواعيد التدريب لهذا الفصل.",
    noTrials: "لا توجد مواعيد قادمة حاليًا. تابعونا قريبًا.",
    directions: "احصل على الاتجاهات",
    newTab: "(يفتح في علامة تبويب جديدة)",
    sports: "الرياضات",
    visit: "زورونا",
    contact: "تواصل معنا",
    follow: "تابعونا",
    links: "روابط",
    scheduleCaption: "مواعيد التدريب الأسبوعية",
  },
  ru: {
    menu: "Меню",
    ages: "Возраст от {min} до {max} лет",
    agesUpTo: "До {max} лет",
    cadence: { monthly: "в месяц", termly: "за четверть", annual: "в год" },
    availability: { open: "Есть места", few: "Осталось мало мест", full: "Мест нет" },
    bookable: "Запись открыта",
    unavailable: "Этот список сейчас недоступен. Попробуйте позже.",
    group: "Группа",
    rest: "Нет занятий",
    scheduleNone: "Уточните у нас расписание тренировок на этот сезон.",
    noTrials: "Ближайших дат пока нет. Загляните позже.",
    directions: "Как добраться",
    newTab: "(откроется в новой вкладке)",
    sports: "Виды спорта",
    visit: "Адрес",
    contact: "Контакты",
    follow: "Мы в соцсетях",
    links: "Ссылки",
    scheduleCaption: "Расписание тренировок на неделю",
  },
};

export const V2_LABELS = classicTable(CLASSIC_V2_LABELS);
