/**
 * The Apps store home at apps.academorix.com (ACA-2603; board AppsStore F1, "Shelves under an ink
 * band", the owner's pick). Served by the route group `app/[locale]/(apps-store)/store/`, kept out
 * of search until the store opens in production with the published AppsStore visuals.
 *
 * Words only (see `schema/land/apps-store.ts`): which apps each shelf holds, their status and their
 * price come from the catalogue when the page renders (`lib/marketing/content/apps-store.ts`). The words are the
 * board's where it draws them; the category ledes the board leaves out are written here.
 */
import { CURRENCY } from "../../../prices/tokens";
import { DEMO_HREF, SIGN_IN_CONTENT_HREF, START_TRIAL_HREF } from "../../../site";
import type { AnyDoc, AppsStoreHomeSection, PageDoc } from "../../schema";

const HOME: AppsStoreHomeSection = {
  _type: "appsStoreHome",
  _key: "home",
  anchor: "apps",
  title: "Add what your academy needs",
  titleMark: "academy",
  lede: `Each app is priced once, in ${CURRENCY}, before you add it. Inside it, you choose the service it works with.`,
  bar: {
    label: "Apps store",
    home: "Apps",
    signIn: { label: "Sign in", href: SIGN_IN_CONTENT_HREF },
    startTrial: { label: "Start your trial", href: START_TRIAL_HREF },
    bookDemo: { label: "Book a demo", href: DEMO_HREF },
  },
  search: {
    label: "Search apps",
    placeholder: "Search apps or services, like Odoo or Meta",
    key: "/",
    try: "Try",
    results: "Results for {query}",
    count: "Apps found: {count}",
    worksWith: "Works with {name}",
    uses: "Uses {name}",
    empty: {
      title: "No app works with {query} yet",
      body: "Tell us what you need it for. We read every request.",
      request: "Request an app",
      seeAll: "See all {count} apps",
    },
  },
  categories: {
    title: "Browse by category",
    items: [
      {
        category: "grow",
        name: "Grow your academy",
        lede: "Ads and a guided start that bring families in.",
      },
      {
        category: "money",
        name: "Run the money",
        lede: "Card payments, payroll and your accounts.",
      },
      {
        category: "brand",
        name: "Your brand",
        lede: "Your name, your address and your own app.",
      },
      {
        category: "reach",
        name: "Reach families",
        lede: "Messages, email and reminders that reach families where they read.",
      },
      {
        category: "pitch",
        name: "Sessions and events",
        lede: "Calendars, wearables and streaming for the sessions themselves.",
      },
      {
        category: "developers",
        name: "For developers",
        lede: "The API and signed webhooks for the tools you build.",
      },
      {
        category: "room",
        name: "Room and support",
        lede: "Premium support and checks for the people who work with you.",
      },
    ],
  },
  shelves: {
    free: {
      title: "Free to connect, on every plan",
      note: "You pay the provider for its own service.",
    },
    addOns: {
      title: "Add-ons on your invoice",
      note: "Prices on {plan}",
      planLabel: "Prices for",
      empty: "On {plan}, these add-ons are included or agreed in your contract.",
      install: "Install",
      installNamed: "Install {name} in your console",
    },
    coming: {
      title: "Coming because academies asked",
      note: "Not ready yet. Ask for the one you need below.",
    },
  },
  statusWords: { live: "Live", beta: "Beta · by invitation", coming: "Coming" },
  plans: [
    { plan: "starter", name: "Starter" },
    { plan: "pro", name: "Pro" },
    { plan: "business", name: "Business" },
    { plan: "enterprise", name: "Enterprise" },
  ],
  addOnNames: [
    { addOn: "own-domain", name: "Own domain" },
    { addOn: "white-label", name: "White label" },
    { addOn: "email-sender", name: "Own email sender" },
    { addOn: "whatsapp-number", name: "Own WhatsApp number" },
    { addOn: "payroll", name: "Payroll and WPS" },
    { addOn: "live-streaming", name: "Live streaming" },
    { addOn: "developer-api", name: "Developer API" },
    { addOn: "branded-app", name: "Branded store app" },
    { addOn: "ads-connector", name: "Ads connector" },
    { addOn: "premium-support", name: "Premium support" },
    { addOn: "guided-onboarding", name: "Guided onboarding" },
    { addOn: "identity-checks", name: "Identity checks" },
    { addOn: "background-checks", name: "Background checks" },
    { addOn: "wearables", name: "Wearables" },
    { addOn: "sms-sender-ae", name: "Own SMS sender name in the UAE" },
    { addOn: "sms-sender-sa", name: "Own SMS sender name in Saudi Arabia" },
  ],
  priceLines: {
    month: "{price} a month",
    monthSetup: "{price} a month, {setup} set-up once",
    year: "{price} a month, billed yearly",
    yearSetup: "{price} a month, billed yearly, {setup} set-up once",
    once: "{price} once",
    employees: "{price} a month for {count} employees, then {unit} each",
    check: "{unit} a check",
    athlete: "{unit} per connected athlete a month",
  },
  request: {
    title: "A tool we do not list?",
    body: "Tell us what you need. We read every request.",
    action: { label: "Request an app", href: "mailto:hello@academorix.com?subject=App%20request" },
  },
  footer: {
    worksWith: "Works with, not endorsed by. Marks belong to their owners.",
    prices: `Prices in ${CURRENCY}, on the invoice of the 1st.`,
  },
};

const STORE: PageDoc = {
  _type: "page",
  _id: "page.apps-store",
  slug: "apps-store",
  path: "/store",
  title: "Apps store",
  seo: {
    title: "Apps store",
    description:
      "Apps and connections for your academy, each with its price on your plan before you add it.",
    noIndex: true,
  },
  sections: [HOME],
};

export const DOCS: AnyDoc[] = [STORE];
