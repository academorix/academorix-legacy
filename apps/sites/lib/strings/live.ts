import type { SiteLocale } from "@academorix/domain";

/*
 * Words the "From your academy" sections (programmes, timetable, trials, fees, branches) and the
 * generated branch and programme pages say themselves (sites revamp, 14 Nov 2026). Everything
 * else on those parts is the academy's own words or the older `V2_LABELS` (lib/v2-labels.ts):
 * availability, cadence, ages, rest, directions, "opens in a new tab". Arabic and Russian are
 * drafts for the owner's native read. `{name}`-style placeholders are filled with `fill`
 * (lib/strings/frame.ts).
 */
export interface LiveStrings {
  /** A card's link to its generated page. */
  details: string;
  /** The same link's accessible name. */
  detailsOf: string;
  /** A programme whose fee the academy does not show. */
  askFees: string;
  /** A price of zero. */
  free: string;
  /** Links from a preview to the page that lists everything. */
  allProgrammes: string;
  fullTimetable: string;
  allTrials: string;
  /** Filter groups (plain links, no script) and their "everything" choice. */
  age: string;
  anyAge: string;
  /** The oldest age band: "Ages 17 and over". */
  agesFrom: string;
  sport: string;
  allSports: string;
  /** Beside today's date in the week. */
  today: string;
  /** The phone's row of day links. */
  pickDay: string;
  /** The phone's day heading, before the count: "Today · 3 groups". */
  todayLead: string;
  /** How many groups train that day, one per plural rule (`Intl.PluralRules`; "{n}" the number). */
  groupsZero: string;
  groupsOne: string;
  groupsTwo: string;
  groupsFew: string;
  groupsMany: string;
  groupsOther: string;
  /** The phone timetable's way between days, for screen readers: "Previous and next day". */
  dayNav: string;
  /** A group's end time on the phone's day list: "to {time}". */
  until: string;
  /** A trial's booking button and its accessible name. */
  book: string;
  bookOf: string;
  /** A trial that cannot be booked now. */
  notOpen: string;
  /** A programmes list with nothing to show. */
  noGroupsTitle: string;
  noGroupsBody: string;
  contactUs: string;
  /** The map's accessible name: "Map showing Al Barsha, Jumeirah". */
  mapOf: string;
  /** Said after the hollow number of a place that has no pin. */
  notOnMap: string;
  /** "Get directions" with the place's name, for screen readers. */
  directionsTo: string;
  breadcrumb: string;
  /** The quick answer's terms on a generated page. */
  ages: string;
  times: string;
  fee: string;
  places: string;
}

export const LIVE: Record<SiteLocale, LiveStrings> = {
  en: {
    details: "Details",
    detailsOf: "Details about {name}",
    askFees: "Ask us about fees",
    free: "Free",
    allProgrammes: "All programmes",
    fullTimetable: "Full timetable",
    allTrials: "All trial dates",
    age: "Age",
    anyAge: "Any age",
    agesFrom: "Ages {min} and over",
    sport: "Sport",
    allSports: "All sports",
    today: "today",
    until: "to {time}",
    pickDay: "Pick a day",
    todayLead: "Today",
    groupsZero: "{n} groups",
    groupsOne: "1 group",
    groupsTwo: "{n} groups",
    groupsFew: "{n} groups",
    groupsMany: "{n} groups",
    groupsOther: "{n} groups",
    dayNav: "Previous and next day",
    book: "Book",
    bookOf: "Book {name}, {date}",
    notOpen: "Not open",
    noGroupsTitle: "New groups are on their way",
    noGroupsBody: "Ask us about next term, or come to a free session first.",
    contactUs: "Contact us",
    mapOf: "Map showing {names}",
    notOnMap: "not on the map",
    directionsTo: "Get directions to {name}",
    breadcrumb: "Breadcrumb",
    ages: "Ages",
    times: "Training times",
    fee: "Fee",
    places: "Places",
  },
  ar: {
    details: "التفاصيل",
    detailsOf: "تفاصيل {name}",
    askFees: "اسألونا عن الرسوم",
    free: "مجانًا",
    allProgrammes: "كل البرامج",
    fullTimetable: "الجدول الكامل",
    allTrials: "كل مواعيد الحصص التجريبية",
    age: "العمر",
    anyAge: "كل الأعمار",
    agesFrom: "من سن {min} فما فوق",
    sport: "الرياضة",
    allSports: "كل الرياضات",
    today: "اليوم",
    until: "حتى {time}",
    pickDay: "اختر يومًا",
    todayLead: "اليوم",
    groupsZero: "لا مجموعات",
    groupsOne: "مجموعة واحدة",
    groupsTwo: "مجموعتان",
    groupsFew: "{n} مجموعات",
    groupsMany: "{n} مجموعة",
    groupsOther: "{n} مجموعة",
    dayNav: "اليوم السابق والتالي",
    book: "احجز",
    bookOf: "احجز {name}، {date}",
    notOpen: "الحجز غير متاح",
    noGroupsTitle: "مجموعات جديدة في الطريق",
    noGroupsBody: "اسألونا عن الفصل القادم، أو احضروا حصة مجانية أولًا.",
    contactUs: "تواصلوا معنا",
    mapOf: "خريطة تُظهر {names}",
    notOnMap: "غير ظاهر على الخريطة",
    directionsTo: "احصل على الاتجاهات إلى {name}",
    breadcrumb: "مسار التنقل",
    ages: "الأعمار",
    times: "مواعيد التدريب",
    fee: "الرسوم",
    places: "الأماكن",
  },
  ru: {
    details: "Подробнее",
    detailsOf: "Подробнее: {name}",
    askFees: "Стоимость уточняйте у нас",
    free: "Бесплатно",
    allProgrammes: "Все программы",
    fullTimetable: "Всё расписание",
    allTrials: "Все даты пробных занятий",
    age: "Возраст",
    anyAge: "Любой возраст",
    agesFrom: "От {min} лет и старше",
    sport: "Вид спорта",
    allSports: "Все виды спорта",
    today: "сегодня",
    until: "до {time}",
    pickDay: "Выберите день",
    todayLead: "Сегодня",
    groupsZero: "{n} групп",
    groupsOne: "{n} группа",
    groupsTwo: "{n} группы",
    groupsFew: "{n} группы",
    groupsMany: "{n} групп",
    groupsOther: "{n} группы",
    dayNav: "Предыдущий и следующий день",
    book: "Записаться",
    bookOf: "Записаться: {name}, {date}",
    notOpen: "Запись закрыта",
    noGroupsTitle: "Скоро появятся новые группы",
    noGroupsBody: "Спросите нас о следующем сезоне или сначала приходите на бесплатное занятие.",
    contactUs: "Связаться с нами",
    mapOf: "Карта: {names}",
    notOnMap: "нет на карте",
    directionsTo: "Как добраться: {name}",
    breadcrumb: "Навигационная цепочка",
    ages: "Возраст",
    times: "Время тренировок",
    fee: "Стоимость",
    places: "Места",
  },
};
