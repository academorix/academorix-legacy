/**
 * Documents of the "trust" area in the 2026-11 redesign (part of the local snapshot, the seed of
 * the Sanity dataset). A document here with the same type and slug as an earlier one replaces it.
 *
 * `/trust` replaces the trust page of `docs/safety.ts`: every earlier section is kept (practices,
 * residency, sub-processors, certifications, DPA, disclosure, closing band), the residency gets
 * its map, and the boards add a "who can see what" band. Canvas v43 (15 Nov): the
 * hero is the scene of who reads the data and who helps run it (board LandSecurity), `/security`
 * and `/trust/data-residency` are light pages with their own heroes (boards LandSecurityPage and
 * LandDataResidency), each with its own one lime action.
 *
 * Every claim is checked against the repo: the data-region registry (`@academorix/domain`
 * `data-regions.ts`, ADR 0046) for where data is stored and which outside processors a region uses,
 * the AI notice texts (`apps/academorix/docs/src/internal/policies/ai-consent-texts.md` A9) for AI processing, and the PII table
 * in AGENTS.md. Nothing here claims a certification, audit or regulator approval. What could not be
 * checked stays off the page (see the trust area's hand-over notes).
 */
import {
  DEMO_HREF,
  LEGAL_ENTITY,
  START_TRIAL_HREF,
} from "../../../../../functions/marketing/site.function";
import { price } from "../../../prices/tokens.constant";
import type { AnyDoc, PageDoc, RegionCellsSection } from "../../schema";
import { TRIAL_DAYS_TOKEN } from "../../../prices/plan-tokens.constant";
import { DATA_LOCATION } from "@academorix/domain/company-facts";
import { AI_PROCESSING } from "../../ai-processing.constant";

const DL_EN = DATA_LOCATION.en;
const AI_EN = AI_PROCESSING.en;

/**
 * The move promise, word for word from the owner-signed interim EU hosting package (3 Dec 2026,
 * FIG-88; legal v1.0.5 privacy §10 and DPA §8): 14 days' written notice ahead of a move that is
 * not forced, and notice within 72 hours after a move an outage or the impairment of a region forces.
 */
const MOVE_NOTICE =
  "We give academies at least 14 days' written notice before a planned move to another location, naming the location and the date. If an outage or the impairment of a region forces a move, we tell them in writing within 72 hours after the move starts, naming the location and the reason.";

/** The signed status of a Gulf location (owner-signed interim EU hosting package, 3 Dec 2026). */
const PAUSED = "Paused due to current circumstances";

/**
 * Every hosting location and its signed status (legal v1.0.5 privacy §10 and DPA §8 point to the
 * Trust page for it): the EU, Milan, Italy, active and temporary; the UAE, Bahrain and Saudi
 * Arabia paused due to current circumstances. Shown on `/trust` and `/trust/data-residency`. The
 * keys are not data-region ids, so each cell's status is the one written here.
 */
const LOCATION_CELLS: RegionCellsSection["cells"] = [
  {
    key: "qa",
    name: "European Union: Milan, Italy",
    chip: "Active (temporary)",
    status: "live",
    flag: "IT",
    body: "Amazon Web Services eu-south-1. Records, files, video, backups and the audit log for every academy, with its own databases.",
    points: [
      "Used only while no Gulf location can be used",
      `Backed up automatically ${DL_EN.short}, with point-in-time recovery`,
      "At least 14 days' written notice before a planned move to another location; within 72 hours after a forced move starts",
      "Copies in the old region, backups included, deleted within 90 days of a move",
    ],
  },
  {
    key: "ae",
    name: "United Arab Emirates",
    chip: PAUSED,
    status: "paused",
    flag: "AE",
    body: "A Gulf location.",
    points: ["Academy data returns to the Gulf when service resumes"],
  },
  {
    key: "bh",
    name: "Bahrain",
    chip: PAUSED,
    status: "paused",
    flag: "BH",
    body: "A Gulf location.",
    points: ["Academy data returns to the Gulf when service resumes"],
  },
  {
    key: "sa",
    name: "Saudi Arabia",
    chip: PAUSED,
    status: "paused",
    flag: "SA",
    body: "A Gulf location.",
    points: ["Academy data returns to the Gulf when service resumes"],
  },
];

/** A per-check price from the price book: a token the content loader fills in the visitor's currency. */
const perCheck = (key: "checks.identity" | "checks.background") => price(`meter.${key}`);

