/**
 * Documents of the "library" area in the 2026-11 redesign (part of the local snapshot, the seed of
 * the Sanity dataset), drawn from canvas v43 (boards LandResources, LandResourcesChangelog,
 * LandArticle, LandPlaybook, LandTemplateDetail). A document here with the same type and slug as
 * an earlier one replaces it. The rules of PAGE-TYPES section 6 ("no thin pages") stay as built
 * (`../../collections.ts`):
 *
 * - `/resources` (`page.resources`) is the one hub, a magazine: the featured playbook and two
 *   articles, "More to read" (every other article and playbook), the templates shelf with each
 *   template's first page, "What's new" (the latest three releases with their screens), the Help
 *   Centre band, the academy letter and the closing band. A type with fewer than six published
 *   items has no index page: its items are on the hub (anchors `#blog`, `#guides`, `#templates`)
 *   and its index address redirects there. The section anchors are the product bar's topics
 *   (`articles`, `playbooks`, `templates`, `whats-new`).
 * - The hub also carries `libraryKit` (draws nothing): every document's cover, the words of the
 *   article, playbook, template and changelog pages, and each document's extras by slug (an
 *   article's figure, quote and checklist; a playbook step's screen and template; a template's
 *   pages). The documents themselves (`../../library`) are unchanged.
 * - `/resources/<hub>` (the seven `resource` documents of `docs/resources.ts`) stay in the content
 *   model with their closing band. Those not served as a page carry `noIndex`. The changelog has
 *   its own index (every release since development began): the board's top (subscribe, RSS, the latest release) over the
 *   filtered timeline.
 * - `/legal` (`page.legal`) is unchanged.
 *
 * No price or count is typed here: counts (tasks, steps, items) are read from the documents.
 */
import { TRIAL_DAYS } from "../../../plan-facts";

import { DEMO_HREF, START_TRIAL_HREF } from "../../../site";
import { COLLECTIONS, collectionOfHub, hubMode, itemsOf } from "../../collections";
import { LOCAL_LIBRARY } from "../../library";
import type {
  AnyDoc,
  CtaSection,
  LibraryCollection,
  LibraryDoc,
  LibraryKitSection,
  PageDoc,
  ProductShot,
  ResourceDoc,
} from "../../schema";
import { LEGAL } from "../legal";
import { RESOURCES } from "../resources";

/** How many items a collection has in the snapshot (the seed), in English. */
const countOf = (collection: LibraryCollection): number =>
  itemsOf(collection, LOCAL_LIBRARY[COLLECTIONS[collection].type].en as readonly LibraryDoc[])
    .length;

const TRIAL_LABEL = `Start ${TRIAL_DAYS}-day free trial`;

/** A screen captured from the boards (`scripts/land-shot.mjs`), drawn live once built. */
const shot = (
  name: string,
  frame: ProductShot["frame"],
  width: number,
  height: number,
  alt: string,
  more: Partial<ProductShot> = {},
): ProductShot => ({ frame, src: `/shots/library/${name}.webp`, width, height, alt, ...more });

/* ---------------------------------------------------------------------------------- shots */

const TPL_TERM_PLAN = shot(
  "tpl-term-plan",
  "stage",
  846,
  903,
  "First page of the term plan template",
);
const TPL_REGISTRATION = shot(
  "tpl-registration-form",
  "stage",
  846,
  903,
  "First page of the registration form template",
);
const TPL_SAFEGUARDING = shot(
  "tpl-safeguarding-policy",
  "stage",
  846,
  903,
  "First page of the safeguarding policy template",
);
const TPL_FEES = shot(
  "tpl-fee-schedule",
  "stage",
  846,
  903,
  "First page of the fee schedule template",
);

const TERM_BUILDER = shot(
  "term-builder",
  "browser",
  1600,
  1175,
  "Term 2 in Academorix: first and last session, the mid-term break, and 58 sessions to be created across 6 groups",
  {
    caption:
      "Academorix creates each session from the term dates and skips the breaks, so a holiday never lands on a family's calendar.",
  },
);

