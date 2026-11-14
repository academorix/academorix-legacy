/**
 * Documents of the "tours-run" area in the 2026-11 redesign (part of the local snapshot, the seed of
 * the Sanity dataset). A document here with the same type and slug as an earlier one replaces it.
 *
 * The product tours of the parts an academy runs every day, one `page` document each, served by
 * `/product/[slug]` (slug `product-<area>`, path `/product/<area>`): schedule and attendance, the
 * front desk, safety, coaching and player cards, money. Boards: LandTour{Schedule,Desk,Safety,
 * Coaching,Money}P1–P2.
 *
 * Numbers are never typed: the trial length comes from the price book, the sport count from the
 * sport registry and the refund approval limit from the commerce default, formatted with the shared
 * money formatter from integer minor units.
 */
import {
  DEFAULT_REFUND_APPROVAL_THRESHOLD_MINOR,
  TRIAL_DAYS,
  formatMoney,
} from "@academorix/domain";

import { DEMO_HREF, DOWNLOAD_HREF, START_TRIAL_HREF } from "../../../site";
import type { AnyDoc, Cta, PageDoc, ProductShot } from "../../schema";
import { REGISTRY_SPORT_COUNT } from "../../sport-counts";

/* ------------------------------------------------------------------------------------- shared */

const DEMO: Cta = { label: "Book a demo", href: DEMO_HREF, variant: "primary" };
const TRIAL: Cta = { label: `Start ${TRIAL_DAYS}-day free trial`, href: START_TRIAL_HREF };
const HOST = "elitesports.academorix.com";

/** The refund amount above which a second person approves (the academy can change it). */
const REFUND_LIMIT = formatMoney({
  amountMinor: DEFAULT_REFUND_APPROVAL_THRESHOLD_MINOR,
  currency: "AED",
});

/** A product shot captured from the board (`scripts/land-shot.mjs grab`). */
function shot(
  name: string,
  frame: ProductShot["frame"],
  width: number,
  height: number,
  alt: string,
  caption: string,
  extra: Partial<ProductShot> = {},
): ProductShot {
  return {
    frame,
    src: `/shots/tours-run/${name}.webp`,
    width,
    height,
    alt,
    caption,
    ...(frame === "browser" ? { url: HOST } : {}),
    ...extra,
  };
}

/* ----------------------------------------------------------------------------------- schedule */

