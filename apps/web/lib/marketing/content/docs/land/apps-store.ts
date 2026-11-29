/**
 * The Apps store home at apps.academorix.com (ACA-2603; boards AppsStoreHome P1-P2, Dark, Ar and
 * Phone P1-P4, landing canvas v94, owner approved 29 Nov). Served by the route group
 * `app/[locale]/(apps-store)/store/`, kept out of search until the store opens in production.
 *
 * Words only (see `schema/land/apps-store.ts`): which apps each shelf holds, their status and their
 * price come from the catalogue when the page renders (`lib/marketing/content/apps-store.ts`). The
 * words are the board's where it draws them. The sample academy of the picture and the spotlights
 * is invented (".example" addresses); an app is named by its catalogue id and a person by a photo
 * of the library, so a spotlight can only show a Live app and a named adult.
 */
import { HELP_CENTRE_URL } from "../../collections";
import { CURRENCY } from "../../../prices/tokens";
import { DEMO_HREF, LEGAL_ENTITY, SIGN_IN_CONTENT_HREF, STATUS_URL } from "../../../site";
import type { AnyDoc, AppsStoreHomeSection, PageDoc } from "../../schema";

const HOME: AppsStoreHomeSection = {
  _type: "appsStoreHome",
  _key: "home",
  anchor: "apps",
  eyebrow: "Academorix apps",
  title: "Add what your academy needs",
  titleMark: "academy",
  lede: `Each app is priced once, in ${CURRENCY}, and says what it reads and changes before you add it. Inside it, you choose the service it works with.`,
  bar: {
    label: "Apps store",
    home: "Apps",
    request: "Request an app",
    plan: "Prices for",
    signIn: { label: "Sign in", href: SIGN_IN_CONTENT_HREF },
    bookDemo: { label: "Book a demo", href: DEMO_HREF },
  },
  hero: {
    photo: "img-175",
    caption: "Sample academy. Your console shows your own apps.",
    panel: {
      crumb: "Apps",
      title: "Your apps",
      billed: "Billed with your plan on the 1st",
      free: "Free",
      states: { on: "On", connected: "Connected", added: "Added" },
      rows: [
        { app: "own-domain", detail: "portal.elitesports.example", state: "on" },
        { app: "google-calendar", detail: "Sessions in each coach's calendar", state: "connected" },
        { app: "unifonic", detail: "Sender name ELITESPORT", state: "connected" },
        { app: "email-sender", detail: "mail.elitesports.example", state: "added" },
      ],
    },
    toast: {
      title: "App added. It is on your next invoice.",
      line: "{name} · {price}, on {plan}",
    },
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
    note: "Seven categories, the same in the store and in your console.",
    count: "{count} apps",
    all: "All apps",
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
  cards: {
    by: "By Academorix",
    worksWith: "Works with",
    free: "Free to connect",
    included: "Included on every plan",
    includedOn: "Included on {plan}",
    needs: "Needs {plan}",
  },
  shelves: {
    free: {
      title: "Free on every plan",
      note: "Connect the service you already pay for, or use what your plan includes.",
    },
    addOns: {
      title: "Add-ons on your invoice",
      note: "Prices for {plan}, from the price book. Pick another plan to see its prices.",
      install: "Install",
      installNamed: "Install {name} in your console",
    },
    coming: {
      title: "Coming next",
      note: "Not open yet. Each one says so, and nothing is charged for it.",
    },
  },
  spotlight: {
    title: "In the spotlight",
    note: "Two apps, and what they look like once they are on.",
    eyebrow: "In the spotlight",
    items: [
      {
        app: "own-domain",
        photo: "img-035",
        title: "Your academy, at your own address",
        body: "Staff sign in at your address and families join there. Two records where you manage your domain, and we check the rest ourselves.",
        fragment: {
          kind: "address",
          head: "console.elitesports.example",
          badge: "Verified",
          title: "Elite Sports Academy",
          listLabel: "Today",
          rows: [
            { time: "17:00", text: "Under 12 Blue" },
            { time: "18:00", text: "Under 14 Red" },
            { time: "19:00", text: "Open training" },
          ],
        },
      },
      {
        app: "sms-sender-ae",
        photo: "img-049",
        title: "Texts under your own name",
        body: "Families see your academy's name, not a number. Your sender name is registered for you in the UAE, and every text goes out under it.",
        fragment: {
          kind: "sender",
          head: "Text messages",
          badge: "On",
          title: "Sent through Unifonic",
          note: "Registered for your academy in the UAE.",
          field: { label: "Sender name", value: "ELITESPORT", badge: "Approved" },
          listLabel: "What families see",
          rows: [
            {
              strong: "ELITESPORT",
              time: "16:02",
              text: "Training moves to 17:30 today. See you there.",
            },
          ],
        },
      },
    ],
  },
  partners: {
    title: "Works with the services you already use",
    note: "The services the apps work with. Works with, not endorsed by: marks belong to their owners.",
    all: { label: "All {count} connections", href: "/integrations" },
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
    eyebrow: "Request an app",
    title: "A tool we do not list?",
    body: "Tell us the tool and what it should do. We read every request and write back when it is planned.",
    action: { label: "Request an app", href: "mailto:hello@academorix.com?subject=App%20request" },
    fine: "Only the tool, what it should do and an email to answer.",
  },
  footer: {
    blurb:
      "Every app an academy can add to Academorix, with its price, what it reads and changes, and the services it works with.",
    apps: "Apps",
    moreApps: "More apps",
    columns: [
      {
        title: "Academorix",
        links: [
          { label: "Product", href: "/product" },
          { label: "Pricing", href: "/pricing" },
          { label: "Integrations", href: "/integrations" },
          { label: "Book a demo", href: DEMO_HREF },
        ],
      },
      {
        title: "Help",
        links: [
          { label: "Help centre", href: HELP_CENTRE_URL },
          { label: "System status", href: STATUS_URL },
          { label: "Privacy", href: "/legal/privacy" },
          { label: "Terms", href: "/legal/terms" },
        ],
      },
    ],
    worksWith: "Works with, not endorsed by. Marks belong to their owners.",
    prices: `Prices in ${CURRENCY}, on the invoice of the 1st.`,
    copyright: `© {year} ${LEGAL_ENTITY.legalName}. All rights reserved.`,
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
