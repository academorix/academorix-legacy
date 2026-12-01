/**
 * Documents of the "integrations" area in the 2026-11 redesign (part of the local snapshot, the
 * seed of the Sanity dataset): the directory `/integrations` (board LandIntegrations, canvas
 * v21-4) and one page per provider at `/integrations/<slug>` (board LandIntegrationDetail, drawn
 * for QuickBooks). Both pages are new: no earlier document had these slugs.
 *
 * Which providers exist, their category and status come from the product's catalogue
 * (`components/land/sections/integrations/catalogue.ts` over `INTEGRATIONS` in
 * `@academorix/domain`): one detail document is made per catalogue entry. Prices, plan names and
 * allowances come from the price book (`ADD_ONS`, `ACADEMY_PLANS`, `TRIAL_DAYS`). What each
 * connection does, sees and leaves behind repeats the console's own Connectors copy
 * (`console.settings.connectors.*` in `@academorix/i18n`), the words the product shows the
 * academy. QuickBooks carries the board's full page; Xero and Odoo share its accounting words
 * with their own name (the country an accounting provider processes data in is named only where
 * the board names it).
 */
import {
  ACADEMY_PLANS,
  ACADEMY_PLAN_CURRENCY,
  ADD_ONS,
  TRIAL_DAYS,
  type AcademyPlanId,
  type AddOnId,
} from "../../../plan-facts";
import { DEFAULT_REFUND_APPROVAL_THRESHOLD_MINOR } from "@academorix/domain";

import {
  INTEGRATION_DIRECTORY,
  INTEGRATION_DOC_PREFIX,
  integrationBySlug,
  integrationNeighbours,
  integrationsAlike,
  integrationsIn,
  type IntegrationCategory,
  type IntegrationEntry,
} from "../../../../../components/land/sections/integrations/catalogue";
import { DEMO_HREF, START_TRIAL_HREF } from "../../../site";
import { NOT_ON_SALE_TEXT } from "../../../prices/book";
import { price } from "../../../prices/tokens";
import { formatPrice } from "../../../prices/money";
import { formatFeeBps } from "../../../prices/percent";
import type {
  AnyDoc,
  IntegrationBodySection,
  IntegrationGalleryCard,
  IntegrationHeroSection,
  IntegrationsCloseSection,
  IntegrationsWordsSection,
  PageDoc,
  ProductShot,
  Section,
} from "../../schema";
import { DATA_LOCATION } from "@academorix/domain/company-facts";
import { ADDON_SLUGS, ADDON_OF, titleFor } from "./addons-prices";

const DL_EN = DATA_LOCATION.en;

/* ─── Price book reads ──────────────────────────────────────────────────────────────────── */

const PLAN = (plan: AcademyPlanId) => ACADEMY_PLANS[plan].name;
const andList = (names: string[], word = "and"): string =>
  names.length < 2 ? (names[0] ?? "") : `${names.slice(0, -1).join(", ")} ${word} ${names.at(-1)}`;
const count = (n: number) => new Intl.NumberFormat("en").format(n);

const FREE = "Free · every plan";
const INCLUDED = "Included";
const TRIAL = `Start ${TRIAL_DAYS}-day free trial`;
const FINE = "The trial needs no card. No VAT is charged on Academorix prices.";
/** Where a price would be for an add-on that is not on sale (the resolver prints the same words). */
const NOT_ON_SALE = NOT_ON_SALE_TEXT;

/**
 * The add-on behind a provider that the price book does not sell yet (the Ads connector's Meta and
 * TikTok, off sale until it connects something, CTO 28 Nov), with its name and its page; or null.
 */
function offSale(e: IntegrationEntry): { id: AddOnId; name: string; href: string } | null {
  if (e.price.kind !== "addOn" || ADD_ONS[e.price.addOn].launchState === "live") return null;
  const id = e.price.addOn;
  const slug = ADDON_SLUGS.find((s) => ADDON_OF[s] === id);
  return slug
    ? { id, name: titleFor(slug), href: `/pricing/add-ons/${slug}` }
    : { id, name: ADD_ONS[id].name, href: "/pricing/add-ons" };
}

/**
 * A card's price line. An add-on on sale shows its plan or its lowest price per unit; one that
 * is not on sale yet shows "Not on sale yet": no price, and never "Free".
 */
function priceLine(e: IntegrationEntry): string {
  if (e.price.kind === "free") return FREE;
  if (e.price.kind === "included") return INCLUDED;
  const def = ADD_ONS[e.price.addOn];
  if (def.launchState !== "live") return NOT_ON_SALE;
  if (def.kind === "feature" && def.minimumPlan) return `API from ${PLAN(def.minimumPlan)}`;
  const units = Object.entries(def.perPlan)
    .map(([plan, on]) => ("perUnit" in on && on.perUnit ? { plan, aed: on.perUnit.AED } : null))
    .filter((v): v is { plan: string; aed: number } => v !== null)
    .sort((a, b) => a.aed - b.aed);
  const lowest = units[0];
  return lowest
    ? `From ${price(`addon.${e.price.addOn}.${lowest.plan}.unit`)} per athlete a month`
    : FREE;
}

/** The developer API: the first plan that includes it and its monthly requests there. */
function apiTerms(): string {
  const def = ADD_ONS.developer_api;
  const plan = def.minimumPlan;
  if (!plan) return "";
  const on = def.perPlan[plan];
  const qty = on.kind === "included" && on.quantity ? on.quantity : null;
  return qty
    ? `Included from ${PLAN(plan)}, with ${count(qty)} requests a month.`
    : `Included from ${PLAN(plan)}.`;
}

/* ─── Shared words ──────────────────────────────────────────────────────────────────────── */

