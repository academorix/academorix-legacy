/**
 * `/features` and `/demo` as page-builder documents (they were hand-built pages until
 * 2026-09-28). The feature tour is grouped the way academies run their week.
 */
import { DEMO_HREF } from "../../site";
import type { FeatureGridSection, PageDoc } from "../schema";

type Group = Pick<FeatureGridSection, "anchor" | "eyebrow" | "title" | "lede" | "items">;

const GROUPS: Group[] = [
  {
    anchor: "schedule",
    eyebrow: "Schedule",
    title: "Plan the week once",
    lede: "Training, fixtures, private sessions and trials in one calendar, in each sport's own words.",
    items: [
      {
        title: "Events, invitations and RSVP",
        body: "Invite a whole team or single athletes. Families confirm or decline with a note; cancel-with-reason frees the place and tells the coach.",
        icon: "calendar",
      },
      {
        title: "Reminders that don't nag",
        body: "Automatic reminders before each session, and a manual chase that's throttled to once every 24 hours.",
        icon: "bell",
      },
      {
        title: "Venues without double-booking",
        body: "Pitches, courts, pools and lanes per branch, with conflict checks and blackout windows. Switch it on only if you manage your own venues.",
        icon: "layers",
      },
    ],
  },
  {
    anchor: "attendance",
    eyebrow: "Attendance",
    title: "Who showed up — on the record",
    lede: "Captured where the session happens, reviewed by the right person, and kept exactly as it was.",
    items: [
      {
        title: "Offline-first register",
        body: "Take the register with no signal. It's pre-filled from RSVPs and syncs when you're back online.",
        icon: "check",
      },
      {
        title: "NFC wristbands and QR passes",
        body: "Tap in at the gate or kiosk. Repeat taps are ignored; a lost band is revoked and replaced without losing history.",
        icon: "qr",
      },
      {
        title: "Review and alerts",
        body: "Draft, submitted, confirmed. Assistant coaches can take it; the head coach confirms. Guardians hear about repeated absences.",
        icon: "bell",
      },
    ],
  },
  {
    anchor: "development",
    eyebrow: "Development",
    title: "Progress people can see",
    lede: "Every sport measures progress differently. Academorix lets each one do it its own way.",
    items: [
      {
        title: "Sport-specific progress cards",
        body: "Rating cards, time trials and belt gradings, built from each sport's attribute set and shared with the athlete and family.",
        icon: "chart",
      },
      {
        title: "Timed and tested",
        body: "Record swim times and test results against the right units — lower-is-better where it should be.",
        icon: "stopwatch",
      },
      {
        title: "Awards and levels",
        body: "Mark gradings, levels and certificates from the record, so praise follows the work that was actually done.",
        icon: "medal",
      },
    ],
  },
  {
    anchor: "safeguarding",
    eyebrow: "Safeguarding",
    title: "Built for children's data",
    lede: "Youth sport needs more care than a spreadsheet can give. Access follows the role, not the login.",
    items: [
      {
        title: "Medical and clearance",
        body: "Medical notes and clearances live in their own store, visible only to the athlete's coaches and guardians.",
        icon: "heartPulse",
      },
      {
        title: "Staff compliance",
        body: "Track staff checks and certifications before a coach is assigned to a squad.",
        icon: "shield",
      },
      {
        title: "Four-layer access",
        body: "Academy, branch, team and person. Every screen and every request is checked on the server — hiding a button is never the only guard.",
        icon: "personsLock",
      },
    ],
  },
  {
    anchor: "money",
    eyebrow: "Payments",
    title: "Fees without the chasing",
    lede: "Memberships, invoices and payments in one ledger, exact to the minor unit.",
    items: [
      {
        title: "Recurring memberships",
        body: "Monthly, termly or annual plans. Families can pause, resume or cancel at period end; you see arrears at a glance.",
        icon: "receipt",
      },
      {
        title: "Card payments with Stripe",
        body: "Pay by card, Apple Pay or Google Pay. Receipts and VAT lines are generated for every invoice.",
        icon: "card",
      },
      {
        title: "One payer, many guardians",
        body: "Each membership names the guardian who pays. The others follow along read-only — no double payments, no awkward calls.",
        icon: "personsLock",
      },
    ],
  },
  {
    anchor: "operate",
    eyebrow: "Operate",
    title: "Run every branch from one place",
    lede: "One academy, many branches, divisions and programmes — in English and Arabic.",
    items: [
      {
        title: "Branches, divisions and teams",
        body: "Model your academy as it really is. Grants follow the tree, so a coach who works at two branches sees both.",
        icon: "branches",
      },
      {
        title: "Announcements and messages",
        body: "Pin an announcement to a team, a branch or the whole academy. Families see it in the app.",
        icon: "megaphone",
      },
      {
        title: "Arabic and right-to-left",
        body: "Arabic is written first-hand, not translated, and the whole interface mirrors for right-to-left reading.",
        icon: "globe",
      },
    ],
  },
];

