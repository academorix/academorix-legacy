import type { IssueCaseStepKind } from "../contracts/cases";
import type { LngLat, LocalizedText, PersonPicture } from "../contracts/common";
import type { Authority, JurisdictionProfile } from "../contracts/session";
import type { AcademyKey, ArticleKey, LeafSlot, OfficeSlot, OfficialKey } from "./base";

/*
 * The two invented authorities of the demo. Everything that belongs to a jurisdiction lives
 * here and only here: places, the words of its law, its floor for small numbers, its sign-in
 * scheme, its emergency number, its currency, its data region, and what the sample people and
 * academies are called there. Real place names are geography only; neither authority, nor any
 * official or academy, is real.
 *
 * NYSA is the main sample world (design canvas, board CcWorld). CRYSO shows the same world as a
 * European coastal authority, so a change of authority re-words and re-structures every screen.
 */

export interface AuthorityDefinition {
  authority: Authority;
  /** The profile without its areas and offices, which are built from the slots below. */
  profile: Omit<JurisdictionProfile, "areas" | "organisation">;
  /** `+04:00`: added to the world's local times. */
  utcOffset: string;
  unitLabel: LocalizedText;
  unitLabelPlural: LocalizedText;
  offices: Record<OfficeSlot, { id: string; name: LocalizedText }>;
  /**
   * The smallest areas, one per slot. `parent` names a wider area of `widerAreas`. `inland` is
   * the direction away from the sea at the area's centre (east, north), so sample cells and
   * venues are laid out on land.
   */
  leaves: Record<
    LeafSlot,
    {
      id: string;
      name: LocalizedText;
      centre: LngLat;
      parent?: string;
      inland: readonly [number, number];
    }
  >;
  /** Places with children and no licensed venue nearby, in the order of the coverage analysis. */
  gapPlaces: readonly { name: LocalizedText; at: LngLat }[];
  /** Areas of the levels above the smallest (empty when the geography has one level). */
  widerAreas: readonly { id: string; name: LocalizedText; centre: LngLat }[];
  /** The code of each smallest area inside a licence number. */
  licenceCodes: Record<LeafSlot, string>;
  licencePrefix: string;
  applicationPrefix: string;
  /** The prefixes of the authority's other reference numbers. */
  refs: {
    case: string;
    inspection: string;
    fine: string;
    measureDecision: string;
    /** Named record requests, complaints the call centre logs, quarterly reports from the portal. */
    request: string;
    complaint: string;
    portalReport: string;
  };
  /** The legal bases a named record request can cite, in the authority's own words. */
  recordBases: readonly { id: string; label: LocalizedText }[];
  /** How the public reaches the authority about an academy (the number is masked: invented). */
  contact: {
    phone: string;
    email: string;
    hours: { fromWeekday: number; toWeekday: number; from: string; to: string };
  };
  /** The adult who owns each academy (invented): who shares or refuses a record request. */
  owners: Record<AcademyKey, { name: LocalizedText; initials: string }>;
  /** The authority's law: its standards pack and the articles a case can cite, in its own words. */
  law: { pack: LocalizedText; articles: Record<ArticleKey, LocalizedText> };
  /** The steps of a case this authority wants a second approver on (always fines and measures). */
  secondApproverFor: readonly IssueCaseStepKind[];
  /**
   * The adults each academy named for the coach register (invented), in the order of the roster
   * in ./academies-data.ts. Never a child.
   */
  staff: Record<AcademyKey, readonly LocalizedText[]>;
  officials: Record<OfficialKey, { name: LocalizedText; initials: string; reach: LocalizedText }>;
  /**
   * How each named adult above is drawn, by their name in English: an approved official photo
   * or a drawn character. The files are the app's `public/people/`. A name that is not listed
   * is drawn as `DRAWN_FALLBACK`, never as initials.
   */
  pictures: Readonly<Record<string, PersonPicture>>;
  academies: Record<
    AcademyKey,
    {
      name: LocalizedText;
      /** A place inside its area worth saying. */
      place?: LocalizedText;
      branches: readonly { name: LocalizedText; at: LngLat }[];
    }
  >;
}

/** The cropped portrait of a cast member, by the id of their master image. */
const photo = (id: string): PersonPicture => ({
  kind: "photo",
  src: `/people/img-${id}.webp`,
  verified: true,
});

/** The drawn characters of the brand set that the demo ships. */
const DRAWN = {
  mariam: "avatar-admin-mariam",
  sara: "avatar-coach-sara",
  fatima: "avatar-guardian-fatima",
  leila: "avatar-medical-leila",
  noor: "avatar-desk-noor",
  omar: "avatar-coach-omar",
  khalid: "avatar-owner-khalid",
  ahmed: "avatar-guardian-ahmed",
} as const;
type Drawn = keyof typeof DRAWN;

const drawn = (who: Drawn): PersonPicture => ({ kind: "drawn", src: `/people/${DRAWN[who]}.svg` });

/** What a named adult with no file of their own is drawn as. */
export const DRAWN_FALLBACK: PersonPicture = drawn("ahmed");

/** The people shown together on one screen (the officials, one academy's staff). */
interface CastGroup {
  women: readonly string[];
  men: readonly string[];
  /** The characters the group draws from, in turn; the defaults of the cast when left out. */
  womenAs?: readonly Drawn[];
  menAs?: readonly Drawn[];
}

