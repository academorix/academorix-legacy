/**
 * Documents of the "tours-grow" area in the 2026-11 redesign: six capability pages at
 * /product/<slug>, one `page` document each (slug `product-<slug>`, served by
 * app/[locale]/product/[slug]). Boards: canvas-v21-4 (canvas v43) LandModuleWebsites,
 * LandModuleMarketing, LandModuleReports, LandModuleApps, LandModuleSetup and LandModuleShop
 * (P1..Pn, PhoneP1..Pn).
 *
 * The pages use the capability template's types (`moduleOverview`, `moduleChecklist`,
 * `moduleSays`, `moduleFaq`, `moduleRelated`, `moduleClosing`; guide at the top
 * of docs/land/modules.ts) and this area's own types where the boards draw more
 * (`schema/land/tours-grow.ts`). `anchor` = the topic id in canvas-v21-4/kit/pages.json. Each page
 * ends with `growNext` (the previous / next cards from the product bar's data) above the closing,
 * except /product/apps: since ACA-2608 it is one `appsLanding` section (boards AppsStoreLanding,
 * canvas v94), a short overview that ends with the store band.
 *
 * The earlier tours this file held are gone: product-families (now /product/messaging, the
 * messaging page's own area) and product-ai (now the /ai page).
 *
 * Prices, plan names, allowances and statuses come from the price book (`@academorix/domain`);
 * where a board says otherwise the code wins and the difference is reported.
 */
import {
  ACADEMY_PLAN_IDS,
  ACADEMY_PLANS,
  ADD_ONS,
  TRIAL_PLAN,
  type AcademyPlanId,
  type AddOnId,
  type AddOnOnPlan,
  isAddOnComing,
} from "../../../../../functions/marketing/plan-facts.function";

import { DEMO_HREF, START_TRIAL_HREF } from "../../../../../functions/marketing/site.function";
import { comingStatusOf } from "../../../../../functions/marketing/addon-coming.function";
import { CURRENCY, price } from "../../../prices/tokens.constant";
import type { AnyDoc, Cta, PageDoc, ProductShot } from "../../schema";
import { TRIAL_DAYS_TOKEN } from "../../../prices/plan-tokens.constant";

/* ------------------------------------------------------------------------------------- shared */

const DEMO: Cta = { label: "Book a demo", href: DEMO_HREF, variant: "primary" };
const TRIAL_LABEL = `Start ${TRIAL_DAYS_TOKEN}-day free trial`;
const TRIAL: Cta = { label: TRIAL_LABEL, href: START_TRIAL_HREF };
const TRIAL_OUTLINE: Cta = { ...TRIAL, variant: "secondary" };
const FINE = "The trial needs no card. Prices exclude VAT; VAT is added where the law requires it.";

const { starter, pro, business, enterprise } = ACADEMY_PLANS;

const andList = (names: string[]): string =>
  names.length < 2 ? (names[0] ?? "") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;

/** A shot captured from a canvas-v21-4 board (`scripts/land-shot.mjs grab … tours-grow/<name>`). */
function shot(name: string, width: number, height: number, alt: string): ProductShot {
  return { frame: "stage", src: `/shots/tours-grow/${name}.webp`, width, height, alt };
}

/** The closing band of a capability page (kit LandCtaBand, pages.json `ctaDefaults.capability`). */
function closing(eyebrow: string, title: string, titleMark?: string, lede?: string) {
  return {
    _type: "moduleClosing" as const,
    _key: "closing",
    eyebrow,
    title,
    titleMark,
    lede,
    primary: DEMO,
    secondary: TRIAL_OUTLINE,
    fine: FINE,
  };
}

/* ------------------------------------------------------------------------- price book reads */

/** The plans where an add-on is included, sold, or not sold. */
const plansWhere = (id: AddOnId, kind: AddOnOnPlan["kind"]): string[] =>
  ACADEMY_PLAN_IDS.filter((p) => ADD_ONS[id].perPlan[p].kind === kind).map(
    (p) => ACADEMY_PLANS[p].name,
  );

/** Own domain, read from the price book: "<Starter price> a month on Starter, included on Pro, …". */
const DOMAIN_PRICE = price("addon.own_domain.starter");
const DOMAIN_LINE = [
  plansWhere("own_domain", "price").length
    ? `${DOMAIN_PRICE} a month on ${andList(plansWhere("own_domain", "price"))}`
    : "",
  plansWhere("own_domain", "included").length
    ? `included on ${andList(plansWhere("own_domain", "included"))}`
    : "",
]
  .filter(Boolean)
  .join(", ");

/** "Pro+": the plan chip on parts sold from a plan. */
const PLUS = (plan: AcademyPlanId) => `${ACADEMY_PLANS[plan].name}+`;

/* ===================================================================================== WEBSITES */

