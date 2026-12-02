/**
 * The Apps store catalogue's data model (ACA-2603, wave a2; feeds the app page of ACA-2605): what
 * ONE app entry of apps.academorix.com carries, and the closed words its disclosure is written in.
 *
 * An entry has two halves:
 *   - what a person decides and writes once per app (`StoreAppSource`, in `catalogue-source.function.ts`):
 *     its icon, the screenshots it shows, the partners it works with, who decides on it, what it
 *     reads, changes and never touches and what happens if you disconnect it, which outside
 *     services process its data, the pilot switch that turns it on (if any), and its name and one
 *     line in English and Arabic;
 *   - what is never written per app, because the product already holds it (`StoreAppEntry`, built
 *     by `catalogue.function.ts`): its category (the shared list in `@academorix/domain`), its status in
 *     each environment (`store-status.function.ts`: the landing's status source, fed by the pilot switches
 *     of `@academorix/api`), its price on each plan (the price book, integer minor units), the
 *     plans it is sold on, the screenshots' four captures (en / ar x light / dark, from the docs
 *     screenshot pipeline, ACA-2688), the partners' marks (`provider-marks.ts` only) and each
 *     processor's country (the processor catalogue, never invented: "unconfirmed" stays so).
 *
 * A Coming app carries no price and no install card, by shape (`StoreAvailability`); an add-on the
 * price book sells on no plan is not an entry at all (it stays off the page).
 *
 * Nothing here ranks an app: no rating, review count, "popular" flag or install count exists in
 * the model, and the check (`catalogue-check.function.ts`) fails on any such field.
 *
 * Words: product names are never translated; every other word an entry carries is written in both
 * English and Arabic (drafted in Modern Standard Arabic, queued for the native read through
 * apps/academorix/docs/src/internal/standards/reviews/language-review/extra/apps-store-catalogue.json), and the disclosure is said in the
 * closed vocabularies below (`DATA_KINDS`, `DISCONNECT_KINDS`), so the store, the app page and the
 * console hand-off say the same thing in the same words.
 *
 * Search (ACA-2603, wave a3): each row also carries the words people type for what it does
 * (`searchWords`), and each partner the other ways its name is written (`alsoCalled`, from
 * `STORE_PARTNER_WORDS`), so the store's search reads this catalogue and nothing else.
 */
import type { AppEnv } from "@academorix/api";
import { APP_ICON_NAMES, isAppIconName, type AppIconName } from "@academorix/brand/app-icons";
import type {
  AcademyPlanId,
  AddOnId,
  AppStoreCategoryId,
  ProcessorWhere,
  StoreDataAccess,
  StoreDataKind,
} from "@academorix/domain";

import type { AppsStorePriceLine } from "../../constants/marketing/content/schema";

/** The languages every store word is written in. */
export type StoreLang = "en" | "ar";
export const STORE_LANGS: readonly StoreLang[] = ["en", "ar"];

/** The colour modes every screenshot is captured in (the docs pipeline's modes). */
export type StoreShotMode = "light" | "dark";
export const STORE_SHOT_MODES: readonly StoreShotMode[] = ["light", "dark"];

/** The environments a status is said for (the flag catalogue's, `@academorix/api` `AppEnv`). */
export const STORE_ENVS: readonly AppEnv[] = ["development", "staging", "production"];

/** One word or line in every store language. */
export type StoreText = Readonly<Record<StoreLang, string>>;

/**
 * Words a person might type to find an app, in every store language (ACA-2603, wave a3): what it
 * does ("sms", "payroll", "رواتب"), or another way to write a partner's name ("Facebook", "ميتا").
 * A way to find an app, never a claim shown about it, and never a ranking word (the check says so).
 */
export interface StoreWords {
  readonly en: readonly string[];
  readonly ar: readonly string[];
}

