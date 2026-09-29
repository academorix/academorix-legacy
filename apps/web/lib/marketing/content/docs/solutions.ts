/**
 * Solution documents: 4 roles + 6 organisation types, served at `/solutions/[slug]`.
 * Owned by the solutions work stream. Every page's copy is its own — only the closing
 * `cta` band follows a shared shape. Figures in `stats` sections are illustrative.
 */
import type { Cta, SolutionDoc } from "../schema";

const DEMO: Cta = { label: "Book a demo", href: "/demo", variant: "primary" };
const STATS_NOTE =
  "Illustrative example figures for a typical academy, not measured results from customers.";

/* ─── Roles ──────────────────────────────────────────────────────────────── */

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
      "Run a sports academy from one console: arrears you can act on, capacity by branch, and staff who only see what they should.",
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
      ctas: [DEMO, { label: "See pricing", href: "/pricing", variant: "secondary" }],
      pictogram: "report",
      cardLabel: "For owners",
      highlights: [
        { icon: "receipt", text: "Arrears grouped by age, with reminders in one click" },
        { icon: "branches", text: "Capacity and attendance for every branch" },
        { icon: "personsLock", text: "Staff access scoped to their branch and squads" },
      ],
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
            "Every invoice is linked to a family and a payment, so arrears are always current.",
        },
        {
          pain: "You find out a branch is full when a family complains.",
          outcome:
            "Capacity by branch and group shows where to open a new session before you lose the family.",
        },
        {
          pain: "Every coach has the same shared login and sees everything.",
          outcome:
            "Each person has their own account, scoped to their branch and squads, with changes logged.",
        },
        {
          pain: "Numbers for the board take a weekend.",
          outcome:
            "Revenue, retention and attendance reports are ready whenever you open the console.",
        },
      ],
    },
    {
      _type: "jobs",
      _key: "jobs",
      eyebrow: "Your top three jobs",
      title: "What owners do in the console",
      items: [
        {
          title: "Collect what you're owed",
          body: "See every unpaid invoice grouped by how late it is. Send polite reminders to the families who need one, and nobody else.",
          bullets: [
            "Due, late and overdue columns that update as families pay",
            "Card, Apple Pay and Google Pay through Stripe",
            "Reminders capped so no family is nagged daily",
          ],
          mockup: "arrearsBoard",
          mockupLabel:
            "Console arrears board with due, late and overdue columns and a send reminders button",
        },
        {
          title: "Fill every branch",
          body: "Places filled per branch and per group, against the capacity you set. Spot the full Saturday session and the empty Tuesday one.",
          bullets: [
            "Capacity set per group, venue and coach ratio",
            "Waiting lists that turn into offers when a place opens",
            "Trends by term so you can plan next season",
          ],
          mockup: "branchCapacity",
          mockupLabel: "Console capacity view: three branches with fill meters and status words",
        },
        {
          title: "Give staff the right access",
          body: "Head coaches, coaches and front desk each get a role. Access follows the branch and squads they work with, and nothing more.",
          bullets: [
            "Roles for head coach, coach, front desk and finance",
            "Medical notes limited to the people who need them",
            "An audit trail of who changed what",
          ],
          mockup: "staffAccess",
          mockupLabel:
            "Console staff list showing each person's role, branch scope and permissions",
        },
      ],
    },
    {
      _type: "stats",
      _key: "numbers",
      tone: "muted",
      eyebrow: "Benefits in numbers",
      title: "What a term could look like",
      items: [
        { value: "6h", label: "admin saved per week on invoicing and reminders" },
        { value: "−40%", label: "fewer invoices over 14 days late" },
        { value: "92%", label: "of places filled across branches" },
        { value: "1", label: "console for every branch" },
      ],
      note: STATS_NOTE,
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
      "Take the register offline, record assessments straight onto the athlete's card and plan sessions from the curriculum, all from the coach app.",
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
        DEMO,
        { label: "How attendance works", href: "/features#schedule", variant: "secondary" },
      ],
      pictogram: "coach",
      cardLabel: "For coaches",
      highlights: [
        { icon: "checklist", text: "A register that works offline" },
        { icon: "medal", text: "Assessments that update the athlete's card" },
        { icon: "book", text: "Session plans built from the curriculum" },
      ],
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
            "Scores go onto the athlete's card as you enter them, and families see the progress.",
        },
        {
          pain: "Every session plan starts from a blank page.",
          outcome: "Start from the curriculum block for that age group and adjust the drills.",
        },
      ],
    },
    {
      _type: "jobs",
      _key: "jobs",
      eyebrow: "Your top three jobs",
      title: "What coaches do in the app",
      items: [
        {
          title: "Take the register, signal or not",
          body: "The list starts with everyone who said they're coming. Mark here, late or absent; it saves on the phone and syncs later.",
          bullets: [
            "Works in basements, pools and away grounds",
            "NFC wristbands and QR passes for quick check-in",
            "The head coach confirms; history never changes when the schedule does",
          ],
          mockup: "offlineRegister",
          mockupLabel:
            "Coach app register for U12 Tuesday, saved offline, with each athlete marked here, late or absent",
        },
        {
          title: "Score skills on the sport's own card",
          body: "Rate the attributes your sport uses, from first touch to work rate. The athlete's card updates when you save.",
          bullets: [
            "Attributes shaped by each sport",
            "A short note for the family, if you want",
            "Earlier terms stay as they were",
          ],
          mockup: "assessmentEntry",
          mockupLabel:
            "Coach app assessment entry: four football attributes scored one to five, with the card rating shown",
        },
        {
          title: "Plan the session in minutes",
          body: "Pick the curriculum block for the squad, set the time for each part and share it with your assistant coaches.",
          bullets: [
            "Blocks with drills and timings",
            "Focus of the session in one line",
            "Shared with everyone coaching that group",
          ],
          mockup: "sessionPlan",
          mockupLabel: "Session plan for a 60-minute U12 session split into four timed blocks",
        },
      ],
    },
    {
      _type: "stats",
      _key: "numbers",
      tone: "muted",
      eyebrow: "Benefits in numbers",
      title: "A coach's week, in examples",
      items: [
        { value: "30s", label: "to take a register for 16 athletes" },
        { value: "0", label: "registers retyped after the session" },
        { value: "3×", label: "more assessments recorded per term" },
        { value: "15 min", label: "to plan a session from the curriculum" },
      ],
      note: STATS_NOTE,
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
          a: "The register and assessments save on your phone and sync automatically once you're back online. Nothing is lost if the app closes.",
        },
        {
          q: "Can I see an athlete's medical notes?",
          a: "If your academy allows it for your role, you see the notes for athletes in your squads, and only those. Every view is recorded.",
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
      body: "We'll set up a demo squad so your coaches can try the register and assessments.",
      primary: { label: "Book a demo", href: "/demo" },
      secondary: { label: "See features", href: "/features" },
    },
  ],
};

