/**
 * Documents of the "tours-grow" area in the 2026-11 redesign (part of the local snapshot, the seed of
 * the Sanity dataset): the product tours for families, marketing, academy websites, apps and AI,
 * served at `/product/<area>`. A document here with the same type and slug as an earlier one
 * replaces it (none did: these five pages are new).
 *
 * Which plans include an add-on, and whether it is on sale yet, is read from the price book
 * (`@academorix/domain` `ADD_ONS`): a priced add-on that is not on sale shows "Coming" and never a
 * price (D28, review 2026-11-14).
 */
import {
  ACADEMY_PLAN_IDS,
  ACADEMY_PLANS,
  ADD_ONS,
  type AddOnId,
  type AcademyPlanId,
} from "@academorix/domain";

import { DEMO_HREF, START_TRIAL_HREF } from "../../../site";
import type { AnyDoc, Cta, PageDoc, ProductShot, ShipStatus } from "../../schema";
import { AI_PLAN_CREDITS_ANSWER } from "../ai";

const DEMO: Cta = { label: "Book a demo", href: DEMO_HREF, variant: "primary" };
const SALES: Cta = { label: "Talk to sales", href: "/contact" };
const PRICING: Cta = { label: "See pricing", href: "/pricing" };

/* ─── Price book reads ──────────────────────────────────────────────────────────────────── */

const plansWhere = (id: AddOnId, kind: "included" | "price"): string[] =>
  ACADEMY_PLAN_IDS.filter((p: AcademyPlanId) => ADD_ONS[id].perPlan[p].kind === kind).map(
    (p: AcademyPlanId) => ACADEMY_PLANS[p].name,
  );

const andList = (names: string[]): string =>
  names.length < 2 ? (names[0] ?? "") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;

/** "Add-on on Starter. Included on Pro, Business and Enterprise." from the price book. */
function addOnLine(id: AddOnId): string {
  const sold = plansWhere(id, "price");
  const incl = plansWhere(id, "included");
  return [
    sold.length ? `Add-on on ${andList(sold)}.` : "",
    incl.length ? `Included on ${andList(incl)}.` : "",
  ]
    .filter(Boolean)
    .join(" ");
}

/** A priced add-on that cannot be bought yet is "Coming". */
const addOnStatus = (id: AddOnId): ShipStatus | undefined =>
  ADD_ONS[id].launchState === "live" ? undefined : "coming";

/* ─── Shots (captured from the boards with scripts/land-shot.mjs) ───────────────────────── */

