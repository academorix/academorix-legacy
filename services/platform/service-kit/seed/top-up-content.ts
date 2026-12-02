/*
 * The invented content of the demo top-up (./top-up.ts): plain data, no Encore, so a test can check
 * it. Everyone named here is a person of the demo world (./demo-accounts.ts, ./demo-world.ts; fictional,
 * addresses at `elite.academy`, phone numbers +971 4 555 01xx). No child is named: posts speak of squads,
 * and nobody's photo is used (a post needs no photo, so no photo-consent gate is touched).
 */

/** The person who acts for each demo academy when no one more specific does (its owner). */
export const TOP_UP_OWNERS: Readonly<Record<string, string>> = {
  elite: "reem@elite.academy",
  ace: "reem@elite.academy",
  dunes: "mariam@dunes-swim.example",
};

// --- community -------------------------------------------------------------------------------------

/** Where a person acts: the academy root, one branch, or one team (names as the demo world has them). */
export type TopUpScope =
  | { kind: "root" }
  | { kind: "branch"; name: string }
  | { kind: "team"; name: string };

export interface TopUpCastMember {
  email: string;
  /** The role the server-built caller holds (`ctx.as`); what the demo person holds in Elite. */
  role: "owner" | "admin" | "branch_manager" | "head_coach" | "coach" | "guardian" | "athlete";
  scope: TopUpScope;
  /** Staff post; guardians and athletes comment and react (the academy's own switches stay as they are). */
  kind: "staff" | "family";
}

export type TopUpCastKey =
  | "owner"
  | "admin"
  | "branch"
  | "u10Head"
  | "u12Coach"
  | "swimHead"
  | "sara"
  | "khalid"
  | "maya";

const DOWNTOWN = "Downtown Sports Park";

export const COMMUNITY_CAST: Readonly<Record<TopUpCastKey, TopUpCastMember>> = {
  owner: { email: "reem@elite.academy", role: "owner", scope: { kind: "root" }, kind: "staff" },
  admin: { email: "farah@elite.academy", role: "admin", scope: { kind: "root" }, kind: "staff" },
  branch: {
    email: "huda@elite.academy",
    role: "branch_manager",
    scope: { kind: "branch", name: DOWNTOWN },
    kind: "staff",
  },
  u10Head: {
    email: "omar@elite.academy",
    role: "head_coach",
    scope: { kind: "team", name: "U10 Boys" },
    kind: "staff",
  },
  u12Coach: {
    email: "daniel@elite.academy",
    role: "coach",
    scope: { kind: "team", name: "U12 Girls" },
    kind: "staff",
  },
  swimHead: {
    email: "lina@elite.academy",
    role: "head_coach",
    scope: { kind: "team", name: "Advanced Swim Squad" },
    kind: "staff",
  },
  sara: { email: "sara@elite.academy", role: "guardian", scope: { kind: "root" }, kind: "family" },
  khalid: {
    email: "khalid@elite.academy",
    role: "guardian",
    scope: { kind: "root" },
    kind: "family",
  },
  maya: { email: "maya@elite.academy", role: "athlete", scope: { kind: "root" }, kind: "family" },
};

export interface TopUpReply {
  by: TopUpCastKey;
  body: string;
}

export interface TopUpComment {
  by: TopUpCastKey;
  body: string;
  replies?: TopUpReply[];
}

export interface TopUpPost {
  /** Stable name of the item (never shown). */
  key: string;
  author: TopUpCastKey;
  audience: TopUpScope;
  body: string;
  comments?: TopUpComment[];
  reactions?: { by: TopUpCastKey; emoji: string }[];
}

/** The moderation contact an academy names before its community opens (settings key `community.moderationContact`). */
export const COMMUNITY_MODERATION_CONTACT = "safeguarding@elite.academy";

/**
 * The comment that a moderator finds waiting: it carries a phone number (the demo's reserved
 * +971 4 555 0100), so the contact-details rule holds it for review. Not approved here.
 */
export const HELD_COMMENT_BODY =
  "Could someone call me about the Saturday bus on +971 4 555 0100? Thank you.";

