/**
 * Documents of the "safety" area in the 2026-11 redesign (part of the local snapshot, the seed of
 * the Sanity dataset). A document here with the same type and slug as an earlier one replaces it.
 *
 * `/safety` (boards LandSafetyPageP1 to P4, canvas v43): the guardian safety page. It replaces the
 * earlier `page.safety` of `docs/safety.ts`. Its sections follow the boards: the night hero with the
 * pickup code, safe pickup, the access log, consent, verified coaches, the ratio guard, the medical
 * card, incidents, safeguarding, messages, emergency broadcast, graduated autonomy, data protection,
 * questions, the previous / next cards and the closing band. The product bar (drawn by the shell)
 * links to the anchors pickup, medical, incidents, safeguarding and access-log; the earlier "On this
 * page" strip is gone.
 *
 * Hosting (DPA v1.0 §8, ACA-2108): personal data is hosted on Google Cloud in Doha, Qatar, with a
 * planned move to AWS in the UAE; AI processing in the United States or the European Union is the
 * one exception, and it is not used to train models.
 *
 * Children appear by first name only; staff are the sample cast.
 */

import { DEMO_HREF, START_TRIAL_HREF } from "../../../site";
import type { AnyDoc, PageDoc, ProductShot } from "../../schema";
import { TRIAL_DAYS_TOKEN } from "../../../prices/plan-tokens";

/* ---------------------------------------------------------------------------------- shots */

/**
 * Screens captured from the boards (`scripts/land-shot.mjs`, canvas v43): light on light, a part
 * of a screen cut by its frame. The hero's phone and the roll-call (on the dark band) are dark.
 */
const SHOTS = {
  pickupCode: {
    frame: "phone",
    theme: "dark",
    crop: 0.69,
    src: "/shots/safety/pickup-code.webp",
    width: 1056,
    height: 2283,
    alt: "The family app shows a one-time pickup code for the person collecting, with the time it expires.",
    caption: "Families send a one-time code to whoever collects. It works once.",
  },
  pickupCodeLift: {
    frame: "stage",
    theme: "dark",
    src: "/shots/safety/pickup-code-lift.webp",
    width: 876,
    height: 405,
    alt: "The pickup code for Rashid Al Hammadi: 7 3 1 5 9 4, valid for 3 hours 12 minutes",
  },
  pickupDesk: {
    frame: "browser",
    theme: "light",
    tray: true,
    src: "/shots/safety/pickup-desk.webp",
    width: 1323,
    height: 1983,
    alt: "The pickup check at the desk: a six-digit one-time code, the named collector on the family's list, and a button to release the child.",
    caption: "A code works once, for one named person, until a set time.",
  },
  whoViewed: {
    frame: "phone",
    theme: "light",
    crop: 0.72,
    src: "/shots/safety/who-viewed.webp",
    width: 1056,
    height: 2283,
    alt: "The family app's Who viewed page: staff who opened the child's medical card, photos or an incident report, with the reason for each view",
    caption: "Families read the same log the academy keeps.",
  },
  whoViewedLift: {
    frame: "stage",
    theme: "light",
    src: "/shots/safety/who-viewed-lift.webp",
    width: 879,
    height: 246,
    alt: "Dr Leila Farouk viewed the medical card today at 16:12, reason: pre-session check",
  },
  consents: {
    frame: "browser",
    theme: "light",
    tray: true,
    flush: ["r", "b"],
    src: "/shots/safety/consents.webp",
    width: 1600,
    height: 575,
    alt: "The consents page in the console: for four athletes, whether photos, video, medical sharing, marketing and Academorix AI are granted, withdrawn or not given.",
    caption: "Consent is a switch per purpose, opt-in, with its history.",
  },
  credentials: {
    frame: "browser",
    theme: "light",
    tray: true,
    src: "/shots/safety/credentials.webp",
    width: 1600,
    height: 970,
    alt: "Staff credentials in the console: Omar Haddad is a verified coach with first aid expiring on 2 December; Sara Nasser can't be assigned because her first aid expired on 9 November.",
    caption: "An expired check blocks the coach before the session, not after.",
  },
  credentialsPhone: {
    frame: "browser",
    theme: "light",
    tray: true,
    src: "/shots/safety/credentials-phone.webp",
    width: 1260,
    height: 1365,
    alt: "Staff credentials in the console: Omar Haddad is a verified coach with first aid expiring on 2 December; Sara Nasser can't be assigned because her first aid expired on 9 November.",
  },
  medicalLocked: {
    frame: "phone",
    theme: "light",
    crop: 0.72,
    src: "/shots/safety/medical-locked.webp",
    width: 1056,
    height: 2280,
    alt: "A coach's phone outside the session window: the medical card is locked and opens 30 minutes before the session",
    caption: "Locked until 30 minutes before the coach's session.",
  },
  medicalLockedLift: {
    frame: "stage",
    theme: "light",
    src: "/shots/safety/medical-locked-lift.webp",
    width: 843,
    height: 267,
    alt: "The medical card opens at 16:00 today",
  },
  safeguarding: {
    frame: "browser",
    theme: "light",
    tray: true,
    src: "/shots/safety/safeguarding.webp",
    width: 1600,
    height: 1254,
    alt: "The safeguarding case log as the owner sees it: restricted, with the safeguarding lead rota named and a button to raise a concern. No case is shown.",
    caption: "Owners and admins see who to call, never a case.",
  },
  messages: {
    frame: "phone",
    theme: "light",
    crop: 0.72,
    src: "/shots/safety/messages.webp",
    width: 1056,
    height: 2280,
    alt: "A staff thread with an athlete under 18: the guardian is copied and a notice says so",
    caption: "A guardian is copied on every staff thread with a child.",
  },
  messagesLift: {
    frame: "stage",
    theme: "light",
    src: "/shots/safety/messages-lift.webp",
    width: 879,
    height: 309,
    alt: "Fatima Al Zaabi is copied on this thread",
  },
  rollCall: {
    frame: "browser",
    theme: "dark",
    tray: true,
    src: "/shots/safety/roll-call.webp",
    width: 1600,
    height: 771,
    alt: "The emergency roll-call: 47 of 54 people have acknowledged, one guardian needs help, and each session lists who is safe and who is still waiting.",
    caption: "Every family answers; the roll-call fills in as they do.",
  },
  rollCallPhone: {
    frame: "browser",
    theme: "dark",
    tray: true,
    src: "/shots/safety/roll-call-phone.webp",
    width: 1140,
    height: 2394,
    alt: "The emergency roll-call: 47 of 54 people have acknowledged, one guardian needs help, and each session lists who is safe and who is still waiting.",
  },
} satisfies Record<string, ProductShot>;