const SHOTS = {
  familyCard: {
    frame: "phone",
    src: "/shots/tours-grow/family-card.webp",
    width: 602,
    height: 1336,
    alt: "The family app: a new football player card from the coach, Gold, 77 against U12, with the child's name and photo hidden here",
    caption: "A new card from the coach, in the family's app.",
  },
  familyThread: {
    frame: "phone",
    src: "/shots/tours-grow/family-thread.webp",
    width: 602,
    height: 1336,
    alt: "A staff thread with an athlete under 18: the guardian is copied and a notice says so",
    caption: "A guardian is copied on every staff thread with a child.",
  },
  familyCommunity: {
    frame: "detail",
    src: "/shots/tours-grow/family-community.webp",
    width: 1326,
    height: 942,
    alt: "Community feed: a coach's post about the U12 Girls skills block with three photos shown as plain tiles here, and a post by an athlete under 18 held for approval",
    caption: "Posts by athletes under 18 wait until a moderator approves them.",
  },
  coachRegister: {
    frame: "phone",
    src: "/shots/tours-grow/coach-register.webp",
    width: 602,
    height: 1338,
    alt: "A coach marks the U12 Girls register on a phone: Present, Late, Absent or Excused for each athlete, saved as they go",
    caption: "Coaches use the same app to take the register, even with no signal.",
  },
  marketingCampaigns: {
    frame: "browser",
    src: "/shots/tours-grow/marketing-campaigns.webp",
    width: 1326,
    height: 812,
    url: "elitesports.academorix.com",
    alt: "The Campaigns page in the console: five campaigns with their state, channels, audience and results, and the month's text message allowance",
    caption: "Plan a campaign, send it for approval when it is large, and see who it reached.",
  },
  marketingConsent: {
    frame: "detail",
    src: "/shots/tours-grow/marketing-consent.webp",
    width: 1326,
    height: 642,
    alt: "The consent ledger: opted-in counts per channel and the newest lines, each with when, who, channel, value, source, text version and who recorded it",
    caption: "Every yes and no is a line in the ledger. Nothing is edited or removed.",
  },
  marketingReach: {
    frame: "detail",
    src: "/shots/tours-grow/marketing-reach.webp",
    width: 1326,
    height: 620,
    alt: "Reach this month by channel: email, push, text and in-app, with WhatsApp and Ads marked as not available yet",
    caption: "See who each channel reached, and the registrations that followed a message.",
  },
  marketingReputation: {
    frame: "detail",
    src: "/shots/tours-grow/marketing-reputation.webp",
    width: 760,
    height: 624,
    alt: "Reputation score of 82 out of 100, Good, from review average, replies and recent reviews",
    caption: "Reviews from Google and your own surveys, with replies drafted for you to check.",
    status: "coming",
  },
  marketingAiSearch: {
    frame: "detail",
    src: "/shots/tours-grow/marketing-ai-search.webp",
    width: 1592,
    height: 638,
    alt: "Seen by AI assistants: three questions a parent asks and whether four assistants name the academy",
    caption: "Whether AI assistants name your academy when parents ask, measured every week.",
    status: "coming",
  },
  marketingFunnel: {
    frame: "detail",
    src: "/shots/tours-grow/marketing-funnel.webp",
    width: 2400,
    height: 452,
    alt: "From first visit to paid member: visits, enquiries, trials booked and attended, registered and paid, as totals",
    caption:
      "Website numbers without cookies, from the first visit to the first payment, as totals only.",
    status: "coming",
  },
  websiteSite: {
    frame: "browser",
    src: "/shots/tours-grow/website-site.webp",
    width: 1326,
    height: 828,
    url: "elitesports.academorix.site",
    alt: "Elite Sports Academy's own website: a green hero with the sports and three branches, and programme cards with ages, times, place, fee and availability",
    caption: "The academy's site, filled from its own programmes, times and branches.",
  },
  websiteLooks: {
    frame: "detail",
    src: "/shots/tours-grow/website-looks.webp",
    width: 1326,
    height: 572,
    alt: "Three looks for Elite Sports Academy's site: Bold with the colour across the top, Clean with a quiet ground, and Night with a dark ground",
    caption: "Choose a look; your colours and logo come from your brand settings.",
  },
  websiteArabic: {
    frame: "phone",
    src: "/shots/tours-grow/website-arabic.webp",
    width: 602,
    height: 1338,
    alt: "Elite Sports Academy's site in Arabic on a phone: the menu, a green hero with a trial button, and an under-10 football programme card",
    caption: "The same site in Arabic, right to left.",
  },
  websiteEditor: {
    frame: "browser",
    src: "/shots/tours-grow/website-editor.webp",
    width: 1326,
    height: 830,
    url: "elitesports.academorix.com/website",
    alt: "The website editor: the page's sections on the left with live data marks and a colleague editing Branches, the real page in the middle, and the Programmes section's settings on the right",
    caption: "Sections on one side, the real page in the middle, settings on the other.",
  },
  websiteTrial: {
    frame: "phone",
    src: "/shots/tours-grow/website-trial.webp",
    width: 602,
    height: 1338,
    alt: "Booking a free trial on the academy's site, step 2 of 4: three dates for under-10 football at Downtown Sports Park, and No date suits me",
    caption: "A request your staff confirm, not a booking that fills a place.",
    status: "coming",
  },
  websiteWidget: {
    frame: "detail",
    src: "/shots/tours-grow/website-widget.webp",
    width: 1326,
    height: 772,
    alt: "The academy's own website with the Academorix trial booking widget placed in the page, and the one line of code that adds it",
    caption: "The widget sits in your own page; the code is one line and an element.",
    status: "coming",
  },
  appsCatalogue: {
    frame: "browser",
    src: "/shots/tours-grow/apps-catalogue.webp",
    width: 1326,
    height: 810,
    url: "elitesports.academorix.com",
    alt: "The Apps catalogue in the console: the academy's apps with their providers and status, and the Run the money category with Payments, Accounting and Payroll",
    caption:
      "One catalogue: each app is a job, priced once, with the provider you choose inside it.",
    status: "coming",
  },
  appsAccounting: {
    frame: "detail",
    src: "/shots/tours-grow/apps-accounting.webp",
    width: 1326,
    height: 528,
    alt: "The Accounting app: installed, free on every plan, works with Xero, Zoho Books, Odoo and QuickBooks, and three cards on what it does",
    caption: "Each app says what it does, what it costs and which services it works with.",
    status: "coming",
  },
  appsYours: {
    frame: "detail",
    src: "/shots/tours-grow/apps-yours.webp",
    width: 1326,
    height: 606,
    alt: "Your apps: Payments with Stripe, Text messages, WhatsApp, Accounting with Xero, Wearables with Footbar and Payroll, each with health, use this month, last activity, who installed it and price",
    caption: "Health, use and price for every app, in one table.",
    status: "coming",
  },
  appsOutside: {
    frame: "detail",
    src: "/shots/tours-grow/apps-outside.webp",
    width: 1042,
    height: 960,
    alt: "An outside accounting connector asks to read invoices and payments; it can never read medical, safeguarding or messages, or move money",
    caption: "An outside app shows what it reads, and what it can never touch.",
    status: "coming",
  },
  aiPanel: {
    frame: "browser",
    src: "/shots/tours-grow/ai-panel.webp",
    width: 1326,
    height: 830,
    url: "elitesports.academorix.com",
    alt: "The Assistant panel beside the Athletes list: it answers which U12 Girls families have not paid, with their names hidden here, and waits for approval before sending 3 reminders",
    caption: "Ask beside the page you are on. Anything it would send waits for your yes.",
  },
  aiAnswer: {
    frame: "detail",
    src: "/shots/tours-grow/ai-answer.webp",
    width: 1122,
    height: 1254,
    alt: "One answer: three athletes owe AED 1,125.00, a table with their names hidden here, a reminder draft that has not been sent, and the five sources it used",
    caption: "The words, the figures, the draft and the five records it used.",
  },
  aiComposer: {
    frame: "detail",
    src: "/shots/tours-grow/ai-composer.webp",
    width: 1326,
    height: 464,
    alt: "The Assistant composer on the owner's Home with suggested questions: who has not paid this month, a draft message to U12 parents, filling Saturday's cover",
    caption: "A composer on Home, with questions suggested for your role.",
    status: "coming",
  },
  aiPrivacy: {
    frame: "detail",
    src: "/shots/tours-grow/ai-privacy.webp",
    width: 1122,
    height: 1226,
    alt: "What the Assistant never sees, and where it runs: records stored in the UAE, questions processed in the United States or the European Union and not stored there",
    caption: "What it never reads, and where each part of it runs.",
  },
} satisfies Record<string, ProductShot>;

/* ─── /product/families ─────────────────────────────────────────────────────────────────── */

