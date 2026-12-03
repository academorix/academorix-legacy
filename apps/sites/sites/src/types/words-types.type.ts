import type {
  SiteCadence,
  SiteFormFieldError,
  SiteLocale,
  SiteNewsTopicWord,
} from "@academorix/domain";

import type { EmbedWidget } from "@/src/functions/embed.function";

/** A counted word: one text per plural form of the language (`org.title.other`, `content.coachCount.few` …). */
type Plural = Partial<Record<Intl.LDMLPluralRule, string>> & { other: string };

/*
 * The shapes of the words a site says (content control, 15 Nov 2026). The words themselves are
 * not in this app: the platform's word catalogue serves them in the site data, each phrase under a
 * key like `content.filters` or `forms.regTitle` (list entries are `kinds.faq.0.q`, counted words
 * `org.title.other`), and `src/functions/words.function.ts` builds these shapes from them. This file holds the types only.
 */

// the frame's older labels (header, footer, events, not found)
export interface FrameLabels {
  skip: string;
  headerNav: string;
  footerNav: string;
  languages: string;
  email: string;
  phone: string;
  address: string;
  home: string;
  social: string;
  eventSession: string;
  eventCamp: string;
  eventTrial: string;
  eventWhen: string;
  eventWhere: string;
  eventPrice: string;
  eventFree: string;
  eventBook: string;
  eventCancelled: string;
  eventsNone: string;
  poweredBy: string;
  notFoundTitle: string;
  notFoundBody: string;
  notFoundHome: string;
}

// the redesigned frame's labels
export interface V2Labels {
  menu: string;
  ages: string;
  agesUpTo: string;
  cadence: Record<SiteCadence, string>;
  availability: { open: string; few: string; full: string };
  bookable: string;
  unavailable: string;
  group: string;
  rest: string;
  /** The schedule when no chosen group has a weekly time. */
  scheduleNone: string;
  noTrials: string;
  directions: string;
  /** Said (visually hidden) after a link that opens a new tab. */
  newTab: string;
  /** The list of sports a branch offers (names from the sport registry). */
  sports: string;
  visit: string;
  contact: string;
  follow: string;
  links: string;
  scheduleCaption: string;
  /** The site's search page, `/search` (ACA-2482; components/site/generated/search.tsx). */
  search: {
    /** The page's title: the heading, the tab and the trail. */
    title: string;
    /** The line under the title (`{academy}`). */
    lead: string;
    /** The search field's label. */
    label: string;
    placeholder: string;
    submit: string;
    /** The results list's accessible name. */
    results: string;
    /** How many pages matched (`{count}`, `{query}`). */
    count: Plural;
    /** Nothing matched (`{query}`), then what to try. */
    none: string;
    noneBody: string;
    /** The way home from an empty result. */
    home: string;
    /** A query of one letter. */
    short: string;
    /** The search did not answer (an outage). */
    failed: string;
  };
}

// the frame (header, phone menu, footer, sticky bar)
export interface FrameStrings {
  homeOf: string;
  /** The phone menu's close button (its accessible name is `closeMenu`). */
  close: string;
  closeMenu: string;
  explore: string;
  getInTouch: string;
  policies: string;
  /** "© {year} {name}" */
  copyright: string;
  poweredBy: string;
  /** The phone menu's group headings. */
  pages: string;
  language: string;
  /** The branch switcher (two or more branches): its end words and its accessible name. */
  changeBranch: string;
  branchIs: string;
  /** The phone's sticky booking bar (canvas SiteHomePhone): the first line, then the next date. */
  stickyTitle: string;
  /** The landmark names: "Announcement" (the bar above the header) and "Book a trial" (the phone's sticky bar). */
  announcementLabel: string;
  stickyLabel: string;
  /** "Next: {date}, {time}" */
  stickyNext: string;
  /** "{price} for the trial", beside a priced trial's bar (never said for a free trial). */
  stickyPrice: string;
  /** The visitor's light / dark control (canvas SiteThemeSwitch): its name, then its three choices. */
  themeAppearance: string;
  themeSystem: string;
  themeLight: string;
  themeDark: string;
  /** The holding page of a site that is not live (site visibility, src/components/site/holding.tsx). */
  holding: HoldingStrings;
}