const SCHEDULE: PageDoc = {
  _type: "page",
  _id: "page.product-schedule",
  slug: "product-schedule",
  path: "/product/schedule",
  title: "Schedule and attendance",
  seo: {
    title: "Schedule and attendance",
    description:
      "Training, fixtures, private sessions and trials in one calendar for every branch, registers that work with no signal, and check-in at the gate.",
  },
  sections: [
    {
      _type: "hero",
      _key: "hero",
      eyebrow: "Product tour · Schedule and attendance",
      title: "Plan the week once",
      titleMark: "once",
      body: "Training, fixtures, private sessions and trials in one calendar, in each sport's own words. Registers are taken where the session happens, even with no signal.",
      ctas: [DEMO, TRIAL],
    },
    {
      _type: "anchorNav",
      _key: "parts",
      label: "On this page",
      items: [
        { label: "Calendar", href: "#calendar" },
        { label: "Register", href: "#register" },
        { label: "Check-in", href: "#check-in" },
        { label: "Offline", href: "#offline" },
        { label: "Works with", href: "#works-with" },
        { label: "Questions", href: "#questions" },
      ],
    },
    {
      _type: "tourIntro",
      _key: "problem",
      eyebrow: "The problem",
      body: "Most academies plan the week in a spreadsheet, take registers on paper and chase replies in a group chat. Academorix keeps all three on one record.",
      center: true,
      tone: "muted",
    },
    {
      _type: "tourRow",
      _key: "calendar",
      anchor: "calendar",
      eyebrow: "Step 1 · Build the term",
      title: "Every session in one calendar",
      body: "Training, matches, private sessions and trials sit on one calendar for every branch. Venues are checked as you plan, so a pitch is never booked twice.",
      points: [
        { text: "Families reply going or not going, and the coach sees the count" },
        { text: "Reminders before each session; a manual chase at most once a day" },
        { text: "Subscribe to the calendar from your phone's calendar app" },
      ],
      shot: shot(
        "schedule-calendar",
        "browser",
        1640,
        1230,
        "The week calendar for all branches: sessions by day and venue, a pitch clash marked on Friday, and the selected session with its replies and a fix for the clash",
        "One calendar for every branch, with clashes shown before the day.",
      ),
    },
    {
      _type: "tourRow",
      _key: "term-builder",
      anchor: "term-builder",
      eyebrow: "Term builder",
      status: "coming",
      sub: true,
      flip: true,
      title: "See every date before you create a term",
      body: "The term builder will list each date it creates, skip holidays from the season calendar and stop on a clash before anything is saved. Today you set the pattern and fix a clash on the calendar.",
      shot: shot(
        "schedule-term-builder",
        "detail",
        962,
        1050,
        "The term builder lists the dates it will create: 19 sessions, 4 skipped for the mid-term break, 1 blocked by a pitch hire, and 2 warnings",
        "Every date checked before the term is created.",
        { status: "coming" },
      ),
    },
    {
      _type: "tourRow",
      _key: "register",
      anchor: "register",
      tone: "muted",
      eyebrow: "Step 2 · Take the register",
      title: "Who showed up, on the record",
      body: "Coaches mark Present, Late, Absent or Excused with one thumb. The register is filled in from the replies and keeps working with no signal.",
      points: [
        { text: "Marks wait on the phone and send when it is back online" },
        { text: "The medical card needs a connection and is never kept on the phone" },
        { text: "Assistant coaches can take it; the head coach confirms" },
        { text: "Guardians hear about repeated absences" },
      ],
      shot: shot(
        "schedule-register-offline",
        "phone",
        602,
        1338,
        "A coach's register with no connection: two marks saved on the phone, waiting to send, and the register submits once the phone is online",
        "No signal at the pool: marks wait on the phone and send later.",
      ),
    },
    {
      _type: "tourRow",
      _key: "check-in",
      anchor: "check-in",
      flip: true,
      eyebrow: "Step 3 · Check in at the gate",
      title: "At the desk, the kiosk or the coach's phone",
      body: "Front desk sees who is expected, who is on site and who has been collected. Athletes tap in with a wristband or a QR pass at the gate or the kiosk; a second tap is ignored.",
      points: [
        { text: "A lost wristband is replaced without losing its history" },
        { text: "Pickup is checked against the family's list before a child leaves" },
      ],
      shot: shot(
        "schedule-check-in",
        "browser",
        1640,
        978,
        "Check-in and reception for one branch: expected, on site and picked up today, arrivals for the session about to start and athletes in session with their pickup",
        "Front desk sees who is expected, who is here and who has gone home.",
      ),
    },
    {
      _type: "tourSplit",
      _key: "offline",
      anchor: "offline",
      tone: "night",
      eyebrow: "Offline",
      title: "No signal, no problem",
      titleMark: "no problem",
      body: "Pools, pitches and sports halls often have no signal. The register and the match log keep working on the phone, show what is waiting, and send when the connection comes back. Nothing is typed twice.",
      points: [
        "The phone always says Saved, Saving or Not saved, with the time",
        "If two marks disagree, the newest wins and staff see what was dropped",
        "Medical details are never stored on the phone",
      ],
      kind: "check",
    },
    {
      _type: "tourGrid",
      _key: "works-with",
      anchor: "works-with",
      eyebrow: "Works with",
      title: "Your calendar and your gate",
      items: [
        {
          title: "Calendar feed",
          body: "Coaches and families subscribe to their own sessions in the calendar app they already use.",
          icon: "calendar",
        },
        {
          title: "Wristbands and QR passes",
          body: "Tap in at the gate or the kiosk. Repeat taps are ignored.",
          icon: "qr",
        },
        {
          title: "Two-way calendars for coaches",
          body: "A coach's busy times from their own calendar, so nobody is booked when they are away.",
          icon: "persons",
          status: "coming",
        },
      ],
    },
    {
      _type: "faq",
      _key: "questions",
      anchor: "questions",
      eyebrow: "Questions",
      title: "Schedule and attendance questions",
      structuredData: true,
      items: [
        {
          q: "Does the register work without a signal?",
          a: "Yes. Marks are saved on the coach's phone and sent when the connection comes back, and the phone always says Saved, Saving or Not saved. The medical card is the one exception: it needs a connection and is never kept on the phone.",
        },
        {
          q: "How does it stop a pitch being booked twice?",
          a: "Pitches, courts, pools and lanes are set up per branch, and each session is checked against them as you plan. A clash shows on the calendar before the day, with a way to fix it. Switch venues on only if you manage your own.",
        },
        {
          q: "Will families get too many reminders?",
          a: "No. Reminders go out automatically before each session, and a manual chase from the coach can go at most once a day.",
        },
        {
          q: "Can coaches and families see sessions in their own calendar?",
          a: "Yes. Each person subscribes to a calendar feed of their own sessions in the calendar app they already use. Two-way calendars for coaches, which keep a coach's busy times off the schedule, are coming.",
        },
        {
          q: "Which passes work at the gate?",
          a: "NFC wristbands and QR passes, at the gate, the kiosk or the desk. A repeat tap is ignored, and a lost band is replaced without losing its history.",
        },
      ],
    },
    {
      _type: "cta",
      _key: "cta",
      title: "Bring your whole academy with you",
      body: `See your own sports, branches and timetable in a 30-minute demo, or start a ${TRIAL_DAYS}-day free trial with no card.`,
      primary: DEMO,
      secondary: TRIAL,
    },
  ],
};

/* --------------------------------------------------------------------------------- front desk */

