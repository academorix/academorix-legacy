/**
 * `siteSettings` — the site-wide copy that is not a page: footer, contact details, social
 * links, chrome labels (skip link, menus, theme and language switches), notices, the consent
 * banner, the 404 page, SEO defaults, form copy and the small labels shared components draw
 * (badges, pricing units, chart captions…). One document per language (`siteSettings-en`,
 * `siteSettings-ar`); the Studio schema mirrors this file field for field.
 *
 * Templates: a `{token}` in a string is filled in by the component (`fill()` in
 * `src/constants/marketing/copy.constant.ts`), e.g. `"From {price} / month"`. Keep every token when translating.
 */
import type { FactsLabels } from "../../../../functions/marketing/llms.function";
import type { LinkRef, SanityImageRef } from "./core.constant";
import type { RoleKey } from "./land.constant";

/** A fixed id (enum member, registry key, endpoint value — never translated) and its display label. */
export interface LabeledOption {
  id: string;
  label: string;
}

export type SocialPlatform =
  | "instagram"
  | "linkedin"
  | "x"
  | "youtube"
  | "tiktok"
  | "facebook"
  | "whatsapp";

export interface SocialLink {
  platform: SocialPlatform;
  url: string;
  /** Accessible name, e.g. "Academorix on Instagram". */
  label: string;
}

export interface ContactDetails {
  email: string;
  phone?: string;
  address?: string;
}

export interface SeoDefaults {
  /** `<title>` of pages without their own, and the home page's absolute title. */
  title: string;
  /** Organization JSON-LD description. */
  organizationDescription: string;
  /** SoftwareApplication JSON-LD description. */
  softwareDescription: string;
}

/** The registered company behind the brand (Organization JSON-LD `legalName`, seat and parent). */
export interface LegalEntityCopy {
  /**
   * Not read (ACA-2173): the legal name comes from `COMPANY_FACTS.legalName` in code only. An older
   * dataset may still carry a value here; it is ignored everywhere.
   */
  legalName?: string;
  /** City of the seat; left out while the registered address is not known (ACA-2113). */
  addressLocality?: string;
  /** ISO 3166-1 alpha-2 code of the seat's country, e.g. "AE". */
  addressCountry: string;
}

export interface FooterCopy {
  tagline: string;
  motto: string;
  /** `{year}` is filled in. */
  copyright: string;
  /**
   * The company line of `/llms.txt` and `/about/facts`. Optional: the footer's company line comes
   * from `COMPANY_FACTS` in code (ACA-2547), so a dataset document may leave it out.
   */
  legalNotice?: string;
}

export interface ChromeCopy {
  skipToContent: string;
  homeLabel: string;
  mainNavLabel: string;
  mobileNavLabel: string;
  footerNavLabel: string;
  menuLabel: string;
  openMenu: string;
  closeMenu: string;
  themeToLight: string;
  themeToDark: string;
  themeToggle: string;
  /** Bottom line of every open mega-menu. */
  menuFooterLine: string;
  explorePlatform: string;
  /** Badge text that renders in the "new" tone (other badges render as "soon"). */
  newBadge: string;
}

/**
 * The footer's language and currency pickers, and the pricing page's pointer to them. Language
 * rows show each language's own name (`LOCALE_META`), which is never translated.
 */
export interface PreferencesCopy {
  /** Visible heading of the language picker's panel and its accessible name. */
  languageLabel: string;
  /** `{language}`: the language control's accessible name, e.g. "Language: English". */
  languageCurrent: string;
  /** The language list's search field (placeholder and accessible name). */
  languageSearch: string;
  /** The language list when a search finds nothing. */
  languageNoMatches: string;
  /** Group label: the current and the browser's languages ("Suggested"). */
  languageSuggested: string;
  /** Group label: every language ("All languages"). */
  languageAll: string;
  /** What a screen reader adds to the current language's row ("selected"). */
  languageSelected: string;
  /** Visible heading of the currency picker's panel and its accessible name. */
  currencyLabel: string;
  /** `id` = ISO 4217 code the pricing tables carry (`PricingCurrency`); `label` = its name. */
  currencies: LabeledOption[];
  /** `{currency}` — the hint beside prices, e.g. "Prices in {currency}". */
  pricesIn: string;
  /** Link text after `pricesIn`; moves focus to the footer's currency picker. */
  changeCurrency: string;
}