const CATEGORY: Record<IntegrationCategory, { name: string; lede: string }> = {
  payments: {
    name: "Payments",
    lede: "Get paid by card, with the money going straight to your academy.",
  },
  messaging: {
    name: "Messaging",
    // WhatsApp is Coming: production has no WhatsApp number yet (ACA-2971).
    lede: "Reach families where they read: texts and email. WhatsApp is coming.",
  },
  accounting: {
    name: "Accounting",
    lede: "Keep your books in step with every invoice and payment.",
  },
  calendar: { name: "Calendar", lede: "Sessions in the calendars people already open." },
  wearables: { name: "Wearables", lede: "Measured data, with a guardian's yes first." },
  ads: {
    name: "Ads and social",
    lede: "Coming with the Ads connector: ads that find new families and show which ad worked.",
  },
  signin: {
    name: "Sign-in",
    lede: "Adults sign in with the identity they already have.",
  },
  support: {
    name: "Support desks",
    lede: "Answer families from the help desk your team already uses.",
  },
  automation: {
    name: "Automation and developers",
    lede: "Send events to your own tools and read your own data.",
  },
};

/** One line per provider, as its card says it (board LandIntegrations). */
const BLURB: Record<string, string> = {
  stripe: "Take card payments from families and get paid out to your bank.",
  unifonic: "Send texts under your own sender name through your Unifonic account.",
  twilio: "Send texts through your own Twilio account, billed by Twilio.",
  whatsapp: "Message families on your own WhatsApp account, billed by Meta.",
  resend: "Email delivery for invoices, reminders and messages from your address.",
  quickbooks: "Post invoices and payments to your QuickBooks books as they happen.",
  xero: "Post invoices and payments to your Xero books as they happen.",
  odoo: "Post invoices and payments to your Odoo books as they happen.",
  "google-calendar": "Sessions in the calendar staff and families already open. Outlook follows.",
  footbar: "Bring measured session data into athlete records, with a guardian's yes.",
  meta: "Facebook and Instagram: audiences, lead forms and results from your console.",
  tiktok: "Reach families on TikTok from the same ads app.",
  "uae-pass": "Let adults sign in with their UAE PASS.",
  zendesk: "Turn families' questions into tickets in your academy's own Zendesk.",
  freshdesk: "Turn families' questions into tickets in your academy's own Freshdesk.",
  "tawk-to": "Answer website visitors in your academy's own Tawk.to chat.",
  zapier: "Connect Academorix to the other apps you use, through signed webhooks.",
  "webhooks-api": "Signed events with retries and a delivery log, and an API from Business.",
};

/**
 * The card's line of a provider whose add-on is not on sale yet (the Ads connector is off sale until
 * it connects something, CTO 28 Nov), or of a Coming provider that has one (WhatsApp: production has
 * no WhatsApp number yet, ACA-2971): Coming, in the future tense.
 */
const COMING_BLURB: Record<string, string> = {
  meta: "Coming: Facebook and Instagram audiences, lead forms and results will reach your console.",
  whatsapp: "Coming: families will get messages on your own WhatsApp account, billed by Meta.",
  tiktok: "Coming: TikTok will join Facebook and Instagram in the same Ads connector.",
};

function blurb(e: IntegrationEntry): string {
  const coming = offSale(e) || e.status === "coming" ? COMING_BLURB[e.slug] : undefined;
  if (coming) return coming;
  return e.slug === "webhooks-api" && ADD_ONS.developer_api.minimumPlan
    ? `Signed events with retries and a delivery log, and an API from ${PLAN(ADD_ONS.developer_api.minimumPlan)}.`
    : (BLURB[e.slug] ?? "");
}

const WORDS: IntegrationsWordsSection = {
  _type: "integrationsWords",
  _key: "words",
  categories: (Object.keys(CATEGORY) as IntegrationCategory[]).map((key) => ({
    key,
    ...CATEGORY[key],
  })),
  entries: INTEGRATION_DIRECTORY.map((e) => ({
    slug: e.slug,
    blurb: blurb(e),
    price: priceLine(e),
  })),
  live: "Live",
  coming: "Coming",
  by: "By Academorix",
  cardLabel: "{name}, {status}",
};

const DIRECTORY_CLOSE: IntegrationsCloseSection = {
  _type: "integrationsClose",
  _key: "close",
  eyebrow: "Integrations",
  title: "Your tools, connected.",
  titleMark: "connected.",
  body: "Start the trial, connect Stripe and your own text accounts, and add the rest as it arrives.",
  // "Book a demo" leads (the page's one lime action); the trial is the outline button beside it.
  primary: { label: "Book a demo", href: DEMO_HREF },
  secondary: { label: TRIAL, href: START_TRIAL_HREF },
  fine: FINE,
};

/* ─── /integrations ─────────────────────────────────────────────────────────────────────── */

const comingNames = INTEGRATION_DIRECTORY.filter(
  (e) => e.status === "coming" && e.category !== "ads",
).map((e) => e.name);

const connectorShot: ProductShot = {
  frame: "browser",
  src: "/shots/integrations/connector-footbar.webp",
  width: 1600,
  height: 726,
  url: "console.academorix.com",
  bar: "address",
  alt: "A connector's own page: what it can see and change, who connected it, and what stops and what stays if it is disconnected",
  caption:
    "A connector's own page in the console: what it can see, who connected it, and what happens on disconnect.",
};