/**
 * The holding page (Website → Visibility): coming soon with "Notify me when we open", the password
 * form of a password-mode site, and the short maintenance page. `{name}` is the academy's name,
 * `{time}` the end of a maintenance window in the visited language and the academy's zone.
 */
export interface HoldingStrings {
  comingTitle: string;
  comingBody: string;
  notifyTitle: string;
  notifyBody: string;
  notifyDone: string;
  /** The way to the form on a page that can't draw it (the security check's own page). */
  notifyStart: string;
  contactTitle: string;
  passwordTitle: string;
  passwordBody: string;
  passwordLabel: string;
  passwordOpen: string;
  passwordWrong: string;
  passwordWait: string;
  passwordOff: string;
  maintenanceTitle: string;
  maintenanceBody: string;
  maintenanceUntil: string;
}

// programmes, schedule, coaches, branches, gallery, filters
export interface ContentStrings {
  /** Eyebrows over the sections (canvas SiteGallery, SiteCoaches, SiteHome, SiteAbout). */
  galleryEyebrow: string;
  coachesEyebrow: string;
  familiesEyebrow: string;
  sportsEyebrow: string;
  /** The sport tiles' heading on the home page. */
  chooseSport: string;
  /** The gallery's consent line under its head. */
  galleryNote: string;
  /** "24 photos", "1 photo", by plural form. */
  photos: Plural;
  photo: string;
  /** A tile in the gallery: "Open photo 3: <alt>". */
  openPhoto: string;
  /** The lightbox: "Photo 8 of 24" and its controls. */
  photoOf: string;
  close: string;
  previous: string;
  next: string;
  /** Paging the gallery: "Showing 1 to 12 of 24", "Next 12 photos", "Previous photos". */
  showing: string;
  nextPhotos: string;
  previousPhotos: string;
  /** The band after the gallery. */
  takedownTitle: string;
  takedownBody: string;
  contactUs: string;
  privacy: string;
  /** The reviews' permission line. */
  reviewsNote: string;
  /** The coaches' count and their verified photo mark. */
  coachCount: Plural;
  verifiedPhoto: string;
  /**
   * The verification marks the server sent (board VerifiedMarksPublic): the academy's chip, the day
   * it was checked ("Checked {date}"), the chip on a coach's card, and the panel that says what the
   * academy mark covers with the link to how academies are verified.
   */
  verifiedAcademy: string;
  verifiedAcademyAria: string;
  checkedOn: string;
  verifiedCoach: string;
  verifiedAcademyWhat: string;
  verifiedLast: string;
  /** The small heading of the chip's popover in the header, the menu and the footer. */
  verifiedMeans: string;
  verifiedHow: string;
  verifiedPanel: string;
  /** A coach's official photo and drawn character, named for screen readers. */
  photoOfName: string;
  drawnCharacter: string;
  /** Filters. */
  branch: string;
  allBranches: string;
  filters: string;
  clearFilters: string;
  /** "No tennis at Al Ain Football Centre", "No tennis", "Nothing at Al Ain". */
  noSportAt: string;
  noSport: string;
  nothingAt: string;
  /** What the "no match" state suggests: "Tennis runs at Downtown Sports Park." */
  runsAt: string;
  /** "Tennis runs at Downtown Sports Park on Tuesday and Thursday." */
  runsAtOn: string;
  /** "9 programmes in 4 sports", "1 programme", "3 programmes". */
  programmesIn: string;
  programmes: Plural;
  programmeOne: string;
  sportsCount: Plural;
  /** A sport tile's line: "Ages 4 to 12 · 2 branches". */
  branchesCount: Plural;
  /** "Week of Saturday 14 November · 19 sessions". */
  weekOf: string;
  sessions: Plural;
  sessionOne: string;
  /** The generated programme page. */
  bookTrial: string;
  nextTrials: string;
  nextTrialsNote: string;
  where: string;
  when: string;
  /** The waiting list wording of a full group. */
  fullNote: string;
  /** A full group with a waiting list (the academy's register link takes the request). */
  fullWaitNote: string;
  joinWaitlist: string;
  /** "Coach {name}": a team's coach on its card, when they said yes. */
  coachLine: string;
  /** The same group at another branch: "Same group at Al Ain". */
  sameGroupAt: string;
  /** A group taken off the website (canvas SiteGenStates). */
  removedTitle: string;
  removedBody: string;
  seeAllProgrammes: string;
  /** The programme page's bands (canvas SiteProgrammeP1, P2). */
  groupCoaches: string;
  timetableEyebrow: string;
  trainingTimes: string;
  timesCaption: string;
  day: string;
  time: string;
  timeRange: string;
  feesEyebrow: string;
  whatItCosts: string;
  cadenceTitle: { monthly: string; termly: string; annual: string };
  reviewsEyebrow: string;
  familiesSay: string;
  quotesNote: string;
  ctaTitle: string;
  /** The CTA band's line on a generated page. */
  ctaBody: string;
  /** A branches list with no place on the map yet (canvas SiteGenStates). */
  mapLater: string;
  /** A coach card's qualifications list (its accessible name). */
  qualifications: string;
  /** The generated branch page (canvas SiteBranch P1 and P2). */
  sportsForAges: string;
  sportsOnly: string;
  daysSpan: string;
  fromFee: string;
  nextTrial: string;
  trialAt: string;
  bookHere: string;
  branchGroups: string;
  weeklyTimes: string;
  weekStartsOn: string;
  sessionsLast: string;
  sessionsLastOne: string;
  group: string;
  weeklyAt: string;
  trialsEyebrow: string;
  trialsHere: string;
  contactEyebrow: string;
  visitOrCall: string;
  aboutBranch: string;
  programmesEyebrow: string;
}