export interface NoticesCopy {
  pendingTitle: string;
  pendingBody: string;
  /** Legal drafts in another language: the base-language text prevails. */
  legalDraftTitle: string;
  legalDraftBody: string;
}

export interface ConsentCopy {
  /** Accessible name of the category list in the preferences view. */
  regionLabel: string;
  title: string;
  body: string;
  policyLabel: string;
  /** The footer link that reopens the preferences. */
  manageLabel: string;
  preferencesTitle: string;
  preferencesBody: string;
  necessary: string;
  necessaryDescription: string;
  alwaysOn: string;
  analytics: string;
  analyticsDescription: string;
  replay: string;
  replayDescription: string;
  /** Shown only when an ad pixel (Meta, Google Ads) is configured; optional in the dataset. */
  advertising?: string;
  advertisingDescription?: string;
  save: string;
  acceptAll: string;
  rejectAll: string;
  choose: string;
  back: string;
  close: string;
}

export interface NotFoundCopy {
  eyebrow: string;
  title: string;
  titleMark?: string;
  body: string;
  primary: LinkRef;
  secondary?: LinkRef;
}

export interface FormServerCopy {
  rateLimited: string;
  unavailable: string;
  deliveryFailed: string;
  invalid: string;
  offline: string;
}

export interface FormCommonCopy {
  allRequired: string;
  requiredUnlessOptional: string;
  chooseOne: string;
  chooseAll: string;
  attentionOne: string;
  /** `{count}` is filled in. */
  attentionMany: string;
  honeypot: string;
  sendAnother: string;
  startAgain: string;
  name: string;
  fullName: string;
  namePlaceholder: string;
  email: string;
  emailPlaceholder: string;
  country: string;
  countryPlaceholder: string;
  /** `id` is the value the form endpoint accepts (`LANDING_COUNTRIES`). */
  countries: LabeledOption[];
  errors: { name: string; fullName: string; email: string; country: string };
  server: FormServerCopy;
}

export interface DemoFormCopy {
  phone: string;
  phonePlaceholder: string;
  academy: string;
  academyPlaceholder: string;
  role: string;
  /** `id` = `DEMO_ROLES` id. */
  roles: LabeledOption[];
  size: string;
  /** `id` = `DEMO_SIZES` id. */
  sizes: LabeledOption[];
  sports: string;
  otherSport: string;
  message: string;
  messagePlaceholder: string;
  messageHint: string;
  consent: string;
  submit: string;
  /** `{plan}` is filled in. */
  planNotice: string;
  /** `{name}`. */
  successTitle: string;
  /** `{email}`, `{academy}`. */
  successBody: string;
  successLink: LinkRef;
  errors: {
    phone: string;
    academy: string;
    role: string;
    size: string;
    sports: string;
    consent: string;
  };
}

export interface BetaFormCopy {
  role: string;
  roles: { id: string; label: string }[];
  platforms: string;
  /** Ids are the values the endpoint accepts: `ios`, `android`, `mac`, `windows` (desktop ones are hidden once their installer is public). */
  platformOptions: { id: string; label: string }[];
  consent: string;
  submit: string;
  /** `{name}`. */
  successTitle: string;
  /** `{email}`, `{picked}`. */
  successBody: string;
  errors: { role: string; platforms: string; consent: string };
}

export interface DpaFormCopy {
  formLabel: string;
  organisation: string;
  organisationPlaceholder: string;
  consent: string;
  submit: string;
  successTitle: string;
  /** `{organisation}`, `{email}`. */
  successBody: string;
  errors: { organisation: string; consent: string };
}