const directory: PageDoc = {
  _type: "page",
  _id: "page.integrations",
  slug: "integrations",
  path: "/integrations",
  title: "Integrations",
  seo: {
    title: "Integrations: Stripe, texts, email, calendars and more",
    description:
      "Every connection Academorix offers, what it does with your data, and what is live today and what is coming.",
  },
  sections: [
    WORDS,
    {
      _type: "integrationsHero",
      _key: "hero",
      anchor: "overview",
      eyebrow: "Integrations",
      summary: "{count} connections, one directory",
      title: "Does it work with Stripe, our texts, our calendar?",
      titleMark: "our calendar?",
      body: "Yes, and each connection says what it does with your data and what it costs. Connect your own accounts from the console, and see what is live today and what is coming next.",
      primary: { label: "Book a demo", href: DEMO_HREF },
      secondary: { label: "How Apps works", href: "/product/apps" },
      hubLabel: "Providers an academy can connect, by what they do",
      groups: [
        { label: "Payments", providers: ["stripe"] },
        { label: "Messaging", providers: ["twilio", "whatsapp", "resend"] },
        { label: "Accounting", providers: ["quickbooks", "xero", "odoo"] },
        { label: "Calendar", providers: ["google-calendar"] },
        { label: "Ads and social", providers: ["meta", "tiktok"] },
        { label: "Support desks", providers: ["zendesk", "freshdesk", "tawk-to"] },
        { label: "Automation", providers: ["zapier"] },
      ],
      liveKey: "Live today: {count}",
      comingKey: "Coming: {count}",
      worksWith: "Works with, not endorsed by",
      pointsLabel: "How connections work",
      points: [
        {
          icon: "tag",
          title: "What it costs, said first",
          body: "Each connection's page says what it costs. Your provider bills you for its own service.",
        },
        {
          icon: "shield",
          title: "Told before, logged after",
          body: "What it reads, what it changes and where it runs, in plain words.",
        },
        {
          icon: "key",
          title: "Yours to switch off",
          body: "Disconnect any time. The screen says what stops and what stays.",
        },
      ],
    },
    {
      _type: "integrationsDirectory",
      _key: "directory",
      anchor: "directory",
      filterLabel: "Filter integrations",
      viewTitle: "View",
      searchLabel: "Search integrations",
      allCategories: "All categories",
      categoryLabel: "Category",
      categoryTrigger: "Show categories",
      statusLabel: "Status",
      allStatus: "All {count}",
      liveStatus: "Live {count}",
      comingStatus: "Coming {count}",
      categoriesLabel: "Categories",
      note: "Every connection here is built and kept up by Academorix.",
      help: {
        title: "Build your own",
        body: "Webhooks and the developer API are live. Send events to any tool, or read your own data.",
        link: { label: "Developer tools", href: "/integrations/webhooks-api" },
      },
      empty: {
        title: "No integration matches",
        body: "Try another name, or show every category.",
        reset: "Show all integrations",
      },
      resultCount: "{count} integrations shown",
    },
    {
      _type: "integrationsControls",
      _key: "controls",
      anchor: "controls",
      eyebrow: "The same controls everywhere",
      title: "Every connection is yours to read and switch off",
      titleMark: "yours to read and switch off",
      checks: [
        "Each connection's page says what it costs, and your provider bills you for its own service.",
        "Each connection lists what it can read, what it can change, and where it is processed.",
        "The audit log records who connected it and when.",
        "Disconnecting shows what stops and what stays, before you confirm.",
        `Apps that process data ${DL_EN.outside} need an owner's yes first, and name their country.`,
        "Children's details, medical notes, safeguarding cases and messages are never sent to an accounting or advertising connection.",
      ],
      shot: connectorShot,
    },
    {
      _type: "integrationsReach",
      _key: "reach",
      anchor: "not-listed",
      eyebrow: "Not in the list",
      title: "A tool we do not list? You can still reach it",
      titleMark: "You can still reach it",
      items: [
        {
          icon: "bolt",
          title: "Zapier and webhooks",
          body: "Signed events on invoices, registrations and attendance go to Zapier or your own endpoint, with retries and a delivery log.",
          statusOf: "zapier",
        },
        {
          icon: "code",
          title: "The developer API",
          body: `Keys, a requests meter and private apps your academy builds. ${apiTerms()}`,
          statusOf: "webhooks-api",
        },
        {
          icon: "checklist",
          title: "Tell us which tool",
          body: `${andList(comingNames)} are on the way because academies asked, and so is connecting your own Resend account. Write to hello@academorix.com with the tool you need.`,
          link: {
            label: "Suggest an integration",
            href: "mailto:hello@academorix.com?subject=Integration%20request",
          },
        },
      ],
    },
    {
      _type: "integrationsNext",
      _key: "next",
      title: "Keep exploring the platform",
      link: { label: "Platform overview", href: "/product" },
      previousLabel: "Previous",
      nextLabel: "Next",
      prev: { title: "Apps and add-ons", body: "Connect the tools you use", href: "/product/apps" },
      next: {
        title: "Branding and white label",
        body: "Your crest, colours, domain",
        href: "/white-label",
      },
    },
    { ...DIRECTORY_CLOSE, quiet: true },
  ],
};

/* ─── /integrations/<slug> ──────────────────────────────────────────────────────────────── */

/** Words a provider page adds to the catalogue's. */
interface DetailWords {
  title: string;
  mark: string;
  lead: string;
  paragraphs?: { text: string; muted?: boolean }[];
  does?: string[];
  sees?: string[];
  never?: string[];
  steps?: { title: string; body: string }[];
  faq?: { q: string; a: string }[];
  facts?: { label: string; value: string }[];
  scene?: IntegrationHeroSection["scene"];
  sync?: IntegrationBodySection["sync"];
  shot?: ProductShot;
  /** The console's "If you disconnect" words, for the Connectors page in the header. */
  off?: { stops: string; keeps: string };
  gallery?: IntegrationGalleryCard[];
  pricing?: IntegrationBodySection["pricing"];
  link?: { label: string; href: string };
}