// the section kinds (blocks, app) and the app page
export interface KindsStrings {
  // video
  video: string;
  /** "Play {title} on {service}" (the new-tab words follow). */
  playOn: string;
  /** "Plays on {service}, in a new tab. Nothing loads from {service} until you press it." */
  playsOn: string;
  // social
  /** "Social" */
  socialEyebrow: string;
  /** "{title}, a post on {service}": the card's accessible name (the new-tab mark follows). */
  postAria: string;
  /** "Opens on {service}, in a new tab. Nothing loads from {service} until you press it." */
  opensOn: string;
  /** "This post is no longer available on {service}. We kept the title below." (the server says it is gone) */
  postGone: string;
  // download
  download: string;
  downloadPdf: string;
  /** "Download {title}, {size}": the card's accessible name, `size` already "PDF · 412 KB". */
  downloadAria: string;
  /** "PDF · {size}" */
  pdfSize: string;
  kb: string;
  mb: string;
  // map
  findUs: string;
  openInMaps: string;
  opensMaps: string;
  // open day
  /** The eyebrow and the strip's name: "Open day". */
  openDay: string;
  /** "{start} to {end} Dubai time", and the forms with only a start or only an end. */
  openDayHours: string;
  openDayFrom: string;
  openDayUntil: string;
  // partners
  partners: string;
  accreditations: string;
  accreditedBy: string;
  partnersHead: string;
  // forms placed as a section
  /** The trial form on a page that is not the trial page: its button. */
  trialStart: string;
  registerStart: string;
  askStart: string;
  /** The eyebrow over a form section's title, by the form it places. */
  formTag: { enquiry: string; register: string; trial: string };
  /** "The form opens on its own page." */
  formElsewhere: string;
  /** Forms are off or could not be loaded. */
  formOff: string;
  // the app
  /** "The {app} app" */
  appEyebrowOwn: string;
  appEyebrow: string;
  /** "Get the {app} app" */
  getOwn: string;
  /** "Get the Academorix app, then find {academy}" */
  getShared: string;
  /** "Your family's week at {academy}, on your phone. Free for families." */
  leadOwn: string;
  /** "{academy} uses the Academorix app for families. …" */
  leadShared: string;
  freeForFamilies: string;
  /** "{academy}'s app · free for families" */
  ownAppOf: string;
  stepsShared: [string, string, string];
  /** "In the app: your week, replies, paying, …" */
  inTheAppLine: string;
  feats: { title: string; body: string }[];
  inviteOwn: string;
  inviteShared: string;
  invitePrefix: string;
  computer: string;
  scanToGet: string;
  scanRightStore: string;
  scan: string;
  /** "QR code for the {app} app" */
  qrFor: string;
  qrOpens: string;
  appStoreSmall: string;
  playSmall: string;
  /** "Download {app} on the App Store" */
  appStoreLabel: string;
  playLabel: string;
  /** "{app} app icon" */
  appIcon: string;
  // the app page (/app)
  pageTitle: string;
  /** "Your week at {academy}, on your phone" */
  pageH1Own: string;
  pageLeadOwn: string;
  scanOpensStore: string;
  inTheApp: string;
  whatFamiliesDo: string;
  invites: string;
  inviteH: string;
  inviteLead: string;
  /** "Tap Join {academy}. It opens the app, or the store first if you don't have it yet." */
  inviteSteps: [string, string, string];
  inviteNote: string;
  questions: string;
  faq: { q: string; a: string; aShared?: string }[];
  // the banner on phones
  getTheApp: string;
  closeBanner: string;
  get: string;
  /** "{academy}'s app · Free on Google Play" */
  bannerOwn: string;
  /** "Get the {app} app on Google Play" */
  bannerOwnLabel: string;
  /** "Get the Academorix app, open at {academy}" */
  bannerSharedLabel: string;
  // the footer line
  footLine: string;
  // the done pages
  nextStep: string;
  doneTrialOwn: string;
  doneTrialShared: string;
  doneRegOwn: string;
  doneRegShared: string;
  /** "Sign in with {to}, the email you gave us." */
  signInTrialEmail: string;
  signInTrialSms: string;
  signInRegEmail: string;
  signInRegSms: string;
  /** The family app on a phone (the own app's section): words on its screen. */
  phone: {
    /** "The {app} app on a phone: this week for Zayd and Aisha, …" */
    label: string;
    week: string;
    c1Sub: string;
    c1Day: string;
    coming: string;
    cantCome: string;
    c2Sub: string;
    c2Title: string;
    pay: string;
    c3Sub: string;
    c3Title: string;
    c3Due: string;
    c4Sub: string;
    c4Title: string;
    tabs: [string, string, string, string, string];
  };
  // the trial's coach
  /** "Your coach: {name}" */
  yourCoach: string;
  verifiedPhoto: string;
  /** "Photo of {name}" */
  photoOf: string;
}