const FEATURES: PageDoc = {
  _type: "page",
  _id: "page.features",
  slug: "features",
  path: "/features",
  title: "Features",
  seo: {
    title: "Features",
    description:
      "Scheduling and RSVP, offline attendance with NFC check-in, sport-specific progress cards, memberships and Stripe payments, safeguarding and medical records, multi-branch access and Arabic.",
  },
  sections: [
    {
      _type: "hero",
      _key: "hero",
      anchor: "features",
      eyebrow: "Features",
      title: "From the first reminder to the last receipt",
      body: "Academorix runs the academy week end to end — sessions, attendance, progress, safeguarding and fees — for every sport, every branch and everyone involved.",
      tone: "night",
      visual: "none",
      ctas: [
        { label: "Book a demo", href: DEMO_HREF, variant: "primary" },
        { label: "See pricing", href: "/pricing", variant: "tertiary" },
      ],
    },
    {
      _type: "anchorNav",
      _key: "areas",
      label: "Feature areas",
      tone: "night",
      items: [
        ...GROUPS.map((g) => ({ label: g.eyebrow ?? "", href: `#${g.anchor}` })),
        { label: "Every sport", href: "#every-sport" },
      ],
    },
    ...GROUPS.map(
      (g, i): FeatureGridSection => ({
        _type: "featureGrid",
        _key: g.anchor ?? `group-${i}`,
        ...g,
        columns: 3,
        tone: i % 2 === 1 ? "muted" : "default",
      }),
    ),
    {
      _type: "sportGrid",
      _key: "every-sport",
      anchor: "every-sport",
      eyebrow: "Every sport",
      title: "One platform, every sport",
      lede: "Terminology, scoring and progress come from each sport's profile in the registry. Add a sport we haven't coded yet and it runs on the universal profile from day one.",
      tone: GROUPS.length % 2 === 1 ? "muted" : "default",
    },
    {
      _type: "cta",
      _key: "cta",
      title: "Bring your whole academy with you",
      body: "See Academorix with your own sports, branches and squads in a 30-minute demo.",
      primary: { label: "Book a demo", href: DEMO_HREF, variant: "primary" },
      secondary: { label: "See pricing", href: "/pricing" },
    },
  ],
};

const DEMO: PageDoc = {
  _type: "page",
  _id: "page.demo",
  slug: "demo",
  path: "/demo",
  title: "Book a demo",
  seo: {
    title: "Book a demo",
    description: "See Academorix with your own sports, branches and squads in a 30-minute demo with our team.",
  },
  sections: [
    {
      _type: "demoBooking",
      _key: "booking",
      eyebrow: "Book a demo",
      title: "See it with your academy",
      body: "Tell us a little about your academy and we'll set up a walkthrough with your own sports and structure.",
      expectTitle: "What to expect",
      expect: [
        "A 30-minute video call at a time that suits you",
        "Your sports, branches and squads — not a generic tour",
        "The coach, family and athlete app, and the owner console",
        "A price sized to your academy",
      ],
    },
  ],
};

export const PRODUCT_PAGES: PageDoc[] = [FEATURES, DEMO];