const WEBSITES: PageDoc = {
  _type: "page",
  _id: "page.product-websites",
  slug: "product-websites",
  path: "/product/websites",
  title: "Academy websites",
  seo: {
    title: "Academy websites",
    description:
      "A public site made from your own teams, times, branches and fees: a change in Academorix reaches the page, and a trial request lands in Enrolment. Free on every plan.",
  },
  sections: [
    {
      _type: "growHero",
      _key: "hero",
      lockup: "sites",
      lockupLabel: "Sites by Academorix",
      title: "Last term's times are still on your website",
      titleMark: "on your website",
      markStyle: "ink",
      body: "Enquiries go nowhere and nobody has time to edit the page. Every academy on Academorix gets a public site made from its own teams, times, branches and fees, so a change in Academorix reaches the page, and a trial request lands in Enrolment.",
      ctas: [DEMO, { label: "See the editor", href: "#editor" }],
      note: "Free on every plan, signed “Sites by Academorix” in the footer.",
      shot: shot(
        "websites-hero",
        1600,
        1225,
        "Elite Sports Academy's own website in a browser at elitesports.sites.academorix.com, with the home page's sections open in the editor and a template switch between Classic, Bold and Calm",
      ),
      phoneShot: shot(
        "websites-hero-phone",
        1050,
        1935,
        "Elite Sports Academy's website with its sections in the editor and the template switch",
      ),
    },
    {
      _type: "moduleOverview",
      _key: "overview",
      eyebrow: "Overview",
      title: "A site that is never out of date",
      lede: "Programmes, timetable, branches, fees and coaches are generated from Schedule and Enrolment. Change a time once and the page follows, so the website stops being another job.",
      figures: [
        {
          title: "Programme cards from your records",
          body: "Ages, times, place, fee and places left, read from the teams you already run in Academorix.",
          shot: shot(
            "websites-overview-1",
            1152,
            1203,
            "Programme cards from the academy's own records on its website",
          ),
        },
        {
          title: "A timetable that is always this term's",
          body: "Pages for each branch, sport and coach are generated for you, in English, Arabic and Russian.",
          shot: shot(
            "websites-overview-2",
            1152,
            1203,
            "The generated timetable page of the academy's website",
          ),
        },
        {
          title: "Looks that carry your colours",
          body: "Pick a template and a look. Your crest and colours come from the academy brand, checked for contrast.",
          shot: shot("websites-overview-3", 1152, 1203, "Three looks for the academy's website"),
        },
      ],
    },
    {
      _type: "moduleOverview",
      _key: "editor",
      anchor: "editor",
      eyebrow: "Overview",
      title: "Edit like a document, publish when ready",
      lede: "The editor shows the real page beside its sections. Changes save as a draft and Publish shows what changed first. Put the trial form or the timetable on a site you already have.",
      figures: [
        {
          title: "Edit beside the real page",
          body: "Sections on one side, the live page in the middle, settings on the other. Colleagues edit together.",
          shot: shot(
            "websites-editor-1",
            1152,
            1203,
            "The website editor with the page's sections, the live page and its settings",
          ),
        },
        {
          title: "Trial requests that land in Enrolment",
          body: "A parent picks a sport, an age band and a date. Your staff confirm. It never takes a place on its own.",
          shot: shot(
            "websites-editor-2",
            1152,
            1203,
            "Booking a free trial on the academy's site, step 2 of 4: three dates for under-10 football at Downtown Sports Park, and No date suits me",
          ),
        },
        {
          title: "One line puts it on any site",
          body: "Add the trial form or timetable to the website you already have, in your colours.",
          shot: shot(
            "websites-editor-3",
            1152,
            1203,
            "The trial widget on the academy's existing website",
          ),
        },
      ],
    },
    {
      _type: "growList",
      _key: "templates",
      anchor: "templates",
      eyebrow: "Templates",
      title: "A look that carries your colours",
      lede: "Pick a template and your crest and colours carry over. Every look has an Arabic, right-to-left version.",
      rows: [
        {
          title: "Classic",
          body: "Colour hero, programme cards first",
          thumb: shot("websites-template-classic", 255, 171, "The Classic look"),
        },
        {
          title: "Bold",
          body: "Large type and the lime accent",
          thumb: shot("websites-template-bold", 255, 171, "The Bold look"),
        },
        {
          title: "Calm",
          body: "Softer colour, more white space",
          thumb: shot("websites-template-calm", 255, 171, "The Calm look"),
        },
        {
          title: "Night preset and Arabic",
          body: "Dark look on request, English and Arabic from right to left",
          tag: "Included",
        },
      ],
    },
    {
      _type: "growList",
      _key: "forms",
      anchor: "forms-and-booking",
      eyebrow: "Forms and booking",
      title: "Enquiries that land where you work",
      lede: "A parent books a trial or registers on your site, and the request arrives in Enrolment. Nobody retypes it.",
      rows: [
        {
          title: "Book a free trial",
          body: "A parent picks a sport, an age band and a date. It lands in Enrolment as a lead with the source on it.",
          tag: "Lead",
        },
        {
          title: "Registration form",
          body: "Your own questions, kept against the version the family answered",
          tag: "Your wording",
        },
        {
          title: "Consent asked in the form",
          body: "Photos and sharing are never pre-ticked",
          icon: "check",
        },
      ],
    },
    {
      _type: "growList",
      _key: "widgets",
      anchor: "widgets",
      eyebrow: "Widgets",
      title: "Put the forms on the site you already have",
      lede: "Add the trial form, the timetable or registration to any page of your own website.",
      rows: [
        { title: "Trial form", body: "Book a free trial from your own site", tag: "Embed" },
        { title: "Timetable", body: "This term's sessions, always current", tag: "Embed" },
        { title: "Registration", body: "The academy's own form, on any page", tag: "Embed" },
        {
          title: "WordPress plugin and Shopify app",
          body: "For academies that keep their own site",
          status: "coming",
        },
      ],
    },
    {
      _type: "growSplit",
      _key: "domain",
      anchor: "domain",
      eyebrow: "Your own domain",
      title: "Families find you at your own name",
      pain: {
        title: "A long free address looks like someone else's",
        text: "Families type your name and land somewhere they do not recognise, or on a link nobody remembers.",
      },
      body: `Add your own domain: ${DOMAIN_LINE}. Each step says what happens next, and a stuck domain says which record is wrong and how to fix it.`,
      checks: [
        "Own domain for the site and the sign-up page",
        "Certificate issued and renewed for you",
        "Both addresses keep working while DNS settles",
        `${DOMAIN_LINE.charAt(0).toUpperCase()}${DOMAIN_LINE.slice(1)}`,
      ],
      scene: "bleed",
      shot: shot(
        "websites-domain",
        1600,
        1042,
        "Own domain in the console: added, DNS found, certificate, live, and the academy's site in Arabic on a phone",
      ),
      phoneShot: shot(
        "websites-domain-phone",
        1050,
        1263,
        "Own domain: added, DNS found, certificate, live",
      ),
    },
    {
      _type: "moduleChecklist",
      _key: "checklist",
      eyebrow: "Features",
      title: "Built for how you work",
      layout: "rows",
      marker: "check",
      groups: [
        {
          title: "Made from your records",
          icon: "database",
          items: [
            { text: "Programme cards with ages, times, place and fee" },
            { text: "Timetable read from Schedule" },
            { text: "Generated pages for branches and coaches" },
            { text: "Free public site on every plan" },
            { text: "Search fields for every page" },
            { text: "Results and fixtures" },
          ],
        },
        {
          title: "Looks and languages",
          icon: "globe",
          items: [
            { text: "Four starter templates, three looks" },
            { text: "Your crest and colours, checked for contrast" },
            { text: "Night preset for a dark ground" },
            { text: "English, Arabic and Russian, right to left" },
            { text: "Editing together, with who is where" },
            { text: "Publish shows what changed first" },
          ],
        },
        {
          title: "Forms and widgets",
          icon: "file",
          items: [
            { text: "Trial booking form on the site" },
            { text: "Registration form with your own questions" },
            { text: "Timetable and programme widgets" },
            { text: "One line of code, a key locked to your addresses" },
            { text: "WordPress plugin and Shopify app", status: "coming" },
            { text: "Requests land in Enrolment" },
          ],
        },
        {
          title: "Safe for children",
          icon: "shield",
          items: [
            { text: "No child identifiable without consent" },
            { text: "Scores hidden for under-9s" },
            { text: "Privacy policy template included" },
            { text: "Asks the parent, never the child" },
            { text: "An age band, never a date of birth" },
            {
              text: "Requests from people who never join are deleted after 12 months",
            },
          ],
        },
      ],
    },
    {
      _type: "growCase",
      _key: "case",
      eyebrow: "A sample case",
      eyebrowNote: "Elite Sports Academy",
      title: "Elite Sports Academy, online in a day",
      sample: "Sample",
      caseTitle: "A site that follows the timetable",
      body: "Elite Sports Academy runs football, swimming, tennis and karate at three branches. Its site shows the real programmes and the real times, and Dalia in the office never retypes a fee.",
      rows: [
        {
          term: "Day 1",
          text: "Pick a template and a look. The crest and colours come from the academy brand.",
        },
        {
          term: "Day 1",
          text: "Programmes, timetable and branches fill in from Schedule and Enrolment.",
        },
        {
          term: "Day 2",
          text: "Publish shows what changed. The site goes live at the free address.",
        },
        {
          term: "Later",
          text: `Add the own domain elitesports.example: ${DOMAIN_LINE}.`,
        },
      ],
      shot: shot(
        "websites-case",
        1600,
        1234,
        "Elite Sports Academy's site at elitesports.sites.academorix.com, and the same site in Arabic on a phone",
      ),
    },
    { _type: "growNext", _key: "next" },
    closing(
      "Academy websites",
      "See your academy online",
      undefined,
      "We show you your own site, built from a practice academy set up with your sports and branches.",
    ),
  ],
};

/* ==================================================================================== MARKETING */