/** The console's Connectors copy (`console.settings.connectors.*`), by connector. */
const CONSOLE = {
  stripe: {
    does: [
      "Card, Apple Pay and Google Pay payments on invoices and the shop",
      "Payouts to your bank account",
      "Refunds and disputes in the console",
    ],
    sees: [
      "Each payment's amount, currency and reference ids; no payer names or emails are sent",
      "Your academy's business and bank details, held by Stripe",
    ],
    stops: "Card and wallet payments on invoices and the shop, and new payouts to your bank.",
    keeps:
      "Invoices, payments already taken, refunds and payout history stay in Academorix. Your Stripe account itself is not deleted.",
  },
  sms: {
    does: ["SMS as a channel for campaigns and reminders", "Your own sender name"],
    sees: [
      "The recipient's phone number and the message text",
      "No other personal details are sent",
    ],
    stops: "SMS stops as a channel: campaigns and reminders go by email, push and in-app only.",
    keeps:
      "The delivery log and campaign reports stay. Your own provider keys are deleted, never shown.",
  },
  whatsapp: {
    // Shown only on the Coming WhatsApp page (ACA-2971): what it will do once it opens.
    does: ["Reminders and announcements on WhatsApp", "Replies land in your inbox"],
  },
  // Resend is Academorix's own email provider (owner, 2026-11-16): the page says what it does for
  // every academy. Connecting the academy's own Resend account is a separate, Coming, item.
  resend: {
    does: ["Invoices, reminders and messages by email", "Delivery and bounce reports"],
  },
  calendar: {
    does: [
      "Sessions appear in each coach's own calendar",
      "Coaches' busy times show on the academy agenda",
    ],
    sees: [
      "Writes session time, title and venue to the coach's own calendar",
      "Reads only free or busy times, never the coach's own events",
    ],
    stops:
      "Sessions stop appearing in coaches' calendars and their busy times leave the academy agenda.",
    keeps:
      "Your schedule in Academorix is untouched. Events already written to a coach's calendar stay there until the coach removes them.",
  },
  footbar: {
    does: [
      "Distance, sprints, speeds and shots per session",
      "Team load over the weeks",
      "PlayerCard suggestions a coach approves",
    ],
    sees: [
      "Tracker sessions for football athletes whose guardian recorded consent",
      "Birth date, height and weight from Footbar are dropped, never kept",
    ],
    stops:
      "New tracker sessions stop syncing and the Footbar sign-in is removed for every athlete.",
    keeps:
      "Sessions already imported are kept or deleted as your retention setting says. Guardian consent records stay.",
  },
  webhooks: {
    does: ["Signed events when records change", "Delivery log with replay"],
    sees: [
      "Only the events each endpoint subscribes to",
      "Every delivery is signed so your system can verify it",
    ],
    stops: "Events stop going to the endpoints you remove or pause.",
    keeps: "Academy data is untouched. The delivery log stays until it ages out.",
  },
  accounting: {
    does: ["Invoices and payments posted to your ledger", "Payouts reconciled automatically"],
  },
} as const;

const STOPS_Q = "What stops if I disconnect?";
const KEEPS_Q = "What is kept?";
const disconnect = (c: { stops: string; keeps: string }) => [
  { q: STOPS_Q, a: c.stops },
  { q: KEEPS_Q, a: c.keeps },
];
const costs = (name: string) => ({
  q: "Does it cost anything?",
  a: `No. Connecting is free on every plan. ${name} bills you for its own service.`,
});

/**
 * A provider that is not built yet: when it can be used (the status fact and the Connectors note,
 * as a question), so a coming provider's page still answers what a reader asks first.
 */
const whenShips = (name: string) => ({
  q: "When can I use it?",
  a: `When ${name} ships, it appears in Apps in your console and you connect it there. There is nothing to set up before then.`,
});

/**
 * A provider of an add-on that is not on sale yet (Meta and TikTok of the Ads connector, CTO 28 Nov):
 * the page says Coming, in the future tense, with no price, no trial and nothing to buy.
 */
function comingAddOn(
  e: IntegrationEntry,
  addOn: { name: string },
  w: { title: string; mark: string; does: string },
): DetailWords {
  return {
    title: w.title,
    mark: w.mark,
    lead: `${w.does} It is not on sale yet, and nothing is charged before it opens.`,
    never: [
      "Children's details, medical notes, safeguarding cases and messages will never be sent to an advertising connection",
    ],
    faq: [
      {
        q: "When can I use it?",
        a: `When the ${addOn.name} opens, it appears in Apps in your console and you connect your ${e.name} account there. There is nothing to set up before then.`,
      },
      {
        q: "Does it cost anything?",
        a: `Not today. The ${addOn.name} is not on sale yet, and nothing is charged before it opens.`,
      },
    ],
  };
}

/** "QuickBooks'", "Xero's". */
const possessive = (name: string) => (name.endsWith("s") ? `${name}'` : `${name}'s`);

/** A country as a sentence names it, and as a fact names it. */
const COUNTRY_NAME = { "the United States": "United States" } as const;