// the booking, registration and question forms
export interface FormsStrings {
  stepOf: string;
  stepWhat: string;
  stepWhen: string;
  stepDetails: string;
  stepConfirm: string;

  trialTitle: string;
  trialLead: string;
  sport: string;
  childAgeQ: string;
  ageOnDay: string;
  branch: string;
  onlyWithDates: string;
  questions: string;
  continue: string;
  back: string;
  change: string;
  agesRange: string;
  agesFrom: string;
  agesTo: string;
  /** "Ages {ages}" in the picked line. */
  agesLine: string;

  pickDate: string;
  pickAnother: string;
  trialsFor: string;
  trialsAll: string;
  placesOpen: string;
  full: string;
  noDate: string;
  noDateMeta: string;
  noDateYet: string;
  freeNote: string;
  freeNotePrice: string;

  details: string;
  leaveDetails: string;
  noDates: string;
  guardianName: string;
  /** "The trial costs {price}.", under the Book a trial heading when the academy charges for it. */
  trialPriceLine: string;
  /** The form section's enquiry (board EditorSectionForm). */
  programme: string;
  programmeAny: string;
  contactBoth: string;
  sectionNote: string;
  sendRequest: string;
  yourName: string;
  namePh: string;
  email: string;
  emailPh: string;
  phone: string;
  phonePh: string;
  optional: string;
  contactHint: string;
  childFirst: string;
  firstNamePh: string;
  childAge: string;
  chooseAge: string;
  sendBy: string;
  bySms: string;
  byEmail: string;
  message: string;
  messagePh: string;
  messagePhNoDate: string;
  chars: string;
  formNote: string;
  formNoteSelf: string;
  regFormNote: string;
  regFormNoteSelf: string;
  privacy: string;
  sendCode: string;
  filledTyping: string;
  startedConfirming: string;
  stale: string;
  unavailable: string;
  formOff: string;
  errors: Record<SiteFormFieldError, string>;
  smsNeedsPhone: string;
  emailNeedsEmail: string;

