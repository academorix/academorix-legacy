import {
  Bell,
  Calendar,
  ChartColumn,
  CircleCheck,
  CreditCard,
  Globe,
  HeartPulse,
  Layers,
  Megaphone,
  PersonsLock,
  QrCode,
  ShieldCheck,
  Stopwatch,
  Receipt,
  Medal,
  NodesDown,
} from "@gravity-ui/icons";

export interface Feature {
  title: string;
  body: string;
  icon: typeof Calendar;
}

/** The six headline capabilities on the home page — each grounded in a blueprint module. */
export const HOME_FEATURES: readonly Feature[] = [
  {
    title: "Scheduling and RSVP",
    body: "Publish training, fixtures and private sessions once. Families reply going or not going; coaches see who's coming before they pick the squad, and chase the rest — at most once a day.",
    icon: Calendar,
  },
  {
    title: "Attendance that works pitch-side",
    body: "Take the register offline from the confirmed list, or check athletes in with an NFC wristband or QR pass. The head coach reviews and confirms; history never changes when the schedule does.",
    icon: CircleCheck,
  },
  {
    title: "Progress cards for every sport",
    body: "A rating card for football, time trials for swimming, belt grading for karate — each from the sport's own attributes, versioned so last term's record stays last term's.",
    icon: ChartColumn,
  },
  {
    title: "Memberships and payments",
    body: "Recurring memberships, invoices with VAT and card payments through Stripe. One guardian pays; the other sees everything, read-only. Amounts are exact to the fils.",
    icon: CreditCard,
  },
  {
    title: "Safeguarding and medical",
    body: "Medical notes and clearances are kept apart and shown only to the athlete's coaches and guardians. Staff checks and consent are tracked before anyone steps on the pitch.",
    icon: ShieldCheck,
  },
  {
    title: "Every branch, one academy",
    body: "Run branches, divisions and teams as one tree. A coach sees their squads; a branch manager sees their branch; the director sees it all. Arabic and right-to-left ready.",
    icon: NodesDown,
  },
];

export interface FeatureGroup {
  id: string;
  eyebrow: string;
  title: string;
  lede: string;
  items: readonly Feature[];
}

/** The full feature tour on /features, grouped the way academies run their week. */
export const FEATURE_GROUPS: readonly FeatureGroup[] = [
  {
    id: "schedule",
    eyebrow: "Schedule",
    title: "Plan the week once",
    lede: "Training, fixtures, private sessions and trials in one calendar, in each sport's own words.",
    items: [
      {
        title: "Events, invitations and RSVP",
        body: "Invite a whole team or single athletes. Families confirm or decline with a note; cancel-with-reason frees the place and tells the coach.",
        icon: Calendar,
      },
      {
        title: "Reminders that don't nag",
        body: "Automatic reminders before each session, and a manual chase that's throttled to once every 24 hours.",
        icon: Bell,
      },
      {
        title: "Venues without double-booking",
        body: "Pitches, courts, pools and lanes per branch, with conflict checks and blackout windows. Switch it on only if you manage your own venues.",
        icon: Layers,
      },
    ],
  },
  {
    id: "attendance",
    eyebrow: "Attendance",
    title: "Who showed up — on the record",
    lede: "Captured where the session happens, reviewed by the right person, and kept exactly as it was.",
    items: [
      {
        title: "Offline-first register",
        body: "Take the register with no signal. It's pre-filled from RSVPs and syncs when you're back online.",
        icon: CircleCheck,
      },
      {
        title: "NFC wristbands and QR passes",
        body: "Tap in at the gate or kiosk. Repeat taps are ignored; a lost band is revoked and replaced without losing history.",
        icon: QrCode,
      },
      {
        title: "Review and alerts",
        body: "Draft, submitted, confirmed. Assistant coaches can take it; the head coach confirms. Guardians hear about repeated absences.",
        icon: Bell,
      },
    ],
  },
  {
    id: "development",
    eyebrow: "Development",
    title: "Progress people can see",
    lede: "Every sport measures progress differently. Academorix lets each one do it its own way.",
    items: [
      {
        title: "Sport-specific progress cards",
        body: "Rating cards, time trials and belt gradings, built from each sport's attribute set and shared with the athlete and family.",
        icon: ChartColumn,
      },
      {
        title: "Timed and tested",
        body: "Record swim times and test results against the right units — lower-is-better where it should be.",
        icon: Stopwatch,
      },
      {
        title: "Awards and levels",
        body: "Mark gradings, levels and certificates from the record, so praise follows the work that was actually done.",
        icon: Medal,
      },
    ],
  },
  {
    id: "safeguarding",
    eyebrow: "Safeguarding",
    title: "Built for children's data",
    lede: "Youth sport needs more care than a spreadsheet can give. Access follows the role, not the login.",
    items: [
      {
        title: "Medical and clearance",
        body: "Medical notes and clearances live in their own store, visible only to the athlete's coaches and guardians.",
        icon: HeartPulse,
      },
      {
        title: "Staff compliance",
        body: "Track staff checks and certifications before a coach is assigned to a squad.",
        icon: ShieldCheck,
      },
      {
        title: "Four-layer access",
        body: "Academy, branch, team and person. Every screen and every request is checked on the server — hiding a button is never the only guard.",
        icon: PersonsLock,
      },
    ],
  },
  {
    id: "money",
    eyebrow: "Payments",
    title: "Fees without the chasing",
    lede: "Memberships, invoices and payments in one ledger, exact to the minor unit.",
    items: [
      {
        title: "Recurring memberships",
        body: "Monthly, termly or annual plans. Families can pause, resume or cancel at period end; you see arrears at a glance.",
        icon: Receipt,
      },
      {
        title: "Card payments with Stripe",
        body: "Pay by card, Apple Pay or Google Pay. Receipts and VAT lines are generated for every invoice.",
        icon: CreditCard,
      },
      {
        title: "One payer, many guardians",
        body: "Each membership names the guardian who pays. The others follow along read-only — no double payments, no awkward calls.",
        icon: PersonsLock,
      },
    ],
  },
  {
    id: "operate",
    eyebrow: "Operate",
    title: "Run every branch from one place",
    lede: "One academy, many branches, divisions and programmes — in English and Arabic.",
    items: [
      {
        title: "Branches, divisions and teams",
        body: "Model your academy as it really is. Grants follow the tree, so a coach who works at two branches sees both.",
        icon: NodesDown,
      },
      {
        title: "Announcements and messages",
        body: "Pin an announcement to a team, a branch or the whole academy. Families see it in the app.",
        icon: Megaphone,
      },
      {
        title: "Arabic and right-to-left",
        body: "Arabic is written first-hand, not translated, and the whole interface mirrors for right-to-left reading.",
        icon: Globe,
      },
    ],
  },
];
