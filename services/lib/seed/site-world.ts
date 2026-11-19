import type { SiteImagePeople, SiteText, SiteTrialTerms, SportKey } from "@academorix/domain";

import { ACE_NEWS, ACE_SITE } from "./site-content-ace";
import { DUNES_NEWS, DUNES_SITE } from "./site-content-dunes";
import {
  ACE_TRANSLATED_PAGES,
  ACE_TRANSLATIONS,
  ELITE_TRANSLATED_PAGES,
  ELITE_TRANSLATIONS,
  withLanguages,
} from "./site-content-languages";
import {
  ELITE_NEWS,
  ELITE_SITE,
  type SeedNewsPost,
  type SeedSiteContent,
} from "./site-content-elite";

/*
 * The demo academies' websites (the website step, ./site-seed.ts): what each academy runs that its
 * site shows (groups, fees, coaches, trial dates, branches), who is in each picture, and the
 * words of the site itself (./site-content-*.ts). Everything is loaded through the owning
 * services, so the site's live sections read the academy's real records:
 *
 *   elite  Elite Sports Academy: the demo world's four squads, three coaches and branches, plus
 *          five website groups (football starters, learn to swim, stroke school, tennis academy,
 *          karate juniors) with three more coaches; en / ar / ru, Bold, green; its own store
 *          app (the branded app add-on) and a camp timetable PDF.
 *   ace    Ace Tennis Club: its three squads (tree nodes), two coaches; en / ar, Night, purple.
 *   dunes  Dunes Swim and Tennis: four groups on Saadiyat, two coaches; ar / en, Clean, deep blue.
 *
 * Seed data only: fictional people and academies; phone numbers are placeholders and emails
 * end in `.example`. Pictures are generated photos of a fictional cast (./assets/site/README.md).
 */

/** A weekly training time: weekday 0 = Sunday, wall time in the academy's zone. */
export interface SiteSlotSpec {
  weekday: number;
  start: string;
  minutes: number;
}

export interface SitePlanSpec {
  key: string;
  /** The staff name (never public; the site shows the label). */
  name: string;
  cadence: "monthly" | "termly" | "annual";
  priceMinor: number;
  /** The demo world's own plan (its seed id): replayed with the world's key, never a copy. */
  worldPlan?: string;
  label: SiteText;
  description?: SiteText;
}

export interface SiteTeamSpec {
  key: string;
  /** A demo-world team (its seed id): already seeded by the world; only its timetable is added. */
  worldTeam?: string;
  /** A team node already in the academy's tree (its seed scope id). */
  node?: string;
  /** The internal name (a new team is made under `branch` with it). */
  name: string;
  sport: SportKey;
  /** The branch's seed scope id (Elite, Dunes); none for an academy without branches (Ace). */
  branch?: string;
  ageGroup: string;
  level: "foundation" | "development" | "advanced" | "elite";
  capacity: number;
  /** Places taken in its registration window (the availability word: open, few, full). */
  registered: number;
  minAge: number;
  maxAge: number;
  plan?: string;
  /** Coaches by person (seed user key); the first is the head coach. */
  coaches: string[];
  slots: SiteSlotSpec[];
  /** The bookable space (a resource key of the academy). */
  resource?: string;
  label: SiteText;
  description?: SiteText;
}

export interface SiteResourceSpec {
  key: string;
  name: string;
  kind: "pitch" | "court" | "pool" | "hall";
  branch: string;
  capacity: number;
  sport: SportKey;
}

export interface SiteCoachSpec {
  /** Seed user key (`usr_…`): the person's staff record, grant, photo and own yes. */
  person: string;
  name: string;
  title: string;
  /** The approved official photo (./assets/site/<photo>.webp). */
  photo: string;
  label: SiteText;
  description: SiteText;
}

export interface SiteTrialSpec {
  key: string;
  team: string;
  /** First date on or after this many days from today that falls on `weekday`. */
  daysAhead: number;
  weekday: number;
  start: string;
  minutes: number;
  capacity: number;
  label: SiteText;
  place: SiteText;
}

export interface SiteBranchSpec {
  /** Seed scope id of the branch node. */
  node: string;
  label: SiteText;
  description?: SiteText;
  address: SiteText;
  /** The branch profile in tenancy (address, city, sports), as the console's branch form. */
  profile: {
    address: string;
    city: string;
    sports: SportKey[];
    capacity: number;
    facilities: string[];
  };
  region: "uae" | "ksa";
}

/**
 * An offer the fees section shows (board EditorSectionFees). `sibling` is the academy's own rule in
 * Settings (nothing to make); every other is a discount of Finance made by the step, so the site
 * reads real records. Days are from today (Dubai): `endsInDays` is the last day it is on.
 */
export interface SiteOfferSpec {
  key: string;
  sibling?: boolean;
  /** The staff name (never public; the site shows the label). */
  name: string;
  kind: "percent" | "fixed";
  /** Percent: basis points. Fixed: integer minor units, in AED. */
  value: number;
  appliesTo: string[];
  /** Limited to these groups (team keys of the spec); none = every group. */
  teams?: string[];
  startsInDays?: number | null;
  endsInDays?: number | null;
  label: SiteText;
  description?: SiteText;
}

/** A camp an offer can name: a product of kind camp, with the public label. */
export interface SiteCampSpec {
  key: string;
  name: string;
  priceMinor: number;
  label: SiteText;
}

/**
 * The announcement bar tied to an offer (board EditorAnnouncementBar): "Early bird: winter camp
 * until 6 December." (no price) for a fixed discount on one camp. It starts `startedDaysAgo` days
 * ago and ends with the offer.
 */