const FRONT_DESK: PageDoc = {
  _type: "page",
  _id: "page.product-front-desk",
  slug: "product-front-desk",
  path: "/product/front-desk",
  title: "Front desk",
  seo: {
    title: "Front desk",
    description:
      "The front desk home shows who is arriving, checks people in by name, phone or pass, logs visitors, and runs a check-in station only staff can unlock.",
  },
  sections: [
    {
      _type: "hero",
      _key: "hero",
      eyebrow: "Front desk",
      title: "A calm desk at 16:30",
      titleMark: "16:30",
      body: "Paper lists, a punch card and a queue of parents. The front desk home shows who is arriving, checks people in by name, phone or pass, and puts what needs the desk at the top.",
      ctas: [DEMO, { label: "Download the desktop app", href: DOWNLOAD_HREF }],
      shot: shot(
        "desk-home",
        "browser",
        1326,
        810,
        "The front desk home for Noor at Downtown Sports Park: live figures, the Assistant, check-in by name, phone or pass, three things that need the desk and who is arriving now",
        "Everything the desk needs at the busiest hour, on one page.",
      ),
    },
    {
      _type: "anchorNav",
      _key: "parts",
      label: "On this page",
      items: [
        { label: "Visitors", href: "#visitors" },
        { label: "Reception screen", href: "#reception-screen" },
        { label: "Check-in station", href: "#station" },
        { label: "Child safety", href: "#child-safety" },
        { label: "Hardware", href: "#hardware" },
        { label: "Questions", href: "#questions" },
      ],
    },
    {
      _type: "tourIntro",
      _key: "what-you-can-do",
      anchor: "what-you-can-do",
      eyebrow: "What you can do",
      title: "Visitors, screens and a station that locks",
    },
    {
      _type: "tourRow",
      _key: "visitors",
      anchor: "visitors",
      flip: true,
      eyebrow: "Visitors",
      title: "Know who is on site, and why",
      body: "Log a visitor with a name and a reason, give them the next free badge and sign them out when they leave. Anyone going where children are needs a staff escort, and the desk is told when they don't have one.",
      points: [
        { text: "Names only: no phone or ID numbers" },
        { text: "Names are redacted 30 days after sign-out" },
        { text: "Day passes sold at the desk, with places left for each" },
      ],
      shot: shot(
        "desk-visitors",
        "detail",
        1326,
        642,
        "The visitor log: one contractor near minors without an escort, a guided tour with an escort, a spectator and a contractor on site for over 8 hours",
        "Visitors near children always have an escort, or the desk hears about it.",
      ),
    },
    {
      _type: "tourRow",
      _key: "reception-screen",
      anchor: "reception-screen",
      eyebrow: "Reception screen",
      title: "A screen for the waiting area",
      body: "Sessions on now and next, today's attendance and any notice, on a screen in reception. It names coaches by first name and never names a child.",
      points: [
        { text: "Changes between today, this week and notices" },
        { text: "A notice for a closed pitch or a moved session" },
        { text: "Shows the academy's own crest and name" },
      ],
      shot: shot(
        "desk-reception-screen",
        "detail",
        1326,
        826,
        "A reception wall screen: sessions on now and next, with today's attendance at 73 percent and a notice that Pitch 2 is closed",
        "Sessions, attendance and notices for families waiting in reception.",
        { status: "coming" },
      ),
    },
    {
      _type: "tourRow",
      _key: "station",
      anchor: "station",
      flip: true,
      eyebrow: "Check-in station",
      title: "A station only your staff can unlock",
      body: "Turn a desk computer into a check-in station that families use with a pass or a scanner. It locks itself when nobody uses it, and a staff PIN unlocks it again.",
      points: [
        { text: "The PIN works only on a station an admin registered" },
        { text: "A PIN is never a way to sign in from another device" },
        { text: "Five wrong PINs lock that person out of the station" },
      ],
      shot: shot(
        "desk-station",
        "detail",
        1042,
        722,
        "A locked check-in station: choose who is working, then enter a six-digit PIN on the number pad, or use a passkey",
        "Staff unlock the station with their own PIN or a passkey.",
        { status: "coming" },
      ),
    },
    {
      _type: "featureGrid",
      _key: "child-safety",
      anchor: "child-safety",
      tone: "night",
      eyebrow: "How it protects children",
      title: "The desk keeps the gate safe",
      items: [
        {
          title: "Pickup checked at the desk",
          body: "The desk checks the pickup code and the approved list. If the person is not on it, the child stays with the coach until a guardian answers.",
          icon: "personsLock",
        },
        {
          title: "Escorts near children",
          body: "A visitor going to the pool deck or the pitch needs a member of staff with them. The desk sees who is missing one.",
          icon: "shield",
        },
        {
          title: "Nothing left open",
          body: "The station locks after a few minutes without use, and the window cannot be closed while it is locked.",
          icon: "lock",
        },
      ],
    },
    {
      _type: "featureGrid",
      _key: "hardware",
      anchor: "hardware",
      eyebrow: "Works with",
      title: "The desktop app and your hardware",
      lede: "The Academorix desktop app runs the console, the check-in station and the schedule in their own windows.",
      columns: 4,
      items: [
        {
          title: "Printing without a dialog",
          body: "Receipts on an 80 mm roll, visitor badges, A5 slips and A4 invoices, each to the printer you pick.",
          icon: "receipt",
        },
        {
          title: "Scanners",
          body: "A USB or Bluetooth scanner reads QR passes straight into check-in.",
          icon: "qr",
        },
        {
          title: "Passes and wristbands",
          body: "QR passes and NFC wristbands at the gate. A lost band is replaced without losing history.",
          icon: "card",
        },
        {
          title: "Or a browser",
          body: "The same station works in a browser with a Fullscreen button, printing through the print dialog.",
          icon: "globe",
        },
      ],
    },
    {
      _type: "faq",
      _key: "questions",
      anchor: "questions",
      eyebrow: "Questions",
      title: "Front desk questions",
      structuredData: true,
      items: [
        {
          q: "Do we need special hardware?",
          a: "No. The desk works in a browser. The desktop app adds printing without a dialog and its own windows, and a USB or Bluetooth scanner, a receipt printer and NFC wristbands are there when you want them.",
        },
        {
          q: "What does the desk keep about visitors?",
          a: "A name, a reason, the badge and the times in and out. No phone or ID numbers, and names are redacted 30 days after sign-out.",
        },
        {
          q: "Can anyone unlock the check-in station?",
          a: "No. It unlocks only with a staff member's own PIN or passkey, the PIN works only on a station an admin registered, and five wrong PINs lock that person out of the station.",
        },
        {
          q: "What happens when someone who is not on the pickup list arrives?",
          a: "The desk checks the pickup code against the family's approved list. If the person is not on it, the child stays with the coach until a guardian answers.",
        },
        {
          q: "Does the reception screen show children's names?",
          a: "No. The reception screen names coaches by first name and never names a child. It is coming to the desk.",
        },
      ],
    },
    {
      _type: "cta",
      _key: "cta",
      title: "See it with your own academy",
      body: "We show you the product on a practice academy set up with your sports, then answer your questions.",
      primary: DEMO,
      secondary: { label: "Talk to sales", href: "/contact" },
    },
  ],
};