export interface FormsCopy {
  common: FormCommonCopy;
  demo: DemoFormCopy;
  beta: BetaFormCopy;
  dpa: DpaFormCopy;
}

/**
 * The words the interactive product frames speak (labels for assistive technology and one note),
 * `siteSettings.land.frames`; `frameWords` (src/functions/marketing/live-frame-words.function.ts) fills a missing key.
 */
export interface FrameWords {
  /** The label of a console frame's region. */
  console: string;
  /** The label of a phone frame's region. */
  app: string;
  /** What a press on a control that does nothing here answers. */
  hint: string;
  close: string;
  /** "Details: <row>", the name of a row's button. */
  details: string;
  /** The group of options of a segmented control or a row of tabs. */
  options: string;
  /** The row of screen buttons under a phone that has several screens. */
  screens: string;
  /** One screen button: "Screen {n} of {m}". */
  screenN: string;
  /** A screen that scrolls. */
  scroll: string;
  /** The inline form an "Add" button opens: its name, the field, the buttons, the name of an item added empty. */
  addForm: string;
  addName: string;
  addSubmit: string;
  addCancel: string;
  addEmpty: string;
  /** A board card that can be moved: its role description, and what is said as it is lifted, moved, dropped, put back. */
  cardRole: string;
  /** "{name}" is the card's own title. */
  cardLift: string;
  /** "{n}" is the column's place, "{m}" how many columns there are. */
  cardMoved: string;
  cardDrop: string;
  cardBack: string;
  /** The labels of a board card's drawer: its fields, the next step, the activity, and its quiet action. */
  owner: string;
  when: string;
  status: string;
  nextStep: string;
  activity: string;
  openRecord: string;
  /** The keycap of a close that answers Escape (a toast in a picture, on a fine pointer). */
  escKey: string;
}

/** The frame of the public share page `/s/<token>` (`src/functions/share/labels.function.ts` `ShareLabels`). */
export interface ShareCopy {
  /** One word per share kind (`ShareKind` of `@academorix/api`). */
  kind: { card: string; award: string; goal: string; match: string };
  /** Eyebrow of an expired / revoked / unknown link. */
  unavailableEyebrow: string;
  unavailableTitle: string;
  unavailableBody: string;
  /** Under the card: why the name is short and there's no photo. */
  privacyNote: string;
  sharedWith: string;
  learnMore: string;
  getTheApp: string;
  /** `{date}`. */
  achievedOn: string;
  /** Meta description of a share page: `{headline}`. */
  description: string;
}