const TRUST: PageDoc = {
  _type: "page",
  _id: "page.trust",
  slug: "trust",
  path: "/trust",
  title: "Trust centre",
  seo: {
    title: "Trust centre: security, residency and privacy",
    description:
      "How Academorix protects academy and family data: security, hosting, sub-processors, DPAs, SOC 2 status and responsible disclosure.",
  },
  sections: [
    {
      _type: "trustHero",
      _key: "hero",
      eyebrow: "Trust centre",
      title: "Know who sees your data",
      titleMark: "your data",
      body: `Academies trust us with children's records. This page sets out how we protect them, where they live, who helps us run the service, and what we are working towards. Academorix is a brand of ${LEGAL_ENTITY.legalName}.`,
      ctas: [
        { label: "Request a DPA", href: "#dpa", variant: "secondary" },
        { label: "Guardian safety features", href: "/safety", variant: "tertiary" },
      ],
      chips: [{ text: "Hosted in Milan, Italy", flag: true }, { text: "Isolated per academy" }],
      scene: {
        label:
          "A map of where data lives and who touches it: the academy's records are hosted on Amazon Web Services in Milan, Italy; families, coaches, medical staff, academy staff and Academorix support read them within their role; Resend, Twilio and PostHog help run the service; Anthropic (United States) processes Assistant questions only when it is on",
        readersLabel: "Who reads it",
        helpersLabel: "Who helps run it",
        readers: [
          {
            icon: "persons",
            title: "Families",
            body: "Their own child's records, and who opened them",
          },
          {
            icon: "shield",
            title: "Coaches",
            body: "Their athletes; the medical card only while on duty",
          },
          {
            icon: "heart",
            title: "Medical staff",
            body: "Clearances and clinical notes, by medical role",
          },
          {
            icon: "card",
            title: "Academy staff",
            body: "By role, branch or team, never more",
          },
          {
            icon: "clock",
            title: "Academorix support",
            body: "Only after the academy allows it, for a set time",
          },
        ],
        hub: {
          label: "Hosted in Milan, Italy",
          title: "Your academy's data",
          body: "Records, files, photos, video and backups. Amazon Web Services, Milan, Italy (eu-south-1).",
          chips: ["Encrypted", "Isolated per academy"],
        },
        helpers: [
          {
            title: "Email and texts",
            body: "Message delivery",
            providers: ["Resend", "Twilio"],
          },
          {
            flag: "EU",
            title: "European Union",
            body: "Product analytics, with consent",
            providers: ["PostHog"],
          },
          {
            title: "AI processing, only when the Assistant is on",
            body: "Processed, not used to train models. Never medical or safeguarding records.",
            providers: ["Anthropic"],
          },
        ],
      },
    },
    {
      _type: "trustPractices",
      _key: "practices",
      anchor: "security",
      eyebrow: "Security practices",
      title: "What we do, every day",
      lede: "These are our working practices and commitments. Where something is still being built, we say so.",
      items: [
        {
          icon: "lock",
          title: "Encryption in transit and at rest",
          body: "Traffic uses TLS. Databases, backups and file storage are encrypted at rest.",
        },
        {
          icon: "key",
          title: "Least-privilege access",
          body: "Staff access to production is limited to named people who need it, is time-bound, and is reviewed.",
        },
        {
          icon: "file",
          title: "Audit logging",
          body: "Access to athlete records is written to an audit log. Families can read the part about their own child.",
        },
        {
          icon: "database",
          title: "Backups and recovery",
          body: `Data is backed up automatically ${DL_EN.short}, with point-in-time recovery, and restores are rehearsed rather than assumed.`,
        },
        {
          icon: "persons",
          title: "Tenant isolation",
          body: "Each academy's data is isolated in the application and again in the database by row-level security, so a missed filter returns nothing.",
        },
        {
          icon: "fingerprint",
          title: "Strong sign-in",
          body: "Accounts support two-step sign-in and passkeys, and academies can require two-step sign-in for every admin.",
        },
      ],
    },
    {
      _type: "dataResidency",
      _key: "residency",
      anchor: "data-residency",
      tone: "night",
      eyebrow: "Data residency",
      title: "Your data is hosted in Milan, Italy",
      titleMark: "Milan, Italy",
      lede: `${DL_EN.long} ${MOVE_NOTICE} ${AI_EN.where}`,
      stores: [
        "Athlete, family and staff records, files, photos and media, video and video analysis, backups, activity logs",
      ],
      points: [
        {
          icon: "globe",
          title: "No silent moves.",
          body: MOVE_NOTICE,
        },
        {
          icon: "eyeOff",
          title: "Analytics without children.",
          body: "Product analytics receive opaque ids only. Children's names, photos and medical notes never leave the product.",
        },
        {
          icon: "server",
          title: "One region per academy.",
          body: "Each region has its own databases, files and backups. Only a list of web addresses and their region is shared, with no names and no people.",
        },
        {
          icon: "file",
          title: "Yours to take.",
          body: "Export all academy data, or download the data report, at any time.",
        },
      ],
      note: "Some sub-processors, such as email delivery and analytics, process limited data to do their job. They're listed below.",
      map: {
        label: "Map: where academy data is stored and processed",
        arcLabel: "Processed, not used to train models",
        home: {
          label: "Your academy",
          body: "The console, the apps and your academy website.",
          points: [
            "What you enter is hosted on Amazon Web Services in Milan, Italy",
            `Assistant questions leave ${DL_EN.country} only while the Assistant is on. It is on from day one, and one switch turns it off`,
            "Switch the Assistant off at any time: all AI processing stops and everything else keeps working",
          ],
        },
        storedLabel: "Stored here",
        card: {
          happensLabel: "What happens here",
          providerLabel: "Provider and region",
          link: { label: "Providers on the Trust page", href: "/trust#sub-processors" },
          close: "Close",
        },
        places: [
          {
            key: "qa",
            kind: "stored",
            name: "Italy",
            short: "Italy",
            role: "Hosted here",
            chip: "Active (temporary)",
            happens:
              "Hosted here: records, files, photos, video, backups and activity logs. Nothing else keeps a copy.",
            providerRegion: "Amazon Web Services, Milan (eu-south-1)",
            where:
              "Data centre: Amazon Web Services in Milan, Italy (region eu-south-1). Encore Cloud deploys the application into our Google Cloud project.",
            points: [
              "Encrypted in transit and at rest",
              "Each academy isolated in the app, and again by the database",
              `Backed up automatically ${DL_EN.short}, with point-in-time recovery`,
            ],
            foot: MOVE_NOTICE,
            listWhere: "Hosted here: Amazon Web Services, Milan (eu-south-1)",
            listPoints: [
              "Athlete, family and staff records, files, photos, video and video analysis, backups, activity logs",
              "Encrypted in transit and at rest",
              "Each academy isolated, and again by the database",
              "Encore Cloud deploys the application into our Google Cloud project",
            ],
          },
          {
            key: "us-ai",
            kind: "ai",
            name: "United States",
            short: "United States",
            role: "AI processing",
            chip: "Processed, not used to train models",
            where: "AI processing: Anthropic, through its API",
            happens: `Processed only, not kept: the question is answered and the records stay ${DL_EN.short}.`,
            providerRegion: "Anthropic, through its API, United States",
            points: [
              AI_EN.onFromDayOne,
              "Email addresses and ID numbers removed before sending; never medical or safeguarding records",
              "A child's data only with their family's AI consent",
              "Not used to train AI models",
              "Not used to train models by the provider",
            ],
            foot: `The answer comes back. Your academy's records stay stored ${DL_EN.short}. Turning the Assistant off stops all AI processing in the United States.`,
            listPoints: [
              AI_EN.onFromDayOne,
              "Contact details removed; never medical or safeguarding records",
              "Not used to train AI models",
              "Not used to train models by the provider",
            ],
          },
          {
            key: "eu-subs",
            kind: "sub",
            name: "European Union",
            short: "EU",
            role: "Sub-processors",
            chip: "Sub-processors",
            where: "PostHog",
            happens:
              "Processed only for this one job: product analytics, with consent and opaque ids.",
            providerRegion: "PostHog, European Union",
            points: [
              "PostHog: product analytics, with consent. Opaque ids and usage events, never children's personal data",
            ],
            listPoints: ["PostHog: product analytics with consent, opaque ids only"],
          },
          {
            key: "ksa",
            kind: "future",
            name: "Saudi Arabia",
            short: "Saudi Arabia",
            chip: PAUSED,
            happens:
              "Paused due to current circumstances. Academy data returns to the Gulf when service resumes.",
            providerRegion: "A Gulf location",
            where:
              "A Gulf location, paused due to current circumstances, like the UAE and Bahrain.",
            points: [],
            listWhere: "A Gulf location",
            listPoints: [PAUSED, "Academy data returns to the Gulf when service resumes"],
          },
          {
            key: "demo",
            kind: "demo",
            name: "Demo",
            short: "Demo",
            chip: "Fake data only",
            where: "Sales demos and screenshots",
            points: ["A real academy can never be created there"],
          },
        ],
        legend: {
          stored: "Hosted in Milan, Italy: records, files, backups",
          ai: "AI processing: processed, not used to train models",
          sub: "Sub-processor location",
          future: PAUSED,
        },
        hint: "Use Tab to move between places",
        pause: "Pause animation",
        play: "Play animation",
        listTitle: "Every place on the map, as a list",
        more: [
          {
            icon: "globe",
            lead: "Websites:",
            text: "Cloudflare, hosting and delivery of our websites",
          },
          {
            icon: "server",
            lead: "Deployment platform:",
            text: "Encore Cloud, deploying the application into our Google Cloud project",
          },
          {
            icon: "globe",
            lead: "Also on the list:",
            text: "Stripe, Resend, Twilio, Unifonic, Expo, Footbar, Better Stack, Sanity and Google Analytics 4",
          },
          {
            icon: "eyeOff",
            lead: "Off for now:",
            text: "reading scanned documents (Amazon Textract) and Google Wallet passes",
          },
        ],
        link: { label: "All sub-processors", href: "#sub-processors" },
      },
    },
    {
      // The status of each hosting location, as legal v1.0.5 privacy §10 and DPA §8 say the Trust
      // page shows it (owner-signed interim EU hosting package, 3 Dec 2026, ACA-3137).
      _type: "regionCells",
      _key: "locations",
      anchor: "locations",
      title: "Where academy data is hosted, and the status of each location",
      titleMark: "the status of each location",
      lede: "Academy data, including backups, is hosted with Amazon Web Services (AWS), in one location at a time. Backups are kept in the same location as the data. Our home locations are in the Gulf. We use the location in Italy only while no Gulf location can be used because of a provider outage or the impairment of a region. When service resumes in the Gulf, we move academy data back to a Gulf location.",
      cells: LOCATION_CELLS,
    },
    {
      _type: "trustAccess",
      _key: "access",
      anchor: "access",
      eyebrow: "Who can see what",
      title: "Every look is limited, and logged",
      rows: [
        {
          eyebrow: "Roles",
          title: "People see what their role allows",
          body: "Owners choose each person's role and the branches or teams it covers. A coach sees the athletes they coach; a medical record needs a medical role, which an owner or admin does not get by default.",
          checks: [
            "Roles scoped to the academy, a branch, a team or a person",
            "Medical and safeguarding records only for the roles that need them",
            "Academorix support can see an academy only after the academy allows it, for a set time",
          ],
          shot: {
            frame: "stage",
            src: "/shots/trust/step-up-confirm.webp",
            width: 1600,
            height: 1600,
            alt: "Confirm it's you before a sensitive action: exporting November pay with full bank details asks for a passkey or an authenticator code, and is recorded in the audit log.",
            caption: "Before an export with bank details, staff confirm it's them.",
          },
        },
        {
          eyebrow: "Audit log",
          title: "Changes recorded, values masked",
          body: "Every change is written to the audit log with who made it and when. Personal and special-category values stay hidden in the list; revealing them needs the right permission and a reason, and the reveal is logged too.",
          checks: [
            "Owners and admins read the audit log",
            "Families read who opened their own child's medical card, photos and reports",
            "Log lines can't be edited or deleted",
          ],
          shot: {
            frame: "stage",
            src: "/shots/trust/audit-masked.webp",
            width: 1600,
            height: 874,
            alt: "An audit log entry for a safeguarding case update: status, assigned to and readers are hidden as special category, with a Reveal values button.",
            caption: "Special-category values stay hidden until someone gives a reason.",
          },
        },
      ],
    },
    {
      _type: "subProcessorTable",
      _key: "sub-processors",
      anchor: "sub-processors",
      tone: "muted",
      eyebrow: "Sub-processors",
      title: "Who helps us run the service",
      lede: "Every provider that touches personal data, grouped by purpose, with the data each one sees and where it is processed. It matches Annex C of our DPA.",
      columns: ["Purpose", "Data", "Location", "Provider"],
      // DPA v1.0.1 Annex C (apps/academorix/docs/src/internal/policies/legal/v1.0.1/dpa.en.md §17), in its order and words (ACA-2108); its
      // AWS hosting line stays in the legal text only: AWS holds no academy data, and served copy
      // never repeats that line (CTO ruling 28 Nov, ACA-2543).
      groups: [
        {
          label: "Core infrastructure",
          rows: [
            {
              purpose: "Application hosting, databases, file storage and backups",
              data: "All academy data",
              location: "Milan, Italy · eu-south-1",
              country: "IT",
              provider: "Amazon Web Services",
            },
            {
              purpose:
                "Provisions and deploys the application into our Google Cloud project and receives tracing metadata. It stores no academy data",
              data: "Tracing metadata, no academy data",
              location: "Not stated in our DPA",
              provider: "Encore Cloud",
            },
          ],
        },
        {
          label: "Payments",
          rows: [
            {
              purpose:
                "Card and other online payments: plan fees, and, for academies that switch on online payments, family payments and payouts (Stripe Connect)",
              data: "Payer billing details, payout details",
              // Annex C states no location for Stripe.
              location: "Not stated in our DPA",
              provider: "Stripe",
            },
          ],
        },
        {
          label: "Email, SMS and push",
          rows: [
            {
              purpose: "Delivery of transactional email",
              data: "Recipient address and message",
              location: "Not stated in our DPA",
              provider: "Resend",
            },
            {
              purpose: "Delivery of SMS messages and sign-in verification codes",
              data: "Recipient phone number and message",
              location: "Not stated in our DPA",
              provider: "Twilio",
            },
            {
              purpose: "Delivery of SMS messages",
              data: "Recipient phone number and message",
              location: "Not stated in our DPA",
              provider: "Unifonic",
            },
            {
              purpose: "Delivery of push notifications to the mobile apps",
              data: "Device token and notification text",
              location: "Not stated in our DPA",
              provider: "Expo",
            },
            {
              purpose: "Delivery of push notifications to Android devices, through Expo",
              data: "Device token and notification text",
              location: "Not stated in our DPA",
              provider: "Google (Firebase Cloud Messaging)",
            },
            {
              purpose: "Delivery of push notifications to iPhones and iPads, through Expo",
              data: "Device token and notification text",
              location: "Not stated in our DPA",
              provider: "Apple (Apple Push Notification service)",
            },
          ],
        },
        {
          label: "Product and website",
          rows: [
            {
              // the owner-signed Cloudflare Stream addition (3 Dec 2026): Cloudflare named for video
              purpose:
                "Hosting and delivery of our websites, protection against attacks, and routing of traffic to the Service, including academies' own web addresses; and live streams, clips and replays in an academy's community (Cloudflare Stream), only with a guardian's community video yes, off for now",
              data: `Website traffic; forms pass through to storage ${DL_EN.short}; community video and audio of people on camera`,
              location: "Not stated in our DPA",
              provider: "Cloudflare",
            },
            {
              purpose: "Content management for our website",
              data: "No academy data",
              location: "Not stated in our DPA",
              provider: "Sanity",
            },
            {
              purpose: "Product analytics and masked session replay, only with consent",
              data: "Opaque ids and usage events, no personal data",
              location: "European Union",
              country: "EU",
              provider: "PostHog",
            },
            {
              purpose: "Website analytics on academorix.com only, only with consent",
              data: "Website usage, no academy data",
              location: "Not stated in our DPA",
              provider: "Google Analytics 4",
            },
          ],
        },
        {
          label: "Wearables",
          rows: [
            {
              purpose: "Optional wearables integration, only when a guardian consents",
              data: "Training sessions from the athlete's device",
              location: "Not stated in our DPA",
              provider: "Footbar",
            },
          ],
        },
        {
          label: "Reliability",
          rows: [
            {
              purpose: "Our status page (status.academorix.com)",
              data: "Email address, if you subscribe",
              location: "Not stated in our DPA",
              provider: "Better Stack",
            },
            {
              purpose:
                "Crash and error reports from our apps and websites, without names, email addresses or academy records",
              data: "Crash and error reports, no personal data",
              location: "European Union",
              country: "EU",
              provider: "Sentry",
            },
          ],
        },
        {
          label: "AI",
          rows: [
            {
              purpose:
                "Academorix AI (the Claude API), on from day one until an academy switches it off. Not used to train AI models",
              data: "Contact details removed. Not used to train models",
              location: "United States",
              country: "US",
              provider: "Anthropic",
            },
          ],
        },
      ],
      note: "Before we add or replace a sub-processor, we update this list and give the notice our DPA sets out.",
    },
    {
      _type: "certRoadmap",
      _key: "roadmap",
      anchor: "roadmap",
      eyebrow: "Certifications",
      title: "Where we're heading",
      lede: "Independent certification is next. We are preparing for SOC 2 Type I, starting with an independent review of how our controls are designed. Until then, our security questionnaire and DPA are available on request.",
      items: [
        {
          name: "SOC 2 Type I",
          status: "inPreparation",
          body: "An independent auditor reviews how our controls are designed. This page shows the report date once it is issued.",
        },
      ],
      statusLabels: { planned: "Planned", inPreparation: "Preparing" },
    },
    {
      _type: "dpaRequest",
      _key: "dpa",
      anchor: "dpa",
      tone: "muted",
      eyebrow: "Data processing agreement",
      title: "Request our DPA",
      lede: "Academies are the data controller; we process data on their behalf. Our DPA sets out how, including the UAE and Saudi personal data protection laws and GDPR-style terms.",
      points: [
        "Processing only on the academy's instructions",
        "Sub-processor notice before changes",
        "Help with guardians' access, export and erasure requests",
        "Breach notification without undue delay",
        "DPA and full sub-processor list on request",
      ],
      links: [
        { label: "Privacy policy", href: "/legal/privacy" },
        { label: "DPA summary", href: "/legal/dpa" },
      ],
      formNote: "Takes a minute. We send the DPA to your work email.",
    },
    {
      _type: "disclosure",
      _key: "disclosure",
      anchor: "disclosure",
      eyebrow: "Responsible disclosure",
      title: "Found a vulnerability?",
      lede: "We welcome reports from researchers and will work with you in good faith.",
      contact: "security@academorix.com",
      guidelines: [
        "Give us reasonable time to fix an issue before disclosing it.",
        "Never access, change or keep data that isn't yours, especially children's data.",
        "Don't run tests that degrade the service for academies or families.",
        "Tell us how to reproduce it; we'll keep you updated as we fix it.",
      ],
    },
    {
      _type: "cta",
      _key: "cta",
      title: "Have a security questionnaire?",
      body: "We answer security questionnaires on request. Bring yours to a demo and we'll go through it with you, line by line.",
      primary: { label: "Book a demo", href: "/demo" },
      secondary: { label: "Guardian safety", href: "/safety" },
    },
  ],
};