/** The accounting providers' words (QuickBooks is the board's; the others share them). */
function accounting(e: IntegrationEntry): DetailWords {
  const others = integrationsIn("accounting")
    .filter((o) => o.slug !== e.slug)
    .map((o) => o.name);
  const qb = e.slug === "quickbooks";
  const country: keyof typeof COUNTRY_NAME | null = qb ? "the United States" : null;
  const shotStatus = e.status === "coming" ? ("coming" as const) : undefined;
  return {
    title: `Stop retyping invoices into ${e.name}`,
    mark: `into ${e.name}`,
    lead: `Month end should not mean copying invoices into a second system. Connect your ${e.name} account and every invoice, payment and refund reaches your books as it happens, with the branch it belongs to.`,
    paragraphs: [
      {
        text: `Month end should not mean copying invoices into a second system. Connect your own ${e.name} account and Academorix posts each invoice, card payment, refund and credit note to your books as it happens, with the VAT lines and the branch it belongs to.`,
      },
      {
        text: `Your finance team sees on every invoice what reached ${e.name}. Anything that cannot post is flagged with the reason, so the books and the academy agree on the day you close.`,
        muted: true,
      },
    ],
    sync: qb
      ? {
          title: "What syncs",
          label: `What syncs between Academorix and ${e.name}`,
          columns: ["In Academorix", `In ${e.name}`, "When"],
          rows: [
            {
              from: "Family invoices",
              to: "Invoices",
              when: "Posted within minutes of being issued",
            },
            { from: "Card payments", to: "Payments", when: "Matched to their invoice" },
            {
              from: "Refunds and credit notes",
              to: "Credit memos",
              when: "Posted with the original invoice",
            },
            { from: "Payouts on the way", to: "Bank deposits", when: "Reconciled automatically" },
            {
              from: "The payer's billing name",
              to: "Customer",
              when: "Matched, never a child's name",
            },
            { from: "Branches", to: "Locations", when: "Each branch posts to its own location" },
            {
              from: "VAT lines",
              to: "Tax codes",
              when: "One code per rate and branch, mapped once",
            },
          ],
        }
      : undefined,
    does: qb ? undefined : [...CONSOLE.accounting.does],
    never: [
      "Athletes' details, medical notes, safeguarding cases or messages",
      "Bank numbers, and it can never move money",
      "Anything outside the invoices, payments and branches you mapped",
    ],
    shot: qb
      ? {
          frame: "browser",
          src: "/shots/integrations/quickbooks-accounts.webp",
          width: 1600,
          height: 849,
          alt: "Mapping Academorix fee types to QuickBooks accounts and tax codes",
          caption: "Accounts and tax: map each fee type to an account once.",
          ...(shotStatus ? { status: shotStatus } : {}),
        }
      : undefined,
    steps: [
      {
        title: `Open Apps, Accounting and choose ${e.name}`,
        body: "Finance staff can ask for it. The request waits for an owner.",
      },
      {
        title: `An owner allows apps ${DL_EN.outside}, once`,
        body: country
          ? `${e.name} processes data in ${country}, so Academorix asks first and names the country.`
          : `Academorix asks first and names the country where ${e.name} processes data.`,
      },
      {
        title: `Sign in on ${possessive(e.name)} own page`,
        body: `You pick the company. Academorix never sees your ${e.name} password.`,
      },
      {
        title: "Map your accounts and tax codes",
        body: "Training fees, registration fees, discounts and card fees each point to an account of yours, one tax code per rate and branch.",
      },
      {
        title: "Watch the sync log",
        body: "Anything that cannot post is flagged with the reason, like a missing tax code. Fix it and press Retry.",
      },
    ],
    faq: [
      {
        q: "Does it cost anything?",
        a: `No. Accounting is free to connect on every plan. ${e.name} bills you for itself.`,
      },
      {
        q: "Can I switch to another provider later?",
        a: "One provider is connected at a time. Switching keeps everything already posted, and new records go to the new provider from the moment it connects.",
      },
      {
        q: "Where does the data go?",
        a: country
          ? `Academorix stores your records ${DL_EN.short}. ${e.name} processes what it receives in ${country}, which is why an owner allows it first.`
          : `Academorix stores your records ${DL_EN.short}. ${e.name} processes what it receives in its own country, which an owner allows first.`,
      },
      {
        q: "Can it move money?",
        a: "Never. It posts records to your books and cannot touch a bank account.",
      },
    ],
    facts: [
      {
        label: "Connects by",
        value: `Signing in on ${possessive(e.name)} own page`,
      },
      {
        label: "Data sent",
        value: "Amounts, dates, VAT lines, the payer's billing name, branch names",
      },
      ...(country
        ? [{ label: "Processed in", value: `${COUNTRY_NAME[country]}, after an owner allows it` }]
        : []),
      { label: "Works instead", value: `${andList(others, "or")}, one provider at a time` },
    ],
    scene: qb
      ? {
          badge: "Posts to your books",
          shot: {
            frame: "browser",
            src: "/shots/integrations/quickbooks-sync-log.webp",
            width: 1600,
            height: 1013,
            alt: "The QuickBooks sync log: invoices, payments and refunds posted, and one invoice waiting for a tax code",
            ...(shotStatus ? { status: shotStatus } : {}),
          },
          record: {
            title: "Family invoice",
            number: "INV-2026-1208",
            lines: [
              { label: "Training fees", amount: "AED 285.00" },
              { label: "Registration", amount: "AED 30.00" },
            ],
            totalLabel: "Total",
            total: "AED 315.00",
            posted: "Posted as INV-3381",
            postedWhere: "in QuickBooks, 09:12",
            label: "A family invoice of AED 315.00 posted to QuickBooks",
          },
          log: {
            title: "Sync log",
            label: "The QuickBooks sync log: three posted, one waiting for a tax code",
            rows: [
              {
                record: "INV-2026-1208",
                what: "Invoice · AED 315.00",
                result: "Posted",
                tone: "ok",
              },
              {
                record: "PAY-2026-4410",
                what: "Card payment · AED 578.88",
                result: "Posted",
                tone: "ok",
              },
              { record: "RF-2026-0044", what: "Refund · AED 225.00", result: "Posted", tone: "ok" },
              {
                record: "INV-2026-1220",
                what: "Invoice · AED 1,078.88",
                result: "Needs a tax code",
                tone: "warn",
              },
            ],
          },
        }
      : undefined,
  };
}

/** An amount of the sample screens, from integer minor units. */
const aed = (minor: number) => formatPrice({ amountMinor: minor, currency: ACADEMY_PLAN_CURRENCY });
const PAID_PLANS = ["starter", "pro", "business", "enterprise"] as const;
const payFee = (id: AcademyPlanId) => formatFeeBps(ACADEMY_PLANS[id].payFeeBps);

/**
 * Stripe's page (ACA-2280): the console's Stripe and Connectors copy (`console.settings.connect.*`,
 * `console.settings.connectors.stripe.*`), the Academorix Pay fee from the price book, and sample
 * screens of the invented academy the Pay page shows (/product/payments).
 */