const PARENTS: SolutionDoc = {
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
      "One free account for all your children: their week, one-tap replies, safe pickup, progress cards and payments in the Academorix app.",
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
        { label: "Book a demo for your academy", href: "/demo", variant: "primary" },
        { label: "How safe pickup works", href: "/safety", variant: "secondary" },
      ],
      pictogram: "guardian",
      cardLabel: "For families",
      highlights: [
        { icon: "persons", text: "Every child, every sport, one account" },
        { icon: "key", text: "A pickup code that changes every session" },
        { icon: "wallet", text: "Invoices, wallet credit and Apple Pay" },
        { icon: "heartPulse", text: "Medical notes shared only with coaches" },
      ],
      note: "Free for families. Your academy sends the invite.",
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
            "Reply going or can't make it for each session. The coach sees it straight away.",
        },
        {
          pain: "Anyone who says they're family can collect at the gate.",
          outcome:
            "Only guardians you approve can collect, with a code that changes every session.",
        },
        {
          pain: "Bank transfers with the child's name in the reference.",
          outcome: "Pay by card, Apple Pay or Google Pay, and see every receipt in one place.",
        },
      ],
    },
    {
      _type: "jobs",
      _key: "jobs",
      eyebrow: "Your top three jobs",
      title: "What families do in the app",
      items: [
        {
          title: "Plan the week for every child",
          body: "Add each of your children once. See their squads, sessions and coaches together, and reply for each child in one tap.",
          bullets: [
            "A reminder before each session, and news when plans change",
            "Pinned announcements stay at the top",
            "Works across academies with one account",
          ],
          mockup: "familyWeek",
          mockupLabel:
            "Family app week view with three children's sessions colour-coded by sport and going replies",
        },
        {
          title: "Pick up safely",
          body: "Choose who may collect each child. Show the day's code at the gate, and get a notification the moment your child is handed over.",
          bullets: [
            "Add a one-off collector for today only",
            "The code changes every session and expires after pickup",
            "Coaches see who is approved, nothing else",
          ],
          mockup: "pickupCode",
          mockupLabel:
            "Family app pickup screen with a four-digit code and the list of approved collectors",
        },
        {
          title: "Pay without the chasing",
          body: "Pay invoices by card, Apple Pay or Google Pay, and pause or cancel memberships yourself. Credit from a cancelled session sits in your family wallet.",
          bullets: [
            "Wallet credit is used first, automatically",
            "One paying guardian per membership; the other sees everything read-only",
            "Receipts for every payment",
          ],
          mockup: "familyWallet",
          mockupLabel:
            "Family app payments screen with wallet credit, three invoices and a pay with Apple Pay button",
        },
      ],
    },
    {
      _type: "solutionSteps",
      _key: "start",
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
      _type: "stats",
      _key: "numbers",
      eyebrow: "Benefits in numbers",
      title: "A family's term, in examples",
      items: [
        { value: "1", label: "account for every child and every academy" },
        { value: "1 tap", label: "to reply for a session" },
        { value: "0", label: "group chats needed for schedule changes" },
        { value: "AED 0", label: "for families to use the app" },
      ],
      note: STATS_NOTE,
    },
    {
      _type: "faq",
      _key: "faq",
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
          a: "Only your child's coaches, and only if the academy allows it for their role. Families never see other children's details.",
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
      primary: { label: "Book a demo", href: "/demo" },
      secondary: { label: "Read about safety", href: "/safety" },
    },
  ],
};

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
      ctas: [DEMO, { label: "See the sport cards", href: "/sports", variant: "secondary" }],
      pictogram: "athlete",
      cardLabel: "For athletes",
      highlights: [
        { icon: "medal", text: "A progress card shaped by your sport" },
        { icon: "target", text: "Goals you can track week by week" },
        { icon: "bolt", text: "Streaks and badges for turning up" },
      ],
      note: "Accounts for under-13s are managed by a guardian.",
    },
    {
      _type: "painOutcome",
      _key: "pain",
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
          outcome: "Goals you can see, with progress from your attendance and assessments.",
        },
        {
          pain: "Nobody notices you've come to every session for a month.",
          outcome: "Your streak and badges show it, and your coach sees it too.",
        },
      ],
    },
    {
      _type: "jobs",
      _key: "jobs",
      eyebrow: "Your top three jobs",
      title: "What athletes do in the app",
      items: [
        {
          title: "Check your card",
          body: "Your overall rating and each attribute, with what changed since the last assessment and a note from your coach.",
          bullets: [
            "Attributes from your own sport",
            "Rated by your coach, never by other players",
            "Last term's card stays as it was",
          ],
          mockup: "progressCard",
          mockupLabel:
            "Athlete app progress card with an overall rating, four attributes with changes and a coach's note",
        },
        {
          title: "Set goals and hit them",
          body: "Add your own goals or agree them with your coach. Attendance and assessment goals fill in by themselves.",
          bullets: [
            "Personal goals and coach goals side by side",
            "Progress bars that move as you train",
            "Guardians can see goals for younger athletes",
          ],
          mockup: "goals",
          mockupLabel: "Athlete app goals screen with three goals and progress bars",
        },
        {
          title: "Keep your streak",
          body: "Every session you attend adds to your streak. Badges mark the milestones, like your first five sessions or a full month.",
          bullets: [
            "Streaks count sessions attended, not app opens",
            "Missed a session for illness? Your coach can excuse it",
            "No public leaderboards for children",
          ],
          mockup: "streaks",
          mockupLabel:
            "Athlete app streak screen: nine sessions in a row, five weeks of attendance and three badges",
        },
      ],
    },
    {
      _type: "stats",
      _key: "numbers",
      tone: "muted",
      eyebrow: "Benefits in numbers",
      title: "A season, in examples",
      items: [
        { value: "4", label: "assessments on your card each season" },
        { value: "+8", label: "points on your overall rating" },
        { value: "12", label: "sessions in your longest streak" },
        { value: "3", label: "goals completed" },
      ],
      note: STATS_NOTE,
    },
    {
      _type: "faq",
      _key: "faq",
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
      ],
    },
    {
      _type: "cta",
      _key: "cta",
      title: "Want a card of your own?",
      body: "Ask your academy to turn on athlete accounts, or send them this page.",
      primary: { label: "Book a demo", href: "/demo" },
      secondary: { label: "See the sports", href: "/sports" },
    },
  ],
};

/* ─── Organisations ──────────────────────────────────────────────────────── */

