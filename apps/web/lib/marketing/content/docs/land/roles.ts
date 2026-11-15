/**
 * Documents of the "roles" area in the 2026-11 redesign (part of the local snapshot, the seed of
 * the Sanity dataset). A document here with the same type and slug as an earlier one replaces it.
 *
 * - `/solutions` (page "solutions"): the index, replacing `SOLUTIONS_INDEX` in `docs/pages.ts`.
 * - `/solutions/academy-owners`, `/coaches`, `/families`, `/athletes`: the earlier documents of
 *   `docs/solutions.ts`, every earlier section kept and restructured as the boards draw them.
 * - `/solutions/front-desk`, `/solutions/medical-staff`: new role pages.
 *
 * Shots are captured from the canvas v22 boards (`scripts/land-shot.mjs`: LandSolutions,
 * LandPersonasRich, LandRoleCoach, LandRoleFamilies, LandRoleFrontDesk, LandRoleMedical, and canvas
 * v28 LandRoleAthletes for the athletes page) into
 * `public/shots/roles/`; on the medical page every medical line (diagnosis, treatment, medication,
 * immunisations, clinical notes, emergency contacts) is blurred in them. Numbers in words come from
 * code through `{tokens}` (`{trialDays}`), filled by the components.
 */
import type { AnyDoc, PageDoc, ProductShot, SolutionDoc } from "../../schema";

/** Frame, size, theme and address of each captured shot, as the capture tool printed them. */
const SHOTS = {
  "owners-overview": {
    frame: "browser",
    width: 1600,
    height: 981,
    theme: "dark",
    url: "app.academorix.com",
  },
  "owners-finance": {
    frame: "browser",
    width: 1600,
    height: 817,
    theme: "dark",
    url: "app.academorix.com",
  },
  "owners-waitlist": {
    frame: "browser",
    width: 1600,
    height: 752,
    theme: "dark",
    url: "app.academorix.com",
  },
  "owners-roles": {
    frame: "browser",
    width: 1600,
    height: 1281,
    theme: "dark",
    url: "app.academorix.com",
  },
  "coach-home": {
    frame: "browser",
    width: 1600,
    height: 1000,
    theme: "dark",
    url: "app.academorix.com",
  },
  "coach-register-offline": { frame: "phone", width: 843, height: 1818, theme: "dark" },
  "coach-assess": { frame: "stage", width: 1600, height: 862 },
  "coach-session-plan": { frame: "stage", width: 1600, height: 1540 },
  "coach-board": { frame: "stage", width: 1503, height: 1503 },
  "coach-thread": { frame: "phone", width: 840, height: 1821, theme: "dark" },
  "coach-medical-locked": { frame: "phone", width: 606, height: 1305, theme: "dark" },
  "family-team": { frame: "phone", width: 840, height: 1821, theme: "dark" },
  "family-week": { frame: "phone", width: 843, height: 1818, theme: "dark" },
  "family-pickup": { frame: "phone", width: 843, height: 1821, theme: "dark" },
  "family-payments": { frame: "phone", width: 843, height: 1821, theme: "dark" },
  "family-card": { frame: "phone", width: 843, height: 1821, theme: "dark" },
  "who-viewed": { frame: "phone", width: 843, height: 1821, theme: "dark" },
  "family-consent": { frame: "phone", width: 843, height: 1821, theme: "dark" },
  "family-arabic": { frame: "phone", width: 843, height: 1821, theme: "dark" },
  "desk-home": {
    frame: "browser",
    width: 1600,
    height: 981,
    theme: "dark",
    url: "app.academorix.com",
  },
  "desk-checkin": {
    frame: "browser",
    width: 1600,
    height: 1035,
    theme: "dark",
    url: "app.academorix.com",
  },
  "desk-walk-in": { frame: "stage", width: 1600, height: 1590 },
  "desk-visitors": {
    frame: "browser",
    width: 1600,
    height: 775,
    theme: "dark",
    url: "app.academorix.com",
  },
  "desk-reception": {
    frame: "window",
    width: 1600,
    height: 997,
    url: "Reception screen · Elite Sports Academy",
  },
  "desk-station": {
    frame: "window",
    width: 1563,
    height: 1083,
    url: "Check-in station · Elite Sports Academy",
  },
  "desk-pickup": { frame: "stage", width: 1467, height: 2124, theme: "dark" },
  "medical-list": {
    frame: "browser",
    width: 1600,
    height: 1003,
    theme: "dark",
    url: "app.academorix.com",
  },
  "medical-profile": { frame: "stage", width: 1600, height: 1569 },
  "medical-injuries": { frame: "stage", width: 1600, height: 1969 },
  "medical-return": { frame: "stage", width: 1600, height: 1740 },
  "medical-views": { frame: "stage", width: 1600, height: 1023 },
  "persona-owner": {
    frame: "browser",
    width: 1600,
    height: 1003,
    theme: "light",
    url: "app.academorix.com",
  },
  "persona-coach": { frame: "phone", width: 756, height: 1638, theme: "light" },
  "persona-family": { frame: "phone", width: 756, height: 1638, theme: "light" },
  "persona-athlete": { frame: "phone", width: 756, height: 1638, theme: "light" },
  "athlete-card": { frame: "phone", width: 843, height: 1821, theme: "dark" },
  "athlete-goals": { frame: "phone", width: 843, height: 1818, theme: "dark" },
  "athlete-week": { frame: "phone", width: 843, height: 1821, theme: "dark" },
  "athlete-record": { frame: "phone", width: 843, height: 1821, theme: "dark" },
} satisfies Record<string, Pick<ProductShot, "frame" | "width" | "height" | "theme" | "url">>;

/** A captured shot of this area: its frame and size from `SHOTS`, the words from the document. */
const shot = (
  name: keyof typeof SHOTS,
  alt: string,
  caption?: string,
  status?: ProductShot["status"],
): ProductShot => ({
  ...SHOTS[name],
  src: `/shots/roles/${name}.webp`,
  alt,
  ...(caption ? { caption } : {}),
  ...(status ? { status } : {}),
});

/** The family app's Who viewed page: on the families and the medical staff pages. */
const WHO_VIEWED_ALT =
  "The family app's Who viewed page: staff who opened the child's medical card, photos or an incident report, with the reason for each view";

/* ─── /solutions ─────────────────────────────────────────────────────────────────────────── */

