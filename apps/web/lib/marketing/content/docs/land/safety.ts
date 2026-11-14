/**
 * Documents of the "safety" area in the 2026-11 redesign (part of the local snapshot, the seed of
 * the Sanity dataset). A document here with the same type and slug as an earlier one replaces it.
 *
 * `/safety` (boards LandSafetyPageP1 to P4): the guardian safety page. It replaces the earlier
 * `page.safety` of `docs/safety.ts` and keeps every one of its sections in the same order (the
 * hero tracker, safe pickup, the access log, consent, verified coaches, the ratio guard, the
 * medical card, the concern button, messaging rules, emergency broadcast, graduated autonomy, data
 * protection, questions and the closing band), adds the "On this page" chips, and gives each
 * feature section the product shot the boards draw.
 *
 * Hosting (owner, 2026-11): personal data is stored in the UAE; AI processing in the United States
 * or the European Union is the one exception. The earlier "hosted in the EU (Ireland)" lines are
 * gone.
 *
 * Fields the boards no longer draw (the coded mockups' example data: pickup list, access-log
 * entries, consent toggles, credentials, the medical card, the case log, the thread, the alert and
 * the roll-call) are kept, aligned with the shots, because the section types still require them.
 * Children appear by first name only; staff are the sample cast.
 */
import { DEMO_HREF } from "../../../site";
import type { AnyDoc, PageDoc, ProductShot } from "../../schema";

/* ---------------------------------------------------------------------------------- shots */

/** A shot captured from the boards (`scripts/land-shot.mjs`); every safety screen is dark. */
const shot = (s: Omit<ProductShot, "theme">): ProductShot => ({ theme: "dark", ...s });