/**
 * `/security` (board LandSecurityPage, canvas v43): how one academy is kept apart from another. A
 * light page; its own hero is the layers a request passes through beside the cropped access log,
 * and its one lime action is "Request our security pack" (hero and closing band). Screens are
 * captured from the board (`public/shots/trust/security-*`) and sit in the tray. Check prices come
 * from the price book.
 */
const SECURITY: PageDoc = {
  _type: "page",
  _id: "page.security",
  slug: "security",
  path: "/security",
  title: "Security",
  seo: {
    title: "Security: how one academy is kept apart from another",
    description:
      "Tenant isolation, encryption, roles, sign-in, staff checks, the audit log and support access at Academorix, and what comes next for certification.",
  },
  sections: [
    {
      _type: "securityHero",
      _key: "hero",
      eyebrow: "Security",
      audience: "For IT, procurement and data protection officers",
      title: "One bug must never open another academy's records",
      titleMark: "another academy's records",
      body: "Academies trust us with children's records. This is how they are protected, who can open them, and how you can check. We say what is built, and what comes next.",
      ctas: [
        { label: "Request our security pack", href: "/contact", variant: "primary" },
        { label: "Book a demo", href: DEMO_HREF, variant: "secondary" },
      ],
      layersLabel:
        "The layers a request passes through: sign-in, session, roles, database, encryption and log",
      layers: [
        {
          title: "Sign-in",
          body: "Your own sign-in, or UAE PASS. Admins also need a second step.",
          chips: [{ text: "Second step required", tone: "ok" }],
        },
        {
          title: "Session",
          body: "The academy comes from your signed-in session, never from a request.",
          chips: [{ text: "Elite Sports Academy" }],
        },
        {
          title: "Roles",
          body: "Each person sees only what their role opens. Owners and admins cannot read safeguarding cases.",
          chips: [{ text: "Owner" }, { text: "Rota only", tone: "warn" }],
        },
        {
          title: "Database",
          body: "Row-level security on every academy table. A forgotten filter returns nothing.",
          chips: [{ text: "Checked on every row", tone: "ok" }],
        },
        {
          title: "Encryption and log",
          body: "TLS in transit, encrypted at rest. Every read of a child's sensitive record is logged.",
          chips: [{ text: "Logged with a reason", tone: "ok" }],
        },
      ],
      shot: {
        frame: "browser",
        src: "/shots/trust/security-hero-log.webp",
        width: 1600,
        height: 1710,
        alt: "The access log: every staff read of a child's sensitive records, with who, what and when. Dr Leila Farouk opened a medical card, Sara Nasser a safeguarding record and Omar Haddad a medical card; the reason given for the first is a pre-session check before U14 Basketball at 16:30.",
      },
      caption: "Sample data: the access log of an invented academy.",
    },
    {
      _type: "trustSays",
      _key: "at-a-glance",
      anchor: "at-a-glance",
      items: [
        {
          title: "Walled twice",
          body: "The application and the database each keep academies apart.",
        },
        {
          title: "Opened on the record",
          body: "Every read of a child's sensitive records is logged, with a reason.",
        },
        {
          title: DL_EN.label,
          body: "Records, files, video and backups.",
          link: { label: "Where, exactly", href: "/trust/data-residency" },
        },
      ],
    },
    {
      _type: "trustWalls",
      _key: "isolation",
      anchor: "isolation",
      eyebrow: "Tenant isolation",
      title: "One academy never sees another",
      lede: "Children's records are the point of the product, so the wall between academies is built twice. A mistake in one layer is caught by the other.",
      checks: [
        "Academy comes from the session, never from a request",
        "Row-level security on every academy table",
        "A forgotten filter returns nothing",
        "Tested on every service before it ships",
      ],
      flow: {
        requestLabel: "A request",
        request: "Open the U12 Girls register",
        steps: [
          {
            title: "The application asks who you are",
            body: "The academy comes from your signed-in session. A request can name an academy, but it is never believed.",
            icon: "lock",
          },
          {
            title: "The database checks every row again",
            body: "Row-level security is on for every academy table. A filter that someone forgets returns nothing, not someone else's rows.",
            icon: "database",
          },
        ],
        outcomes: [
          { title: "Elite Sports Academy", body: "Its own rows", kind: "own" },
          { title: "Another academy", body: "No rows. Not even a count.", kind: "none" },
        ],
      },
      captionLead: "Two checks.",
      caption:
        "The second one is in the database, so it holds even when application code is wrong.",
    },
    {
      _type: "trustRow",
      _key: "encryption",
      anchor: "encryption",
      eyebrow: "Encryption",
      title: "Encrypted on the way and at rest",
      lede: "Everything that moves is wrapped in TLS, and everything stored is encrypted: databases, backups and the files families upload.",
      checks: [
        "TLS for every connection to the console, apps and website",
        "Databases, backups and file storage encrypted at rest",
        "Files kept in a private store, opened by short-lived signed links, never public addresses",
        "Uploads scanned before anyone can open them",
        "Bank details masked everywhere; a full value leaves only in an audited export",
      ],
      flip: true,
      shot: {
        frame: "browser",
        src: "/shots/trust/security-data-settings.webp",
        width: 1600,
        height: 753,
        alt: "Backups in the console's data settings: automatic backups of databases and files in Milan, Italy, point-in-time recovery on, restore rehearsal scheduled, and encryption in transit and at rest.",
        caption: `are stored ${DL_EN.short}, like the records, with point-in-time recovery.`,
      },
      captionLead: "Backups",
    },
    {
      _type: "trustRow",
      _key: "roles",
      anchor: "roles",
      eyebrow: "Access control and roles",
      title: "Each person sees what their job needs",
      lede: "Roles say what a person can do, and a team or branch says where. Medical notes and safeguarding cases sit behind their own restricted permissions that no role inherits by default.",
      checks: [
        "Owner, admin, coach, front desk, finance and medical, or a custom role",
        "Reach by academy, branch or team",
        "Families see only their own children",
        "Preview the app as any role before you grant it",
        "Changes to a role are written to the audit log",
      ],
      shot: {
        frame: "browser",
        src: "/shots/trust/security-roles.webp",
        width: 1600,
        height: 835,
        alt: "Roles and permissions: admin, coach, front desk and finance against seeing athletes, editing after the day, refunding a payment, and reading clinical notes or safeguarding cases, which no role has. Coaches see their own teams.",
        caption: "The app hides what you cannot do, and the server answers anyway.",
      },
      captionLead: "Permissions are decided by the server.",
    },
    {
      _type: "trustRow",
      _key: "sign-in",
      anchor: "sign-in",
      eyebrow: "Sign-in",
      title: "Strong sign-in without a wall of rules",
      lede: "Email first, then a passkey or an authenticator code. Academies can require a second step for every admin, and sensitive actions ask again.",
      checks: [
        "Passkeys, email, Google, Apple and UAE PASS",
        "Second step required for admins when you choose",
        "Step-up before sensitive actions",
        "Sessions end on sign-out, and the device key is cleared",
      ],
      flip: true,
      shot: {
        frame: "browser",
        src: "/shots/trust/security-sign-in.webp",
        width: 1600,
        height: 1001,
        alt: "Sign in to Elite Sports Academy: an email field, continue with email, use a passkey, Google, Apple and UAE PASS, and a second step required for admins.",
        caption: "",
      },
      captionLead: "Sample sign-in.",
    },
    {
      _type: "trustRow",
      _key: "staff-verification",
      anchor: "staff-verification",
      eyebrow: "Staff verification",
      title: "Know who is working with children",
      lede: "Every staff member has one approved official photo and credentials with dates. Families and athletes keep drawn avatars, so a child's face is never the face of the product.",
      checks: [
        "One approved official photo shown with a verified mark",
        "Background check, coaching licence and first aid with expiry dates",
        "Assignment warns or blocks when a credential lapses",
        `Identity checks for adults are an add-on, ${perCheck("checks.identity")} a check`,
        `UAE background checks are an add-on, ${perCheck("checks.background")} a check`,
      ],
      shot: {
        frame: "browser",
        src: "/shots/trust/security-staff-record.webp",
        width: 1600,
        height: 842,
        alt: "Staff record of Omar Haddad, head coach at Downtown Sports Park, with his official photo approved, a valid background check and coaching licence, and first aid expiring on 22 November.",
        caption: "Identity and background checks are an add-on.",
      },
      captionLead: "Sample staff record.",
    },
    {
      _type: "trustRow",
      _key: "audit-log",
      anchor: "audit-log",
      eyebrow: "Audit log",
      title: "Every opening is on the record",
      lede: "The audit log is tamper-evident and written by the server. Personal and special-category values stay masked until someone with permission gives a reason, and that reveal is logged too.",
      checks: [
        "Who, what, when and the reason, with before and after for changes",
        "Masked values, revealed only with a reason",
        "Families read every staff view of their own child's records",
        "Safeguarding reads are logged and hidden from the family's view",
        "Kept for seven years",
      ],
      link: { label: "Read the access log", href: "/safety#access-log" },
      flip: true,
      shot: {
        frame: "browser",
        src: "/shots/trust/security-access-log.webp",
        width: 1600,
        height: 942,
        alt: "The access log: Dr Leila Farouk opened a medical card for a pre-session check, Sara Nasser a safeguarding record for case evidence (rota only), Omar Haddad a medical card while on duty, and Mariam Saleh updated a pay profile with the values hidden.",
        caption: "a family reads for its own child, and an admin reads for the academy.",
      },
      captionLead: "The access log",
    },
    {
      _type: "trustRow",
      _key: "support-access",
      anchor: "support-access",
      eyebrow: "Support access",
      title: "We see your academy only when you say so",
      lede: "Academorix staff have no standing access to an academy's records. You allow it, for a set time and a stated reason, and every request made in the session is recorded.",
      checks: [
        "Time-boxed grants you can withdraw at any moment",
        "Each request logged with method, page and outcome",
        "Special-category pages redacted in the activity view",
        "Our support chat runs on our own servers and receives only a user id, role, academy name, plan and language",
      ],
      shot: {
        frame: "browser",
        src: "/shots/trust/security-support-access.webp",
        width: 1600,
        height: 775,
        alt: "Support access settings: a grant for a support ticket that ends in 2 hours, allowed by Mariam Saleh with a reason, with buttons to withdraw it now or see what was opened, and the support session lines.",
        caption: "The session lines are shown to your owners and admins.",
      },
      captionLead: "Sample grant.",
    },
    {
      _type: "trustSteps",
      _key: "incident-response",
      anchor: "incident-response",
      eyebrow: "Incident response",
      title: "If something goes wrong, you hear it from us first",
      lede: "A written plan, practised, with one rule: the academy is told directly, and told the truth.",
      items: [
        {
          title: "Detect and contain",
          body: "Alerts reach the engineers on call, and the affected service is isolated first.",
        },
        {
          title: "Tell the academy",
          body: "Affected academies hear from us directly, with what happened and what it touched.",
        },
        {
          title: "Fix and verify",
          body: "We repair the cause, restore from backup if needed and check the result.",
        },
        {
          title: "Learn in the open",
          body: "A written review follows, and the fix goes into the tests so it stays fixed.",
        },
      ],
    },
    {
      _type: "trustCards",
      _key: "disclosure",
      anchor: "disclosure",
      layout: "side",
      eyebrow: "Responsible disclosure",
      title: "Found something? Tell us",
      lede: "We welcome good-faith research and answer every report. Our security contact is published in a security.txt file on the site, with the details of how to reach us and how we reply.",
      links: [{ label: "Read security.txt", href: "/.well-known/security.txt" }],
      items: [
        {
          icon: "mail",
          title: "Report it privately",
          body: "Send what you found and how to repeat it. Please do not read or change other people's data.",
        },
        {
          icon: "check",
          title: "We reply and fix",
          body: "You get an acknowledgement, updates while we work, and credit when the fix ships if you want it.",
        },
      ],
    },
    {
      _type: "trustRoadmap",
      _key: "certification",
      anchor: "certification",
      eyebrow: "Certification roadmap",
      title: "Independent certification is next",
      lede: "We are preparing for SOC 2 Type I, followed by an independent penetration test. We will claim each one on the day it exists, and not before.",
      items: [
        {
          chip: "Today",
          tone: "ok",
          title: "Working practices",
          points: [
            "Data processing agreement signed on request",
            "Security questionnaires answered during onboarding",
            "Isolation, audit log and backups tested",
            "Child safety commitments written down",
          ],
        },
        {
          chip: "Next",
          tone: "next",
          title: "SOC 2 Type I",
          points: [
            "We are preparing for SOC 2 Type I, the first independent report on how we run security",
            "Policies and evidence are being collected now",
            "The trust centre will say the day the report exists",
          ],
        },
        {
          chip: "Then",
          tone: "next",
          title: "Independent penetration test",
          points: [
            "A test by an independent firm, with findings summarised for customers",
            "A sub-processor list you can subscribe to",
            "A public status page with incident history",
          ],
        },
      ],
    },
    {
      _type: "trustProviders",
      _key: "providers",
      anchor: "providers",
      eyebrow: "Who helps us run it",
      title: "Our providers, by name",
      lede: "Each provider does one job and receives only what that job needs. A full, subscribable list is coming, and the data residency page shows where each one sits.",
      links: [
        { label: "Data residency", href: "/trust/data-residency" },
        { label: "Trust centre", href: "/trust" },
      ],
      tiles: [
        "Amazon Web Services",
        "Stripe",
        "Resend",
        "Twilio",
        "Unifonic",
        "PostHog",
        "Expo",
        "Anthropic",
        "Footbar",
      ],
    },
    {
      _type: "trustClosing",
      _key: "cta",
      anchor: "questionnaire",
      title: "Send us your security questionnaire",
      primary: { label: "Request our security pack", href: "/contact", variant: "primary" },
      secondary: { label: "Book a demo", href: DEMO_HREF, variant: "secondary" },
    },
  ],
};