const SOLUTIONS_INDEX: PageDoc = {
  _type: "page",
  _id: "page.solutions",
  slug: "solutions",
  path: "/solutions",
  title: "Solutions",
  seo: {
    title: "Solutions by role and organisation",
    description:
      "Academorix for academy owners, coaches, front desk, medical staff, families and athletes, and for sports academies, clubs, schools, swim schools, multi-sport centres and gyms.",
  },
  sections: [
    {
      _type: "hero",
      _key: "hero",
      eyebrow: "Solutions",
      title: "Built for everyone on the team",
      titleMark: "everyone",
      body: "Start with who you are, or with the kind of organisation you run. Each page shows the jobs Academorix takes off your plate, with the screens you'll use.",
      ctas: [{ label: "Browse by organisation", href: "#organisations", variant: "secondary" }],
    },
    {
      // Board LandPersonasRich ("replaces Find your role and By role"): the owner with the
      // console, three people with their app screen, and the other staff roles.
      _type: "personaCards",
      _key: "roles",
      anchor: "roles",
      eyebrow: "By role",
      title: "Find your role",
      lede: "Owners run the console; coaches, families and athletes use the app. Each person sees their own screens, and only what their role allows.",
      officialPhoto: "Official photo",
      lead: {
        role: "Academy owners",
        surface: "Console",
        name: "Khalid Al Mansoori, owner",
        photo: "img-034",
        points: [
          "See every branch, invoice and register on one screen",
          "Collect what you are owed without chasing",
          "Give each person exactly the access their role needs",
        ],
        href: "/solutions/academy-owners",
        linkLabel: "Academorix for owners",
        shot: shot(
          "persona-owner",
          "The owner's Home in the console: money collected this month, attendance, active athletes and overdue invoices, collected against billed by month, today's sessions and three things that need the owner",
        ),
      },
      apps: [
        {
          role: "Coaches",
          surface: "App",
          name: "Omar Haddad, head coach",
          photo: "img-038",
          points: [
            "Take the register on the pitch, signal or not",
            "Rate on the sport's own card in a minute",
            "Plan Thursday's session and share the board",
          ],
          href: "/solutions/coaches",
          linkLabel: "Academorix for coaches",
          shot: shot(
            "persona-coach",
            "The coach app's register for U12 Girls: three athletes to mark present, late, absent or excused, and a button to mark the rest present",
          ),
        },
        {
          role: "Families",
          surface: "App",
          name: "Fatima Al Zaabi, guardian",
          avatar: "/shots/roles/avatars/fatima.svg",
          points: [
            "See every child's week in one place",
            "Collect with a one-time pickup code",
            "Pay fees and sign forms from the phone",
          ],
          href: "/solutions/families",
          linkLabel: "Academorix for families",
          shot: shot(
            "persona-family",
            "The family app's Today: Zayd checked in for U10 Boys football, today's one-time pickup code and a note from the coach",
          ),
        },
        {
          role: "Athletes",
          surface: "App",
          name: "Zayd, U10 Boys",
          avatar: "/shots/roles/avatars/zayd.svg",
          points: [
            "Watch the card move up a tier",
            "See what the coach wants next",
            "Know their role before Thursday",
          ],
          href: "/solutions/athletes",
          linkLabel: "Academorix for athletes",
          shot: shot(
            "persona-athlete",
            "The athlete app's Progress: a Gold card rated 77 against the U10 age group, ratings since September and what to work on next",
          ),
        },
      ],
      more: [
        {
          role: "Front desk",
          name: "Noor Kareem",
          photo: "img-048",
          line: "Check-in, visitors and pickup at the busiest hour",
          href: "/solutions/front-desk",
        },
        {
          role: "Medical staff",
          name: "Dr Leila Farouk",
          photo: "img-042",
          line: "Health records only the right people open",
          href: "/solutions/medical-staff",
        },
        {
          role: "Admins",
          name: "Mariam Saleh",
          photo: "img-036",
          line: "Registrations, roles and the academy's settings",
          href: "/solutions/academy-owners#jobs",
        },
      ],
    },
    {
      _type: "solutionIndex",
      _key: "organisations",
      anchor: "organisations",
      eyebrow: "By organisation",
      title: "Find your organisation",
      lede: "Schools, swim schools and clubs work differently. These pages cover terms, billing, procurement and integrations for each.",
      kind: "organisation",
      tone: "muted",
      large: true,
      exploreLabel: "Explore",
      cards: [
        { slug: "sports-academies", line: "Multi-branch pathways from U6 to elite." },
        { slug: "clubs", line: "Squads, fixtures and memberships." },
        { slug: "schools", line: "Term timetables, invoices to the school." },
        { slug: "swim-schools", line: "Lanes, sets, personal bests and levels." },
        { slug: "multi-sport-centres", line: "Every programme, one family account." },
        { slug: "gyms-and-activity-centres", line: "Classes, capacity and passes." },
        { slug: "academy-groups", line: "Several academies under one organisation." },
      ],
    },
  ],
};

/* ─── Academy owners ─────────────────────────────────────────────────────────────────────── */

const ACADEMY_OWNERS: SolutionDoc = {
  _type: "solution",
  _id: "solution.academy-owners",
  slug: "academy-owners",
  kind: "role",
  title: "Academy owners",
  pictogram: "report",
  summary: "Every branch, every squad and every dirham in one console.",
  seo: {
    title: "Academorix for academy owners",
    description:
      "Run a sports academy from one console: billed, collected and overdue from one ledger, capacity and waiting lists by branch, and staff who only see what they should.",
  },
  sections: [
    {
      _type: "solutionHero",
      _key: "hero",
      tone: "night",
      eyebrow: "For academy owners",
      title: "Know your academy by Monday morning",
      titleMark: "Monday morning",
      body: "Money owed, places filled and who is coaching what, across every branch. The console gives you the numbers and the next action, not another spreadsheet.",
      ctas: [
        { label: "See pricing", href: "/pricing", variant: "secondary" },
        { label: "How academies sign up", href: "#buy", variant: "tertiary" },
      ],
      pictogram: "report",
      cardLabel: "For owners",
      highlights: [
        {
          icon: "receipt",
          text: "Billed, collected and overdue for every branch, from one ledger",
        },
        { icon: "branches", text: "Capacity and waiting lists for every branch and team" },
        { icon: "personsLock", text: "Staff access scoped to their branch and teams" },
      ],
      shot: shot(
        "owners-overview",
        "The owner's overview in the console: athletes, attendance, money collected and overdue, staff cover gaps and safety counts for the term",
        "Money, attendance and safety for the whole academy, on one page.",
      ),
    },
    {
      _type: "painOutcome",
      _key: "pain",
      eyebrow: "What changes",
      title: "From chasing to deciding",
      titleMark: "deciding",
      beforeLabel: "Today",
      afterLabel: "With Academorix",
      pairs: [
        {
          pain: "Month-end means exporting bank statements and matching names by hand.",
          outcome:
            "Every invoice is linked to a family and a payment, so what is owed is always current.",
        },
        {
          pain: "You find out a branch is full when a family complains.",
          outcome:
            "Capacity by branch and team shows where to open a new session before you lose the family.",
        },
        {
          pain: "Every coach has the same shared login and sees everything.",
          outcome:
            "Each person has their own account, scoped to their branch and teams, with changes logged.",
        },
        {
          pain: "Numbers for the board take a weekend.",
          outcome:
            "Revenue, attendance and enrolment reports are ready whenever you open the console.",
        },
      ],
    },
    {
      _type: "jobTour",
      _key: "jobs",
      anchor: "jobs",
      tone: "muted",
      eyebrow: "Your top three jobs",
      title: "What owners do in the console",
      counter: "Job {n} of {total}",
      items: [
        {
          title: "Collect what you're owed",
          body: "See every unpaid invoice and the family it belongs to. Send polite reminders to the families who need one, and nobody else.",
          bullets: [
            "Billed, collected and overdue update as families pay",
            "Card, Apple Pay and Google Pay, paid to your academy's own account",
            "Reminders capped so no family is nagged daily",
          ],
          shot: shot(
            "owners-finance",
            "The finance overview for all branches this month: billed, collected, overdue, revenue and profit, collected against billed by month. Overdue by age is coming",
            "Billed, collected and overdue for every branch, from one ledger.",
            "coming",
          ),
        },
        {
          title: "Fill every branch",
          body: "Places filled per branch and per team, against the capacity you set. Spot the full Saturday session and the empty Tuesday one.",
          bullets: [
            "Capacity set per team, venue and coach ratio",
            "Waiting lists that turn into offers when a place opens",
            "Siblings and returning athletes first in the queue",
          ],
          shot: shot(
            "owners-waitlist",
            "The waitlist in the console: 11 children waiting across 4 teams, 3 open offers, one free place on U12 Girls, and three teams that are full",
            "Full teams, free places and who is next in line, for every branch.",
          ),
        },
        {
          title: "Give staff the right access",
          body: "Head coaches, coaches, front desk and finance each get a role. Access follows the branch and teams they work with, and nothing more.",
          bullets: [
            "Roles for admin, coach, front desk, finance and medical staff",
            "Medical cards only for medical staff and the coach on duty",
            "An audit trail of who changed what",
          ],
          shot: shot(
            "owners-roles",
            "Roles and permissions in the console: what owners, admins, coaches, front desk, finance and medical staff can do; coaches see their own teams; the medical card only on duty; safeguarding cases for the leads on the rota",
            "Each role sees its own branch and teams. Health and safeguarding stay restricted.",
          ),
        },
      ],
    },
    {
      _type: "solutionSteps",
      _key: "start",
      anchor: "start",
      eyebrow: "Getting started",
      title: "From sign-up to your first register",
      items: [
        {
          title: "Start",
          body: "Book a demo, or start the {trialDays}-day free trial with no card.",
        },
        {
          title: "Bring your data",
          body: "We import families, athletes and groups from your spreadsheets, and open balances come across as invoices.",
        },
        {
          title: "Invite your staff",
          body: "Each person gets their own login, with a role and the branches and teams they work with.",
        },
        {
          title: "Invite families",
          body: "Families get an invite, download the app and see their week. The app is free for them.",
        },
      ],
    },
    {
      _type: "procurement",
      _key: "buy",
      anchor: "buy",
      tone: "muted",
      eyebrow: "Buying Academorix",
      title: "How academies sign up",
      items: [
        {
          title: "One subscription, all branches",
          body: "The academy holds the subscription. Branches are added inside it, so there's one contract and one invoice from us.",
          icon: "briefcase",
        },
        {
          title: "Your own payout account",
          body: "Family payments go to your academy's own Stripe account. You can route payouts per branch if they bank separately.",
          icon: "card",
        },
        {
          title: "Guided onboarding",
          body: "We import families, athletes and groups from your spreadsheets and set up your first branch with you.",
          icon: "persons",
        },
        {
          title: "Safeguarding built in",
          body: "Safe pickup, consent, medical cards and safeguarding cases are in every plan. Child safety is never metered or cut off.",
          icon: "shield",
        },
      ],
      checklist: {
        heading: "Have these ready",
        items: [
          "A list of branches and venues",
          "Your groups, age bands and prices",
          "A family and athlete export",
          "Who should have which access",
        ],
        note: "Plans differ by size only: athletes, academies, branches and staff logins. Every plan has the apps, guardian safety and an academy website.",
        link: { label: "See pricing", href: "/pricing" },
      },
    },
    {
      _type: "faq",
      _key: "faq",
      eyebrow: "Owner questions",
      title: "Before you switch",
      structuredData: true,
      items: [
        {
          q: "Can I bring our existing families and invoices across?",
          a: "Yes. We import families, athletes and groups from a spreadsheet during onboarding, and open balances come across as invoices so nothing is lost.",
        },
        {
          q: "Where does the money go?",
          a: "Straight to your academy's Stripe account. Academorix never holds your families' money.",
        },
        {
          q: "We have three branches with different prices. Is that a problem?",
          a: "No. Prices, terms and policies can be set for the whole academy or per branch, and reports can be read either way.",
        },
        {
          q: "Can I see what a coach changed?",
          a: "Yes. Changes to attendance, assessments, invoices and access are recorded with who made them and when.",
        },
      ],
    },
    {
      _type: "cta",
      _key: "cta",
      title: "See your academy in the console",
      body: "A 30-minute walkthrough with your own branches and prices.",
      primary: { label: "Book a demo", href: "/demo" },
      secondary: { label: "See pricing", href: "/pricing" },
    },
  ],
};