const MARKETING: PageDoc = {
  _type: "page",
  _id: "page.product-marketing",
  slug: "product-marketing",
  path: "/product/marketing",
  title: "Marketing",
  seo: {
    title: "Marketing",
    description:
      "Campaigns by email, push, text and in-app only to guardians and adult athletes who opted in, never to a child, with every yes and no kept on the record and consent checked twice.",
  },
  sections: [
    {
      _type: "growHero",
      _key: "hero",
      eyebrow: "Marketing",
      title: "Stop messaging families who never said yes",
      titleMark: "never said yes",
      markStyle: "ink",
      body: "Academorix sends campaigns by email, push, text and in-app only to guardians and adult athletes who opted in, never to a child, and keeps every yes and no on the record. You plan, approve and send; the system checks consent twice.",
      ctas: [DEMO, { label: "See pricing", href: "/pricing" }],
      // Landing truth (ACA-2970, CTO 1 Dec): Marketing sends by email, push, text and in-app
      // (MARKETING_CHANNELS). WhatsApp marketing is phase 2 and is not named; Meta and TikTok are
      // the Ads connector, off sale until it connects something, so they are Coming.
      works: [
        {
          label: "Works with",
          tiles: [
            { name: "Resend" },
            { name: "Unifonic" },
            { name: "Twilio" },
            { name: "Analytics" },
          ],
        },
        {
          label: "Coming",
          tiles: [
            { name: "Meta", coming: true },
            { name: "TikTok", coming: true },
          ],
        },
      ],
      shot: shot(
        "marketing-hero",
        1600,
        1225,
        "A campaign composer for the Autumn term offer, sent to 412 guardians who said yes to email with 38 left out, the campaign email on a phone and the Campaigns page behind",
      ),
      phoneShot: shot(
        "marketing-hero-phone",
        1050,
        1443,
        "The Autumn term offer campaign with its audience and consent count, and the email on a phone",
      ),
      // Hero A, "One yes, every channel" (ACA-2940, boards LandHeroMktADark / Light / Phone): only the
      // channels a campaign sends on today get a tile and a line (MARKETING_CHANNELS); the ad
      // channels stay in the Coming row above, never on the stage. The academy, people and figures
      // are invented and match the other Marketing frames (412 yes, 38 left out, 14 places).
      reach: {
        label:
          "One campaign, Holiday camp is back, waiting to be sent for approval to the 412 guardians who said yes. Lines run from it to push, email, text and a message in the app, then to the academy website and a results card with 14 places booked for AED 17,640.00. Beside them, one guardian's consent on record and the unsubscribe every message carries. 38 people are left out, and it never goes to a child.",
        academy: "Elite Sports Academy",
        now: "now",
        draft: "Draft",
        campaign: "Holiday camp is back",
        when: "21 to 31 Dec · ages 6 to 14",
        yesCount: "412",
        yesLabel: "guardians said yes",
        checks: [
          { kind: "ok", text: "Checked now, and again at send time" },
          { kind: "out", text: "38 left out: no yes on this channel" },
          { kind: "guard", text: "Never to a child, on any channel" },
        ],
        approve: "Send for approval",
        push: {
          label: "Push",
          clock: "9:41",
          date: "Tuesday 1 December",
          body: "Nine days, Monday to Friday, 08:30 to 13:00.",
        },
        email: {
          label: "Email",
          folder: "Inbox",
          rows: [
            {
              from: "Elite Sports Academy",
              time: "09:12",
              subject: "Holiday camp is back: 21 to 31 Dec",
              unread: true,
            },
            {
              from: "Elite Sports Academy",
              time: "Mon",
              subject: "Your November invoice is ready",
            },
          ],
        },
        sms: {
          label: "Text",
          body: "Elite Sports Academy: Holiday camp 21-31 Dec, 08:30-13:00, ages 6-14. Book: go.academorix.com/h7Kc2",
        },
        inApp: {
          label: "In the app",
          body: "Nine days, Monday to Friday, for ages 6 to 14.",
          link: "Book a place",
        },
        record: {
          label: "Consent on record",
          rows: [
            { kind: "email", label: "Email", value: "Yes · 14 Nov", yes: true },
            { kind: "push", label: "Push", value: "Yes · 14 Nov", yes: true },
            { kind: "inApp", label: "In the app", value: "Yes · 14 Nov", yes: true },
            { kind: "sms", label: "Text", value: "No · 2 Oct", yes: false },
          ],
          note: "One guardian's record. Append-only: the latest answer wins.",
        },
        unsubscribe: {
          label: "Unsubscribe",
          body: "In every message: a link in email, STOP in a text, a setting in the app.",
          chip: "One tap, on the record",
        },
        site: {
          label: "Academy website",
          host: "elitesports.academorix.com",
          link: "Book a place",
        },
        results: {
          label: "Results",
          count: "14",
          countLabel: "places booked",
          amount: "AED 17,640.00",
          note: "within 14 days of a message",
        },
        leftOut: "38 left out",
        child: "Under 18: never",
        more: "Also",
      },
    },
    {
      _type: "moduleOverview",
      _key: "campaigns",
      anchor: "campaigns",
      eyebrow: "Overview",
      title: "Campaigns that respect a yes",
      lede: "Build an audience from your own records, write the message once for each channel and send it. Academorix leaves out anyone under 18 and anyone without a yes on that channel, and every message carries its own way out.",
      figures: [
        {
          title: "Audiences from your own records",
          body: "Teams, branches, ages and programmes in. People under 18 and anyone without a yes are never counted.",
          shot: shot(
            "marketing-campaigns-1",
            1600,
            562,
            "The audience builder: five saved audiences with their rules and how many people each one matches",
          ),
        },
        {
          title: "Write once for every channel",
          body: "Email, text and push in one place, with a preview and a test sent only to you.",
          shot: shot(
            "marketing-campaigns-2",
            1600,
            1131,
            "The text part of a campaign: the allowance left this month, the English text with its opt-out line, and the cost in message parts for each language",
          ),
        },
        {
          title: "See what each campaign brought in",
          body: "Reach by channel, then the registrations and payments that followed within 14 days.",
          shot: shot(
            "marketing-campaigns-3",
            1600,
            673,
            "From delivery to results for a sent campaign: delivered, opened, clicked, then the registrations and purchases that followed within 14 days",
          ),
        },
      ],
    },
    {
      _type: "growSplit",
      _key: "consent",
      anchor: "audiences-and-consent",
      eyebrow: "Consent",
      title: "A promotion nobody agreed to costs you a family",
      pain: {
        label: "The pain",
        text: "A coach texts a promotion from a personal phone to everyone in the group. A parent who never agreed complains, and nobody can show who said yes.",
      },
      provides: {
        label: "What Academorix provides",
        text: "Academorix keeps one ledger of every yes and no, checks it when you build the audience and again when the message sends, and holds large sends for a second person.",
      },
      checks: [
        "Never sent to a child, whatever the filter",
        "An imported list is not a yes until the person confirms",
        "A campaign above 200 recipients waits for a second person",
        "Quiet hours from 21:00 to 08:00 and a weekly cap",
      ],
      scene: "bleed",
      shot: shot(
        "marketing-consent",
        1600,
        1149,
        "The consent ledger: opted-in counts per channel and the newest lines, each with when, who, channel, value, source, text version and who recorded it",
      ),
      phoneShot: shot(
        "marketing-consent-phone",
        1110,
        903,
        "The consent ledger with opted-in counts per channel and the newest lines",
      ),
    },
    {
      _type: "moduleOverview",
      _key: "journeys",
      eyebrow: "Overview",
      title: "Keep families coming back",
      lede: "Journeys send the welcome and the trial follow-up on their own, and referrals turn happy families into the next enquiry. Both obey the same consent and quiet hours as a campaign.",
      layout: "two",
      figures: [
        {
          title: "Automations that send for you",
          body: "A trigger, a wait and a message: welcome a new family or follow up a trial, with the same checks before every send.",
          shot: shot(
            "marketing-journeys-1",
            1600,
            1214,
            "Automations: the trial follow-up journey with its trigger, a two-day wait, the checks before every message and a push and email",
          ),
        },
        {
          title: "Referrals and rewards",
          body: "Families invite a friend and you reward both, from the app.",
          shot: shot(
            "marketing-journeys-2",
            1600,
            698,
            "Referrals and rewards: families who referred a friend and the rewards given",
          ),
        },
      ],
    },
    {
      _type: "moduleOverview",
      // No social posting here (ACA-2970): Marketing does not post to social channels. The one
      // social share is Community's, through the academy's own Buffer key, and it is not Marketing.
      _key: "numbers",
      anchor: "numbers",
      eyebrow: "Overview",
      title: "Website and ad numbers, next to your campaigns",
      lede: "Each one is read-only next to your enquiries, so you see what brought a family in.",
      layout: "two",
      figures: [
        {
          title: "Website and sign-up analytics",
          body: "Cookieless visit counts, from the first visit to a paid member.",
          shot: shot(
            "marketing-next-2",
            1600,
            766,
            "Website and sign-up totals: 4,820 visits, 16 trial bookings, 9 registrations and 7 purchases",
          ),
        },
        {
          title: "The Ads app",
          body: "Coming. Ad results beside your own numbers, with only families who said yes to ads in an audience. We are building it and have no date to share yet.",
          shot: shot(
            "marketing-next-3",
            1600,
            649,
            "The Ads audience: 214 guardians and adult athletes who said yes to ads, when it was last sent to Meta and Google, and the 104 left out",
          ),
        },
      ],
    },
    {
      _type: "growWorks",
      _key: "works",
      title: "Works with",
      // Google Analytics is Coming like the ad channels (lt5, ACA-2971): no academy can enter its
      // own GA4 measurement id (no such setting in the console, the sites or settings), and the
      // only GA4 path is Academorix's own sign-up conversions on the platform id, which is empty in
      // production (services/platform/service-kit/env-config.ts AD_CONVERSIONS, services/academorix/marketing/src/modules/conversions/listeners/ad-conversions.listener.ts).
      lede: "Each connection names the provider; you keep your own accounts. Google Analytics and the ad channels are coming. Works with, not endorsed by.",
      tiles: [
        { name: "Google Analytics", coming: true },
        { name: "Meta", coming: true },
        { name: "TikTok", coming: true },
      ],
    },
    {
      _type: "growList",
      _key: "ads",
      anchor: "ads",
      eyebrow: "Ads",
      // Off sale until it connects something (CTO 28 Nov): Coming, in the future tense, with no
      // price and nothing to switch on.
      status: "coming",
      title: "Ad results beside your own numbers",
      lede: "Coming: the Ads connector is not on sale yet. We are building it and have no date to share yet. When it opens, this is what it will do.",
      rows: [
        {
          title: "One view across your ad accounts",
          body: "Spend, trial bookings, registrations and cost per registration for each ad platform",
        },
        {
          title: "Audiences will go out as hashes",
          body: "Email and mobile will be sent as one-way hashes, only for people who said yes, and never for an athlete under 18",
          icon: "shield",
        },
        {
          title: "Left-out people will be counted",
          body: "You will see how many were left out and why before anything leaves Academorix",
          icon: "check",
        },
      ],
    },
    {
      _type: "growList",
      _key: "analytics",
      anchor: "website-analytics",
      eyebrow: "Website analytics",
      title: "Which campaign filled the trial",
      lede: "See visits, trial bookings and registrations from your academy website next to the campaign that sent the family there.",
      rows: [
        {
          title: "Visits, trial bookings and registrations",
          body: "From your academy website, next to the campaign that brought them",
        },
        {
          title: "Cookieless visit counts",
          body: "No banner needed for the numbers, and nothing that follows a child around the web",
          icon: "check",
        },
        {
          title: "Short links and QR codes",
          body: "Put one on a poster and see how many families scan it",
          icon: "check",
        },
      ],
    },
    {
      _type: "moduleChecklist",
      _key: "checklist",
      eyebrow: "Built for how you work",
      title: "Everything a marketer at an academy needs, nothing a parent did not agree to",
      layout: "rows",
      groups: [
        {
          title: "Send with consent",
          icon: "check",
          items: [
            { text: "Every yes and no kept on the record" },
            { text: "Adults and guardians only, never a child" },
            { text: "Consent checked twice, at audience and at send" },
            { text: "An unsubscribe in every message" },
            { text: "Imported lists wait for a confirmed yes" },
            { text: "Quiet hours and a weekly message cap" },
          ],
        },
        {
          title: "Reach people where they are",
          icon: "mail",
          items: [
            { text: "Email, push and text from one composer" },
            { text: "Preview and a test sent only to you" },
            { text: "English, Arabic and Russian wording" },
            { text: "Text cost shown in message parts" },
            { text: "In-app messages: inbox card, app banner, website bar" },
          ],
        },
        {
          title: "Grow and measure",
          icon: "chartLine",
          items: [
            { text: "Saved audiences you reuse" },
            { text: "Automations: trigger, wait, send" },
            { text: "Results with registrations and payments within 14 days" },
            { text: "Short links and QR codes" },
            { text: "Referrals and rewards in the app" },
            { text: "Templates and a second approver above 200 people" },
          ],
        },
        {
          title: "Ads, reviews and search",
          icon: "megaphone",
          items: [
            { text: "The Ads app and hashed audiences", ...comingStatusOf("ads_connector") },
            { text: "Website and sign-up analytics" },
            { text: "Reviews inbox and reply drafts" },
            { text: "Search visibility" },
            { text: "Showcase studio for match clips", ...comingStatusOf("showcase") },
          ],
        },
      ],
    },
    {
      _type: "growCase",
      _key: "case",
      cardLabel: "Sample · Elite Sports Academy",
      caseTitle: "One offer, sent to the families who said yes",
      caseStyle: "display",
      body: "Mariam Saleh, the academy admin, builds an audience of active families and writes the autumn offer once for email, text and push. The audience is above 200 people, so Khalid Al Mansoori, the owner, approves it before it goes.",
      rows: [
        {
          term: "Audience",
          text: "Active families, all branches, with a yes on at least one channel",
        },
        { term: "Checks", text: "Guardians and adult athletes only, quiet hours kept" },
        {
          term: "Afterwards",
          text: "Reach by channel, then registrations and payments within 14 days",
        },
        { term: "Never", text: "A child's name in a message, or a send without a yes" },
      ],
      stats: [
        { label: "Recipients", value: "655", note: "people" },
        { label: "Delivered", value: "1,194", note: "98% of 1,213 sent" },
        { label: "Opened", value: "342", note: "35% of email and push" },
        { label: "Clicked", value: "112", note: "9% of delivered" },
      ],
      shot: shot(
        "marketing-case",
        1600,
        1360,
        "Sample results of the Autumn term offer campaign for Elite Sports Academy: recipients, delivered, opened, clicked and registrations",
      ),
    },
    { _type: "growNext", _key: "next" },
    closing(
      "Marketing",
      "See it with your own academy",
      undefined,
      "We show you the product on a practice academy set up with your sports, then answer your questions.",
    ),
  ],
};