/**
 * The app icon family (board AppsStoreIcons, landing canvas v94, owner approved 29 Nov 2026): one
 * tile per app of our own, named as the board labels it, in the board's order. The names and the
 * art are the brand's (`@academorix/brand/app-icons`, drawn by `AppTile`); the catalogue names the
 * tile, never draws it. A partner's app never wears one of these: it shows its own mark or its name.
 */
export type StoreAppIconName = AppIconName;

export const STORE_APP_ICON_NAMES: readonly StoreAppIconName[] = APP_ICON_NAMES;

export const isStoreAppIconName = (value: string): value is StoreAppIconName =>
  isAppIconName(value);

/**
 * The kinds of data an app's disclosure names, each said once in English and Arabic. An app page
 * shows them in three lists: what it reads, what it changes, and what it never touches.
 */
/** The ids are the shared list in `@academorix/domain` (`STORE_DATA_KINDS`); the words are the store's. */
export type DataKind = StoreDataKind;

export const DATA_KINDS: Readonly<Record<DataKind, StoreText>> = {
  academy_name: { en: "Your academy's name", ar: "اسم أكاديميتك" },
  academy_records: { en: "Your academy's records", ar: "سجلات أكاديميتك" },
  academy_address: {
    en: "The web address your academy is served at",
    ar: "عنوان الويب الذي تظهر عليه أكاديميتك",
  },
  ad_click_ids: { en: "The ad platform's click id", ar: "معرّف النقرة لدى منصة الإعلانات" },
  api_records: {
    en: "The records your API key's scopes allow",
    ar: "السجلات التي تسمح بها صلاحيات مفتاح الواجهة البرمجية",
  },
  app_listing: {
    en: "Your app's listing in the Apple and Google stores",
    ar: "صفحة تطبيقك في متجري Apple وGoogle",
  },
  brand_look: { en: "Your crest, colours and fonts", ar: "شعارك وألوانك وخطوطك" },
  busy_times: {
    en: "Busy times in a staff member's own calendar",
    ar: "أوقات الانشغال في تقويم الموظف الخاص",
  },
  calendar_entries: {
    en: "Entries in a staff member's own calendar",
    ar: "المواعيد في تقويم الموظف الخاص",
  },
  card_numbers: { en: "Card numbers", ar: "أرقام البطاقات" },
  check_result: { en: "The result of each check", ar: "نتيجة كل عملية تحقق" },
  check_subject: {
    en: "The name and details of the person being checked",
    ar: "اسم الشخص الذي يجري التحقق منه وبياناته",
  },
  children_data: { en: "Anything about a child under 18", ar: "أي بيانات عن طفل دون 18 عامًا" },
  chosen_events: { en: "The events you choose to send", ar: "الأحداث التي تختار إرسالها" },
  community_posts: { en: "Posts in your academy community", ar: "المنشورات في مجتمع أكاديميتك" },
  domain_records: { en: "Your domain's DNS records", ar: "سجلات DNS لنطاقك" },
  email_recipients: {
    en: "Email addresses of the people you write to",
    ar: "عناوين البريد الإلكتروني لمن تراسلهم",
  },
  email_text: { en: "The subject and body of your emails", ar: "موضوع رسائلك الإلكترونية ونصها" },
  hashed_contacts: {
    en: "One-way hashes of an adult's email and mobile, after their own yes",
    ar: "تجزئة أحادية الاتجاه لبريد الشخص البالغ وهاتفه، بعد موافقته",
  },
  home_addresses: { en: "Home addresses", ar: "عناوين المنازل" },
  identity_document: {
    en: "An identity document and a selfie, in the provider's own flow",
    ar: "وثيقة هوية وصورة ذاتية داخل مسار المزوّد نفسه",
  },
  imported_records: {
    en: "The records you hand over to import",
    ar: "السجلات التي تسلّمها للاستيراد",
  },
  invoices: { en: "Invoices", ar: "الفواتير" },
  leads: { en: "Leads", ar: "العملاء المحتملون" },
  medical: { en: "Medical records", ar: "السجلات الطبية" },
  message_text: { en: "The text of the messages you send", ar: "نص الرسائل التي ترسلها" },
  names: { en: "People's names", ar: "أسماء الأشخاص" },
  national_id_number: { en: "The Emirates ID number", ar: "رقم الهوية الإماراتية" },
  passwords: { en: "Passwords", ar: "كلمات المرور" },
  pay_runs: { en: "Pay runs and bank salary files", ar: "مسيرات الرواتب وملفات الرواتب المصرفية" },
  payer_billing: {
    en: "Payers' names and billing addresses",
    ar: "أسماء الدافعين وعناوين الفوترة",
  },
  payments: { en: "Payments, refunds and payouts", ar: "المدفوعات والمبالغ المستردة والتحويلات" },
  phone_numbers: {
    en: "Phone numbers of the people you text",
    ar: "أرقام هواتف من ترسل إليهم رسائل نصية",
  },
  player_stats: { en: "Players' session numbers", ar: "أرقام حصص اللاعبين" },
  powered_by: { en: "The “Powered by Academorix” line", ar: "سطر «بدعم من أكاديموريكس»" },
  provider_account: {
    en: "The member's account id at the provider",
    ar: "معرّف حساب العضو لدى المزوّد",
  },
  safeguarding: { en: "Safeguarding cases", ar: "حالات الحماية" },
  sender_address: {
    en: "The address your emails come from",
    ar: "العنوان الذي تصل منه رسائلك الإلكترونية",
  },
  sender_name: { en: "The name your texts come from", ar: "الاسم الذي تصل منه رسائلك النصية" },
  staff_credentials: { en: "Staff credential records", ar: "سجلات اعتمادات الموظفين" },
  staff_pay: { en: "Staff pay and bank details", ar: "رواتب الموظفين وبياناتهم المصرفية" },
  stream_video: {
    en: "The video you stream and its replays",
    ar: "الفيديو الذي تبثه وتسجيلاته",
  },
  support_conversations: {
    en: "Your conversations with our support team",
    ar: "محادثاتك مع فريق الدعم لدينا",
  },
  verified_identity: {
    en: "A verified name and email from the national digital identity",
    ar: "اسم وبريد إلكتروني موثّقان من الهوية الرقمية الوطنية",
  },
  wearable_sessions: {
    en: "Training and match data from a player's wearable",
    ar: "بيانات التدريب والمباريات من جهاز اللاعب القابل للارتداء",
  },
};