const FAMILIES: PageDoc = {
  _type: "page",
  _id: "page.product-families",
  slug: "product-families",
  path: "/product/families",
  title: "For families",
  seo: {
    title: "The family app",
    description:
      "One free app for every child: the week ahead, one-tap replies, a pickup code that changes every session, invoices and wallet credit.",
  },
  sections: [
    {
      _type: "growHero",
      _key: "hero",
      tone: "night",
      eyebrow: "For families",
      title: "Their whole week, in your pocket",
      titleMark: "whole week",
      body: "Training times, match days, gradings and fees for every child, in one app. Tell the coach who's coming in one tap, and see how they're getting on.",
      highlights: [
        { icon: "persons", text: "Every child, every sport, one account" },
        { icon: "key", text: "A pickup code that changes every session" },
        { icon: "wallet", text: "Invoices, wallet credit and Apple Pay" },
        { icon: "heartPulse", text: "Medical notes shared only with coaches" },
      ],
      ctas: [
        { label: "Book a demo for your academy", href: DEMO_HREF, variant: "primary" },
        { label: "How safe pickup works", href: "/safety" },
      ],
      note: "Free for families. Your academy sends the invite.",
      shots: [SHOTS.familyCard, SHOTS.familyThread],
    },
    {
      _type: "anchorNav",
      _key: "parts",
      label: "Parts of this tour",
      tone: "night",
      items: [
        { label: "What changes", href: "#what-changes" },
        { label: "In the app", href: "#in-the-app" },
        { label: "Community", href: "#community" },
        { label: "For coaches", href: "#for-coaches" },
        { label: "Protecting children", href: "#protects" },
        { label: "Getting started", href: "#getting-started" },
        { label: "Questions", href: "#questions" },
      ],
    },
    {
      _type: "growPairs",
      _key: "what-changes",
      anchor: "what-changes",
      eyebrow: "What changes",
      title: "Less chasing, more cheering",
      titleMark: "cheering",
      beforeLabel: "Today",
      afterLabel: "With Academorix",
      pairs: [
        {
          before: "Three children, three group chats, and a timetable on the fridge.",
          after: "One week view for every child, whatever sport they play and wherever they train.",
        },
        {
          before: "You message the coach to say your child can't make it, and hope they see it.",
          after: "Reply going or can't make it for each session. The coach sees it straight away.",
        },
        {
          before: "Anyone who says they're family can collect at the gate.",
          after: "Only guardians you approve can collect, with a code that changes every session.",
        },
        {
          before: "Bank transfers with the child's name in the reference.",
          after: "Pay by card, Apple Pay or Google Pay, and see every receipt in one place.",
        },
      ],
    },
    {
      _type: "growCards",
      _key: "in-the-app",
      anchor: "in-the-app",
      tone: "muted",
      eyebrow: "Your top three jobs",
      title: "What families do in the app",
      items: [
        {
          icon: "calendar",
          title: "Plan the week for every child",
          body: "Add each of your children once. See their squads, sessions and coaches together, and reply for each child in one tap.",
          checks: [
            "A reminder before each session, and news when plans change",
            "Pinned announcements stay at the top",
            "Works across academies with one account",
          ],
        },
        {
          icon: "key",
          title: "Pick up safely",
          body: "Choose who may collect each child. Show the day's code at the gate, and get a notification the moment your child is handed over.",
          checks: [
            "Add a one-off collector for today only",
            "The code changes every session and expires after pickup",
            "Coaches see who is approved, nothing else",
          ],
        },
        {
          icon: "card",
          title: "Pay without the chasing",
          body: "Pay invoices by card, Apple Pay or Google Pay, and pause or cancel memberships yourself. Credit from a cancelled session sits in your family wallet.",
          checks: [
            "Wallet credit is used first, automatically",
            "One paying guardian per membership; the other sees everything read-only",
            "Receipts for every payment",
          ],
        },
      ],
    },
    {
      _type: "growGroup",
      _key: "more",
      anchor: "more",
      eyebrow: "And more in the same app",
      title: "Community, and the coach's side",
      rows: [
        {
          anchor: "community",
          eyebrow: "Community",
          title: "A members-only space for the academy",
          body: "Posts from coaches, stories by team, comments and reactions, seen only by the academy's members. Nothing in it is public.",
          checks: [
            "Children appear in photos only with photo consent",
            "A post by an athlete under 18 waits for a moderator",
            "Moderators review any post that is reported",
          ],
          shot: SHOTS.familyCommunity,
          flip: true,
        },
        {
          anchor: "for-coaches",
          eyebrow: "For coaches",
          title: "Coaches use the same app",
          body: "The coach takes the register on a phone, pre-filled from the families' replies. It works with no signal and syncs when the phone is back online.",
          checks: [
            "Going and can't make it, straight from the family's reply",
            "The medical card one tap away while the coach is on duty",
            "Player cards updated from the coach's assessments",
          ],
          shot: SHOTS.coachRegister,
        },
      ],
    },
    {
      _type: "featureGrid",
      _key: "protects",
      anchor: "protects",
      tone: "night",
      eyebrow: "How it protects children",
      title: "Your child's details stay with the right people",
      columns: 3,
      items: [
        {
          icon: "comments",
          title: "No private threads with a child",
          body: "A coach can't open a one-to-one chat with a minor. A guardian is always copied, and staff can't delete messages.",
        },
        {
          icon: "eye",
          title: "Families see only their own",
          body: "Families never see other children's details. Guardians can see who opened their child's record.",
        },
        {
          icon: "heartPulse",
          title: "Medical card for the coach on duty",
          body: "The coach sees it only around their own session with your child, and every look is logged.",
        },
      ],
    },
    {
      _type: "growSteps",
      _key: "getting-started",
      anchor: "getting-started",
      tone: "muted",
      eyebrow: "Getting started",
      title: "Three steps to Saturday",
      items: [
        {
          title: "Get the invite",
          body: "Your academy adds you as a guardian and sends an invite to your email or phone.",
        },
        {
          title: "Download the app",
          body: "Get Academorix from the App Store or Google Play and sign in with the same email or phone.",
        },
        {
          title: "Reply and relax",
          body: "Your children, their squads and the week ahead are waiting. Reply to the next session.",
        },
      ],
      note: "Academorix is chosen by academies. If yours doesn't use it yet, share this page with them.",
    },
    {
      _type: "faq",
      _key: "questions",
      anchor: "questions",
      eyebrow: "Family questions",
      title: "What families ask",
      structuredData: true,
      items: [
        {
          q: "Does the app cost anything?",
          a: "No. The app is free for families. You only pay the fees your academy sets.",
        },
        {
          q: "How do I get access?",
          a: "Your academy invites you by email or phone. Download the app, sign in with the same email or phone, and your children appear.",
        },
        {
          q: "My children go to different academies. Can I use one account?",
          a: "Yes. One account works across academies, and each academy only sees what belongs to it.",
        },
        {
          q: "Two of us are guardians. Who pays?",
          a: "Each membership names one paying guardian. The other guardian sees the schedule, invoices and payments, read-only, so nothing is paid twice.",
        },
        {
          q: "Who can see my child's medical notes?",
          a: "You and your child's other guardians. A coach sees the medical card only around their own session with your child, and every look is logged. Families never see other children's details.",
        },
        {
          q: "Can my child use the app too?",
          a: "Yes, if your academy turns on athlete accounts. Athletes see their own schedule, reply for themselves and follow their progress.",
        },
      ],
    },
    {
      _type: "cta",
      _key: "cta",
      title: "Want it at your academy?",
      body: "Academorix is chosen by academies. Share this page with yours, or ask them to book a demo.",
      primary: DEMO,
      secondary: { label: "Read about safety", href: "/safety" },
    },
  ],
};

/* ─── /product/marketing ────────────────────────────────────────────────────────────────── */