export interface SiteAnnouncementSpec {
  offer: string;
  camp: string;
  startedDaysAgo: number;
}

/** Who is in a picture, as the editor declares it at upload. */
export interface SitePictureSpec {
  asset: string;
  people: SiteImagePeople;
  /** For `athletes`: the demo world's athletes in it (seed ids), each with photo consent. */
  athletes?: string[];
}

/** What a live section shows: every programme, fee, trial, branch or coach of the spec, or the
 * match teams (`results`: the programmes the academy enters in a league). */
export type SiteChoiceKind = "programmes" | "fees" | "trials" | "branches" | "coaches" | "results";

export interface SiteMarksSpec {
  academy: {
    verified: boolean;
    /** `YYYY-MM-DD`, set only when verified. */ checkedOn: string | null;
  };
  /** Verified coaches by person (a seed user key of `coaches`); the others have no mark. */
  coaches: string[];
}

export interface SiteAcademySpec {
  slug: string;
  /** Seed user key of the member who edits and publishes the site. */
  owner: string;
  /** Sports switched on for the academy before its groups are made. */
  sports: SportKey[];
  /** A season of its own when the academy has none (Ace, Dunes). */
  season: { name: string; startsOn: string; endsOn: string } | null;
  resources: SiteResourceSpec[];
  plans: SitePlanSpec[];
  teams: SiteTeamSpec[];
  coaches: SiteCoachSpec[];
  trials: SiteTrialSpec[];
  branches: SiteBranchSpec[];
  pictures: SitePictureSpec[];
  content: SeedSiteContent;
  news: SeedNewsPost[];
  /** Live sections by section id: what each one shows. */
  choose: Record<string, SiteChoiceKind>;
  /** The programmes in a league (results sections), by team key. */
  league?: string[];
  /** A test widget key for the local test page and the staging site. */
  widgetSites: string[];
  /**
   * The academy's own store app (the branded app add-on, live in the stores): the site promotes
   * it instead of the Academorix app. Demo ids only (no real listing). None: the Academorix app.
   */
  brandedApp?: { name: string; appStoreId: string; playPackage: string };
  /**
   * The words on money: a trial is free or costs a price (Elite and Dunes free, Ace AED 50.00). The
   * VAT note is not here: it follows what Finance has confirmed (dev-seed-website-legal.ts).
   */
  terms: { trial: SiteTrialTerms };
  /**
   * The demo verification marks (board VerifiedMarksPublic, owner 16 Nov): whether the academy is
   * verified and the day it was last checked, and which of its coaches (seed user keys) are
   * verified. Written through marketing's non-production stand-in for the platform's verification
   * source (dev-seed-website-marks.ts); absent = no mark of any kind.
   */
  marks?: SiteMarksSpec;
  /**
   * The records a section names besides its list (board EditorSectionOpenDay "Place",
   * EditorSectionForm "Branch" and "Programmes"), by section id: `branch` is a branch's seed scope
   * id, `programmes` are team keys of the spec (a subset; none = every programme the site shows).
   */
  picks?: Record<string, { branch?: string; programmes?: string[] }>;
  /** What the fees section's offers show, and the announcement bar that points at one. */
  offers?: {
    items: SiteOfferSpec[];
    camps: SiteCampSpec[];
    announcement?: SiteAnnouncementSpec;
  };
}

const t = (en: string, ar: string, ru?: string): SiteText => ({ en, ar, ...(ru ? { ru } : {}) });
const slot = (weekday: number, start: string, minutes: number): SiteSlotSpec => ({
  weekday,
  start,
  minutes,
});

/**
 * More local origins a widget test key allows, from `DEMO_WIDGET_ORIGINS` (comma separated). A lane
 * on the build box runs the sites app on its own port, not 3160. Only `http` origins on a local host
 * with a port are taken; anything else is ignored.
 */
const localWidgetOrigins = (): string[] =>
  (process.env.DEMO_WIDGET_ORIGINS ?? "")
    .split(",")
    .map((o) => o.trim())
    .filter((o) => /^http:\/\/(localhost|127\.0\.0\.1|[a-z0-9-]+\.localhost):\d{2,5}$/.test(o));

/** Where the local test page and the AWS staging site run a widget from (a test key). */
const widgetSites = (slug: string) => [
  "http://localhost:3160",
  ...localWidgetOrigins(),
  `https://${slug}.sites.academorix.online`,
];

// --- Elite Sports Academy -------------------------------------------------------------------