export const DATA_KIND_KEYS = Object.keys(DATA_KINDS).filter((k): k is DataKind => k in DATA_KINDS);

/**
 * What happens if you disconnect an app ("If you disconnect" on the app page, ACA-2605), each said
 * once in English and Arabic. An app names the outcomes that hold for it, in the order a reader
 * needs them.
 */
export type DisconnectKind =
  | "records_stay"
  | "stops_sending"
  | "stops_receiving"
  | "access_removed"
  | "provider_keeps_copy"
  | "keys_revoked"
  | "card_payments_stop"
  | "address_returns"
  | "branding_returns"
  | "sender_returns"
  | "pay_history_stays"
  | "replays_stay"
  | "app_withdrawn"
  | "wearable_data_retention"
  | "service_ends"
  | "billing_stops"
  | "sign_in_returns";

export const DISCONNECT_KINDS: Readonly<Record<DisconnectKind, StoreText>> = {
  records_stay: {
    en: "What it already brought in stays in your academy.",
    ar: "يبقى في أكاديميتك كل ما جلبه من قبل.",
  },
  stops_sending: {
    en: "Nothing more is sent to the provider.",
    ar: "لا يُرسل أي شيء آخر إلى المزوّد.",
  },
  stops_receiving: {
    en: "Nothing new arrives from the provider.",
    ar: "لا يصل أي شيء جديد من المزوّد.",
  },
  access_removed: {
    en: "Its access to your account at the provider is removed straight away.",
    ar: "تُزال صلاحية وصوله إلى حسابك لدى المزوّد فورًا.",
  },
  provider_keeps_copy: {
    en: "The provider keeps its own copy under its own terms; ask them to delete it.",
    ar: "يحتفظ المزوّد بنسخته وفق شروطه، ويمكنك أن تطلب منه حذفها.",
  },
  keys_revoked: {
    en: "Its keys and signed links stop working straight away.",
    ar: "تتوقف مفاتيحه وروابطه الموقّعة عن العمل فورًا.",
  },
  card_payments_stop: {
    en: "New card payments stop; past payments and refunds stay in your records.",
    ar: "تتوقف مدفوعات البطاقات الجديدة، وتبقى المدفوعات والمبالغ المستردة السابقة في سجلاتك.",
  },
  address_returns: {
    en: "Your academy goes back to its academorix.com address.",
    ar: "تعود أكاديميتك إلى عنوانها على academorix.com.",
  },
  branding_returns: {
    en: "The “Powered by Academorix” line and the standard fonts come back.",
    ar: "يعود سطر «بدعم من أكاديموريكس» والخطوط المعتادة.",
  },
  sender_returns: {
    en: "Messages go out from the standard Academorix sender again.",
    ar: "تعود الرسائل لتُرسل من مرسل أكاديموريكس المعتاد.",
  },
  pay_history_stays: {
    en: "Past pay runs and salary files stay in your records.",
    ar: "تبقى مسيرات الرواتب وملفاتها السابقة في سجلاتك.",
  },
  replays_stay: {
    en: "Replays already posted stay until you delete them.",
    ar: "تبقى التسجيلات المنشورة إلى أن تحذفها.",
  },
  app_withdrawn: {
    en: "Your app is taken down from the Apple and Google stores at the end of the period.",
    ar: "يُسحب تطبيقك من متجري Apple وGoogle في نهاية الفترة.",
  },
  wearable_data_retention: {
    en: "Your academy keeps or deletes the measured data, as its retention settings say.",
    ar: "تحتفظ أكاديميتك بالبيانات المقيسة أو تحذفها وفق إعدادات الاحتفاظ لديها.",
  },
  service_ends: {
    en: "The service ends at the end of the period.",
    ar: "تنتهي الخدمة في نهاية الفترة.",
  },
  billing_stops: {
    en: "It comes off your next invoice; the current period stays paid.",
    ar: "يُزال من فاتورتك التالية، وتبقى الفترة الحالية مدفوعة.",
  },
  sign_in_returns: {
    en: "Members sign in with their email again.",
    ar: "يعود الأعضاء لتسجيل الدخول ببريدهم الإلكتروني.",
  },
};

