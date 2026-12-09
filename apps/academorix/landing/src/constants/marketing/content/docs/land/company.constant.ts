/**
 * Documents of the "company" area in the 2026-11 redesign (part of the local snapshot, the seed of
 * the Sanity dataset). A document here with the same type and slug as an earlier one replaces it.
 *
 * Canvas v43 (batch v21-4): each page's hero is its own (`companyHero`: the words beside the
 * page's card), the product pictures are cropped light frames, help links go to the Help Centre
 * (help.academorix.com).
 *
 * - `/about` (boards LandAboutP1, P2): replaces `docs/about.ts`. Every earlier section is kept
 *   (story, beliefs, company, how we build, the closing band) and the boards add the "Where we
 *   are" strip, the team and the careers card. The hero card draws the team by role: the board's
 *   portraits are the sample academy's cast, so a portrait shows only once a real official photo
 *   of that person exists and they agreed (`photo`).
 * - `/contact` (board LandContact, revamped by ACA-2339, design
 *   ui-landing-pages-designs/contact.html): the hero's "I am…" picker leads to the route that fits
 *   (the choice in the URL hash), beside the "Write to us" form; safeguarding and data and privacy
 *   stay in an always-on band; where we are (the night-flight map from the visitor's time zone to
 *   our office in Dubai, ACA-2941, board ContactMap B, its instruments and the facts under it)
 *   comes before the help chat band, as in the design.
 * - `/careers` (boards LandCareers, LandCareersEmpty): replaces the careers page of
 *   `docs/pages.ts`. Hidden while `siteSettings.careersVisible` is false (the route redirects to
 *   /about), like before. No role is open, so the empty card shows; hiring steps and benefits
 *   are the boards' words and wait for the owner's check before careers are switched on.
 * - `/press` (boards LandPressKitP1, P2): new. Logo files are copied from the brand package
 *   (`packages/academorix/brand/assets/logos` → `public/press/logos`, with PNGs made from them),
 *   zipped as `public/press/academorix-logos.zip`; the product pictures (the shots below, as PNG)
 *   as `academorix-product-pictures.zip`; both together as `academorix-press-kit.zip`. A file's
 *   size, file count and the kit's date are read from the ZIPs (`scripts/gen-press-files.mjs`),
 *   never typed. The brand guide is this page's own sections (ACA-2340), so nothing is Coming.
 *   The board's third logo ground (lime) is left out: LOGO.md allows paper and night only. The
 *   board's press@ address, Linux app and "2880 by 1800" picture size are not true today, so the
 *   facts keep hello@, Mac and Windows, and no size.
 *
 * The "Who we are" wording stays in step with the legal pages and the footer's legal notice
 * (Figentra Technologies FZ-LLC, United Arab Emirates; `COMPANY_FACTS`, ACA-2113). No price or count is typed here.
 */

import { PRESS_FILES } from "../../../../../functions/marketing/press-files.function";
import { PRESS_SHEET_HREF } from "../../../../../functions/marketing/press-sheet.function";
import { LOCALES } from "../../../../../functions/i18n/locale.function";
import {
  DEMO_HREF,
  LEGAL_ENTITY,
  REGISTERED_IN,
  START_TRIAL_HREF,
} from "../../../../../functions/marketing/site.function";
import { ABOUT_PARAGRAPH, ABOUT_PARAGRAPH_AR } from "../../about-paragraph.constant";
import type { AnyDoc, PageDoc, PlayerCardData, PlayerCardLabels } from "../../schema";
import { REGISTRY_SPORT_COUNT } from "../../sport-counts.constant";
import { TRIAL_DAYS_TOKEN } from "../../../prices/plan-tokens.constant";
import { DATA_LOCATION } from "@academorix/domain/company-facts";

const DL_EN = DATA_LOCATION.en;

const HELLO = "hello@academorix.com";
/** The Help Centre (the separate docs app). */
const HELP = "https://help.academorix.com";
const LEGAL = "legal@academorix.com";
const TRIAL_LABEL = `Start ${TRIAL_DAYS_TOKEN}-day free trial`;

/** The careers card, on About (#careers) and on /careers. */
const CAREERS_BAND = {
  _type: "careersBand",
  eyebrow: "Careers",
  title: "Build for the touchline",
  body: "We care about craft, accessibility and getting the details right for families. Every role we open is posted here with its description, location and salary range.",
  status: "No open roles right now",
  icon: "briefcase",
  cta: { label: "Tell us about yourself", href: "/contact" },
  note: "We read every message.",
  link: { label: "See open roles", href: "/careers" },
} as const;

/**
 * The parents claim of the About story (ACA-2336). "As parents, we felt it first" is a factual claim
 * about the founders that the owner must approve before it goes live. This one switch decides it:
 * `true` tells the story from the parents' side (the design's wording, three places: the hero, the
 * "Why we started" text, its quote); `false` puts back the earlier hero, "Built for the people who
 * run the session", and the same story without the parents' line. Both sets are translated.
 */
const PARENTS_CLAIM = true;

const ABOUT_VOICE = PARENTS_CLAIM
  ? {
      title: "As parents, we felt it first",
      titleMark: "parents",
      body: "Before Academorix was software, it was something every academy family knows: the message you missed, the pickup you weren't sure about, the payment you couldn't trace. We built the place we wanted as parents, and then for everyone who runs the session.",
      why: "It was everything around it. We knew that side as parents. And behind every worried parent there is a coach, a desk and an owner holding the other end of the same problem.",
      quote: "As parents, we felt this ourselves.",
    }
  : {
      title: "Built for the people who run the session",
      titleMark: "session",
      body: "Academorix exists so coaches coach, families know what's happening, athletes see their progress, and owners run a calm, safe, solvent academy.",
      why: "It was everything around it. And behind every worried parent there is a coach, a desk and an owner holding the other end of the same problem.",
      quote: "Less admin at the touchline. More time for the session.",
    };

/**
 * The athletes' proof: one player card. The words every card shares and the sample athlete are the
 * home page's (same English, same translation); the overall, the tier and the stat names come from
 * the sport registry. Noura is fictional, first name only.
 */
const CARD_LABELS: PlayerCardLabels = {
  turn: "Turn {name}'s card over",
  bestTimes: "Best times",
  level: "Level {level}",
  belt: "{belt} belt",
  bests: "Personal bests",
  next: "Next to work on",
  sessions: "Sessions this season · {done} of {of}",
  approved: "Approved by {by}",
  srRating: "{name}'s {sport} card. {tier}, overall {figure}, {sub}. {stats}.",
  srPlain: "{name}'s {sport} card. {chip}, no tier: {figure}, {sub}. {stats}.",
  srBack: "On the back: {bests}. Next to work on: {next}. {sessions}. {approved}.",
};

