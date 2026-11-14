import type { LngLat, LocalizedText } from "../contracts/common";
import type { Authority, JurisdictionProfile } from "../contracts/session";
import type { AcademyKey, LeafSlot, OfficeSlot, OfficialKey } from "./base";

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
  officials: Record<OfficialKey, { name: LocalizedText; initials: string; reach: LocalizedText }>;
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

const NYSA: AuthorityDefinition = {
  authority: {
    id: "auth_nysa",
    shortName: "NYSA",
    name: { en: "National Youth Sport Authority", ar: "الهيئة الوطنية لرياضة الناشئين" },
    brand: { colour: "#4D57B7", markInitials: "NY", headingFont: "geist" },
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
    emergencyNumbers: [{ number: "999", label: { en: "Police", ar: "الشرطة" } }],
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
 */
const CRYSO: AuthorityDefinition = {
  authority: {
    id: "auth_cryso",
    shortName: "CRYSO",
    name: { en: "Coastal Region Youth Sport Office" },
    brand: { colour: "#79520A", markInitials: "CR", headingFont: "barlow" },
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
      id: "area_faro",
      name: { en: "Faro" },
      centre: [-7.9304, 37.0194],
      inland: [0, 1],
      parent: "area_algarve",
    },
    b1: {
      id: "area_lisboa",
      name: { en: "Lisboa" },
      centre: [-9.1393, 38.7223],
      inland: [0.8, 0.6],
      parent: "area_lisboa_region",
    },
    c1: {
      id: "area_setubal",
      name: { en: "Setúbal" },
      centre: [-8.8882, 38.5244],
      inland: [1, 0],
      parent: "area_lisboa_region",
    },
    c2: {
      id: "area_leiria",
      name: { en: "Leiria" },
      centre: [-8.8071, 39.7436],
      inland: [1, 0],
      parent: "area_centro",
    },
    c3: {
      id: "area_aveiro",
      name: { en: "Aveiro" },
      centre: [-8.6455, 40.6405],
      inland: [1, 0],
      parent: "area_centro",
    },
    c4: {
      id: "area_porto",
      name: { en: "Porto" },
      centre: [-8.6291, 41.1579],
      inland: [1, 0],
      parent: "area_norte",
    },
    c5: {
      id: "area_viana",
      name: { en: "Viana do Castelo" },
      centre: [-8.8345, 41.6932],
      inland: [1, 0],
      parent: "area_norte",
    },
  },
  widerAreas: [
    { id: "area_algarve", name: { en: "Algarve" }, centre: [-8.25, 37.18] },
    { id: "area_lisboa_region", name: { en: "Lisboa region" }, centre: [-9.05, 38.65] },
    { id: "area_centro", name: { en: "Centro" }, centre: [-8.5, 40.2] },
    { id: "area_norte", name: { en: "Norte" }, centre: [-8.4, 41.45] },
  ],
  gapPlaces: [
    { name: { en: "Alcácer do Sal" }, at: [-8.5133, 38.3725] },
    { name: { en: "Alcoutim" }, at: [-7.4717, 37.4708] },
    { name: { en: "Aljezur" }, at: [-8.8033, 37.3194] },
    { name: { en: "Melgaço" }, at: [-8.2583, 42.1139] },
    { name: { en: "Sobral de Monte Agraço" }, at: [-9.1511, 39.0194] },
    { name: { en: "Grândola" }, at: [-8.5678, 38.1761] },
    { name: { en: "Paredes de Coura" }, at: [-8.5611, 41.9131] },
    { name: { en: "Monchique" }, at: [-8.5553, 37.3192] },
  ],
  licenceCodes: { a1: "FAR", b1: "LIS", c1: "SET", c2: "LEI", c3: "AVE", c4: "POR", c5: "VIA" },
  licencePrefix: "RG",
  applicationPrefix: "APP",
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
  academies: {
    elite: {
      name: { en: "Elite Sports Academy" },
      branches: [
        { name: { en: "Downtown Sports Park" }, at: [-9.15, 38.737] },
        { name: { en: "Marina Aquatics Centre" }, at: [-9.4215, 38.6979] },
        { name: { en: "Albufeira Football Centre" }, at: [-8.25, 37.089] },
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
      name: { en: "Loulé Karate Centre" },
      place: { en: "Loulé" },
      branches: [{ name: { en: "Loulé Karate Centre" }, at: [-8.0222, 37.1377] }],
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
        { name: { en: "Olhão ground" }, at: [-7.8411, 37.026] },
      ],
    },
    trail: {
      name: { en: "Sintra Trail Athletics" },
      place: { en: "Sintra" },
      branches: [{ name: { en: "Sintra Trail Athletics" }, at: [-9.3817, 38.8029] }],
    },
    volleyball: {
      name: { en: "Viana Volleyball Academy" },
      branches: [{ name: { en: "Viana Volleyball Academy" }, at: [-8.82, 41.7] }],
    },
    handball: {
      name: { en: "Leiria Handball Academy" },
      branches: [{ name: { en: "Leiria Handball Academy" }, at: [-8.8, 39.75] }],
    },
  },
};

export const AUTHORITY_DEFINITIONS: readonly AuthorityDefinition[] = [NYSA, CRYSO];