const SHOTS = {
  pickupCode: shot({
    frame: "phone",
    src: "/shots/safety/pickup-code.webp",
    width: 600,
    height: 1056,
    alt: "The family app shows a one-time pickup code for the person collecting, with the time it expires. The child's name is hidden here.",
    caption: "Families send a one-time code to whoever collects. It works once.",
  }),
  pickupDesk: shot({
    frame: "detail",
    src: "/shots/safety/pickup-desk.webp",
    width: 962,
    height: 1438,
    alt: "The pickup check at the desk: a six-digit one-time code, the named collector on the family's list, and a button to release the child. The child's name is hidden here.",
    caption: "A code works once, for one named person, until a set time.",
  }),
  whoViewed: shot({
    frame: "phone",
    src: "/shots/safety/who-viewed.webp",
    width: 602,
    height: 1458,
    alt: "The family app's Who viewed page: staff who opened the child's medical card, photos or an incident report, with the reason for each view",
    caption: "Families read the same log the academy keeps.",
  }),
  consents: shot({
    frame: "detail",
    src: "/shots/safety/consents.webp",
    width: 1322,
    height: 460,
    alt: "The consents page in the console: for four athletes, whether photos, video, medical sharing, marketing and Academorix AI are granted, withdrawn or not given. Children's names are hidden here.",
    caption: "Consent is a switch per purpose, opt-in, with its history.",
  }),
  credentials: shot({
    frame: "detail",
    src: "/shots/safety/credentials.webp",
    width: 1322,
    height: 500,
    alt: "Staff credentials in the console: Omar Haddad is a verified coach with first aid expiring on 2 December; Sara Nasser can't be assigned because her first aid expired on 9 November.",
    caption: "An expired check blocks the coach before the session, not after.",
  }),
  medicalLocked: shot({
    frame: "phone",
    src: "/shots/safety/medical-locked.webp",
    width: 602,
    height: 898,
    alt: "A coach's phone outside the session window: the medical card is locked and opens 30 minutes before the session",
    caption: "Locked until 30 minutes before the coach's session.",
  }),
  safeguarding: shot({
    frame: "detail",
    src: "/shots/safety/safeguarding.webp",
    width: 1282,
    height: 1022,
    alt: "The safeguarding case log as the owner sees it: restricted, with the safeguarding lead rota named and a button to raise a concern. No case is shown.",
    caption: "Owners and admins see who to call, never a case.",
  }),
  messages: shot({
    frame: "phone",
    src: "/shots/safety/messages.webp",
    width: 602,
    height: 1338,
    alt: "A staff thread with an athlete under 18: the guardian is copied and a notice says so",
    caption: "A guardian is copied on every staff thread with a child.",
  }),
  rollCall: shot({
    frame: "detail",
    src: "/shots/safety/roll-call.webp",
    width: 1322,
    height: 644,
    alt: "The emergency roll-call: 47 of 54 people have acknowledged, one guardian needs help, and each session lists who is safe and who is still waiting. Children's names are hidden here.",
    caption: "Every family answers; the roll-call fills in as they do.",
  }),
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
      "Pickup by one-time code, photo consent checked before sharing, verified coaches, ratio guard and an access log families read. Personal data is stored in the UAE.",
  },
  sections: [
    {
      _type: "safetyTracker",
      _key: "hero",
      tone: "night",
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
      stepsLabel: "One session, as a guardian follows it",
      childName: "Zayd",
      sessionLabel: "U10 Boys football · Tuesday",
      steps: [
        { key: "arrived", label: "Arrived", time: "15:24", detail: "Signed in at reception" },
        {
          key: "checked-in",
          label: "Checked in",
          time: "15:27",
          detail: "Marked present by the coach",
        },
        {
          key: "running",
          label: "Session running",
          time: "15:30",
          detail: "90 minutes, ratio met",
        },
        { key: "ended", label: "Ended", time: "17:00", detail: "Waiting for a named collector" },
        {
          key: "picked-up",
          label: "Picked up",
          time: "17:04",
          detail: "One-time code checked at the desk, and every guardian told",
        },
      ],
      toast: {
        app: "Academorix",
        title: "Zayd is on his way home",
        body: "Zayd was collected by Ahmed at 17:04",
      },
      caption: "Illustrative example: the times are made up.",
    },
    {
      _type: "anchorNav",
      _key: "topics",
      label: "On this page",
      items: [
        { label: "Pickup", href: "#pickup" },
        { label: "Who viewed", href: "#who-viewed" },
        { label: "Consent", href: "#consent" },
        { label: "Verified coaches", href: "#coaches" },
        { label: "Ratios", href: "#ratio" },
        { label: "Medical card", href: "#medical" },
        { label: "Concerns", href: "#concern" },
        { label: "Messages", href: "#messaging" },
        { label: "Emergencies", href: "#emergency" },
        { label: "Growing up", href: "#autonomy" },
        { label: "Your data", href: "#data" },
        { label: "Questions", href: "#questions" },
      ],
    },
    {
      _type: "safePickup",
      _key: "safe-pickup",
      anchor: "pickup",
      eyebrow: "Safe pickup",
      title: "Only the people you named take them home",
      titleMark: "named",
      lede: "Guardians keep a pickup list. At the end of the session the desk or the coach checks a one-time code, and anyone who isn't on the list is stopped before the gate.",
      shot: SHOTS.pickupDesk,
      childName: "Zayd",
      authorised: [
        { name: "Fatima", relation: "Mother · guardian" },
        { name: "Ahmed", relation: "Father · guardian" },
        { name: "Huda Haddad", relation: "Relative · until 30 Nov" },
      ],
      code: "482 107",
      codeExpiry: "Works once, until 18:05",
      blocked: {
        title: "Pickup stopped",
        detail: "This person isn't on Zayd's pickup list.",
        alerted: "Pickup lead alerted · guardians told",
      },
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
      _type: "accessLog",
      _key: "access-log",
      anchor: "who-viewed",
      tone: "muted",
      eyebrow: "Who viewed my child's data",
      title: "Every look is logged, and you can read the log",
      titleMark: "you",
      lede: "Guardians see each time staff open their child's medical card, photos or incident reports: who, in which role, what they opened, when, and the reason recorded.",
      shot: SHOTS.whoViewed,
      childName: "Zayd",
      entries: [
        {
          who: "Omar Haddad",
          role: "Head coach",
          what: "Medical card",
          when: "Yesterday · 17:40",
          why: "On duty: U10 Boys football",
        },
        {
          who: "Dr Leila Farouk",
          role: "Medical staff",
          what: "Medical card",
          when: "Today · 16:10",
          why: "Pre-session check",
        },
        {
          who: "Noor Kareem",
          role: "Front desk",
          what: "Photos",
          when: "12 Nov · 17:02",
          why: "Pickup verification",
        },
        {
          who: "Mariam Saleh",
          role: "Admin",
          what: "Incident report",
          when: "10 Nov · 09:40",
          why: "Guardian sign-off follow-up",
        },
      ],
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
      _type: "photoConsent",
      _key: "photo-consent",
      anchor: "consent",
      eyebrow: "Consent centre",
      title: "No consent, no photo shared",
      titleMark: "No",
      lede: "Photos, video, medical sharing, marketing and Academorix AI are separate switches, each with its history. No answer means no.",
      shot: SHOTS.consents,
      athletes: [
        { name: "Zayd", consent: true },
        { name: "Adam", consent: true },
        { name: "Idris", consent: false },
        { name: "Lina", consent: true },
      ],
      toggles: [
        { label: "Photos", on: true, changed: "Granted by Fatima · 2 Sep" },
        { label: "Video", on: true, changed: "Granted by Fatima · 2 Sep" },
        { label: "Medical sharing", on: true, changed: "Granted by Fatima · 2 Sep" },
        { label: "Marketing", on: false, changed: "Withdrawn by Fatima · 14 Sep" },
        { label: "Academorix AI", on: false, changed: "Not given" },
      ],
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
      _type: "verifiedCoaches",
      _key: "verified-coaches",
      anchor: "coaches",
      tone: "muted",
      eyebrow: "Verified coaches",
      title: "Lapsed checks mean no sessions",
      titleMark: "no",
      lede: "Background checks, coaching licences and first aid are tracked with their expiry dates. A coach is verified while all three are valid, and can't be assigned once one lapses.",
      shot: SHOTS.credentials,
      coaches: [
        {
          name: "Omar Haddad",
          role: "Head coach",
          credentials: [
            { label: "Background check", expires: "14 Jun 2028", status: "valid" },
            { label: "Coaching licence", expires: "30 Aug 2027", status: "valid" },
            { label: "First aid", expires: "2 Dec 2026", status: "expiring" },
          ],
        },
        {
          name: "Sara Nasser",
          role: "Coach",
          credentials: [
            { label: "Background check", expires: "9 Jan 2028", status: "valid" },
            { label: "Coaching licence", expires: "31 Jul 2027", status: "valid" },
            { label: "First aid", expires: "Expired 9 Nov 2026", status: "expired" },
          ],
        },
      ],
      blockedMessage:
        "Sara Nasser can't be assigned: first aid expired. Until it is renewed she can't start a session or be added to a team.",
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
      _type: "medicalCard",
      _key: "medical-card",
      anchor: "medical",
      tone: "muted",
      eyebrow: "Medical card",
      title: "Visible to the on-duty coach, only during the session",
      titleMark: "during",
      lede: "Allergies, conditions and emergency contacts are one tap away for the coach running the session, and locked for everyone else. Every opening is logged and shown to the family.",
      shot: SHOTS.medicalLocked,
      childName: "Zayd",
      sessionLabel: "U10 Boys football · 16:30 to 18:00",
      allergies: ["Peanuts (severe)", "Bee stings"],
      conditions: ["Asthma: inhaler in kit bag"],
      contacts: [
        { name: "Fatima", relation: "Mother" },
        { name: "Ahmed", relation: "Father" },
      ],
      lockedMessage:
        "Medical card locked. The card opens at 16:00 today, 30 minutes before your session with him.",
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
      _type: "concernButton",
      _key: "concern",
      anchor: "concern",
      eyebrow: "Safeguarding by design",
      title: "One button when something feels wrong",
      titleMark: "wrong",
      lede: "Staff, guardians and older athletes can raise a concern in two taps. It goes straight to the Designated Safeguarding Lead and the people they add.",
      shot: SHOTS.safeguarding,
      buttonLabel: "Raise a concern",
      steps: [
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
      caseLog: {
        reference: "Case SG-0142",
        status: "Open · with the safeguarding lead",
        access: ["Mariam Saleh · safeguarding lead", "Sara Nasser · deputy"],
      },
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
    },
    {
      _type: "messagingRules",
      _key: "messaging",
      anchor: "messaging",
      tone: "muted",
      eyebrow: "Messages",
      title: "No private messages between coaches and children",
      titleMark: "No",
      lede: "Staff can't open a one-to-one chat with an athlete under 18. A guardian is always copied, messages are kept, and staff can't delete them.",
      shot: SHOTS.messages,
      threadTitle: "Holiday training plan",
      participants: [
        { name: "Omar Haddad", role: "Coach" },
        { name: "Zayd", role: "Athlete · under 18" },
        { name: "Fatima Al Zaabi", role: "Guardian · always copied" },
      ],
      thread: [
        {
          from: "Omar Haddad",
          role: "Coach",
          text: "Here is your plan for the two weeks off: three runs a week and the passing drill on Sundays.",
          time: "17:05",
        },
        {
          from: "Zayd",
          role: "Athlete",
          text: "Thanks coach. Can I come to the sprint sessions too?",
          time: "18:20",
        },
        {
          from: "Fatima Al Zaabi",
          role: "Guardian",
          text: "He can, if they finish before 19:00.",
          time: "18:31",
        },
      ],
      rules: [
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
      _type: "emergencyBroadcast",
      _key: "emergency",
      anchor: "emergency",
      tone: "night",
      eyebrow: "Emergency broadcast",
      title: "Everyone told, everyone accounted for",
      titleMark: "accounted",
      lede: "Lightning, heat or a closed venue: one alert reaches every family on the affected sessions. Each family answers, and staff watch the roll-call fill in.",
      shot: SHOTS.rollCall,
      alert: {
        kind: "Weather alert",
        title: "Lightning: all outdoor sessions stopped",
        body: "All athletes are inside the sports hall. Pickup from the hall door from 16:20.",
        time: "16:05",
        action: "I'm safe",
      },
      rollCall: [
        { name: "Zayd's family", confirmed: true },
        { name: "Adam's family", confirmed: true },
        { name: "Idris's family", confirmed: true },
        { name: "Lina's family", confirmed: false },
        { name: "Hana's family", confirmed: true },
        { name: "Maya's family", confirmed: false },
      ],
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
      note: "Age bands are defaults. Each academy can adjust them to match local law. Academorix AI is never offered to an athlete under 18.",
    },
    {
      _type: "dataProtection",
      _key: "data-protection",
      anchor: "data",
      tone: "muted",
      eyebrow: "Data protection",
      title: "Less data, kept closer, never sold",
      titleMark: "never",
      lede: "A child's record holds what the academy needs to run a session safely, and nothing it doesn't. Personal data is stored in the UAE, it never feeds analytics, and families can take it or erase it.",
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
          title: "Stored in the UAE",
          body: "Records, files and backups are stored in the UAE. If an academy turns Academorix AI on, requests are processed in the United States or the European Union and nothing is kept there.",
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
      _type: "faq",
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
          a: "In the UAE. If your academy turns Academorix AI on, requests are processed in the United States or the European Union and nothing is stored there. Child data is never sent to analytics tools.",
        },
        {
          q: "Can I get a copy of my data, or have it deleted?",
          a: "Yes. You can export your family's data from the app, and ask for it to be erased, subject to the retention rules the academy must follow by law.",
        },
      ],
    },
    {
      _type: "cta",
      _key: "cta",
      title: "See the safety features live",
      body: "We'll walk you through pickup codes, consent and the access log with your own sessions in mind.",
      primary: { label: "Book a demo", href: DEMO_HREF },
      secondary: { label: "Visit the trust centre", href: "/trust" },
    },
  ],
};

export const DOCS: AnyDoc[] = [SAFETY];