export const DISCONNECT_KIND_KEYS = Object.keys(DISCONNECT_KINDS).filter(
  (k): k is DisconnectKind => k in DISCONNECT_KINDS,
);

/**
 * Reads / Changes / Never and "If you disconnect", as the app page shows them (ACA-2605). An
 * add-on's Reads / Changes / Never is written once in `@academorix/domain` (`ADD_ON_DATA_ACCESS`),
 * so the console's install drawer says the same.
 */
export interface DataAccess extends StoreDataAccess {
  ifDisconnected: readonly DisconnectKind[];
}

/**
 * The entry's icon. A partner's app shows the partner's mark from `provider-marks.ts` (or, for a
 * partner with no mark there, its name in a neutral tile, as the integrations directory does); one
 * of our own apps (an add-on, or a connection we sell as an add-on such as Webhooks and API) shows
 * its tile of the app icon family (`STORE_APP_ICON_NAMES`, the brand's `APP_ICON_NAMES`).
 */
export type StoreIcon =
  | { kind: "mark"; partner: string }
  | { kind: "nameTile"; partner: string }
  | { kind: "app"; name: StoreAppIconName };

/**
 * Why an entry shows no screenshot:
 *   notBuilt         nothing is built yet (the app is Coming in every environment);
 *   behindTheScenes  part of every plan with nothing to set up (it works without a screen);
 *   peopleService    delivered by our team (a price-book service or one-off), not a screen;
 *   noConsoleScreen  sold today but the console has no screen for it yet: a release item, the
 *                    store cannot open in production while one remains (the check says so).
 */