function stripe(): DetailWords {
  return {
    title: "Get paid by card, straight to your bank",
    mark: "straight to your bank",
    lead: "Connect your own Stripe account and families pay invoices and the shop by card, Apple Pay or Google Pay, with payouts to your bank account.",
    paragraphs: [
      {
        text: "Families pay your academy directly through your own Stripe account: your academy appears on their card statements and handles VAT, refunds and disputes.",
      },
      {
        text: "Every payment lands on its invoice in Academorix, every payout lists the payments and fees it carries, and the balance is checked against Stripe each night.",
        muted: true,
      },
    ],
    does: [...CONSOLE.stripe.does],
    sees: [...CONSOLE.stripe.sees],
    off: CONSOLE.stripe,
    gallery: [
      {
        label: `A pay page: invoice INV-2026-1163 for the Al Zaabi family, ${aed(31_000)}, with Apple Pay and card`,
        caption: "Families pay from the link on the invoice, by card, Apple Pay or Google Pay.",
        head: "INV-2026-1163",
        sub: "Zayd and Aisha Al Zaabi · November fees",
        amount: aed(31_000),
        buttons: ["Pay with Apple Pay", "Pay by card"],
      },
      {
        label: `Balance and payouts: ${aed(318_000)} available today, one payout on the way and two paid`,
        caption: "The balance is worked out from your books and checked against Stripe each night.",
        head: "Balance and payouts",
        sub: "Available today",
        amount: aed(318_000),
        rows: [
          { label: "16 Nov · On the way", value: aed(942_000) },
          { label: "6 Nov · Paid", value: aed(1_486_025) },
          { label: "30 Oct · Paid", value: aed(891_550) },
        ],
        note: "Paid to AE07 •••• 3456. Payouts are automatic.",
      },
      {
        label: `A refund of ${aed(60_000)} on a paid invoice, sent to a second person because it is over ${aed(DEFAULT_REFUND_APPROVAL_THRESHOLD_MINOR)}`,
        caption: "Refunds and disputes are handled in the console, on the invoice itself.",
        head: "Issue refund",
        sub: "INV-2026-1013 · Swim Level 2, term 1",
        chip: { label: "Paid", tone: "ok" },
        rows: [
          { label: "Paid by card ending 4242", value: aed(135_000) },
          { label: "Amount to refund", value: aed(60_000) },
        ],
        note: `Over ${aed(DEFAULT_REFUND_APPROVAL_THRESHOLD_MINOR)}, a second person approves.`,
        buttons: ["Send for approval"],
      },
    ],
    shot: {
      frame: "stage",
      src: "/shots/tours-run/pay-case.webp",
      width: 1600,
      height: 1168,
      alt: "The November invoice for the Al Zaabi family, sent, opened, part paid and with a reminder ready, and the payout that carries the payment with its fees",
      caption: "From invoice to payout: one family's November at an invented academy, sample data.",
    },
    pricing: {
      title: "Pricing",
      lede: "Connecting Stripe is free on every plan and never metered. On each family card payment, Stripe takes its card processing fee and Academorix Pay keeps a small fee, lower on larger plans.",
      plans: PAID_PLANS.map((id) => ({
        label: PLAN(id),
        value: payFee(id),
        body: "of each family card payment",
      })),
      note: "Both fees appear on your payout statement, each on its own line. No VAT is charged on Academorix prices.",
    },
    steps: [
      {
        title: "Open Connectors and choose Stripe",
        body: "Online card payments switch on once your Stripe account is connected.",
      },
      {
        title: "Create an account or link yours",
        body: "Create a new Stripe account (about ten minutes on Stripe's site) or link the one you already have.",
      },
      {
        title: "Answer what Stripe asks",
        body: "Stripe may need more details or review them first. The console says what it still needs.",
      },
      {
        title: "Send invoices with a pay link",
        body: "Families pay from their phone, and Stripe pays your balance out to your bank on its schedule.",
      },
    ],
    faq: [
      {
        q: "Does it cost anything?",
        a: "Connecting is free on every plan. Each card payment carries Stripe's processing fee and the Academorix Pay fee of your plan, shown above.",
      },
      {
        q: "Who is the seller?",
        a: "Your academy. Families pay you directly through your own Stripe account, and your academy handles VAT, refunds and disputes.",
      },
      {
        q: "Where do I see payouts?",
        a: "In the console, with the payments and fees of each payout. Bank details, disputes and Stripe statements are in your Stripe Dashboard.",
      },
      ...disconnect(CONSOLE.stripe),
    ],
    facts: [
      { label: "Connects by", value: "Creating or linking your Stripe account on Stripe's site" },
      { label: "Data sent", value: "Each payment's amount, currency and reference ids" },
      { label: "Works with", value: "Invoices, the shop and Academorix Pay" },
      { label: "Payouts", value: "To your bank, on Stripe's schedule" },
    ],
    link: { label: "How Academorix Pay works", href: "/product/payments" },
  };
}