  checkPhone: string;
  checkEmail: string;
  sentSms: string;
  sentEmail: string;
  sentShort: string;
  regSent: string;
  code: string;
  codeLabel: string;
  codeWorks: string;
  sendAgainIn: string;
  sendAgain: string;
  toEmail: string;
  toSms: string;
  confirmNote: string;
  confirmNoteAuto: string;
  regConfirmNote: string;
  changeDetails: string;
  changeForm: string;
  confirmSend: string;
  confirmRequest: string;
  codeWrong: string;
  codeWrongOne: string;
  codeExpired: string;
  askNew: string;
  sendNew: string;
  everyMinute: string;
  newIn: string;
  pausedTitle: string;
  pausedNotice: string;
  pausedBody: string;
  call: string;
  callUs: string;
  expiredTitle: string;
  expiredBody: string;
  bookAgain: string;
  registerAgain: string;
  programmes: string;
  rateTitle: string;
  rateNotice: string;
  rateNoticeNoPhone: string;
  rateBody: string;
  goneTitle: string;
  goneBody: string;
  goneHint: string;

  doneTitle: string;
  copiesBoth: string;
  copySms: string;
  copyEmail: string;
  next: string;
  next1: string;
  next2: string;
  next3: string;
  yourRequest: string;
  group: string;
  date: string;
  price: string;
  freeTrial: string;
  reference: string;
  directions: string;
  directionsTo: string;
  opensNew: string;
  home: string;
  changedMind: string;
  changedMindNoPhone: string;
  bookedTitle: string;
  bookedSent: string;
  bookedBring: string;
  addCalendar: string;
  waitsTitle: string;
  waitsNotice: string;
  waitsBody: string;
  /** "Or pick an open date now:" after waitsBody. */
  orPickOpen: string;
  /** "Book Wednesday instead": {day} is the weekday. */
  bookInstead: string;
  keepRequest: string;
  dupTitle: string;
  dupToday: string;
  dupOn: string;
  bookDifferent: string;

  checking: string;
  quietCheck: string;
  confirmPerson: string;
  oneTap: string;
  checked: string;
  byCloudflare: string;
  checkFailed: string;
  checkFailedNoPhone: string;
  tryAgain: string;

  regTitle: string;
  regEyebrow: string;
  regLead: string;
  breadcrumb: string;
  whoFor: string;
  myChild: string;
  myChildMeta: string;
  myself: string;
  myselfMeta: string;
  aboutYou: string;
  aboutChild: string;
  firstName: string;
  birthYear: string;
  chooseYear: string;
  allSports: string;
  allBranches: string;
  questionsH: string;
  yes: string;
  no: string;
  choose: string;
  beforeSend: string;
  guardianTick: string;
  readTerms: string;
  terms: string;
  refunds: string;
  and: string;
  priceNote: string;
  waitNote: string;
  fullNotice: string;
  joinWaiting: string;
  regNext1: string;
  regNext2: string;
  regNext2Any: string;
  regNext3: string;
  fee: string;
  feeFrom: string;
  trialDates: string;
  ageShort: string;

  askTitle: string;
  emailOrMobile: string;
  yourQuestion: string;
  sendQuestion: string;
  eqDoneTitle: string;
  eqDoneBody: string;
  askAnother: string;
  regWidgetTitle: string;
  joining: string;
}