export type NoScreensReason = "notBuilt" | "behindTheScenes" | "peopleService" | "noConsoleScreen";

export type StoreScreens = { shots: readonly string[] } | { none: NoScreensReason };

/** What the app is: a provider of the integrations directory, or an add-on of the price book. */
export type StoreAppRef = { kind: "connection"; slug: string } | { kind: "addOn"; id: AddOnId };

/** What a person writes once per app (the rest is read from the product). */
export interface StoreAppSource {
  ref: StoreAppRef;
  /** Only for a provider the product's catalogue does not file (UAE PASS, the support desks …). */
  category?: AppStoreCategoryId;
  icon: StoreIcon;
  /**
   * The app's own name for an add-on, in both languages; a connection is named by its provider
   * (a product name, never translated) and carries none.
   */
  name?: StoreText;
  /** One line about what it does, shown where the app is Live or Beta (it may say what it does). */
  tagline: StoreText;
  /**
   * The line shown where the app is Coming (lt6, ACA-2971): "Coming: …" / "قريباً: …", never the
   * present tense. Required for an app that is Coming in any environment; the page picks the line
   * by the status it shows (`storeTagline`), so staging's Live app reads its live line and
   * production's Coming app the Coming line.
   */
  comingTagline?: StoreText;
  /** What people call the thing it does, for the store's search (at least three per language). */
  searchWords: StoreWords;
  screens: StoreScreens;
  /** The partners it works with (directory slugs or `STORE_PARTNER_NAMES` keys), in order. */
  worksWith: readonly string[];
  /** The permission that decides on it (an `@academorix/iam` key). */
  permission: string;
  /**
   * Reads / Changes / Never and If you disconnect; `notBuilt` only while the app is Coming in
   * every environment (nothing to disclose yet).
   */
  access: DataAccess | "notBuilt";
  /** The processor catalogue's keys of the outside services that process its data. */
  processors: readonly string[];
  /**
   * An outside provider is involved that the processor catalogue has not traced yet: the page
   * says "not confirmed yet", and the store cannot open in production while one remains.
   */
  untracedProvider?: true;
  /**
   * The pilot switch that turns the app on (a key of the flag catalogue, `@academorix/api`
   * `FLAG_CATALOGUE`): wherever it is off the app is Coming. Not a status: the switch's value in
   * each environment decides (`store-status.function.ts`).
   */
  pilotFlag?: string;
}

/** Partners named by a store entry that are not providers of the integrations directory. */
export const STORE_PARTNER_NAMES: Readonly<Record<string, string>> = {
  "google-ads": "Google Ads",
};

/** What the store says about an app's availability (the status source's answer, never written). */
export type StoreAppStatus = "live" | "beta" | "coming";

/** One price-book amount: its key in the price table and its integer minor units per currency. */
export interface StorePriceAmount {
  key: string;
  minor: Readonly<Record<string, number>>;
}

/** How an app stands on one plan, from the price book. A plan that does not sell it is absent. */
export type StorePlanOffer =
  /** Free to connect; the provider bills for its own service. */
  | { plan: AcademyPlanId; offer: "free" }
  /** Part of the plan; `quantity` units included and `unit` past them, where the book says so. */
  | { plan: AcademyPlanId; offer: "included"; quantity?: number; unit?: StorePriceAmount }
  /** Agreed in a contract (price on request): no amount is ever shown or guessed. */
  | { plan: AcademyPlanId; offer: "contract" }
  /** Sold at a price, as one of the store's price-line patterns. */
  | {
      plan: AcademyPlanId;
      offer: "price";
      line: AppsStorePriceLine;
      price?: StorePriceAmount;
      setup?: StorePriceAmount;
      unit?: StorePriceAmount;
      count?: number;
    };