/* ------------------------------------------------------------------------------------- safety */

const SAFETY: PageDoc = {
  _type: "page",
  _id: "page.product-safety",
  slug: "product-safety",
  path: "/product/safety",
  title: "Safety",
  seo: {
    title: "Safety",
    description:
      "Pickup codes, a medical card only the coach on duty can open, concerns that go straight to your safeguarding lead, and a log families can read. In every plan.",
  },
  sections: [
    {
      _type: "hero",
      _key: "hero",
      eyebrow: "Guardian safety",
      title: "Safety built into every session",
      titleMark: "every",
      body: "Pickup codes, a medical card only the coach on duty can open, concerns that go straight to your safeguarding lead, and a log families can read. In every plan, and never counted against an allowance.",
      ctas: [DEMO, TRIAL],
    },
    {
      _type: "anchorNav",
      _key: "parts",
      label: "On this page",
      items: [
        { label: "Pickup", href: "#pickup" },
        { label: "Medical card", href: "#medical-card" },
        { label: "Safeguarding", href: "#safeguarding" },
        { label: "Emergencies", href: "#emergency" },
        { label: "Access log", href: "#access-log" },
        { label: "In every plan", href: "#every-plan" },
        { label: "Our rules", href: "#rules" },
        { label: "Questions", href: "#questions" },
      ],
    },
    {
      _type: "tourRow",
      _key: "pickup",
      anchor: "pickup",
      eyebrow: "Safe pickup",
      title: "Only the people you named take them home",
      body: "Guardians keep a pickup list. At the end of the session staff check a one-time code, and anyone who isn't on the list is stopped before the gate.",
      points: [
        { text: "A pickup list per child, kept by the family" },
        { text: "One-time code or QR, for one person, until a set time" },
        { text: "Unknown pickup is blocked and the guardians are told at once" },
      ],
      shot: shot(
        "safety-pickup",
        "detail",
        962,
        1438,
        "The pickup check at the desk: a six-digit one-time code, the named collector on the family's list, and a button to release the child. The child's name is hidden here.",
        "A code works once, for one named person, until a set time.",
      ),
    },
    {
      _type: "tourRow",
      _key: "medical-card",
      anchor: "medical-card",
      tone: "muted",
      flip: true,
      eyebrow: "Medical card",
      title: "Visible to the on-duty coach, only during the session",
      body: "Allergies, conditions and emergency contacts are one tap away for the coach running the session, and locked for everyone else. Every opening is logged.",
      points: [
        { text: "Opens 30 minutes before the session and closes 30 minutes after" },
        { text: "Owners and admins see status words, never a diagnosis" },
        { text: "Incident reports with guardian sign-off, and a return-to-play checklist" },
      ],
      shot: shot(
        "safety-medical-locked",
        "phone",
        602,
        898,
        "A coach's phone outside the session window: the medical card is locked and opens 30 minutes before the session",
        "Locked until 30 minutes before the coach's session.",
      ),
    },
    {
      _type: "tourRow",
      _key: "safeguarding",
      anchor: "safeguarding",
      eyebrow: "Safeguarding by design",
      title: "One button when something feels wrong",
      body: "Staff, guardians and older athletes can raise a concern in two taps. It goes straight to the Designated Safeguarding Lead, never through the person it might be about.",
      points: [
        { text: "Only the lead rota and the people they add can open a case" },
        { text: "The person who raised it can't read it back, by design" },
        { text: "Notifications never carry a child's name or any detail" },
      ],
      shot: shot(
        "safety-cases",
        "detail",
        1282,
        1022,
        "The safeguarding case log as the owner sees it: restricted, with the safeguarding lead rota named and a button to raise a concern. No case is shown.",
        "Owners and admins see who to call, never a case.",
      ),
    },
    {
      _type: "tourRow",
      _key: "emergency",
      anchor: "emergency",
      tone: "muted",
      flip: true,
      eyebrow: "Emergency broadcast",
      title: "Everyone told, everyone accounted for",
      body: "Lightning, heat or a closed venue: one broadcast reaches every family at the affected sessions. Each one has to answer, and staff watch the roll-call fill in.",
      points: [
        { text: "Families answer I'm safe or I need help" },
        { text: "Each session shows who is accounted for" },
        { text: "A guardian whose notifications are off is listed with a number to call" },
      ],
      shot: shot(
        "safety-roll-call",
        "detail",
        1242,
        606,
        "The emergency roll-call: 47 of 54 people have acknowledged, one guardian needs help, and each session lists who is safe and who is still waiting. Children's names are hidden here.",
        "Every family answers; the roll-call fills in as they do.",
      ),
    },
    {
      _type: "tourRow",
      _key: "access-log",
      anchor: "access-log",
      eyebrow: "Who viewed my child's data",
      title: "Every look is logged, and you can read the log",
      body: "Guardians see each time staff open their child's medical card, photos or incident reports: who, in which role, what they opened, when, and the reason recorded.",
      points: [
        { text: "Straight from the audit log, not a separate list" },
        { text: "Includes drafts the Academorix Assistant made from the child's records" },
        { text: "Access follows the role, not the login" },
      ],
      shot: shot(
        "safety-who-viewed",
        "phone",
        602,
        1458,
        "The family app's Who viewed page: staff who opened the child's medical card, photos or an incident report, with the reason for each view",
        "Families read the same log the academy keeps.",
      ),
    },
    {
      _type: "featureGrid",
      _key: "every-plan",
      anchor: "every-plan",
      tone: "muted",
      eyebrow: "In every plan",
      title: "More safeguards, switched on from day one",
      items: [
        {
          title: "No consent, no face in the team photo",
          body: "Photo, video, medical sharing, marketing and AI are separate switches, each with its history. A child without photo consent is left out of team media.",
          icon: "eye",
        },
        {
          title: "Lapsed checks mean no sessions",
          body: "Background checks, licences and first aid are tracked with their expiry dates. A coach with a lapsed check can't be put on a session.",
          icon: "shield",
        },
        {
          title: "Short-staffed sessions don't start",
          body: "Set a staff-to-athlete ratio per age group. Below it, the coach is warned and the session can't start until someone steps in.",
          icon: "persons",
        },
        {
          title: "No private messages between coaches and children",
          body: "A guardian is copied on every thread with a child, messages are kept, and staff can't delete them.",
          icon: "comments",
        },
        {
          title: "More independence as they grow",
          body: "What an athlete can do in the app follows their age. Guardians stay in charge where it matters.",
          icon: "chartLine",
        },
        {
          title: "Less data, kept closer, never sold",
          body: "Personal data is stored in the UAE. A child's record holds what the academy needs, never feeds product analytics, and families can export or erase it.",
          icon: "lock",
        },
      ],
    },
    {
      _type: "tourSplit",
      _key: "rules",
      anchor: "rules",
      eyebrow: "Our rules",
      title: "What we never do",
      titleMark: "never",
      lede: "These are rules built into the product, not settings an academy can change.",
      points: [
        "We never market to anyone under 18.",
        "We never put medical or safeguarding details in a notification.",
        "We never show one family another child's details.",
        "We never use the Assistant for athletes under 18, or for a child whose guardian said no.",
        "We never sell data or use children's data in product analytics.",
        "We never meter or lock child safety on any plan.",
      ],
      kind: "never",
      columns: 2,
    },
    {
      _type: "faq",
      _key: "questions",
      anchor: "questions",
      eyebrow: "Questions",
      title: "Safety questions",
      structuredData: true,
      items: [
        {
          q: "Is safety part of every plan?",
          a: "Yes. Registers, check-in, pickup, safeguarding, the medical card, incidents and emergency alerts are in every plan, and their messages are never counted against an allowance.",
        },
        {
          q: "Who can open a child's medical card?",
          a: "The child's guardians, and a coach only while on duty for a session with the child, from 30 minutes before it to 30 minutes after. Every opening is logged, and the family can read the log.",
        },
        {
          q: "Can the academy owner read a safeguarding case?",
          a: "No. Only the Designated Safeguarding Lead rota and the people they add can open a case. Owners and admins see who to call, never a case, and the person who raised a concern can't read it back.",
        },
        {
          q: "What happens in an emergency?",
          a: "One broadcast reaches every family at the affected sessions. Each family answers I'm safe or I need help, staff watch the roll-call fill in, and a guardian whose notifications are off is listed with a number to call.",
        },
        {
          q: "Where is children's data stored?",
          a: "Personal data is stored in the UAE. AI processing in the EU or US is the one exception, and the Assistant is never used for athletes under 18 or for a child whose guardian said no.",
        },
      ],
    },
    {
      _type: "cta",
      _key: "cta",
      title: "See safety with your own academy",
      body: "We walk your safeguarding lead through pickup, medical cards and the case log on a practice academy set up with your sports.",
      primary: DEMO,
      secondary: TRIAL,
    },
  ],
};