/* ─── Coaches ────────────────────────────────────────────────────────────────────────────── */

const COACHES: SolutionDoc = {
  _type: "solution",
  _id: "solution.coaches",
  slug: "coaches",
  kind: "role",
  title: "Coaches",
  pictogram: "coach",
  summary: "Run the session, not the admin: register, plans and assessments on your phone.",
  seo: {
    title: "Academorix for coaches",
    description:
      "Take the register offline, score skills on each sport's own card, plan sessions and draw drills in Coach Studio, with a guardian copied on every message to a child.",
  },
  sections: [
    {
      _type: "solutionHero",
      _key: "hero",
      tone: "night",
      eyebrow: "For coaches",
      title: "Less clipboard, more coaching",
      titleMark: "more coaching",
      body: "The coach app knows your squads, your sessions and who said they're coming. Take the register pitch-side, even with no signal, and score skills while they're fresh.",
      ctas: [
        { label: "How attendance works", href: "/product/schedule", variant: "secondary" },
        { label: "See Coach Studio", href: "/product/coach-studio", variant: "tertiary" },
      ],
      pictogram: "coach",
      cardLabel: "For coaches",
      highlights: [
        { icon: "checklist", text: "A register that works offline" },
        { icon: "medal", text: "Assessments that update the athlete's card" },
        { icon: "book", text: "Session plans and tactics boards in Coach Studio" },
        { icon: "comments", text: "A guardian copied on every message to a child" },
      ],
      note: "The coach app on iPhone and Android, and the same account in the console on a laptop.",
      shot: shot(
        "coach-home",
        "The coach's Home in the console: today's three sessions with the register to open, what needs the coach, the two teams they coach and the Assistant.",
        "Omar's day: sessions, replies, registers and plans, for his teams only.",
      ),
    },
    {
      _type: "painOutcome",
      _key: "pain",
      eyebrow: "What changes",
      title: "Your evenings back",
      titleMark: "evenings",
      beforeLabel: "Today",
      afterLabel: "With Academorix",
      pairs: [
        {
          pain: "You count heads, then type the register into a group chat later.",
          outcome:
            "Tap each athlete in the app. It saves offline and syncs when you're back in range.",
        },
        {
          pain: "You don't know who is coming until they turn up.",
          outcome:
            "Families reply going or not going, so you plan the session around the real numbers.",
        },
        {
          pain: "Assessment scores live in a notebook nobody else can read.",
          outcome:
            "Scores go onto the athlete's card when you approve them, and families see the progress.",
        },
        {
          pain: "Every session plan starts from a blank page.",
          outcome:
            "Start from your drills and the curriculum block for that age group, then adjust the timings.",
        },
        {
          pain: "Parents message your personal number late at night.",
          outcome: "Messages stay in the app, and every thread with a child copies a guardian.",
        },
      ],
    },
    {
      _type: "jobTour",
      _key: "jobs",
      anchor: "jobs",
      tone: "muted",
      eyebrow: "Your top jobs",
      title: "What coaches do in the app and the console",
      counter: "Job {n} of {total}",
      items: [
        {
          title: "Take the register, signal or not",
          body: "The list starts with everyone who said they're coming. Mark present, late, absent or excused; it saves on the phone and sends when you're back online.",
          bullets: [
            "Works in basements, pools and away grounds",
            "QR passes and NFC wristbands for quick check-in at the gate",
            "Closed registers keep their history when the schedule changes",
          ],
          shot: shot(
            "coach-register-offline",
            "A coach's register with no connection: two marks saved on the phone, waiting to send, and the register submits once the phone is online",
            "No signal at the pool: marks wait on the phone and send later.",
          ),
        },
        {
          title: "Score skills on the sport's own card",
          body: "Rate the attributes your sport uses, from first touch to work rate, or lane times for swimmers. Ratings stay drafts until you approve and share them.",
          bullets: [
            "Attributes shaped by each sport, not by football",
            "A short note for the family, if you want one",
            "Earlier terms stay as they were",
          ],
          shot: shot(
            "coach-assess",
            "Assessing a group: a keyboard grid of ratings for each athlete with the change since last term, drafts until the coach approves and shares.",
            "Families keep last term's card until the coach approves.",
            "coming",
          ),
        },
        {
          title: "Plan the session in minutes",
          body: "Pick drills for the squad, set the time for each part and check it fits the session. Everyone coaching that group sees the same plan.",
          bullets: [
            "Warm-up, drill, game and cool-down on one timeline",
            "The objective of the session in one line",
            "Shared with the assistant coaches on the session",
          ],
          shot: shot(
            "coach-session-plan",
            "A session plan in Coach Studio for U12 Girls: the objective, a 75-minute timeline of warm-up, drill, game and cool-down that fits the session, and each block with its drill and timing",
            "Start from your drills, set the timings, share it with the coaches on the session.",
          ),
        },
        {
          title: "Show it on the board",
          body: "Draw the drill on a pitch, court, pool or mat with players, passes and runs, then open it on the touchline from the app.",
          bullets: [
            "Boards for each sport's own surface",
            "Two coaches can work on one board at once",
            "Attach the board to a block of the session plan",
          ],
          shot: shot(
            "coach-board",
            "A Coach Studio board on a 9-a-side pitch: a 4 v 4 pressing drill in a 30 by 30 metre zone, with passes, runs and a dribble drawn as arrows",
            "Draw a drill once, play it step by step, share it with the team.",
          ),
        },
      ],
    },
    {
      _type: "roleRules",
      _key: "safe",
      anchor: "safe",
      tone: "night",
      eyebrow: "Safe by design",
      title: "Rules that protect children, and coaches",
      lede: "Two rules are built into the coach app on every plan. Nobody has to remember them.",
      items: [
        {
          title: "A guardian on every thread",
          body: "When a coach writes to an athlete under 18, a guardian is copied, and the thread says so. Coaches can't open a one-to-one chat with a child, and staff can't delete messages.",
          shot: shot(
            "coach-thread",
            "A staff thread with an athlete under 18: the guardian is copied and a notice says so",
            "A guardian is copied on every staff thread with a child.",
          ),
        },
        {
          title: "The medical card, only on duty",
          body: "A coach sees the medical card and emergency plan of athletes in their session from 30 minutes before to 30 minutes after. Every open is logged, and the family can see who opened it.",
          shot: shot(
            "coach-medical-locked",
            "A coach's phone outside the session window: the medical card is locked and opens 30 minutes before the session",
            "Locked until 30 minutes before the coach's session.",
          ),
        },
      ],
    },
    {
      _type: "featureGrid",
      _key: "also",
      eyebrow: "Also for coaches",
      title: "The rest of the coaching week",
      lede: "The coach app speaks your sport: lanes and sets for swimmers, belts and gradings for karate, courts and ladders for tennis.",
      columns: 4,
      items: [
        {
          title: "Match day",
          body: "Score the match live from the touchline. Families who follow the team get the result.",
          icon: "flag",
        },
        {
          title: "No double booking",
          body: "A coach can't be booked in two places at once, across branches. A clash goes to approvals.",
          icon: "calendar",
        },
        {
          title: "Two academies, one sign-in",
          body: "Coach at two academies with one account. Each academy sees only its own teams.",
          icon: "persons",
        },
        {
          title: "Arabic, English and Russian",
          body: "The app and the console in Arabic, right to left, English or Russian. Each coach picks.",
          icon: "globe",
        },
      ],
    },
    {
      _type: "faq",
      _key: "faq",
      eyebrow: "Coach questions",
      title: "Asked on the touchline",
      structuredData: true,
      items: [
        {
          q: "What happens if I have no signal?",
          a: "The register and assessments save on your phone and send automatically once you're back online. Nothing is lost if the app closes.",
        },
        {
          q: "Can I see an athlete's medical notes?",
          a: "You see the medical card and emergency plan of the athletes in your session, from 30 minutes before it starts to 30 minutes after it ends. Every open is recorded, and the family can see who opened it. Clinical notes stay with the academy's medical staff.",
        },
        {
          q: "Can I message an athlete directly?",
          a: "You can write to athletes in your teams in the app. When the athlete is under 18, a guardian is copied on the thread and the thread says so. Staff can't delete messages.",
        },
        {
          q: "Do I have to use my own phone?",
          a: "The app runs on iOS and Android. Academies can also use a shared tablet at the venue with each coach signing in.",
        },
        {
          q: "I coach at two academies. Do I need two accounts?",
          a: "No. One sign-in shows both, and each academy only sees its own squads and records.",
        },
      ],
    },
    {
      _type: "cta",
      _key: "cta",
      title: "Give your coaches the app",
      body: "We'll set up a demo squad so your coaches can try the register, assessments and Coach Studio.",
      primary: { label: "Book a demo", href: "/demo" },
      secondary: { label: "See the coaching tour", href: "/product/coaching" },
    },
  ],
};

