/**
 * The words the home hero's working board speaks (`src/components/land/sections/home/hero-board-client.tsx`):
 * labels for assistive technology, the names of the fields in a row's detail, its actions and the
 * example note. The board's own data (names, places, amounts) is in the board's language
 * (`boardCopy` in hero-board-data.ts: Arabic on /ar, ACA-2794, else English); these words follow the
 * page. English, Arabic and Russian (the
 * hand-written copy languages, `copyLocale`); the other twelve languages read English. The words the
 * working frames already have (`siteSettings.land.frames`: the note, close, details) win over these,
 * so one edit in Sanity changes both.
 */
import type { CopyLocale } from "@/src/functions/i18n/locale.function";

import type { FrameWords } from "./live-frame-words.function";

export interface HeroBoardWords {
  /** The board's region: what it is an example of. */
  region: string;
  /** The venue segment's name. */
  venues: string;
  /** "Details: <row>", the name of a row's detail. */
  details: string;
  close: string;
  /** What an action that does nothing here answers. */
  hint: string;
  /** What approving a pickup answers (it does change the example, and sends nothing). */
  approved: string;
  /** The names of the detail's fields. */
  place: string;
  coach: string;
  started: string;
  starts: string;
  present: string;
  missing: string;
  none: string;
  item: string;
  amount: string;
  status: string;
  collector: string;
  relation: string;
  time: string;
  /** The detail's actions. */
  openRegister: string;
  sendReminder: string;
  viewReceipt: string;
  approve: string;
  resendCode: string;
}

const EN: HeroBoardWords = {
  region: "Example of the console: the owner's home at 17:00",
  venues: "Venue",
  details: "Details",
  close: "Close",
  hint: "Example screen: nothing here is saved or sent.",
  approved: "Approved in this example only: nothing is saved or sent.",
  place: "Where",
  coach: "Coach",
  started: "Started",
  starts: "Starts",
  present: "Present",
  missing: "Missing",
  none: "None",
  item: "For",
  amount: "Amount",
  status: "Status",
  collector: "Collected by",
  relation: "Relation",
  time: "Pickup time",
  openRegister: "Open the register",
  sendReminder: "Send a reminder",
  viewReceipt: "View the receipt",
  approve: "Approve for today",
  resendCode: "Send the code again",
};

const AR: HeroBoardWords = {
  region: "مثال من لوحة التحكم: الصفحة الرئيسية للمالك عند الساعة 17:00",
  venues: "الموقع",
  details: "التفاصيل",
  close: "إغلاق",
  hint: "شاشة توضيحية: لا يُحفظ أو يُرسل أي شيء هنا.",
  approved: "تمت الموافقة في هذا المثال فقط: لا يُحفظ أو يُرسل أي شيء.",
  place: "المكان",
  coach: "المدرب",
  started: "بدأت",
  starts: "تبدأ",
  present: "الحضور",
  missing: "الغائبون",
  none: "لا أحد",
  item: "مقابل",
  amount: "المبلغ",
  status: "الحالة",
  collector: "يستلمه",
  relation: "صلة القرابة",
  time: "موعد الاستلام",
  openRegister: "فتح سجل الحضور",
  sendReminder: "إرسال تذكير",
  viewReceipt: "عرض الإيصال",
  approve: "الموافقة لليوم",
  resendCode: "إعادة إرسال الرمز",
};

const RU: HeroBoardWords = {
  region: "Пример консоли: главная страница владельца в 17:00",
  venues: "Площадка",
  details: "Подробнее",
  close: "Закрыть",
  hint: "Пример экрана: здесь ничего не сохраняется и не отправляется.",
  approved: "Одобрено только в этом примере: ничего не сохраняется и не отправляется.",
  place: "Где",
  coach: "Тренер",
  started: "Началось",
  starts: "Начнётся",
  present: "Пришли",
  missing: "Нет на занятии",
  none: "Никого",
  item: "За что",
  amount: "Сумма",
  status: "Статус",
  collector: "Забирает",
  relation: "Кем приходится",
  time: "Время",
  openRegister: "Открыть журнал",
  sendReminder: "Отправить напоминание",
  viewReceipt: "Показать квитанцию",
  approve: "Одобрить на сегодня",
  resendCode: "Отправить код ещё раз",
};

const WORDS: Record<CopyLocale, HeroBoardWords> = { en: EN, ar: AR, ru: RU };

/** The locale's words, with the frames' words from the site settings winning where they overlap. */
export function heroBoardWords(
  locale: CopyLocale = "en",
  frames?: Partial<FrameWords> | null,
): HeroBoardWords {
  const out = { ...(WORDS[locale] ?? EN) };
  for (const key of ["hint", "close", "details"] as const) {
    const v = frames?.[key];
    if (typeof v === "string" && v.trim()) out[key] = v;
  }
  return out;
}