const REL_FAMILY = shot(
  "rel-family-account",
  "browser",
  1600,
  946,
  "A family account with one Term 2 invoice for two children",
);
const REL_PHOTOS = shot(
  "rel-official-photos",
  "browser",
  1600,
  981,
  "Staff official photos: three approved with the verified mark, one waiting for approval",
);
const REL_CLASH = shot(
  "rel-clash-free-space",
  "browser",
  1600,
  981,
  "A clash in Hall A with Hall B offered as free",
);
const CL_FEES = shot(
  "cl-fees",
  "browser",
  1600,
  828,
  "Fees for Term 2 with memberships, packs and pay as you go",
);
const CL_PICKUP = shot(
  "cl-pickup-code",
  "browser",
  1560,
  993,
  "A pickup code for Layla: four digits that work once and end shortly after the session",
);

/* ------------------------------------------------------------------------------------ hub */

/** The closing band of a hub: see it with your own academy. */
const HUB_CTA: CtaSection = {
  _type: "cta",
  _key: "cta",
  title: "See it with your own academy",
  titleMark: "academy",
  body: "Book a demo and we walk through the console and the app with your sports and your squads.",
  primary: { label: "Book a demo", href: DEMO_HREF },
  secondary: { label: TRIAL_LABEL, href: START_TRIAL_HREF },
};

/** The help center's closing band: a person answers. */
const HELP_CTA: CtaSection = {
  _type: "cta",
  _key: "cta",
  title: "Still have a question?",
  titleMark: "question",
  body: "Until there is an article for it, our team answers every question directly.",
  primary: { label: "Book a demo", href: DEMO_HREF },
  secondary: { label: "Contact us", href: "/contact" },
};

/** The states of an email sign-up (board LandFormStates 9 to 13), shared by both sign-ups. */
const SUBSCRIBE_STATES = {
  sending: "Subscribing",
  sentTitle: "You are on the list",
  alreadyTitle: "You are already subscribed",
  alreadyBody: "{email} is on the list. Nothing more to do.",
  error: "We couldn't subscribe you just now. Try again in a moment.",
  retry: "Try again",
};

/** The changelog's own page (board LandResourcesChangelog). */
const CHANGELOG_SECTIONS: ResourceDoc["sections"] = [
  {
    _type: "libraryChangelogTop",
    _key: "top",
    title: "What's new",
    body: "Every change to Academorix, newest first. The console's What's new panel shows the same entries.",
    subscribe: {
      label: "Get each release by email",
      placeholder: "you@academy.com",
      submit: "Subscribe",
      fine: "One email per release. Unsubscribe in one click.",
      done: "Thank you. The next release reaches you by email.",
      invalid: "Enter an email address, like you@academy.com.",
      states: SUBSCRIBE_STATES,
    },
  },
  {
    _type: "libraryList",
    _key: "list",
    anchor: "list",
    collection: "changelog",
    emptyTitle: "Nothing to report yet",
    emptyBody: "Every release that changes what you see will be recorded here, with its date.",
  },
  {
    _type: "cta",
    _key: "cta",
    eyebrow: "What's new",
    title: "See the latest release in a demo",
    titleMark: "demo",
    body: "We show you what changed this month on your own timetable, fees and registers.",
    primary: { label: "Book a demo", href: DEMO_HREF },
    secondary: { label: TRIAL_LABEL, href: START_TRIAL_HREF },
    fine: "The trial needs no card.",
  },
];

/**
 * The seven hubs: the earlier documents, each now closing with a band. Only a type with an index
 * of its own is served as a page; the others stay in the content model with `noIndex`.
 */