/** Small labels shared components draw. Grouped by the area that uses them. */
export interface UiLabels {
  common: {
    example: string;
    demoData: string;
    estimate: string;
    later: string;
    planned: string;
    live: string;
    toBePublished: string;
    explore: string;
    atAGlance: string;
    capability: string;
    appScreen: string;
    appScreens: string;
    /** `{screen}`. */
    appScreenPrefix: string;
    guardrails: string;
    /** `{label}`. */
    consoleView: string;
    /** `{label}`. */
    appView: string;
    exampleInsight: string;
    basedOn: string;
    /** Comparison verdicts. */
    yes: string;
    partly: string;
    no: string;
  };
  store: {
    appStoreLine: string;
    appStore: string;
    appStoreLabel: string;
    playLine: string;
    googlePlay: string;
    playLabel: string;
    /** Accessible name while the App Store listing is not linked (the button opens /download). */
    appStoreBetaLabel: string;
    /** Accessible name while the Google Play listing is not linked. */
    playBetaLabel: string;
  };
  pricing: {
    perMonth: string;
    /** `{price}`. */
    fromPerMonth: string;
    pricedWithYou: string;
    letsTalk: string;
    pricedWithAcademy: string;
    billedMonthly: string;
    /** `{year}`, `{saving}`. */
    billedAnnually: string;
    /** `{plan}`. */
    includedIn: string;
    /** `{plan}` — screen-reader suffix of a plan's CTA. */
    planCta: string;
    /** `{billing}`, `{region}`. */
    showing: string;
    monthly: string;
    annual: string;
    billingPeriod: string;
    currency: string;
    saveOneMonth: string;
    /** `{count}`. */
    saveMonths: string;
    yourMonthlyPrice: string;
    estimateSr: string;
    perMonthBilledMonthly: string;
    perMonthBilledYearly: string;
    inputs: string;
    /** `{athletes}`, `{branches}` (= `branchOne` / `branchMany`). */
    athletesBranches: string;
    branchOne: string;
    /** `{count}`. */
    branchMany: string;
    /** `{plan}`. */
    planLine: string;
    /** `{count}` — athletes included in the plan (estimator). */
    athletesIncluded: string;
    /** `{count}`, `{price}` — extra athletes above the plan's allowance (estimator). */
    extraAthletes: string;
    estimatedTotal: string;
    perAthlete: string;
    /** `{price}`. */
    perAthleteValue: string;
    planComparison: string;
    /** `{title}`. */
    comparisonCaption: string;
    feature: string;
    notPricedYet: string;
    /** Plan priced with the academy: the amount, and its billing line. */
    custom: string;
    annualContract: string;
    /** Plan limits (cards and the comparison's limits group). `{count}`. */
    athletesCount: string;
    unlimitedAthletes: string;
    unlimitedBranches: string;
    staffOne: string;
    /** `{count}`. */
    staffMany: string;
    unlimitedStaff: string;
    /** `{price}`. */
    extraAthlete: string;
    noOverage: string;
    overageIncluded: string;
    /** `{fee}`, e.g. "1.5%". */
    paymentFee: string;
    customPaymentFee: string;
    /** `{size}` in GB. */
    storage: string;
    customStorage: string;
    /** Row labels of the comparison's limits group. */
    rowAthletes: string;
    rowBranches: string;
    rowStaff: string;
    rowOverage: string;
    rowPaymentFee: string;
    rowStorage: string;
    /** Limits-group cell values. `{size}` in GB. */
    storageCell: string;
    unlimited: string;
    upgradeInstead: string;
    included: string;
    notIncluded: string;
  };
  sportsGrid: {
    yourSport: string;
    fixture: string;
    where: string;
    group: string;
    progress: string;
    ratingCard: string;
    timeTrials: string;
    beltGrading: string;
    fallbackNote: string;
    /** `{count}`, `{score}`. */
    trackedAttributes: string;
    programmes: {
      team: string;
      aquatic: string;
      individual: string;
      combat: string;
      community: string;
    };
  };
  switcher: {
    chooseSport: string;
    plannedCard: string;
    plannedPreview: string;
    inRegistry: string;
    /** `{sport}`. */
    howRuns: string;
    /** `{event}`, `{venue}`, `{squad}`, `{score}`, `{sport}`. */
    sentence: string;
    /** `{event}`, `{venue}`, `{squad}`, `{score}`. */
    genericSentence: string;
    cardKinds: {
      rating: string;
      lane: string;
      ladder: string;
      statLine: string;
      belt: string;
      level: string;
      pbBoard: string;
    };
  };
  charts: {
    attendanceTitle: string;
    attendanceSubtitle: string;
    /** `{avg}`. */
    heatmapLabel: string;
    lower: string;
    higher: string;
    noSessions: string;
    revenueTitle: string;
    revenueSubtitle: string;
    revenueLabel: string;
    collected: string;
    overdue: string;
    collectedLegend: string;
    overdueLegend: string;
    /** `{value}` — tooltip amount in thousands. */
    thousands: string;
    /** `{day}`, `{week}`, `{value}`. */
    cellTitle: string;
    /** `{day}`. */
    cellEmpty: string;
  };
  timeline: { play: string; pause: string };
  sports: {
    roles: {
      owner: { label: string; plural: string; where: string };
      coach: { label: string; plural: string; where: string };
      parent: { label: string; plural: string; where: string };
      athlete: { label: string; plural: string; where: string };
    };
    /** `{plural}`. */
    forRole: string;
    terms: {
      event: string;
      events: string;
      training: string;
      venue: string;
      score: string;
      mvp: string;
      squad: string;
      position: string;
    };
    genericTerm: string;
    universalProfile: string;
    /** `{sport}`. */
    termCaption: string;
    exampleCaption: string;
    howAssessed: string;
    /** `{version}`. */
    attributeVersion: string;
    /** `{min}`, `{max}`. */
    rated: string;
    /** `{unit}`. */
    timeIn: string;
    seconds: string;
    units: string;
    lowerIsBetter: string;
    /** `{options}`. */
    oneOf: string;
    aList: string;
    number: string;
    /** `{unit}`. */
    numberUnit: string;
    yesNo: string;
    universalCard: string;
    plannedSuffix: string;
    plannedCard: string;
    sharingNote: string;
  };
  safety: {
    /** `{child}`, `{steps}`, `{toast}`. */
    trackerIllustration: string;
    /** `{label}`, `{time}`. */
    stepAt: string;
    /** `{child}`, `{stages}`, `{by}`, `{time}`, `{method}`. */
    pickupIllustration: string;
    /** `{child}`. */
    collected: string;
    /** `{stores}`. */
    residencyDiagram: string;
    customersRegion: string;
    noPersonalData: string;
    livePickup: string;
    /** `{by}`, `{time}`. */
    pickedUpBy: string;
    opaqueIds: string;
    productAnalytics: string;
    subProcessors: string;
    securityContact: string;
  };
  nav: {
    personas: { owner: string; coach: string; parent: string; athlete: string };
    liveCard: string;
    plannedCard: string;
    /** The Solutions menu preview's link to the hovered item's page. */
    learnMore: string;
  };
  /** The resource library: hub lists and article pages. */
  library: {
    /** `{hub}`. */
    backTo: string;
    /** `{date}`. */
    publishedOn: string;
    /** `{date}`. */
    updatedOn: string;
    /** `{minutes}`. */
    readingTime: string;
    /** `{author}`. */
    byAuthor: string;
    read: string;
    kinds: { blog: string; guide: string };
    download: string;
    noFileYet: string;
    format: string;
    upcoming: string;
    recorded: string;
    dateTbc: string;
    register: string;
    watch: string;
    /** Shown on a webinar with no registration link yet. */
    notify: LinkRef;
    /** `{minutes}`. */
    duration: string;
    hosts: string;
    changeTypes: { new: string; improved: string; fixed: string };
    /** `{version}`. */
    version: string;
    helpCategories: {
      gettingStarted: string;
      staff: string;
      payments: string;
      guardianApp: string;
      safety: string;
    };
    illustrative: string;
    results: string;
    /** `{hub}`. */
    moreIn: string;
    /** Screen-reader suffix on links that open another site. */
    opensInNewTab: string;
  };
  /**
   * The connecting words of `/about/facts` and `/llms.txt` (`src/functions/marketing/facts-labels.function.ts` answers
   * until the dataset has them).
   */
  facts?: FactsLabels;
  /** The frame of the public share page `/s/<token>` (`src/functions/share/labels.function.ts` answers until then). */
  share?: ShareCopy;
}