/* ====================================================================================== REPORTS */

const REPORTS: PageDoc = {
  _type: "page",
  _id: "page.product-reports",
  slug: "product-reports",
  path: "/product/reports",
  title: "Reports and dashboards",
  seo: {
    title: "Reports and dashboards",
    description:
      "Every role opens on a dashboard of live figures, each with the time it was worked out, and a library of reports to read, export and schedule sits behind it.",
  },
  sections: [
    {
      _type: "growHero",
      _key: "hero",
      eyebrow: "Reports and dashboards",
      title: "Know how the month went before anyone tells you",
      titleMark: "before",
      markStyle: "slab",
      body: "Every role opens on a dashboard of live figures, each with the time it was worked out. A library of reports to read, export and schedule sits behind it, and the same page can run on the reception wall.",
      ctas: [DEMO, { label: "See pricing", href: "/pricing" }],
      chips: [
        { label: "Dashboards by role", href: "#dashboards-by-role", icon: "chart" },
        { label: "Reports", href: "#reports", icon: "file" },
        { label: "Exports", href: "#exports", icon: "layers" },
      ],
      shot: shot(
        "reports-hero",
        1600,
        1410,
        "An owner dashboard for the sample Elite Sports Academy with a role switcher for Owner, Finance, Coach and Front desk, a tile for staff cover gaps being dropped into place, an attendance chart and a weekly report sent by email",
      ),
      phoneShot: shot(
        "reports-hero-phone",
        1050,
        1983,
        "The owner dashboard with its figures, the attendance chart and the weekly report sent by email",
      ),
    },
    {
      _type: "moduleOverview",
      _key: "dashboards",
      anchor: "dashboards-by-role",
      eyebrow: "Overview",
      title: "A dashboard for every role",
      lede: "Owners, finance, coaches and the front desk each open on their own dashboard. Change yours, reset it to the default, or set it for everyone in a role. Each widget says when it was worked out.",
      figures: [
        {
          title: "The owner's overview",
          body: "Athletes, attendance, money collected against billed and what is overdue, for one branch or all of them.",
          shot: shot(
            "reports-dashboards-1",
            1600,
            510,
            "The owner's overview: athletes active, attendance over 30 days, collected against billed, overdue and new registrations, each with its change",
          ),
        },
        {
          title: "One dashboard per role",
          body: "Finance, coach and front desk each open on theirs. Editing never shows anyone more than their role may see.",
          shot: shot(
            "reports-dashboards-2",
            1600,
            1204,
            "The dashboard per role: overview, finance, marketing, enrolment, analytics, coach, front desk and medical, who each opens first for and its main button",
          ),
        },
        {
          title: "The same page on the wall",
          body: "Kiosk mode puts a dashboard on the reception screen, with the coaches who are on duty.",
          shot: shot(
            "reports-dashboards-3",
            1600,
            844,
            "A reception wall screen in kiosk mode: sessions on now and next with the coach on duty, today's attendance and a closure notice",
          ),
        },
      ],
    },
    {
      _type: "growSplit",
      _key: "month",
      eyebrow: "The month in one place",
      title: "Stop reading the month from five tools",
      pain: {
        label: "The pain",
        text: "The register holds the attendance, an invoice tool holds the fees and a chat holds the leads. Nobody adds them up until the end of term, and then the numbers disagree.",
      },
      provides: {
        label: "What Academorix provides",
        text: "Every figure comes from the live records with the time it was worked out beside it. Dashboards add money up per currency, and a weekly digest tells each person only what they may see.",
      },
      checks: [
        "A dashboard per role, with defaults you can set",
        "Figures stamped with when they were worked out",
        "A weekly digest for families, coaches and owners",
        "Never a figure outside a person's reach",
      ],
      scene: "bleed",
      shot: shot(
        "reports-digest",
        1600,
        1120,
        "The weekly digest a family receives: sessions, what to pay, what to sign and notes from the coaches",
      ),
      phoneShot: shot(
        "reports-digest-phone",
        1110,
        903,
        "The weekly digest a family receives, with the week's sessions",
      ),
    },
    {
      _type: "moduleOverview",
      _key: "reports",
      anchor: "reports",
      eyebrow: "Overview",
      title: "Reports you can read, export and schedule",
      lede: `A report is a saved question with filters, totals and the change from the period before. Full reports come with ${pro.name} and above, and export with ${business.name} and above.`,
      figures: [
        {
          title: "A library of reports",
          body: "Attendance, money, enrolment and safety counts, each with filters and a view of your own.",
          shot: shot(
            "reports-library-1",
            1600,
            1378,
            "The reports catalogue: starred reports, then the attendance group with each report and what it answers",
          ),
        },
        {
          anchor: "exports",
          title: "Read it, then export it",
          body: "CSV, Excel or PDF of exactly what you see. The export is recorded with who took it and how many rows.",
          shot: shot(
            "reports-library-2",
            1059,
            633,
            "The export menu of a report: CSV, Excel or PDF of what you see, recorded with your name, the filters and the row count",
          ),
        },
        {
          title: "On your inbox on Monday",
          body: "Schedule a report by email to the people who need it, with the filters you chose.",
          shot: shot(
            "reports-library-3",
            1600,
            1180,
            "Scheduled reports: each report, how often it is sent and its last result, one failed with a button to send it now",
          ),
        },
      ],
    },
    {
      _type: "moduleOverview",
      _key: "on-the-way",
      eyebrow: "Overview",
      title: "Dashboards for enrolment and marketing, and a Studio to build your own",
      lede: "Dashboard Studio lets you build a dashboard from the widget kit and share it with a role.",
      layout: "two",
      figures: [
        {
          title: "Enrolment dashboard",
          body: "Leads, trials, places and the waiting list for whoever runs the front of the funnel.",
          shot: shot(
            "reports-next-1",
            1600,
            467,
            "The enrolment dashboard figures: open leads, trials in the next 7 days, offers waiting for an answer, the waiting list and places left",
          ),
        },
        {
          title: "Marketing dashboard",
          body: "New leads, conversion and visits next to your campaign results.",
          shot: shot(
            "reports-next-2",
            1600,
            469,
            "The marketing dashboard figures: new leads, trial bookings, registrations from leads and conversion, each with its change",
          ),
        },
      ],
    },
    {
      _type: "moduleChecklist",
      _key: "checklist",
      eyebrow: "Built for how you work",
      title: "One set of figures for the owner, finance, coaches and the desk",
      layout: "rows",
      groups: [
        {
          title: "Dashboards",
          icon: "chart",
          items: [
            { text: "A dashboard for each role, with defaults" },
            { text: "Owner overview with a branch switch and safety counts" },
            { text: "Edit mode with a widget kit" },
            { text: "A new dashboard, shared with a role" },
            { text: "Reset to the default, or set it for the role" },
            { text: "Kiosk mode for the reception wall" },
          ],
        },
        {
          title: "Reports",
          icon: "file",
          items: [
            { text: "A reports index with filters and saved views" },
            { text: "Full reports", plan: PLUS("pro") },
            { text: "Export to CSV, Excel or PDF", plan: PLUS("business") },
            { text: "Scheduled reports by email" },
            { text: "Every export recorded: who, format, rows" },
            { text: "Finance reports in your currency, at each payment's frozen rate" },
          ],
        },
        {
          title: "Read it your way",
          icon: "eye",
          items: [
            { text: "A weekly digest for families, coaches and owners" },
            { text: "A term review for each athlete" },
            { text: "Figures stamped with when they were worked out" },
            { text: "An Assistant brief on the owner overview" },
            { text: "English, Arabic and Russian" },
            { text: "Dashboards keep money per currency" },
          ],
        },
        {
          title: "Dashboards and budgets",
          icon: "layers",
          items: [
            { text: "Enrolment dashboard" },
            { text: "Marketing dashboard" },
            { text: "Dashboard Studio" },
            { text: "Budgets against the ledger" },
            { text: "Where members are, on a dashboard" },
          ],
        },
      ],
    },
    {
      _type: "growCase",
      _key: "case",
      cardLabel: "Sample · Elite Sports Academy",
      caseTitle: "The Monday read, before the first coffee",
      caseStyle: "display",
      body: "Khalid Al Mansoori, the owner, opens Overview and sees attendance, money collected against billed and what is overdue, each with the time it was worked out. Mariam Saleh, the admin, schedules the attendance report to reach them both on Monday.",
      rows: [
        { term: "Opens on", text: "Overview, one branch or all three" },
        { term: "Reads", text: "Attendance, collected against billed, overdue, with its time" },
        {
          term: "Schedules",
          text: "The attendance report by email, every Monday at 08:00",
        },
        { term: "Never sees", text: "A figure outside their role's reach" },
      ],
      shot: shot(
        "reports-case",
        1600,
        1505,
        "The sample scheduled reports for Elite Sports Academy: the Monday attendance report to the owner and admin",
      ),
    },
    { _type: "growNext", _key: "next" },
    closing(
      "Reports and dashboards",
      "See your own month, live",
      undefined,
      "We show you the dashboards on a practice academy set up with your sports, then answer your questions.",
    ),
  ],
};

