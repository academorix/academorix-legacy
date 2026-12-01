/**
 * The few words the interactive frames speak (labels for assistive technology and one note). Every
 * word of the site is authored in Sanity (`siteSettings.land.frames`, read through the site copy
 * context); these are the words the layer falls back on until that group exists in the schema, in
 * English, Arabic and Russian (the hand-written copy languages, `copyLocale`), so a frame never shows
 * a bare key. The other twelve languages read English. Owed: the Studio field and the language run
 * (owner's rule of 15 Nov: all language work after everything else).
 */
import type { CopyLocale } from "@/src/functions/i18n/locale.function";

import type { FrameWords } from "../../constants/marketing/content/schema/site.constant";

export type { FrameWords };

export const FRAME_WORDS_EN: FrameWords = {
  console: "Example of the console",
  app: "Example of the app",
  hint: "Example screen: nothing here is saved or sent.",
  close: "Close",
  details: "Details",
  options: "Options",
  screens: "Screens of the example",
  screenN: "Screen {n} of {m}",
  scroll: "Scroll the screen",
  addForm: "Add an example item",
  addName: "Name",
  addSubmit: "Add",
  addCancel: "Cancel",
  addEmpty: "New item",
  cardRole: "Movable card",
  cardLift:
    "Lifted: {name}. Left and right arrows change the column, up and down the place, Space drops it, Escape puts it back.",
  cardMoved: "Column {n} of {m}",
  cardDrop: "Dropped. Column {n} of {m}.",
  cardBack: "Put back.",
  owner: "Owner",
  when: "When",
  status: "Status",
  nextStep: "Next step",
  activity: "Activity",
  openRecord: "Open the record",
  escKey: "Esc",
};

const FRAME_WORDS_AR: FrameWords = {
  console: "مثال من لوحة التحكم",
  app: "مثال من التطبيق",
  hint: "شاشة توضيحية: لا يُحفظ أو يُرسل أي شيء هنا.",
  close: "إغلاق",
  details: "التفاصيل",
  options: "الخيارات",
  screens: "شاشات المثال",
  screenN: "الشاشة {n} من {m}",
  scroll: "مرّر الشاشة",
  addForm: "أضف عنصرًا توضيحيًا",
  addName: "الاسم",
  addSubmit: "إضافة",
  addCancel: "إلغاء",
  addEmpty: "عنصر جديد",
  cardRole: "بطاقة قابلة للنقل",
  cardLift:
    "تم رفع: {name}. السهمان الأيمن والأيسر يغيّران العمود، والسهمان الأعلى والأسفل يغيّران الموضع، والمسافة تضعها، وEscape يعيدها.",
  cardMoved: "العمود {n} من {m}",
  cardDrop: "تم وضعها. العمود {n} من {m}.",
  cardBack: "أُعيدت إلى مكانها.",
  owner: "المسؤول",
  when: "الموعد",
  status: "الحالة",
  nextStep: "الخطوة التالية",
  activity: "النشاط",
  openRecord: "افتح السجل",
  escKey: "Esc",
};

const FRAME_WORDS_RU: FrameWords = {
  console: "Пример консоли",
  app: "Пример приложения",
  hint: "Пример экрана: здесь ничего не сохраняется и не отправляется.",
  close: "Закрыть",
  details: "Подробнее",
  options: "Варианты",
  screens: "Экраны примера",
  screenN: "Экран {n} из {m}",
  scroll: "Прокрутить экран",
  addForm: "Добавить пример",
  addName: "Название",
  addSubmit: "Добавить",
  addCancel: "Отмена",
  addEmpty: "Новый элемент",
  cardRole: "Перемещаемая карточка",
  cardLift:
    "Поднята: {name}. Стрелки влево и вправо меняют колонку, вверх и вниз — место, пробел опускает карточку, Escape возвращает её.",
  cardMoved: "Колонка {n} из {m}",
  cardDrop: "Опущена. Колонка {n} из {m}.",
  cardBack: "Возвращена на место.",
  owner: "Ответственный",
  when: "Когда",
  status: "Статус",
  nextStep: "Следующий шаг",
  activity: "Активность",
  openRecord: "Открыть запись",
  escKey: "Esc",
};

const FRAME_WORDS: Record<CopyLocale, FrameWords> = {
  en: FRAME_WORDS_EN,
  ar: FRAME_WORDS_AR,
  ru: FRAME_WORDS_RU,
};

/**
 * The settings words win, key by key; a missing key falls back to the locale's own words (English,
 * Arabic or Russian), then English.
 */
export function frameWords(
  settings?: Partial<FrameWords> | null,
  locale: CopyLocale = "en",
): FrameWords {
  const out = { ...(FRAME_WORDS[locale] ?? FRAME_WORDS_EN) };
  if (!settings) return out;
  for (const key of Object.keys(out) as (keyof FrameWords)[]) {
    const v = settings[key];
    if (typeof v === "string" && v.trim()) out[key] = v;
  }
  return out;
}