// text, events, contact, numbers, authored links
export interface SectionStrings {
  /**
   * The quiet line when some of a page's words are not in the visited language yet, keyed by the
   * language they fall back to (SiteStates, "Untranslated text").
   */
  fallback: Record<SiteLocale, string>;
  /** The numbers band's accessible name. */
  numbers: string;
  /** The link from the questions to the page with the academy's contact details. */
  contactUs: string;
  /** A long text page's side contents list. */
  onThisPage: string;
  /** A policy page's line under its title: "Version {version}, published {date}". */
  policyVersion: string;
  /** The card under that list. */
  aQuestion: string;
  writeToUs: string;
  /** Contact cards. */
  call: string;
  email: string;
  visit: string;
  follow: string;
  /** "Get directions to {place}" (the link also says it opens a new tab). */
  directionsTo: string;
  /** An action that names what it is for: "Book a place, Winter camp". */
  actionFor: string;
  /** Events. The end of a multi-day date block: "to 24". */
  until: string;
  /** "{time} each day" under a multi-day event's dates. */
  eachDay: string;
  /** "4 days", by plural category. */
  days: Partial<Record<Intl.LDMLPluralRule, string>> & { other: string };
  cancelledNote: string;
}

// news
export interface NewsStrings {
  eyebrow: string;
  /** The /news page's head when the academy wrote none: "News from the academy". */
  title: string;
  /** "Camps, results and changes to times, from {academy}." */
  lead: string;
  filterLabel: string;
  topic: string;
  allNews: string;
  /** "18 posts", "1 post". */
  posts: Plural;
  post: string;
  readPost: string;
  latestEyebrow: string;
  moreNews: string;
  loadMore: string;
  /** "3 min read". */
  readMinutes: Plural;
  photoOf: string;
  verifiedPhoto: string;
  drawnCharacter: string;
  crumbs: string;
  home: string;
  share: string;
  copyLink: string;
  copied: string;
  email: string;
  keepReadingEyebrow: string;
  keepReading: string;
  emptyTitle: string;
  emptyBody: string;
  emptyLink: string;
  /** A topic filter with no post. */
  noMatch: string;
  /** The Home section's way to every post. */
  seeAll: string;
  /** The brand band under the /news list: "Ready for a first session?" */
  ctaTitle: string;
  ctaBody: string;
  bookTrial: string;
  /** "Read the post: {title}" for a card's accessible name where the title is not in the link. */
  topics: Record<SiteNewsTopicWord, string>;
}

// the organisation hub and the map with consent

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

// results
export interface ResultsStrings {
  eyebrow: string;
  /** The compact list's eyebrow (a results section that is not the page's first). */
  compactEyebrow: string;
  /** The page's heading when the academy wrote none. */
  title: string;
  /** "League matches for {count} of our teams. Team names and scores only: we never name players." */
  lead: string;
  /** The same with one team. */
  leadOne: string;
  breadcrumb: string;
  home: string;
  team: string;
  allTeams: string;
  /** "4 teams", by plural form. */
  teams: Plural;
  teamOne: string;
  nextFixtures: string;
  recentResults: string;
  /** "The last five matches. Older results stay in each team's season below." */
  recentLead: string;
  /** The heading of one team's played matches (a team chosen in the filter). */
  seasonSoFar: string;
  /** "{home} v {away}" */
  versus: string;
  /** "{competition}, round {round}" */
  round: string;
  /** "Home at {venue}" */
  homeAt: string;
  awayAt: string;
  home1: string;
  away1: string;
  /** "Kick-off 09:00" */
  kickOff: string;
  directions: string;
  /** "to {place}" (screen readers, after "Directions") */
  directionsTo: string;
  /** "{a} {x}, {b} {y}" */
  scoreLabel: string;
  state: { next: string; played: string; postponed: string };
  outcome: { won: string; drew: string; lost: string };
  hiddenUnderNine: string;
  hiddenTeam: string;
  scoresHidden: string;
  /** "Season {season}" */
  season: string;
  ourTeams: string;
  /** "Played {played} · won {won} · drew {drew} · lost {lost}": parts with nothing are left out. */
  played: string;
  won: string;
  drew: string;
  lost: string;
  /** Scores hidden: "Played 4 festivals", "Played 1 match". */
  playedCount: Record<"match" | "festival" | "event", Plural>;
  note: string;
  /** No team to show (none chosen, or none of them shown by the academy). */
  none: string;
  noNext: string;
  /** "No results in the last {count} weeks.", by plural form (the one form has no number). */
  noRecent: Plural;
  /** Widget: "Sat 21 Nov · against Creek Juniors". */
  against: string;
  /** Widget: "3 to 1" (screen readers). */
  scoreTo: string;
  scoreHidden: string;
  widgetNote: string;
  widgetTitle: string;
  widgetSeeAll: string;
  /** Small numbers in words ("four of our teams", "The last five matches"); index = number. */
  numbers: readonly string[];
}