/* ─── Families ───────────────────────────────────────────────────────────────────────────── */

const FAMILIES: SolutionDoc = {
  _type: "solution",
  _id: "solution.families",
  slug: "families",
  kind: "role",
  title: "Families",
  pictogram: "guardian",
  summary: "Every child, one account, safe pickup. Free for families.",
  seo: {
    title: "Academorix for families",
    description:
      "One free account for all your children: their week, one-tap replies, one-time pickup codes, player cards, payments and a log of every staff member who opened your child's data.",
  },
  sections: [
    {
      _type: "solutionHero",
      _key: "hero",
      tone: "night",
      eyebrow: "For families",
      title: "Their whole week, in your pocket",
      titleMark: "whole week",
      body: "Training times, match days, gradings and fees for every child, in one app. Tell the coach who's coming in one tap, and see how they're getting on.",
      ctas: [
        { label: "How safe pickup works", href: "/safety#pickup", variant: "secondary" },
        { label: "Share this page with your academy", href: "#start", variant: "tertiary" },
      ],
      pictogram: "guardian",
      cardLabel: "For families",
      highlights: [
        { icon: "persons", text: "Every child, every sport, one account" },
        { icon: "key", text: "A one-time code for whoever collects" },
        { icon: "wallet", text: "Invoices, wallet credit and Apple Pay, with receipts" },
        { icon: "eye", text: "A log of every staff member who opened your child's data" },
      ],
      note: "Free for families. Your academy sends the invite.",
      shot: shot(
        "family-team",
        "The family app: the U10 Boys team space with Saturday's friendly, Going and Can't make it buttons, 12 going so far, and the coach's post about last week's win.",
        "Reply for each child in one tap. The coach sees it on the register.",
      ),
    },
    {
      _type: "painOutcome",
      _key: "pain",
      eyebrow: "What changes",
      title: "Less chasing, more cheering",
      titleMark: "cheering",
      beforeLabel: "Today",
      afterLabel: "With Academorix",
      pairs: [
        {
          pain: "Three children, three group chats, and a timetable on the fridge.",
          outcome:
            "One week view for every child, whatever sport they play and wherever they train.",
        },
        {
          pain: "You message the coach to say your child can't make it, and hope they see it.",
          outcome:
            "Reply going or can't make it for each session. The coach sees it on the register.",
        },
        {
          pain: "Anyone who says they're family can collect at the gate.",
          outcome: "Only people you approve can collect, with a one-time code for each pickup.",
        },
        {
          pain: "Bank transfers with the child's name in the reference.",
          outcome: "Pay by card, Apple Pay or Google Pay, and see every receipt in one place.",
        },
        {
          pain: "You never know who looked at your child's medical notes.",
          outcome: "The app shows every staff member who opened them, when, and why.",
        },
      ],
    },
    {
      _type: "jobTour",
      _key: "jobs",
      anchor: "jobs",
      tone: "muted",
      eyebrow: "Your top jobs",
      title: "What families do in the app",
      counter: "Job {n} of {total}",
      items: [
        {
          title: "Plan the week for every child",
          body: "Add each of your children once. See their teams, sessions and coaches together, and reply for each child in one tap.",
          bullets: [
            "A reminder before each session, and news when plans change",
            "Pinned announcements stay at the top",
            "One account across academies",
          ],
          shot: shot(
            "family-week",
            "The family app's week for two children: football and karate sessions from Monday to Sunday, each with the child, the place and the reply, and one still waiting for an answer.",
            "Every child's week in one list, whatever they play.",
          ),
        },
        {
          title: "Pick up safely",
          body: "Choose who may collect each child. Send a one-time code to whoever is collecting today, and get a notification the moment your child is handed over.",
          bullets: [
            "Add a one-off collector for today only",
            "Each code works once and expires the same day",
            "Coaches see who is approved, nothing else",
          ],
          shot: shot(
            "family-pickup",
            "The family app shows a one-time pickup code for the person collecting, with the time it expires.",
            "Families send a one-time code to whoever collects. It works once.",
          ),
        },
        {
          title: "Pay without the chasing",
          body: "Pay invoices by card, Apple Pay or Google Pay, and keep every receipt. Credit from a cancelled session sits in your family wallet and is used first.",
          bullets: [
            "Prices you see include any VAT your academy charges",
            "One paying guardian per membership; the other sees everything read-only",
            "Pause or cancel a membership in the app, if your academy allows it",
          ],
          shot: shot(
            "family-payments",
            "The family app's payments: one invoice due with Apple Pay, wallet credit used first, and paid invoices with their receipts.",
            "Pay by card, Apple Pay or Google Pay, and keep every receipt.",
          ),
        },
        {
          title: "See how they're getting on",
          body: "When the coach shares a new player card, it arrives in the app with the reasons it changed. The card follows your child's sport.",
          bullets: [
            "Ratings, lane times or belts, depending on the sport",
            "Earlier cards are kept, so you can see the progress",
            "Only you and your child's coaches see it",
          ],
          shot: shot(
            "family-card",
            "The family app opens a child's new player card from their coach, with the week, payments and family in the tab bar.",
            "A new card from the coach, with the reasons it changed.",
          ),
        },
      ],
    },
    {
      _type: "featureRow",
      _key: "who-viewed",
      anchor: "who-viewed",
      flip: true,
      eyebrow: "Who viewed my child's data",
      title: "Every look is logged, and you can read the log",
      body: "Each time a coach, the medical team or the office opens your child's medical card, photos or an incident report, the app shows who it was, when, and the reason they gave.",
      checks: [
        "On every plan, for every family",
        "Safeguarding reads stay with the safeguarding lead, as the law asks",
        "Ask the academy about any line from the same screen",
      ],
      shot: shot("who-viewed", WHO_VIEWED_ALT, "Families read the same log the academy keeps."),
    },
    {
      _type: "featureRow",
      _key: "consent",
      anchor: "consent",
      tone: "muted",
      eyebrow: "Consent centre",
      title: "Your yes and no, in one place",
      body: "Photos, marketing, medical sharing and Academorix AI each have their own switch. Change one and the academy's system follows at once, with a record of who answered and when.",
      checks: [
        "No photo consent: your child is blurred in team photos",
        "No marketing to children, ever; offers go only to adults who said yes",
        "Each guardian's answer is kept, and one guardian's no is enough for photos",
      ],
      shot: shot(
        "family-consent",
        "The family app's consent centre for one child: photos off, marketing off, medical sharing on, Academorix AI not given, and registration consents with who answered and when.",
        "Every yes and no in one place, with who answered and when.",
      ),
    },
    {
      _type: "featureGrid",
      _key: "also",
      eyebrow: "Also in the family app",
      title: "Everything else the week needs",
      columns: 4,
      items: [
        {
          title: "Team community",
          body: "Posts, results and photos from your child's team, and polls the coach sets. Families can't post unless the academy allows it.",
          icon: "persons",
        },
        {
          title: "Messages with the coach",
          body: "Write to your child's coaches in the app. When a coach writes to your child, you are copied.",
          icon: "comments",
        },
        {
          title: "Match alerts",
          body: "Kick-off, the score and the result, from the coach's phone on the touchline.",
          icon: "bell",
        },
        {
          title: "Free for families",
          body: "The app costs families nothing. You only pay the fees your academy sets.",
          icon: "flag",
        },
      ],
    },
    {
      _type: "featureRow",
      _key: "arabic",
      anchor: "arabic",
      tone: "night",
      flip: true,
      eyebrow: "English and العربية",
      title: "Right to left, done properly",
      body: "Each guardian picks Arabic, English or Russian. Layout, navigation and numbers mirror correctly, and both guardians can read the app in their own language.",
      checks: [
        "Arabic, English and Russian on every screen of the family app",
        "Dates and prices in Western digits, as families expect",
        "Messages from the academy arrive in the language it wrote them in",
      ],
      shot: shot(
        "family-arabic",
        "The family app in Arabic, right to left: the wallet with plan sessions left this cycle, credits by expiry date and a booked skills clinic.",
        "The same app in Arabic, right to left, numbers included.",
      ),
    },
    {
      _type: "solutionSteps",
      _key: "start",
      anchor: "start",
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
          body: "Your children, their teams and the week ahead are waiting. Reply to the next session.",
        },
      ],
      note: "Academorix is chosen by academies. If yours doesn't use it yet, share this page with them.",
    },
    {
      _type: "faq",
      _key: "faq",
      tone: "muted",
      eyebrow: "Family questions",
      title: "What families ask",
      structuredData: true,
      items: [
        {
          q: "Does the app cost anything?",
          a: "No. The app is free for families. You only pay the fees your academy sets, and the prices you see include any VAT your academy charges.",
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
          a: "You, the academy's medical staff, and your child's coach while on duty for a session with your child, from 30 minutes before to 30 minutes after. Every open is recorded and shown to you in the app. Families never see other children's details.",
        },
        {
          q: "Where is our data kept?",
          a: "Personal data is stored in the UAE. The one exception is Academorix AI: if your academy turns it on and you give consent for your child, AI requests are processed in the EU or the US.",
        },
      ],
    },
    {
      _type: "cta",
      _key: "cta",
      title: "Want it at your academy?",
      body: "Academorix is chosen by academies. Share this page with yours, or ask them to book a demo.",
      primary: { label: "Book a demo", href: "/demo" },
      secondary: { label: "Read about safety", href: "/safety" },
    },
  ],
};