const HUBS: ResourceDoc[] = RESOURCES.map((r) => {
  const collection = collectionOfHub(r.slug);
  const served = collection ? hubMode(collection, countOf(collection)) === "index" : true;
  const seo = served ? r.seo : { ...r.seo, noIndex: true };
  if (r.slug === "changelog")
    return { ...r, title: "What's new", seo, sections: CHANGELOG_SECTIONS };
  return { ...r, seo, sections: [...r.sections, r.slug === "help" ? HELP_CTA : HUB_CTA] };
});

/* ------------------------------------------------------------------------------------ kit */

const KIT: LibraryKitSection = {
  _type: "libraryKit",
  _key: "kit",
  covers: [
    {
      slug: "term-planning-playbook",
      tone: "night",
      art: "plan",
      label: "Playbook · 6 weeks",
      category: "Planning",
      tags: ["Planning", "Schedule", "Term dates"],
      coverTitle: "Six weeks to the first session",
      coverMark: "first",
    },
    {
      slug: "how-busy-academies-plan-a-term",
      tone: "lime",
      art: "academy",
      label: "Article · Planning",
      category: "Planning",
      tags: ["Planning", "Schedule", "Term dates"],
    },
    {
      slug: "safeguarding-basics-for-new-academies",
      tone: "night",
      art: "welcome-safety",
      label: "Article · Safety",
      category: "Safety",
      tags: ["Safety", "Safeguarding", "Pickup"],
    },
    {
      slug: "family-communication-without-the-message-storm",
      tone: "lime",
      art: "notifications",
      label: "Article · Families",
      category: "Families",
      tags: ["Families", "Messages"],
    },
    {
      slug: "safeguarding-checklist-for-a-new-academy",
      tone: "night",
      art: "security",
      label: "Playbook · Safety",
      category: "Safety",
      tags: ["Safety", "Safeguarding"],
    },
    {
      slug: "family-communication-playbook",
      tone: "lime",
      art: "news-feed",
      label: "Playbook · Families",
      category: "Families",
      tags: ["Families", "Messages"],
    },
    { slug: "term-plan", tone: "tray", shot: TPL_TERM_PLAN, label: "Template · Planning" },
    {
      slug: "registration-form",
      tone: "tray",
      shot: TPL_REGISTRATION,
      label: "Template · Registration",
    },
    {
      slug: "safeguarding-policy",
      tone: "tray",
      shot: TPL_SAFEGUARDING,
      label: "Template · Safeguarding",
    },
    { slug: "fee-schedule", tone: "tray", shot: TPL_FEES, label: "Template · Finance" },
  ],
  words: {
    resources: "Resources",
    articles: "Articles",
    playbooks: "Playbooks",
    templates: "Templates",
    whatsNew: "What's new",
    article: "Article",
    playbook: "Playbook",
    template: "Template",
    tasks: "{count} tasks",
    steps: "{count} steps",
    pages: "{count} pages",
    onePage: "1 page",
    formats: ["Word", "Google Docs", "PDF"],
    allResources: { label: "All resources", href: "/resources" },
    breadcrumb: "Breadcrumb",
  },
  article: {
    contents: "On this page",
    contentsNow: "{n} of {total} · {title}",
    progress: "{percent}% read · {minutes} min left",
    readingProgress: "Reading progress",
    share: "Share",
    shareLabel: "Share this article",
    copyLink: "Copy link",
    copied: "Link copied",
    whatsapp: "Share on WhatsApp",
    x: "Share on X",
    linkedin: "Share on LinkedIn",
    email: "Share by email",
    filedUnder: "Filed under",
    team: "Academorix team",
    authorBio:
      "The people who build Academorix and help academies move to it, from the first import to the first register. We write down what works across football, swimming, karate and every other sport sharing the same venues.",
    useful: "Was this useful?",
    usefulBody: "Your answer is anonymous and helps us choose what to write next.",
    yes: "Yes",
    no: "Not really",
    thanks: "Thank you. It helps us choose what to write next.",
    step: "Step {n}",
    checklist: "Checklist",
    useTemplate: "Use the template",
    preview: "Preview",
  },
  articles: [
    {
      slug: "how-busy-academies-plan-a-term",
      steps: true,
      inserts: [
        {
          _key: "builder",
          kind: "shot",
          after: 1,
          shot: TERM_BUILDER,
          captionTitle: "Build a term once and see every date before you save it.",
        },
        {
          _key: "quote",
          kind: "quote",
          after: 2,
          text: "A term plan is a promise to families. Write the dates down before the sessions.",
          by: "The Academorix team",
        },
        {
          _key: "check",
          kind: "checklist",
          after: 3,
          title: "Before you open registration",
          items: [
            "Term dates, breaks and blocked venue dates are final",
            "Every group has a space, a lead coach and named cover",
            "Prices and the missed-session rule are written down",
            "The registration form asks only what you will use",
            "Consents and the photo policy are attached",
            "Fees fall due before the first session",
          ],
        },
        {
          _key: "template",
          kind: "template",
          after: 4,
          template: "term-plan",
          body: "Key dates, the weekly timetable, fees, places and staff on three pages. Fill it in an afternoon and share it with your coaches.",
        },
      ],
      related: {
        eyebrow: "Keep going",
        title: "Plan the term with these",
        items: [
          "term-planning-playbook",
          "term-plan",
          "family-communication-without-the-message-storm",
        ],
      },
      band: {
        eyebrow: "Planning a term",
        title: "Plan it once, run it all term",
        titleMark: "term",
        body: "Term dates, groups, spaces, coaches, fees and registers in one place, with families told the moment something moves.",
      },
    },
  ],
  playbook: {
    progress: "Your progress",
    stepsDone: "{done} of {total} weeks done",
    tasksDone: "{done} of {total} tasks",
    saved: "Saved on this device",
    reset: "Reset",
    start: "Start with {step}",
    continue: "Continue with {step}",
    print: "Print",
    printPlaybook: "Print the playbook",
    done: "Done",
    inProgress: "In progress · {done} of {total}",
    todo: "To do",
    doThis: "Do this in Academorix",
    templateForStep: "Template for this step",
    getIt: "Get it",
    ticksNote:
      "Ticks are saved in this browser only. Nothing is sent to us, and Reset clears them.",
    stepTasks: "{step} tasks",
    stepsLabel: "Steps",
    facts: {
      time: "Time",
      tasks: "Tasks",
      tasksValue: "{tasks} in {steps} steps",
      templates: "Templates",
      by: "By",
      updated: "Updated",
    },
    stepN: "Step {n}",
  },
  playbooks: [
    {
      slug: "term-planning-playbook",
      time: "About an hour a week",
      steps: [
        { _key: "dates", shot: TERM_BUILDER, template: "term-plan" },
        {
          _key: "groups",
          shot: shot(
            "pb-groups",
            "browser",
            1600,
            1126,
            "Groups for Term 2: Orange belts is full with three on the waitlist",
          ),
          help: { label: "Help: groups and waitlists", path: "/academy-setup/seasons-and-teams" },
        },
        {
          _key: "coaches",
          shot: shot(
            "pb-coaches",
            "browser",
            1600,
            1069,
            "Coaches with official photos and credentials; one coaching licence ends on 2 Dec",
          ),
          template: "safeguarding-policy",
        },
        {
          _key: "fees",
          shot: shot(
            "pb-fees",
            "browser",
            1600,
            1191,
            "Fees for Term 2 with memberships, packs and pay as you go, and registration open",
          ),
          template: "fee-schedule",
        },
        {
          _key: "publish",
          shot: shot(
            "pb-messages",
            "phone",
            1008,
            2178,
            "The family app: the Orange belts channel with the coach's welcome message for Term 2, the kit list and the first session time",
            { crop: 0.62 },
          ),
          lift: shot(
            "pb-messages-sent",
            "stage",
            900,
            360,
            "Welcome to Term 2, sent today to 16 Orange belts families and read by 14",
          ),
          help: { label: "Help: announcements to a group", path: "/mobile-app/notifications" },
        },
        {
          _key: "gate",
          shot: shot(
            "pb-register",
            "browser",
            1600,
            1224,
            "The Orange belts register on Thursday 7 January: present, late and absent marks",
          ),
          help: { label: "Help: take a register", path: "/schedule-and-attendance/registers" },
        },
      ],
      related: {
        eyebrow: "Keep going",
        title: "Related playbooks and templates",
        items: [
          "safeguarding-checklist-for-a-new-academy",
          "term-plan",
          "fee-schedule",
          "how-busy-academies-plan-a-term",
        ],
      },
      band: {
        eyebrow: "Term planning",
        title: "Do the six weeks in one place",
        titleMark: "place",
        body: "Timetable, groups, coaches, fees, registration and messages in Academorix, with every step of this playbook built in.",
      },
    },
  ],
  template: {
    previewEyebrow: "Preview",
    previewTitle: "Every page, as it prints",
    previewMark: "prints",
    previewBody:
      "Filled with example figures so you can see how it reads. Replace them with your own.",
    print: "Print",
    insideEyebrow: "What is inside",
    insideTitle: "What the template covers",
    howEyebrow: "How to use it",
    useEyebrow: "Use it in Academorix",
    moreEyebrow: "More templates",
    moreTitle: "The rest of the term, already written",
    moreMark: "already written",
    allTemplates: { label: "All templates", href: "/resources?type=templates" },
    free: "Free to use and change. No sign-up and no email needed.",
    pageCaption: "Page {n} · {title}",
    updated: "Updated {date}",
    pagesPaper: "{pages}, {paper}",
    downloadFor: "Download for {format}",
    files: {
      label: "Download the template",
      word: "Word",
      googleDocs: "Google Docs",
      pdf: "PDF",
      meta: "{ext} · {size}",
      kb: "{n} KB",
      mb: "{n} MB",
      googleDocsMeta: "Opens a copy",
    },
  },
  templates: [
    {
      slug: "term-plan",
      pages: 3,
      paper: "A4",
      time: "About an hour to fill in",
      thumb: shot("pb-offer-term-plan", "stage", 192, 231, "The top of the term plan's first page"),
      card: shot("use-term-plan", "stage", 600, 633, "The term plan's first page"),
      fan: shot(
        "tpl-term-plan-fan",
        "stage",
        1600,
        1293,
        "The term plan's three pages fanned out: key dates and programmes on top",
      ),
      pageShots: [
        {
          _key: "p1",
          title: "Key dates and programmes",
          shot: shot(
            "tpl-term-plan-p1",
            "stage",
            1041,
            1632,
            "Term plan, page 1: key dates and programmes for Term 2",
          ),
        },
        {
          _key: "p2",
          title: "Weekly timetable",
          shot: shot(
            "tpl-term-plan-p2",
            "stage",
            1044,
            1731,
            "Term plan, page 2: the weekly timetable, dates that change and who to call",
          ),
        },
        {
          _key: "p3",
          title: "Fees, places and staff",
          shot: shot(
            "tpl-term-plan-p3",
            "stage",
            1041,
            1647,
            "Term plan, page 3: fees, staff on every group and the sign-off",
          ),
        },
      ],
      inside: {
        title: "Six parts, three pages",
        items: [
          {
            _key: "dates",
            icon: "calendar",
            title: "Key dates",
            body: "Registration, fees due, first and last session and every break, in one table.",
          },
          {
            _key: "programmes",
            icon: "persons",
            title: "Programmes and places",
            body: "Each group with its days, time, venue and number of places.",
          },
          {
            _key: "week",
            icon: "clock",
            title: "Weekly timetable",
            body: "The week at a glance, Monday to Saturday, the same every week.",
          },
          {
            _key: "changes",
            icon: "flag",
            title: "Dates that change",
            body: "One-off moves, breaks and open days, so nobody is surprised.",
          },
          {
            _key: "fees",
            icon: "tag",
            title: "Fees and staff",
            body: "Price per programme, the lead coach, cover and the ratio for each group.",
          },
          {
            _key: "sign",
            icon: "file",
            title: "Sign-off",
            body: "Who prepared it and who approved it, before it goes to families.",
          },
        ],
      },
      how: {
        title: "An afternoon, in four steps",
        steps: [
          {
            _key: "download",
            title: "Download it",
            body: "Pick Word, Google Docs or PDF. The PDF is for printing and writing on by hand.",
          },
          {
            _key: "dates",
            title: "Dates first",
            body: "Fill in the term dates, breaks and blocked venue days before anything else.",
          },
          {
            _key: "groups",
            title: "Then groups",
            body: "Add each group, its space and its lead coach. Move a group, never a fixed date.",
          },
          {
            _key: "share",
            title: "Share it",
            body: "Send pages 1 and 2 to families and coaches. Keep page 3 for staff.",
          },
        ],
        link: {
          label: "Read: How busy academies plan a term",
          href: "/resources/blog/how-busy-academies-plan-a-term",
        },
      },
      use: {
        title: "Skip the document. The term builds itself",
        titleMark: "itself",
        body: "Enter the term dates and breaks once. Academorix creates every session, flags a clash before you save it, and families see the same dates in the app.",
        checks: [
          "Term dates and breaks create every session",
          "Clashes named, with the free space offered",
          "Families see the same dates in the app",
          "Fees and registration read from the same term",
        ],
        link: { label: "See Schedule and attendance", href: "/product/schedule" },
        shot: shot(
          "tpl-use-calendar",
          "browser",
          1600,
          925,
          "The Term 2 calendar in Academorix: the first week built from the term dates, no clashes",
        ),
      },
      band: {
        eyebrow: "Term plan",
        title: "From template to timetable in one step",
        titleMark: "step",
        body: "Bring your term plan to a demo and we will build it in Academorix with you.",
      },
    },
    { slug: "registration-form", pages: 2, paper: "A4" },
    {
      slug: "safeguarding-policy",
      pages: 4,
      paper: "A4",
      thumb: shot(
        "pb-offer-safeguarding",
        "stage",
        192,
        231,
        "The top of the safeguarding policy's first page",
      ),
    },
    {
      slug: "fee-schedule",
      pages: 1,
      paper: "A4",
      thumb: shot("pb-offer-fees", "stage", 192, 231, "The top of the fee schedule's first page"),
    },
  ],
  changelog: {
    latest: "Latest",
    read: "Read the release",
    all: "All",
    filters: "Show releases",
    rss: { label: "RSS feed", href: "/resources/changelog/rss" },
  },
  // One row per release (`../../library/changelog`): its area pill, and its screen or illustration.
  releases: [
    { slug: "console-new-look", area: "Console", art: "appearance" },
    { slug: "website-fifteen-languages", area: "Website", art: "language" },
    { slug: "staff-official-photos", area: "People", shot: REL_PHOTOS },
    { slug: "help-centre", area: "Help", art: "onboarding" },
    { slug: "match-day", area: "Match day", art: "perf-match" },
    { slug: "academorix-ai", area: "Academorix AI", art: "ai-sidekick" },
    { slug: "console-imports-reply-to", area: "Console", art: "preferences" },
    { slug: "android-blank-screen-fix", area: "The app", art: "primer-profile" },
    { slug: "app-private-sessions-messages", area: "The app", art: "primer-calendar" },
    { slug: "academorix-1-0", area: "Product", art: "pennant-win" },
    { slug: "websites-campaigns-sharing", area: "Marketing", art: "branding" },
    { slug: "billing-session-units-late-fees", area: "Finance", art: "fees" },
    { slug: "console-dashboards-webhooks-hosts", area: "Console", art: "plan" },
    { slug: "front-desk-scanning-passes", area: "Front desk", art: "primer-kiosk" },
    { slug: "sign-in-uae-pass", area: "Accounts and roles", art: "primer-biometric" },
    { slug: "coach-studio-live-messages", area: "Messages", art: "notifications" },
    { slug: "payroll-pos-family-invites", area: "Finance", art: "staff" },
    { slug: "pay-delivery-safer-sign-in", area: "Academorix Pay", art: "payment" },
    { slug: "console-tables-drawers-help", area: "Console", art: "sample-data" },
    { slug: "clear-errors-retry", area: "Console", art: "error" },
    { slug: "languages-russian", area: "Languages", art: "language" },
    { slug: "real-data-trial-sign-in", area: "Accounts and roles", art: "academy" },
    { slug: "start-free-and-share", area: "Console", art: "team-pennant" },
    { slug: "mobile-app-store-builds", area: "The app", shot: CL_PICKUP },
    { slug: "console-pickers-families-responsive", area: "Console", shot: REL_FAMILY },
    { slug: "website-in-english-and-arabic", area: "Website", art: "language" },
    { slug: "modules-connected-demo-academy", area: "Schedule", shot: REL_CLASH },
    { slug: "academy-data-kept-separate", area: "Accounts and roles", art: "security" },
    { slug: "product-modules", area: "Product", shot: CL_FEES },
    { slug: "foundations", area: "Accounts and roles", art: "access-log" },
  ],
};