// the live sections
export interface LiveStrings {
  /** A card's link to its generated page. */
  details: string;
  /** The same link's accessible name. */
  detailsOf: string;
  /** A programme whose fee the academy does not show. */
  askFees: string;
  /** A price of zero. */
  priceFree: string;
  /** A team card's latest match, "Latest: won {us} to {them} on {date}" (date "8 Nov"). */
  latestWon: string;
  latestDrew: string;
  latestLost: string;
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
  /** The full timetable's switch on a desktop: the week as a list, and back to the week grid. */
  showList: string;
  showWeek: string;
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
  /** The fees section's offers (canvas SiteOffers): the group's heading and the ended ones. */
  offersEyebrow: string;
  offersTitle: string;
  offersRecentlyEnded: string;
  /** The "Applies to" chip: every group, the named ones, other purchases. */
  offerAppliesAll: string;
  /** "Applies to {names}" */
  offerAppliesTo: string;
  offerAppliesOther: string;
  /** "Ends {date}" while it runs, "Ended {date}" after. */
  offerEnds: string;
  offerEnded: string;
  /** Sibling terms: one share for every later child, or a share for the second and another after. */
  offerSiblings: string;
  offerSiblingsTiers: string;
  offerSecondOnly: string;
  /** A promotion or early bird: the share or amount off, with the groups it covers or without. */
  offerSave: string;
  offerSaveOn: string;
  /** A camp's price: "Register by {date} and pay {after} instead of {list}." and its past form. */
  offerCampPays: string;
  offerCampPaysNoDate: string;
  offerCampPaid: string;
  offerCampPaidNoDate: string;
  /** The VAT note beside the prices, from the academy's tax settings: "{rate}" is "5%". */
  vatIncluded: string;
  vatNone: string;
}

// the widget frames
export interface WidgetStrings {
  /** The widget's heading: what it is. The academy's name follows it for screen readers. */
  title: Record<EmbedWidget, string>;
  /** The link under a list to the same list on the academy's own site. */
  seeAll: Record<EmbedWidget, string>;
  /** The trial hand-off button when the academy set no label of its own. */
  bookTrial: string;
  /** Said under the hand-off button. */
  bookNote: string;
  /** The open-day banner's button when the academy set no label. */
  bookPlace: string;
  /** A programme card's button when the academy set no label. */
  register: string;
  /** Nothing chosen for this widget on the academy's site yet. */
  nothing: string;
  /** The link to the academy's site home, under "nothing" and the unavailable line. */
  visitSite: string;
  /** Rate limited, with the academy's own phone number. */
  limitedCall: string;
  /** Rate limited, without a phone number on the site. */
  limited: string;
  /** "Call us on {phone}" (a tel: link). */
  call: string;
  /** A trial that can't be booked online right now. */
  full: string;
  /** The week list's hidden caption. */
  week: string;
  /** The tag in the head of a frame opened with a test key (canvas SiteStates "Test-key widget"). */
  testTag: string;
  /** The line under it: what a test key does. */
  testLine: string;
  /**
   * The widgets loader's own words on the host page (`/embed/v1/words`): each widget's button label
   * when it opens in a dialog and its accessible name, the dialog's close button, and the panel that
   * says why a frame did not open (no key: "not set up"; with one: "can't be shown right now").
   */
  loader: {
    open: Record<EmbedWidget, string>;
    title: Record<EmbedWidget, string>;
    close: string;
    down: string;
    still: string;
    fail: {
      wrong: string;
      wrongTrial: string;
      downTrial: string;
      stillTrial: string;
      wrongReg: string;
      downReg: string;
      stillReg: string;
      wrongAsk: string;
      downAsk: string;
      stillAsk: string;
    };
  };
}

// the trial and registration pages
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