export const COMMUNITY_POSTS: readonly TopUpPost[] = [
  {
    key: "welcome",
    author: "owner",
    audience: { kind: "root" },
    body: "Welcome to the Elite Sports Academy community. This is where coaches and families share schedules, reminders and good news. Please keep it kind, and speak to the front desk for anything private or urgent.",
    comments: [
      { by: "sara", body: "Lovely to have everything in one place, thank you!" },
      { by: "maya", body: "Great idea. Looking forward to the updates." },
    ],
    reactions: [
      { by: "sara", emoji: "👏" },
      { by: "khalid", emoji: "❤️" },
      { by: "maya", emoji: "🔥" },
    ],
  },
  {
    key: "front-desk-hours",
    author: "admin",
    audience: { kind: "root" },
    body: "The front desk is open every weekday from 8 am to 7 pm. New training kit is available at Downtown Sports Park reception. Bring your child's name and squad when you collect it.",
    reactions: [{ by: "khalid", emoji: "👍" }],
  },
  {
    key: "safeguarding-reminder",
    author: "owner",
    audience: { kind: "root" },
    body: "A reminder from the academy's safeguarding lead: only the people named on your child's pickup list can collect them. You can update your list in the app at any time, and the front desk will ask for the one-time code.",
    comments: [
      {
        by: "khalid",
        body: "Thank you for the reminder. We updated our pickup list this week.",
        replies: [
          { by: "owner", body: "Thank you. That is exactly what we hoped families would do." },
        ],
      },
    ],
    reactions: [
      { by: "sara", emoji: "💯" },
      { by: "khalid", emoji: "🙌" },
    ],
  },
  {
    key: "pitch-two-closure",
    author: "branch",
    audience: { kind: "branch", name: DOWNTOWN },
    body: "Pitch 2 is closed for resurfacing on Sunday morning. Football training moves to Pitch 1 for every squad. Please use the Gate 2 car park, which is nearest to Pitch 1.",
    comments: [
      {
        by: "sara",
        body: "Thanks for the notice. Will Saturday's friendly still be on Pitch 1?",
        replies: [{ by: "branch", body: "Yes, Saturday's friendly stays on Pitch 1 as planned." }],
      },
    ],
    reactions: [{ by: "sara", emoji: "👍" }],
  },
  {
    key: "u10-friendly",
    author: "u10Head",
    audience: { kind: "team", name: "U10 Boys" },
    body: "Saturday friendly against Harbour Juniors: meet at Pitch 1 at 8:15 for a 9:00 kick-off. Bring shin pads, a water bottle and your green training top. Thank you to every parent who stays to cheer.",
    comments: [
      {
        by: "sara",
        body: "We will be there. Is the main gate car park open early?",
        replies: [{ by: "u10Head", body: "Yes, the main gate car park opens at 7:45." }],
      },
    ],
    reactions: [
      { by: "sara", emoji: "💪" },
      { by: "owner", emoji: "👏" },
    ],
  },
  {
    key: "u10-training",
    author: "u10Head",
    audience: { kind: "team", name: "U10 Boys" },
    body: "Great energy in this week's training. We worked on passing in tight spaces and the squad were brilliant. Next week we add small-sided games, so please send them with a full water bottle.",
    reactions: [
      { by: "sara", emoji: "🔥" },
      { by: "owner", emoji: "👏" },
    ],
  },
  {
    key: "u12-training-days",
    author: "u12Coach",
    audience: { kind: "team", name: "U12 Girls" },
    body: "Reminder: U12 Girls train on Pitch 2 on Tuesday and Thursday this week. Please arrive ten minutes early for the warm-up and bring a spare pair of socks.",
    reactions: [{ by: "owner", emoji: "👍" }],
  },
  {
    key: "swim-session",
    author: "swimHead",
    audience: { kind: "team", name: "Advanced Swim Squad" },
    body: "Advanced Swim Squad: the pool at Marina Aquatics Centre opens at 5:30 pm for our session. Bring a swim cap, goggles and a towel for poolside. Parents are welcome in the viewing gallery.",
    comments: [
      { by: "sara", body: "She is looking forward to it, thank you coach!" },
      { by: "khalid", body: HELD_COMMENT_BODY },
    ],
    reactions: [
      { by: "sara", emoji: "🔥" },
      { by: "khalid", emoji: "👏" },
    ],
  },
];