const MARKETING: PageDoc = {
  _type: "page",
  _id: "page.product-marketing",
  slug: "product-marketing",
  path: "/product/marketing",
  title: "Marketing and analytics",
  seo: {
    title: "Marketing and analytics",
    description:
      "Campaigns by email, push and text to guardians and adult athletes who opted in, a ledger of every yes and no, and results per channel. Never sent to a child.",
  },
  sections: [
    {
      _type: "growHero",
      _key: "hero",
      eyebrow: "Marketing and analytics",
      title: "Reach the families who said yes",
      titleMark: "said yes",
      body: "Promotions go out from a personal phone, to everyone, with no record of who agreed. Academorix sends campaigns by email, push and text only to guardians and adult athletes who opted in, and keeps every yes and no on record.",
      ctas: [DEMO, { label: PRICING.label, href: PRICING.href }],
      note: "Never sent to a child, whatever the filter",
      noteIcon: "shield",
      shots: [SHOTS.marketingCampaigns],
    },
    {
      _type: "anchorNav",
      _key: "parts",
      label: "Parts of this tour",
      tone: "default",
      items: [
        { label: "Audiences and consent", href: "#audiences" },
        { label: "Campaigns and results", href: "#campaigns" },
        { label: "Coming next", href: "#coming" },
        { label: "Protecting children", href: "#protects" },
        { label: "Works with", href: "#works-with" },
        { label: "Questions", href: "#questions" },
      ],
    },
    {
      _type: "growGroup",
      _key: "what-you-can-do",
      anchor: "what-you-can-do",
      eyebrow: "What you can do",
      title: "Campaigns, audiences, consent and templates",
      lede: "Everything on this part of the page works today. What comes after launch is marked Coming further down.",
      rows: [
        {
          anchor: "audiences",
          eyebrow: "Audiences and consent",
          title: "Send only to adults who said yes",
          body: "Build an audience from teams, branches, ages and programmes. Academorix keeps only guardians and athletes aged 18 and over, and only the people with a yes on that channel. Every yes and no is a new line in the ledger, with the time, the source and the wording they saw.",
          checks: [
            "Every message carries its unsubscribe: a link, a STOP line or an in-app switch",
            "An imported list never counts as a yes until the person confirms",
            "The newest line wins, and a no wins a tie",
            "Export the ledger whenever someone asks",
          ],
          shot: SHOTS.marketingConsent,
          flip: true,
        },
        {
          anchor: "campaigns",
          eyebrow: "Campaigns and results",
          title: "See what each campaign brought in",
          body: "Email, push, in-app and text messages in one campaign, from templates you save. Afterwards you see who it reached on each channel, and the registrations and payments that followed within 14 days.",
          checks: [
            "Templates with first name, academy name and team name, never a child's name",
            "A campaign above 200 recipients waits for a second person to approve it",
            "Quiet hours from 21:00 to 08:00 and a cap on messages a week",
          ],
          shot: SHOTS.marketingReach,
        },
      ],
    },
    {
      _type: "growGroup",
      _key: "coming",
      anchor: "coming",
      tone: "muted",
      status: "coming",
      title: "Reviews, search and website numbers",
      lede: "Designed and on the way after launch. Nothing here is in the product today.",
      shots: [
        { shot: SHOTS.marketingReputation, variant: "third" },
        { shot: SHOTS.marketingAiSearch, variant: "twoThirds" },
        { shot: SHOTS.marketingFunnel, variant: "full" },
      ],
      note: "The Ads capability (Meta, Google, Snapchat and TikTok) and WhatsApp promotions are coming too. Social figures and the Reports area follow later.",
    },
    {
      _type: "featureGrid",
      _key: "protects",
      anchor: "protects",
      tone: "night",
      eyebrow: "How it protects children",
      title: "Marketing never reaches a child",
      columns: 3,
      items: [
        {
          icon: "shield",
          title: "Adults only",
          body: "Audiences hold guardians and athletes aged 18 and over. A child, or a child's own login, is never returned, whatever the filters say.",
        },
        {
          icon: "lock",
          title: "Two checks before sending",
          body: "Marketing checks the consent ledger, then the delivery system checks its own copy. Without a yes in both, nothing is sent.",
        },
        {
          icon: "mail",
          title: "No child's name in a message",
          body: "Templates can use the adult's first name, the academy name and the team name. Safety messages stay in Messages and are never promotions.",
        },
      ],
    },
    {
      _type: "growCards",
      _key: "works-with",
      anchor: "works-with",
      eyebrow: "Works with",
      title: "Send from your own name",
      columns: 4,
      items: [
        {
          icon: "mail",
          title: "Email",
          body: "From Academorix, with a one-click unsubscribe in every message.",
        },
        {
          icon: "comments",
          title: "Text messages",
          body: "Through Academorix's account, or your own Unifonic or Twilio account and sender name.",
        },
        {
          icon: "phone",
          title: "Push and in-app",
          body: "In the Academorix app, with a switch in the family's own settings.",
        },
        {
          icon: "globe",
          title: "WhatsApp and Ads",
          body: "WhatsApp promotions and the Ads capability come after launch.",
          status: "coming",
        },
      ],
    },
    {
      _type: "faq",
      _key: "questions",
      anchor: "questions",
      eyebrow: "Marketing questions",
      title: "What academies ask",
      structuredData: true,
      items: [
        {
          q: "Who can receive a campaign?",
          a: "Only guardians and athletes aged 18 and over who said yes on that channel. A child, or a child's own login, is never in an audience, whatever the filters say.",
        },
        {
          q: "Can we bring our own mailing list?",
          a: "Yes, but an imported list never counts as a yes. Each person confirms before they receive a promotion.",
        },
        {
          q: "What happens when someone says no?",
          a: "Every message carries its unsubscribe: a link, a STOP line or an in-app switch. The no is a new line in the consent ledger, and the newest line wins.",
        },
        {
          q: "Can texts come from our own name?",
          a: "Yes. Texts go through Academorix's account, or your own Unifonic or Twilio account and sender name.",
        },
        {
          q: "Are safety messages marketing?",
          a: "No. Safety messages stay in Messages and are never promotions.",
        },
      ],
    },
    {
      _type: "cta",
      _key: "cta",
      title: "See it with your own academy",
      body: "We show you the product on a practice academy set up with your sports, then answer your questions.",
      primary: DEMO,
      secondary: SALES,
    },
  ],
};