const SAMPLE_CARD: PlayerCardData = {
  key: "noura",
  sport: "basketball",
  name: "Noura",
  character: "char-noura",
  sub: "against U14 · guard",
  tag: "PG",
  values: [
    { key: "shooting", value: 70 },
    { key: "handling", value: 72 },
    { key: "passing", value: 74 },
    { key: "defense", value: 66 },
    { key: "rebounding", value: 64 },
  ],
  line: [
    { key: "pts", value: 9.4 },
    { key: "reb", value: 4.8 },
    { key: "ast", value: 3.6 },
    { key: "fgPct", value: 38 },
  ],
  group: "U14 Girls · 2026/27",
  academy: "Elite Sports Academy",
  back: {
    bests: [
      { label: "Free throws in ten", value: "7" },
      { label: "Assists in one game", value: "6" },
      { label: "Lay-ups, left hand", value: "8 of 10" },
    ],
    next: "Eyes up on the dribble.",
    by: "Omar Haddad · 6 Nov 2026",
    done: 28,
    of: 32,
  },
};

const ABOUT: PageDoc = {
  _type: "page",
  _id: "page.about",
  slug: "about",
  path: "/about",
  title: "About",
  seo: {
    title: "About",
    description: "Why we're building the operating system for sports academies.",
  },
  sections: [
    {
      _type: "companyHero",
      _key: "hero",
      eyebrow: "About",
      title: ABOUT_VOICE.title,
      titleMark: ABOUT_VOICE.titleMark,
      body: ABOUT_VOICE.body,
      actions: [
        { label: "Read the story", href: "#story", variant: "link" },
        { label: "Careers", href: "#careers", variant: "link" },
      ],
      mission: {
        label: "Our mission, in six chapters",
        eyebrow: "Our mission, in six chapters",
        quote: "Less admin at the touchline. More time for the session.",
        index: [
          { label: "Families", href: "#families", icon: "persons" },
          { label: "Coaches", href: "#coaches", icon: "checklist" },
          { label: "Owners", href: "#owners", icon: "branches" },
          { label: "Front desk and finance", href: "#finance", icon: "card" },
          { label: "Athletes", href: "#athletes", icon: "medal" },
          { label: "Safeguarding leads", href: "#safeguarding", icon: "shield" },
        ],
        tags: ["Based in the UAE", "English, Arabic, Russian"],
      },
    },
    {
      _type: "aboutProblem",
      _key: "problem",
      anchor: "story",
      tone: "muted",
      eyebrow: "The problem",
      title: "One academy, five tools and a group chat",
      titleMark: "group chat",
      lede: "Academies run on a patchwork of spreadsheets, group chats and payment links. It works until it doesn't: a missed pickup, a lost medical note, a term of unpaid invoices.",
      before: {
        label: "Before: five places to look",
        fragments: [
          { source: "Group chat", line: "Is training still on today?" },
          { source: "Spreadsheet · Term fees", line: "Row 48: paid?", warning: "Check" },
          { source: "Group chat", line: "Who is collecting the U10s?" },
          { source: "Payment link", line: "Did it go through?", warning: "No receipt" },
          { source: "Paper form", line: "Medical note, filed somewhere" },
        ],
      },
      after: {
        label: "With Academorix: one place",
        title: "Today · Thursday",
        rows: [
          {
            title: "U12 Volleyball, 5:30 pm",
            detail: "Hall A",
            status: { kind: "ok", label: "Confirmed" },
          },
          {
            title: "Pickup",
            detail: "Approved people only",
            status: { kind: "new", label: "One-time code", icon: "key" },
          },
          { title: "Term fees", detail: "Card payment", status: { kind: "ok", label: "Paid" } },
          {
            title: "Medical card",
            detail: "Coach on duty only",
            status: { kind: "neutral", label: "Protected" },
          },
        ],
      },
      caption: "Sample academy and data.",
    },
    {
      _type: "aboutStory",
      _key: "story",
      anchor: "why",
      eyebrow: "Why we started",
      title: "The worry was never the sport",
      titleMark: "sport",
      paragraphs: [
        ABOUT_VOICE.why,
        "So we wrote down the pain of each person at the academy, one seat at a time, and built for it. The six chapters below are that list: the pain, what we built, and where you can see it in the product today.",
      ],
      illustration: "onboarding",
      quote: ABOUT_VOICE.quote,
      caption: "Why we build Academorix",
    },
    {
      _type: "aboutChapters",
      _key: "chapters",
      anchor: "chapters",
      tone: "muted",
      eyebrow: "Six seats, six pains",
      title: "Each person at the academy carries a different load",
      titleMark: "different load",
      lede: "The pain of each seat, what we built for it, and where it shows in the product.",
      railLabel: "Chapters",
      painLabel: "The pain",
      builtLabel: "What we built",
      items: [
        {
          anchor: "families",
          icon: "persons",
          segment: "Families and guardians",
          pain: "Where is the session, who is collecting, and did the payment go through?",
          painBody:
            "The answers live in a group chat, a payment link and a paper form, and a parent at work can't check any of them quickly.",
          built: [
            "One free account for all your children: the week, one-tap replies and payments",
            "A one-time pickup code for whoever collects, checked at the gate",
            "A log of every staff member who opened your child's data",
          ],
          link: { label: "For families", href: "/solutions/families" },
          proof: {
            kind: "pickup",
            alt: "The family app on a phone: a notification that Zayd was collected by an approved person, and a one-time pickup code, 731 594, that works once and expires in 3 hours 12 minutes. Sample data.",
            caption: "The family app, with a one-time pickup code. Sample academy and people.",
            notice: {
              title: "Collected by an approved person",
              detail: "Zayd · Orange belts · 6:05 pm",
            },
            code: {
              title: "Pickup code for today",
              value: "731594",
              label: "Pickup code 7 3 1 5 9 4",
              status: { kind: "ok", label: "Works once", icon: "key" },
              expires: "Expires in 3 h 12 min",
            },
          },
        },
        {
          anchor: "coaches",
          icon: "checklist",
          segment: "Coaches",
          pain: "The register is on paper, the plan is in your head, and the questions arrive during the warm-up",
          painBody:
            "Coaching time leaks into admin: chasing replies, copying lists, answering the same message twice.",
          built: [
            "A register that works offline and sends once the phone is back online",
            "Session plans drawn once in Coach Studio",
            "A player card shaped by each sport",
          ],
          link: { label: "For coaches", href: "/solutions/coaches" },
          proof: {
            kind: "register",
            alt: "The U12 Volleyball register at 5:30 pm in hall A: Layla and Lina present, Hana late, 12 of 14 marked, saved on the phone and waiting to send. Sample data.",
            caption: "A coach's register, working offline. Sample academy and people.",
            bar: "Attendance",
            title: "U12 Volleyball · Hall A",
            meta: "5:30 pm",
            rows: [
              { title: "Layla", status: { kind: "ok", label: "Present" } },
              { title: "Lina", status: { kind: "ok", label: "Present" } },
              { title: "Hana", status: { kind: "warn", label: "Late" } },
              {
                title: "12 of 14 marked",
                status: { kind: "neutral", label: "Saved on the phone", icon: "cloud" },
              },
            ],
          },
        },
        {
          anchor: "owners",
          icon: "branches",
          segment: "Academy owners",
          pain: "You find out on Friday what went wrong on Monday",
          painBody:
            "An empty slot, a register nobody took, a term of unpaid fees: by the time the spreadsheet shows it, the week has gone.",
          built: [
            "One screen, live from the registers, the front desk and the family app",
            "Every sport and every venue run the same way",
            "Branches, and an organization above them, when you grow",
          ],
          link: { label: "For academy owners", href: "/solutions/academy-owners" },
          proof: {
            kind: "schedule",
            alt: "The console's schedule for Thursday 7 January: Squad swim at 4:30 pm in lane 3 and Orange belts at 5:00 pm in the dojo, registers taken; U12 Volleyball at 5:30 pm in hall A still open. Sample data.",
            caption: "The console's day, live from the registers. Sample academy.",
            bar: "console.academorix.com",
            title: "Thursday 7 January",
            meta: "3 registers",
            rows: [
              {
                title: "Squad swim",
                detail: "4:30 pm · Lane 3",
                status: { kind: "ok", label: "Taken" },
              },
              {
                title: "Orange belts",
                detail: "5:00 pm · Dojo",
                status: { kind: "ok", label: "Taken" },
              },
              {
                title: "U12 Volleyball",
                detail: "5:30 pm · Hall A",
                status: { kind: "warn", label: "Still open" },
              },
            ],
          },
        },
        {
          anchor: "finance",
          icon: "card",
          segment: "Front desk and finance",
          pain: "Month end means chasing fees one message at a time",
          painBody:
            "Payments arrive by link, by transfer and in cash, and payroll lives in yet another spreadsheet.",
          built: [
            "Card payments with automatic reminders",
            "Family invoices in AED, SAR or USD, following each academy's own VAT status",
            "Payroll, with bank and WPS files, from the same records",
          ],
          link: { label: "For the front desk", href: "/solutions/front-desk" },
          proof: {
            kind: "invoices",
            alt: "Closing time on Thursday: AED 3,375.00 overdue across 11 invoices, with a button to send polite reminders. Below, one invoice of AED 450.00 goes from due, to reminded, to paid. Sample data.",
            caption: "Overdue fees with one reminder button. Sample academy and amounts.",
            bar: "Invoices",
            title: "Closing time, Thursday",
            money: { currency: "AED", overdue: 337500, item: 45000 },
            line: "{amount} overdue across 11 invoices",
            action: "Send polite reminders",
            invoice: "Invoice 0142 · Term 2",
            states: [
              { kind: "warn", label: "Due" },
              { kind: "new", label: "Reminded" },
              { kind: "ok", label: "Paid" },
            ],
          },
        },
        {
          anchor: "athletes",
          icon: "medal",
          segment: "Athletes",
          pain: "You train all term, and nobody can show you what changed",
          painBody:
            "Progress lives in a coach's memory, so a good term feels the same as a great one.",
          built: [
            "A player card laid out for each sport, with assessments and goals",
            "Coach notes, shared when the coach chooses",
            "Free to use, in English, Arabic or Russian",
          ],
          link: { label: "For athletes", href: "/solutions/athletes" },
          proof: {
            kind: "playerCard",
            alt: "Noura's basketball player card, laid out by the sport, with her ratings on the front and her personal bests on the back. Sample data.",
            caption: "A player card, shaped by the sport. Sample athlete.",
            card: SAMPLE_CARD,
            cardLabels: CARD_LABELS,
          },
        },
        {
          anchor: "safeguarding",
          icon: "shield",
          segment: "Safeguarding leads",
          pain: "A concern arrives as a word in the corridor, and nobody is sure who has seen it",
          painBody: "In a chat or an inbox, it can be forwarded, lost or read by the wrong person.",
          built: [
            "Staff, guardians and older athletes raise a concern in two taps",
            "It goes straight to the Designated Safeguarding Lead and the people they add",
            "Every read is logged, and notifications never carry a child's name or detail",
          ],
          link: { label: "Safety and safeguarding", href: "/safety" },
          proof: {
            kind: "concern",
            alt: "How a concern travels: raised in two taps, sent only to the safeguarding lead rota, and the notification says a new concern needs attention with no name or detail. The person who raised it can't read it back, and every read is logged.",
            caption: "How a concern reaches the right person. No real case shown.",
            rows: [
              { title: "Concern raised", detail: "Two taps, from the app" },
              {
                title: "Sent to the safeguarding lead rota",
                detail: "And the people they add, nobody else",
              },
              {
                title: "\u201cA new concern needs your attention\u201d",
                detail: "No child's name, no detail",
              },
            ],
            note: "The person who raised it can't read it back · every read is logged",
          },
        },
      ],
    },
    {
      _type: "companyFacts",
      _key: "where",
      anchor: "where",
      layout: "grid",
      eyebrow: "What we have built so far",
      title: "Where Academorix stands today",
      titleMark: "today",
      // ACA-2945 (boards LandAboutToday*): a thumbnail per fact from the brand illustration set, and the
      // worldwide line: the lede, the languages card (the landing's own count, `LOCALES`) and the
      // place card, which names the company by its registered name (`LEGAL_ENTITY`).
      lede: "Built in the UAE, for academies everywhere.",
      items: [
        {
          title: `${REGISTRY_SPORT_COUNT} sports`,
          body: "Coded in the sport registry, each with its own words. Any other sport runs on the universal profile.",
          illustration: "sports",
        },
        {
          title: `${LOCALES.length} languages`,
          body: "The app, the console and this site, right to left in Arabic.",
          illustration: "language",
        },
        {
          title: "Web, desktop, phone",
          body: "Web console, Mac and Windows, iPhone and Android",
          illustration: "sample-data",
        },
        {
          // Kept as written (lt6, ACA-2971): the product bills academies in USD today. A billing
          // country outside the listed markets, and MA, TN, DZ, IQ and PK, is quoted and charged in
          // USD: packages/academorix/domain/src/core/billing/price-books.ts:55-63 (MARKET_CURRENCY,
          // FOREIGN_CURRENCY), :127 and :156 (the low and Gulf books' USD prices), :278-280
          // (priceQuote picks USD); services/platform/tenancy/src/modules/tenancy/actions/plans.action.ts:273 (the academy's quote);
          // services/platform/tenancy/src/modules/billing/actions/billing.action.ts:456-463 (the Stripe price in quote.currency).
          title: "AED, SAR or USD",
          body: "Family invoices follow each academy's own VAT status.",
          illustration: "fees",
        },
        {
          title: "Personal data hosted in Helsinki, Finland, for now",
          body: "Records, files and backups. Some features also process data in other places: AI features in Sweden (Amazon Bedrock) and the United States (Anthropic).",
          flags: ["QA"],
          link: { label: "Trust centre", href: "/trust#data-residency" },
          illustration: "security",
        },
        {
          // The approved board card (ACA-2945, ACA-2946): worldwide, the registered name and its
          // country. Never a country where academies train: nothing live shows academies there,
          // and the brand check allows KSA only as a local option (the live-claims guard).
          title: "Academies anywhere in the world",
          body: `${LEGAL_ENTITY.legalName}, United Arab Emirates.`,
          illustration: "venue",
        },
      ],
    },
    {
      _type: "featureGrid",
      _key: "beliefs",
      tone: "muted",
      eyebrow: "What we believe",
      title: "Four promises shape every screen",
      titleMark: "every screen",
      columns: 4,
      items: [
        {
          title: "Every sport, no forks",
          body: "The platform speaks each sport's language, its sessions, squads, scores and cards, without special-case code.",
          icon: "globe",
        },
        {
          title: "Safety the product enforces",
          body: "Safe pickup, consent and access rules are checked by the software, not written in a policy nobody reads.",
          icon: "shield",
        },
        {
          title: "Private by design",
          body: "Access follows each person's role, families can see who viewed their child's data, and child data stays out of product analytics.",
          icon: "eye",
        },
        {
          title: "Families never pay for the app",
          body: "Academies subscribe. Guardians and athletes use the app free of charge, in English, Arabic or Russian.",
          icon: "card",
        },
      ],
      link: { label: "Visit the Trust centre", href: "/trust" },
    },
    {
      _type: "aboutTeam",
      _key: "team",
      anchor: "team",
      eyebrow: "The team",
      title: "The people behind it",
      lede: "A small team building the product, onboarding academies and answering families' questions.",
      items: [
        {
          role: "Founder",
          body: "Sets the direction and still runs demos with academy owners.",
          icon: "flag",
        },
        {
          role: "Product and design",
          body: "Turns a job at the touchline into a screen that takes seconds.",
          icon: "pencil",
        },
        {
          role: "Engineering",
          body: "Builds the console, the apps and the safety checks behind them.",
          icon: "code",
        },
        {
          role: "Academy onboarding",
          body: "Imports your families and sets up your first branch with you.",
          icon: "list",
        },
      ],
    },
    {
      _type: "aboutCompany",
      _key: "company",
      anchor: "company",
      tone: "muted",
      eyebrow: "Company",
      title: "Who we are, and where",
      titleMark: "where",
      company: {
        heading: "Who we are",
        paragraphs: [
          `Academorix is a brand of ${LEGAL_ENTITY.legalName}, a software company in the United Arab Emirates.`,
        ],
        details: [{ label: "Company", value: LEGAL_ENTITY.legalName }, ...REGISTERED_IN],
      },
      regions: {
        heading: "Where we operate",
        // ACA-2946 (CTO 1 Dec 2026, lt5): the local-options sentence, exactly (the data location
        // stays in the details below).
        body: "Local options for the UAE and Saudi Arabia: billed in AED or SAR; VAT added where the law requires it.",
        places: ["Built in the UAE", "For academies everywhere"],
        languages: ["English", "Arabic", "Russian"],
        details: [
          { label: "Places", value: "Built in the UAE, for academies everywhere" },
          { label: "Languages", value: "English, Arabic, Russian" },
          { label: "Data", value: "Hosted in Helsinki, Finland, for now", flag: "FI" },
        ],
      },
      contact: {
        heading: "Contact",
        body: "Questions about Academorix, a partnership or your data: write to us and a person replies.",
        items: [
          { label: "General", email: HELLO },
          { label: "Legal and data", email: LEGAL },
        ],
        link: { label: "All the ways to reach us", href: "/contact" },
      },
    },
    { ...CAREERS_BAND, _key: "careers", anchor: "careers" },
    {
      _type: "cta",
      _key: "cta",
      title: "Help shape Academorix",
      body: `Our first academies shape what we build next. See it with your own squads in a demo, or start a ${TRIAL_DAYS_TOKEN}-day free trial.`,
      primary: { label: "Book a demo", href: DEMO_HREF },
      secondary: { label: TRIAL_LABEL, href: START_TRIAL_HREF },
    },
  ],
};