/** Words of the other providers: the card's line, the console's Connectors copy. */
function detailWords(e: IntegrationEntry): DetailWords {
  if (e.category === "accounting") return accounting(e);
  const addOn = offSale(e);
  if (addOn && e.slug === "meta")
    return comingAddOn(e, addOn, {
      title: "Facebook and Instagram ads, coming to your console",
      mark: "coming to your console",
      does: `The ${addOn.name} will bring Facebook and Instagram audiences, lead forms and results into your console.`,
    });
  if (addOn && e.slug === "tiktok")
    return comingAddOn(e, addOn, {
      title: "TikTok ads, coming to the same console",
      mark: "coming to the same console",
      does: `The ${addOn.name} will reach families on TikTok from the same place as Facebook and Instagram.`,
    });
  switch (e.slug) {
    case "stripe":
      return stripe();
    case "unifonic":
      return {
        title: "Texts under your own sender name",
        mark: "your own sender name",
        lead: "Send SMS through Unifonic, on our account or yours: campaigns and reminders go out under your academy's own sender name.",
        does: [...CONSOLE.sms.does],
        sees: [...CONSOLE.sms.sees],
        faq: [costs(e.name), ...disconnect(CONSOLE.sms)],
        off: CONSOLE.sms,
      };
    case "twilio":
      return {
        title: "Texts through your own Twilio account",
        mark: "your own Twilio account",
        lead: "Send SMS through Twilio, on our account or yours, billed by Twilio for what you send.",
        does: [...CONSOLE.sms.does],
        sees: [...CONSOLE.sms.sees],
        faq: [costs(e.name), ...disconnect(CONSOLE.sms)],
        off: CONSOLE.sms,
      };
    case "whatsapp":
      return {
        title: "Message families where they read",
        mark: "where they read",
        lead: "Reminders and announcements will reach families on WhatsApp, on your own account, billed by Meta.",
        does: [...CONSOLE.whatsapp.does],
        faq: [costs(e.name)],
      };
    case "resend":
      return {
        title: "Email that reaches families",
        mark: "reaches families",
        lead: "Invoices, reminders and messages go out by email through Resend, with delivery and bounce reports. It is part of every plan.",
        does: [...CONSOLE.resend.does],
        faq: [
          {
            q: "Can I connect my own Resend account?",
            a: "Not yet. Resend is our email provider and sends your email on every plan. Connecting your own Resend account is coming.",
          },
        ],
      };
    case "google-calendar":
      return {
        title: "Sessions in the calendars people already open",
        mark: "already open",
        lead: "Sync sessions with coaches' Google calendars, and see their busy times on the academy agenda. Outlook follows.",
        does: [...CONSOLE.calendar.does],
        sees: [...CONSOLE.calendar.sees],
        faq: [costs("Google"), ...disconnect(CONSOLE.calendar)],
        off: CONSOLE.calendar,
      };
    case "footbar":
      return {
        title: "Measured sessions, with a guardian's yes",
        mark: "with a guardian's yes",
        lead: "Measured session data from Footbar trackers reaches athlete records only after a guardian has said yes.",
        does: [...CONSOLE.footbar.does],
        sees: [...CONSOLE.footbar.sees],
        faq: disconnect(CONSOLE.footbar),
        off: CONSOLE.footbar,
      };
    case "meta":
      return {
        title: "Find new families on Facebook and Instagram",
        mark: "Facebook and Instagram",
        lead: "Facebook and Instagram: audiences, lead forms and results from your console.",
        never: [
          "Children's details, medical notes, safeguarding cases and messages are never sent to an advertising connection",
        ],
        faq: [whenShips(e.name)],
      };
    case "tiktok":
      return {
        title: "Reach families on TikTok",
        mark: "on TikTok",
        lead: "Reach families on TikTok from the same ads app as Facebook and Instagram.",
        never: [
          "Children's details, medical notes, safeguarding cases and messages are never sent to an advertising connection",
        ],
        faq: [whenShips(e.name)],
      };
    case "uae-pass":
      return {
        title: "Sign in with UAE PASS",
        mark: "UAE PASS",
        lead: "Let adults sign in with their UAE PASS. A verified identity fills empty name fields in English and Arabic.",
        never: ["The Emirates ID number is never kept"],
      };
    case "zendesk":
    case "freshdesk":
    case "tawk-to":
      return {
        title: `Answer families from your own ${e.name}`,
        mark: `your own ${e.name}`,
        lead: blurb(e),
        faq: [
          { q: "Does it cost anything?", a: "No. Connecting will be free on every plan." },
          whenShips(e.name),
        ],
      };
    case "zapier":
      return {
        title: "Connect Academorix to the apps you use",
        mark: "the apps you use",
        lead: "Send academy events to Zapier through signed webhooks, and on to the other apps you use.",
        does: [...CONSOLE.webhooks.does],
        sees: [...CONSOLE.webhooks.sees],
        faq: [costs(e.name), ...disconnect(CONSOLE.webhooks)],
        off: CONSOLE.webhooks,
      };
    case "webhooks-api":
      return {
        title: "Your events, your tools",
        mark: "your tools",
        lead: `Send academy events to your own systems, with retries and a delivery log, and read your own data through the developer API. ${apiTerms()}`,
        does: [...CONSOLE.webhooks.does],
        sees: [...CONSOLE.webhooks.sees],
        faq: disconnect(CONSOLE.webhooks),
        off: CONSOLE.webhooks,
      };
    default:
      return { title: e.name, mark: e.name, lead: blurb(e) };
  }
}