/**
 * A picture for every named adult. A portrait where the cast has one, the person's own drawn
 * character where the brand set has one, and otherwise a drawn character taken in turn from
 * the group's list, so the people of one screen differ as far as the set allows. A person in
 * two groups keeps the first.
 */
function cast(def: {
  photos?: Record<string, string>;
  own?: Record<string, Drawn>;
  womenAs: readonly Drawn[];
  menAs: readonly Drawn[];
  groups: readonly CastGroup[];
}): Record<string, PersonPicture> {
  const out: Record<string, PersonPicture> = {};
  for (const [name, id] of Object.entries(def.photos ?? {})) out[name] = photo(id);
  for (const [name, who] of Object.entries(def.own ?? {})) out[name] = drawn(who);
  for (const group of def.groups) {
    const turn = (names: readonly string[], from: readonly Drawn[]) =>
      names.forEach((name, i) => (out[name] ??= drawn(from[i % from.length]!)));
    turn(group.women, group.womenAs ?? def.womenAs);
    turn(group.men, group.menAs ?? def.menAs);
  }
  return out;
}

const NYSA: AuthorityDefinition = {
  authority: {
    id: "auth_nysa",
    shortName: "NYSA",
    name: { en: "National Youth Sport Authority", ar: "الهيئة الوطنية لرياضة الناشئين" },
    brand: { colour: "#4D57B7", markInitials: "NY", headingFont: "geist", published: true },
    hosts: {
      officials: "oversight.nysa.example",
      register: "register.nysa.example",
      portal: "portal.nysa.example",
    },
  },
  profile: {
    country: "AE",
    levels: [
      {
        level: 1,
        label: { en: "Emirate", ar: "الإمارة" },
        labelPlural: { en: "Emirates", ar: "الإمارات" },
      },
    ],
    terms: {
      licence: "licence",
      inspection: "inspection",
      case: "case",
      warning: "warning",
      bands: "standards",
    },
    minCount: 6,
    rateBase: 20,
    emergencyNumbers: [
      { number: "999", label: { en: "Police", ar: "الشرطة" } },
      { number: "998", label: { en: "Ambulance", ar: "الإسعاف" } },
    ],
    signInMethods: [
      {
        key: "directory",
        kind: "oidc",
        label: { en: "your NYSA account", ar: "حسابك في الهيئة" },
      },
    ],
    languages: ["en", "ar"],
    calendars: ["gregory", "islamic-umalqura"],
    timeZone: "Asia/Dubai",
    fineCurrency: "AED",
    dataRegion: {
      key: "uae",
      label: { en: "United Arab Emirates", ar: "الإمارات العربية المتحدة" },
    },
    map: { centre: [55.15, 24.95], zoom: 7.2 },
    sports: "all",
    ages: { from: 4, to: 17 },
    assistant: {
      enabled: true,
      processedIn: {
        en: "Processed outside the country, with the authority's written agreement",
        ar: "تُعالَج خارج الدولة بموافقة خطية من الهيئة",
      },
    },
  },
  utcOffset: "+04:00",
  unitLabel: { en: "Office", ar: "المكتب" },
  unitLabelPlural: { en: "Offices", ar: "المكاتب" },
  offices: {
    a: { id: "off_abu_dhabi", name: { en: "Abu Dhabi office", ar: "مكتب أبوظبي" } },
    b: { id: "off_dubai", name: { en: "Dubai office", ar: "مكتب دبي" } },
    c: { id: "off_northern", name: { en: "Northern office", ar: "مكتب الإمارات الشمالية" } },
  },
  leaves: {
    a1: {
      id: "area_abu_dhabi",
      name: { en: "Abu Dhabi", ar: "أبوظبي" },
      centre: [54.3773, 24.4539],
      inland: [0.7, -0.7],
    },
    b1: {
      id: "area_dubai",
      name: { en: "Dubai", ar: "دبي" },
      centre: [55.2708, 25.2048],
      inland: [0.7, -0.7],
    },
    c1: {
      id: "area_sharjah",
      name: { en: "Sharjah", ar: "الشارقة" },
      centre: [55.5136, 25.2923],
      inland: [0.85, -0.5],
    },
    c2: {
      id: "area_ajman",
      name: { en: "Ajman", ar: "عجمان" },
      centre: [55.5136, 25.4111],
      inland: [0.9, -0.3],
    },
    c3: {
      id: "area_umm_al_quwain",
      name: { en: "Umm Al Quwain", ar: "أم القيوين" },
      centre: [55.5533, 25.5647],
      inland: [0.9, -0.4],
    },
    c4: {
      id: "area_ras_al_khaimah",
      name: { en: "Ras Al Khaimah", ar: "رأس الخيمة" },
      centre: [55.9432, 25.7895],
      inland: [0.8, -0.6],
    },
    c5: {
      id: "area_fujairah",
      name: { en: "Fujairah", ar: "الفجيرة" },
      centre: [56.3264, 25.1288],
      inland: [-1, 0],
    },
  },
  widerAreas: [],
  gapPlaces: [
    { name: { en: "Al Dhaid", ar: "الذيد" }, at: [55.8817, 25.2881] },
    { name: { en: "Madinat Zayed", ar: "مدينة زايد" }, at: [53.7069, 23.6836] },
    { name: { en: "Ruwais", ar: "الرويس" }, at: [52.7303, 24.1103] },
    { name: { en: "Dibba Al Fujairah", ar: "دبا الفجيرة" }, at: [56.2613, 25.5925] },
    { name: { en: "Hatta", ar: "حتّا" }, at: [56.1341, 24.7953] },
    { name: { en: "Al Madam", ar: "المدام" }, at: [55.7833, 24.9667] },
    { name: { en: "Masafi", ar: "مسافي" }, at: [56.1667, 25.3167] },
    { name: { en: "Sweihan", ar: "سويحان" }, at: [55.3331, 24.4667] },
  ],
  licenceCodes: { a1: "AUH", b1: "DXB", c1: "SHJ", c2: "AJM", c3: "UAQ", c4: "RAK", c5: "FUJ" },
  licencePrefix: "SP",
  applicationPrefix: "APP",
  refs: {
    case: "CC",
    inspection: "IN",
    fine: "FN",
    measureDecision: "MD",
    request: "REQ",
    complaint: "CMP",
    portalReport: "QR",
  },
  recordBases: [
    {
      id: "records",
      label: {
        en: "Youth sport establishment standards, version 3 · Art. 15 Records",
        ar: "معايير منشآت رياضة الناشئين، الإصدار 3 · المادة 15: السجلات",
      },
    },
    {
      id: "licence_condition",
      label: {
        en: "Licence condition 7 · Report to the authority",
        ar: "شرط الترخيص 7 · رفع التقارير إلى الهيئة",
      },
    },
  ],
  contact: {
    phone: "+971 4 ••• 0100",
    email: "register@nysa.example",
    hours: { fromWeekday: 1, toWeekday: 5, from: "07:30", to: "15:30" },
  },
  owners: {
    elite: { name: { en: "Khalid Al Mansoori", ar: "خالد المنصوري" }, initials: "KM" },
    ace_tennis: { name: { en: "Tariq Al Hammadi", ar: "طارق الحمادي" }, initials: "TH" },
    swim_new: { name: { en: "Yasmin Taha", ar: "ياسمين طه" }, initials: "YT" },
    falcons: { name: { en: "Walid Shami", ar: "وليد شامي" }, initials: "WS" },
    gymnastics: { name: { en: "Ghada Nassar", ar: "غادة نصار" }, initials: "GN" },
    karate: { name: { en: "Hassan Jundi", ar: "حسان جندي" }, initials: "HJ" },
    padel: { name: { en: "Bilal Hassan", ar: "بلال حسن" }, initials: "BH" },
    dunes: { name: { en: "Amal Fares", ar: "أمل فارس" }, initials: "AF" },
    football_portal: { name: { en: "Faisal Rahman", ar: "فيصل رحمن" }, initials: "FR" },
    trail: { name: { en: "Jamil Saadeh", ar: "جميل سعادة" }, initials: "JS" },
    volleyball: { name: { en: "Hamad Saif", ar: "حمد سيف" }, initials: "HS" },
    handball: { name: { en: "Nasser Obaid", ar: "ناصر عبيد" }, initials: "NO" },
  },
  secondApproverFor: ["warning", "fine_reference", "measure"],
  law: {
    pack: { en: "Youth sport establishment standards", ar: "معايير منشآت رياضة الناشئين" },
    articles: {
      reports: { en: "Art. 6 Periodic reports", ar: "المادة 6: التقارير الدورية" },
      premises: { en: "Art. 8 Premises", ar: "المادة 8: المقرات" },
      staff: { en: "Art. 11 Coaches and staff", ar: "المادة 11: المدربون والعاملون" },
      safeguarding: { en: "Art. 13 Safeguarding", ar: "المادة 13: حماية الطفل" },
      ratios: { en: "Art. 14 Supervision ratios", ar: "المادة 14: نسب الإشراف" },
      equipment: { en: "Art. 15 Pools and equipment", ar: "المادة 15: المسابح والمعدات" },
      measures: { en: "Art. 19 Measures", ar: "المادة 19: التدابير" },
      appeals: { en: "Art. 21 Appeals", ar: "المادة 21: التظلمات" },
    },
  },
  staff: {
    elite: [
      { en: "Khalid Al Mansoori", ar: "خالد المنصوري" },
      { en: "Mariam Saleh", ar: "مريم صالح" },
      { en: "Sara Nasser", ar: "سارة ناصر" },
      { en: "Omar Haddad", ar: "عمر حداد" },
      { en: "Tariq Al Hammadi", ar: "طارق الحمادي" },
      { en: "Faisal Rahman", ar: "فيصل رحمن" },
      { en: "Hamad Ali", ar: "حمد علي" },
      { en: "Dr Leila Farouk", ar: "د. ليلى فاروق" },
      { en: "Lina Yousef", ar: "لينا يوسف" },
      { en: "Noor Kareem", ar: "نور كريم" },
      { en: "Rana Khoury", ar: "رنا خوري" },
      { en: "Adel Mansour", ar: "عادل منصور" },
      { en: "Dana Salem", ar: "دانة سالم" },
      { en: "Ziad Hakim", ar: "زياد حكيم" },
    ],
    ace_tennis: [
      { en: "Nabil Fahmy", ar: "نبيل فهمي" },
      { en: "Hala Darwish", ar: "هالة درويش" },
      { en: "Sami Aboud", ar: "سامي عبود" },
      { en: "Reem Jaber", ar: "ريم جابر" },
      { en: "Majed Zaki", ar: "ماجد زكي" },
    ],
    swim_new: [
      { en: "Yasmin Taha", ar: "ياسمين طه" },
      { en: "Fadi Naim", ar: "فادي نعيم" },
      { en: "Salma Rashed", ar: "سلمى راشد" },
      { en: "Basel Odeh", ar: "باسل عودة" },
    ],
    falcons: [
      { en: "Walid Shami", ar: "وليد شامي" },
      { en: "Jad Barakat", ar: "جاد بركات" },
      { en: "Maya Sabbagh", ar: "مايا صباغ" },
      { en: "Rami Tawil", ar: "رامي طويل" },
      { en: "Hind Asfour", ar: "هند عصفور" },
    ],
    gymnastics: [
      { en: "Ghada Nassar", ar: "غادة نصار" },
      { en: "Tala Hamdan", ar: "تالا حمدان" },
      { en: "Iyad Qabbani", ar: "إياد قباني" },
      { en: "Lama Shahin", ar: "لمى شاهين" },
      { en: "Suha Bitar", ar: "سهى بيطار" },
    ],
    karate: [
      { en: "Hassan Jundi", ar: "حسان جندي" },
      { en: "Anas Khalil", ar: "أنس خليل" },
      { en: "Wael Sharif", ar: "وائل شريف" },
      { en: "Mona Rizk", ar: "منى رزق" },
      { en: "Samer Daher", ar: "سامر ضاهر" },
    ],
    padel: [
      { en: "Bilal Hassan", ar: "بلال حسن" },
      { en: "Yara Nabil", ar: "يارا نبيل" },
    ],
    dunes: [
      { en: "Amal Fares", ar: "أمل فارس" },
      { en: "Zaid Hourani", ar: "زيد حوراني" },
      { en: "Nour Sweid", ar: "نور سويد" },
      { en: "Hani Kanaan", ar: "هاني كنعان" },
      { en: "Rasha Mourad", ar: "رشا مراد" },
    ],
    football_portal: [
      { en: "Mazen Ghanem", ar: "مازن غانم" },
      { en: "Osama Halabi", ar: "أسامة حلبي" },
      { en: "Fares Dib", ar: "فارس ديب" },
      { en: "Nizar Atallah", ar: "نزار عطا الله" },
      { en: "Ruba Saba", ar: "ربى سابا" },
    ],
    trail: [
      { en: "Jamil Saadeh", ar: "جميل سعادة" },
      { en: "Dima Arar", ar: "ديما عرار" },
      { en: "Kamal Bishara", ar: "كمال بشارة" },
    ],
    volleyball: [
      { en: "Sahar Najjar", ar: "سحر نجار" },
      { en: "Imad Zein", ar: "عماد زين" },
      { en: "Layan Karam", ar: "ليان كرم" },
      { en: "Munir Yazbek", ar: "منير يزبك" },
    ],
    handball: [],
  },
  officials: {
    chair: {
      name: { en: "Rashid Karim", ar: "راشد كريم" },
      initials: "RK",
      reach: { en: "All of the jurisdiction", ar: "كامل نطاق الاختصاص" },
    },
    licensing: {
      name: { en: "Huda Nasser", ar: "هدى ناصر" },
      initials: "HN",
      reach: { en: "All of the jurisdiction", ar: "كامل نطاق الاختصاص" },
    },
    inspector_b: {
      name: { en: "Yousef Amin", ar: "يوسف أمين" },
      initials: "YA",
      reach: { en: "Dubai office", ar: "مكتب دبي" },
    },
    inspector_c: {
      name: { en: "Latifa Omar", ar: "لطيفة عمر" },
      initials: "LO",
      reach: { en: "Northern office", ar: "مكتب الإمارات الشمالية" },
    },
    safeguarding: {
      name: { en: "Dr Samira Qasim", ar: "د. سميرة قاسم" },
      initials: "SQ",
      reach: { en: "All of the jurisdiction", ar: "كامل نطاق الاختصاص" },
    },
    analyst: {
      name: { en: "Karim Saad", ar: "كريم سعد" },
      initials: "KS",
      reach: { en: "All of the jurisdiction", ar: "كامل نطاق الاختصاص" },
    },
    call_centre: {
      name: { en: "Tamer Aziz", ar: "تامر عزيز" },
      initials: "TA",
      reach: { en: "Academies and alerts only", ar: "الأكاديميات والتنبيهات فقط" },
    },
  },
  pictures: cast({
    photos: {
      "Khalid Al Mansoori": "033",
      "Mariam Saleh": "035",
      "Omar Haddad": "037",
      "Sara Nasser": "039",
      "Tariq Al Hammadi": "057",
      "Yousef Amin": "063",
    },
    own: { "Dr Leila Farouk": "leila", "Noor Kareem": "noor" },
    womenAs: ["mariam", "sara", "fatima"],
    menAs: ["omar", "khalid", "ahmed"],
    groups: [
      // The officials.
      {
        women: ["Huda Nasser", "Latifa Omar", "Dr Samira Qasim"],
        men: ["Rashid Karim", "Karim Saad", "Tamer Aziz"],
        womenAs: ["mariam", "fatima", "sara"],
        menAs: ["khalid", "ahmed", "omar"],
      },
      // One group per academy. The first has four portraits: nobody beside them is drawn as
      // the character of a person whose photo is on the same screen.
      {
        women: ["Lina Yousef", "Rana Khoury", "Dana Salem"],
        men: ["Faisal Rahman", "Hamad Ali", "Adel Mansour", "Ziad Hakim"],
        womenAs: ["fatima"],
        menAs: ["ahmed"],
      },
      { women: ["Hala Darwish", "Reem Jaber"], men: ["Nabil Fahmy", "Sami Aboud", "Majed Zaki"] },
      { women: ["Yasmin Taha", "Salma Rashed"], men: ["Fadi Naim", "Basel Odeh"] },
      { women: ["Maya Sabbagh", "Hind Asfour"], men: ["Walid Shami", "Jad Barakat", "Rami Tawil"] },
      {
        women: ["Ghada Nassar", "Tala Hamdan", "Lama Shahin", "Suha Bitar"],
        men: ["Iyad Qabbani"],
      },
      { women: ["Mona Rizk"], men: ["Hassan Jundi", "Anas Khalil", "Wael Sharif", "Samer Daher"] },
      { women: ["Yara Nabil"], men: ["Bilal Hassan"] },
      { women: ["Amal Fares", "Nour Sweid", "Rasha Mourad"], men: ["Zaid Hourani", "Hani Kanaan"] },
      {
        women: ["Ruba Saba"],
        men: ["Mazen Ghanem", "Osama Halabi", "Fares Dib", "Nizar Atallah"],
      },
      { women: ["Dima Arar"], men: ["Jamil Saadeh", "Kamal Bishara"] },
      { women: ["Sahar Najjar", "Layan Karam"], men: ["Imad Zein", "Munir Yazbek"] },
      // Owners who are not on a staff list.
      { women: [], men: ["Hamad Saif", "Nasser Obaid"] },
    ],
  }),
  academies: {
    elite: {
      name: { en: "Elite Sports Academy", ar: "أكاديمية النخبة الرياضية" },
      branches: [
        {
          name: { en: "Downtown Sports Park", ar: "حديقة وسط المدينة الرياضية" },
          at: [55.2744, 25.1972],
        },
        {
          name: { en: "Marina Aquatics Centre", ar: "مركز المارينا للرياضات المائية" },
          at: [55.1403, 25.0805],
        },
        {
          name: { en: "Al Ain Football Centre", ar: "مركز العين لكرة القدم" },
          at: [55.7447, 24.2075],
        },
      ],
    },
    ace_tennis: {
      name: { en: "Ace Tennis Club", ar: "نادي إيس للتنس" },
      branches: [{ name: { en: "Ace Tennis Club", ar: "نادي إيس للتنس" }, at: [55.2376, 25.1186] }],
    },
    swim_new: {
      name: { en: "Gulf Swim School", ar: "مدرسة الخليج للسباحة" },
      branches: [
        { name: { en: "Gulf Swim School", ar: "مدرسة الخليج للسباحة" }, at: [55.3713, 25.2285] },
      ],
    },
    falcons: {
      name: { en: "Desert Falcons Basketball", ar: "صقور الصحراء لكرة السلة" },
      branches: [
        {
          name: { en: "Desert Falcons Basketball", ar: "صقور الصحراء لكرة السلة" },
          at: [55.4033, 25.3316],
        },
      ],
    },
    gymnastics: {
      name: { en: "Marina Gymnastics Club", ar: "نادي المارينا للجمباز" },
      branches: [
        {
          name: { en: "Marina Gymnastics Club", ar: "نادي المارينا للجمباز" },
          at: [55.1489, 25.0872],
        },
      ],
    },
    karate: {
      name: { en: "Al Ain Karate Centre", ar: "مركز العين للكاراتيه" },
      place: { en: "Al Ain", ar: "العين" },
      branches: [
        {
          name: { en: "Al Ain Karate Centre", ar: "مركز العين للكاراتيه" },
          at: [55.7602, 24.2232],
        },
      ],
    },
    padel: {
      name: { en: "Ace Padel Club", ar: "نادي إيس للبادل" },
      branches: [{ name: { en: "Ace Padel Club", ar: "نادي إيس للبادل" }, at: [55.2089, 25.0657] }],
    },
    dunes: {
      name: { en: "Dunes Swim School", ar: "مدرسة الكثبان للسباحة" },
      branches: [
        { name: { en: "Dunes Swim School", ar: "مدرسة الكثبان للسباحة" }, at: [55.9632, 25.7795] },
      ],
    },
    football_portal: {
      name: { en: "Corniche Football School", ar: "مدرسة الكورنيش لكرة القدم" },
      branches: [
        { name: { en: "Corniche ground", ar: "ملعب الكورنيش" }, at: [54.3451, 24.4764] },
        { name: { en: "Khalifa City ground", ar: "ملعب مدينة خليفة" }, at: [54.5772, 24.4189] },
      ],
    },
    trail: {
      name: { en: "Hatta Trail Athletics", ar: "حتّا تريل لألعاب القوى" },
      place: { en: "Hatta", ar: "حتّا" },
      branches: [
        {
          name: { en: "Hatta Trail Athletics", ar: "حتّا تريل لألعاب القوى" },
          at: [56.1163, 24.8004],
        },
      ],
    },
    volleyball: {
      name: { en: "Fujairah Volleyball Academy", ar: "أكاديمية الفجيرة للكرة الطائرة" },
      branches: [
        {
          name: { en: "Fujairah Volleyball Academy", ar: "أكاديمية الفجيرة للكرة الطائرة" },
          at: [56.3414, 25.1388],
        },
      ],
    },
    handball: {
      name: { en: "Ajman Handball Academy", ar: "أكاديمية عجمان لكرة اليد" },
      branches: [
        {
          name: { en: "Ajman Handball Academy", ar: "أكاديمية عجمان لكرة اليد" },
          at: [55.4797, 25.4052],
        },
      ],
    },
  },
};

