import type { SiteLocale } from "@academorix/domain";

/*
 * Words of the organisation hub page (canvas SiteOrgHub) and of the map with consent (canvas
 * SiteMapConsent). Arabic and Russian are drafts for the owner's native read. Placeholders in
 * braces are filled with `fill` (lib/strings/frame.ts). Counted words (academies, branches) take
 * the plural form of the visited language from `Intl.PluralRules`.
 */
type Plural = Partial<Record<Intl.LDMLPluralRule, string>> & { other: string };

export interface OrgStrings {
  eyebrow: string;
  /** "{count} academies, one family of coaches"; `count` is spelled out up to ten. */
  title: Plural;
  /** Numbers spelled out for the title (index = number), from two to ten. */
  numberWords: string[];
  /** "{sports} across {cities}. Each academy …" */
  leadSportsCities: string;
  leadSports: string;
  leadOnly: string;
  branches: Plural;
  ages: string;
  agesFrom: string;
  agesTo: string;
  visit: string;
  /** Accessible name of a card's visit link: "Visit the website of {name}". */
  visitOf: string;
  trial: string;
  trialAt: string;
  privacy: string;
  terms: string;
  policies: string;
  // the map with consent
  mapShow: string;
  mapAskTitle: string;
  /** "{provider}" is the approved provider's name. */
  mapAskBody: string;
  mapOnce: string;
  mapAlways: string;
  mapKeep: string;
  mapSaved: string;
  mapBack: string;
  mapDeclined: string;
  mapChange: string;
  mapLoading: string;
}