/* ─── Front desk (new) ───────────────────────────────────────────────────────────────────── */

const FRONT_DESK: SolutionDoc = {
  _type: "solution",
  _id: "solution.front-desk",
  slug: "front-desk",
  kind: "role",
  title: "Front desk",
  pictogram: "attendance",
  summary: "Check-in, visitors and pickup at the busiest hour.",
  seo: {
    title: "Academorix for front desk staff",
    description:
      "Check families in by name, phone or pass, book and take payment for walk-ins, log visitors with badges and escorts, and check every pickup against the family's list.",
  },
  sections: [
    {
      _type: "solutionHero",
      _key: "hero",
      tone: "night",
      eyebrow: "For front desk staff",
      title: "A calm desk at the busiest hour",
      titleMark: "busiest hour",
      body: "Families arriving, a walk-in at the counter and a visitor for the pool. The front desk home shows who is coming, checks people in by name, phone or pass, and puts what needs the desk at the top.",
      ctas: [
        { label: "See the front desk tour", href: "/product/front-desk", variant: "secondary" },
        { label: "Download the desktop app", href: "/download", variant: "tertiary" },
      ],
      pictogram: "attendance",
      cardLabel: "For front desk",
      highlights: [
        { icon: "qr", text: "Check-in by name, phone number or pass" },
        { icon: "card", text: "Walk-ins booked and paid at the desk" },
        { icon: "personsLock", text: "Visitors logged, badged and escorted" },
        { icon: "key", text: "Pickup checked against the family's list" },
      ],
      note: "Front desk staff see what the desk needs: arrivals, balances to collect and the pickup list. Medical and safeguarding detail stays with the people allowed to see it.",
      shot: shot(
        "desk-home",
        "The front desk home for Noor at Downtown Sports Park: live figures, the Assistant, check-in by name, phone or pass, three things that need the desk and who is arriving now",
        "Noor's desk at 16:18: who is arriving, what needs her, and check-in by name, phone or pass.",
      ),
    },
    {
      _type: "painOutcome",
      _key: "pain",
      eyebrow: "What changes",
      title: "From paper lists to one screen",
      titleMark: "one screen",
      beforeLabel: "Today",
      afterLabel: "With Academorix",
      pairs: [
        {
          pain: "A printed list for each session, with names crossed out in pen.",
          outcome:
            "Arrivals for every session in one list, checked in by name, phone number or a scanned pass.",
        },
        {
          pain: "A parent asks to try a session and the desk takes a phone number on a sticky note.",
          outcome: "Book the guest, record the visitor terms and take the payment in four steps.",
        },
        {
          pain: "Cash goes in a drawer and the total is worked out at closing time.",
          outcome:
            "Every payment has a receipt, and the till is counted and closed in the console.",
        },
        {
          pain: "Nobody knows which visitors are still on site.",
          outcome: "A visitor log with badges, escorts near children and a sign-out for everyone.",
        },
        {
          pain: "Anyone can say they are collecting a child.",
          outcome:
            "The desk checks the one-time code and the family's pickup list before a child leaves.",
        },
      ],
    },
    {
      _type: "jobTour",
      _key: "jobs",
      anchor: "jobs",
      tone: "muted",
      eyebrow: "Your top jobs",
      title: "What the front desk does in the console",
      counter: "Job {n} of {total}",
      items: [
        {
          title: "Check people in at 16:30",
          body: "Arrivals for the session about to start, who is already in training, and who has been collected. Type a name or a phone number, or scan a QR pass or an NFC wristband.",
          bullets: [
            "The same check-in on the desk, a kiosk or the coach's phone",
            "A lost wristband is replaced without losing history",
            "An unpaid balance shows at check-in, so the desk can collect it",
          ],
          shot: shot(
            "desk-checkin",
            "Check-in and reception for one branch: expected, on site and picked up today, arrivals for the session about to start and athletes in session with their pickup",
            "Arrivals for the next session and who is still in training, with pickup checked at the gate.",
          ),
        },
        {
          title: "Book walk-ins and take the payment",
          body: "A visiting child books one session without joining a team. The guardian agrees the visitor terms, the desk shows the price with VAT, and takes cash or sends a card link.",
          bullets: [
            "The place is held while the guardian pays by card",
            "A receipt by email for every payment",
            "The till is counted and closed at the end of the day",
          ],
          shot: shot(
            "desk-walk-in",
            "Booking a walk-in guest at the desk, step 4 of 4: the guardian, the visitor terms she agreed to, Saturday's tennis session with 2 places left, the price with VAT, and cash taken at the desk with the change to give.",
            "A walk-in books one session, agrees the visitor terms and pays at the desk.",
          ),
        },
        {
          title: "Know who is on site, and why",
          body: "Log a visitor with a name and a reason, give them the next free badge and sign them out when they leave. Anyone going where children are needs a staff escort.",
          bullets: [
            "Names only: no phone or ID numbers",
            "Names are redacted 30 days after sign-out",
            "Day passes sold at the desk, with places left for each",
          ],
          shot: shot(
            "desk-visitors",
            "The visitor log: one contractor near minors without an escort, a guided tour with an escort, a spectator and a contractor on site for over 8 hours",
            "Visitors near children always have an escort, or the desk hears about it.",
          ),
        },
        {
          title: "A screen for the waiting area",
          body: "Sessions on now and next, today's attendance and any notice, on a screen in reception. It names coaches by first name and never names a child.",
          bullets: [
            "A notice for a closed pitch or a moved session",
            "Shows the academy's own crest and name",
            "Changes between today, this week and notices",
          ],
          status: "coming",
          shot: shot(
            "desk-reception",
            "A reception wall screen: sessions on now and next, with today's attendance at 73 percent and a notice that Pitch 2 is closed. Coming",
            "Sessions, attendance and notices for families waiting in reception.",
            "coming",
          ),
        },
        {
          title: "A station only your staff can unlock",
          body: "Turn a desk computer into a check-in station. It locks itself when nobody uses it, and a staff PIN or a passkey unlocks it again.",
          bullets: [
            "The PIN works only on a station an admin registered",
            "A PIN is never a way to sign in from another device",
            "Five wrong PINs lock that person out of the station",
          ],
          status: "coming",
          shot: shot(
            "desk-station",
            "A locked check-in station: choose who is working, then enter a six-digit PIN on the number pad, or use a passkey. Coming",
            "Staff unlock the station with their own PIN or a passkey.",
            "coming",
          ),
        },
      ],
    },
    {
      _type: "featureRow",
      _key: "gate",
      anchor: "gate",
      tone: "night",
      eyebrow: "How the desk protects children",
      title: "The desk keeps the gate safe",
      body: "The desk checks the one-time code and the family's pickup list. If the person is not on it, the child stays with the coach until a guardian answers.",
      checks: [
        "A visitor going to the pool deck or the pitch needs a member of staff with them",
        "The station locks after a few minutes without use",
        "Pickup and check-in are on every plan, never metered",
      ],
      shot: shot(
        "desk-pickup",
        "The pickup check at the desk: a six-digit one-time code, the named collector on the family's list, and a button to release the child.",
        "A code works once, for one named person, until a set time.",
      ),
    },
    {
      _type: "featureGrid",
      _key: "hardware",
      tone: "muted",
      eyebrow: "Works with",
      title: "The desktop app and your hardware",
      lede: "The Academorix desktop app for Mac and Windows runs the console, the check-in station and the schedule in their own windows.",
      columns: 4,
      items: [
        {
          title: "Printing without a dialog",
          body: "Receipts on an 80 mm roll, visitor badges, A5 slips and A4 invoices, each to the printer you pick.",
          icon: "file",
        },
        {
          title: "Scanners",
          body: "A USB or Bluetooth scanner reads QR passes straight into check-in.",
          icon: "qr",
        },
        {
          title: "Passes and wristbands",
          body: "QR passes and NFC wristbands at the gate, for athletes and day passes.",
          icon: "card",
        },
        {
          title: "Or a browser",
          body: "The same desk works in a browser, with printing through the print dialog.",
          icon: "console",
        },
      ],
      link: { label: "Download the desktop app", href: "/download" },
    },
    {
      _type: "faq",
      _key: "faq",
      eyebrow: "Front desk questions",
      title: "Asked at the counter",
      structuredData: true,
      items: [
        {
          q: "Can the front desk see medical notes?",
          a: "No. The desk sees that an athlete has a medical flag, so it can call the coach or the medical team. The card itself is for the coach on duty, medical staff and the family.",
        },
        {
          q: "Does the desk see the academy's money?",
          a: "The desk sees the balance of the family in front of it, takes the payment and closes its own till. Revenue, payouts and payroll stay with owners and finance staff.",
        },
        {
          q: "What if the person collecting isn't on the list?",
          a: "The child stays with the coach. The desk asks a guardian from the screen, and the guardian can add a one-off collector for today in the family app.",
        },
        {
          q: "Do we need special hardware?",
          a: "No. The desk works in a browser on any computer. The desktop app for Mac and Windows adds printing without a dialog, and a USB or Bluetooth scanner reads QR passes.",
        },
        {
          q: "Can two people work the desk at once?",
          a: "Yes. Each person works under their own account, so every check-in, payment and visitor sign-in records who did it.",
        },
      ],
    },
    {
      _type: "cta",
      _key: "cta",
      title: "See the desk with your own academy",
      body: "We set up a practice academy with your branches and sessions, then walk your front desk team through a busy hour.",
      primary: { label: "Book a demo", href: "/demo" },
      secondary: { label: "See pricing", href: "/pricing" },
    },
  ],
};