const ELITE: SiteAcademySpec = {
  slug: "elite",
  owner: "usr_reem",
  sports: ["football", "swimming", "tennis", "karate"],
  season: null,
  resources: [
    {
      key: "pitch-3",
      name: "Pitch 3",
      kind: "pitch",
      branch: "scp_downtown",
      capacity: 22,
      sport: "football",
    },
    {
      key: "teaching-pool",
      name: "Teaching pool",
      kind: "pool",
      branch: "scp_marina",
      capacity: 16,
      sport: "swimming",
    },
    {
      key: "court-3",
      name: "Court 3",
      kind: "court",
      branch: "scp_downtown",
      capacity: 8,
      sport: "tennis",
    },
    {
      key: "dojo",
      name: "Dojo",
      kind: "hall",
      branch: "scp_downtown",
      capacity: 20,
      sport: "karate",
    },
  ],
  plans: [
    {
      key: "football",
      name: "Football · Monthly",
      cadence: "monthly",
      priceMinor: 45000,
      worldPlan: "pln_football_m",
      label: t("Football, monthly", "كرة القدم، شهريًا", "Футбол, помесячно"),
      description: t(
        "Two sessions a week and weekend matches.",
        "حصتان في الأسبوع ومباريات في عطلة نهاية الأسبوع.",
        "Два занятия в неделю и матчи по выходным.",
      ),
    },
    {
      key: "swim",
      name: "Swim Squad · Termly",
      cadence: "termly",
      priceMinor: 180000,
      worldPlan: "pln_swim_t",
      label: t("Swim squad, by term", "فريق السباحة، لكل فصل", "Команда по плаванию, за четверть"),
      description: t(
        "Three pool sessions a week, galas included.",
        "ثلاث حصص في المسبح أسبوعيًا، تشمل البطولات.",
        "Три занятия в бассейне в неделю, соревнования включены.",
      ),
    },
    {
      key: "tennis",
      name: "Tennis · Monthly",
      cadence: "monthly",
      priceMinor: 52000,
      worldPlan: "pln_tennis_m",
      label: t("Junior tennis, monthly", "التنس للناشئين، شهريًا", "Детский теннис, помесячно"),
      description: t(
        "Two group sessions a week.",
        "حصتان جماعيتان في الأسبوع.",
        "Два групповых занятия в неделю.",
      ),
    },
    {
      key: "starters",
      name: "Football starters · Monthly (website)",
      cadence: "monthly",
      priceMinor: 38000,
      label: t(
        "Football starters, monthly",
        "أساسيات كرة القدم، شهريًا",
        "Футбол для малышей, помесячно",
      ),
      description: t("One session a week.", "حصة واحدة في الأسبوع.", "Одно занятие в неделю."),
    },
    {
      key: "learn-swim",
      name: "Learn to swim · Monthly (website)",
      cadence: "monthly",
      priceMinor: 45000,
      label: t("Learn to swim, monthly", "تعلّم السباحة، شهريًا", "Учимся плавать, помесячно"),
      description: t("Three sessions a week.", "ثلاث حصص في الأسبوع.", "Три занятия в неделю."),
    },
    {
      key: "stroke",
      name: "Stroke school · Monthly (website)",
      cadence: "monthly",
      priceMinor: 48000,
      label: t("Stroke school, monthly", "مدرسة أساليب السباحة، شهريًا", "Школа стилей, помесячно"),
      description: t("Three sessions a week.", "ثلاث حصص في الأسبوع.", "Три занятия в неделю."),
    },
    {
      key: "tennis-academy",
      name: "Tennis academy · Monthly (website)",
      cadence: "monthly",
      priceMinor: 60000,
      label: t("Tennis academy, monthly", "أكاديمية التنس، شهريًا", "Теннисная академия, помесячно"),
      description: t("Two sessions a week.", "حصتان في الأسبوع.", "Два занятия в неделю."),
    },
    {
      key: "karate",
      name: "Karate juniors · Monthly (website)",
      cadence: "monthly",
      priceMinor: 35000,
      label: t(
        "Karate juniors, monthly",
        "الكاراتيه للناشئين، شهريًا",
        "Карате для юниоров, помесячно",
      ),
      description: t("Two sessions a week.", "حصتان في الأسبوع.", "Два занятия в неделю."),
    },
  ],
  teams: [
    {
      key: "u10",
      worldTeam: "tea_u10",
      name: "U10 Boys",
      sport: "football",
      branch: "scp_downtown",
      ageGroup: "U10",
      level: "development",
      capacity: 16,
      registered: 0,
      minAge: 8,
      maxAge: 10,
      plan: "football",
      coaches: ["usr_omar"],
      slots: [slot(1, "17:00", 90), slot(3, "17:00", 90)],
      resource: "pitch-1",
      label: t("Boys football, U10", "كرة القدم للأولاد تحت 10 سنوات", "Футбол, мальчики до 10 лет"),
      description: t(
        "Passing, positions and a league match most Saturdays.",
        "التمرير والتمركز ومباراة في الدوري معظم أيام السبت.",
        "Передачи, позиции и матч лиги почти каждую субботу.",
      ),
    },
    {
      key: "u12g",
      worldTeam: "tea_u12g",
      name: "U12 Girls",
      sport: "football",
      branch: "scp_downtown",
      ageGroup: "U12",
      level: "development",
      capacity: 16,
      registered: 0,
      minAge: 10,
      maxAge: 12,
      plan: "football",
      coaches: ["usr_omar"],
      slots: [slot(2, "17:00", 90), slot(4, "17:00", 90)],
      resource: "pitch-2",
      label: t("Girls football, U12", "كرة القدم للبنات تحت 12 سنة", "Футбол, девочки до 12 лет"),
      description: t(
        "Two evenings a week and friendly matches against other academies.",
        "مساءان في الأسبوع ومباريات ودية مع أكاديميات أخرى.",
        "Два вечера в неделю и товарищеские матчи с другими академиями.",
      ),
    },
    {
      key: "swim",
      worldTeam: "tea_swim",
      name: "Advanced Swim Squad",
      sport: "swimming",
      branch: "scp_marina",
      ageGroup: "U16",
      level: "advanced",
      capacity: 12,
      registered: 0,
      minAge: 12,
      maxAge: 15,
      plan: "swim",
      coaches: ["usr_lina"],
      slots: [slot(0, "06:00", 90), slot(2, "06:00", 90), slot(4, "06:00", 90)],
      resource: "pool-25",
      label: t("Swim squad", "فريق السباحة", "Команда по плаванию"),
      description: t(
        "Early-morning training and galas for confident swimmers.",
        "تدريب في الصباح الباكر وبطولات للسبّاحين الواثقين.",
        "Утренние тренировки и соревнования для уверенных пловцов.",
      ),
    },
    {
      key: "tennis",
      worldTeam: "tea_tennis",
      name: "Junior Tennis Group",
      sport: "tennis",
      branch: "scp_downtown",
      ageGroup: "Open",
      level: "foundation",
      capacity: 8,
      registered: 0,
      minAge: 6,
      maxAge: 10,
      plan: "tennis",
      coaches: ["usr_daniel"],
      slots: [slot(1, "16:00", 60), slot(3, "16:00", 60)],
      resource: "court-2",
      label: t("Junior tennis", "التنس للناشئين", "Детский теннис"),
      description: t(
        "Rallies, footwork and the first serves, in groups of eight.",
        "تبادل الكرات وحركة القدمين وأول إرسال، في مجموعات من ثمانية.",
        "Розыгрыши, работа ног и первые подачи в группах по восемь.",
      ),
    },
    {
      key: "starters",
      name: "Football Starters",
      sport: "football",
      branch: "scp_downtown",
      ageGroup: "U7",
      level: "foundation",
      capacity: 14,
      registered: 6,
      minAge: 4,
      maxAge: 7,
      plan: "starters",
      coaches: ["usr_tariq"],
      slots: [slot(6, "09:00", 60)],
      resource: "pitch-3",
      label: t("Football starters", "أساسيات كرة القدم", "Футбол для малышей"),
      description: t(
        "First steps with a ball: fun, balance and teamwork.",
        "الخطوات الأولى مع الكرة: متعة وتوازن وعمل جماعي.",
        "Первые шаги с мячом: игра, равновесие и командная работа.",
      ),
    },
    {
      key: "learn-swim",
      name: "Learn to Swim",
      sport: "swimming",
      branch: "scp_marina",
      ageGroup: "U7",
      level: "foundation",
      capacity: 12,
      registered: 10,
      minAge: 4,
      maxAge: 7,
      plan: "learn-swim",
      coaches: ["usr_priya"],
      slots: [slot(0, "16:00", 45), slot(2, "16:00", 45), slot(4, "16:00", 45)],
      resource: "teaching-pool",
      label: t("Learn to swim", "تعلّم السباحة", "Учимся плавать"),
      description: t(
        "Water confidence and first strokes in the teaching pool.",
        "الثقة في الماء وأولى ضربات السباحة في مسبح التعليم.",
        "Уверенность в воде и первые гребки в учебном бассейне.",
      ),
    },
    {
      key: "stroke",
      name: "Stroke School",
      sport: "swimming",
      branch: "scp_marina",
      ageGroup: "U11",
      level: "development",
      capacity: 12,
      registered: 5,
      minAge: 8,
      maxAge: 11,
      plan: "stroke",
      coaches: ["usr_priya"],
      slots: [slot(1, "17:00", 60), slot(3, "17:00", 60), slot(5, "10:00", 60)],
      resource: "teaching-pool",
      label: t("Stroke school", "مدرسة أساليب السباحة", "Школа стилей плавания"),
      description: t(
        "Front crawl, backstroke and breaststroke, with tumble turns.",
        "السباحة الحرة والظهر والصدر، مع الدوران عند الجدار.",
        "Кроль, на спине и брасс, с кувырком у стенки.",
      ),
    },
    {
      key: "tennis-academy",
      name: "Tennis Academy",
      sport: "tennis",
      branch: "scp_downtown",
      ageGroup: "U16",
      level: "advanced",
      capacity: 8,
      registered: 8,
      minAge: 11,
      maxAge: 16,
      plan: "tennis-academy",
      coaches: ["usr_daniel"],
      slots: [slot(0, "18:00", 90), slot(4, "19:00", 90)],
      resource: "court-3",
      label: t("Tennis academy", "أكاديمية التنس", "Теннисная академия"),
      description: t(
        "Match play, serve technique and fitness for players who already rally.",
        "مباريات وتقنية الإرسال واللياقة للاعبين الذين يتبادلون الكرات بثقة.",
        "Игровая практика, подача и физподготовка для тех, кто уже держит розыгрыш.",
      ),
    },
    {
      key: "karate",
      name: "Karate Juniors",
      sport: "karate",
      branch: "scp_downtown",
      ageGroup: "U12",
      level: "foundation",
      capacity: 16,
      registered: 7,
      minAge: 6,
      maxAge: 12,
      plan: "karate",
      coaches: ["usr_yusuf_k"],
      slots: [slot(2, "16:00", 60), slot(4, "16:00", 60)],
      resource: "dojo",
      label: t("Karate juniors", "الكاراتيه للناشئين", "Карате для юниоров"),
      description: t(
        "Stances, blocks and respect for your partner, belt by belt.",
        "الوقفات والصدّ واحترام الزميل، حزامًا بعد حزام.",
        "Стойки, блоки и уважение к партнёру, пояс за поясом.",
      ),
    },
  ],
  coaches: [
    {
      person: "usr_omar",
      name: "Omar Haddad",
      title: "Head coach",
      photo: "coach-omar",
      label: t("Omar", "عمر", "Омар"),
      description: t("Head football coach", "مدرب كرة القدم الأول", "Главный тренер по футболу"),
    },
    {
      person: "usr_lina",
      name: "Lina Park",
      title: "Head coach",
      photo: "coach-lina",
      label: t("Lina", "لينا", "Лина"),
      description: t("Head swimming coach", "مدربة السباحة الأولى", "Главный тренер по плаванию"),
    },
    {
      person: "usr_daniel",
      name: "Daniel Costa",
      title: "Coach",
      photo: "coach-daniel",
      label: t("Daniel", "دانيال", "Даниэль"),
      description: t(
        "Tennis and football coach",
        "مدرب التنس وكرة القدم",
        "Тренер по теннису и футболу",
      ),
    },
    {
      person: "usr_priya",
      name: "Priya Nair",
      title: "Coach",
      photo: "coach-priya",
      label: t("Priya", "بريا", "Прия"),
      description: t("Swimming coach", "مدربة السباحة", "Тренер по плаванию"),
    },
    {
      person: "usr_yusuf_k",
      name: "Yusuf Al Amiri",
      title: "Coach",
      photo: "coach-yusuf",
      label: t("Yusuf", "يوسف", "Юсуф"),
      description: t("Karate coach", "مدرب الكاراتيه", "Тренер по карате"),
    },
    {
      person: "usr_tariq",
      name: "Tariq Fawzi",
      title: "Coach",
      photo: "coach-tariq",
      label: t("Tariq", "طارق", "Тарик"),
      description: t(
        "Early-years football coach",
        "مدرب كرة القدم للصغار",
        "Тренер по футболу для малышей",
      ),
    },
  ],
  trials: [
    {
      key: "football",
      team: "u10",
      daysAhead: 2,
      weekday: 6,
      start: "10:30",
      minutes: 60,
      capacity: 12,
      label: t(
        "Football trial, ages 7 to 12",
        "تجربة كرة القدم، من 7 إلى 12 سنة",
        "Пробное по футболу, 7–12 лет",
      ),
      place: t(
        "Downtown Sports Park, Pitch 3",
        "منتزه داون تاون الرياضي، الملعب 3",
        "Спортпарк «Даунтаун», поле 3",
      ),
    },
    {
      key: "swim",
      team: "learn-swim",
      daysAhead: 3,
      weekday: 1,
      start: "15:00",
      minutes: 45,
      capacity: 8,
      label: t("Swimming assessment", "تقييم السباحة", "Оценка по плаванию"),
      place: t(
        "Marina Aquatics Centre, teaching pool",
        "مركز مارينا للرياضات المائية، مسبح التعليم",
        "Водный центр «Марина», учебный бассейн",
      ),
    },
    {
      key: "tennis",
      team: "tennis",
      daysAhead: 5,
      weekday: 6,
      start: "12:00",
      minutes: 60,
      capacity: 8,
      label: t("Tennis taster", "تجربة التنس", "Пробное по теннису"),
      place: t(
        "Downtown Sports Park, Court 3",
        "منتزه داون تاون الرياضي، الملعب 3",
        "Спортпарк «Даунтаун», корт 3",
      ),
    },
    {
      key: "karate",
      team: "karate",
      daysAhead: 4,
      weekday: 3,
      start: "17:15",
      minutes: 45,
      capacity: 10,
      label: t("Karate taster", "تجربة الكاراتيه", "Пробное по карате"),
      place: t(
        "Downtown Sports Park, dojo",
        "منتزه داون تاون الرياضي، قاعة الكاراتيه",
        "Спортпарк «Даунтаун», додзё",
      ),
    },
  ],
  branches: [
    {
      node: "scp_downtown",
      label: t("Downtown Sports Park", "منتزه داون تاون الرياضي", "Спортпарк «Даунтаун»"),
      description: t(
        "Three floodlit pitches, two hard tennis courts and a dojo.",
        "ثلاثة ملاعب مضاءة وملعبا تنس صلبان وقاعة كاراتيه.",
        "Три поля с освещением, два хардовых корта и додзё.",
      ),
      address: t(
        "Al Wasl Road, Downtown Dubai",
        "شارع الوصل، وسط مدينة دبي",
        "Аль-Васл-роуд, Даунтаун Дубай",
      ),
      profile: {
        address: "Al Wasl Rd, Pitch 2",
        city: "Dubai",
        sports: ["football", "tennis"],
        capacity: 180,
        facilities: ["3 floodlit 7-a-side pitches", "2 hard tennis courts", "Changing rooms"],
      },
      region: "uae",
    },
    {
      node: "scp_marina",
      label: t("Marina Aquatics Centre", "مركز مارينا للرياضات المائية", "Водный центр «Марина»"),
      description: t(
        "A 25 m pool with six lanes and a teaching pool.",
        "مسبح 25 مترًا بستة مسارات ومسبح للتعليم.",
        "Бассейн 25 м на шесть дорожек и учебный бассейн.",
      ),
      address: t(
        "Marina Walk, Dubai Marina",
        "ممشى المارينا، دبي مارينا",
        "Марина-уок, Дубай Марина",
      ),
      profile: {
        address: "Marina Walk, 25m Pool",
        city: "Dubai",
        sports: ["swimming"],
        capacity: 60,
        facilities: ["25m pool (6 lanes)", "Teaching pool", "Dryland gym"],
      },
      region: "uae",
    },
    {
      node: "scp_riyadh",
      label: t("Riyadh Aquatics Club", "نادي الرياض للرياضات المائية", "Водный клуб «Эр-Рияд»"),
      description: t(
        "Our first pool outside the UAE, opening in January.",
        "أول مسبح لنا خارج الإمارات، يفتح في يناير.",
        "Наш первый бассейн за пределами ОАЭ, открывается в январе.",
      ),
      address: t(
        "King Fahd Road, Al Olaya, Riyadh",
        "طريق الملك فهد، العليا، الرياض",
        "Дорога короля Фахда, Аль-Олая, Эр-Рияд",
      ),
      profile: {
        address: "King Fahd Rd, Al Olaya",
        city: "Riyadh",
        sports: ["swimming"],
        capacity: 80,
        facilities: ["50m pool (8 lanes)", "Teaching pool"],
      },
      region: "ksa",
    },
  ],
  pictures: [
    { asset: "hero-warm-up", people: "athletes", athletes: ["ath_adam"] },
    { asset: "football-drill", people: "athletes", athletes: ["ath_adam", "ath_yousef"] },
    { asset: "tennis-forehand", people: "athletes", athletes: ["ath_adam"] },
    { asset: "karate-stance", people: "athletes", athletes: ["ath_yousef"] },
    { asset: "coach-omar", people: "staff" },
    { asset: "coach-lina", people: "staff" },
  ],
  // Hindi and Urdu on the home page: the path that offers a language the site has few words in.
  content: withLanguages(ELITE_SITE, ELITE_TRANSLATIONS, ELITE_TRANSLATED_PAGES),
  news: ELITE_NEWS,
  choose: {
    progs: "programmes",
    plist: "programmes",
    sched: "programmes",
    tt: "programmes",
    trials: "trials",
    fees: "fees",
    where: "branches",
    cbr: "branches",
    blist: "branches",
    team: "coaches",
    res: "results",
  },
  /** The programmes in a league (the results page). */
  league: ["u10", "u12g"],
  picks: {
    // The open day is at Downtown; the trial form on the programmes page is for Downtown's football.
    open: { branch: "scp_downtown" },
    pform: { branch: "scp_downtown", programmes: ["u10", "u12g", "starters"] },
  },
  widgetSites: widgetSites("elite"),
  terms: { trial: { kind: "free" } },
  // Verified on 10 Nov 2026 (the board's date); two of its six coaches are verified.
  marks: {
    academy: { verified: true, checkedOn: "2026-11-10" },
    coaches: ["usr_omar", "usr_lina"],
  },
  brandedApp: {
    name: "Elite Sports",
    appStoreId: "990000101",
    playPackage: "com.example.elitesports",
  },
  offers: {
    items: [
      {
        key: "sibling",
        sibling: true,
        name: "Sibling offer",
        kind: "percent",
        value: 1000,
        appliesTo: [],
        label: t("Sibling offer", "عرض الأشقاء", "Скидка для братьев и сестёр"),
        description: t(
          "Families with more than one child at the academy pay less for the second child and each child after.",
          "تدفع العائلات التي لديها أكثر من طفل في الأكاديمية أقل عن الطفل الثاني وعن كل طفل بعده.",
          "Семьи, в которых в академии занимается больше одного ребёнка, платят меньше за второго и за каждого следующего.",
        ),
      },
      {
        key: "term",
        name: "Pay by term",
        kind: "fixed",
        value: 10_000,
        appliesTo: ["membership"],
        teams: ["learn-swim", "u10"],
        label: t("Pay by term", "الدفع بالفصل", "Оплата за семестр"),
        description: t(
          "Pay for the whole term at once and take a set amount off the fee for the learn to swim and under 10 groups.",
          "ادفعوا رسوم الفصل كاملة دفعة واحدة واحصلوا على خصم ثابت على رسوم مجموعتي تعلّم السباحة وما دون 10 سنوات.",
          "Оплатите весь семестр сразу и получите фиксированную скидку на группы «Учимся плавать» и до 10 лет.",
        ),
      },
      {
        key: "earlybird",
        name: "Early bird, winter camp",
        kind: "fixed",
        value: 6000,
        appliesTo: ["camp"],
        startsInDays: -3,
        endsInDays: 21,
        label: t(
          "Early bird for the winter camp",
          "الحجز المبكر لمعسكر الشتاء",
          "Ранняя запись на зимний лагерь",
        ),
        description: t(
          "Book the winter camp early and pay less than the full price.",
          "احجزوا معسكر الشتاء مبكرًا وادفعوا أقل من السعر الكامل.",
          "Запишитесь на зимний лагерь заранее и заплатите меньше полной цены.",
        ),
      },
    ],
    camps: [
      {
        key: "winter",
        name: "Winter camp",
        priceMinor: 60_000,
        label: t("Winter camp", "معسكر الشتاء", "Зимний лагерь"),
      },
    ],
    announcement: { offer: "earlybird", camp: "winter", startedDaysAgo: 1 },
  },
};