/** The nodes each person follows, so their feed opens on what they care about. */
export const COMMUNITY_FOLLOWS: Readonly<Partial<Record<TopUpCastKey, TopUpScope[]>>> = {
  sara: [
    { kind: "root" },
    { kind: "team", name: "U10 Boys" },
    { kind: "team", name: "Advanced Swim Squad" },
  ],
  khalid: [{ kind: "root" }, { kind: "team", name: "Advanced Swim Squad" }],
  maya: [{ kind: "root" }, { kind: "team", name: "Junior Tennis Group" }],
};

/** Every body the top-up writes: how a rerun tells its own rows from anyone else's. */
export const COMMUNITY_OWN_BODIES: ReadonlySet<string> = new Set(
  COMMUNITY_POSTS.map((p) => p.body),
);

// --- the website (Academorix's own site, Ops > Website) ---------------------------------------------

export interface TopUpPromotion {
  /** A fixed UUIDv7-shaped id (like migration 2's), so a rerun finds its own row. */
  id: string;
  key: string;
  name: string;
  kind: "announcement_bar" | "pricing_callout" | "page_banner";
  state: "approved" | "submitted" | "ended";
  copy: {
    en: { tag: string; text: string; linkLabel: string; dismissLabel: string; ariaLabel: string };
  };
  linkHref: string;
  targets: {
    mode: "all" | "groups" | "paths";
    groups: string[];
    paths: string[];
    excludePaths: string[];
  };
  /** Days from the day of the run (negative = past). */
  startsInDays: number;
  endsInDays: number | null;
  priority: number;
}

export const WEBSITE_PROMOTIONS: readonly TopUpPromotion[] = [
  {
    id: "0192f0a0-0000-7000-8000-0000000000d1",
    key: "demo_safeguarding_callout",
    name: "Demo: safeguarding on every plan (pricing page)",
    kind: "pricing_callout",
    state: "approved",
    copy: {
      en: {
        tag: "Included",
        text: "Every plan includes safeguarding: consent records, pickup lists and a safeguarding lead inbox.",
        linkLabel: "See guardian safety",
        dismissLabel: "Dismiss the safeguarding note",
        ariaLabel: "Included on every plan",
      },
    },
    linkHref: "/safety",
    targets: { mode: "paths", groups: [], paths: ["/pricing"], excludePaths: [] },
    startsInDays: -14,
    endsInDays: null,
    priority: 100,
  },
  {
    id: "0192f0a0-0000-7000-8000-0000000000d2",
    key: "demo_guides_banner",
    name: "Demo: guides for academy owners (resources pages)",
    kind: "page_banner",
    state: "approved",
    copy: {
      en: {
        tag: "Guides",
        text: "Guides for academy owners: one place for athletes, schedules, attendance and fees.",
        linkLabel: "Read the guides",
        dismissLabel: "Dismiss the guides banner",
        ariaLabel: "Guides for academy owners",
      },
    },
    linkHref: "/resources",
    targets: { mode: "groups", groups: ["/resources"], paths: [], excludePaths: [] },
    startsInDays: -3,
    endsInDays: 60,
    priority: 90,
  },
  {
    id: "0192f0a0-0000-7000-8000-0000000000d3",
    key: "demo_sports_banner",
    name: "Demo: new sport pages (waiting for a second operator)",
    kind: "page_banner",
    state: "submitted",
    copy: {
      en: {
        tag: "New",
        text: "New this season: sport pages for football, swimming and tennis academies.",
        linkLabel: "See the sports",
        dismissLabel: "Dismiss the sports banner",
        ariaLabel: "New sport pages",
      },
    },
    linkHref: "/sports/football",
    targets: { mode: "groups", groups: ["/sports"], paths: [], excludePaths: [] },
    startsInDays: 7,
    endsInDays: 21,
    priority: 80,
  },
  {
    id: "0192f0a0-0000-7000-8000-0000000000d4",
    key: "demo_support_hours_bar",
    name: "Demo: support hours notice (ended)",
    kind: "announcement_bar",
    state: "ended",
    copy: {
      en: {
        tag: "Support",
        text: "Support hours change this month: we answer from 10:00 to 16:00 Gulf time.",
        linkLabel: "Contact support",
        dismissLabel: "Dismiss the support hours notice",
        ariaLabel: "Announcement",
      },
    },
    linkHref: "/contact",
    targets: { mode: "all", groups: [], paths: [], excludePaths: [] },
    startsInDays: -120,
    endsInDays: -90,
    priority: 50,
  },
];