/*
 * CRYSO: an invented authority on a real European coast. Two levels of geography ("Region", then
 * "District") and offices that do not follow the regions, to show that organisation and geography
 * are separate. English only in the beta (its local language is a known gap).
 *
 * The coastline and the coordinates are real; every NAME of an area, district, office and place
 * is invented (owner, 15 Nov), so no real municipality stands beside an invented regulator. The
 * real names that were here are refused by the jurisdiction contract test and by the app's
 * check-strings: never put one back.
 */
const CRYSO: AuthorityDefinition = {
  authority: {
    id: "auth_cryso",
    shortName: "CRYSO",
    name: { en: "Coastal Region Youth Sport Office" },
    brand: { colour: "#79520A", markInitials: "CR", headingFont: "barlow", published: true },
    hosts: {
      officials: "oversight.cryso.example",
      register: "register.cryso.example",
      portal: "portal.cryso.example",
    },
  },
  profile: {
    country: "PT",
    levels: [
      { level: 1, label: { en: "Region" }, labelPlural: { en: "Regions" } },
      { level: 2, label: { en: "District" }, labelPlural: { en: "Districts" } },
    ],
    terms: {
      licence: "registration",
      inspection: "audit",
      case: "enforcement",
      warning: "formal_notice",
      bands: "compliance",
    },
    minCount: 10,
    rateBase: 20,
    emergencyNumbers: [{ number: "112", label: { en: "Emergency services" } }],
    signInMethods: [{ key: "directory", kind: "saml", label: { en: "your CRYSO account" } }],
    languages: ["en"],
    calendars: ["gregory"],
    timeZone: "Europe/Lisbon",
    fineCurrency: "EUR",
    dataRegion: { key: "eu", label: { en: "European Union" } },
    map: { centre: [-8.7, 39.4], zoom: 6.1 },
    sports: "all",
    ages: { from: 4, to: 17 },
    // Not agreed yet: the demo's second authority shows the Assistant's "off" state.
    assistant: { enabled: false, processedIn: { en: "Not confirmed yet" } },
  },
  utcOffset: "+00:00",
  unitLabel: { en: "Office" },
  unitLabelPlural: { en: "Offices" },
  offices: {
    a: { id: "off_southern", name: { en: "Southern office" } },
    b: { id: "off_capital", name: { en: "Capital office" } },
    c: { id: "off_atlantic", name: { en: "Atlantic office" } },
  },
  leaves: {
    a1: {
      id: "area_sarmora",
      name: { en: "Sarmora" },
      centre: [-7.9304, 37.0194],
      inland: [0, 1],
      parent: "area_southern_shore",
    },
    b1: {
      id: "area_marvessa",
      name: { en: "Marvessa" },
      centre: [-9.1393, 38.7223],
      inland: [0.8, 0.6],
      parent: "area_marvessa_bay",
    },
    c1: {
      id: "area_tavelo",
      name: { en: "Tavelo" },
      centre: [-8.8882, 38.5244],
      inland: [1, 0],
      parent: "area_marvessa_bay",
    },
    c2: {
      id: "area_corvane",
      name: { en: "Corvane" },
      centre: [-8.8071, 39.7436],
      inland: [1, 0],
      parent: "area_middle_coast",
    },
    c3: {
      id: "area_pellamar",
      name: { en: "Pellamar" },
      centre: [-8.6455, 40.6405],
      inland: [1, 0],
      parent: "area_middle_coast",
    },
    c4: {
      id: "area_dornavia",
      name: { en: "Dornavia" },
      centre: [-8.6291, 41.1579],
      inland: [1, 0],
      parent: "area_northern_coast",
    },
    c5: {
      id: "area_viskarra",
      name: { en: "Viskarra" },
      centre: [-8.8345, 41.6932],
      inland: [1, 0],
      parent: "area_northern_coast",
    },
  },
  widerAreas: [
    { id: "area_southern_shore", name: { en: "Southern Shore" }, centre: [-8.25, 37.18] },
    { id: "area_marvessa_bay", name: { en: "Marvessa Bay" }, centre: [-9.05, 38.65] },
    { id: "area_middle_coast", name: { en: "Middle Coast" }, centre: [-8.5, 40.2] },
    { id: "area_northern_coast", name: { en: "Northern Coast" }, centre: [-8.4, 41.45] },
  ],
  gapPlaces: [
    { name: { en: "Ostrel" }, at: [-8.5133, 38.3725] },
    { name: { en: "Quintava" }, at: [-7.4717, 37.4708] },
    { name: { en: "Lorvane" }, at: [-8.8033, 37.3194] },
    { name: { en: "Meskal" }, at: [-8.2583, 42.1139] },
    { name: { en: "Brenoa" }, at: [-9.1511, 39.0194] },
    { name: { en: "Tarvona" }, at: [-8.5678, 38.1761] },
    { name: { en: "Praveta" }, at: [-8.5611, 41.9131] },
    { name: { en: "Carvessa" }, at: [-8.5553, 37.3192] },
  ],
  licenceCodes: { a1: "SRM", b1: "MRV", c1: "TAV", c2: "COR", c3: "PEL", c4: "DOR", c5: "VSK" },
  licencePrefix: "RG",
  applicationPrefix: "APP",
  refs: {
    case: "EC",
    inspection: "AU",
    fine: "PN",
    measureDecision: "DM",
    request: "RR",
    complaint: "CP",
    portalReport: "QR",
  },
  recordBases: [
    { id: "records", label: { en: "Youth sport provider code, version 3 · § 15 Records" } },
    { id: "licence_condition", label: { en: "Registration condition 7 · Report to the office" } },
  ],
  contact: {
    phone: "+351 21 ••• 0100",
    email: "register@cryso.example",
    hours: { fromWeekday: 1, toWeekday: 5, from: "09:00", to: "17:00" },
  },
  owners: {
    elite: { name: { en: "Carl Brandt" }, initials: "CB" },
    ace_tennis: { name: { en: "Theo Sander" }, initials: "TS" },
    swim_new: { name: { en: "Jana Thal" }, initials: "JT" },
    falcons: { name: { en: "Will Shaw" }, initials: "WS" },
    gymnastics: { name: { en: "Greta Nash" }, initials: "GN" },
    karate: { name: { en: "Hans Juul" }, initials: "HJ" },
    padel: { name: { en: "Ben Hasse" }, initials: "BH" },
    dunes: { name: { en: "Amy Farr" }, initials: "AF" },
    football_portal: { name: { en: "Frank Rowe" }, initials: "FR" },
    trail: { name: { en: "Jamie Sadler" }, initials: "JS" },
    volleyball: { name: { en: "Holger Stein" }, initials: "HS" },
    handball: { name: { en: "Nils Oberg" }, initials: "NO" },
  },
  secondApproverFor: ["fine_reference", "measure"],
  law: {
    pack: { en: "Youth sport provider code" },
    articles: {
      reports: { en: "§ 6 Periodic reports" },
      premises: { en: "§ 8 Premises" },
      staff: { en: "§ 11 Coaches and staff" },
      safeguarding: { en: "§ 13 Safeguarding" },
      ratios: { en: "§ 14 Supervision ratios" },
      equipment: { en: "§ 15 Pools and equipment" },
      measures: { en: "§ 19 Measures" },
      appeals: { en: "§ 21 Appeals" },
    },
  },
  staff: {
    elite: [
      { en: "Carl Brandt" },
      { en: "Marta Silva" },
      { en: "Sara Nilsen" },
      { en: "Oskar Hale" },
      { en: "Tomas Reyes" },
      { en: "Felix Rahn" },
      { en: "Hugo Alm" },
      { en: "Dr Lea Farrow" },
      { en: "Lina Jost" },
      { en: "Nora Kerr" },
      { en: "Rita Kohl" },
      { en: "Aron Mann" },
      { en: "Dana Selm" },
      { en: "Zeno Hack" },
    ],
    ace_tennis: [
      { en: "Neil Fenn" },
      { en: "Hana Dorn" },
      { en: "Sam Abel" },
      { en: "Rhea Jarvis" },
      { en: "Max Zeller" },
    ],
    swim_new: [
      { en: "Jana Thal" },
      { en: "Finn Naumann" },
      { en: "Selma Rask" },
      { en: "Bastian Ode" },
    ],
    falcons: [
      { en: "Will Shaw" },
      { en: "Jude Barrett" },
      { en: "Maya Sand" },
      { en: "Remy Tull" },
      { en: "Heidi Asp" },
    ],
    gymnastics: [
      { en: "Greta Nash" },
      { en: "Tara Hamm" },
      { en: "Ivo Quint" },
      { en: "Lara Shane" },
      { en: "Susan Bitter" },
    ],
    karate: [
      { en: "Hans Juul" },
      { en: "Anders Kiel" },
      { en: "Wim Scharf" },
      { en: "Mona Risk" },
      { en: "Simon Dahl" },
    ],
    padel: [{ en: "Ben Hasse" }, { en: "Yara Nobel" }],
    dunes: [
      { en: "Amy Farr" },
      { en: "Zack Horn" },
      { en: "Nora Swift" },
      { en: "Henry Kane" },
      { en: "Rosa Murr" },
    ],
    football_portal: [
      { en: "Mats Gahn" },
      { en: "Oscar Hallam" },
      { en: "Fred Dibb" },
      { en: "Nils Atwood" },
      { en: "Ruby Sabin" },
    ],
    trail: [{ en: "Jamie Sadler" }, { en: "Dina Arden" }, { en: "Kim Bishop" }],
    volleyball: [
      { en: "Sandra Nagel" },
      { en: "Ian Zane" },
      { en: "Leah Karr" },
      { en: "Milo Yates" },
    ],
    handball: [],
  },
  officials: {
    chair: {
      name: { en: "Elena Marsh" },
      initials: "EM",
      reach: { en: "All of the jurisdiction" },
    },
    licensing: {
      name: { en: "Hanna Voss" },
      initials: "HV",
      reach: { en: "All of the jurisdiction" },
    },
    inspector_b: { name: { en: "Jonas Riedel" }, initials: "JR", reach: { en: "Capital office" } },
    inspector_c: { name: { en: "Lena Costa" }, initials: "LC", reach: { en: "Atlantic office" } },
    safeguarding: {
      name: { en: "Dr Sofia Lind" },
      initials: "SL",
      reach: { en: "All of the jurisdiction" },
    },
    analyst: {
      name: { en: "Mark Devlin" },
      initials: "MD",
      reach: { en: "All of the jurisdiction" },
    },
    call_centre: {
      name: { en: "Tom Asher" },
      initials: "TA",
      reach: { en: "Academies and alerts only" },
    },
  },
  // No person of this authority has a file of their own yet: each borrows a drawn character of
  // the brand set, another one than the first authority's person in the same place where the
  // set allows.
  pictures: cast({
    womenAs: ["sara", "noor", "leila"],
    menAs: ["ahmed", "omar", "khalid"],
    groups: [
      {
        women: ["Elena Marsh", "Hanna Voss", "Lena Costa", "Dr Sofia Lind"],
        men: ["Jonas Riedel", "Mark Devlin", "Tom Asher"],
        womenAs: ["fatima", "sara", "noor", "leila"],
      },
      {
        women: [
          "Marta Silva",
          "Sara Nilsen",
          "Dr Lea Farrow",
          "Lina Jost",
          "Nora Kerr",
          "Rita Kohl",
          "Dana Selm",
        ],
        men: [
          "Carl Brandt",
          "Oskar Hale",
          "Tomas Reyes",
          "Felix Rahn",
          "Hugo Alm",
          "Aron Mann",
          "Zeno Hack",
        ],
        womenAs: ["sara", "noor", "leila", "mariam", "fatima"],
      },
      {
        women: ["Hana Dorn", "Rhea Jarvis"],
        men: ["Theo Sander", "Neil Fenn", "Sam Abel", "Max Zeller"],
      },
      { women: ["Jana Thal", "Selma Rask"], men: ["Finn Naumann", "Bastian Ode"] },
      { women: ["Maya Sand", "Heidi Asp"], men: ["Will Shaw", "Jude Barrett", "Remy Tull"] },
      { women: ["Greta Nash", "Tara Hamm", "Lara Shane", "Susan Bitter"], men: ["Ivo Quint"] },
      { women: ["Mona Risk"], men: ["Hans Juul", "Anders Kiel", "Wim Scharf", "Simon Dahl"] },
      { women: ["Yara Nobel"], men: ["Ben Hasse"] },
      { women: ["Amy Farr", "Nora Swift", "Rosa Murr"], men: ["Zack Horn", "Henry Kane"] },
      {
        women: ["Ruby Sabin"],
        men: ["Frank Rowe", "Mats Gahn", "Oscar Hallam", "Fred Dibb", "Nils Atwood"],
      },
      { women: ["Dina Arden", "Kim Bishop"], men: ["Jamie Sadler"] },
      { women: ["Sandra Nagel", "Leah Karr"], men: ["Ian Zane", "Milo Yates"] },
      { women: [], men: ["Holger Stein", "Nils Oberg"] },
    ],
  }),
  academies: {
    elite: {
      name: { en: "Elite Sports Academy" },
      branches: [
        { name: { en: "Downtown Sports Park" }, at: [-9.15, 38.737] },
        { name: { en: "Marina Aquatics Centre" }, at: [-9.4215, 38.6979] },
        { name: { en: "Bruma Football Centre" }, at: [-8.25, 37.089] },
      ],
    },
    ace_tennis: {
      name: { en: "Ace Tennis Club" },
      branches: [{ name: { en: "Ace Tennis Club" }, at: [-9.184, 38.753] }],
    },
    swim_new: {
      name: { en: "Bay Swim School" },
      branches: [{ name: { en: "Bay Swim School" }, at: [-9.31, 38.692] }],
    },
    falcons: {
      name: { en: "Coast Falcons Basketball" },
      branches: [{ name: { en: "Coast Falcons Basketball" }, at: [-9.1583, 38.679] }],
    },
    gymnastics: {
      name: { en: "Marina Gymnastics Club" },
      branches: [{ name: { en: "Marina Gymnastics Club" }, at: [-9.405, 38.705] }],
    },
    karate: {
      name: { en: "Tessaro Karate Centre" },
      place: { en: "Tessaro" },
      branches: [{ name: { en: "Tessaro Karate Centre" }, at: [-8.0222, 37.1377] }],
    },
    padel: {
      name: { en: "Ace Padel Club" },
      branches: [{ name: { en: "Ace Padel Club" }, at: [-9.2, 38.7] }],
    },
    dunes: {
      name: { en: "Dunes Swim School" },
      branches: [{ name: { en: "Dunes Swim School" }, at: [-8.69, 41.182] }],
    },
    football_portal: {
      name: { en: "Promenade Football School" },
      branches: [
        { name: { en: "Promenade ground" }, at: [-7.935, 37.018] },
        { name: { en: "Odrana ground" }, at: [-7.8411, 37.026] },
      ],
    },
    trail: {
      name: { en: "Selvara Trail Athletics" },
      place: { en: "Selvara" },
      branches: [{ name: { en: "Selvara Trail Athletics" }, at: [-9.3817, 38.8029] }],
    },
    volleyball: {
      name: { en: "Viskarra Volleyball Academy" },
      branches: [{ name: { en: "Viskarra Volleyball Academy" }, at: [-8.82, 41.7] }],
    },
    handball: {
      name: { en: "Corvane Handball Academy" },
      branches: [{ name: { en: "Corvane Handball Academy" }, at: [-8.8, 39.75] }],
    },
  },
};

export const AUTHORITY_DEFINITIONS: readonly AuthorityDefinition[] = [NYSA, CRYSO];