// --- Ace Tennis Club ------------------------------------------------------------------------

const ACE: SiteAcademySpec = {
  slug: "ace",
  owner: "usr_reem",
  sports: ["tennis"],
  season: { name: "2026/27", startsOn: "2026-09-01", endsOn: "2027-06-30" },
  resources: [],
  plans: [
    {
      key: "mini",
      name: "Mini tennis · Monthly",
      cadence: "monthly",
      priceMinor: 32000,
      label: t("Mini tennis, monthly", "التنس المصغّر، شهريًا"),
      description: t("One session a week.", "حصة واحدة في الأسبوع."),
    },
    {
      key: "squad",
      name: "Performance squad · Termly",
      cadence: "termly",
      priceMinor: 210000,
      label: t("Performance squad, by term", "فريق الأداء، لكل فصل"),
      description: t("Three sessions a week and match play.", "ثلاث حصص في الأسبوع ومباريات."),
    },
    {
      key: "adults",
      name: "Adult cardio · Monthly",
      cadence: "monthly",
      priceMinor: 40000,
      label: t("Adult cardio tennis, monthly", "تنس اللياقة للكبار، شهريًا"),
      description: t("Two evenings a week.", "مساءان في الأسبوع."),
    },
  ],
  teams: [
    {
      key: "mini",
      node: "scp_ace_mini",
      name: "Mini tennis",
      sport: "tennis",
      ageGroup: "U8",
      level: "foundation",
      capacity: 10,
      registered: 4,
      minAge: 5,
      maxAge: 8,
      plan: "mini",
      coaches: ["usr_daniel"],
      slots: [slot(6, "09:00", 60)],
      label: t("Mini tennis", "التنس المصغّر"),
      description: t(
        "Soft balls, small courts and lots of games.",
        "كرات ليّنة وملاعب صغيرة وكثير من الألعاب.",
      ),
    },
    {
      key: "squad",
      node: "scp_ace_perf",
      name: "Performance squad",
      sport: "tennis",
      ageGroup: "U16",
      level: "advanced",
      capacity: 8,
      registered: 7,
      minAge: 11,
      maxAge: 16,
      plan: "squad",
      coaches: ["usr_faisal", "usr_daniel"],
      slots: [slot(0, "17:00", 90), slot(2, "17:00", 90), slot(4, "17:00", 90)],
      label: t("Performance squad", "فريق الأداء"),
      description: t(
        "For juniors who play tournaments: technique, tactics and fitness.",
        "للناشئين المشاركين في البطولات: التقنية والتكتيك واللياقة.",
      ),
    },
    {
      key: "adults",
      node: "scp_ace_adults",
      name: "Adult cardio",
      sport: "tennis",
      ageGroup: "Adults",
      level: "foundation",
      capacity: 12,
      registered: 3,
      minAge: 18,
      maxAge: 99,
      plan: "adults",
      coaches: ["usr_faisal"],
      slots: [slot(1, "19:30", 60), slot(3, "19:30", 60)],
      label: t("Adult cardio tennis", "تنس اللياقة للكبار"),
      description: t(
        "An hour of drills to music. No experience needed.",
        "ساعة من التمارين على الموسيقى. لا تحتاجون إلى خبرة.",
      ),
    },
  ],
  coaches: [
    {
      person: "usr_faisal",
      name: "Faisal Al Hammadi",
      title: "Head coach",
      photo: "coach-faisal",
      label: t("Faisal", "فيصل"),
      description: t("Head coach", "المدرب الأول"),
    },
    {
      person: "usr_daniel",
      name: "Daniel Costa",
      title: "Coach",
      photo: "coach-daniel",
      label: t("Daniel", "دانيال"),
      description: t("Junior coach", "مدرب الناشئين"),
    },
  ],
  trials: [
    {
      key: "mini",
      team: "mini",
      daysAhead: 2,
      weekday: 6,
      start: "10:30",
      minutes: 45,
      capacity: 8,
      label: t("Mini tennis taster", "تجربة التنس المصغّر"),
      place: t("Centre court", "الملعب الرئيسي"),
    },
    {
      key: "squad",
      team: "squad",
      daysAhead: 6,
      weekday: 1,
      start: "16:00",
      minutes: 60,
      capacity: 6,
      label: t("Squad assessment", "تقييم الانضمام إلى الفريق"),
      place: t("Courts 1 and 2", "الملعبان 1 و2"),
    },
  ],
  branches: [],
  pictures: [{ asset: "coach-faisal", people: "staff" }],
  // French and German on the home page.
  content: withLanguages(ACE_SITE, ACE_TRANSLATIONS, ACE_TRANSLATED_PAGES),
  news: ACE_NEWS,
  choose: {
    progs: "programmes",
    plist: "programmes",
    sched: "programmes",
    trials: "trials",
    fees: "fees",
    team: "coaches",
  },
  widgetSites: widgetSites("ace"),
  terms: { trial: { kind: "priced", priceMinor: 5000, currency: "AED" } },
  // Not verified: no mark anywhere on its site.
  marks: { academy: { verified: false, checkedOn: null }, coaches: [] },
};