/* ─── /product/websites ─────────────────────────────────────────────────────────────────── */

const WEBSITES: PageDoc = {
  _type: "page",
  _id: "page.product-websites",
  slug: "product-websites",
  path: "/product/websites",
  title: "Academy websites",
  seo: {
    title: "Academy websites",
    description:
      "A free website for every academy, built from its own programmes, times and branches, in English, Arabic and Russian, with no child named anywhere.",
  },
  sections: [
    {
      _type: "growHero",
      _key: "hero",
      eyebrow: "Academy websites",
      title: "A website that keeps itself up to date",
      titleMark: "itself",
      body: "Your website still shows last term's times. Every academy on Academorix gets a free website built from its own teams, times and branches. Change a time in Academorix and the site follows.",
      ctas: [DEMO, { label: "See the three looks", href: "#looks" }],
      note: 'Free on every plan, with "Powered by Academorix" in the footer.',
      shots: [SHOTS.websiteSite],
    },
    {
      _type: "anchorNav",
      _key: "parts",
      label: "Parts of this tour",
      tone: "default",
      items: [
        { label: "Looks", href: "#looks" },
        { label: "Languages", href: "#languages" },
        { label: "The editor", href: "#editor" },
        { label: "Coming next", href: "#coming" },
        { label: "Every plan", href: "#every-plan" },
        { label: "Protecting children", href: "#protects" },
        { label: "Questions", href: "#questions" },
      ],
    },
    {
      _type: "growGroup",
      _key: "what-you-can-do",
      anchor: "what-you-can-do",
      eyebrow: "What you can do",
      title: "Your site, your colours, your languages",
      rows: [
        {
          anchor: "looks",
          eyebrow: "Looks",
          title: "Three looks, in your colours",
          body: "Pick Bold, Clean or Night. Your logo and colours come from your academy's brand, checked for contrast, and the site follows each visitor's light or dark setting.",
          checks: [
            "Sections for programmes, timetable, trials, fees, branches and questions",
            "Each item you show is chosen one by one, with a public name",
            "No child is named anywhere on the site",
          ],
          shot: SHOTS.websiteLooks,
          flip: true,
        },
        {
          anchor: "languages",
          eyebrow: "Languages",
          title: "English, Arabic and Russian",
          body: "Write each section once per language. Arabic pages read right to left with Arabic type, and a missing line falls back to your main language until you add it.",
          checks: [
            "Each language goes live only when you switch it on",
            "Western digits and 24-hour times, as in the app",
            "Arabic and Russian site words get a native read before launch",
          ],
          shot: SHOTS.websiteArabic,
        },
        {
          anchor: "editor",
          eyebrow: "The editor",
          title: "Edit with a live preview",
          body: "Add, move and hide sections and see the real page beside them, on a desktop, tablet or phone. Changes save as a draft, and nothing goes live until you publish.",
          checks: [
            "Live sections update from Schedule and Enrolment",
            "Several staff can edit together and see who is on which section",
            "Publish shows exactly what changed first",
          ],
          shot: SHOTS.websiteEditor,
          flip: true,
        },
      ],
    },
    {
      _type: "growGroup",
      _key: "coming",
      anchor: "coming",
      tone: "muted",
      status: "coming",
      title: "Bookings, and your widget on any site",
      lede: "Designed and on the way after launch. Today the site's trial button opens the link you choose.",
      rows: [
        {
          anchor: "trial-booking",
          eyebrow: "Trial booking",
          title: "Trial requests land in Enrolment",
          body: "A parent picks a sport, an age band and a date, leaves their details and confirms with a code. The request appears in Enrolment for your staff to confirm. It never takes a place on its own.",
          checks: [
            "Asks the parent, never the child; the child's first name is optional",
            "An age band, never a date of birth",
            "Requests from people who never join are deleted after 12 months",
          ],
          shot: SHOTS.websiteTrial,
          flip: true,
        },
        {
          anchor: "widgets",
          eyebrow: "Widgets",
          title: "Put it on the site you already have",
          body: "Paste one line on your own website and the booking form, the timetable or the next open day appears there, in your colours. It works on WordPress, Shopify and any other site.",
          checks: [
            "One script line and a key locked to your own addresses",
            "No cookies and no outside scripts in the widget",
            "Plugins for WordPress and Shopify come later",
          ],
          shot: SHOTS.websiteWidget,
        },
      ],
      note: "Also coming: a page for each branch and each programme, photos and a gallery with the consent check, coaches with their own yes, and guardian quotes with written permission.",
    },
    {
      _type: "growCards",
      _key: "every-plan",
      anchor: "every-plan",
      eyebrow: "What every plan includes",
      title: "Free with Academorix, your own name if you want it",
      items: [
        {
          icon: "console",
          title: "Your website",
          body: 'On every plan, at your-academy.academorix.site, in three languages, with "Powered by Academorix" in the footer.',
          checks: [
            "Every section and look",
            "Live programmes, times and branches",
            "Search-ready pages and a sitemap",
          ],
        },
        {
          icon: "globe",
          title: "Own domain",
          body: "Your site on your own address, such as www.elitesports.example, with the certificate looked after for you.",
          note: addOnLine("own_domain"),
          status: addOnStatus("own_domain"),
        },
        {
          icon: "flag",
          title: "White label",
          body: 'No "Powered by Academorix" on the site, the widgets or preview links. Pairs with your own email sender and app.',
          note: addOnLine("white_label"),
          status: addOnStatus("white_label"),
        },
      ],
    },
    {
      _type: "growCards",
      _key: "protects",
      anchor: "protects",
      tone: "night",
      eyebrow: "How it protects children",
      title: "No child is identifiable on your site",
      items: [
        {
          icon: "person",
          title: "No names, no head counts",
          body: "A child's name never appears on a page, in a picture's description or in search data. Numbers are your own statements, never live counts.",
        },
        {
          icon: "eye",
          title: "Photos only with consent",
          body: "When photos arrive, a picture with children can be used only if each child has a photo yes and a marketing yes. Withdrawing removes it.",
          status: "coming",
        },
        {
          icon: "lock",
          title: "No cookies, nothing tracked",
          body: "No tracking scripts on the site. What a parent types into a form is stored only in the UAE.",
        },
      ],
    },
    {
      _type: "faq",
      _key: "questions",
      anchor: "questions",
      eyebrow: "Website questions",
      title: "What academies ask",
      structuredData: true,
      items: [
        {
          q: "Does every academy get a website?",
          a: 'Yes. Every plan includes a website at your-academy.academorix.site, in English, Arabic and Russian, with "Powered by Academorix" in the footer.',
        },
        {
          q: "Do we type our timetable twice?",
          a: "No. Programmes, times and branches come from Schedule and Enrolment. Change a time in Academorix and the site follows.",
        },
        {
          q: "Can the site use our own address?",
          a: `Your own address, such as www.elitesports.example, is coming as an add-on, with the certificate looked after for you. ${addOnLine("own_domain")}`,
        },
        {
          q: "Will a child be named on our site?",
          a: "No. A child's name never appears on a page, in a picture's description or in search data.",
        },
        {
          q: "Can parents book a trial from the site?",
          a: "Today the site's trial button opens the link you choose. Trial requests that land in Enrolment for your staff to confirm are coming after launch.",
        },
      ],
    },
    {
      _type: "cta",
      _key: "cta",
      title: "See your academy online",
      body: "We show you your own site, built from a practice academy set up with your sports and branches.",
      primary: DEMO,
      secondary: SALES,
    },
  ],
};