/* ----------------------------------------------------------------------------------- coaching */

const COACHING: PageDoc = {
  _type: "page",
  _id: "page.product-coaching",
  slug: "product-coaching",
  path: "/product/coaching",
  title: "Coaching and player cards",
  seo: {
    title: "Coaching and player cards",
    description:
      "Player cards shaped by each sport, assessments, Coach Studio tactics boards and match day from the touchline, with numbers from wearables checked by the coach.",
  },
  sections: [
    {
      _type: "hero",
      _key: "hero",
      eyebrow: "Product tour · Coaching and player cards",
      title: "Progress people can see",
      titleMark: "people",
      body: "Every sport measures progress differently. Academorix lets each one do it its own way, from the first assessment to match day.",
      ctas: [DEMO, TRIAL],
    },
    {
      _type: "anchorNav",
      _key: "parts",
      label: "On this page",
      items: [
        { label: "Player cards", href: "#player-cards" },
        { label: "Assessments", href: "#assessments" },
        { label: "Coach Studio", href: "#coach-studio" },
        { label: "Match day", href: "#match-day" },
        { label: "Wearables and video", href: "#measured" },
        { label: "Questions", href: "#questions" },
      ],
    },
    {
      _type: "tourRow",
      _key: "player-cards",
      anchor: "player-cards",
      eyebrow: "Player cards",
      title: "A card shaped by the sport",
      body: "Rating cards for football and volleyball, lane cards with times for swimming, belt cards for karate, levels for gymnastics. Every athlete is rated against what their age group should do, not against their teammates.",
      points: [
        { text: "Shared with the athlete and the family, with the reasons for each change" },
        { text: "Younger children see their tier and badges, without numbers" },
        { text: `${REGISTRY_SPORT_COUNT} sports coded, and a universal card for any other` },
      ],
      link: { label: "See the cards by sport", href: "/sports" },
      shot: shot(
        "coaching-card",
        "phone",
        602,
        1356,
        "The family app opens a child's new player card from their coach: Gold, overall 77 against the U12 age group, with the reasons it changed one tap away. The child's name is hidden here.",
        "Families see the card, and why it changed.",
      ),
    },
    {
      _type: "tourRow",
      _key: "assessments",
      anchor: "assessments",
      tone: "muted",
      flip: true,
      eyebrow: "Assessments",
      status: "coming",
      title: "Assess the whole group in one sitting",
      body: "Rate a team from the keyboard, see the change since last term, and share every new card at once when you approve. Today each assessment is saved on the athlete's own card.",
      points: [
        {
          text: "Swim times and test results in the right units, lower is better where it should be",
        },
        { text: "Gradings, levels and certificates recorded from the work actually done" },
      ],
      shot: shot(
        "coaching-assess",
        "detail",
        1326,
        734,
        "Assessing a group: a keyboard grid of ratings for each athlete with the change since last term, drafts until the coach approves and shares. Children's names are hidden here.",
        "Families keep last term's card until the coach approves.",
        { status: "coming" },
      ),
    },
    {
      _type: "tourRow",
      _key: "coach-studio",
      anchor: "coach-studio",
      eyebrow: "Coach Studio",
      title: "Draw it once, share it with the team",
      body: "Tactics boards on each sport's own surface: pitch, court, pool or mat. Players, cones, passes and runs, drawn in steps you can play back.",
      points: [
        { text: "Session plans: drills in order, with minutes for each block" },
        { text: "Live boards: several coaches edit together and see each other's changes" },
        { text: "Season plan by week and phase", status: "coming" },
      ],
      shot: shot(
        "coaching-studio",
        "detail",
        1002,
        1002,
        "A Coach Studio board on a 9-a-side pitch: a 4 v 4 pressing drill in a 30 by 30 metre zone, with passes, runs and a dribble drawn as arrows",
        "Draw a drill once, play it step by step, share it with the team.",
      ),
    },
    {
      _type: "tourRow",
      _key: "match-day",
      anchor: "match-day",
      tone: "muted",
      flip: true,
      eyebrow: "Match day",
      title: "Match day from the touchline",
      body: "Log goals, shots, substitutions, cards and periods on a phone. Families who follow the team get the score at full time, and a guardian sees their own child's goals, never another child's.",
      points: [
        { text: "An injury flag goes to the child's guardians and medical staff only" },
        { text: "The opponent is a club name; their players are never recorded" },
        {
          text: "Live scoring for sets, quarters, lanes, judged scores and bouts",
          status: "coming",
        },
      ],
      shot: shot(
        "coaching-match",
        "detail",
        962,
        1048,
        "A coach's live match panel for football: the score 2 to 1 in the second half, buttons for goals, shots, substitutions and cards, and the match log. Children's names are hidden here.",
        "The match log on a phone, kept offline until full time.",
      ),
    },
    {
      _type: "tourGrid",
      _key: "measured",
      anchor: "measured",
      eyebrow: "Measured, then approved",
      title: "Numbers from wearables and video, checked by the coach",
      items: [
        {
          title: "Footbar wearables, for football",
          body: "With a guardian's consent, distance, sprints and speeds from each session. Suggestions reach the card only after the coach approves them.",
          icon: "pulse",
        },
        {
          title: "Video analysis",
          body: "Upload a recorded match. The coach confirms who is who by shirt number, never by face, then approves. Families see only confident numbers about their own child.",
          icon: "video",
          status: "coming",
        },
        {
          title: "Apps you switch on",
          body: "Wearables and video are apps in the Apps catalogue, switched on only for the sports they support.",
          icon: "layers",
        },
      ],
    },
    {
      _type: "faq",
      _key: "questions",
      anchor: "questions",
      eyebrow: "Questions",
      title: "Coaching questions",
      structuredData: true,
      items: [
        {
          q: "Which sports have their own card?",
          a: `${REGISTRY_SPORT_COUNT} sports are coded in the sport registry, each with its own card and words: rating cards, lane cards with times, belt cards and levels. Any other sport uses the universal card.`,
        },
        {
          q: "Do families see a rating before the coach approves it?",
          a: "No. A new card reaches the athlete and the family only when the coach approves it, with the reasons for each change. Until then they keep the last card.",
        },
        {
          q: "Do younger children see numbers?",
          a: "No. Younger children see their tier and badges, without numbers.",
        },
        {
          q: "How do wearables reach the card?",
          a: "Footbar wearables, for football, connect with a guardian's consent. Distance, sprints and speeds from each session become suggestions, and they reach the card only after the coach approves them.",
        },
        {
          q: "Is the other team recorded on match day?",
          a: "No. The opponent is a club name and their players are never recorded. An injury flag goes only to the child's guardians and medical staff.",
        },
      ],
    },
    {
      _type: "cta",
      _key: "cta",
      title: "Bring your coaches to a demo",
      body: "We set up a practice academy with your sports, then show cards, Coach Studio and match day on it.",
      primary: DEMO,
      secondary: TRIAL,
    },
  ],
};

