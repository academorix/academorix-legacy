import type { SiteLocale } from "@academorix/domain";

/*
 * Words the booking and registration hand-off pages say themselves (`/trial`, `/register`; canvas
 * SiteTrialBook, SiteRegister, SiteContact). Everything else on those pages is the academy's own
 * content or the live data. `{name}` is the academy's name, `{date}` a trial's date and time,
 * `{group}` a programme's public name, `{n}` and `{total}` step numbers. Arabic and Russian are
 * drafts for the owner's native read.
 */
export interface BookingStrings {
  breadcrumb: string;
  /** "Step {n} of {total}" and the step names after it. */
  stepOf: string;
  stepPickDate: string;
  stepPickGroup: string;
  stepBook: string;
  stepRegister: string;

  trialTitle: string;
  trialLead: string;
  /** The page's search description. */
  trialDescription: string;
  where: string;
  everywhere: string;
  /** "Next date: {date}" under a place. */
  nextDate: string;
  dates: string;
  /** "Trial dates at {place}". */
  datesAt: string;
  noDateSuits: string;
  noDateSuitsMeta: string;
  /** A date that can't be booked now (never a count). */
  closed: string;
  noTrials: string;
  dateGone: string;
  trialHandOff: string;

  registerTitle: string;
  registerLead: string;
  registerDescription: string;
  groups: string;
  noGroups: string;
  registerHandOff: string;

  /** The hand-off button when the academy's link has no words in any language. */
  continue: string;
  change: string;
  back: string;
  /** No booking or registration link: the academy takes them by phone or email. */
  byContact: string;
  /** No link and no contact details on the site either. */
  notOnline: string;
  /** The contact card beside the hand-off. */
  waysTitle: string;
  allContact: string;
}

export const BOOKING: Record<SiteLocale, BookingStrings> = {
  en: {
    breadcrumb: "Breadcrumb",
    stepOf: "Step {n} of {total}",
    stepPickDate: "Pick a date",
    stepPickGroup: "Pick a group",
    stepBook: "Book your place",
    stepRegister: "Register",

    trialTitle: "Book a trial session",
    trialLead: "Pick a date that suits you, then book your place with {name}.",
    trialDescription: "Upcoming trial sessions at {name}: dates, times and places.",
    where: "Where",
    everywhere: "All places",
    nextDate: "Next date: {date}",
    dates: "Trial dates",
    datesAt: "Trial dates at {place}",
    noDateSuits: "No date suits me",
    noDateSuitsMeta: "Get in touch and the academy will find you a time.",
    closed: "Not open for booking",
    noTrials:
      "There are no trial dates right now. Get in touch and the academy will tell you when the next one opens.",
    dateGone: "That date is no longer open for booking. Pick another date.",
    trialHandOff: "You book on {name}'s own booking page. Choose {date} there.",

    registerTitle: "Register for a place",
    registerLead: "Choose a group, then register with {name}.",
    registerDescription: "Groups at {name} by age, with training days and places.",
    groups: "Groups",
    noGroups: "There are no groups to register for right now.",
    registerHandOff: "You register on {name}'s own registration page. Choose {group} there.",

    continue: "Continue",
    change: "Change",
    back: "Back",
    byContact: "{name} takes bookings by phone or email.",
    notOnline: "{name} doesn't take bookings on this website yet.",
    waysTitle: "Talk to us",
    allContact: "All contact details",
  },
  ar: {
    breadcrumb: "مسار التنقل",
    stepOf: "الخطوة {n} من {total}",
    stepPickDate: "اختر موعدًا",
    stepPickGroup: "اختر مجموعة",
    stepBook: "احجز مكانك",
    stepRegister: "التسجيل",

    trialTitle: "احجز حصة تجريبية",
    trialLead: "اختر الموعد الذي يناسبك، ثم احجز مكانك لدى {name}.",
    trialDescription: "الحصص التجريبية القادمة في {name}: المواعيد والأوقات والأماكن.",
    where: "المكان",
    everywhere: "كل الأماكن",
    nextDate: "الموعد القادم: {date}",
    dates: "مواعيد الحصص التجريبية",
    datesAt: "مواعيد الحصص التجريبية في {place}",
    noDateSuits: "لا يناسبني أي موعد",
    noDateSuitsMeta: "تواصل معنا وستجد لك الأكاديمية وقتًا مناسبًا.",
    closed: "الحجز غير متاح",
    noTrials:
      "لا توجد مواعيد لحصص تجريبية حاليًا. تواصل معنا وستخبرك الأكاديمية عند فتح الموعد القادم.",
    dateGone: "لم يعد هذا الموعد متاحًا للحجز. اختر موعدًا آخر.",
    trialHandOff: "يتم الحجز على صفحة الحجز الخاصة بـ{name}. اختر هناك موعد {date}.",

    registerTitle: "سجّل للحصول على مكان",
    registerLead: "اختر مجموعة، ثم سجّل لدى {name}.",
    registerDescription: "مجموعات {name} حسب العمر، مع أيام التدريب والأماكن المتاحة.",
    groups: "المجموعات",
    noGroups: "لا توجد مجموعات متاحة للتسجيل حاليًا.",
    registerHandOff: "يتم التسجيل على صفحة التسجيل الخاصة بـ{name}. اختر هناك مجموعة {group}.",

    continue: "متابعة",
    change: "تغيير",
    back: "رجوع",
    byContact: "تستقبل {name} الحجوزات عبر الهاتف أو البريد الإلكتروني.",
    notOnline: "لا تستقبل {name} الحجوزات عبر هذا الموقع بعد.",
    waysTitle: "تحدّث إلينا",
    allContact: "كل بيانات التواصل",
  },
  ru: {
    breadcrumb: "Навигационная цепочка",
    stepOf: "Шаг {n} из {total}",
    stepPickDate: "Выберите дату",
    stepPickGroup: "Выберите группу",
    stepBook: "Запишитесь",
    stepRegister: "Регистрация",

    trialTitle: "Запись на пробное занятие",
    trialLead: "Выберите удобную дату, затем запишитесь в {name}.",
    trialDescription: "Ближайшие пробные занятия в {name}: даты, время и место.",
    where: "Где",
    everywhere: "Все места",
    nextDate: "Ближайшая дата: {date}",
    dates: "Даты пробных занятий",
    datesAt: "Даты пробных занятий: {place}",
    noDateSuits: "Мне не подходит ни одна дата",
    noDateSuitsMeta: "Свяжитесь с нами, и академия подберёт для вас время.",
    closed: "Запись закрыта",
    noTrials:
      "Сейчас нет дат пробных занятий. Свяжитесь с нами, и академия сообщит, когда откроется следующая.",
    dateGone: "На эту дату запись уже закрыта. Выберите другую дату.",
    trialHandOff: "Запись проходит на странице {name}. Выберите там дату: {date}.",

    registerTitle: "Регистрация в группу",
    registerLead: "Выберите группу, затем зарегистрируйтесь в {name}.",
    registerDescription: "Группы {name} по возрасту: дни тренировок и свободные места.",
    groups: "Группы",
    noGroups: "Сейчас нет групп, открытых для регистрации.",
    registerHandOff: "Регистрация проходит на странице {name}. Выберите там группу «{group}».",

    continue: "Продолжить",
    change: "Изменить",
    back: "Назад",
    byContact: "{name} принимает записи по телефону или электронной почте.",
    notOnline: "{name} пока не принимает записи через этот сайт.",
    waysTitle: "Свяжитесь с нами",
    allContact: "Все контакты",
  },
};