/* ─── /product/apps ─────────────────────────────────────────────────────────────────────── */

const PROPOSED_PRICES = {
  label: "Proposed prices",
  body: "Prices in the pictures are the proposed model, not a price list.",
};

const APPS: PageDoc = {
  _type: "page",
  _id: "page.product-apps",
  slug: "product-apps",
  path: "/product/apps",
  title: "Apps",
  seo: {
    title: "Apps and connections",
    description:
      "Stripe card payments, texts through Academorix or your own account, coach calendars and Footbar wearables connect today. The Apps catalogue is on the way.",
  },
  sections: [
    {
      _type: "growHero",
      _key: "hero",
      eyebrow: "Apps",
      title: "Connect what you already use",
      titleMark: "already use",
      body: "Card payments, text messages and calendars each live in a different tool. Academorix takes card payments through Stripe, sends texts through its own account or yours, and puts sessions in your coaches' calendars.",
      ctas: [DEMO, { label: PRICING.label, href: PRICING.href }],
      notice: PROPOSED_PRICES,
      shots: [SHOTS.appsCatalogue],
    },
    {
      _type: "anchorNav",
      _key: "parts",
      label: "Parts of this tour",
      tone: "default",
      items: [
        { label: "The Apps catalogue", href: "#catalogue" },
        { label: "Protecting children", href: "#protects" },
        { label: "Connects today", href: "#works-with" },
        { label: "Questions", href: "#questions" },
      ],
    },
    {
      _type: "growGroup",
      _key: "catalogue",
      anchor: "catalogue",
      status: "coming",
      title: "One catalogue for everything you connect",
      lede: "The Apps catalogue is designed and on the way. It brings today's connections into one place and adds the ones below.",
      rows: [
        {
          anchor: "one-app-per-job",
          eyebrow: "One app per job",
          title: "The provider sits inside the app",
          body: "Accounting is one app. Inside it you choose Xero, Zoho Books, Odoo or QuickBooks, and you can switch later without losing what was already posted. Searching for a provider finds its app.",
          checks: [
            "Invoices, payments and refunds posted as they happen",
            "The sync line shown on every invoice",
            "Free apps, paid apps and apps included on your plan, priced once",
          ],
          shot: SHOTS.appsAccounting,
          flip: true,
        },
        {
          anchor: "your-apps",
          eyebrow: "Your apps",
          title: "Every connection in one list",
          body: "See what each app costs, what it used this month and who installed it. An app that needs you says so, like a wearable that two athletes must reconnect.",
          checks: [
            "Use against your plan's allowance, with a warning at 80% and 100%",
            "Nothing stops in the middle of the month",
            "Each app shows who installed it and when",
          ],
          notice: { label: PROPOSED_PRICES.label },
          shot: SHOTS.appsYours,
        },
        {
          anchor: "outside-apps",
          eyebrow: "Outside apps",
          title: "Outside apps ask first",
          body: "A provider built by someone else lists exactly what it would read and change, why, and where it processes data. You allow it after confirming it's you, and you can take it back at any time.",
          checks: [
            "Personal details are off until you switch them on",
            "Unused for 90 days, it stops and asks again",
            "Reviewed by Academorix before it is listed",
          ],
          shot: SHOTS.appsOutside,
          flip: true,
        },
      ],
    },
    {
      _type: "featureGrid",
      _key: "protects",
      anchor: "protects",
      tone: "night",
      eyebrow: "How it protects children",
      title: "Connections never reach a child's records",
      columns: 3,
      items: [
        {
          icon: "shield",
          title: "Medical and safeguarding stay in",
          body: "No app reads medical records, safeguarding cases or message text. An app never moves money and never changes who can do what.",
        },
        {
          icon: "pulse",
          title: "A guardian's yes first",
          body: "A wearable connects only after a guardian records their consent. Disconnecting deletes the provider's access straight away.",
        },
        {
          icon: "lock",
          title: "Your keys stay hidden",
          body: "A provider's password or key is written once and never shown again. Staff see who set it and when, not the value.",
        },
      ],
    },
    {
      _type: "growCards",
      _key: "works-with",
      anchor: "works-with",
      eyebrow: "Works with, today",
      title: "These connect now",
      columns: 4,
      items: [
        {
          icon: "card",
          title: "Card payments",
          body: "Stripe. Families pay by card, Apple Pay or Google Pay, straight to your academy's Stripe account.",
          chip: "Connects today",
        },
        {
          icon: "comments",
          title: "Text messages",
          body: "Through Academorix's account, or your own Unifonic or Twilio account with your sender name.",
          chip: "Connects today",
        },
        {
          icon: "calendar",
          title: "Calendars",
          body: "Each coach connects Google or Microsoft. Sessions go in, and only busy times come back.",
          chip: "Connects today",
        },
        {
          icon: "pulse",
          title: "Wearables",
          body: "Footbar for football athletes, connected only after a guardian gives a recorded yes.",
          chip: "Connects today",
        },
      ],
      note: "Developer API keys for your own systems work today. The developer workbench, accounting, WhatsApp and Ads arrive with the Apps catalogue.",
      noteIcon: "code",
    },
    {
      _type: "faq",
      _key: "questions",
      anchor: "questions",
      eyebrow: "App questions",
      title: "What academies ask",
      structuredData: true,
      items: [
        {
          q: "What connects today?",
          a: "Card payments through Stripe, text messages through Academorix's account or your own Unifonic or Twilio account, Google and Microsoft calendars for coaches, Footbar wearables for football athletes, and developer API keys for your own systems.",
        },
        {
          q: "When does the Apps catalogue arrive?",
          a: "It is designed and on the way. It brings today's connections into one place and adds accounting, WhatsApp, Ads and the developer workbench.",
        },
        {
          q: "Can an app read medical or safeguarding records?",
          a: "No. No app reads medical records, safeguarding cases or message text. An app never moves money and never changes who can do what.",
        },
        {
          q: "Who can see our provider keys?",
          a: "Nobody. A provider's password or key is written once and never shown again. Staff see who set it and when, not the value.",
        },
      ],
    },
    {
      _type: "cta",
      _key: "cta",
      title: "See it with your own academy",
      body: "We show you the product on a practice academy set up with your sports, then answer your questions.",
      primary: DEMO,
      secondary: SALES,
    },
  ],
};