const RESOURCES_HUB: PageDoc = {
  _type: "page",
  _id: "page.resources",
  slug: "resources",
  path: "/resources",
  title: "Resources",
  seo: {
    title: "Resources",
    description:
      "Playbooks, templates and articles for the people who run academies, and every change to Academorix as it ships.",
  },
  sections: [
    {
      _type: "libraryHubTop",
      _key: "top",
      title: "Resources",
      body: "Playbooks, templates and articles for the people who run academies, and every change to Academorix as it ships.",
      search: "Search resources",
      searchEmpty: "Check the spelling or try fewer words. These may be what you were after:",
      emptyTitle: 'Nothing found for "{query}"',
      clear: "Clear the search",
      suggestMeta: "{kind}, {detail}",
      filters: "Show resources",
      all: "All",
      featured: {
        slug: "term-planning-playbook",
        pill: "Featured playbook",
        cta: "Start the playbook",
        note: "Ticks are saved on your device",
      },
      side: ["how-busy-academies-plan-a-term", "safeguarding-basics-for-new-academies"],
    },
    {
      _type: "libraryMore",
      _key: "more",
      anchor: "articles",
      eyebrow: "Articles and playbooks",
      title: "More to read",
      link: { label: "All articles and playbooks", href: "/resources?type=articles" },
    },
    {
      _type: "libraryShelf",
      _key: "shelf-templates",
      anchor: "templates",
      tone: "muted",
      eyebrow: "Templates",
      title: "Templates you can use today",
      titleMark: "today",
      lede: "The documents academies write every term, already written. Download them for Word, Google Docs or as a PDF, or do the same job in Academorix.",
      collection: "templates",
      links: [{ label: "All templates", href: "/resources?type=templates" }],
    },
    {
      _type: "libraryShelf",
      _key: "shelf-changelog",
      anchor: "whats-new",
      eyebrow: "What's new",
      title: "Shipped lately",
      titleMark: "lately",
      lede: "The latest releases, newest first. The console's What's new panel shows the same entries.",
      collection: "changelog",
      limit: 3,
      links: [
        { label: "See the changelog", href: "/resources/changelog" },
        { label: "RSS", href: "/resources/changelog/rss" },
      ],
    },
    {
      _type: "libraryHelp",
      _key: "help",
      eyebrow: "Help Centre",
      title: "Answers for staff, families and athletes",
      titleMark: "athletes",
      body: "Step-by-step articles for every part of Academorix, updated with each release.",
      search: "Search the Help Centre",
      listTitle: "Start with these",
      listLabel: "Help Centre articles to start with",
      items: [
        {
          _key: "term",
          title: "Set up your first term",
          area: "Schedule",
          path: "/academy-setup/seasons-and-teams",
        },
        {
          _key: "families",
          title: "Invite families to the app",
          area: "People",
          path: "/people-and-families/families",
        },
        {
          _key: "register",
          title: "Take a register on your phone",
          area: "Attendance",
          path: "/schedule-and-attendance/registers",
        },
        {
          _key: "invoice",
          title: "Send an invoice to a family",
          area: "Academorix Pay",
          path: "/payments-and-invoices/invoices",
        },
        {
          _key: "pickup",
          title: "How pickup codes work",
          area: "Safety",
          path: "/schedule-and-attendance/check-in-and-pickup",
        },
      ],
      languages: [
        { _key: "en", label: "English", locale: "en" },
        { _key: "ar", label: "العربية", locale: "ar" },
        { _key: "ru", label: "Русский", locale: "ru" },
      ],
    },
    {
      _type: "libraryNewsletter",
      _key: "letter",
      anchor: "letter",
      eyebrow: "The academy letter",
      title: "One useful email a month",
      titleMark: "month",
      body: "New playbooks and templates, and what changed in Academorix. Written for the people who run academies.",
      label: "Work email",
      placeholder: "you@academy.com",
      submit: "Subscribe",
      fine: "Unsubscribe in one click. We never share your address.",
      done: "Thank you. The first letter reaches you next month.",
      invalid: "Enter an email address, like you@academy.com.",
      states: SUBSCRIBE_STATES,
    },
    {
      _type: "cta",
      _key: "cta",
      eyebrow: "Resources",
      title: "Run a better academy",
      titleMark: "academy",
      body: "See how Academorix runs the term you just planned: timetable, registration, fees and registers in one place.",
      primary: { label: "Book a demo", href: DEMO_HREF },
      secondary: { label: TRIAL_LABEL, href: START_TRIAL_HREF },
      fine: "The trial needs no card.",
    },
    KIT,
  ],
};