/* -------------------------------------------------------------------------------------- money */

const MONEY: PageDoc = {
  _type: "page",
  _id: "page.product-money",
  slug: "product-money",
  path: "/product/money",
  title: "Money",
  seo: {
    title: "Money",
    description:
      "Memberships, invoices, card payments, refunds and payroll on one ledger: families pay from their phone, refunds carry a reason, and bank details stay masked.",
  },
  sections: [
    {
      _type: "hero",
      _key: "hero",
      eyebrow: "Product tour · Money",
      title: "Fees without the chasing",
      titleMark: "the chasing",
      body: "Memberships, invoices, card payments, refunds and payroll on one ledger, exact to the last fils.",
      ctas: [DEMO, TRIAL],
    },
    {
      _type: "anchorNav",
      _key: "parts",
      label: "On this page",
      items: [
        { label: "Invoices", href: "#invoices" },
        { label: "Overview", href: "#overview" },
        { label: "Refunds", href: "#refunds" },
        { label: "Payroll", href: "#payroll" },
        { label: "Around the ledger", href: "#around-the-ledger" },
        { label: "Questions", href: "#questions" },
      ],
    },
    {
      _type: "tourIntro",
      _key: "problem",
      eyebrow: "The problem",
      body: "Fees in one spreadsheet, card payments in another tool, refunds in a chat and payroll in a bank portal. Academorix puts every one of them on the same ledger.",
      center: true,
      tone: "muted",
    },
    {
      _type: "tourRow",
      _key: "invoices",
      anchor: "invoices",
      eyebrow: "Invoices and card payments",
      title: "Invoices families pay from their phone",
      body: "Monthly, termly or annual plans. Families pay by card, Apple Pay or Google Pay through Stripe, and every invoice carries its receipt and VAT lines.",
      points: [
        { text: "One payer per membership; the other guardians follow along read-only" },
        { text: "Automatic reminders before and after the due date" },
        { text: "Families can pause, resume or cancel at the end of a period" },
      ],
      shot: shot(
        "money-invoice",
        "detail",
        1202,
        1172,
        "A family invoice: Swim Level 2 for November, a sibling discount, VAT at 5% and a total of AED 450.00, payable by card in the family app",
        "What the payer sees, with VAT on every invoice.",
      ),
    },
    {
      _type: "tourRow",
      _key: "overview",
      anchor: "overview",
      tone: "muted",
      flip: true,
      eyebrow: "Overview",
      title: "Collected, due and overdue in one ledger",
      body: "Every invoice, payment, refund, expense and pay run is a balanced entry on one ledger, so the figures on the overview always add up. Overdue invoices by age and revenue by programme are coming to this page.",
      points: [
        { text: "Revenue by branch, from the same ledger" },
        { text: "Payouts from Stripe to your bank on a schedule, nothing to withdraw by hand" },
      ],
      shot: shot(
        "money-overview",
        "browser",
        1640,
        838,
        "The finance overview for all branches this month: billed, collected, overdue, revenue and profit, collected against billed by month, and overdue invoices by age",
        "Billed, collected and overdue for every branch, from one ledger.",
        { status: "coming" },
      ),
    },
    {
      _type: "tourRow",
      _key: "refunds",
      anchor: "refunds",
      eyebrow: "Refunds and disputes",
      title: "Refunds with a reason, and a second pair of eyes",
      body: "Refund the whole invoice or part of it. The family sees the reason, a credit note reverses the revenue and the VAT, and a disputed card payment shows its deadline and evidence.",
      points: [
        { text: `Over ${REFUND_LIMIT}, a second person approves, never the one who asked` },
        { text: "Back to the card it was paid with" },
      ],
      shot: shot(
        "money-refund",
        "detail",
        1122,
        844,
        `Issuing a part refund on a paid term invoice, with the reason the family will see; over ${REFUND_LIMIT} a second person approves. The child's name is hidden here.`,
        `A reason every time, and a second person over ${REFUND_LIMIT}.`,
      ),
    },
    {
      _type: "tourRow",
      _key: "payroll",
      anchor: "payroll",
      tone: "muted",
      flip: true,
      eyebrow: "Payroll and WPS",
      title: "Pay staff, with bank details masked",
      body: "Salary, pay per delivered session and commission. Finance prepares the run, an owner or admin approves it, and you export a bank transfer sheet or a WPS salary file.",
      points: [
        { text: "A session is paid only once its register is in" },
        { text: "Every export is audited: who, which file, how many people" },
        { text: "Payroll is an add-on in Apps, included on Business and Enterprise" },
      ],
      shot: shot(
        "money-payroll",
        "browser",
        1640,
        1062,
        "The November pay run: steps from draft to paid, gross and net pay, and payslips with bank accounts and labour numbers masked to the last four digits",
        "Bank details masked on every screen; full values only inside the bank file.",
      ),
    },
    {
      _type: "tourGrid",
      _key: "around-the-ledger",
      anchor: "around-the-ledger",
      eyebrow: "Around the ledger",
      title: "Expenses, payouts and your accountant",
      items: [
        {
          title: "Expenses and staff claims",
          body: "Bills and claims with receipts, approved by the right person. Staff see only their own claims.",
          icon: "receipt",
        },
        {
          title: "Payouts to your bank",
          body: "Card payments land in your own Stripe account and are paid out to your bank automatically.",
          icon: "wallet",
        },
        {
          title: "Accounting apps",
          body: "Send the ledger to Xero, Zoho Books or Odoo from the Apps catalogue.",
          icon: "layers",
          status: "coming",
        },
      ],
    },
    {
      _type: "faq",
      _key: "questions",
      anchor: "questions",
      eyebrow: "Questions",
      title: "Money questions",
      structuredData: true,
      items: [
        {
          q: "How do families pay?",
          a: "From the family app, by card, Apple Pay or Google Pay through Stripe. The money lands in your own Stripe account and is paid out to your bank automatically.",
        },
        {
          q: "Does every invoice show VAT?",
          a: "Yes. Every invoice carries its receipt and VAT lines, and a refund's credit note reverses the revenue and the VAT.",
        },
        {
          q: "Who approves a refund?",
          a: `Every refund carries a reason the family sees. Over ${REFUND_LIMIT}, a limit the academy can change, a second person approves it, never the one who asked.`,
        },
        {
          q: "Is payroll included?",
          a: "Payroll and WPS is an add-on in Apps, included on Business and Enterprise. Bank details are masked on every screen and appear in full only inside the bank file.",
        },
        {
          q: "Can a family pause a membership?",
          a: "Yes. Families can pause, resume or cancel at the end of a period, and one payer per membership pays while the other guardians follow along read-only.",
        },
      ],
    },
    {
      _type: "cta",
      _key: "cta",
      title: "See your fees on Academorix",
      body: "Bring your fee plans to a demo and we will show invoices, payments and the overview with your own numbers.",
      primary: DEMO,
      secondary: TRIAL,
    },
  ],
};

export const DOCS: AnyDoc[] = [SCHEDULE, FRONT_DESK, SAFETY, COACHING, MONEY];