/* ─── /product/ai (the short tour; /ai is the full page) ────────────────────────────────── */

const AI: PageDoc = {
  _type: "page",
  _id: "page.product-ai",
  slug: "product-ai",
  path: "/product/ai",
  title: "Academorix AI",
  seo: {
    title: "Academorix AI tour",
    description:
      "Answers that show their sources and drafts a person confirms. Records stay stored in the UAE; questions are processed in the United States or the EU.",
  },
  sections: [
    {
      _type: "growHero",
      _key: "hero",
      tone: "night",
      badge: "Academorix AI · Beta · On every plan",
      ai: true,
      title: "AI built for the people who coach kids",
      titleMark: "coach kids",
      body: "Academorix AI reads what your academy already records and turns it into briefs, summaries and suggestions. Every answer is an editable draft, labelled as AI-generated, and a person decides what happens next.",
      ctas: [DEMO, { label: "Start free trial", href: START_TRIAL_HREF }],
      link: { label: "See how it works", href: "/ai" },
      shots: [SHOTS.aiPanel],
    },
    {
      _type: "anchorNav",
      _key: "parts",
      label: "Parts of this tour",
      tone: "night",
      items: [
        { label: "Answers", href: "#answers" },
        { label: "Fixed places", href: "#fixed-places" },
        { label: "Privacy", href: "#privacy" },
        { label: "How it works", href: "#how-it-works" },
        { label: "Protecting children", href: "#protects" },
        { label: "What comes out", href: "#data-out" },
        { label: "Questions", href: "#questions" },
      ],
    },
    {
      _type: "growGroup",
      _key: "in-the-console",
      anchor: "in-the-console",
      eyebrow: "In the console",
      title: "Answers you can check, drafts you confirm",
      rows: [
        {
          anchor: "answers",
          eyebrow: "Answers",
          title: "Every answer shows its sources",
          body: "The answer names the records it read: the roster, each invoice, the registers. Open any of them to check. A table or a chart comes with the words when it helps.",
          checks: [
            "A message it drafts waits as a draft for 24 hours",
            "Nothing is sent or changed until a person confirms",
            "A child whose family said no is left out, and the answer says so",
          ],
          shot: SHOTS.aiAnswer,
          flip: true,
        },
        {
          anchor: "fixed-places",
          eyebrow: "Fixed places",
          title: "In the same place on every page",
          body: "The Assistant has one place on each kind of page: a short brief at the top of a record, a question about the people you selected in a list, an explanation beside a number, a draft beside a message box, and a composer on Home.",
          checks: [
            "It reads only what your role may read",
            "Suggested questions for your role",
            "Credits by plan; running out pauses the Assistant and nothing else",
          ],
          shot: SHOTS.aiComposer,
        },
        {
          anchor: "privacy",
          eyebrow: "Privacy",
          title: "It never sees what it should not",
          body: "Some records never reach the Assistant, for any role. Your academy's records stay stored in the UAE; questions are processed in the United States or the European Union and not stored there.",
          checks: [
            "Message text is never sent",
            "Not used to train AI models",
            "Every use is in the audit log, with counts and never the text",
          ],
          shot: SHOTS.aiPrivacy,
          flip: true,
        },
      ],
    },
    {
      _type: "growCards",
      _key: "how-it-works",
      anchor: "how-it-works",
      tone: "muted",
      eyebrow: "How it works",
      title: "Eight phases, from data in to data out",
      titleMark: "data out",
      lede: "Follow one request through the engine: what it may read, what is removed before anything leaves Academorix, and the checks that run before a draft reaches a person.",
      columns: 4,
      items: [
        {
          step: "1",
          kicker: "Collect the records",
          title: "Start from records your academy already keeps",
          body: "The engine has no data of its own. Every answer starts from what coaches and staff have already entered in Academorix, and only from a short, fixed list of facts for each kind of request.",
          specs: [
            { key: "1.2", text: "A fixed list of facts for each kind of request" },
            { key: "1.3", text: "Safeguarding and medical records are never read" },
            { key: "1.4", text: "Only children whose family allowed AI are included" },
          ],
        },
        {
          step: "2",
          kicker: "Know who's asking",
          title: "Run with the asker's own permissions",
          body: "The engine reads as the person asking, so it can only use records they could already open.",
          specs: [
            { key: "2.2", text: "Only the academy, branches and teams they can see" },
            { key: "2.3", text: "The record on screen, named beside the answer" },
          ],
        },
        {
          step: "3",
          kicker: "Remove contact details",
          title: "Strip contact details and ID numbers",
          body: "Before anything leaves Academorix, email addresses and long numbers (phone, card, ID, IBAN) are replaced with placeholders. Only a count of what was removed is kept.",
          specs: [
            { key: "3.1", text: "Email addresses removed" },
            { key: "3.2", text: "Phone, card and ID numbers removed" },
            { key: "3.3", text: "Bank account numbers (IBANs) removed" },
          ],
        },
        {
          step: "4",
          kicker: "Draft the output",
          title: "Draft something useful",
          body: "What comes out is a draft: a brief, a summary or a suggestion, labelled as AI-generated and open for editing before anyone uses it.",
          specs: [
            { key: "4.1", text: "A brief, a summary or a suggestion, never a verdict" },
            { key: "4.2", text: "Written in English, Arabic or Russian" },
          ],
        },
        {
          step: "5",
          kicker: "Check before it's shown",
          title: "Check it before anyone uses it",
          body: "Each draft is checked for health or safeguarding terms that weren't in the request, for grading or ranking a child, and for the right language. A draft that fails is held back.",
          specs: [
            { key: "5.3", text: "It never ranks or compares children" },
            { key: "5.4", text: "A person approves anything that is saved or sent" },
          ],
        },
        {
          step: "6",
          kicker: "Your academy's controls",
          title: "Your academy decides when it runs",
          body: "An owner or admin decides whether Academorix AI runs in the academy, and can set a monthly allowance.",
          specs: [
            { key: "6.1", text: "An owner or admin can switch it off at any time" },
            { key: "6.3", text: "Up to 20 requests a minute per person" },
          ],
        },
        {
          step: "7",
          kicker: "Safety and privacy",
          title: "Safety and privacy, all the way through",
          body: "These hold in every phase and on every plan. An academy can switch AI off at any time, and everything else keeps working.",
          specs: [
            {
              key: "7.2",
              text: "Stored in the UAE; processed in the United States, or the EU (Sweden) if Academorix switches to it",
            },
            { key: "7.3", text: "Not used to train AI models" },
          ],
        },
        {
          step: "8",
          kicker: "FAQs",
          title: "Questions, answered",
          body: "What owners, coaches and families ask us most about Academorix AI.",
          link: { label: "Read the questions", href: "#questions" },
        },
      ],
      link: { label: "The whole engine on the Academorix AI page", href: "/ai" },
    },
    {
      _type: "featureGrid",
      _key: "protects",
      anchor: "protects",
      tone: "night",
      eyebrow: "How it protects children",
      title: "A yes for each child, and never for under-18 athletes",
      columns: 3,
      items: [
        {
          icon: "person",
          title: "Consent per child",
          body: "A child's data reaches Academorix AI only with a current yes in the Consent Centre, from a guardian, or from the athlete at 18. No decision means no.",
        },
        {
          icon: "lock",
          title: "Not for athletes under 18",
          body: "An athlete under 18 who opens the Assistant is told it is not available to them. Coaches and guardians may still use it, with the family's yes.",
        },
        {
          icon: "shield",
          title: "Never a verdict on a child",
          body: "It never selects, rates or ranks a child on its own. It suggests, and a coach decides.",
        },
      ],
    },
    {
      _type: "growCards",
      _key: "data-out",
      anchor: "data-out",
      eyebrow: "Data out",
      title: "What comes out the other end",
      titleMark: "other end",
      lede: "Six kinds of output, each an editable draft, labelled as AI-generated, that a person checks.",
      items: [
        {
          icon: "calendar",
          tag: "Coaches",
          title: "Coach brief",
          body: "Before the day's sessions: what's on, where, which replies are still pending and one thing to plan for this week.",
        },
        {
          icon: "file",
          tag: "Coaches",
          title: "Player summary and session notes",
          body: "An at-a-glance summary of a player, and session notes drafted from the register for the coach to finish.",
        },
        {
          icon: "chartLine",
          tag: "Coaches",
          title: "Assessment suggestions",
          body: "Updated ratings suggested from a coach's observation and checked against the sport's attributes. The coach applies them, or doesn't.",
        },
        {
          icon: "flag",
          tag: "Athletes",
          title: "Athlete progress and drills",
          body: "For athletes aged 18 and over: an encouraging progress note, and three simple drills aimed at what they're working on.",
        },
        {
          icon: "mail",
          tag: "Families",
          title: "Family weekly summary",
          body: "One short summary per child: attendance so far and the week's sessions, in the family's language.",
        },
        {
          icon: "sparkles",
          tag: "Everyone",
          title: "Ask the assistant",
          body: "A question about the record on screen, answered from that record, or a pointer to where in the app to look.",
        },
      ],
      note: "Academorix AI is in beta. Every output is a draft labelled as AI-generated. Data is stored in the UAE; requests are processed by Anthropic's Claude API in the United States, or by Amazon Bedrock in the EU (Sweden) if Academorix switches to it.",
    },
    {
      _type: "faq",
      _key: "questions",
      anchor: "questions",
      tone: "muted",
      eyebrow: "FAQs",
      title: "Questions, answered",
      lede: "What owners, coaches and families ask us most about Academorix AI.",
      structuredData: true,
      items: [
        {
          q: "Is Academorix AI available now?",
          a: "Yes, as a beta, on every plan. It is in the console and the apps today, and we are still improving it. An owner or admin can switch it off in the academy's settings.",
        },
        {
          q: "Will it make decisions about my athletes?",
          a: "No. It never selects, rates or grades a child on its own. It drafts and suggests, says which screen it was asked about, and a coach or owner decides.",
        },
        {
          q: "What data does it read?",
          a: "Only what your academy already records in Academorix, and only a fixed list of facts for each kind of request: sessions, attendance, assessments and, for billing questions, session balances and invoices. Whatever you type is sent too. Message text is never sent. It never reads safeguarding or medical records.",
        },
        {
          q: "Who can see what it produces?",
          a: "Only the person who asked. The engine uses the same permissions as the rest of Academorix, so a coach's brief covers their own teams.",
        },
        {
          q: "Is our data used to train AI models?",
          a: "No. Your data is stored in the UAE. Requests are processed outside the UAE by Anthropic's Claude API in the United States, or by Amazon Bedrock in the EU (Sweden) if Academorix switches to it. Email addresses and ID numbers are removed before they are sent, a child's data is included only with their family's AI consent, and nothing is used to train AI models.",
        },
        {
          q: "Which languages does it write in?",
          a: "English, Arabic and Russian. Each person gets their drafts in the language they use Academorix in.",
        },
        {
          q: "Can my academy switch it off?",
          a: "Yes. An owner or admin can turn it off at any time, and every other part of Academorix keeps working as before.",
        },
        {
          q: "Which plans include it?",
          a: AI_PLAN_CREDITS_ANSWER,
        },
      ],
    },
    {
      _type: "cta",
      _key: "cta",
      title: "See it with your own academy",
      body: "We show you the Assistant on a practice academy set up with your sports, then answer your questions.",
      primary: DEMO,
      secondary: SALES,
    },
  ],
};

export const DOCS: AnyDoc[] = [FAMILIES, MARKETING, WEBSITES, APPS, AI];