/**
 * How an app can be had in one environment. Coming carries nothing else: no price, no plan offer
 * and no install card, by shape. Live or Beta carries the price book's offers and whether the
 * console's install drawer can add it (ACA-2606: the store hands over the app id only; the console
 * re-checks entitlement, plan, permission and price on the server).
 */
export type StoreAvailability =
  | { status: "coming" }
  | { status: "live" | "beta"; install: boolean; offers: readonly StorePlanOffer[] };

/** One screenshot capture: a language and a colour mode of one shot. */
export interface StoreShotCapture {
  lang: StoreLang;
  mode: StoreShotMode;
  /** The file the docs pipeline writes, from the repository root. */
  file: string;
  /** The capture exists (the pipeline's manifest lists it). */
  captured: boolean;
}

export interface StoreScreenshot {
  /** The shot's id in the docs screenshot catalogue (apps/academorix/docs/src/constants/shots.catalogue.json). */
  id: string;
  caption: StoreText;
  alt: StoreText;
  captures: readonly StoreShotCapture[];
}

export interface StorePartner {
  key: string;
  /** The partner's product name (never translated). */
  name: string;
  /** A mark exists in `provider-marks.ts` (drawn from there and nowhere else); else a name tile. */
  mark: boolean;
  /** Other ways people write the partner's name (`STORE_PARTNER_WORDS`), for the search only. */
  alsoCalled: StoreWords;
}

/**
 * Where one outside service processes the app's data, as the processor catalogue says it. The
 * app page names `country` (ACA-2605): an ISO 3166 code where the place is one country, null
 * where it is not (the academy's own cell, the EU, global, the device, or not traced yet: then
 * `where` says which).
 */
export interface StoreProcessing {
  key: string;
  name: string;
  where: ProcessorWhere;
  country: string | null;
  location: string | null;
}

/** One app of the store, as the generator writes it and the screens read it. */
export interface StoreAppEntry {
  /** The store's address segment: the directory slug, or the add-on id with hyphens. */
  id: string;
  ref: StoreAppRef;
  category: AppStoreCategoryId;
  /** The pilot switch that decides it, or null (the landing's answer stands alone). */
  pilotFlag: string | null;
  /** Status, offers and install card per environment (`store-status.function.ts`). */
  availability: Readonly<Record<AppEnv, StoreAvailability>>;
  icon: StoreIcon;
  name: StoreText;
  /** The line shown where the app is Live or Beta. */
  tagline: StoreText;
  /** The line shown where the app is Coming (`storeTagline`); null for an app Live everywhere. */
  comingTagline: StoreText | null;
  /** The row's search words, as written. */
  searchWords: StoreWords;
  screens: { none: NoScreensReason } | { shots: readonly StoreScreenshot[] };
  worksWith: readonly StorePartner[];
  requirements: {
    /** The plans it can be had on once it is live (in plan order). */
    plans: readonly AcademyPlanId[];
    /** The price book's minimum plan (an add-on); null for a connection free on every plan. */
    minimumPlan: AcademyPlanId | null;
    permission: string;
  };
  access: DataAccess | "notBuilt";
  processing: readonly StoreProcessing[];
  untracedProvider: boolean;
}

/** The generated file: every app of the store, in the store's order. */
export interface StoreCatalogueFile {
  $comment: string;
  entries: readonly StoreAppEntry[];
}

/** What says Coming at the start of a Coming line, in each store language (lt6, ACA-2971). */
export const COMING_LINE_START: StoreText = { en: "Coming: ", ar: "قريباً: " };

/**
 * The one line an app shows where its status is `status` (lt6, ACA-2971): its Coming line while
 * Coming, else its live line. The status is the page's own (the one status source, for the
 * environment the page is served in: `storeAddOnConfig` and the pilot switches), so the line and the
 * chip beside it always agree. An app with no Coming line (Live everywhere) shows its live line.
 */
export function storeTagline(
  app: { tagline: StoreText; comingTagline?: StoreText | null },
  status: StoreAppStatus | null,
): StoreText {
  return status === "coming" && app.comingTagline ? app.comingTagline : app.tagline;
}