function detailDoc(e: IntegrationEntry): PageDoc {
  const w = detailWords(e);
  const cat = CATEGORY[e.category];
  const catHref = `/integrations#${e.category}`;
  const allLabel = `All ${cat.name.toLowerCase()} apps`;
  const status = e.status === "live" ? "Live today" : "Coming. It appears in Apps when it ships";
  // An add-on that is not on sale yet: no price, no trial and nothing to buy (CTO 28 Nov). Its
  // actions lead to the add-on's own page (where a visitor can ask to be told when it opens).
  const addOn = offSale(e);
  const minPlan = addOn ? ADD_ONS[addOn.id].minimumPlan : undefined;
  const plans = addOn
    ? `${minPlan && minPlan !== "starter" ? `${PLAN(minPlan)} or higher` : "Any plan"}, when it opens`
    : e.price.kind === "included"
      ? "Part of every plan"
      : priceLine(e) === FREE
        ? "Every plan. Free to connect and never metered"
        : priceLine(e);
  const aboutAddOn = addOn ? { label: `About the ${addOn.name}`, href: addOn.href } : null;
  const near = integrationNeighbours(e.slug);
  const live = e.status === "live";
  // The provider's Connectors page in the console: what it does and sees, what stops and stays.
  const previewCards = [
    { title: "What it does", items: w.does ?? [blurb(e)] },
    ...(w.sees ? [{ title: "What it can access", items: w.sees }] : []),
    ...(w.never && !w.sees ? [{ title: "What never leaves Academorix", items: w.never }] : []),
  ];
  const sections: Section[] = [
    WORDS,
    {
      _type: "integrationHero",
      _key: "hero",
      anchor: "overview",
      provider: e.slug,
      back: { label: "All integrations", href: "/integrations" },
      kicker: `${cat.name} · built by Academorix`,
      title: w.title,
      titleMark: w.mark,
      body: w.lead,
      chips: [
        cat.name,
        addOn ? NOT_ON_SALE : e.price.kind === "included" ? INCLUDED : "Every plan",
      ],
      // "Book a demo" is the page's one lime action; the trial is the outline button beside it. An
      // add-on that is not on sale offers neither: its one action is the add-on's own page.
      ...(aboutAddOn
        ? { primary: aboutAddOn }
        : {
            primary: { label: "Book a demo", href: DEMO_HREF },
            secondary: { label: TRIAL, href: START_TRIAL_HREF },
          }),
      ...(w.scene
        ? { scene: w.scene }
        : {
            preview: {
              label: "{name} in the console's Connectors: what it does and what it can access",
              crumb: "Connectors",
              state: live ? "Connected" : "Coming soon",
              cards: previewCards,
              ...(live && w.off
                ? {
                    foot: {
                      title: "If you disconnect",
                      rows: [
                        { label: "What stops", value: w.off.stops },
                        { label: "What is kept", value: w.off.keeps },
                      ],
                    },
                  }
                : {}),
              ...(live ? {} : { note: "Coming soon. Nothing to set up yet." }),
            },
          }),
      ...(w.gallery
        ? { gallery: { label: "Sample screens · an invented academy", items: w.gallery } }
        : {}),
    },
    {
      _type: "integrationBody",
      _key: "body",
      anchor: "details",
      provider: e.slug,
      title: `${e.name} for Academorix`,
      paragraphs: w.paragraphs ?? [{ text: blurb(e) }],
      ...(w.sync ? { sync: w.sync } : {}),
      ...(w.does ? { does: { title: "What it does", items: w.does } } : {}),
      ...(w.sees ? { never: { title: "What it can see", items: w.sees } } : {}),
      ...(w.never && !w.sees
        ? { never: { title: "What never leaves Academorix", items: w.never } }
        : {}),
      ...(w.shot ? { shot: w.shot } : {}),
      ...(w.steps
        ? {
            steps: {
              title: `Set up in ${["one", "two", "three", "four", "five", "six"][w.steps.length - 1] ?? w.steps.length} steps`,
              items: w.steps,
            },
          }
        : {}),
      ...(w.pricing ? { pricing: w.pricing } : {}),
      ...(w.faq?.length ? { faq: { title: "Questions", items: w.faq } } : {}),
      side: {
        label: "About this integration",
        price: priceLine(e),
        ...(w.link ? { link: w.link } : {}),
        facts: [
          { label: "Built by", value: "Academorix" },
          { label: "Category", value: cat.name },
          { label: "Plans", value: plans },
          { label: "Status", value: status },
          // The languages the connection's screens show in: the console's own (the product ships
          // in all three from day one), never a claim about the provider's dashboard.
          { label: "Languages", value: "English, Arabic and Russian" },
          ...(w.facts ?? []),
        ],
        primary: aboutAddOn ?? { label: TRIAL, href: START_TRIAL_HREF },
        secondary: { label: allLabel, href: catHref },
      },
    },
    {
      _type: "integrationAlike",
      _key: "alike",
      anchor: "alike",
      title: "You may also like",
      link: { label: "Browse all integrations", href: "/integrations" },
      providers: integrationsAlike(e.slug).map((o) => o.slug),
    },
    ...(near
      ? [
          {
            _type: "integrationsNext" as const,
            _key: "next",
            title:
              integrationsIn(e.category).length > 2
                ? `Keep exploring ${cat.name.toLowerCase()} integrations`
                : "Keep exploring integrations",
            link: { label: "All integrations", href: "/integrations" },
            previousLabel: "Previous",
            nextLabel: "Next",
            prev: {
              title: near.prev.name,
              body: blurb(near.prev),
              href: `/integrations/${near.prev.slug}`,
            },
            next: {
              title: near.next.name,
              body: blurb(near.next),
              href: `/integrations/${near.next.slug}`,
            },
          },
        ]
      : []),
    addOn && aboutAddOn
      ? {
          ...DIRECTORY_CLOSE,
          body: `The ${addOn.name} is not on sale yet, and nothing is charged before it opens. The connections that are live today are in the directory.`,
          primary: { label: "Browse all integrations", href: "/integrations" },
          secondary: aboutAddOn,
          fine: "No VAT is charged on Academorix prices.",
        }
      : e.category === "accounting"
        ? {
            ...DIRECTORY_CLOSE,
            title: "Books that balance.",
            titleMark: "balance.",
            body: `Start the trial and connect Stripe today. ${andList(integrationsIn("accounting").map((o) => o.name))} arrive as accounting apps in Apps.`,
          }
        : DIRECTORY_CLOSE,
  ];
  /** The title tag stays within 70 characters: past that it drops the word "integration". */
  const seoTitle = `${e.name} integration: ${w.title}`;
  return {
    _type: "page",
    _id: `page.${INTEGRATION_DOC_PREFIX}${e.slug}`,
    slug: `${INTEGRATION_DOC_PREFIX}${e.slug}`,
    path: `/integrations/${e.slug}`,
    title: e.name,
    seo: {
      title: seoTitle.length <= 70 ? seoTitle : `${e.name}: ${w.title}`,
      description: `${blurb(e)} What it does with your data, ${e.status === "live" ? "how to connect it" : "what is coming"}, and the questions academies ask.`,
    },
    sections,
  };
}

export const DOCS: AnyDoc[] = [
  directory,
  ...INTEGRATION_DIRECTORY.filter((e) => integrationBySlug(e.slug)).map(detailDoc),
];