/* ========================================================================================= APPS */

/**
 * The Apps page (ACA-2608; boards AppsStoreLanding, Dark and Phone P1-P2, canvas v94;
 * apps/academorix/docs/src/internal/standards/ui.md "Landing Apps page"): a short overview that sends people to the store at
 * apps.academorix.com, one `appsLanding` section. Words only: the shelf's prices and total, the cards'
 * fragments, the strip's partners and the band's counts come from the catalogue and the price book
 * when the page renders, and the apps' names, status words and price lines are the store home's.
 * Every add-on's price stays on the pricing page (`/pricing/add-ons`, D4); the links to the store
 * follow the store's production switch.
 */
const APPS: PageDoc = {
  _type: "page",
  _id: "page.product-apps",
  slug: "product-apps",
  path: "/product/apps",
  title: "Apps and integrations",
  seo: {
    title: "Apps and integrations",
    description:
      "Apps is the store inside your console: switch on an add-on, choose the service it works with, and it lands on the Academorix invoice you already get, at one price every month, in AED.",
  },
  sections: [
    {
      _type: "appsLanding",
      _key: "apps",
      hero: {
        eyebrow: "Apps and integrations",
        title: "Add what you need, on one bill",
        titleMark: "one bill",
        lede: `Apps is the store inside your console. Switch on an add-on, choose the service it works with, and it lands on the Academorix invoice you already get, at one price every month, in ${CURRENCY}.`,
        demo: { label: "Book a demo", href: DEMO_HREF },
        store: "Open the Apps store",
        notes: {
          price: `One price every month, in ${CURRENCY}`,
          ask: "Staff ask, an owner decides",
        },
      },
      shelf: {
        plan: "pro",
        apps: [
          { _key: "own-domain", app: "own-domain", on: true },
          { _key: "email-sender", app: "email-sender", on: true },
          { _key: "white-label", app: "white-label" },
          { _key: "google-calendar", app: "google-calendar" },
          { _key: "unifonic", app: "unifonic" },
          { _key: "live-streaming", app: "live-streaming" },
        ],
        total: "Your add-ons, a month on {plan}",
        label: "{count} apps on the shelf. Switched on: {names}, {total} a month on {plan}.",
        labelNone: "{count} apps on the shelf.",
      },
      cards: {
        anchor: "marketplace",
        title: "How Apps works",
        lede: "The store is in your console. Every app shows its price and what it reads before anyone adds it.",
        search: {
          title: "Find it by what you need",
          body: "Categories, and a search that knows services by name.",
          query: "Odoo",
          foot: "Search knows the services inside each app",
        },
        price: {
          title: "The price comes first",
          body: `A month, in ${CURRENCY}, before you add it, for the plan you are on.`,
          app: "email-sender",
        },
        request: {
          title: "Staff ask, an owner decides",
          body: "Paid apps wait for an owner. No app reads medical, safeguarding or messages.",
          app: "email-sender",
          photo: "img-035",
          name: "Mariam",
          asks: "{name} asks for {app}",
          who: "Mariam Saleh, admin · today 10:12",
          waiting: "Waiting for you",
          priceOn: "Price on {plan}",
          review: "Review and add",
          decline: "Decline",
        },
      },
      band: {
        eyebrow: "The Apps store",
        title: "Every app, with its price and permissions",
        body: `Browse the store before you sign in. {apps} apps in {categories} categories, priced in ${CURRENCY}.`,
        action: "Open the Apps store",
      },
    },
  ],
};

/* ======================================================================================== SETUP */

const ONBOARDING = (plan: AcademyPlanId) => price(`addon.guided_onboarding.${plan}`);