/** The contact page's ways to reach us (ACA-2339: the desk's routes; the words kept from the cards). */
const SAFEGUARDING_NOTICE = "If a child is in danger now, call your local emergency number first.";

const CONTACT: PageDoc = {
  _type: "page",
  _id: "page.contact",
  slug: "contact",
  path: "/contact",
  title: "Contact",
  seo: {
    title: "Contact",
    description: "Talk to sales, get help, or find out how safeguarding concerns are handled.",
  },
  sections: [
    {
      _type: "contactHero",
      _key: "hero",
      eyebrow: "Contact",
      title: "Talk to us",
      titleMark: "us",
      body: "Tell us who you are and we'll show you who to talk to. A person on our team reads every message.",
      reply: "We reply within one working day, Monday to Friday",
      notice: {
        text: SAFEGUARDING_NOTICE,
        link: { label: "How concerns are handled", href: "/safety#safeguarding" },
      },
      picker: {
        label: "I am…",
        hint: "Choose one",
        foot: "Your choice sets the topic of the form below. You can change it any time.",
        audiences: [
          {
            id: "owner",
            label: "Running an academy",
            icon: "briefcase",
            route: "sales",
            also: ["academy-help"],
            topic: "sales",
            lead: "See it with your own sports, then talk plans with a person, not a script.",
          },
          {
            id: "staff",
            label: "A coach or staff at an academy",
            icon: "stopwatch",
            route: "academy-help",
            also: ["sales"],
            topic: "academy-help",
            lead: "Most answers are in the help centre. Ask from the console and the reply comes back there.",
          },
          {
            id: "family",
            label: "A parent or guardian",
            icon: "persons",
            route: "family-help",
            topic: "family-help",
            lead: "Your academy answers questions about sessions, payments and pickups. For help with the app, we're here.",
          },
          {
            id: "press",
            label: "Press or a partner",
            icon: "file",
            route: "press",
            topic: "press",
            lead: "Pictures, logos and facts are ready in the press kit. Write for interviews and partnerships.",
          },
          {
            id: "privacy",
            label: "Asking about data or privacy",
            icon: "lock",
            route: "privacy",
            topic: "privacy",
            lead: "Write to legal@ for anything about data. The Trust centre answers most questions first.",
          },
          {
            id: "child",
            label: "Worried about a child",
            icon: "shield",
            route: "safeguarding",
            tone: "warning",
          },
        ],
      },
    },
    {
      _type: "contactDesk",
      _key: "desk",
      anchor: "routes",
      label: "Your route and the contact form",
      yourRoute: "Your route",
      everyRoute: "Every route",
      everyHint: "Choose who you are above and we'll show the route that fits. Or pick from here:",
      pinnedHint: "Safeguarding and Data and privacy are always below.",
      routes: [
        {
          id: "sales",
          title: "Sales and demos",
          body: "Single academies, multi-branch groups, schools and Enterprise plans. We show you the product with your own sports.",
          icon: "briefcase",
          action: { label: "Book a demo", href: DEMO_HREF },
          email: HELLO,
        },
        {
          id: "academy-help",
          title: "Help for academies",
          body: "Already on Academorix? Search the help centre, or ask from the console's Help menu and we reply there.",
          icon: "question",
          links: [{ label: "Help centre", href: HELP }],
        },
        {
          id: "family-help",
          title: "Help for families",
          body: "Your academy is your first stop for sessions, payments and pickups. The help centre covers the app itself.",
          icon: "persons",
          links: [{ label: "Help for families", href: HELP }],
        },
        {
          id: "press",
          title: "Press and partners",
          body: "Interviews, partnerships and pictures of the product for articles.",
          icon: "file",
          email: HELLO,
          links: [{ label: "Press kit", href: "/press" }],
        },
        {
          id: "safeguarding",
          title: "Safeguarding",
          body: "A concern about a child goes to their academy's designated safeguarding lead. We explain how it reaches them.",
          icon: "shield",
          notice: SAFEGUARDING_NOTICE,
          links: [{ label: "How concerns are handled", href: "/safety#safeguarding" }],
          pinned: true,
        },
        {
          id: "privacy",
          title: "Data and privacy",
          body: "DPA requests, sub-processors, data residency and requests about your own data.",
          icon: "lock",
          links: [
            { label: "Trust centre", href: "/trust" },
            { label: "Request a DPA", href: "/trust#dpa" },
          ],
          email: LEGAL,
          pinned: true,
        },
      ],
      form: {
        title: "Write to us",
        reply: "We reply within one working day",
        name: "Name",
        namePlaceholder: "Your full name",
        email: "Email",
        emailPlaceholder: "name@example.com",
        topic: "I am asking about",
        topics: [
          { id: "sales", label: "Sales and demos" },
          { id: "academy-help", label: "Help for academies" },
          { id: "family-help", label: "Help for families" },
          { id: "privacy", label: "Data and privacy" },
          { id: "press", label: "Press and partners" },
          { id: "other", label: "Something else" },
        ],
        message: "Message",
        messagePlaceholder: "What would you like to ask?",
        submit: "Send message",
        alternative: "Or write to {email}",
        alternativeEmail: HELLO,
        successTitle: "Thanks, {name}. Your message is with us.",
        successBody: "A person on our team replies within one working day, to {email}.",
        errors: {
          topic: "Choose what you are asking about.",
          message: "Write a few words so we know how to help.",
          email: "Enter an email address, like name@example.com.",
        },
        states: {
          reference: "Reference {ref}",
          next: { label: "Explore the product", href: "/product" },
          errorTitle: "We couldn't send that just now.",
          errorBody: "Your message is still here. Try again in a moment.",
          retry: "Try again",
          stuck: "Still stuck? Write to {email}.",
          limitTitle: "Too many tries.",
          limitBody: "Please wait a minute, then try again. Your message is kept.",
          retryIn: "Try again in {time}",
          sending: "Sending your message",
        },
        presetNote: "Set from your choice above.",
        // Owner question (ACA-2339): new wording for this line ("This form is not the way to report
        // a child at risk…") waits for approval; until then it is the page's existing notice.
        childNote: SAFEGUARDING_NOTICE,
      },
      always: {
        anchor: "always",
        eyebrow: "Always here",
        title: "Safety and privacy, whatever you asked",
        titleMark: "whatever",
        copy: "Copy",
        copied: "Copied",
      },
    },
    {
      // ACA-2941 (board ContactMap B "Night flight", owner approved 1 Dec 2026): the map from the
      // visitor's time zone to our office in Dubai, its instruments and the facts under it. The map
      // marks only our office (Dubai) and where academy data is stored (Helsinki, Finland, for now: legal
      // v1.0.5, ACA-3137; the `doha` field keeps its name for stored content); no country is drawn
      // as where academies are. The local options sit under "Where we work" (CTO, 1 Dec).
      _type: "companyFacts",
      _key: "facts",
      anchor: "where",
      layout: "flight",
      eyebrow: "Where we are",
      title: "From the Emirates to academies everywhere",
      titleMark: "Emirates",
      place: {
        title: "United Arab Emirates",
        body: `${LEGAL_ENTITY.legalName}. Visits by appointment.`,
        zone: "GMT+4",
      },
      flight: {
        screenLabel: "Where we are: a flight map to our office in Dubai",
        mapHome:
          "Map from Helsinki, Finland, where academy data is stored, to our office in Dubai.",
        mapRoute:
          "Flight map from {origin}, your time zone, to our office in Dubai, {distance} km away.",
        dubai: "Dubai",
        office: "Our office",
        doha: "Helsinki, Finland",
        stored: "Academy data stored",
        yourZone: "Your time zone",
        gulfTime: "Gulf time, GMT+4",
        working: "Working day in Dubai",
        weekend: "Weekend in Dubai: we reply on Monday",
        destination: "Destination",
        destinationValue: "Dubai, United Arab Emirates",
        timeIn: "Time in Dubai",
        zone: "GMT+4",
        yourTime: "Your time",
        ahead: "Ahead of you",
        behind: "Behind you",
        same: "Same time as you",
        hours: "{n} h",
        distance: "Distance",
        km: "{n} km",
        reply: "Our reply",
        replyValue: "Within one working day",
        week: {
          label: "Working days: Monday to Friday",
          // Monday to Friday, the weekend Saturday and Sunday (owner ruling, CTO 1 Dec 2026).
          days: [
            { name: "Mon", on: true },
            { name: "Tue", on: true },
            { name: "Wed", on: true },
            { name: "Thu", on: true },
            { name: "Fri", on: true },
            { name: "Sat" },
            { name: "Sun" },
          ],
        },
        privacy: "The route starts from your device's time zone. It stays on your device.",
        write: { label: "Write to us", href: "#routes" },
      },
      items: [
        {
          title: "Where we work",
          body: `Academies anywhere in the world, with the apps and this site in ${LOCALES.length} languages.`,
          // ACA-2946 (CTO 1 Dec 2026, lt5) + ACA-2941: the local-options sentence, exactly, under
          // "Where we work". Never VAT, tax or e-invoices here: Figentra is not VAT-registered and
          // ZATCA e-invoicing is Coming. No country flags: no country is shown as where academies are.
          note: "Local options for the UAE and Saudi Arabia: billed in AED or SAR; VAT added where the law requires it.",
          icon: "globe",
        },
        {
          title: "Where your data lives",
          body: `${DL_EN.long} ${DL_EN.processing}`,
          flags: ["QA"],
          icon: "database",
          link: { label: "Data residency", href: "/trust#data-residency" },
        },
        {
          title: "Who we are",
          body: `Academorix is a brand of ${LEGAL_ENTITY.legalName}, United Arab Emirates.`,
          icon: "pin",
          link: { label: "About us", href: "/about" },
        },
      ],
    },
  ],
};