/** Singleton `siteSettings`: site-wide copy and metadata defaults, one per language. */
/**
 * Copy of the 2026-11 redesign's shell and kit: status chips, "who it is for" chips, the theme
 * switch, the header's language picker and the phone menu.
 */
export interface LandCopy {
  /** Status chips. A chip is always an icon and one of these words. */
  status: {
    coming: string;
    beta: string;
    /** "Beta · by invitation". */
    invitation: string;
    module: string;
    sample: string;
    new: string;
    /**
     * "In review": handed to a store, waiting for its review (the Android app). Optional until the
     * dataset is re-imported: `inReviewWord` (src/functions/marketing/status-words.function.ts) answers without it.
     */
    review?: string;
  };
  /** Plural names of the people a part of the platform is for ("Owners", "Front desk"). */
  roles: Record<RoleKey, string>;
  theme: { label: string; light: string; dark: string; system: string };
  /** Footer and menus: the line beside the hosting country's flag (Qatar). */
  dataResidency: string;
  /** Accessible name of the flag beside `dataResidency`. */
  hostingFlag: string;
  /** Phone menu: the bar's account link group and the close action's context. */
  menu: {
    /** Accessible name of a menu group's panel: `{menu}` is the menu's title. */
    panel: string;
    /** Label of the clip length on a module card, `{seconds}` is filled in. */
    clipLength: string;
  };
  /** The phone's sticky bar. */
  sticky: { label: string };
  /**
   * The phone's "More" fold on a band of words beside a picture (ACA-2364). Optional: a settings
   * document without it reads the product bar's `more` and `close`.
   */
  fold?: { more: string; less: string };
  /** The product bar under the header (board LandProductBar; PAGE-TYPES section 3). */
  pbar: {
    /** The first topic, the top of the page. */
    overview: string;
    /** The Help Centre link at the end of the topics. */
    help: string;
    /** Accessible name of the Help link: `{name}` is the page's name. */
    helpLabel: string;
    /** The menu that holds the topics that do not fit. */
    more: string;
    /** Accessible name of the page-name button: `{name}`, `{group}`. */
    switchLabel: string;
    /** Accessible name of the bar: `{name}` is the page's name. */
    label: string;
    /** Close button of the phone sheet. */
    close: string;
  };
  /** The previous / next cards that end a page (LandModuleTemplate, the kit's prevnext). */
  next: {
    /** `{group}` is the sibling group, e.g. "Money and growth". */
    heading: string;
    previous: string;
    next: string;
  };
  /** Academorix Oversight's lockup (LandOversightIdentity). */
  oversight: {
    /** The product word set beside the Academorix wordmark. */
    word: string;
    /** The lockup's accessible name. */
    label: string;
  };
  /**
   * The "by Academorix" product family's lockups (kit/family.tsx): each lockup's accessible name,
   * "Pay by Academorix". The product words stay Latin in every language; only "by" is translated.
   */
  family: {
    pay: string;
    studio: string;
    sites: string;
    oversight: string;
    shop: string;
    showcase: string;
    planner: string;
    community: string;
    desk: string;
    video: string;
    /** The signature alone: "by Academorix". */
    signature: string;
  };
  /** The mega footer (LandFooterMega). */
  footer: {
    /** What Academorix is, under the wordmark. */
    tagline: string;
    /** The same, shorter, for phones. */
    short: string;
  };
  /** Accessible note on a link that leaves for another site: `{host}` is filled in. */
  opens: string;
  /**
   * The words the interactive product frames speak (labels for assistive technology and the example
   * note). Optional, key by key: `frameWords` (src/functions/marketing/live-frame-words.function.ts) answers for a
   * missing key in English, Arabic and Russian.
   */
  frames?: Partial<FrameWords>;
}