/* ─── Medical staff (new) ────────────────────────────────────────────────────────────────── */

const MEDICAL_STAFF: SolutionDoc = {
  _type: "solution",
  _id: "solution.medical-staff",
  slug: "medical-staff",
  kind: "role",
  title: "Medical staff",
  pictogram: "exam",
  summary: "Health records only the right people open.",
  seo: {
    title: "Academorix for medical staff",
    description:
      "One medical profile per athlete, clearances with reminders, injuries and a staged return to play. Coaches see status words, never a diagnosis, and every open is logged.",
  },
  sections: [
    {
      _type: "solutionHero",
      _key: "hero",
      tone: "night",
      eyebrow: "For medical staff",
      title: "Health records, kept close",
      titleMark: "kept close",
      body: "Medical profiles, clearances, injuries and return to play in one place, for the academy's medical team. Coaches get the status they need to pick a team, and every read is logged.",
      ctas: [
        { label: "How we protect health data", href: "/safety#medical", variant: "secondary" },
        { label: "Read the trust centre", href: "/trust", variant: "tertiary" },
      ],
      pictogram: "exam",
      cardLabel: "For medical staff",
      highlights: [
        { icon: "heartPulse", text: "One medical profile per athlete" },
        { icon: "clock", text: "Clearances with reminders before they expire" },
        { icon: "checklist", text: "Injuries and a staged return to play" },
        { icon: "eye", text: "Every open logged, and shown to the family" },
      ],
      note: "Medical staff is a restricted role. Owners and admins don't get it by default, and can't read clinical notes.",
      shot: shot(
        "medical-list",
        "Medical and clearances in the console for medical staff: 3 injured, 2 cleared to return, 4 clearances expired and 9 with none on file, and a list of athletes with their status and the note coaches see.",
        "Dr Leila Farouk's list: status, clearance and the note coaches see.",
      ),
    },
    {
      _type: "painOutcome",
      _key: "pain",
      eyebrow: "What changes",
      title: "From a folder in the office to one record",
      titleMark: "one record",
      beforeLabel: "Today",
      afterLabel: "With Academorix",
      pairs: [
        {
          pain: "Health forms in a folder in the office, and a photocopy in the coach's bag.",
          outcome:
            "One medical profile per athlete, opened only by medical staff, the family and the coach on duty.",
        },
        {
          pain: "A coach picks an injured child for Saturday because nobody told them.",
          outcome:
            "The roster says Injured or Cleared to return, and the coach never sees the diagnosis.",
        },
        {
          pain: "The return after a head knock is decided on the touchline.",
          outcome:
            "A seven-stage return-to-play plan, with a medical clearance and the guardian's sign-off before contact.",
        },
        {
          pain: "Clearances expire and nobody notices until an inspection.",
          outcome:
            "Reminders 30, 14 and 7 days before. On the day it expires, the athlete can't be selected.",
        },
        {
          pain: "Nobody can say who read a child's medical notes.",
          outcome:
            "Every open is recorded with a name and a reason, and the family sees it in the app.",
        },
      ],
    },
    {
      _type: "jobTour",
      _key: "jobs",
      anchor: "jobs",
      tone: "muted",
      eyebrow: "Your top jobs",
      title: "What medical staff do in the console",
      counter: "Job {n} of {total}",
      items: [
        {
          title: "Keep one health record per athlete",
          body: "The emergency plan, medical card, contacts, immunisations, clinical notes and clearances, together. Guardians keep the medical card up to date from the family app.",
          bullets: [
            "Clinical notes for medical staff only, even owners can't open them",
            "The emergency plan is read first",
            "Not kept on a device after it is closed",
          ],
          shot: shot(
            "medical-profile",
            "A medical profile open for medical staff: a notice that the open is logged with the reason the guardians will see, then the emergency plan, medical card, contacts, immunisations, clinical notes for medical staff only, and the clearance. The medical lines are blurred here.",
            "Medical staff see the whole profile, and every open is logged with a reason.",
          ),
        },
        {
          title: "Record injuries and clearances",
          body: "Each entry is a diagnosis, a treatment, a restriction, a scan or a letter. The restriction is the only part coaches see.",
          bullets: [
            "Pre-participation clearances with a reference and dates",
            "Reminders to medical staff at 30, 14, 7 and 0 days",
            "Linked to the incident report the family signed",
          ],
          shot: shot(
            "medical-injuries",
            "An athlete's clearances and injuries: an open injury from 6 Nov whose diagnosis, treatment and letter are for medical staff only, a restriction coaches see, the pre-participation clearance and a return to play not yet recorded. The medical lines are blurred here.",
            "Each entry says who sees it. Coaches get the restriction, never the diagnosis.",
          ),
        },
        {
          title: "Bring them back step by step",
          body: "A suspected concussion starts a return-to-play plan. Each stage needs 24 hours without symptoms, and full contact needs a written medical clearance.",
          bullets: [
            "Seven stages, from rest to match play",
            "The guardian signs off in the family app",
            "Coaches see the current stage, not the medical detail",
          ],
          shot: shot(
            "medical-return",
            "A return-to-play plan at stage 5 of 7, non-contact training, with four stages completed, a medical clearance needed before full contact and the guardian's sign-off in the family app. What started it is blurred here.",
            "Seven stages, a clearance before contact, and the family signs off.",
          ),
        },
        {
          title: "Tell coaches only what they need",
          body: "Coaches see Available, Injured, Cleared to return or Clearance expired, with the restriction you wrote. Owners and admins see status and clearances.",
          bullets: [
            "Status words, never a diagnosis",
            "The medical card opens for the on-duty coach, 30 minutes either side of the session",
            "Selection warns when a clearance has lapsed",
          ],
          shot: shot(
            "medical-views",
            "Two other people's views: a coach's selection list with status words and a coach-safe restriction, and an owner who sees the status and the clearance with a notice that the full profile is for medical staff, guardians and the on-duty coach.",
            "Coaches see status words. Owners and admins see status and clearances, never clinical notes.",
          ),
        },
      ],
    },
    {
      _type: "featureRow",
      _key: "logged",
      anchor: "logged",
      flip: true,
      eyebrow: "Every read is logged",
      title: "Who opened it, when, and why",
      body: "Every open of a medical profile is recorded in the audit log with the person and the reason. Reads by staff appear in the family's Who viewed list in the app.",
      checks: [
        "On every plan, never switched off",
        "The reason is asked for before a profile opens",
        "Audit reveals of health data need their own permission and are logged too",
      ],
      shot: shot(
        "who-viewed",
        WHO_VIEWED_ALT,
        "The family sees each open: who, when and the reason given.",
      ),
    },
    {
      _type: "featureGrid",
      _key: "rules",
      tone: "night",
      eyebrow: "How health data is kept",
      title: "Rules the system keeps, so you don't have to",
      columns: 3,
      items: [
        {
          title: "Its own database",
          body: "Health records sit apart from the rest of the academy's data. Other parts of the system get status words only.",
          icon: "database",
        },
        {
          title: "A restricted role",
          body: "Medical staff is a role an owner gives on purpose. It is never part of owner or admin.",
          icon: "personsLock",
        },
        {
          title: "Never in a notification",
          body: "Reminders and alerts name the kind of thing, never a condition or a medicine.",
          icon: "bell",
        },
        {
          title: "Out of analytics",
          body: "Health data never reaches product analytics or crash reports.",
          icon: "eyeOff",
        },
        {
          title: "Not kept on devices",
          body: "A profile isn't cached on a phone or a laptop after it is closed.",
          icon: "phone",
        },
        {
          title: "Stored in the UAE",
          body: "Personal data, health records included, is stored in the UAE.",
          icon: "shield",
        },
      ],
    },
    {
      _type: "faq",
      _key: "faq",
      tone: "muted",
      eyebrow: "Medical questions",
      title: "Asked by the medical team",
      structuredData: true,
      items: [
        {
          q: "Can the owner read clinical notes?",
          a: "No. Clinical notes are for medical staff only. Owners and admins see status words and clearances, and can't reach the notes through an export or a report.",
        },
        {
          q: "What does a coach see during a session?",
          a: "The medical card and emergency plan of the athletes in their session, from 30 minutes before it starts to 30 minutes after. Outside that window they see status words and the restriction you wrote.",
        },
        {
          q: "Who keeps the medical card up to date?",
          a: "Guardians, from the family app, and adult athletes for themselves. Medical staff keep the rest of the profile: clinical notes, clearances and injuries.",
        },
        {
          q: "Does a parent see the injury record?",
          a: "Guardians see the injury, the return-to-play stage and the restriction, and sign off each return in the family app. Clinical notes stay with medical staff.",
        },
        {
          q: "Where is the data stored?",
          a: "Personal data, health records included, is stored in the UAE. Health records are never sent to Academorix AI, so its one exception, processing in the EU or the US, never applies to them.",
        },
      ],
    },
    {
      _type: "cta",
      _key: "cta",
      title: "Show your medical team",
      body: "We walk your medical staff through a profile, a clearance and a return to play on a practice academy.",
      primary: { label: "Book a demo", href: "/demo" },
      secondary: { label: "Read the trust centre", href: "/trust" },
    },
  ],
};