/* ----------------------------------------------------------------------------------- page */

const SAFETY: PageDoc = {
  _type: "page",
  _id: "page.safety",
  slug: "safety",
  path: "/safety",
  title: "Guardian safety",
  seo: {
    title: "Guardian safety: the safest place your child trains",
    description:
      "Pickup by one-time code, photo consent checked before sharing, verified coaches, ratio guard and an access log families read. Personal data is hosted in Doha, Qatar.",
  },
  sections: [
    {
      _type: "safetyHero",
      _key: "hero",
      eyebrow: "Guardian safety",
      badge: "Built in, not bolted on",
      title: "The safest place your child trains",
      titleMark: "safest",
      body: "From the gate to the car door, you see every step. Pickup needs a code, photos need consent, and every look at your child's data is logged where you can read it.",
      ctas: [
        { label: "Visit the trust centre", href: "/trust", variant: "secondary" },
        { label: "See how pickup works", href: "#pickup", variant: "tertiary" },
      ],
      note: "In every plan. Child safety is never counted against an allowance or locked.",
      shot: SHOTS.pickupCode,
      lift: SHOTS.pickupCodeLift,
      liftWidth: 292,
      stepsLabel: "One session, as a guardian follows it",
      steps: [
        { time: "15:24", label: "Arrived", detail: "Signed in at reception" },
        { time: "15:27", label: "Checked in", detail: "Marked present by the coach" },
        { time: "15:30", label: "Session running", detail: "90 minutes, ratio met" },
        { time: "17:00", label: "Ended", detail: "Waiting for a named collector" },
        {
          time: "17:04",
          label: "Picked up",
          detail: "One-time code checked at the desk, and every guardian told",
        },
      ],
      caption: "Illustrative example: the times are made up.",
    },
    {
      _type: "safetyRow",
      _key: "safe-pickup",
      anchor: "pickup",
      eyebrow: "Safe pickup",
      title: "Only the people you named take them home",
      titleMark: "named",
      lede: "Guardians keep a pickup list. At the end of the session the desk or the coach checks a one-time code, and anyone who isn't on the list is stopped before the gate.",
      shot: SHOTS.pickupDesk,
      shotWidth: 462,
      points: [
        {
          icon: "persons",
          title: "A pickup list per child",
          body: "Guardians add, time-limit or remove people from the app. Each person carries a picture the coach checks at release.",
        },
        {
          icon: "qr",
          title: "One-time code",
          body: "A code works once, for one named person, until a set time. A screenshot from last week gets nobody through.",
        },
        {
          icon: "warning",
          title: "Unknown pickup is stopped",
          body: "The child isn't released, the guardians are told, and the academy's pickup lead is alerted at once.",
        },
      ],
    },
    {
      _type: "safetyRow",
      _key: "access-log",
      anchor: "access-log",
      tone: "muted",
      flip: true,
      eyebrow: "Who viewed my child's data",
      title: "Every look is logged, and you can read the log",
      titleMark: "you",
      lede: "Guardians see each time staff open their child's medical card, photos or incident reports: who, in which role, what they opened, when, and the reason recorded.",
      shot: SHOTS.whoViewed,
      lift: SHOTS.whoViewedLift,
      liftWidth: 292,
      points: [
        {
          icon: "eye",
          title: "Straight from the audit log",
          body: "The same record the academy's admins see. Nothing is summarised away.",
        },
        {
          icon: "lock",
          title: "Role-shaped access",
          body: "Finance sees billing, not medical notes. Coaches see their own athletes, not the whole academy.",
        },
        {
          icon: "sparkles",
          title: "AI drafts are listed too",
          body: "If Academorix AI drafted something from your child's records, that use appears here as well.",
        },
      ],
    },
    {
      _type: "safetyRow",
      _key: "photo-consent",
      anchor: "consent",
      eyebrow: "Consent centre",
      title: "No consent, no photo shared",
      titleMark: "No",
      lede: "Photos, video, medical sharing, marketing and Academorix AI are separate switches, each with its history. No answer means no.",
      shot: SHOTS.consents,
      shotWidth: 708,
      points: [
        {
          icon: "eyeOff",
          title: "Checked before anything is shared",
          body: "A child's photo or player card can't be shared without photo consent. Staff can't override a guardian's no.",
        },
        {
          icon: "clock",
          title: "Every change has a date and a name",
          body: "Withdraw consent and the history shows when, and by whom. Anything new respects it from that moment.",
        },
      ],
    },
    {
      _type: "safetyRow",
      _key: "verified-coaches",
      anchor: "coaches",
      tone: "muted",
      flip: true,
      eyebrow: "Verified coaches",
      title: "Lapsed checks mean no sessions",
      titleMark: "no",
      lede: "Background checks, coaching licences and first aid are tracked with their expiry dates. A coach is verified while all three are valid, and can't be assigned once one lapses.",
      shot: SHOTS.credentials,
      phoneShot: SHOTS.credentialsPhone,
      shotWidth: 708,
      points: [
        {
          icon: "bell",
          title: "Reminders before expiry",
          body: "The coach and the admin see what expires within 30 days, so nobody finds out at the pool edge.",
        },
        {
          icon: "lock",
          title: "Only the last four digits",
          body: "The academy keeps the last four characters of a certificate number, never the whole of it.",
        },
      ],
    },
    {
      _type: "ratioGuard",
      _key: "ratio-guard",
      anchor: "ratio",
      eyebrow: "Ratio guard",
      title: "Short-staffed sessions don't start",
      titleMark: "don't",
      lede: "Set a staff-to-athlete ratio for each age group. If a session falls below it, the coach is warned, the admin is told, and the session can't start until another coach is added.",
      rulesLabel: "Example rules",
      rulesNote: "Each academy sets its own",
      rules: [
        { group: "Under 8", ratio: "1:8" },
        { group: "8 to 11", ratio: "1:12" },
        { group: "12 to 15", ratio: "1:16" },
        { group: "Swimming, all ages", ratio: "1:6" },
      ],
      session: {
        name: "U8 football",
        time: "Today · 16:00",
        athletes: 18,
        coaches: 2,
        required: 3,
      },
      blockedMessage:
        "18 athletes checked in at 1:8 need 3 coaches. With 2, the session can't start until someone else steps in.",
      points: [
        {
          icon: "persons",
          title: "Counted from real check-ins",
          body: "The ratio uses who actually arrived, not who signed up, so late arrivals count too.",
        },
        {
          icon: "shield",
          title: "Checks count as well",
          body: "A coach whose checks have lapsed doesn't count towards the ratio.",
        },
      ],
    },
    {
      _type: "safetyRow",
      _key: "medical-card",
      anchor: "medical",
      tone: "muted",
      flip: true,
      eyebrow: "Medical card",
      title: "Visible to the on-duty coach, only during the session",
      titleMark: "during",
      lede: "Allergies, conditions and emergency contacts are one tap away for the coach running the session, and locked for everyone else. Every opening is logged and shown to the family.",
      shot: SHOTS.medicalLocked,
      lift: SHOTS.medicalLockedLift,
      liftWidth: 280,
      points: [
        {
          icon: "clock",
          title: "A window, not a key",
          body: "The card opens 30 minutes before the session and closes 30 minutes after it.",
        },
        {
          icon: "heartPulse",
          title: "Medical staff keep the full profile",
          body: "Clearances, injuries and clinical notes stay with medical staff. Coaches see status words, never a diagnosis.",
        },
        {
          icon: "file",
          title: "Incidents with sign-off",
          body: "An injury is written up on the spot and sent to the guardians, and a return-to-play checklist keeps the athlete off until every step is done.",
        },
      ],
    },
    {
      _type: "safetyChecks",
      _key: "incidents",
      anchor: "incidents",
      eyebrow: "Incidents",
      title: "If something happens, the right people know first",
      lede: "A coach records an injury or incident in the app, and the child's guardians are told and asked to sign it off. Return to play is set by medical staff, not by guesswork.",
      checks: [
        "Guardians are notified and sign off the report",
        "Staff see a status, never a diagnosis",
        "Return to play is cleared by medical staff",
        "Every report stays in the child's record",
      ],
    },
    {
      _type: "safetyRow",
      _key: "safeguarding",
      anchor: "safeguarding",
      eyebrow: "Safeguarding by design",
      title: "One button when something feels wrong",
      titleMark: "wrong",
      lede: "Staff, guardians and older athletes can raise a concern in two taps. It goes straight to the Designated Safeguarding Lead and the people they add.",
      shot: SHOTS.safeguarding,
      shotWidth: 622,
      points: [
        {
          icon: "lock",
          title: "Owners and admins never read a case",
          body: "The case log is closed to every other role, and each opening is logged.",
        },
        {
          icon: "bell",
          title: "Nothing in a notification",
          body: "Alerts about a case never carry a child's name or any detail.",
        },
      ],
      flow: [
        { title: "Raised", body: "What happened, when and who was there, in two taps." },
        {
          title: "Routed",
          body: "To the safeguarding lead rota, never through the person it might be about.",
        },
        {
          title: "Case opened",
          body: "A restricted case with its own reader list and full history.",
        },
      ],
    },
    {
      _type: "safetyRow",
      _key: "messaging",
      anchor: "messaging",
      tone: "muted",
      flip: true,
      eyebrow: "Messages",
      title: "No private messages between coaches and children",
      titleMark: "No",
      lede: "Staff can't open a one-to-one chat with an athlete under 18. A guardian is always copied, messages are kept, and staff can't delete them.",
      shot: SHOTS.messages,
      lift: SHOTS.messagesLift,
      liftWidth: 292,
      points: [
        {
          icon: "persons",
          title: "A guardian in every thread",
          body: "Messages to an athlete under 18 add their guardian automatically, and it can't be switched off per chat.",
        },
        {
          icon: "file",
          title: "Kept for the retention period",
          body: "Seven years for a minor, two for an adult. Staff can't edit or remove what they sent.",
        },
        {
          icon: "eye",
          title: "Oversight that is logged",
          body: "The safeguarding lead can read any thread when they must, and each read is recorded.",
        },
      ],
    },
    {
      _type: "safetyRow",
      _key: "emergency",
      anchor: "emergency",
      tone: "night",
      eyebrow: "Emergency broadcast",
      title: "Everyone told, everyone accounted for",
      titleMark: "accounted",
      lede: "Lightning, heat or a closed venue: one alert reaches every family on the affected sessions. Each family answers, and staff watch the roll-call fill in.",
      shot: SHOTS.rollCall,
      phoneShot: SHOTS.rollCallPhone,
      shotWidth: 708,
      points: [
        {
          icon: "bolt",
          title: "An answer, not a seen tick",
          body: "Families tap I'm safe or I need help. Anyone who hasn't answered is listed for staff.",
        },
        {
          icon: "phone",
          title: "A number to call",
          body: "A guardian whose notifications are off is shown with a number to call.",
        },
      ],
    },
    {
      _type: "autonomyLadder",
      _key: "autonomy",
      anchor: "autonomy",
      eyebrow: "Graduated autonomy",
      title: "More independence as they grow",
      titleMark: "grow",
      lede: "What an athlete can do in the app follows their age. Guardians stay in charge where it matters, and teenagers get room to own their training.",
      stages: [
        {
          age: "Under 13",
          title: "Guardian-managed",
          body: "The guardian runs the account. The child has no login of their own.",
          abilities: ["The guardian replies and pays", "The guardian reads every message"],
        },
        {
          age: "13 to 15",
          title: "Sees their own progress",
          body: "The athlete signs in to see assessments, goals and the schedule.",
          abilities: ["Own progress and schedule", "The guardian still replies and consents"],
        },
        {
          age: "16 and over",
          title: "Manages their own replies",
          body: "The athlete says whether they're coming. Guardians stay informed.",
          abilities: ["Own replies and reminders", "A guardian copied on staff messages until 18"],
        },
      ],
      note: "Age bands are defaults. Each academy can adjust them to match local law. Academorix AI is never used for an athlete under 18.",
    },
    {
      _type: "dataProtection",
      _key: "data-protection",
      anchor: "data",
      tone: "muted",
      eyebrow: "Data protection",
      title: "Less data, kept closer, never sold",
      titleMark: "never",
      lede: "A child's record holds what the academy needs to run a session safely, and nothing it doesn't. Personal data is hosted on Google Cloud in Doha, Qatar, it never feeds analytics, and families can take it or erase it.",
      keptLabel: "Kept",
      neverLabel: "Never",
      record: [
        { field: "First name and age group", kept: true },
        { field: "Guardians and pickup list", kept: true },
        { field: "Consents, with history", kept: true },
        { field: "Medical card", kept: true },
        { field: "Location tracking", kept: false },
        { field: "A child in product analytics", kept: false },
        { field: "A child in marketing", kept: false },
        { field: "Data sold to anyone", kept: false },
      ],
      pillars: [
        {
          icon: "layers",
          title: "Minimised by default",
          body: "First name, age group, guardians, consents and medical notes. No home address unless billing needs it.",
        },
        {
          icon: "pin",
          title: "Hosted in Doha, Qatar",
          body: "Records, files and backups are hosted on Google Cloud in Doha, Qatar. We plan to move them to the UAE {{opensOn:uae}} and will tell academies at least 14 days before we do. If an academy turns Academorix AI on, requests are processed in the United States or the European Union and are not used to train models.",
        },
        {
          icon: "eyeOff",
          title: "No child data in analytics",
          body: "Product analytics never receive a child's name, face or medical details.",
        },
      ],
      rights: [
        {
          kind: "export",
          title: "Export",
          body: "Guardians download their family's data in a readable file.",
        },
        {
          kind: "correct",
          title: "Correct",
          body: "Guardians fix details themselves, and each change is logged.",
        },
        {
          kind: "delete",
          title: "Delete",
          body: "Erasure follows the retention rules the academy must keep by law.",
        },
      ],
      link: { label: "Visit the trust centre", href: "/trust" },
    },
    {
      _type: "safetyQuestions",
      _key: "faq",
      anchor: "questions",
      eyebrow: "Questions",
      title: "Safety questions families ask",
      structuredData: true,
      items: [
        {
          q: "Can my child's coach message them privately?",
          a: "No. Academorix doesn't allow one-to-one chats between staff and athletes under 18. A guardian is always copied, and staff can't delete messages.",
        },
        {
          q: "What happens if someone who isn't on the pickup list turns up?",
          a: "Your child isn't released. You're told at once, and the academy's pickup lead is alerted.",
        },
        {
          q: "Who can see my child's medical information?",
          a: "Medical staff, and the coach on duty for your child's session while that session runs, from 30 minutes before to 30 minutes after. Every opening appears in your Who viewed log.",
        },
        {
          q: "Will my child appear in shared photos if I haven't given consent?",
          a: "No. Sharing a photo or player card checks photo consent first, and you can withdraw it at any time.",
        },
        {
          q: "Where is my child's data stored?",
          a: "On Google Cloud in Doha, Qatar, for now; we plan to move it to the UAE {{opensOn:uae}} and will tell academies at least 14 days before we do. If your academy turns Academorix AI on, requests are processed in the United States or the European Union and are not used to train models. Child data is never sent to analytics tools.",
        },
        {
          q: "Can I get a copy of my data, or have it deleted?",
          a: "Yes. You can export your family's data from the app, and ask for it to be erased, subject to the retention rules the academy must follow by law.",
        },
      ],
    },
    {
      _type: "safetyNext",
      _key: "next",
      anchor: "keep-exploring",
    },
    {
      _type: "cta",
      _key: "cta",
      anchor: "start",
      eyebrow: "Guardian safety",
      title: "See the safety features live",
      body: "We'll walk you through pickup codes, consent and the access log with your own sessions in mind.",
      primary: { label: "Book a demo", href: DEMO_HREF, variant: "primary" },
      secondary: { label: `Start ${TRIAL_DAYS_TOKEN}-day free trial`, href: START_TRIAL_HREF },
      fine: "The trial needs no card. No VAT charged on Academorix prices.",
    },
  ],
};

export const DOCS: AnyDoc[] = [SAFETY];