const SPORTS_ACADEMIES: SolutionDoc = {
  _type: "solution",
  _id: "solution.sports-academies",
  slug: "sports-academies",
  kind: "organisation",
  title: "Sports academies",
  pictogram: "programme-elite",
  summary: "Multi-branch academies with pathways, trials and one set of books.",
  seo: {
    title: "Academorix for sports academies",
    description:
      "Run a multi-branch sports academy: one view of every branch, a player pathway from foundation to elite, and trials that turn into paid enrolments.",
  },
  sections: [
    {
      _type: "solutionHero",
      _key: "hero",
      tone: "night",
      eyebrow: "For sports academies",
      title: "One academy, every branch",
      titleMark: "every branch",
      body: "Branches keep their own week while the academy keeps one set of prices, policies and books. Players move up a pathway you define, with every step on their record.",
      ctas: [DEMO, { label: "See pricing", href: "/pricing", variant: "secondary" }],
      pictogram: "programme-elite",
      cardLabel: "Sports academies",
      highlights: [
        { icon: "branches", text: "Branches, venues and squads under one account" },
        { icon: "chartLine", text: "A player pathway from foundation to elite" },
        { icon: "flag", text: "Trials that become enrolments" },
      ],
    },
    {
      _type: "painOutcome",
      _key: "pain",
      eyebrow: "What changes",
      title: "Grow without losing grip",
      titleMark: "grip",
      beforeLabel: "Today",
      afterLabel: "With Academorix",
      pairs: [
        {
          pain: "Each branch runs its own spreadsheet with its own prices.",
          outcome: "One academy set-up with branch-level schedules and shared pricing rules.",
        },
        {
          pain: "Promotions to the next age group are decided in a car park.",
          outcome: "A pathway with levels and reviews, recorded on the athlete's history.",
        },
        {
          pain: "Trial requests arrive by phone, form and DM, and half are never followed up.",
          outcome: "Every trial in one list, from request to attended to enrolled and paid.",
        },
      ],
    },
    {
      _type: "jobs",
      _key: "jobs",
      eyebrow: "Top three jobs",
      title: "What academies run on Academorix",
      items: [
        {
          title: "See every branch at once",
          body: "Athletes, attendance and money collected, side by side for each branch, or filtered to one.",
          bullets: [
            "Branch managers see their branch; owners see all",
            "Venues, pitches and pools per branch",
            "Transfers between branches keep the athlete's history",
          ],
          mockup: "multiBranch",
          mockupLabel:
            "Console table comparing three branches by athletes, attendance and money collected",
        },
        {
          title: "Run a player pathway",
          body: "Define stages from foundation to elite, with age bands and the criteria to move up. Head coaches review each promotion.",
          bullets: [
            "Stages and age bands you define",
            "Promotion reviews with the assessment history",
            "Families see the next step, not a ranking",
          ],
          mockup: "pathway",
          mockupLabel:
            "Console pathway with four stages from foundation to elite squad and athlete counts",
        },
        {
          title: "Turn trials into members",
          body: "Trial requests from your website land in one list. Book them into a session, record how it went and send an offer.",
          bullets: [
            "Trial slots in real sessions, within capacity",
            "Offers link straight to registration and payment",
            "See where families drop off",
          ],
          mockup: "trialsFunnel",
          mockupLabel: "Console trials funnel from requests to attended, offered and enrolled",
        },
      ],
    },
    {
      _type: "stats",
      _key: "numbers",
      tone: "muted",
      eyebrow: "Benefits in numbers",
      title: "A multi-branch academy, in examples",
      items: [
        { value: "3", label: "branches run from one console" },
        { value: "38%", label: "of trial requests enrolled and paid" },
        { value: "88%", label: "average attendance across branches" },
        { value: "1 day", label: "to open a new branch in the system" },
      ],
      note: STATS_NOTE,
    },
    {
      _type: "procurement",
      _key: "procurement",
      eyebrow: "Buying Academorix",
      title: "How academies sign up",
      items: [
        {
          icon: "briefcase",
          title: "One subscription, all branches",
          body: "The academy holds the subscription. Branches are added inside it, so there's one contract and one invoice from us.",
        },
        {
          icon: "card",
          title: "Your own Stripe account",
          body: "Family payments go to your academy's Stripe account. You can route payouts per branch if they bank separately.",
        },
        {
          icon: "persons",
          title: "Guided onboarding",
          body: "We import families, athletes and groups from your spreadsheets and set up your first branch with you.",
        },
        {
          icon: "shield",
          title: "Safeguarding built in",
          body: "Guardian-approved pickup and safe collection are part of every plan, and guardians can see who opened their child's record. Business and Enterprise add safeguarding case management and the full staff access log.",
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
      },
    },
    {
      _type: "solutionIntegrations",
      _key: "integrations",
      eyebrow: "Integrations",
      title: "Works with",
      items: [
        {
          name: "Stripe card payments",
          icon: "card",
          status: "live",
          body: "Invoices, memberships and one-off fees paid by card.",
        },
        {
          name: "Apple Pay and Google Pay",
          icon: "wallet",
          status: "live",
          body: "Through Stripe, in the family app.",
        },
        {
          name: "NFC wristbands and QR passes",
          icon: "qr",
          status: "live",
          body: "Fast check-in at busy branches.",
        },
        {
          name: "English and Arabic",
          icon: "globe",
          status: "live",
          body: "Every app in EN and AR, right-to-left included.",
        },
        {
          name: "Website trial form",
          icon: "code",
          status: "planned",
          body: "An embeddable form that sends trial requests straight to your list.",
        },
        {
          name: "Accounting export",
          icon: "file",
          status: "planned",
          body: "Invoices and payouts exported for your accountant.",
        },
      ],
      note: "Planned integrations are on the roadmap, not available today.",
    },
    {
      _type: "faq",
      _key: "faq",
      eyebrow: "Academy questions",
      title: "Asked by academy directors",
      structuredData: true,
      items: [
        {
          q: "Can each branch have different prices?",
          a: "Yes. Prices can be shared across the academy or set per branch, and reports show both.",
        },
        {
          q: "Can a branch manager see other branches?",
          a: "Only if you give them access. By default staff see the branch and squads they work with.",
        },
        {
          q: "Do you support more than one sport?",
          a: "Yes. Each sport keeps its own progress card and terminology. If sport is your whole business, see the multi-sport centres page too.",
        },
      ],
    },
    {
      _type: "cta",
      _key: "cta",
      title: "Put every branch in one place",
      body: "We'll walk through your branches, pathway and trials in a demo.",
      primary: { label: "Book a demo", href: "/demo" },
      secondary: { label: "See pricing", href: "/pricing" },
    },
  ],
};

const CLUBS: SolutionDoc = {
  _type: "solution",
  _id: "solution.clubs",
  slug: "clubs",
  kind: "organisation",
  title: "Clubs",
  pictogram: "programme-team",
  summary: "Squads, fixtures, season memberships and volunteer team managers.",
  seo: {
    title: "Academorix for sports clubs",
    description:
      "Run a club's squads and fixtures, collect season memberships and give volunteer team managers exactly the access they need.",
  },
  sections: [
    {
      _type: "solutionHero",
      _key: "hero",
      tone: "night",
      eyebrow: "For clubs",
      title: "Matchday, sorted by Thursday",
      titleMark: "Thursday",
      body: "Availability for every fixture, season memberships that renew themselves and team managers who can run their squad without seeing the club's books.",
      ctas: [DEMO, { label: "See pricing", href: "/pricing", variant: "secondary" }],
      pictogram: "programme-team",
      cardLabel: "Clubs",
      highlights: [
        { icon: "calendar", text: "Squads and fixtures with availability" },
        { icon: "tag", text: "Season memberships and renewals" },
        { icon: "personsLock", text: "Volunteer access, limited to their team" },
      ],
    },
    {
      _type: "painOutcome",
      _key: "pain",
      eyebrow: "What changes",
      title: "Volunteers, not admins",
      titleMark: "Volunteers",
      beforeLabel: "Today",
      afterLabel: "With Academorix",
      pairs: [
        {
          pain: "Team managers ask 'who's available?' in a chat on Friday night.",
          outcome:
            "Families mark availability for each fixture; the squad picks itself from the list.",
        },
        {
          pain: "Membership renewals mean a treasurer chasing bank transfers for weeks.",
          outcome: "Members renew and pay online, and the treasurer sees who hasn't.",
        },
        {
          pain: "A volunteer needs the whole club spreadsheet to message one team.",
          outcome: "Volunteers see their own team only, with safeguarding checks recorded.",
        },
      ],
    },
    {
      _type: "jobs",
      _key: "jobs",
      eyebrow: "Top three jobs",
      title: "What clubs run on Academorix",
      items: [
        {
          title: "Run squads and fixtures",
          body: "Home and away fixtures for every team, with availability from families and the meet time sent once the squad is picked.",
          bullets: [
            "Availability per fixture: available, out, no reply",
            "Kit, meet time and venue sent to the picked squad",
            "Results and minutes recorded after the match",
          ],
          mockup: "squadsFixtures",
          mockupLabel:
            "Console fixtures for the weekend: three teams with available, out and no-reply counts",
        },
        {
          title: "Collect season memberships",
          body: "Player, social and family memberships, each with a season price. Renewals open on the date you set and members pay online.",
          bullets: [
            "Membership types with their own prices",
            "Renewal reminders to members who haven't renewed",
            "Family add-ons for siblings",
          ],
          mockup: "clubMembership",
          mockupLabel:
            "Console season renewals: 214 of 260 renewed, three membership types and a reminder action",
        },
        {
          title: "Give volunteers the right access",
          body: "Team managers get the app with their squad, fixtures and a way to message their families. Payments and medical notes stay with the club.",
          bullets: [
            "Access limited to their team",
            "Safeguarding check status recorded per volunteer",
            "Access ends when the season does",
          ],
          mockup: "teamManagers",
          mockupLabel:
            "Team manager app screen listing what the volunteer can and can't see, with a verified safeguarding check",
        },
      ],
    },
    {
      _type: "stats",
      _key: "numbers",
      tone: "muted",
      eyebrow: "Benefits in numbers",
      title: "A club season, in examples",
      items: [
        { value: "82%", label: "of members renewed in the first month" },
        { value: "1 day", label: "earlier squad selection each week" },
        { value: "0", label: "spreadsheets shared with volunteers" },
        { value: "12", label: "teams run by volunteer managers" },
      ],
      note: STATS_NOTE,
    },
    {
      _type: "procurement",
      _key: "procurement",
      eyebrow: "Buying Academorix",
      title: "How clubs sign up",
      items: [
        {
          icon: "briefcase",
          title: "Priced for the club",
          body: "One subscription for the club, based on active members. Volunteers and families don't add seats.",
        },
        {
          icon: "receipt",
          title: "The treasurer's view",
          body: "Membership income, outstanding renewals and payouts in one place, ready for the AGM.",
        },
        {
          icon: "shield",
          title: "Volunteer checks",
          body: "Record each volunteer's safeguarding check and expiry date. Access can be withheld until it's valid.",
        },
        {
          icon: "calendar",
          title: "Season-shaped set-up",
          body: "Start at pre-season: we import last season's members and teams so renewals can open straight away.",
        },
      ],
      checklist: {
        heading: "Have these ready",
        items: [
          "Last season's member list",
          "Teams and their managers",
          "Membership types and prices",
          "The club's Stripe account, or we'll help you open one",
        ],
      },
    },
    {
      _type: "solutionIntegrations",
      _key: "integrations",
      eyebrow: "Integrations",
      title: "Works with",
      items: [
        {
          name: "Stripe card payments",
          icon: "card",
          status: "live",
          body: "Season memberships and match fees paid online.",
        },
        {
          name: "Apple Pay and Google Pay",
          icon: "wallet",
          status: "live",
          body: "Quick renewals from the family app.",
        },
        {
          name: "QR passes",
          icon: "qr",
          status: "live",
          body: "Members' passes checked at the clubhouse or gate.",
        },
        {
          name: "English and Arabic",
          icon: "globe",
          status: "live",
          body: "Bilingual clubs, bilingual apps.",
        },
        {
          name: "League fixture import",
          icon: "flag",
          status: "planned",
          body: "Bring fixtures in from league calendars.",
        },
        {
          name: "Calendar feeds",
          icon: "calendar",
          status: "planned",
          body: "Subscribe to a team's fixtures in any calendar app.",
        },
      ],
      note: "Planned integrations are on the roadmap, not available today.",
    },
    {
      _type: "faq",
      _key: "faq",
      eyebrow: "Club questions",
      title: "Asked by club committees",
      structuredData: true,
      items: [
        {
          q: "Do volunteers need to pay for an account?",
          a: "No. Volunteers, families and athletes use the apps for free. The club's subscription covers them.",
        },
        {
          q: "Can adults and juniors be in the same club?",
          a: "Yes. Adult members manage their own accounts; juniors are managed by guardians.",
        },
        {
          q: "What happens at the end of the season?",
          a: "Teams and results are archived with the season. Members roll over to renewal, and volunteer access ends unless you extend it.",
        },
      ],
    },
    {
      _type: "cta",
      _key: "cta",
      title: "Give your committee its weekends back",
      body: "See fixtures, renewals and volunteer access set up for your club.",
      primary: { label: "Book a demo", href: "/demo" },
      secondary: { label: "See pricing", href: "/pricing" },
    },
  ],
};

const SCHOOLS: SolutionDoc = {
  _type: "solution",
  _id: "solution.schools",
  slug: "schools",
  kind: "organisation",
  title: "Schools",
  pictogram: "programme-academic",
  summary: "Term timetables, invoices to the school and multi-coach delivery.",
  seo: {
    title: "Academorix for schools and school sport providers",
    description:
      "Deliver PE and after-school sport to schools: term timetables that skip holidays, invoices to the school, and multi-coach cover with checks recorded.",
  },
  sections: [
    {
      _type: "solutionHero",
      _key: "hero",
      tone: "night",
      eyebrow: "For schools",
      title: "School sport, on the school's terms",
      titleMark: "school's terms",
      body: "For providers who coach in schools, and schools that run their own programmes. Timetables follow the term calendar, the school gets one invoice, and every coach on site is checked.",
      ctas: [DEMO, { label: "Visit the trust center", href: "/trust", variant: "secondary" }],
      pictogram: "programme-academic",
      cardLabel: "Schools",
      highlights: [
        { icon: "calendar", text: "Term timetables that skip holidays" },
        { icon: "receipt", text: "Invoices to the school, with a PO number" },
        { icon: "shield", text: "Multi-coach cover with checks on file" },
      ],
    },
    {
      _type: "painOutcome",
      _key: "pain",
      eyebrow: "What changes",
      title: "Fewer emails to the bursar",
      titleMark: "bursar",
      beforeLabel: "Today",
      afterLabel: "With Academorix",
      pairs: [
        {
          pain: "Coaches turn up on an INSET day because nobody updated the rota.",
          outcome:
            "Sessions follow the school's term dates; holidays and closures are skipped automatically.",
        },
        {
          pain: "Invoices are built by hand each term from coaches' timesheets.",
          outcome:
            "The term invoice is built from sessions delivered, billed to the school with its PO.",
        },
        {
          pain: "A coach is ill and cover is found by phoning round.",
          outcome: "Qualified, checked coaches who are free are suggested, and the school is told.",
        },
      ],
    },
    {
      _type: "jobs",
      _key: "jobs",
      eyebrow: "Top three jobs",
      title: "What school programmes run on Academorix",
      items: [
        {
          title: "Plan the term timetable",
          body: "Set the school's term dates once. Weekly PE, swimming and after-school clubs are scheduled around half-term and exam weeks.",
          bullets: [
            "Year groups and classes as squads",
            "Closures cancel sessions and their charges",
            "The school contact sees the timetable",
          ],
          mockup: "termTimetable",
          mockupLabel:
            "Console term timetable: five weekday sessions by year group and a 12-week bar with half-term skipped",
        },
        {
          title: "Invoice the school, not the families",
          body: "Curriculum sessions are billed to the school on its terms, with a purchase order. After-school clubs can still be paid by families.",
          bullets: [
            "Net 30 or the school's own payment terms",
            "PO numbers on every invoice",
            "School and family billing side by side",
          ],
          mockup: "schoolInvoice",
          mockupLabel:
            "Console invoice to an example school with a PO number, three line items and a term total",
        },
        {
          title: "Cover with checked coaches",
          body: "When a coach is off, see who is qualified for that sport and free at that time, with their checks valid.",
          bullets: [
            "Qualifications and check expiry per coach",
            "Only checked coaches can be assigned",
            "The school contact is notified of the change",
          ],
          mockup: "coachCover",
          mockupLabel:
            "Console cover screen suggesting two qualified coaches for an absent coach's session",
        },
      ],
    },
    {
      _type: "stats",
      _key: "numbers",
      tone: "muted",
      eyebrow: "Benefits in numbers",
      title: "A term in schools, in examples",
      items: [
        { value: "8", label: "schools served from one console" },
        { value: "0", label: "sessions booked on closure days" },
        { value: "1", label: "invoice per school per term" },
        { value: "100%", label: "of coaches on site with valid checks" },
      ],
      note: STATS_NOTE,
    },
    {
      _type: "procurement",
      _key: "procurement",
      eyebrow: "Procurement notes",
      title: "What schools usually ask for",
      items: [
        {
          icon: "calendar",
          title: "Termly or annual terms",
          body: "Subscribe per term or per academic year, aligned to the school calendar rather than the calendar month.",
        },
        {
          icon: "receipt",
          title: "Invoices to the school",
          body: "We invoice by bank transfer with a PO number. Your own invoices to schools carry their PO and payment terms too.",
        },
        {
          icon: "persons",
          title: "Multi-coach delivery",
          body: "Any number of coaches across schools, each seeing only the schools and classes they deliver.",
        },
        {
          icon: "shield",
          title: "Safeguarding checks",
          body: "Record each coach's background check, qualifications and expiry dates. Expired checks block assignment.",
        },
        {
          icon: "lock",
          title: "Data protection",
          body: "Pupil data stays minimal (first name, class, medical notes where needed), and access is logged.",
        },
        {
          icon: "file",
          title: "Supplier paperwork",
          body: "We can complete supplier forms and security questionnaires as part of onboarding.",
        },
      ],
      checklist: {
        heading: "Have these ready",
        items: [
          "The school's term dates",
          "Classes or year groups taking part",
          "The bursar's billing contact and PO process",
          "Coach checks and qualifications",
        ],
      },
    },
    {
      _type: "solutionIntegrations",
      _key: "integrations",
      eyebrow: "Integrations",
      title: "Works with",
      items: [
        {
          name: "Stripe card payments",
          icon: "card",
          status: "live",
          body: "Families pay for after-school clubs by card.",
        },
        {
          name: "Apple Pay and Google Pay",
          icon: "wallet",
          status: "live",
          body: "Through Stripe, for family-paid clubs.",
        },
        {
          name: "English and Arabic",
          icon: "globe",
          status: "live",
          body: "For bilingual schools and families.",
        },
        {
          name: "School MIS roster sync",
          icon: "database",
          status: "planned",
          body: "Class lists synced from the school's information system.",
        },
        {
          name: "Bank transfer reconciliation",
          icon: "receipt",
          status: "planned",
          body: "Match school payments to invoices automatically.",
        },
        {
          name: "Calendar feeds",
          icon: "calendar",
          status: "planned",
          body: "The school's term dates imported from a calendar.",
        },
      ],
      note: "Planned integrations are on the roadmap, not available today.",
    },
    {
      _type: "faq",
      _key: "faq",
      eyebrow: "School questions",
      title: "Asked by heads and bursars",
      structuredData: true,
      items: [
        {
          q: "Can families pay for some sessions and the school for others?",
          a: "Yes. Curriculum sessions can be billed to the school while after-school clubs are paid by families, in the same console.",
        },
        {
          q: "Do pupils need accounts?",
          a: "No. Coaches can run registers from class lists. Families only get accounts if you offer family-paid clubs.",
        },
        {
          q: "Can the school see attendance?",
          a: "Yes. A school contact can be given read-only access to their school's timetable, registers and invoices.",
        },
        {
          q: "Do you hold any certifications?",
          a: "Not yet. We publish what we do today on our trust pages and will say so clearly when that changes.",
        },
      ],
    },
    {
      _type: "cta",
      _key: "cta",
      title: "Bring your school programmes together",
      body: "We'll set up one school's term with you in a demo.",
      primary: { label: "Book a demo", href: "/demo" },
      secondary: { label: "See features", href: "/features" },
    },
  ],
};

const SWIM_SCHOOLS: SolutionDoc = {
  _type: "solution",
  _id: "solution.swim-schools",
  slug: "swim-schools",
  kind: "organisation",
  title: "Swim schools",
  pictogram: "programme-aquatic",
  summary: "Lanes and sets, PB times and level badges.",
  seo: {
    title: "Academorix for swim schools",
    description:
      "Run a swim school: lanes and sets by level, PB times from every gala and level badges families can follow.",
  },
  sections: [
    {
      _type: "solutionHero",
      _key: "hero",
      tone: "night",
      eyebrow: "For swim schools",
      title: "Every lane, every level, every PB",
      titleMark: "every PB",
      body: "Plan the pool by lane and level, record times from every gala, and sign off skills so families see the next badge coming.",
      ctas: [DEMO, { label: "See swimming", href: "/sports/swimming", variant: "secondary" }],
      pictogram: "programme-aquatic",
      cardLabel: "Swim schools",
      highlights: [
        { icon: "layers", text: "Lanes and sets planned by level" },
        { icon: "stopwatch", text: "PB times tracked through the season" },
        { icon: "medal", text: "Level badges with skill sign-off" },
      ],
    },
    {
      _type: "painOutcome",
      _key: "pain",
      eyebrow: "What changes",
      title: "Out of the spreadsheet, into the pool",
      titleMark: "pool",
      beforeLabel: "Today",
      afterLabel: "With Academorix",
      pairs: [
        {
          pain: "The lane plan is a laminated sheet that's wrong by week three.",
          outcome:
            "Lanes, levels and teacher ratios planned in the console, with the set for each lane.",
        },
        {
          pain: "Gala times are typed from a results PDF, if at all.",
          outcome: "Times recorded per swimmer and event, with PBs flagged automatically.",
        },
        {
          pain: "Families ask 'when will she move up?' every week.",
          outcome:
            "Skills are signed off in the app, so families see exactly what's left for the next level.",
        },
      ],
    },
    {
      _type: "jobs",
      _key: "jobs",
      eyebrow: "Top three jobs",
      title: "What swim schools run on Academorix",
      items: [
        {
          title: "Plan lanes and sets",
          body: "Assign each lane a level and a teacher, keep within your ratios and write the set for the squad lanes.",
          bullets: [
            "Pools, lanes and lengths per venue",
            "Capacity per lane by level",
            "Sets shared with the teachers on poolside",
          ],
          mockup: "laneSets",
          mockupLabel:
            "Console pool plan: four lanes by level with swimmer counts and a written set for lane 4",
        },
        {
          title: "Track times and PBs",
          body: "Record times from club nights and galas. PBs are flagged, and swimmers see their season's progress in each event.",
          bullets: [
            "Events by stroke and distance",
            "PBs and changes against the last swim",
            "A season chart per event",
          ],
          mockup: "pbTimes",
          mockupLabel:
            "Family app times screen with three events, two marked PB, and a season chart",
        },
        {
          title: "Award levels and badges",
          body: "Each level has its skills. Teachers sign them off in the app; when the last one is done, the swimmer is ready to move up.",
          bullets: [
            "Your own levels, or a national scheme's names",
            "Sign-off per skill, with the date and teacher",
            "Families see what's next",
          ],
          mockup: "levelBadges",
          mockupLabel:
            "Family app level screen: three of four level-3 skills signed off and a level track",
        },
      ],
    },
    {
      _type: "stats",
      _key: "numbers",
      tone: "muted",
      eyebrow: "Benefits in numbers",
      title: "A swim term, in examples",
      items: [
        { value: "4", label: "lanes planned per pool slot" },
        { value: "1:6", label: "teacher ratio kept on every lane" },
        { value: "120", label: "PBs recorded in a season" },
        { value: "−50%", label: "fewer 'when will they move up?' messages" },
      ],
      note: STATS_NOTE,
    },
    {
      _type: "procurement",
      _key: "procurement",
      eyebrow: "Buying Academorix",
      title: "How swim schools sign up",
      items: [
        {
          icon: "pin",
          title: "Pools you hire",
          body: "Set up venues you own or hire by the hour. Pool time you don't use isn't scheduled.",
        },
        {
          icon: "calendar",
          title: "Term blocks or rolling",
          body: "Sell lessons in term blocks, or as a rolling monthly membership. Both can run side by side.",
        },
        {
          icon: "persons",
          title: "Teachers and assistants",
          body: "Teachers, assistants and lifeguards each have a role, with qualification expiry dates recorded.",
        },
        {
          icon: "heartPulse",
          title: "Medical notes on poolside",
          body: "Relevant notes, like asthma or epilepsy, are shown to the swimmer's teachers, and only to them.",
        },
      ],
      checklist: {
        heading: "Have these ready",
        items: [
          "Pools, lanes and times you use",
          "Your levels and their skills",
          "Teacher ratios per level",
          "Swimmer and family export",
        ],
      },
    },
    {
      _type: "solutionIntegrations",
      _key: "integrations",
      eyebrow: "Integrations",
      title: "Works with",
      items: [
        {
          name: "Stripe card payments",
          icon: "card",
          status: "live",
          body: "Term blocks and monthly memberships paid by card.",
        },
        {
          name: "Apple Pay and Google Pay",
          icon: "wallet",
          status: "live",
          body: "Swimmers’ families pay term blocks with a tap, through Stripe.",
        },
        {
          name: "NFC wristbands",
          icon: "qr",
          status: "live",
          body: "Waterproof check-in at the pool door.",
        },
        {
          name: "English and Arabic",
          icon: "globe",
          status: "live",
          body: "Every app in EN and AR.",
        },
        {
          name: "Timing system import",
          icon: "stopwatch",
          status: "planned",
          body: "Bring gala results in from electronic timing files.",
        },
        {
          name: "Meet entries export",
          icon: "file",
          status: "planned",
          body: "Export entries for galas run by other clubs.",
        },
      ],
      note: "Planned integrations are on the roadmap, not available today.",
    },
    {
      _type: "faq",
      _key: "faq",
      eyebrow: "Swim school questions",
      title: "Asked on poolside",
      structuredData: true,
      items: [
        {
          q: "Can we use a national learn-to-swim scheme's levels?",
          a: "You can name levels and skills to match the scheme you teach. We don't claim endorsement by any scheme.",
        },
        {
          q: "Can teachers use the app with wet hands?",
          a: "Registers and sign-offs are big-target taps, and the app works offline for pools with poor signal.",
        },
        {
          q: "Do make-up lessons work?",
          a: "Yes. A missed lesson can become wallet credit or a make-up slot in another class with space.",
        },
      ],
    },
    {
      _type: "cta",
      _key: "cta",
      title: "Plan your pool in the console",
      body: "Bring your levels and timetable; we'll set up a lane plan in the demo.",
      primary: { label: "Book a demo", href: "/demo" },
      secondary: { label: "See swimming", href: "/sports/swimming" },
    },
  ],
};

const MULTI_SPORT_CENTRES: SolutionDoc = {
  _type: "solution",
  _id: "solution.multi-sport-centres",
  slug: "multi-sport-centres",
  kind: "organisation",
  title: "Multi-sport centres",
  pictogram: "programme-community",
  summary: "Per-sport programmes, shared venues and one family account.",
  seo: {
    title: "Academorix for multi-sport centres",
    description:
      "Run football, swimming, tennis and martial arts under one roof: per-sport programmes, shared venues without clashes and one bill per family.",
  },
  sections: [
    {
      _type: "solutionHero",
      _key: "hero",
      tone: "night",
      eyebrow: "For multi-sport centres",
      title: "Many sports, one front desk",
      titleMark: "one front desk",
      body: "Each sport keeps its own levels, cards and coaches. The centre shares venues without double-booking, and families see one account and one bill.",
      ctas: [DEMO, { label: "Browse sports", href: "/sports", variant: "secondary" }],
      pictogram: "programme-community",
      cardLabel: "Multi-sport centres",
      highlights: [
        { icon: "layers", text: "A programme per sport, each with its own card" },
        { icon: "pin", text: "Shared halls, pools and courts without clashes" },
        { icon: "home", text: "One family account across every sport" },
      ],
    },
    {
      _type: "painOutcome",
      _key: "pain",
      eyebrow: "What changes",
      title: "One centre, not five businesses",
      titleMark: "One centre",
      beforeLabel: "Today",
      afterLabel: "With Academorix",
      pairs: [
        {
          pain: "Each sport uses different software, or none.",
          outcome: "Every sport in one console, each with its own terms and progress card.",
        },
        {
          pain: "Two sports booked the same hall because nobody could see both diaries.",
          outcome: "One venue calendar across sports, with clashes flagged before they happen.",
        },
        {
          pain: "A family with three children gets three bills and three logins.",
          outcome: "One account, one bill, and a sibling discount applied automatically.",
        },
      ],
    },
    {
      _type: "jobs",
      _key: "jobs",
      eyebrow: "Top three jobs",
      title: "What multi-sport centres run on Academorix",
      items: [
        {
          title: "Run a programme per sport",
          body: "Football, swimming, tennis and karate each get their own groups, levels and progress card, managed by that sport's head coach.",
          bullets: [
            "Sport-specific cards: ratings, times, ladders, belts",
            "Head coach per sport",
            "Centre-wide reports across all of them",
          ],
          mockup: "sportProgrammes",
          mockupLabel: "Console programmes grouped by four sports with group counts and card types",
        },
        {
          title: "Share venues without clashes",
          body: "Halls, pools and courts on one calendar. When a session would overlap another sport's booking, you see it and move it.",
          bullets: [
            "Venue calendar by hour",
            "Clash warnings with suggested alternatives",
            "Private hire alongside programmes",
          ],
          mockup: "venueClash",
          mockupLabel:
            "Console venue calendar for Wednesday with sessions by hour and one clash flagged",
        },
        {
          title: "Bill families once",
          body: "Children in different sports appear on one family bill. Sibling and multi-sport discounts apply by rule, not by hand.",
          bullets: [
            "One family, one payment",
            "Discount rules across sports",
            "Each sport's revenue still reported separately",
          ],
          mockup: "familyBundle",
          mockupLabel:
            "Family app bill for three children in three sports with a sibling discount and one total",
        },
      ],
    },
    {
      _type: "stats",
      _key: "numbers",
      tone: "muted",
      eyebrow: "Benefits in numbers",
      title: "A multi-sport term, in examples",
      items: [
        { value: "4", label: "sports run from one console" },
        { value: "0", label: "double-booked venues" },
        { value: "1", label: "bill per family" },
        { value: "27%", label: "of families in more than one sport" },
      ],
      note: STATS_NOTE,
    },
    {
      _type: "procurement",
      _key: "procurement",
      eyebrow: "Buying Academorix",
      title: "How centres sign up",
      items: [
        {
          icon: "briefcase",
          title: "One subscription for the centre",
          body: "All sports under one plan. Adding a sport doesn't add a contract.",
        },
        {
          icon: "chart",
          title: "Revenue by sport",
          body: "Reports split income by sport and venue, so each programme's lead sees their numbers.",
        },
        {
          icon: "pin",
          title: "Venues set up once",
          body: "Halls, pools and courts are shared resources that every sport books from.",
        },
        {
          icon: "persons",
          title: "Staff across sports",
          body: "Coaches who teach two sports have one account and see both schedules.",
        },
      ],
    },
    {
      _type: "solutionIntegrations",
      _key: "integrations",
      eyebrow: "Integrations",
      title: "Works with",
      items: [
        {
          name: "Stripe card payments",
          icon: "card",
          status: "live",
          body: "One family bill across sports, paid by card.",
        },
        {
          name: "Apple Pay and Google Pay",
          icon: "wallet",
          status: "live",
          body: "One tap pays for every child’s sport, through Stripe.",
        },
        {
          name: "NFC wristbands and QR passes",
          icon: "qr",
          status: "live",
          body: "One pass for every sport at the front desk.",
        },
        {
          name: "English and Arabic",
          icon: "globe",
          status: "live",
          body: "Every app in EN and AR.",
        },
        {
          name: "Door access control",
          icon: "key",
          status: "planned",
          body: "Passes that open the right doors at the right times.",
        },
        {
          name: "Point of sale",
          icon: "tag",
          status: "planned",
          body: "Café and kit sales on the same family account.",
        },
      ],
      note: "Planned integrations are on the roadmap, not available today.",
    },
    {
      _type: "faq",
      _key: "faq",
      eyebrow: "Centre questions",
      title: "Asked by centre managers",
      structuredData: true,
      items: [
        {
          q: "Can each sport have its own term dates?",
          a: "Yes. Swimming can run rolling monthly while football runs in terms, in the same centre.",
        },
        {
          q: "Which sports have their own progress card?",
          a: "Football, swimming, tennis, basketball, martial arts, gymnastics and athletics have sport cards today; others use a general card.",
        },
        {
          q: "Can a coach work across sports?",
          a: "Yes. One account shows every sport they coach, with access to each set separately.",
        },
      ],
    },
    {
      _type: "cta",
      _key: "cta",
      title: "Bring every sport under one roof",
      body: "We'll set up two of your sports and a shared venue in the demo.",
      primary: { label: "Book a demo", href: "/demo" },
      secondary: { label: "Browse sports", href: "/sports" },
    },
  ],
};

const GYMS: SolutionDoc = {
  _type: "solution",
  _id: "solution.gyms-and-activity-centres",
  slug: "gyms-and-activity-centres",
  kind: "organisation",
  title: "Gyms & activity centres",
  pictogram: "programme-individual",
  summary: "Class timetables, capacity and waitlists, memberships and passes.",
  seo: {
    title: "Academorix for gyms and activity centres",
    description:
      "Run kids' and family classes: a bookable timetable, capacity and waitlists that fill themselves, and memberships and class passes checked at the door.",
  },
  sections: [
    {
      _type: "solutionHero",
      _key: "hero",
      tone: "night",
      eyebrow: "For gyms & activity centres",
      title: "Full classes, happy door staff",
      titleMark: "Full classes",
      body: "Families book classes from the app, waitlists fill cancelled places on their own, and passes are checked with a tap at the door.",
      ctas: [DEMO, { label: "See pricing", href: "/pricing", variant: "secondary" }],
      pictogram: "programme-individual",
      cardLabel: "Gyms & activity centres",
      highlights: [
        { icon: "calendar", text: "A bookable class timetable" },
        { icon: "persons", text: "Capacity, ratios and waitlists" },
        { icon: "qr", text: "Memberships and class passes at the door" },
      ],
    },
    {
      _type: "painOutcome",
      _key: "pain",
      eyebrow: "What changes",
      title: "No more empty spots in full classes",
      titleMark: "full classes",
      beforeLabel: "Today",
      afterLabel: "With Academorix",
      pairs: [
        {
          pain: "Classes are 'full' but three children don't turn up.",
          outcome:
            "Cancellations free the place and the first family on the waitlist gets an offer.",
        },
        {
          pain: "Front desk checks a paper list and a punch card.",
          outcome: "A QR pass or wristband tap shows the membership and classes left.",
        },
        {
          pain: "Ratios are guessed on the day.",
          outcome: "Capacity is set from the coach ratio, and bookings stop when it's reached.",
        },
      ],
    },
    {
      _type: "jobs",
      _key: "jobs",
      eyebrow: "Top three jobs",
      title: "What gyms and activity centres run on Academorix",
      items: [
        {
          title: "Publish a bookable timetable",
          body: "Families see today's classes with places left and book in one tap. Full classes offer the waitlist instead.",
          bullets: [
            "Recurring classes by day and time",
            "Age limits on each class",
            "Booking windows you control",
          ],
          mockup: "classTimetable",
          mockupLabel:
            "Family app class timetable for Wednesday with four classes, book buttons and a waitlist",
        },
        {
          title: "Keep classes full and safe",
          body: "Capacity follows the number of coaches and the ratio for the age group. When someone cancels, the waitlist is offered the place.",
          bullets: [
            "Ratios per age group",
            "Automatic offers with a time limit to accept",
            "No overbooking, ever",
          ],
          mockup: "capacityWaitlist",
          mockupLabel:
            "Console class view: 12 of 12 places filled, a ratio of one to six and a three-person waitlist",
        },
        {
          title: "Sell memberships and passes",
          body: "Monthly unlimited, 10-class passes or drop-ins. Passes are checked at the door and count down automatically.",
          bullets: [
            "Memberships, packs and drop-ins",
            "Expiry dates and pause rules",
            "QR passes and NFC wristbands",
          ],
          mockup: "passes",
          mockupLabel:
            "Family app pass screen: a 10-class pass with four classes left and a QR code for the door",
        },
      ],
    },
    {
      _type: "stats",
      _key: "numbers",
      tone: "muted",
      eyebrow: "Benefits in numbers",
      title: "A month of classes, in examples",
      items: [
        { value: "96%", label: "of class places used" },
        { value: "70%", label: "of cancelled places refilled from the waitlist" },
        { value: "3s", label: "to check a pass at the door" },
        { value: "0", label: "punch cards" },
      ],
      note: STATS_NOTE,
    },
    {
      _type: "procurement",
      _key: "procurement",
      eyebrow: "Buying Academorix",
      title: "How centres sign up",
      items: [
        {
          icon: "briefcase",
          title: "Monthly, cancel any time",
          body: "A monthly subscription based on active members, with no long contract.",
        },
        {
          icon: "tag",
          title: "Your products, your prices",
          body: "Memberships, packs and drop-ins are set up with your prices, taxes and expiry rules.",
        },
        {
          icon: "qr",
          title: "Door hardware",
          body: "Use a phone or tablet to scan QR passes, or NFC wristbands for faster check-in.",
        },
        {
          icon: "shield",
          title: "Waivers and consent",
          body: "Families accept your terms and waivers when they sign up, and you can see who has.",
        },
      ],
    },
    {
      _type: "solutionIntegrations",
      _key: "integrations",
      eyebrow: "Integrations",
      title: "Works with",
      items: [
        {
          name: "Stripe card payments",
          icon: "card",
          status: "live",
          body: "Memberships renew and packs are bought by card.",
        },
        {
          name: "Apple Pay and Google Pay",
          icon: "wallet",
          status: "live",
          body: "One-tap purchases in the family app.",
        },
        {
          name: "NFC wristbands and QR passes",
          icon: "qr",
          status: "live",
          body: "Check-in at the door with a tap or a scan.",
        },
        {
          name: "English and Arabic",
          icon: "globe",
          status: "live",
          body: "Every app in EN and AR.",
        },
        {
          name: "Website booking widget",
          icon: "code",
          status: "planned",
          body: "Your timetable, bookable from your own website.",
        },
        {
          name: "Party and private hire",
          icon: "calendar",
          status: "planned",
          body: "Birthday parties and hire slots on the same calendar.",
        },
      ],
      note: "Planned integrations are on the roadmap, not available today.",
    },
    {
      _type: "faq",
      _key: "faq",
      eyebrow: "Centre questions",
      title: "Asked at the front desk",
      structuredData: true,
      items: [
        {
          q: "Can adults book too?",
          a: "Yes. Adults manage their own accounts, and guardians book for their children from the same app.",
        },
        {
          q: "What happens when a pass runs out?",
          a: "The family is told before it runs out and can buy another in the app. At the door, the scan shows it has expired.",
        },
        {
          q: "Can members pause their membership?",
          a: "Yes, within the pause rules you set, such as a maximum number of weeks per year.",
        },
      ],
    },
    {
      _type: "cta",
      _key: "cta",
      title: "Fill every class",
      body: "See your timetable, waitlists and passes set up in a demo.",
      primary: { label: "Book a demo", href: "/demo" },
      secondary: { label: "See pricing", href: "/pricing" },
    },
  ],
};

export const SOLUTIONS: SolutionDoc[] = [
  ACADEMY_OWNERS,
  COACHES,
  PARENTS,
  ATHLETES,
  SPORTS_ACADEMIES,
  CLUBS,
  SCHOOLS,
  SWIM_SCHOOLS,
  MULTI_SPORT_CENTRES,
  GYMS,
];