export const ORG: Record<SiteLocale, OrgStrings> = {
  en: {
    eyebrow: "Our academies",
    title: {
      one: "{count} academy, one family of coaches",
      other: "{count} academies, one family of coaches",
    },
    numberWords: [
      "",
      "One",
      "Two",
      "Three",
      "Four",
      "Five",
      "Six",
      "Seven",
      "Eight",
      "Nine",
      "Ten",
    ],
    leadSportsCities: "{sports} across {cities}. Each academy runs its own groups and booking.",
    leadSports: "{sports}. Each academy runs its own groups and booking.",
    leadOnly: "Each academy runs its own groups and booking.",
    branches: { one: "{count} branch", other: "{count} branches" },
    ages: "ages {min} to {max}",
    agesFrom: "ages {min} and up",
    agesTo: "up to age {max}",
    visit: "Visit the website",
    visitOf: "Visit the website of {name}",
    trial: "Book a free trial",
    trialAt: "Book a free trial at {name}",
    privacy: "Privacy",
    terms: "Terms",
    policies: "Policies",
    mapShow: "Show the interactive map",
    mapAskTitle: "Show the interactive map?",
    mapAskBody:
      "It loads from {provider}, an outside map service. {provider} sees your device's address and the area you look at. Nothing else from this page is shared.",
    mapOnce: "Show it this time",
    mapAlways: "Show it on every visit",
    mapKeep: "Keep the simple map",
    mapSaved: "Your choice is saved on this device for 6 months.",
    mapBack: "Back to the simple map",
    mapDeclined: "Using the simple map, made by the academy. No outside service.",
    mapChange: "Change",
    mapLoading: "The interactive map is loading.",
  },
  ar: {
    eyebrow: "أكاديمياتنا",
    title: {
      zero: "{count} أكاديمية، وعائلة واحدة من المدربين",
      one: "أكاديمية واحدة، وعائلة واحدة من المدربين",
      two: "أكاديميتان، وعائلة واحدة من المدربين",
      few: "{count} أكاديميات، وعائلة واحدة من المدربين",
      many: "{count} أكاديمية، وعائلة واحدة من المدربين",
      other: "{count} أكاديمية، وعائلة واحدة من المدربين",
    },
    numberWords: ["", "واحدة", "اثنتان", "ثلاث", "أربع", "خمس", "ست", "سبع", "ثماني", "تسع", "عشر"],
    leadSportsCities: "{sports} في {cities}. لكل أكاديمية مجموعاتها وحجوزاتها الخاصة.",
    leadSports: "{sports}. لكل أكاديمية مجموعاتها وحجوزاتها الخاصة.",
    leadOnly: "لكل أكاديمية مجموعاتها وحجوزاتها الخاصة.",
    branches: {
      zero: "{count} فرع",
      one: "فرع واحد",
      two: "فرعان",
      few: "{count} فروع",
      many: "{count} فرعًا",
      other: "{count} فرع",
    },
    ages: "الأعمار من {min} إلى {max}",
    agesFrom: "من عمر {min} فأكثر",
    agesTo: "حتى عمر {max}",
    visit: "زُر الموقع",
    visitOf: "زُر موقع {name}",
    trial: "احجز حصة تجريبية مجانية",
    trialAt: "احجز حصة تجريبية مجانية في {name}",
    privacy: "الخصوصية",
    terms: "الشروط",
    policies: "السياسات",
    mapShow: "اعرض الخريطة التفاعلية",
    mapAskTitle: "هل تريد عرض الخريطة التفاعلية؟",
    mapAskBody:
      "تُحمَّل من {provider}، وهي خدمة خرائط خارجية. ترى {provider} عنوان جهازك والمنطقة التي تنظر إليها، ولا نشارك شيئًا آخر من هذه الصفحة.",
    mapOnce: "اعرضها هذه المرة",
    mapAlways: "اعرضها في كل زيارة",
    mapKeep: "أبقِ الخريطة البسيطة",
    mapSaved: "نحفظ اختيارك على هذا الجهاز لمدة 6 أشهر.",
    mapBack: "العودة إلى الخريطة البسيطة",
    mapDeclined: "الخريطة البسيطة من الأكاديمية، بلا خدمة خارجية.",
    mapChange: "تغيير",
    mapLoading: "يجري تحميل الخريطة التفاعلية.",
  },
  ru: {
    eyebrow: "Наши академии",
    title: {
      one: "{count} академия, одна семья тренеров",
      few: "{count} академии, одна семья тренеров",
      many: "{count} академий, одна семья тренеров",
      other: "{count} академии, одна семья тренеров",
    },
    numberWords: [
      "",
      "Одна",
      "Две",
      "Три",
      "Четыре",
      "Пять",
      "Шесть",
      "Семь",
      "Восемь",
      "Девять",
      "Десять",
    ],
    leadSportsCities: "{sports}, города: {cities}. Каждая академия ведёт свои группы и запись.",
    leadSports: "{sports}. Каждая академия ведёт свои группы и запись.",
    leadOnly: "Каждая академия ведёт свои группы и запись.",
    branches: {
      one: "{count} филиал",
      few: "{count} филиала",
      many: "{count} филиалов",
      other: "{count} филиала",
    },
    ages: "возраст от {min} до {max} лет",
    agesFrom: "возраст от {min} лет",
    agesTo: "возраст до {max} лет",
    visit: "Перейти на сайт",
    visitOf: "Перейти на сайт: {name}",
    trial: "Записаться на бесплатное пробное занятие",
    trialAt: "Записаться на бесплатное пробное занятие: {name}",
    privacy: "Конфиденциальность",
    terms: "Условия",
    policies: "Документы",
    mapShow: "Показать интерактивную карту",
    mapAskTitle: "Показать интерактивную карту?",
    mapAskBody:
      "Карта загружается из {provider}, внешнего картографического сервиса. {provider} видит адрес вашего устройства и область, которую вы просматриваете. Ничего другого с этой страницы не передаётся.",
    mapOnce: "Показать в этот раз",
    mapAlways: "Показывать при каждом посещении",
    mapKeep: "Оставить простую карту",
    mapSaved: "Ваш выбор сохраняется на этом устройстве на 6 месяцев.",
    mapBack: "Вернуться к простой карте",
    mapDeclined: "Используется простая карта от академии, без внешних сервисов.",
    mapChange: "Изменить",
    mapLoading: "Интерактивная карта загружается.",
  },
};

/** The plural form of `p` for `count` in `locale`, with `{count}` filled (spelled out up to ten when asked). */
export function plural(
  locale: SiteLocale,
  p: Plural,
  count: number,
  spelled?: readonly string[],
): string {
  const form = p[new Intl.PluralRules(locale).select(count)] ?? p.other;
  const word = spelled && count < spelled.length && spelled[count] ? spelled[count] : String(count);
  return form.replace("{count}", word);
}