const SETUP: PageDoc = {
  _type: "page",
  _id: "page.product-setup",
  slug: "product-setup",
  path: "/product/setup",
  title: "Set up and switch",
  seo: {
    title: "Set up and switch",
    description:
      "Send the roster you already have: Academorix checks every row first, your staff set up in a quiet academy with a practice copy to try, and families hear nothing until you go live.",
  },
  sections: [
    {
      _type: "growHero",
      _key: "hero",
      eyebrow: "Set up and switch",
      eyebrowNote: "On every plan",
      title: "Leave the spreadsheet. Keep every row.",
      titleMark: "Keep every row.",
      markStyle: "ink",
      body: "Send the roster you already have. Academorix checks every row first, shows what needs a fix and adds nothing until it is right. Your staff set up in a quiet academy, and families hear nothing until you go live.",
      ctas: [DEMO, TRIAL],
      note: `The trial runs on ${ACADEMY_PLANS[TRIAL_PLAN].name} and needs no card.`,
      shot: shot(
        "setup-hero",
        1600,
        1465,
        "A spreadsheet of 148 rows turning into the roster: columns matched to Academorix fields, each marked matched or check, and 145 athletes added with their guardians linked while one row waits for a fix",
      ),
      phoneShot: shot(
        "setup-hero-phone",
        1050,
        1284,
        "Columns of athletes-november.xlsx matched to Academorix fields, checked before anything is saved",
      ),
    },
    {
      _type: "moduleSays",
      _key: "says",
      items: [
        {
          title: "Checked first",
          body: "A dry run lists every problem per row. Nothing is added until the file is right.",
        },
        {
          title: "Quiet until live",
          body: "Staff work as normal. Invitations, messages and card payments wait for you.",
        },
        {
          title: "Practise first",
          body: "A practice academy with invented children, to try every task before families see it.",
        },
      ],
    },
    {
      _type: "growSteps",
      _key: "flow",
      eyebrow: "How it goes",
      title: "From file to live, in the order the product wants",
      lede: "Steps run side by side in set-up mode, so registers can start while imports and payments finish. One readiness check opens the academy.",
      items: [
        {
          title: "Choose how to start",
          body: "Import, sample data or start empty. Switch any time.",
        },
        {
          title: "Import your lists",
          body: "Athletes, guardians, staff and teams, checked before anything is written.",
        },
        {
          title: "Set up beside it",
          body: "A checklist on Home. Staff work as normal while families hear nothing.",
        },
        { title: "Practise", body: "A practice academy with invented children, for every task." },
        { title: "Check, then go live", body: "One readiness check, then one deliberate click." },
      ],
    },
    {
      _type: "moduleOverview",
      _key: "import",
      anchor: "import",
      tone: "muted",
      headLayout: "stack",
      eyebrow: "Import",
      title: "Bring the file you have",
      lede: "Athletes, guardians, staff and teams come in from one workbook, or from a CSV for each list. Match your columns once, see every problem before anything is written, and add the rest in one go.",
      link: {
        label: "Import, export and print, in Enrolment and people",
        href: "/product/enrolment",
      },
      figures: [
        {
          title: "Match your columns",
          body: "Your column on the left, our field on the right. Names that agree match by themselves, and dates are read day first or month first, as you say.",
          shot: shot(
            "setup-import-1",
            1600,
            1839,
            "Import step 2 of 5: six columns of the athletes workbook, each with its sample, our field and Matched, Check or Left out, a day-first or month-first question, and Back or Check the rows",
          ),
        },
        {
          title: "See every problem first",
          body: "Every row is checked and nothing is written. Fix a row in place, or download the rows to fix. An athlete under 18 needs a guardian.",
          shot: shot(
            "setup-import-2",
            1600,
            1245,
            "Import step 3 of 5: four problems found (a birth date in the future, athletes under 18 with no guardian, an unknown team and likely duplicates), each with its fix, the rows to fix to download, a button to add 145 athletes and its progress bar",
          ),
        },
        {
          title: "Take any list back out",
          body: "Export to CSV, Excel or PDF, or print the same view. The file says it holds personal data, so you keep it somewhere safe.",
          shot: shot(
            "setup-import-3",
            1452,
            1284,
            "The export dialog: this view, the selected rows or everything; as shown or all you may see; CSV, Excel or PDF; a note that the file holds personal data, and Start export",
          ),
        },
      ],
      footnote:
        "Sample data: an athletes workbook of 148 rows. The import runs the same five steps for every list: upload, map, validate, confirm, complete.",
    },
    {
      _type: "moduleChecklist",
      _key: "checklist",
      eyebrow: "What comes across",
      title: "Everything a spreadsheet holds, and what is checked on the way",
      layout: "rows",
      marker: "check",
      groups: [
        {
          title: "Bring in",
          icon: "database",
          note: "Lists you already keep",
          items: [
            { text: "Athletes, guardians, staff and teams from one workbook" },
            { text: "Athletes and guardians as CSV, with a template to download" },
            { text: "Columns matched for you, dates read day first or month first" },
            { text: "Photos only where a guardian has agreed" },
            { text: "Past sessions and attendance, kept silent" },
            { text: "Memberships, opening balances and expenses" },
          ],
        },
        {
          title: "Check first",
          icon: "search",
          note: "Nothing is written yet",
          items: [
            { text: "A dry run that lists every problem per row" },
            {
              text: "Future birth dates, under 18 with no guardian, unknown teams and likely duplicates",
            },
            { text: "Room on your plan checked for the whole file" },
            { text: "A retry returns the first result, so nothing is added twice" },
            { text: "Rows to fix, ready to download" },
            { text: "One audit line with counts, never names" },
          ],
        },
        {
          title: "Stay quiet",
          icon: "clock",
          note: "Until you go live",
          items: [
            { text: "Family invitations held, then sent at go live" },
            { text: "Messages and reminders held, and you send or discard each one" },
            { text: "Card payments in test mode, test payments cleared at go live" },
            { text: "Staff work as normal: registers, schedule and imports" },
            { text: "A set-up strip on every page, so nobody forgets" },
            { text: "Settings stay open in every mode" },
          ],
        },
        {
          title: "Take it back",
          icon: "key",
          note: "Your data stays yours",
          items: [
            { text: "Export any list to CSV, Excel or PDF" },
            { text: "Print the same view on paper" },
            { text: "Read-only if you stop paying, with all data kept" },
            { text: "Academy close, with an erasure certificate" },
            { text: "Personal data hosted in Helsinki, Finland, for now" },
            { text: "Delete your account whenever you decide, and it is erased within 30 days" },
          ],
        },
      ],
    },
    {
      _type: "growSplit",
      _key: "assistant",
      tone: "muted",
      eyebrow: "The Assistant",
      title: "Old exports tidied by a draft you confirm",
      lede: "Exports from an older system rarely line up. The Assistant reads your column names, drafts the fixes for dates of birth, duplicates and spellings, and shows them as a draft. You read it, then confirm.",
      checks: [
        "It reads column names, never the families' details",
        "Nothing changes until you confirm the draft",
        "On from day one for every academy, and not used to train models",
      ],
      files: {
        label: "Start from the files they all export",
        items: ["Microsoft Excel", "Google Sheets", "CSV"],
      },
      links: [{ label: "How the Assistant works with your data", href: "/ai" }],
      scene: "tray",
      shot: shot(
        "setup-assistant",
        1600,
        1016,
        "The Add athletes step in progress with 8 rows still to fix, and the Assistant's draft to fix them: 5 dates of birth from last season's register and 3 duplicates merged, nothing changed until you confirm",
      ),
    },
    {
      _type: "growSplit",
      _key: "guided",
      eyebrow: "Guided set-up",
      title: "Home tells you what is left",
      lede: "The set-up card lists the steps, and the system decides which are done: nothing is ticked by hand. Each step opens the right page, with the Assistant ready to draft the next one.",
      checks: [
        "Choose how to start: import, sample data or empty",
        "Secure the owner account with a passkey or a second step first",
        "Staff are invited by role and see a first run made for their job",
        "Your crest and colours, free on every plan",
        "Codes for coaches and families to join the app",
      ],
      links: [
        { label: "Branding and white label", href: "/white-label" },
        { label: `Pricing and the ${TRIAL_DAYS_TOKEN}-day trial`, href: "/pricing" },
      ],
      scene: "tray",
      flip: true,
      shot: shot(
        "setup-guided",
        1600,
        1694,
        "Choose how to start: import your data, start with sample data or start empty; and the set-up card on Home with 2 of 6 steps done, each of the six steps with its state and its button",
      ),
      phoneShot: shot(
        "setup-guided-phone",
        1359,
        4281,
        "Choose how to start: import your data, start with sample data or start empty; and the set-up card on Home with 2 of 6 steps done, each step with its state and its button",
      ),
    },
    {
      _type: "moduleOverview",
      _key: "mode",
      tone: "muted",
      headLayout: "stack",
      eyebrow: "Set-up mode",
      title: "A quiet academy, until you say go",
      lede: "Everything you add is real and stays as it is when you go live. Until then, nothing reaches families or athletes, and card payments stay in test mode.",
      figures: [
        {
          title: "Held, not lost",
          body: "Messages and reminders to families wait. Staff get theirs now, and at go live you send or discard each one.",
          shot: shot(
            "setup-mode-1",
            1152,
            1053,
            "A message held until go live: 14 families get it when you go live, staff have it now, with send a test, edit and discard",
          ),
        },
        {
          title: "Test payments, cleared at go live",
          body: "Cards run in Stripe test mode while you set up. Nothing moves, nothing is counted, and the invoice goes back to Due at go live.",
          shot: shot(
            "setup-mode-2",
            1152,
            1053,
            "A test payment on an invoice: Stripe test mode, money moved none, cleared at go live",
          ),
        },
        {
          title: "Preview as a family",
          body: "See the family app as one family sees it, with the held message and a test payment, before anyone is invited.",
          shot: shot(
            "setup-mode-3",
            1152,
            1053,
            "Preview as a family: the family app home with the next session, November fees and a held message",
          ),
        },
      ],
    },
    {
      _type: "growSplit",
      _key: "practice",
      anchor: "practice-academy",
      tone: "night",
      layout: "stack",
      eyebrow: "Practice academy",
      title: "Try it with invented children first",
      lede: "Take a register, message a team, record a payment at the desk, register an athlete, release a child at pickup and report an incident, all on sample data. Reset it before the next group trains.",
      shot: {
        ...shot(
          "setup-practice",
          1600,
          748,
          "The practice academy: a striped strip saying sample data, nothing is ever sent or charged, six things to practise with two done, sample people, and what is never done from here",
        ),
        theme: "dark",
      },
      figures: [
        {
          title: "One click to make it",
          body: "A copy of your branches, teams, season and settings, with invented athletes, families and invoices. None of your real people.",
          shot: {
            ...shot(
              "setup-practice-1",
              1152,
              1173,
              "Create a practice academy in one click: a copy of your branches, teams, season and settings with invented athletes, families and invoices",
            ),
            theme: "dark",
          },
        },
        {
          title: "Nothing leaves, nothing is charged",
          body: "Messages stay in the practice inbox, cards take test numbers only, invitations are shown and never sent.",
          shot: {
            ...shot(
              "setup-practice-2",
              1152,
              1173,
              "Never from here: messages kept in the practice inbox, test cards only, invitations never sent, API keys and webhooks off; and a card payment that takes a test card only",
            ),
            theme: "dark",
          },
        },
        {
          title: "Copy the set-up to live",
          body: "Pick the parts, see every change, and undo the copy for 24 hours. People, money and files are never copied.",
          shot: {
            ...shot(
              "setup-practice-3",
              1152,
              1173,
              "Copy set-up to live: structure, settings, price lists and templates, with people, money and files never copied",
            ),
            theme: "dark",
          },
        },
      ],
    },
    {
      _type: "growSplit",
      _key: "go-live",
      anchor: "go-live",
      layout: "stack",
      eyebrow: "Go live",
      title: "The system checks. You press the button.",
      lede: "Before an academy opens, the readiness check looks at what families, money and safety need. Fix what blocks, decide on the rest, then confirm once.",
      checks: [
        "Blockers block; lines worth fixing can be skipped, with your name and a reason",
        "Safety lines are never skipped, for any role",
        "Each line opens the exact page to fix, and is checked again when you return",
        "Owners and admins confirm, and the audit log records it",
        "Family invitations go out, cards switch to live and the set-up strip leaves every page",
      ],
      shot: shot(
        "setup-golive",
        1600,
        801,
        "The go-live readiness check grouped by payments, safety, messages and people, and the Go live now dialog: 118 family invitations sent, cards switched to live and the 23 held messages sent or discarded",
      ),
    },
    {
      _type: "growSplit",
      _key: "history",
      tone: "muted",
      eyebrow: "Switching from another system",
      title: "Your history comes too",
      lede: "Export the old system as a spreadsheet and bring it in the same way. Past sessions and attendance follow, up to ten years back, marked as imported and silent: nobody is notified, nothing is charged and no absence streaks start.",
      checks: [
        "Imported history: sessions first, then attendance marks",
        "A session already imported is skipped, so a retry is safe",
        "Imports are owner-only and recorded in the audit log",
      ],
      links: [{ label: "Schedule and attendance", href: "/product/schedule" }],
      scene: "tray",
      shot: shot(
        "setup-history",
        1600,
        799,
        "Imported history: sessions and attendance from before the academy moved, marked Imported, with nobody notified and nothing charged",
      ),
    },
    {
      _type: "growCards",
      _key: "help",
      anchor: "guided-onboarding",
      eyebrow: "Help along the way",
      title: "Company, when you want it",
      lede: "The import, the practice academy and the readiness check are yours from the first day. People help where the plan says so, and guided onboarding is an add-on.",
      variant: "features",
      items: [
        {
          icon: "rocket",
          title: "Guided onboarding",
          body: `We import your data with you and run two trainings. It is an add-on, and ${enterprise.name} includes it.`,
        },
        {
          icon: "book",
          title: "Help centre and the Assistant",
          body: "Guides for every step in the help centre, and the Assistant in nine fixed places, answering with its sources.",
        },
        {
          icon: "persons",
          title: "Support that grows with your plan",
          body: `Email on ${starter.name}, chat on ${pro.name}, priority on ${business.name} and a named manager on ${enterprise.name}.`,
        },
      ],
    },
    {
      _type: "moduleFaq",
      _key: "faq",
      tone: "muted",
      eyebrow: "Before you move",
      title: "The questions owners ask",
      lede: "The short answers, in the product's own words.",
      items: [
        {
          q: "Will we lose any data when we move?",
          a: "Nothing is written until every row you send is valid. Rows with problems are listed and can be downloaded, and rows already added are skipped when you run the import again, so nothing is added twice.",
        },
        {
          q: "How long does it take?",
          a: "As long as your lists take to tidy. A whole file is checked in one go, and staff can work in set-up mode while imports and payments finish. One readiness check opens the academy when you are ready.",
        },
        {
          q: "Do families hear anything while we set up?",
          a: "No. In set-up mode invitations, messages and reminders are held and card payments stay in test mode. At go live you send or discard each held message.",
        },
        {
          q: "Can our staff try it first?",
          a: "Yes. A practice academy copies your branches, teams, season and settings with invented athletes, families and invoices. Nothing leaves it, nothing is charged, and you reset it before the next group trains.",
        },
        {
          q: "We use another system, not a spreadsheet.",
          a: "Export it as a spreadsheet or a CSV and bring it in the same way. The Assistant reads your column names and drafts the fixes for you to confirm. Imported history of past sessions and attendance comes in the same way.",
        },
        {
          q: "What does set-up cost?",
          a: `The import, the practice academy and the readiness check are on every plan. Guided onboarding, where we import your data with you and run two trainings, is a one-off add-on: ${ONBOARDING("starter")} on ${starter.name} (${ADD_ONS.guided_onboarding.variants?.starter ?? "light"}) and ${ONBOARDING("pro")} on ${pro.name} and ${business.name}. ${enterprise.name} includes it.`,
        },
        {
          q: "Can we leave?",
          a: "Yes. Export any list to CSV, Excel or PDF whenever you like. If you stop paying, the academy turns read-only with all data kept, and closing the academy ends with an erasure certificate.",
        },
      ],
    },
    {
      _type: "moduleRelated",
      _key: "related",
      title: "Where each step lives",
      linkLabel: "Open",
      items: [
        {
          title: "Enrolment and people",
          body: "Import, leads, registration and households",
          href: "/product/enrolment",
        },
        {
          title: "Branding and white label",
          body: "Your crest, colours and look, free on every plan",
          href: "/white-label",
        },
        { title: "Branches", body: "Copy the set-up to a second site", href: "/product/branches" },
        {
          title: "Pricing",
          body: `Plans, add-ons and the ${TRIAL_DAYS_TOKEN}-day trial`,
          href: "/pricing",
        },
        {
          title: "Academorix AI",
          body: "Import fixes, and the Assistant everywhere",
          href: "/ai",
        },
      ],
    },
    { _type: "growNext", _key: "next" },
    closing("Set up and switch", "Start with the file you already have", "already have"),
  ],
};

