/*
 * Where a phrase is used, in words an operator reads. The catalogue records the source files of the
 * sites app that show a phrase (`booking-forms/trial`, `sections/gallery` …); the board's "Used in"
 * column says "Main button", "Sticky bar": the place, not the file. Each file maps to one place id
 * (the label is the `ops.words.place.<id>` word); several files of one place show once.
 */
export type WordPlace =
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

const RULES: readonly (readonly [RegExp, WordPlace])[] = [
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
export function placeOf(source: string): WordPlace {
  for (const [re, place] of RULES) if (re.test(source)) return place;
  return "site";
}

/** The distinct places of a phrase, in the order its files first name them. */
export function placesOf(sources: readonly string[]): WordPlace[] {
  return [...new Set(sources.map(placeOf))];
}