/* ─── Athletes ───────────────────────────────────────────────────────────────────────────── */

const ATHLETES: SolutionDoc = {
  _type: "solution",
  _id: "solution.athletes",
  slug: "athletes",
  kind: "role",
  title: "Athletes",
  pictogram: "athlete",
  summary: "Your progress card, your goals and your streak, in your own app.",
  seo: {
    title: "Academorix for athletes",
    description:
      "Athletes follow their own progress card, set goals with their coach and keep a training streak, with age-appropriate accounts their academy turns on.",
  },
  sections: [
    {
      _type: "solutionHero",
      _key: "hero",
      tone: "night",
      eyebrow: "For athletes",
      title: "Watch yourself get better",
      titleMark: "better",
      body: "Your own card, rated from real assessments. Goals you set with your coach. A streak for every session you turn up to. Your academy turns athlete accounts on.",
      ctas: [
        { label: "See the sport cards", href: "/sports", variant: "secondary" },
        { label: "What athletes do in the app", href: "#on-your-phone", variant: "tertiary" },
      ],
      pictogram: "athlete",
      cardLabel: "For athletes",
      highlights: [
        { icon: "medal", text: "A progress card shaped by your sport" },
        { icon: "target", text: "Goals you can track week by week" },
        { icon: "bolt", text: "Streaks and badges for turning up" },
      ],
      note: "Accounts for under-13s are managed by a guardian.",
      shot: shot(
        "persona-athlete",
        "The athlete app's Progress: a Gold card rated 77 against the U10 age group, ratings since September and what to work on next",
        "Every athlete gets a card, rated against their age group.",
      ),
    },
    {
      _type: "painOutcome",
      _key: "pain",
      anchor: "your-day",
      eyebrow: "What changes",
      title: "Feedback you can actually see",
      titleMark: "see",
      beforeLabel: "Today",
      afterLabel: "With Academorix",
      pairs: [
        {
          pain: "You get a 'well done' after the session and forget what it was for.",
          outcome:
            "Your coach's scores and notes live on your card, so you know what to work on next.",
        },
        {
          pain: "Goals are something the coach says once at the start of term.",
          outcome:
            "Goals you can see, with progress that fills in from your attendance and assessments.",
        },
        {
          pain: "Nobody notices you have come to every session for a month.",
          outcome: "Your attendance shows week by week, and your coach sees it too.",
        },
        {
          pain: "You find out about a match in a group chat, if you find out at all.",
          outcome:
            "Matches, call-ups and meeting points sit in your calendar, and you reply in one tap.",
        },
        {
          pain: "A certificate ends up in a drawer and a belt is forgotten by the next term.",
          outcome: "Awards, certificates and gradings stay on your record.",
        },
      ],
    },
    {
      _type: "jobTour",
      _key: "jobs",
      anchor: "on-your-phone",
      tone: "muted",
      eyebrow: "Your top jobs",
      title: "What athletes do in the app",
      counter: "Job {n} of {total}",
      phoneCard: true,
      items: [
        {
          title: "Check your card",
          body: "Your overall rating and each attribute, with what changed since the last assessment and a note from your coach.",
          bullets: [
            "Attributes from your own sport",
            "Rated by your coach and from real tests, never by other players",
            "Test and wearable suggestions wait for your coach to approve them",
            "Last term's card stays as it was",
          ],
          shot: shot(
            "athlete-card",
            "The athlete app card: Gold tier, overall 77 against the U14 age group, six ratings and a note from the coach.",
            "Your card, the change since last time and your coach's note.",
          ),
        },
        {
          title: "Set goals and hit them",
          body: "Add your own goals or agree them with your coach. Attendance and assessment goals fill in by themselves.",
          bullets: [
            "Personal goals and coach goals side by side",
            "Progress bars that move as you train",
            "Nudges that only praise",
            "Guardians can see goals for younger athletes",
          ],
          shot: shot(
            "athlete-goals",
            "The athlete app goals screen: three goals with progress bars, one filled in from attendance, one set with the coach and one of the athlete's own.",
            "Three goals: one from attendance, one from your coach, one of your own.",
          ),
        },
        {
          title: "Know your week, and answer for yourself",
          body: "Training, matches and results in one calendar. Reply in one tap when your guardian allows it, and your coach sees it on the register.",
          bullets: [
            "Match call-ups with the away venue and meeting point",
            "A reminder before every session",
            "Your week in your phone's calendar",
            "Arabic right to left, English and Russian",
          ],
          shot: shot(
            "athlete-week",
            "The athlete app week: Thursday training marked going, Saturday's away friendly with a call-up, a meeting point and Going and Can't make it buttons.",
            "Say going or can't make it. The coach sees it on the register.",
          ),
        },
        {
          title: "Keep what you earn",
          body: "Awards, certificates and gradings stay on your record, so a belt or a certificate is never lost in a drawer.",
          bullets: [
            "Awards and certificates your academy issues",
            "Gradings and promotions: belts and stripes",
            "Pathways with levels and reviews",
            "Medals, badges and a trophy shelf",
          ],
          bulletStatus: [{ text: "Medals, badges and a trophy shelf", status: "coming" }],
          shot: shot(
            "athlete-record",
            "The athlete app record: an award, a certificate and a belt grading, with the trophy shelf marked as coming.",
            "Your record: an award, a certificate and a grading.",
          ),
        },
      ],
    },
    {
      _type: "sportTiles",
      _key: "sports",
      eyebrow: "Made for your sport",
      title: "A card that speaks your sport",
      titleMark: "sport",
      lede: "Football gets a rating card, swimming a lane card with times, karate a belt card. Whatever you play, the words and the attributes are yours.",
      items: [
        {
          name: "Football",
          line: "Rating cards, squads and matches",
          href: "/sports/football",
          tint: "team",
        },
        {
          name: "Swimming",
          line: "Lane cards, sets and galas",
          href: "/sports/swimming",
          tint: "aquatic",
        },
        {
          name: "Tennis",
          line: "Ladders, courts and lessons",
          href: "/sports/tennis",
          tint: "individual",
        },
        {
          name: "Basketball",
          line: "Stat lines, rosters and games",
          href: "/sports/basketball",
          tint: "team",
        },
        {
          name: "Karate",
          line: "Belts, stripes and gradings",
          href: "/sports/karate",
          tint: "combat",
        },
        {
          name: "Volleyball",
          line: "Rating cards, matches on court",
          href: "/sports/volleyball",
          tint: "team",
        },
        {
          name: "Handball",
          line: "Rating cards, squads and matches",
          href: "/sports/handball",
          tint: "team",
        },
        {
          name: "Padel",
          line: "Rating cards, matches on court",
          href: "/sports/padel",
          tint: "individual",
        },
        {
          name: "Athletics",
          line: "Best-time boards and events",
          href: "/sports/athletics",
          tint: "individual",
        },
        {
          name: "Gymnastics",
          line: "Levels and apparatus",
          href: "/sports/gymnastics",
          tint: "youth",
        },
        {
          name: "Any other sport",
          line: "The universal profile, from day one",
          href: "/sports",
          tint: "community",
        },
      ],
    },
    {
      _type: "roleVisibility",
      _key: "privacy",
      tone: "night",
      eyebrow: "Yours to see",
      title: "Seen by the people who help you",
      titleMark: "help",
      lede: "Your card is for you, your guardians and your coaches. Nobody else, and nobody is ever ranked.",
      points: [
        {
          title: "Children are never ranked",
          body: "No public leaderboards and no league tables of players.",
        },
        {
          title: "A guardian stays in the loop",
          body: "Under-13s are added and managed by a guardian, who sees what the athlete sees.",
        },
        {
          title: "The Assistant is for adults",
          body: "Adult athletes can use it once they agree. Under-18 athletes never see it.",
        },
        {
          title: "Wearable data needs a yes",
          body: "Footbar data for football reaches the card only with guardian consent, and only after your coach approves it.",
        },
      ],
      link: { label: "How Academorix protects children", href: "/safety" },
      rows: [
        {
          who: "You",
          body: "Your card, goals, notes and record.",
          chip: "Full view",
          level: "full",
          avatar: "/shots/roles/avatars/zayd.svg",
        },
        {
          who: "Your guardians",
          body: "Everything you see, so they can help. For under-13s they run the account.",
          chip: "Same view",
          level: "shared",
          avatar: "/shots/roles/avatars/fatima.svg",
        },
        {
          who: "Your coaches",
          body: "The card and goals of athletes in their own squads, and only those.",
          chip: "Their squads",
          level: "limited",
          photo: "img-038",
        },
        {
          who: "Other players",
          body: "Never. Cards are not shown to other athletes, and nobody is ranked.",
          chip: "No view",
          level: "none",
        },
      ],
      caption:
        "Official photos with the verified mark are for staff. Athletes and families keep a drawn avatar.",
    },
    {
      _type: "roleChecklist",
      _key: "checklist",
      anchor: "what-you-use",
      eyebrow: "Everything for athletes",
      title: "What you get with an athlete account",
      lede: "Each feature lives on its own page. This is how an athlete sees them, with what comes next marked.",
      groups: [
        {
          title: "Your card",
          items: [
            { text: "One card layout for your sport" },
            { text: "Tiers and a holo finish as you grow" },
            { text: "Flip the card for the detail" },
            { text: "Overall rating against your age group" },
            { text: "Share your card as an image" },
            { text: "Last term's card stays as it was" },
          ],
        },
        {
          title: "Assessments and goals",
          items: [
            { text: "Test grids with norms and personal bests" },
            { text: "A coach's note on every assessment" },
            { text: "Goals you set and goals you agree with your coach" },
            { text: "Attendance and assessment goals that fill in by themselves" },
            { text: "Nudges that only praise" },
            { text: "Suggestions from tests and wearables, approved by your coach first" },
            { text: "Self and peer assessment", status: "coming" },
          ],
        },
        {
          title: "Your week",
          items: [
            { text: "Training, matches and results in one calendar" },
            { text: "Calendar feeds for your phone" },
            { text: "Match call-ups with the away venue and meeting point" },
            { text: "Reply going or can't make it, when your guardian allows" },
            { text: "Reminders before every session" },
            { text: "English, Arabic (right to left) and Russian" },
          ],
        },
        {
          title: "Recognition",
          items: [
            { text: "Awards and certificates on your record" },
            { text: "Gradings and promotions: belts and stripes" },
            { text: "Pathways with levels and reviews" },
            { text: "Football wearables with guardian consent (Footbar)" },
            { text: "Medals, badges and a trophy shelf", status: "coming" },
            { text: "A public certificate check", status: "coming" },
            { text: "Video review of your matches", status: "coming" },
            { text: "Media day portraits", status: "coming" },
          ],
        },
        {
          title: "Privacy and accounts",
          items: [
            { text: "Your card is seen by you, your guardians and your coaches" },
            { text: "Children are never ranked: no leaderboards" },
            { text: "Under-13s are managed by a guardian" },
            { text: "The Assistant is for adult athletes who agree to it" },
            {
              text: "Medical details open only to the people who need them, and every look is logged",
            },
            { text: "Export your data or delete your account" },
          ],
        },
      ],
    },
    {
      _type: "solutionSteps",
      _key: "steps",
      tone: "muted",
      eyebrow: "Getting started",
      title: "Three steps to your card",
      items: [
        {
          title: "Your academy turns it on",
          body: "Athlete accounts are an academy choice. Ask yours, or send them this page.",
        },
        {
          title: "A guardian sets you up, or you accept your invite",
          body: "Under-13s are added by a guardian. Older athletes get an invite.",
        },
        {
          title: "Open the app, see your card",
          body: "Your card, your goals and your week are waiting. Reply to the next session.",
        },
      ],
    },
    {
      _type: "faq",
      _key: "faq",
      anchor: "questions",
      eyebrow: "Athlete questions",
      title: "Asked in the changing room",
      structuredData: true,
      items: [
        {
          q: "How do I get an account?",
          a: "Your academy turns on athlete accounts. Under-13s are added by a guardian, who can see everything the athlete sees.",
        },
        {
          q: "Can other players see my rating?",
          a: "No. Your card is visible to you, your guardians and your coaches. There are no public rankings of children.",
        },
        {
          q: "Can I reply to sessions myself?",
          a: "Yes, if your guardian allows it. Your coach sees your reply straight away.",
        },
        {
          q: "What if I disagree with a score?",
          a: "Talk to your coach. Scores are their judgement from the session, and they can add a note explaining it.",
        },
        {
          q: "Can I use the Assistant?",
          a: "Only if you are 18 or over and you agree to it. Athletes under 18 never see the Assistant.",
        },
        {
          q: "What does it cost me?",
          a: "Nothing. Athlete accounts are free for athletes; your academy chooses whether to turn them on.",
        },
      ],
    },
    {
      _type: "cta",
      _key: "cta",
      tone: "night",
      title: "Want a card of your own?",
      body: "Ask your academy to turn on athlete accounts, or send them this page.",
      primary: {
        label: "Send this page to your academy",
        href: "mailto:?subject=Athlete%20accounts%20on%20Academorix&body=https%3A%2F%2Facademorix.com%2Fsolutions%2Fathletes",
      },
      secondary: { label: "See the sports", href: "/sports" },
    },
  ],
};

export const DOCS: AnyDoc[] = [
  SOLUTIONS_INDEX,
  ACADEMY_OWNERS,
  COACHES,
  FAMILIES,
  FRONT_DESK,
  MEDICAL_STAFF,
  ATHLETES,
];