/**
 * The site assistant "Ask Academorix AI" (board LandHelpChat; components/land/help-chat): the
 * launcher at the bottom end corner of every page and its panel. Answers come from
 * `/api/help` (backend flag `ai.publicHelp`); the words around them live here.
 */
export interface HelpChatCopy {
  /** The launcher's words. */
  open: string;
  /** Accessible name of the launcher while the panel's code loads. */
  opening: string;
  /** The panel's heading. */
  title: string;
  /** Accessible name of the close button. */
  close: string;
  /** Under the heading before the first question. */
  intro: string;
  /** The label over the suggested questions. */
  try: string;
  /** Questions to start with; a press asks it. */
  suggestions: string[];
  /** The field's label. */
  label: string;
  placeholder: string;
  /** Placeholder once a question has been answered. */
  followUp: string;
  /** The send button. */
  send: string;
  /** Screen-reader prefix of the visitor's own question in the conversation. */
  youAsked: string;
  /** While the answer is written. */
  thinking: string;
  /** Who wrote an answer: the model, from the public pages (the answer's source line). */
  aiLabel: string;
  /** Who wrote an answer: the site itself, no AI (health, injuries, safeguarding). */
  localLabel: string;
  /** Under a model's answer on an Arabic or Russian page: the source pages are English. */
  englishSource: string;
  /** The request failed (network, or the backend unavailable). */
  error: string;
  /** Over the per-visitor hourly limit. */
  limited: string;
  /** The field's placeholder while over the limit. */
  limitedPlaceholder: string;
  /** The assistant was switched off while the panel was open. */
  off: string;
  /** The field's placeholder while switched off. */
  offPlaceholder: string;
  /** The way to a person, beside the limit and switched-off notices. */
  contact: LinkRef;
  /** Small print under the field. */
  note: string;
  /**
   * The notice line above the field, shown before the first question and named as the panel's
   * description (ACA-3153, owner decision 2 Dec 2026: lawful basis legitimate interest). Always the
   * repository's words, never the dataset's (`withHelpChatNotice`); a hosting claim, so a language
   * with no native review recorded shows the English (`LANDING_LEGAL_TEXTS.hostingClaims`).
   */
  notice: string;
}