const CAREERS: PageDoc = {
  _type: "page",
  _id: "page.careers",
  slug: "careers",
  path: "/careers",
  title: "Careers",
  seo: {
    title: "Careers",
    description: "Work on software that keeps children's sport safe and well run.",
    noIndex: true,
  },
  sections: [
    {
      _type: "companyHero",
      _key: "hero",
      eyebrow: "Careers",
      title: "Build for the touchline",
      titleMark: "touchline",
      body: "We care about craft, accessibility and getting the details right for families. Small team, one product, in English, Arabic and Russian.",
      bottom: "short",
      values: {
        label:
          "What we value at Academorix: children's safety, three languages, craft and accessibility",
        eyebrow: "What we value",
        items: [
          {
            title: "Children's safety first",
            body: "Every role works under our safeguarding and privacy rules from week one.",
            icon: "shield",
          },
          {
            title: "Three languages",
            body: "Everything we ship works in English, Arabic and Russian, right to left included.",
            icon: "globe",
          },
          {
            title: "Craft",
            body: "We get the details right, from the register at the poolside to the receipt.",
            icon: "pencil",
          },
          {
            title: "Accessible by default",
            body: "Labels, contrast and focus order are checked on every screen.",
            icon: "accessible",
          },
        ],
      },
    },
    {
      // Boards LandCareers (roles open) and LandCareersEmpty (none): no role is open today, so
      // the empty card shows. A role added here brings the head, the team filter and its card.
      _type: "careersRoles",
      _key: "roles",
      anchor: "roles",
      eyebrow: "Open roles",
      title: "{count} roles open now",
      lede: "Every role shows its location and salary range. Apply on the role's page; you hear from a person within five working days.",
      allTeams: "All teams",
      filterLabel: "Show roles for",
      salaryPattern: "{min} to {max} a month",
      roles: [],
      note: "Updated 14 Nov 2026. Salaries are before tax, paid monthly in UAE dirhams, with UAE visa and health cover for the role holder and family.",
      empty: {
        title: "No roles open right now",
        body: "Every role we open is posted here with its description, location and salary range. Until one fits, tell us about yourself through the contact page. We read every message.",
        icon: "briefcase",
        primary: { label: "Contact us", href: "/contact" },
        secondary: { label: "About Academorix", href: "/about" },
        note: "Checked 14 Nov 2026.",
      },
    },
    {
      _type: "careersHiring",
      _key: "hiring",
      anchor: "hiring",
      tone: "muted",
      eyebrow: "How we hire",
      title: "Three conversations and a paid task",
      lede: "The same steps for every role, so you know what comes next.",
      items: [
        {
          title: "A first call, 30 minutes.",
          body: "What you want to work on, and what the role really is.",
        },
        {
          title: "A paid task, half a day.",
          body: "Real work on a fictional academy, paid at the role's day rate.",
        },
        {
          title: "Meet the team.",
          body: "Talk through your task with the people you would work with.",
        },
        { title: "An answer within a week.", body: "Yes or no, with the reasons either way." },
      ],
    },
    {
      _type: "featureGrid",
      _key: "benefits",
      anchor: "benefits",
      eyebrow: "What you get",
      title: "Work that families notice",
      columns: 4,
      items: [
        {
          title: "Children's safety first",
          body: "Every role works under our safeguarding and privacy rules from week one.",
          icon: "shield",
        },
        {
          title: "Three languages",
          body: "Everything we ship works in English, Arabic and Russian, right to left included.",
          icon: "globe",
        },
        {
          title: "Health and visa",
          body: "UAE visa and health cover for you and your family.",
          icon: "heart",
        },
        {
          title: "30 days off",
          body: "Plus UAE public holidays, and time to watch your own children play.",
          icon: "calendar",
        },
      ],
    },
  ],
};