/* ========================================================================================= SHOP */

/**
 * Shop is in the price book with no amount and `soon` (ACA-754): the price book's status is the one
 * source of this page's badge and words (CTO 2 Dec, ACA-3144; owner landing claims 29 Nov: a Coming
 * feature is never sold as included). While it is Coming the page offers no demo, no trial and no
 * price, and says on no plan that it is included; its one action is the add-on page's "Tell me when
 * it is ready". The day the price book puts it on sale, the plans row reads the price book.
 */
const SHOP_COMING = isAddOnComing("shop");
const SHOP_PRICE = "Priced per plan";
/** The add-on page, where "Tell me when it is ready" opens the notify dialog. */
const SHOP_NOTIFY: Cta = {
  label: "Tell me when it is ready",
  href: "/pricing/add-ons/shop",
  variant: "primary",
};
const SHOP_BODY = SHOP_COMING
  ? "Coming: kit and equipment sold in the family app, on your academy's website and at the front desk, from one catalogue and one stock. Families will collect at the academy or get it from the coach at training."
  : "Sell kit and equipment in the family app, on your academy's website and at the front desk, from one catalogue and one stock. Families collect at the academy or get it from the coach at training.";
/** One plan's cell of the plans row: Coming, or what the price book says on that plan. */
const shopPlan = (p: AcademyPlanId, name: string) =>
  SHOP_COMING
    ? { name, value: "Coming", sub: "Not on sale yet" }
    : ADD_ONS.shop.perPlan[p].kind === "included"
      ? { name, value: "Included", sub: "No extra charge" }
      : { name, value: "Add-on", sub: SHOP_PRICE };