/**
 * The states of the 2026-11 design (boards LandErrorPages, LandConsent, LandAnnouncementStates,
 * LandPreviewBanner; components/land/states). Optional while the dataset has not been re-seeded:
 * without it the earlier 404, error page and consent card still draw from `notFound` and `consent`.
 */
export interface StatesCopy {
  /** The 404 page. The sentence under the actions is `tellBefore`, a link `tellLink`, then `tellAfter`. */
  notFound: {
    eyebrow: string;
    title: string;
    /** The word of the title painted on the lime marker; a substring of `title`. */
    titleMark: string;
    body: string;
    home: string;
    tellBefore: string;
    tellLink: string;
    tellAfter: string;
    /** Where "tell us which one" goes. */
    tellHref: string;
  };
  /** The 500 page and the route error boundary. */
  serverError: {
    eyebrow: string;
    title: string;
    titleMark: string;
    body: string;
    /** The word before the quotable reference ("Reference"). */
    home: string;
    reference: string;
    writeBefore: string;
    writeLink: string;
    writeAfter: string;
    writeHref: string;
    /** The retry button of the boundary ("Try again"). */
    retry: string;
  };
  /** Search field shared by both pages. */
  search: {
    label: string;
    placeholder: string;
    submit: string;
    /** Where the search goes (the guides hub, which holds every guide and template). */
    href: string;
    /** The shortcut hint printed in the field (one key). */
    key: string;
  };
  /** One section failed to load: the page stays, one card offers a retry. */
  couldNotLoad: {
    /** The eyebrow and title shown over the card on the Resources hub. */
    eyebrow: string;
    title: string;
    titleMark: string;
    cardTitle: string;
    cardBody: string;
    retry: string;
    home: string;
  };
  /** A page published in English whose translation is still a draft (a visitor's view). */
  draftTranslation: {
    title: string;
    titleMark: string;
    body: string;
    readEnglish: string;
    home: string;
    /** The two document cards: the language code is the locale's own; these are their status words. */
    englishStatus: string;
    translationStatus: string;
    /** Where "back to home" goes. */
    homeHref: string;
  };
  /** The editor's bar above the header while a draft is previewed. */
  preview: {
    region: string;
    chip: string;
    /** "Previewing as {name}, {role}"; `{name}` and `{role}` are filled when the editor is known. */
    who: string;
    /** The same line when the editor is not known. */
    whoUnknown: string;
    role: string;
    leave: string;
  };
  /** The cookie banner, its preferences sheet and the "saved" confirmation. */
  consent: {
    region: string;
    title: string;
    /** The sentence with advertising offered, and without it. */
    body: string;
    bodyNoAds: string;
    readThe: string;
    policyLink: string;
    essentialOn: string;
    analyticsOn: string;
    analyticsOff: string;
    advertisingOn: string;
    advertisingOff: string;
    onlyNeeded: string;
    allowAll: string;
    choose: string;
    save: string;
    sheetTitle: string;
    sheetBody: string;
    close: string;
    essential: string;
    essentialBody: string;
    alwaysOn: string;
    analytics: string;
    analyticsBody: string;
    advertising: string;
    advertisingBody: string;
    on: string;
    off: string;
    savedTitle: string;
    savedBody: string;
    savedClose: string;
  };
}

