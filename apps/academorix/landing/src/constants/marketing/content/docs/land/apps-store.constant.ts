/**
 * The Apps store home at apps.academorix.com (ACA-2603; boards AppsStoreHome P1-P2, Dark, Ar and
 * Phone P1-P4, landing canvas v94, owner approved 29 Nov). Served by the route group
 * `app/[locale]/(apps-store)/store/`, kept out of search until the store opens in production.
 *
 * Words only (see `schema/land/apps-store.ts`): which apps each shelf holds, their status and their
 * price come from the catalogue when the page renders (`src/constants/marketing/content/apps-store.constant.ts`). The
 * words are the board's where it draws them. The sample academy of the picture and the spotlights
 * is invented (".example" addresses); an app is named by its catalogue id and a person by a photo
 * of the library, so a spotlight can only show a Live app and a named adult.
 */
import { HELP_CENTRE_URL } from "../../collections.constant";
import { CURRENCY } from "../../../prices/tokens.constant";
import {
  DEMO_HREF,
  LEGAL_ENTITY,
  SIGN_IN_CONTENT_HREF,
  STATUS_URL,
} from "../../../../../functions/marketing/site.function";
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
    placeholderShort: "Search apps or services",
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
      browse: "Or browse by category",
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
        alsoTitle: "Also useful for growing your academy",
        also: ["own-domain", "whatsapp-number"],
        rulesTitle: "How these apps treat the people you reach",
        rules: [
          {
            icon: "shield",
            title: "Only after an adult's own yes",
            body: "Ad platforms get one-way hashes of an adult's email and mobile, and only after they said yes.",
          },
          {
            icon: "lock",
            title: "Never anything about a child",
            body: "No data about a child under 18 is sent to an ad platform.",
          },
          {
            icon: "eye",
            title: "No names or home addresses leave",
            body: "The ads connector sends hashes and click ids, never a name or a home address.",
          },
        ],
      },
      {
        category: "money",
        name: "Run the money",
        lede: "Card payments, payroll and your accounts.",
        alsoTitle: "Also useful for running the money",
        also: ["resend", "email-sender"],
        rulesTitle: "How these apps treat money and pay",
        rules: [
          {
            icon: "key",
            title: "Payments in your own Stripe account",
            body: "Card payments and payouts run in your academy's own Stripe account, and Stripe bills you for its service.",
          },
          {
            icon: "lock",
            title: "Bank details shown masked",
            body: "Staff see the last digits of an IBAN. The full number leaves only inside a bank file.",
          },
          {
            icon: "log",
            title: "Every bank file export is logged",
            body: "The audit log records who exported a bank file, when, and for how many people.",
          },
        ],
      },
      {
        category: "brand",
        name: "Your brand",
        lede: "Your name, your address and your own app.",
        alsoTitle: "Also useful for your brand",
        also: ["whatsapp-number", "guided-onboarding"],
        rulesTitle: "How these apps treat your brand",
        rules: [
          {
            icon: "eye",
            title: "Families see your academy",
            body: "Your address, the sender of your emails and your own app carry your academy's name.",
          },
          {
            icon: "key",
            title: "Only the records it needs",
            body: "Own domain and Own email sender read your domain's DNS records, and nothing else of it.",
          },
          {
            icon: "lock",
            title: "Never card numbers or passwords",
            body: "None of these apps can read a card number or a password.",
          },
        ],
      },
      {
        category: "reach",
        name: "Reach families",
        lede: "Messages, email and reminders that reach families where they read.",
        alsoTitle: "Also useful for reaching families",
        also: ["email-sender", "google-calendar"],
        rulesTitle: "How these apps treat families",
        rules: [
          {
            icon: "shield",
            title: "Promotions only to adults who said yes",
            body: "A promotion needs an opt-in, and never reaches a child.",
          },
          {
            icon: "lock",
            title: "No medical or safeguarding detail in a message",
            // No WhatsApp here: production has no WhatsApp number yet (landing truth, ACA-2971).
            body: "Texts and email never carry them.",
          },
          {
            icon: "log",
            title: "Every message in the delivery log",
            body: "Your staff see who got what, on which channel, and any provider error.",
          },
        ],
        stages: [
          {
            app: "resend",
            fragment: {
              kind: "email",
              from: "Elite Sports Academy",
              via: "via Academorix",
              time: "16:05",
              subject: "Session moved to 17:30",
              body: "Thursday's U12 Girls volleyball moves to Court 2 at 17:30.",
              badge: "Delivered",
            },
          },
          {
            app: "unifonic",
            fragment: {
              kind: "text",
              from: "ELITESPORT",
              via: "Text message",
              time: "16:02",
              body: "Orange belts are at 17:30 today. See you at the hall.",
            },
          },
          {
            app: "twilio",
            fragment: {
              kind: "text",
              from: "ELITESPORT",
              via: "Text message",
              time: "15:40",
              body: "The pool opens at 06:30 tomorrow for the swim squad.",
            },
          },
          {
            app: "whatsapp-number",
            fragment: {
              kind: "chat",
              from: "Elite Sports Academy",
              via: "Business account",
              time: "17:02",
              body: "The session moved to 17:30. See you at Pitch 2.",
            },
          },
        ],
      },
      {
        category: "pitch",
        name: "Sessions and events",
        lede: "Calendars, wearables and streaming for the sessions themselves.",
        alsoTitle: "Also useful for sessions and events",
        also: ["unifonic", "resend"],
        rulesTitle: "How these apps treat players' data",
        rules: [
          {
            icon: "shield",
            title: "Wearable data only with a guardian's yes",
            body: "A player's Footbar connects only after a guardian records their consent.",
          },
          {
            icon: "eye",
            title: "Calendars get busy times, not details",
            body: "The calendar app adds your sessions and reads when someone is busy, nothing more.",
          },
          {
            icon: "lock",
            title: "Never medical records",
            body: "None of these apps can read a player's medical records.",
          },
        ],
      },
      {
        category: "developers",
        name: "For developers",
        lede: "The API and signed webhooks for the tools you build.",
        alsoTitle: "Also useful for developers",
        also: ["stripe", "google-calendar"],
        rulesTitle: "How these apps treat your data",
        rules: [
          {
            icon: "eye",
            title: "Only the events you choose",
            body: "Webhooks and Zapier receive the events you pick, and nothing else.",
          },
          {
            icon: "key",
            title: "Only what your key allows",
            body: "The API answers with the records your key's scopes allow.",
          },
          {
            icon: "lock",
            title: "Never card numbers or passwords",
            body: "None of these apps can read a card number or a password.",
          },
        ],
      },
      {
        category: "room",
        name: "Room and support",
        lede: "Premium support and checks for the people who work with you.",
        alsoTitle: "Also useful for support and checks",
        also: ["guided-onboarding", "resend"],
        rulesTitle: "How these apps treat your people",
        rules: [
          {
            icon: "eye",
            title: "Identity documents stay with the provider",
            body: "An identity check takes the document and the selfie in the provider's own flow. Your academy gets the result.",
          },
          {
            icon: "lock",
            title: "Never the Emirates ID number",
            body: "UAE PASS gives a verified name and email, never the Emirates ID number.",
          },
          {
            icon: "shield",
            title: "Never passwords",
            body: "None of these apps can read a password.",
          },
        ],
      },
    ],
  },
  categoryPage: {
    eyebrow: "Category",
    crumbs: "Breadcrumb",
    menu: "Categories",
    facts: {
      apps: "{count} apps",
      services: "Works with {count} services",
      service: "Works with {name}",
      free: "Free",
      paid: "Paid",
      mixed: "Free and paid",
    },
    filter: {
      label: "Filter the apps",
      worksWith: "Works with",
      all: "All",
      ours: "Academorix's account",
      price: "Price",
      any: "Any",
      free: "Free",
      paid: "Paid",
      sort: "Sorted",
      sorts: { az: "A to Z", free: "Free first" },
      shown: "{count} apps shown",
      empty: {
        title: "No app here matches",
        body: "Try another service or price, or see every app in this category.",
        reset: "Show every app",
      },
    },
    alsoNote: "From other categories.",
  },
  appPage: {
    price: {
      per: {
        month: "a month, on {plan}",
        monthSetup: "a month and {setup} set-up once, on {plan}",
        year: "a month, billed yearly, on {plan}",
        yearSetup: "a month, billed yearly, and {setup} set-up once, on {plan}",
        once: "once, on {plan}",
        employees: "a month for {count} employees, then {unit} each, on {plan}",
        check: "a check, on {plan}",
        athlete: "per connected athlete a month, on {plan}",
      },
      add: "Add to your academy",
      addNamed: "Add {name} to your academy in your console",
      opens: "Opens your console.",
      who: "An owner adds it; staff ask an owner, with the price.",
      setUp: "It shows what your plan gives you and how to set it up.",
      includedOn: "Included on {plans}.",
      invoice: "On the invoice of the 1st, with the first partial month.",
      soon: "Paid apps are coming soon. You can't add this one to your academy yet.",
      ask: "Ask for it",
      askNamed: "Ask for {name}",
    },
    gallery: {
      label: "Pictures of {name}",
      position: "{index} of {count}",
      drawn: "drawn from the product, sample academy",
      previous: "Previous picture",
      next: "Next picture",
      watch: "Watch: {caption}",
    },
    does: "What it does",
    access: {
      title: "What it reads and changes",
      reads: "Reads",
      changes: "Changes",
      never: "Never",
      notBuilt: "Nothing is built yet, so it reads and changes nothing.",
    },
    removed: "If you remove it",
    questions: "Questions",
    reviews: {
      title: "Reviews",
      empty:
        "No reviews yet. Reviews from academies show here once there are real ones, never a score before.",
    },
    related: {
      title: "Related apps",
      note: "More from {category}.",
      all: "See the category",
    },
    plans: {
      title: "Price by plan",
      included: "Included",
      contract: "Agreed in your contract",
      notSold: "Not on this plan",
      source: `From the price book, in ${CURRENCY}, no VAT charged.`,
    },
    processing: {
      title: "Who processes its data",
      untraced: "An outside provider, not confirmed yet",
      where: {
        cell: "Academorix's own servers",
        us: "United States",
        eu: "European Union",
        saudi: "Saudi Arabia",
        uae: "United Arab Emirates",
        global: "Worldwide network",
        device: "On the person's own device",
        academy: "Your academy's own account",
        unconfirmed: "Not confirmed yet",
      },
    },
    before: {
      title: "Before you add it",
      billing: "An owner adds it; staff ask an owner",
      tenant: "An owner or an admin sets it up",
      finance: "Finance staff set it up",
      member: "Each member connects their own",
    },
    see: "See {name}",
    items: [
      {
        app: "own-domain",
        lede: "Your console and family sign-up page at an address you own. Add two records where you manage your domain, and we check the rest ourselves.",
        facts: [
          { icon: "globe", text: "Console or website" },
          { icon: "lock", text: "Certificate renews by itself" },
        ],
        ownLine: "Works with the domain provider you already use",
        poster: { photo: "img-033", caption: "Your academy at your own address" },
        frames: [
          {
            caption: "Staff sign in and work at your address",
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
            caption: "Step 1: type the address you own",
            fragment: {
              kind: "sender",
              head: "Your own domain",
              badge: "Console",
              title: "console.elitesports.example",
              note: "Your address on Academorix keeps working.",
              field: { label: "Records to add", value: "TXT and CNAME", badge: "Checking" },
              listLabel: "Checks",
              rows: [
                { strong: "TXT record", time: "Found", text: "The domain is yours." },
                { strong: "CNAME record", time: "Found", text: "It points to Academorix." },
              ],
            },
          },
        ],
        does: [
          {
            icon: "people",
            title: "Staff sign in at your address",
            body: "Your console at an address such as console.elitesports.example.",
          },
          {
            icon: "home",
            title: "Families join there too",
            body: "Your family sign-up page at an address of yours.",
          },
          {
            icon: "mail",
            title: "Links in your emails open there",
            body: "Invites and reminders point to your address.",
          },
        ],
        removed:
          "Your console and sign-up page go back to your address on Academorix, which every plan keeps.",
        questions: [
          {
            q: "What do I need?",
            a: "A domain you own, bought from the company you choose, and access to its DNS records, or the person who manages your domain.",
          },
          {
            q: "How long does it take?",
            a: "As long as your domain provider takes to publish the two records. The console checks them for you, shows each one as it passes, then issues the certificate.",
          },
          {
            q: "Does my Academorix address stop working?",
            a: "No. Your address on Academorix stays yours on every plan, so links people already have still reach your academy.",
          },
          {
            q: "What do people see while they sign in?",
            a: "Your academy's name and crest at your own address, on the same sign-in they already know.",
          },
        ],
        priceNote: "A month, for one address of yours.",
        partnersNote: {
          body: "The domain provider you already use: any company that lets you add a TXT and a CNAME record.",
          note: "No partner account to connect.",
        },
        before: [
          { icon: "globe", text: "A domain you own" },
          { icon: "key", text: "Access to its DNS records" },
        ],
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
    action: { label: "Request an app", href: "#request" },
    fine: "Only the tool, what it should do and an email to answer.",
    dialog: {
      title: "Request an app",
      lede: "We read every request and write back when it is planned.",
      close: "Close",
      tool: "Which tool?",
      purpose: "What should it do?",
      email: "Your email, to answer",
      emailHint: "Used only to answer this request.",
      academy: "Academy, from your session: {academy}",
      remove: "Remove",
      cancel: "Cancel",
      send: "Send the request",
      sending: "Sending your request",
      retry: "Try again",
      errors: {
        tool: "Name the tool you need.",
        purpose: "Say in a few words what it should do.",
        email: "Enter a full email address.",
      },
      limited: "Too many requests from this network. Try again in a few minutes.",
      failed: "Your request did not go through. Try again.",
      doneTitle: "Request sent",
      done: "We will write to {email} when it is planned.",
    },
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