const SHOP: PageDoc = {
  _type: "page",
  _id: "page.product-shop",
  slug: "product-shop",
  path: "/product/shop",
  title: "Shop",
  seo: {
    title: "Shop",
    description: SHOP_BODY,
  },
  sections: [
    {
      _type: "growHero",
      _key: "hero",
      lockup: "shop",
      lockupLabel: "Shop by Academorix",
      title: "Kit sorted before the first session",
      titleMark: "before",
      markStyle: "slab",
      body: SHOP_BODY,
      ctas: SHOP_COMING
        ? [SHOP_NOTIFY, { label: "See all add-ons", href: "/pricing/add-ons" }]
        : [DEMO, { label: "See the price", href: "#pricing" }],
      noteIcon: "tag",
      noteLead: "An add-on.",
      note: SHOP_COMING ? "Not on sale yet" : "See the price on each plan below.",
      chips: [
        { label: "Catalogue", href: "#catalogue", icon: "layers" },
        { label: "Stock", href: "#stock", icon: "database" },
        { label: "Orders and pick-up", href: "#orders-and-pick-up", icon: "receipt" },
      ],
      shot: shot(
        "shop-hero",
        1600,
        1322,
        "Fatima choosing size 10-11 of the U10 Boys match shirt for Zayd on the academy's product page in the family app, signed Shop by Academorix, while the stock for that size at the Downtown Sports Park desk goes from 6 to 5 and the shirt is held for order KO-0112",
      ),
      phoneShot: shot(
        "shop-hero-phone",
        1050,
        2211,
        "A family choosing a size on the academy's product page while the stock for that size goes down by one",
      ),
    },
    {
      _type: "moduleOverview",
      _key: "catalogue",
      anchor: "catalogue",
      eyebrow: "Catalogue",
      title: "One catalogue for every door",
      lede: "Add an item once with its photos, sizes and prices. The family app, your website and the front desk all sell from it, and a change shows everywhere at once.",
      headLayout: "split",
      layout: "three",
      figures: [
        {
          title: "Every item, every sport",
          body: "Photos, sizes and prices, from the match shirt to the karate gi.",
          shot: shot(
            "shop-catalogue-items",
            1152,
            900,
            "The items list: a match shirt for U10 Boys football, a swim cap and a karate gi, each with its sizes",
          ),
        },
        {
          title: "Kit sets for a team",
          body: "Shirt, shorts and socks as one set, asked for when a place is approved.",
          shot: shot(
            "shop-catalogue-sets",
            1152,
            900,
            "The U10 Boys football kit set: shirt, shorts and socks for members, asked of new families when a place is approved",
          ),
        },
        {
          title: "One item, three doors",
          body: "Sold in the app, on your website and at the desk, or only where you choose.",
          shot: shot(
            "shop-catalogue-doors",
            1152,
            900,
            "A water bottle sold in the family app, on the academy website and at the front desk, each with its own switch",
          ),
        },
      ],
    },
    {
      _type: "growSplit",
      _key: "prices",
      anchor: "prices-and-collections",
      eyebrow: "Prices and collections",
      title: "Member prices, collections and VAT, done once",
      pain: {
        label: "The pain",
        text: "Kit is sold from a spreadsheet and a chat group. Prices change between messages, VAT is guessed at the desk, and nobody knows who paid for which size.",
      },
      provides: {
        label: "What Academorix provides",
        text: "Each item has a price for families of the academy and one for guests, both shown with VAT included. Collections group the kit each team needs, so a family sees what their child needs first.",
      },
      checks: [
        "A member price and a guest price on every item",
        "Family prices always shown with VAT included",
        "Collections by team, sport or season",
        "Promo codes from your Academorix Pay promotions",
      ],
      scene: "bleed",
      shot: shot(
        "shop-prices",
        1600,
        1204,
        "The prices of the swim cap: a guest price and a member price, VAT included, in the Swimming, Squad swim and Learn to swim collections",
      ),
      phoneShot: shot(
        "shop-prices-phone",
        1110,
        1413,
        "The guest and member prices of the swim cap, VAT included, and its collections",
      ),
    },
    {
      _type: "moduleOverview",
      _key: "stock",
      anchor: "stock",
      eyebrow: "Stock",
      title: "Stock you can trust at every desk",
      lede: "Stock is counted per size and per collection point. A paid order holds its items straight away, a delivery or a count updates the numbers in one go, and you are told before a size runs out.",
      headLayout: "split",
      layout: "two",
      figures: [
        {
          title: "Per size, per desk",
          body: "A low size warns you at the branch where it is running out.",
          shot: shot(
            "shop-stock-sizes",
            1600,
            901,
            "Karate gi stock per size at the Downtown and Al Ain desks, with size 10-11 low at Downtown",
          ),
        },
        {
          title: "Every change, with its reason",
          body: "Held for an order the moment it is paid, back in stock when a return comes in.",
          shot: shot(
            "shop-stock-moves",
            1600,
            901,
            "Today's stock movements at both branches: an item held for a paid order, a delivery received and a return",
          ),
        },
      ],
    },
    {
      _type: "moduleOverview",
      _key: "pickup",
      anchor: "orders-and-pick-up",
      eyebrow: "Orders and pick-up",
      title: "Collect at the desk or at training",
      lede: "Families collect with a one-time code at the desk, or the coach hands the kit out at the session and records who took it. There is no courier in the first version, and returns follow the window you set.",
      headLayout: "split",
      layout: "three",
      figures: [
        {
          title: "A code for the desk",
          body: "Families get a one-time code when the order is packed.",
          shot: shot(
            "shop-pickup-code",
            1152,
            993,
            "Order KO-0112 ready to collect in the family app, with its one-time collection code",
          ),
        },
        {
          title: "Handed over in seconds",
          body: "The desk enters the code, checks the items and hands them over.",
          shot: shot(
            "shop-pickup-desk",
            1152,
            993,
            "The front desk entering the collection code: the code matches order KO-0112 and its items are ticked off",
          ),
        },
        {
          title: "Or at training",
          body: "The coach ticks each child and records who collected.",
          shot: shot(
            "shop-pickup-training",
            1152,
            993,
            "The coach's kit to hand out at the Squad swim session, with a swim cap handed to Hana and collected by her guardian",
          ),
        },
      ],
    },
    {
      _type: "moduleOverview",
      _key: "windows",
      anchor: "kit-order-windows",
      eyebrow: "Kit order windows",
      title: "Kit order windows before the season",
      lede: "Open a window for a team and set the closing date. Families choose sizes in the app, reminders go out before it closes, and you download the size totals to order from your supplier.",
      headLayout: "split",
      layout: "two",
      figures: [
        {
          title: "A window for a team",
          body: "Families choose sizes by a date; you get the totals for your supplier.",
          shot: shot(
            "shop-windows-team",
            1600,
            928,
            "The U12 Girls volleyball new season kit window: 11 of 14 families have ordered, with the totals per size",
          ),
        },
        {
          title: "Asked for on day one",
          body: "When a place is approved, the family is asked for the kit their child needs.",
          shot: shot(
            "shop-windows-asked",
            1600,
            928,
            "The family app home after a registration is approved: Lina needs the U12 Girls volleyball kit, added in one press",
          ),
        },
      ],
    },
    {
      _type: "moduleOverview",
      _key: "doors",
      anchor: "in-the-app-and-on-your-site",
      eyebrow: "In the app and on your site",
      title: "In the app, on your website and at the desk",
      lede: "Families will shop in the Academorix app and pay with wallet credit first, then card, or add it to their next invoice. Visitors will order on your academy's website, and the desk will sell from the till. One catalogue and one stock behind all three.",
      headLayout: "split",
      layout: "three",
      figures: [
        {
          title: "In the family app",
          body: "What each child needs comes first, then the collections.",
          shot: shot(
            "shop-app-family",
            1152,
            963,
            "The shop in the family app: what each child needs first, such as a swim cap for Hana",
          ),
        },
        {
          title: "On your academy's website",
          body: "Guests pay by card and reach you as an enquiry.",
          shot: shot(
            "shop-app-site",
            1152,
            963,
            "Kit and equipment on the academy's own website, with member prices marked",
          ),
        },
        {
          title: "At the front desk",
          body: "Sold from the till, by card or on the family's next invoice.",
          shot: shot(
            "shop-app-desk",
            1152,
            963,
            "A new sale at the Downtown till: match shorts and a water bottle at the member price, by card terminal or on the next invoice",
          ),
        },
      ],
    },
    {
      _type: "growPlans",
      _key: "pricing",
      anchor: "pricing",
      eyebrow: "Price and first version",
      title: SHOP_COMING ? "An add-on, not on sale yet" : "An add-on, priced plainly",
      lede: SHOP_COMING
        ? "Shop will be an add-on in the Apps marketplace. It is not on sale yet, and nothing is charged before it opens. Family payments will run through Academorix Pay, as they do for fees."
        : "Shop is an add-on in the Apps marketplace. Prices exclude VAT; VAT is added where the law requires it. Family payments run through Academorix Pay, as they do for fees.",
      plans: [
        shopPlan("starter", starter.name),
        shopPlan("pro", pro.name),
        shopPlan("business", business.name),
        shopPlan("enterprise", enterprise.name),
      ],
      notes: [
        {
          icon: "pin",
          title: "No courier in the first version",
          body: "Families collect at a desk or from the coach at training. Nothing is posted.",
        },
        {
          icon: "home",
          title: "No outside sellers",
          body: "Your shop sells your academy's own kit and equipment. It is not a marketplace.",
        },
      ],
    },
    {
      _type: "moduleChecklist",
      _key: "checklist",
      eyebrow: "Built for how you work",
      title: "One shop for the office, the desk, coaches and families",
      layout: "rows",
      marker: "slash",
      groups: [
        {
          title: "Catalogue",
          icon: "tag",
          items: [
            { text: "Items with photos, sizes and a code" },
            { text: "Kit sets for a team" },
            { text: "A member price and a guest price" },
            { text: "Collections by team, sport or season" },
            { text: "Stock per size and per desk" },
            { text: "A warning before a size runs out" },
          ],
        },
        {
          title: "Orders and pick-up",
          icon: "qr",
          items: [
            { text: "Collect at the desk with a one-time code" },
            { text: "Handed out at training, with who collected" },
            { text: "Kit order windows with size totals" },
            { text: "Kit asked for when a place is approved" },
            { text: "Returns inside the window you set" },
            { text: "Bought by guardians and adult athletes, never a child" },
          ],
        },
        {
          title: "Money",
          icon: "wallet",
          items: [
            { text: "Wallet credit first, then card" },
            { text: "Or added to the family's next invoice" },
            { text: "Family prices with VAT included" },
            // Never "tax invoice" (lt5, ACA-2946): Figentra is not VAT-registered.
            { text: "An invoice for every order" },
            { text: "Refunds go back the way they paid" },
            { text: "Guests pay by card and become enquiries" },
          ],
        },
        {
          title: "Not in the first version",
          icon: "clock",
          items: [{ text: "Delivery by courier" }, { text: "Outside sellers on your shop" }],
        },
      ],
    },
    {
      _type: "growCase",
      _key: "case",
      cardLabel: "Sample · Elite Sports Academy",
      caseTitle: "Zayd's kit, ready before his first session",
      caseStyle: "display",
      body: "Mariam Saleh approves Zayd's place in U10 Boys. Fatima Al Zaabi is asked for the kit in the app, picks size 10-11 and pays with her wallet credit and card. On Monday Noor Kareem hands it over at the desk with the collection code.",
      rows: [
        { term: "Orders", text: "The U10 Boys kit in 10-11 and a water bottle" },
        {
          term: "Pays",
          text: "AED 215.00, VAT included: AED 40.00 from the wallet, AED 175.00 by card",
        },
        { term: "Collects", text: "At the Downtown Sports Park desk, with code 482 719" },
        { term: "Can return", text: "Unworn kit until Mon 30 Nov" },
      ],
      shot: shot(
        "shop-case",
        1600,
        1264,
        "Sample order KO-0112 for Fatima Al Zaabi: the U10 Boys kit for Zayd and a water bottle, paid from the wallet then by card, handed over by Noor Kareem with the collection code",
      ),
    },
    { _type: "growNext", _key: "next" },
    SHOP_COMING
      ? {
          // Coming: no demo of it and no trial; the one action is "Tell me when it is ready".
          ...closing(
            "Shop",
            "Kit orders, sorted.",
            "sorted.",
            "We are building it and have no date to share yet.",
          ),
          primary: SHOP_NOTIFY,
          secondary: { label: "Talk to sales", href: "/contact", variant: "secondary" },
          fine: "Prices exclude VAT; VAT is added where the law requires it.",
        }
      : closing(
          "Shop",
          "See an order from size to collection",
          undefined,
          "We show you the catalogue, an order and a collection on a practice academy set up with your sports and your kit, then answer your questions.",
        ),
  ],
};

export const DOCS: AnyDoc[] = [WEBSITES, MARKETING, REPORTS, APPS, SETUP, SHOP];