// --- Dunes Swim and Tennis ------------------------------------------------------------------

const DUNES: SiteAcademySpec = {
  slug: "dunes",
  owner: "usr_mariam_d",
  sports: ["swimming", "tennis"],
  season: { name: "2026/27", startsOn: "2026-09-01", endsOn: "2027-06-30" },
  resources: [
    {
      key: "pool",
      name: "Indoor pool",
      kind: "pool",
      branch: "scp_dunes_saadiyat",
      capacity: 30,
      sport: "swimming",
    },
    {
      key: "courts",
      name: "Hard courts",
      kind: "court",
      branch: "scp_dunes_saadiyat",
      capacity: 8,
      sport: "tennis",
    },
  ],
  plans: [
    {
      key: "monthly",
      name: "Monthly, two sessions a week",
      cadence: "monthly",
      priceMinor: 48000,
      label: t("Monthly", "شهري", "Помесячно"),
      description: t("Two sessions a week.", "حصتان في الأسبوع.", "Два занятия в неделю."),
    },
    {
      key: "term",
      name: "Term, two sessions a week",
      cadence: "termly",
      priceMinor: 130000,
      label: t("By term", "لكل فصل", "За четверть"),
      description: t(
        "Twelve weeks, two sessions a week.",
        "اثنا عشر أسبوعًا، حصتان في الأسبوع.",
        "Двенадцать недель, два занятия в неделю.",
      ),
    },
  ],
  teams: [
    {
      key: "learn-swim",
      node: "scp_dunes_swim_learn",
      name: "Learn to swim",
      sport: "swimming",
      branch: "scp_dunes_saadiyat",
      ageGroup: "U7",
      level: "foundation",
      capacity: 10,
      registered: 8,
      minAge: 4,
      maxAge: 7,
      plan: "monthly",
      coaches: ["usr_hana"],
      slots: [slot(0, "16:00", 45), slot(2, "16:00", 45)],
      resource: "pool",
      label: t("Learn to swim", "تعلّم السباحة", "Учимся плавать"),
      description: t(
        "Water confidence and first strokes in the shallow pool.",
        "الثقة في الماء وأولى ضربات السباحة في المسبح الضحل.",
        "Уверенность в воде и первые гребки в мелком бассейне.",
      ),
    },
    {
      key: "stroke",
      node: "scp_dunes_swim_stroke",
      name: "Stroke school",
      sport: "swimming",
      branch: "scp_dunes_saadiyat",
      ageGroup: "U11",
      level: "development",
      capacity: 10,
      registered: 4,
      minAge: 8,
      maxAge: 11,
      plan: "monthly",
      coaches: ["usr_hana"],
      slots: [slot(1, "17:00", 60), slot(3, "17:00", 60)],
      resource: "pool",
      label: t("Stroke school", "مدرسة أساليب السباحة", "Школа стилей плавания"),
    },
    {
      key: "junior-tennis",
      node: "scp_dunes_tennis_junior",
      name: "Junior tennis",
      sport: "tennis",
      branch: "scp_dunes_saadiyat",
      ageGroup: "U10",
      level: "foundation",
      capacity: 8,
      registered: 8,
      minAge: 6,
      maxAge: 10,
      plan: "monthly",
      coaches: ["usr_maya_f"],
      slots: [slot(6, "09:00", 60)],
      resource: "courts",
      label: t("Junior tennis", "التنس للناشئين", "Детский теннис"),
    },
    {
      key: "teen-tennis",
      node: "scp_dunes_tennis_teen",
      name: "Teen tennis",
      sport: "tennis",
      branch: "scp_dunes_saadiyat",
      ageGroup: "U16",
      level: "development",
      capacity: 8,
      registered: 3,
      minAge: 11,
      maxAge: 15,
      plan: "term",
      coaches: ["usr_maya_f"],
      slots: [slot(0, "17:00", 90), slot(3, "18:00", 90)],
      resource: "courts",
      label: t("Teen tennis", "التنس للمراهقين", "Теннис для подростков"),
      description: t(
        "Rallies, serves and friendly matches for players who know the basics.",
        "تبادل الكرات والإرسال ومباريات ودية للاعبين الذين يعرفون الأساسيات.",
        "Розыгрыши, подача и товарищеские матчи для тех, кто знает основы.",
      ),
    },
  ],
  coaches: [
    {
      person: "usr_hana",
      name: "Hana Al Marzouqi",
      title: "Head coach",
      photo: "coach-hana",
      label: t("Hana", "هناء", "Хана"),
      description: t("Head swimming coach", "مدربة السباحة الأولى", "Главный тренер по плаванию"),
    },
    {
      person: "usr_maya_f",
      name: "Maya Farah",
      title: "Coach",
      photo: "coach-maya",
      label: t("Maya", "مايا", "Майя"),
      description: t("Tennis coach", "مدربة التنس", "Тренер по теннису"),
    },
  ],
  trials: [
    {
      key: "swim",
      team: "learn-swim",
      daysAhead: 3,
      weekday: 1,
      start: "16:00",
      minutes: 45,
      capacity: 6,
      label: t("Swimming assessment", "تقييم السباحة", "Оценка по плаванию"),
      place: t("Saadiyat, indoor pool", "السعديات، المسبح الداخلي", "Саадият, крытый бассейн"),
    },
    {
      key: "tennis",
      team: "teen-tennis",
      daysAhead: 5,
      weekday: 6,
      start: "11:00",
      minutes: 60,
      capacity: 6,
      label: t("Tennis taster", "تجربة التنس", "Пробное по теннису"),
      place: t("Saadiyat, hard courts", "السعديات، الملاعب الصلبة", "Саадият, хардовые корты"),
    },
  ],
  branches: [
    {
      node: "scp_dunes_saadiyat",
      label: t("Saadiyat", "السعديات", "Саадият"),
      description: t(
        "Indoor pool and two hard courts.",
        "مسبح داخلي وملعبان صلبان للتنس.",
        "Крытый бассейн и два хардовых корта.",
      ),
      address: t(
        "Saadiyat Cultural District, Abu Dhabi",
        "المنطقة الثقافية في السعديات، أبوظبي",
        "Культурный район Саадият, Абу-Даби",
      ),
      profile: {
        address: "Saadiyat Cultural District",
        city: "Abu Dhabi",
        sports: ["swimming", "tennis"],
        capacity: 120,
        facilities: ["25m indoor pool", "Shallow teaching pool", "2 hard tennis courts"],
      },
      region: "uae",
    },
  ],
  pictures: [
    { asset: "coach-hana", people: "staff" },
    { asset: "coach-maya", people: "staff" },
  ],
  content: DUNES_SITE,
  news: DUNES_NEWS,
  choose: {
    progs: "programmes",
    plist: "programmes",
    sched: "programmes",
    tt: "programmes",
    trials: "trials",
    fees: "fees",
    where: "branches",
    cbr: "branches",
    team: "coaches",
  },
  widgetSites: widgetSites("dunes"),
  terms: { trial: { kind: "free" } },
  // A verified academy whose coaches have no mark yet: the chip and the panel, no coach mark.
  marks: { academy: { verified: true, checkedOn: "2026-10-28" }, coaches: [] },
};

/** The demo academies with a website, by slug. */
export const SITE_ACADEMIES: readonly SiteAcademySpec[] = [ELITE, ACE, DUNES];

export const siteAcademy = (slug: string): SiteAcademySpec | undefined =>
  SITE_ACADEMIES.find((a) => a.slug === slug);

/** The UAE and KSA commercial regions (the same two the platform area seeds, by name). */
export const SITE_REGIONS = {
  uae: {
    name: "UAE",
    currency: "AED",
    locale: "en-AE",
    timezone: "Asia/Dubai",
    taxBps: 500,
    countries: ["AE"],
  },
  ksa: {
    name: "Saudi Arabia",
    currency: "SAR",
    locale: "ar-SA",
    timezone: "Asia/Riyadh",
    taxBps: 1500,
    countries: ["SA"],
  },
} as const;