/**
 * The press kit's files (public/press). Their sizes, file counts and the kit's date are read from
 * the ZIPs (`press-files.ts`, generated): the words carry `{mb}`, `{files}` and `{date}`.
 */
const KIT = {
  full: PRESS_FILES.full.href,
  logos: PRESS_FILES.logos.href,
  pictures: PRESS_FILES.pictures.href,
} as const;

const PRESS: PageDoc = {
  _type: "page",
  _id: "page.press",
  slug: "press",
  path: "/press",
  title: "Press kit",
  seo: {
    title: "Press kit",
    description:
      "Logos, colours, type, drawings, product pictures, the facts and a paragraph about Academorix, free to use in articles.",
  },
  sections: [
    {
      _type: "companyHero",
      _key: "hero",
      eyebrow: "Press kit",
      title: "Everything you need to write about Academorix",
      titleMark: "Academorix",
      body: "The logo, colours, type, drawings, product pictures, the facts and a paragraph about us, free to use in articles about Academorix. For an interview or a question, write to us and a person answers within one working day.",
      bottom: "short",
      actions: [
        {
          label: "Download the full kit",
          href: KIT.full,
          variant: "secondary",
          icon: "download",
          download: true,
        },
        {
          label: "Contact the press team",
          href: `mailto:${HELLO}`,
          variant: "tertiary",
          icon: "mail",
        },
      ],
      note: "ZIP · {mb} MB · updated {date}",
      noteFile: "full",
      kit: {
        label: "The Academorix wordmark on paper and on night, the two grounds the brand allows",
        grounds: [
          { ground: "light", caption: "Paper" },
          { ground: "dark", caption: "Night" },
        ],
      },
    },
    {
      _type: "pressGuide",
      _key: "guide",
      anchor: "brand-guide",
      eyebrow: "Brand guide",
      title: "The brand guide, on this page",
      lede: "The logo, colours, type, the slash and the drawings, with the rules for each. Every colour and size below is read from the product's own brand files.",
      jumpLabel: "On this page",
      jump: [
        { label: "Brand guide", href: "#brand-guide" },
        { label: "Logo", href: "#logo" },
        { label: "Colours", href: "#colours" },
        { label: "Type", href: "#type" },
        { label: "The slash", href: "#slash" },
        { label: "Drawings", href: "#drawings" },
        { label: "Pictures", href: "#pictures" },
        { label: "Facts", href: "#facts" },
        { label: "Downloads", href: "#downloads" },
      ],
      parts: [
        { label: "Logo", href: "#logo" },
        { label: "Colours", href: "#colours" },
        { label: "Type", href: "#type" },
        { label: "The slash", href: "#slash" },
        { label: "Drawings", href: "#drawings" },
      ],
    },
    {
      _type: "pressLogos",
      _key: "logo",
      anchor: "logo",
      tone: "muted",
      eyebrow: "The logo",
      title: "One wordmark, two grounds",
      lede: "The wordmark sits on paper with graphite text and a grass-green mark, or on night with chalk text and a lime mark. Use the symbol alone where the wordmark does not fit.",
      grounds: { light: "Paper", dark: "Night" },
      marks: [
        {
          mark: "wordmark",
          label: "Wordmark",
          files: [
            { label: "SVG, paper", href: "/press/logos/academorix-logo-light.svg" },
            { label: "SVG, night", href: "/press/logos/academorix-logo-dark.svg" },
          ],
        },
        {
          mark: "wordmark-ar",
          label: "Arabic wordmark",
          files: [
            { label: "SVG, paper", href: "/press/logos/academorix-logo-arabic-light.svg" },
            { label: "SVG, night", href: "/press/logos/academorix-logo-arabic-dark.svg" },
          ],
        },
        {
          mark: "symbol",
          label: "Symbol",
          files: [
            { label: "SVG, paper", href: "/press/logos/academorix-symbol-light.svg" },
            { label: "SVG, night", href: "/press/logos/academorix-symbol-dark.svg" },
          ],
        },
      ],
      clearSpace: {
        title: "Clear space",
        body: "Leave one slash width clear on every side of the wordmark. Around the symbol alone, leave one x: {x} of the symbol's height.",
        slash: "1 slash",
        x: "x",
      },
      minSize: {
        title: "Minimum size",
        value: "{px} px · {mm} mm",
        body: "The wordmark is never narrower than {px} px on screen or {mm} mm in print. Smaller than that, use the symbol.",
      },
      dos: {
        title: "Do",
        items: [
          "Write Academorix with one capital letter",
          "Use the product pictures as they are, with their caption",
          "Say that sample academies and people in pictures are fictional",
        ],
      },
      donts: {
        title: "Don't",
        items: [
          "Stretch, recolour or put the logo on a busy photo",
          "Show the logo beside another company's logo as if we were partners",
          "Crop a picture so a child's name or medical detail shows",
          "Use the lime for text on a white ground",
        ],
      },
    },
    {
      _type: "pressColours",
      _key: "colours",
      anchor: "colours",
      eyebrow: "Colours",
      title: "Lime on night, ink on paper",
      titleMark: "Lime",
      lede: "Lime is our signature. Use it for marks and fills, never for text on white.",
      swatches: [
        {
          colour: "volt",
          name: "Volt",
          role: "Signature lime: marks, fills, the highlighted word",
        },
        { colour: "grass-volt", name: "Grass volt", role: "The mark and links on light grounds" },
        { colour: "night", name: "Night", role: "The dark ground" },
        { colour: "graphite", name: "Graphite", role: "Text on light grounds" },
        { colour: "chalk", name: "Chalk", role: "Text on dark grounds" },
        { colour: "paper", name: "Paper", role: "The light ground" },
      ],
      scaleLabel: "The lime scale, light to dark",
      scale: [
        { colour: "volt-100", label: "100" },
        { colour: "volt-300", label: "300" },
        { colour: "volt", label: "500 volt" },
        { colour: "grass-volt", label: "700 grass" },
        { colour: "volt-900", label: "900" },
      ],
      pairs: [
        { fg: "graphite", bg: "volt", label: "Graphite on volt" },
        { fg: "volt", bg: "night", label: "Volt on night" },
        { fg: "grass-volt", bg: "paper", label: "Grass volt on paper" },
        { fg: "volt", bg: "paper", label: "Volt on paper" },
      ],
      pass: "fine for text",
      fail: "never for text",
      copy: "Copy HEX",
      copied: "Copied",
    },
    {
      _type: "pressType",
      _key: "type",
      anchor: "type",
      tone: "muted",
      eyebrow: "Type",
      title: "Type for Latin, Arabic and Cyrillic",
      lede: "Headings lean forward; reading text stands straight. Every face is open source.",
      rows: [
        {
          face: "display",
          role: "Display and titles, italic capitals",
          sample: "Register taken, Hall A",
        },
        {
          face: "sans",
          role: "Reading text, labels and data",
          sample:
            "Squad swim at **4:30 pm** in lane 3. Orange belts at 5:00 pm in the dojo. Reading text in Barlow, upright, 16 to 18 px.",
        },
        {
          face: "endorse",
          role: "The endorsement line and captions; numbers and code in the mono",
          sample: "Coach Studio by Academorix",
          sampleBody: "4 × 100 m · lane 3 · 2:00",
        },
        {
          face: "arabic",
          role: "Arabic titles stand upright, never leaning; reading text; the endorsement line",
          sample: "سُجّل الحضور في القاعة A",
          sampleBody: "سباحة الفريق عند 16:30 في المسار 3، والكاراتيه عند 17:00 في قاعة الدوجو.",
        },
        {
          face: "cyrillic",
          role: "Cyrillic only: Barlow has no Cyrillic, so Russian falls through to these",
          sample: "Журнал посещений",
        },
      ],
      linkLabel: "{family} on Google Fonts",
    },
    {
      _type: "pressSlash",
      _key: "slash",
      anchor: "slash",
      eyebrow: "The slash",
      title: "The slash means speed",
      titleMark: "slash",
      lede: "It leans 12 degrees, and only titles, the current-page tick, the speed bar and the slash itself lean. The slash field belongs to stages: sign-in, the kiosk, empty dashboards.",
      label: "The slash in lime on a night stage, leaning 12 degrees",
      patterns: [
        {
          pattern: "slash-field",
          title: "Slash field",
          body: "Stages only: sign-in, the kiosk, empty dashboards",
        },
        { pattern: "lanes", title: "Lanes", body: "Behind bands and tables, faded" },
        { pattern: "tick-rows", title: "Tick rows", body: "The edge of a section, faded" },
        {
          pattern: "programme-field",
          title: "Programme field",
          body: "Programme pictograms, faded",
        },
      ],
    },
    {
      _type: "pressDrawings",
      _key: "drawings",
      anchor: "drawings",
      tone: "muted",
      eyebrow: "Drawings",
      title: "Drawings and pictograms",
      lede: "{count} drawings in light and dark that lean 10 degrees, and pictograms on a 24 px grid. Free to use beside an article about Academorix.",
      drawings: [
        { name: "academy", label: "An academy" },
        { name: "attendance", label: "Attendance" },
        { name: "payment", label: "A payment" },
        { name: "pennant-win", label: "A win" },
        { name: "goal", label: "A goal" },
        { name: "venue", label: "A venue" },
        { name: "sport-swimming", label: "Swimming" },
        { name: "sport-football", label: "Football" },
      ],
      pictograms: {
        title: "Pictograms",
        items: [
          { name: "sport-football", label: "Football" },
          { name: "sport-swimming", label: "Swimming" },
          { name: "sport-martial-arts", label: "Martial arts" },
          { name: "sport-padel", label: "Padel" },
          { name: "sport-basketball", label: "Basketball" },
          { name: "sport-tennis", label: "Tennis" },
          { name: "attendance", label: "Attendance" },
          { name: "schedule", label: "Schedule" },
          { name: "guardian", label: "Guardian" },
          { name: "coach", label: "Coach" },
          { name: "payment", label: "Payment" },
          { name: "venue", label: "Venue" },
        ],
      },
      aiMark: {
        title: "The AI mark",
        body: "One mark, in brand lime. Never a sparkle, purple or a glow.",
      },
    },
    {
      _type: "pressPictures",
      _key: "pictures",
      anchor: "pictures",
      eyebrow: "Product pictures",
      title: "The product as academies see it",
      lede: "Fictional academy and people: every name and figure in these pictures is sample data.",
      items: [
        {
          frame: "browser",
          src: "/shots/company/press-console.webp",
          width: 1008,
          height: 783,
          alt: "The console's schedule for Thursday 7 January, three registers taken: Squad swim at 4:30 pm in lane 3 and Orange belts at 5:00 pm in the dojo taken, U12 Volleyball at 5:30 pm in hall A still open",
          caption: "Console overview, light",
        },
        {
          frame: "browser",
          src: "/shots/company/press-academy-site.webp",
          width: 1008,
          height: 675,
          url: "elitesports.sites.academorix.com",
          bar: "address",
          alt: "Elite Sports Academy's own website: term 2 registration is open for swimming, karate, volleyball and football, ages 5 to 16, with a Register button",
          caption: "An academy website",
        },
        {
          frame: "phone",
          src: "/shots/company/press-family-week.webp",
          width: 963,
          height: 2079,
          alt: "The family app in Arabic, right to left: this week's swimming, karate and volleyball sessions with their day, time and place",
          caption: "Family app, week view, Arabic",
        },
        {
          frame: "tablet",
          src: "/shots/company/press-coach-studio.webp",
          width: 1008,
          height: 783,
          alt: "Coach Studio's Tuesday swim set, 1,200 m: a 200 m mixed warm-up, a main set of 4 by 100 m freestyle on 2:00 and a kick set, each with its lane",
          caption: "Coach Studio on iPad, a swim set",
        },
        {
          frame: "browser",
          src: "/shots/company/press-station.webp",
          width: 1008,
          height: 783,
          alt: "Front desk check-in at 5:40 pm, six arrived: Hana from gymnastics level 4 and Zayd from orange belts are in, Maya from squad swim is due",
          caption: "Front desk check-in",
        },
        {
          frame: "browser",
          src: "/shots/company/press-coach-register.webp",
          width: 1008,
          height: 783,
          alt: "The U12 Volleyball register at 5:30 pm in hall A: Layla and Lina present, Hana late",
          caption: "Register in the sports hall",
        },
      ],
    },
    {
      _type: "pressFacts",
      _key: "facts",
      anchor: "facts",
      tone: "muted",
      eyebrow: "Facts",
      title: "Academorix in short",
      facts: [
        { label: "Product", value: "Academorix, software that runs sports academies" },
        { label: "Company", value: `${LEGAL_ENTITY.legalName}, United Arab Emirates` },
        {
          label: "Sports built in",
          value: `${REGISTRY_SPORT_COUNT}, from football and swimming to karate and padel`,
        },
        { label: "Languages", value: "English, Arabic and Russian" },
        { label: "Apps", value: "Web console, Mac and Windows, iPhone and Android" },
        { label: "Where data is hosted", value: "Helsinki, Finland", flag: "FI" },
      ],
      boilerplate: {
        heading: "About Academorix, {count} words",
        text: ABOUT_PARAGRAPH,
        copy: "Copy text",
        copied: "Copied",
        // English and Arabic verbatim on every page, for an article in either (ACA-2341).
        languagesHeading: "For articles in another language",
        languages: [
          { language: "en", verbatim: ABOUT_PARAGRAPH },
          { language: "ar", verbatim: ABOUT_PARAGRAPH_AR },
        ],
      },
      contact: {
        heading: "Press contact",
        body: "Interviews, product questions and pictures for articles. A person answers within one working day, Monday to Friday.",
        email: HELLO,
      },
    },
    {
      _type: "pressDownloads",
      _key: "downloads",
      anchor: "downloads",
      eyebrow: "Downloads",
      title: "Take only what you need",
      items: [
        {
          title: "The full kit",
          body: "The logo pack and the product pictures in one file, {files} files in all.",
          icon: "download",
          format: "ZIP · {mb} MB",
          file: "full",
          href: KIT.full,
          linkLabel: "Download",
          download: true,
        },
        {
          title: "Logo pack",
          body: "Wordmark and mark in SVG and PNG, for light and dark grounds, in English and Arabic.",
          icon: "picture",
          format: "ZIP · {mb} MB",
          file: "logos",
          href: KIT.logos,
          linkLabel: "Download",
          download: true,
        },
        {
          title: "Product pictures",
          body: "{files} screens as PNG: the console, the family app in Arabic, an academy website, Coach Studio, the front desk and a register.",
          icon: "display",
          format: "ZIP · {mb} MB",
          file: "pictures",
          href: KIT.pictures,
          linkLabel: "Download",
          download: true,
        },
        {
          title: "Colour and type sheet",
          body: "Every brand colour with its HEX, RGB and OKLCH values, the lime scale, and each face with its weights and licence, on one page.",
          icon: "pencil",
          format: "SVG · one page",
          href: PRESS_SHEET_HREF,
          linkLabel: "Download",
          download: true,
        },
        {
          title: "Brand guide",
          body: "Colours, type, the slash and how to place the logo, on this page.",
          icon: "file",
          format: "Page",
          href: "#brand-guide",
          linkLabel: "Open the guide",
        },
        {
          title: "Fact sheet",
          body: "One page: what Academorix does, where data is kept and who it is for.",
          icon: "file",
          format: "Page",
          href: "/about/facts",
          linkLabel: "Open the page",
        },
      ],
    },
    {
      _type: "cta",
      _key: "cta",
      title: "Writing a story?",
      body: "For an interview, a picture or a fact, write to us and a person answers within one working day.",
      primary: { label: "Contact the press team", href: `mailto:${HELLO}` },
      secondary: { label: "Download the full kit", href: KIT.full },
    },
  ],
};

export const DOCS: AnyDoc[] = [ABOUT, CONTACT, CAREERS, PRESS];