/**
 * The words of a page that hands a link over to the app (`/join/[token]`, `/pay/[token]` in the
 * app, `/documents/sign/[id]`, `/auth/magic`).
 */
export interface OpenInAppCopy {
  eyebrow: string;
  title: string;
  body: string;
  open: string;
  /** In the button while the app opens. */
  opening: string;
  /** One sentence if the app did not take over. */
  stillHere: string;
  /** The link has no usable token (cut off in a mail client). */
  missing: string;
}

/** The card form of the web payment page (`src/components/pay/pay-form.tsx` `PayFormLabels`). */
export interface PayFormCopy {
  /** `{amount}`. */
  pay: string;
  loading: string;
  cardLabel: string;
  notSetUpTitle: string;
  notSetUpBody: string;
  failed: string;
  confirmUnknown: string;
  loadFailedTitle: string;
  loadFailedBody: string;
  retry: string;
  secure: string;
}

/** The web payment page `/pay/[token]` (`src/components/pay/pay-route.tsx`). */
export interface PayPageCopy {
  eyebrow: string;
  title: string;
  metaBody: string;
  invoice: string;
  amountDue: string;
  dueOn: string;
  afterPaying: string;
  goneTitle: string;
  goneBody: string;
  paidTitle: string;
  paidBody: string;
  processingTitle: string;
  processingBody: string;
  errorTitle: string;
  errorBody: string;
  back: string;
  form: PayFormCopy;
}

/**
 * The link pages outside the marketing pages: join, pay, sign and the sign-in link. Each group is
 * optional: the page's own table answers in English, Arabic and Russian until the dataset has it.
 */
export interface FlowsCopy {
  /** The open-in-app pages by kind (`src/components/join/join-route.tsx`). */
  openInApp?: { join: OpenInAppCopy; pay: OpenInAppCopy; sign: OpenInAppCopy };
  /** The join page's note when the link carries a friend's referral code. */
  referral?: { title: string; body: string; code: string };
  /** The sign-in link page `/auth/magic` (`src/components/auth/magic-link-route.tsx`). */
  magic?: OpenInAppCopy;
  pay?: PayPageCopy;
}

export interface SiteSettingsDoc {
  _type: "siteSettings";
  _id: string;
  siteName: string;
  /** Default meta description. */
  description: string;
  /** Default share image. */
  ogImage?: SanityImageRef;
  seoDefaults: SeoDefaults;
  contact: ContactDetails;
  /** The registered company. Optional until the dataset is re-seeded: `legalEntityOf` falls back to code. */
  legalEntity?: LegalEntityCopy;
  social?: SocialLink[];
  footer: FooterCopy;
  chrome: ChromeCopy;
  preferences: PreferencesCopy;
  notices: NoticesCopy;
  consent: ConsentCopy;
  notFound: NotFoundCopy;
  forms: FormsCopy;
  labels: UiLabels;
  /** Copy of the 2026-11 redesign's shell and kit. */
  land: LandCopy;
  /** The 2026-11 states: error pages, consent, preview and draft notices. Optional until the dataset is re-seeded. */
  states?: StatesCopy;
  /**
   * The site assistant's words (board LandHelpChat). Optional while the dataset has not been
   * re-seeded: without it the assistant does not show.
   */
  helpChat?: HelpChatCopy;
  /** The link pages (join, pay, sign, sign-in link). Optional: each page's own table answers until then. */
  flows?: FlowsCopy;
  /**
   * Show the Careers page. While false (the default), Careers is left out of the menus, the
   * footer and the sitemap, and `/careers` redirects (307) to `/about`.
   */
  careersVisible: boolean;
}