/**
 * `/trust/data-residency` (board LandDataResidency, canvas v43; anchors from the product bar's
 * `pages.json`): where academy data is stored (`DATA_LOCATION`; the UAE is where an academy operates,
 * never a planned data region: CTO ruling 28 Nov, ACA-2543), the hosting locations and their
 * signed status (Milan, Italy active and temporary; the UAE, Bahrain and Saudi Arabia paused due
 * to current circumstances: owner-signed interim EU hosting package, 3 Dec 2026), what leaves Qatar and
 * why, who can see it, AI processing, the data tools and the questions procurement asks. A light
 * page; its own hero is the map with Qatar lit, and its one lime action is "Request our DPA" (the
 * closing band's actions are an outline and a ghost button).
 */
const DATA_RESIDENCY: PageDoc = {
  _type: "page",
  _id: "page.data-residency",
  slug: "data-residency",
  path: "/trust/data-residency",
  title: "Data residency",
  seo: {
    title: "Data residency: where your children's data lives",
    description: `Academy records, files, video and backups are stored ${DL_EN.short}. What leaves ${DL_EN.country}, and why.`,
  },
  sections: [
    {
      _type: "residencyHero",
      _key: "hero",
      eyebrow: "Data residency",
      audience: "For procurement and data protection officers",
      title: "Where is your children's data? In Milan, Italy.",
      titleMark: "In Milan, Italy",
      body: `Your data is stored ${DL_EN.short}. Records, files, video and backups stay there. ${DL_EN.processing} This page names everything that leaves ${DL_EN.country}, and why.`,
      ctas: [
        { label: "Request our DPA", href: "/trust#dpa", variant: "primary" },
        { label: "Read the security page", href: "/security", variant: "secondary" },
      ],
      map: {
        label:
          "A map of where data lives: Milan, Italy is active for now, Saudi Arabia is paused due to current circumstances, and the Assistant processes in the United States or the EU while it is on",
        pins: [
          {
            key: "qa",
            name: "Italy",
            chip: "Active (temporary)",
            flag: "IT",
            body: "Amazon Web Services eu-south-1. Records, files, video and backups.",
            happens:
              "Athlete, family and staff records, files, photos and media, video and video analysis, backups, activity logs.",
            providerRegion: "Data centre: Amazon Web Services in Milan, Italy (region eu-south-1).",
            facts: [
              "Encrypted in transit and at rest",
              "Each academy isolated in the app, and again by the database",
              `Backed up automatically ${DL_EN.short}, with point-in-time recovery`,
            ],
          },
          {
            key: "ksa",
            name: "Saudi Arabia",
            chip: PAUSED,
            body: "A Gulf location.",
            happens:
              "Paused due to current circumstances. Academy data returns to the Gulf when service resumes.",
          },
          {
            key: "us-ai",
            name: "United States",
            flag: "US",
            body: "The Assistant only, when it is on. Not used to train models.",
            providerRegion: "AI processing: Anthropic, through its API.",
            facts: [
              AI_EN.onFromDayOne,
              "Email addresses and ID numbers removed before sending; never medical or safeguarding records",
              "A child's data only with their family's AI consent",
              "Not used to train AI models",
              `The answer comes back. Your academy's records stay stored ${DL_EN.short}. Turning the Assistant off stops all AI processing in the United States.`,
            ],
          },
        ],
        card: {
          happensLabel: "Stored here",
          providerLabel: "Provider and region",
          link: { label: "Read the Trust page", href: "/trust" },
          close: "Close",
        },
        lift: {
          label: "Where data is stored",
          title: "Milan, Italy",
          body: "On Amazon Web Services (region eu-south-1)",
        },
        legend: [
          { key: "qa", name: "Italy", chip: "Active (temporary)", flag: "IT" },
          { key: "ksa", name: "Saudi Arabia", chip: PAUSED },
          { name: "US and EU", flag: "US", body: "The Assistant only, when on" },
        ],
      },
    },
    {
      _type: "trustSays",
      _key: "promises",
      anchor: "promises",
      items: [
        {
          title: "No silent moves",
          body: MOVE_NOTICE,
        },
        {
          title: "Analytics without children",
          body: "Product analytics receive opaque ids. Names, photos and medical notes never leave the product.",
        },
        {
          title: "Yours to take",
          body: "Export all academy data, or download the data report, at any time.",
        },
      ],
    },
    {
      _type: "trustRow",
      _key: "where-it-lives",
      anchor: "where-it-lives",
      eyebrow: "Where each kind is kept",
      tone: "night",
      title: "Shown in your own settings, checked daily",
      lede: "You do not have to take this page's word for it. The console lists each kind of data, where it is stored and where it is processed.",
      checks: [
        "Hosted in Milan, Italy: records, files, video, backups and logs",
        "One exception, switched off by one toggle",
        "Region fixed per academy at sign-up",
      ],
      flip: true,
      shot: {
        frame: "browser",
        src: "/shots/trust/residency-data-where.webp",
        width: 1600,
        height: 1284,
        alt: "Where each kind of data is kept, checked today: athlete, family and staff records, attendance, schedule and money, documents, photos and files, video and video analysis, and backups and activity logs are stored and processed in Italy; Assistant questions are processed in the United States or European Union as the one exception, with a switch to turn the Assistant off.",
        caption:
          "Every academy sees where each kind of its data is kept, checked every day. Sample data.",
      },
      captionLead: "In your settings.",
      aside: {
        frame: "browser",
        src: "/shots/trust/residency-data-region.webp",
        width: 1260,
        height: 912,
        alt: "Data hosted on Amazon Web Services in Milan, Italy, for all 3 branches, set at sign-up by the owner and changed only by migration with us; links to export all academy data, download the data report and see who viewed what.",
      },
    },
    {
      _type: "regionCells",
      _key: "regions",
      anchor: "regions",
      eyebrow: "Regional cells",
      title: "One region per academy, a cell of its own",
      lede: "Each region has its own databases, files and backups. Between regions we share only a list of web addresses and the region each belongs to, with no names and no people. Academy data is hosted in one location at a time: for now in Milan, Italy, because the Gulf locations are paused due to current circumstances. It returns to the Gulf when service resumes.",
      cells: LOCATION_CELLS,
    },
    {
      _type: "trustProviders",
      _key: "leaves-the-uae",
      anchor: "leaves-the-uae",
      eyebrow: `What leaves ${DL_EN.country}, and why`,
      title: "A short list, each with a reason",
      lede: "Everything else stays in the cell. These are the services that need a piece of data to do their job, and what each one receives.",
      links: [
        { label: "Security", href: "/security" },
        { label: "Trust centre", href: "/trust" },
      ],
      rows: [
        {
          title: "The Assistant, on from day one until an academy switches it off",
          body: "A question with contact details and ID numbers removed. Never medical or safeguarding records, and a child's data only with the family's AI consent. The answer comes back; Anthropic keeps the request for its standard retention period.",
          providers: ["Anthropic"],
          where: "United States",
          whereNote: "Not used to train models",
        },
        {
          title: "Card payments",
          body: "Payments are made through Stripe, to the academy's own account.",
          providers: ["Stripe"],
          where: "Not stated in our DPA",
          whereNote: "Payment details, never stored by us",
        },
        {
          title: "Email and text messages",
          body: "The recipient's address or number and the message, to deliver it. Academies can connect their own provider.",
          providers: ["Resend", "Twilio"],
          where: "Not stated in our DPA",
          whereNote: "Own provider free to connect",
        },
        {
          title: "Error reports",
          body: "What went wrong, with no personal data attached.",
          providers: ["Sentry"],
          where: "European Union",
          whereNote: "No personal data",
        },
        {
          title: "Product analytics",
          body: "Opaque ids and usage events with consent; children's personal data never.",
          providers: ["PostHog"],
          where: "European Union",
          whereNote: "Consent first",
        },
        {
          title: "Wearables, football only",
          body: "Measured session data from Footbar, only after a guardian's recorded consent.",
          providers: ["Footbar"],
          where: "Not stated in our DPA",
          whereNote: "Guardian consent",
        },
      ],
    },
    {
      _type: "trustChecks",
      _key: "who-can-see-it",
      anchor: "who-can-see-it",
      layout: "centre",
      eyebrow: "Who can see it",
      title: "Only people with a role in your academy",
      lede: "Each person opens only what their role allows, and every read of a child's sensitive record is logged with a reason. Academorix staff open an academy only through a support session that the academy grants.",
      checks: [
        "Access by role, inside your academy and your branches",
        "Support access only when your owner or admin grants it, and what was opened is listed",
        "Owners and admins cannot read safeguarding cases or clinical notes",
        "Families can read who viewed their child's data",
      ],
    },
    {
      _type: "trustSteps",
      _key: "ai-processing",
      anchor: "ai-processing",
      split: true,
      eyebrow: "AI processing",
      title: "The Assistant thinks elsewhere. Your records stay put.",
      lede: `${AI_EN.onFromDayOne}. ${AI_EN.childConsent} ${AI_EN.where}`,
      items: [
        {
          title: "A question",
          body: "Someone asks the Assistant something in the app, in one of nine places.",
        },
        {
          title: "Contact details removed",
          body: `Email addresses and ID numbers are stripped before anything leaves ${DL_EN.country}.`,
        },
        {
          title: "Processed in the EU or the US",
          body: "The model reads the facts it needs. Amazon Bedrock doesn't pass them to the model maker; the Claude API keeps requests for its standard retention period.",
        },
        {
          title: "The answer comes back",
          body: "It appears in the app with its sources. Your records never moved.",
        },
      ],
      rules: {
        title: "The rules",
        items: [
          "Contact details and ID numbers removed before sending",
          "Never medical or safeguarding records",
          "A child's data only with the family's AI consent",
          "Under-18 athletes never use the Assistant",
          "Not used to train models, by us or by the provider",
          "Switch it off and all AI processing stops",
        ],
      },
    },
    {
      _type: "trustCards",
      _key: "your-tools",
      anchor: "your-tools",
      eyebrow: "Your data, your tools",
      title: "Take it, check it, or close it",
      lede: "After an academy closes, records are kept only for the periods the law and good practice ask: money records five years, safeguarding seven years, the audit log seven years.",
      items: [
        {
          icon: "cloud",
          title: "Export all academy data",
          body: "Everything an academy holds, in files you can keep, whenever you ask.",
        },
        {
          icon: "file",
          title: "Download the data report",
          body: "A report of where each kind of data is kept, checked every day.",
        },
        {
          icon: "eye",
          title: "Who viewed what",
          body: "The access log for the academy, and the family's view of its own child.",
        },
        {
          icon: "lock",
          title: "Close the academy",
          body: "When an academy leaves, it can export in days 1 to 30; its data is archived in days 31 to 90 and deleted by day 90, apart from records the law keeps longer. An erasure certificate follows.",
        },
      ],
      note: "Messages are kept seven years for a child and two years for an adult, then purged.",
    },
    {
      _type: "trustQa",
      _key: "questions",
      anchor: "questions",
      layout: "split",
      eyebrow: "Questions",
      title: "What procurement teams ask first",
      items: [
        {
          q: "Can we choose the region?",
          a: "The region is chosen at sign-up by the owner. Moving later is a migration we do with you, and we tell you before any data moves.",
        },
        {
          q: "What if we switch the Assistant off?",
          a: `${DL_EN.long} Switch the Assistant off and all AI processing stops, while everything else keeps working. ${AI_EN.where}`,
        },
        {
          q: "Do you sign a data processing agreement?",
          a: "Yes, on request during onboarding. We also answer residency questionnaires, and if your authority has its own rules we show how we meet them.",
        },
      ],
    },
    { _type: "trustNext", _key: "next", anchor: "keep-exploring" },
    {
      _type: "trustClosing",
      _key: "cta",
      anchor: "details",
      eyebrow: "Data residency",
      title: "Ask us for the details",
      // on the lime slab the primary is the slab's ink button, the trial an ink ring (PAGE-TYPES 11)
      primary: { label: "Book a demo", href: DEMO_HREF, variant: "primary" },
      secondary: {
        label: `Start ${TRIAL_DAYS_TOKEN}-day free trial`,
        href: START_TRIAL_HREF,
        variant: "secondary",
      },
      fine: "The trial needs no card. Prices exclude VAT; VAT is added where the law requires it.",
    },
  ],
};

export const DOCS: AnyDoc[] = [TRUST, SECURITY, DATA_RESIDENCY];