const LEGAL_HUB: PageDoc = {
  _type: "page",
  _id: "page.legal",
  slug: "legal",
  path: "/legal",
  title: "Legal",
  seo: { title: "Legal", description: "Terms, privacy, data processing and cookies." },
  sections: [
    {
      _type: "hero",
      _key: "hero",
      tone: "default",
      eyebrow: "Company",
      title: "Legal",
      body: "Terms, privacy, data processing and cookies from Figentra Technologies FZ-LLC, which operates Academorix. The terms, privacy policy and data processing agreement are version 1.0, effective 1 December 2026; a document marked Draft is still awaiting legal review. If a translation differs from the English version, the English version prevails.",
      visual: "none",
    },
    {
      _type: "linkGrid",
      _key: "docs",
      anchor: "docs",
      eyebrow: "Documents",
      title: "Our legal documents",
      titleMark: "legal",
      columns: 2,
      items: [
        ...LEGAL.map((l) => ({
          title: l.title,
          body: l.summary,
          href: `/legal/${l.slug}`,
          icon: "file" as const,
          // v1.0 (terms, privacy, DPA) is approved: only a document still in review says Draft.
          ...(l.translationFinal ? {} : { badge: "Draft" }),
        })),
        {
          title: "Trust center",
          body: "Security practices, data residency, sub-processors and the certification roadmap.",
          href: "/trust",
          icon: "shield" as const,
        },
      ],
    },
  ],
};

export const DOCS: AnyDoc[] = [RESOURCES_HUB, ...HUBS, LEGAL_HUB];
