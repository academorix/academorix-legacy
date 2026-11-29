/*
 * Where a phrase is used, in words an operator reads (sites revamp, board OpsWordCatalogue "Used in":
 * "Trial booking", "Sticky bar"). The catalogue records the source files of the sites app that show a
 * phrase (`booking-forms/trial`, `sections/gallery` ...) and, since the fifteen-languages wave, the
 * PLACE IDS those files stand for, so a screen never guesses them from a path. Each file maps to one
 * place id (its label is the console's `ops.words.place.<id>` word); several files of one place show
 * once. A phrase an academy may reword has its own, finer, places first (`OverridablePhrase.places`:
 * header, hero, footer, sticky ...).
 */

/** Spelled out (not `typeof …[number]`): Encore's schema parser reads wire types. */
export type SiteWordUsedPlace =
  | "header"
  | "hero"
  | "footer"
  | "sticky"
  | "home"
  | "confirmation"
  | "trial"
  | "register"
  | "enquiry"
  | "booking_form"
  | "timetable"
  | "results"
  | "news"
  | "coaches"
  | "gallery"
  | "programmes"
  | "branches"
  | "app"
  | "contact"
  | "fees"
  | "widgets"
  | "seo"
  | "preview"
  | "frame"
  | "not_found"
  | "sections"
  | "email"
  | "site";

export const SITE_WORD_USED_PLACES = [
  "header",
  "hero",
  "footer",
  "sticky",
  "home",
  "confirmation",
  "trial",
  "register",
  "enquiry",
  "booking_form",
  "timetable",
  "results",
  "news",
  "coaches",
  "gallery",
  "programmes",
  "branches",
  "app",
  "contact",
  "fees",
  "widgets",
  "seo",
  "preview",
  "frame",
  "not_found",
  "sections",
  "email",
  "site",
] as const satisfies readonly SiteWordUsedPlace[];

const RULES: readonly (readonly [RegExp, SiteWordUsedPlace])[] = [
  [/^email\//, "email"],
  [/^(booking-forms\/trial|booking\/trial|generated\/trial|sections\/trials)/, "trial"],
  [
    /^(booking-forms\/register|booking\/register|generated\/register|widgets\/forms-register)/,
    "register",
  ],
  [/enquiry/, "enquiry"],
  [/^(booking-forms|booking\/(model|parts))/, "booking_form"],
  [/^(booking\/meta|lib\/(seo|ld)|app\/(robots|sitemap)|authored\/head)/, "seo"],
  [/^(sections\/schedule|live\/timetable|live\/filters)/, "timetable"],
  [/^(results\/|sections\/results|widgets\/results)/, "results"],
  [/^(news\/|sections\/news|generated\/news)/, "news"],
  [/^sections\/coaches/, "coaches"],
  [/^(sections\/gallery|lightbox|lib\/site-image|app\/site-image|media)/, "gallery"],
  [/^(sections\/programmes|generated\/programme|live\/programme-card|live\/sport)/, "programmes"],
  [/^(sections\/(branches|map)|generated\/(branch|org)|branch-switch|org\/|live\/map)/, "branches"],
  [/^(sections\/(app|download)|generated\/app|lib\/site-download|app\/site-download)/, "app"],
  [/^sections\/(contact|form)/, "contact"],
  [/^sections\/fees/, "fees"],
  [/^(embed|widgets|app\/embed|lib\/embed)/, "widgets"],
  [/^(lib\/preview|app\/site-preview)/, "preview"],
  [/not-found/, "not_found"],
  [
    /^(frame|kit|icons|menu-enhance|pop-enhance|widget-shell|ctx|page|components\/(v2\/)?(page|site))/,
    "frame",
  ],
  [/^(sections\/|components\/sections)/, "sections"],
];

/** The place one source file belongs to. */
export function wordPlaceOf(source: string): SiteWordUsedPlace {
  for (const [re, place] of RULES) if (re.test(source)) return place;
  return "site";
}

/**
 * The distinct places of a phrase, in order: its own finer places first (when it has some), then
 * the places its files first name.
 */
export function wordPlacesOf(
  sources: readonly string[],
  own: readonly SiteWordUsedPlace[] = [],
): SiteWordUsedPlace[] {
  return [...new Set([...own, ...sources.map(wordPlaceOf)])];
}
