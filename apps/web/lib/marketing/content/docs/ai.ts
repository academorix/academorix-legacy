/**
 * AI (coming soon) page documents. Owned by the AI work stream.
 *
 * Nothing here is live: every surface is badged "Coming soon" (or "Later" for video), all
 * names are first names only and every number is an illustrative example.
 */
import type { AiTeaserSection, PageDoc } from "../schema";

const ASSISTANT_OPTIONS = [
  { id: "coach", label: "Coach assistant" },
  { id: "owner", label: "Academy assistant" },
  { id: "athlete", label: "Athlete assistant" },
  { id: "parent", label: "Parent summaries" },
  { id: "video", label: "Video analysis (later)" },
];

export const AI_PAGES: PageDoc[] = [
  {
    _type: "page",
    _id: "page-ai",
    slug: "ai",
    path: "/ai",
    title: "Academorix Intelligence",
    seo: {
      title: "Academorix Intelligence: AI for sports academies (coming soon)",
      description:
        "Coming soon: explainable insights and assistants for coaches, academy owners, athletes and parents, built on the data your academy already records. Humans decide. Join the waitlist.",
    },
    sections: [
      {
        _type: "hero",
        _key: "ai-hero",
        tone: "night",
        eyebrow: "Academorix Intelligence",
        badge: "Coming soon",
        title: "Coaching insight, explained",
        titleMark: "explained",
        body: "Academorix Intelligence turns what your academy already records (attendance, assessments, times and notes) into insights a coach can check, drafts a human approves, and digests families actually read. It isn't live yet. We're building it in the open, and you can shape it.",
        pattern: "grid",
        visual: "none",
        ctas: [
          { label: "Join the waitlist", href: "#waitlist", variant: "primary" },
          { label: "See how it works", href: "#engine", variant: "secondary" },
        ],
        bullets: [
          "Humans decide",
          "Every insight shows its data",
          "Child data never trains outside models",
        ],
      },
      {
        _type: "aiEngine",
        _key: "ai-engine",
        anchor: "engine",
        eyebrow: "The engine",
        title: "From records you keep to insight you can check",
        titleMark: "you can check",
        lede: "Only what the academy already records goes in. What comes out is a suggestion with its reasons attached, never a decision.",
        badge: "Coming soon",
        inputsLabel: "What goes in",
        inputs: [
          { label: "Assessments", icon: "checklist" },
          { label: "Attendance and RSVP", icon: "calendar" },
          { label: "Training load", icon: "pulse", note: "Session effort" },
          { label: "Match and event stats", icon: "flag" },
          { label: "Swim times and PBs", icon: "stopwatch" },
          { label: "Coach notes", icon: "file" },
          { label: "Payments", icon: "wallet" },
          { label: "Video", icon: "video", note: "Consented athletes only", later: true },
        ],
        analysisLabel: "What it looks at",
        analysis: [
          { label: "Progress trends per attribute", icon: "chartLine" },
          { label: "Strengths and focus areas", icon: "target" },
          { label: "Improvement vs own history", icon: "chart", note: "Velocity, not ranking" },
          { label: "Age-group benchmarks", icon: "persons", note: "Anonymised" },
          { label: "Load and readiness warnings", icon: "warning" },
          { label: "Drop-out risk", icon: "alert" },
        ],
        guardrail:
          "Never a medical diagnosis. Anything health-related points to a qualified person.",
        outputsLabel: "What comes out",
        outputs: [
          { label: "Explainable insights", icon: "bulb", note: "Each one shows its data" },
          { label: "Development-plan suggestions", icon: "graduation" },
          { label: "Digests", icon: "mail", note: "Weekly, per role" },
          { label: "Drafts a human approves", icon: "check" },
        ],
        example: {
          insight: "Omar may need a check-in before Thursday.",
          basedOn:
            "attendance fell 30% in 4 weeks (10 → 7 sessions) and two RSVPs went unanswered.",
        },
        note: "Illustrative example. Nothing here is live yet.",
      },
      {
        _type: "assistantShowcase",
        _key: "ai-coach",
        anchor: "coach-assistant",
        eyebrow: "Assistant 1 of 4",
        assistant: "coach",
        name: "Coach assistant",
        audience: "For coaches",
        badge: "Coming soon",
        title: "Walk in with a plan",
        titleMark: "a plan",
        summary:
          "Before every session, the coach assistant builds a plan from your curriculum and the team's weakest attributes, flags who needs attention, and drafts the parent update you'd have written anyway. Nothing leaves until you approve it.",
        capabilities: [
          {
            title: "Session plans",
            body: "From the curriculum plus the team's weakest attributes this block.",
            icon: "book",
          },
          {
            title: "Drill suggestions",
            body: "Swaps for the space, numbers and age group you actually have.",
            icon: "target",
          },
          {
            title: "Voice to notes",
            body: "Speak after the session; it fills session notes and assessment entries for you to check.",
            icon: "mic",
          },
          {
            title: "Who needs attention",
            body: "A short digest before each session, with the reason beside every name.",
            icon: "bell",
          },
          {
            title: "Parent-update drafts",
            body: "Written in your voice. You edit or approve before anything is sent.",
            icon: "comments",
          },
        ],
        guardrails: [
          "Drafts only: the coach approves every message",
          "No automated selection or grading",
        ],
        mockupSide: "end",
        caption: "Illustrative preview. First names only, example data.",
      },
      {
        _type: "assistantShowcase",
        _key: "ai-owner",
        anchor: "academy-assistant",
        eyebrow: "Assistant 2 of 4",
        assistant: "owner",
        name: "Academy assistant",
        audience: "For owners and directors",
        badge: "Coming soon",
        title: "Ask your academy a question",
        titleMark: "a question",
        tone: "muted",
        summary:
          "Type the question you'd ask your operations lead and get an answer as a table, with the data it used. Forecasts flag the families likely to leave and the invoices likely to slip, early enough to do something kind about it.",
        capabilities: [
          {
            title: "Plain-language questions",
            body: '"Which teams are under 70% attendance this month?" answered as a table.',
            icon: "search",
          },
          {
            title: "Churn forecasts",
            body: "Families showing early signs of leaving, with the signals behind each.",
            icon: "chartLine",
          },
          {
            title: "Arrears forecasts",
            body: "Invoices likely to go overdue, so reminders go out before they do.",
            icon: "receipt",
          },
          {
            title: "Capacity and pricing insight",
            body: "Where classes are full, where they're thin, and what that means for a term.",
            icon: "layers",
          },
          {
            title: "Weekly business report",
            body: "Revenue, attendance and sign-ups in one page every Monday.",
            icon: "file",
          },
        ],
        guardrails: [
          "No automated pricing decisions about children",
          "Only sees what your role may see",
        ],
        mockupSide: "start",
        caption: "Illustrative preview. Example teams and numbers.",
      },
      {
        _type: "assistantShowcase",
        _key: "ai-athlete",
        anchor: "athlete-assistant",
        eyebrow: "Assistant 3 of 4",
        assistant: "athlete",
        name: "Athlete assistant",
        audience: "For athletes",
        badge: "Coming soon",
        title: "Know what to work on next",
        titleMark: "next",
        summary:
          'Age-appropriate goals, drills to do at home and a clear "what to work on next", all drawn from the athlete\'s own assessments. Younger athletes get a structured mode with choices, not an open chat.',
        capabilities: [
          {
            title: "Personal goals",
            body: "Small, specific and set against the athlete's own history, never a teammate's.",
            icon: "flag",
          },
          {
            title: "Home drills",
            body: "Short drills that need no equipment and no adult supervision to be safe.",
            icon: "home",
          },
          {
            title: "What to work on next",
            body: "One focus at a time, with the assessment it came from.",
            icon: "target",
          },
          {
            title: "Motivation",
            body: "Streaks and personal bests, not leaderboards.",
            icon: "medal",
          },
        ],
        guardrails: [
          "No open chat for under-13s: a structured mode with choices",
          "Guardrails on topics, tone and time of day",
          "Coaches and guardians can see what it suggested",
        ],
        mockupSide: "end",
        caption: "Illustrative preview. Switch between the 13+ and under-13 modes.",
      },
      {
        _type: "assistantShowcase",
        _key: "ai-parent",
        anchor: "parent-summaries",
        eyebrow: "Assistant 4 of 4",
        assistant: "parent",
        name: "Parent summaries",
        audience: "For parents and guardians",
        badge: "Coming soon",
        title: "One weekly digest per child",
        titleMark: "per child",
        tone: "muted",
        summary:
          "Attendance, progress, the coach's notes in plain words, next week's sessions and anything due, in one short digest per child. In English or Arabic, whichever the family reads.",
        capabilities: [
          {
            title: "Attendance and progress",
            body: "What happened this week, against the child's own last month.",
            icon: "chart",
          },
          {
            title: "Coach notes, summarised",
            body: "The gist of what the coach wrote, with a link to the full note.",
            icon: "comments",
          },
          {
            title: "Upcoming sessions",
            body: "Next week's times and venues, with RSVP in one tap.",
            icon: "calendar",
          },
          {
            title: "Payments due",
            body: "What's due and when. No surprises at the gate.",
            icon: "wallet",
          },
          {
            title: "English ⇄ Arabic",
            body: "Each family reads the digest in their language, laid out right to left where needed.",
            icon: "globe",
          },
        ],
        mockupSide: "start",
        caption: "Illustrative preview. Switch the digest between English and Arabic.",
      },
      {
        _type: "assistantShowcase",
        _key: "ai-video",
        anchor: "video-analysis",
        eyebrow: "Later",
        assistant: "video",
        name: "Video analysis",
        audience: "For coaches and consented athletes",
        badge: "Later",
        title: "Video analysis, with consent first",
        titleMark: "consent first",
        summary:
          "After the assistants, video: automatic highlights, pose and technique metrics, and swim stroke rate. It only ever runs for athletes whose guardians have given consent, and never on anyone else in frame.",
        capabilities: [
          {
            title: "Highlights",
            body: "Key moments clipped from a match or session.",
            icon: "video",
          },
          {
            title: "Pose and technique metrics",
            body: "Angles and timings a coach can compare week to week.",
            icon: "chartLine",
          },
          {
            title: "Swim stroke rate",
            body: "Strokes per minute and splits per length.",
            icon: "stopwatch",
          },
        ],
        guardrails: ["Consented athletes only", "Guardians can withdraw consent at any time"],
        mockupSide: "end",
        caption: "Illustrative preview. Abstract figure, example metrics.",
      },
      {
        _type: "aiPrinciples",
        _key: "ai-principles",
        anchor: "principles",
        tone: "night",
        eyebrow: "Principles",
        title: "The rules it's built to",
        titleMark: "built to",
        lede: "These hold before a single feature ships, and they don't change with the plan you're on.",
        items: [
          {
            title: "Humans decide",
            body: "No automated selection, grading or pricing decisions about children. The assistant suggests; a person chooses.",
            icon: "person",
          },
          {
            title: "Explainable",
            body: "Every insight shows the data it used, so a coach can check it and disagree with it.",
            icon: "eye",
          },
          {
            title: "Permission-scoped",
            body: "An assistant only sees what its user may see. A coach's assistant knows their teams, not the academy's accounts.",
            icon: "personsLock",
          },
          {
            title: "Never trains outside models",
            body: "Child data is never used to train third-party models.",
            icon: "shield",
          },
          {
            title: "In-region processing",
            body: "Your academy's data is processed in its hosting region.",
            icon: "server",
          },
          {
            title: "Academy-level opt-out",
            body: "An academy can switch Academorix Intelligence off entirely, and everything else keeps working.",
            icon: "eyeOff",
          },
        ],
      },
      {
        _type: "aiWaitlist",
        _key: "ai-waitlist",
        anchor: "waitlist",
        eyebrow: "Waitlist",
        title: "Help us build it",
        body: "Join the waitlist and tell us which assistant you'd use first. Early members get previews, and a say in what we build next.",
        points: [
          "Early previews before general release",
          "A short call with the team, if you'd like one",
          "No newsletters unless you ask",
        ],
        roles: [
          { id: "owner", label: "Owner or director" },
          { id: "coach", label: "Coach" },
          { id: "admin", label: "Admin or finance" },
          { id: "parent", label: "Parent or guardian" },
          { id: "other", label: "Something else" },
        ],
        assistants: ASSISTANT_OPTIONS,
        consentLabel:
          "Academorix may email me about Academorix Intelligence. I can leave the waitlist at any time.",
        submitLabel: "Join the waitlist",
      },
      {
        _type: "faq",
        _key: "ai-faq",
        eyebrow: "Questions",
        title: "Academorix Intelligence, asked and answered",
        titleMark: "answered",
        structuredData: true,
        items: [
          {
            q: "Is Academorix Intelligence available now?",
            a: "No. It's coming soon, and nothing on this page is live yet. Join the waitlist to hear first and to try early previews.",
          },
          {
            q: "Will it make decisions about my athletes?",
            a: "No. It never selects, grades or prices anything about a child on its own. It suggests, explains why, and a coach or owner decides.",
          },
          {
            q: "What data does it use?",
            a: "Only what your academy already records in Academorix: assessments, attendance and RSVPs, training load, match stats, swim times, coach notes and payments. Video comes later and only for consented athletes.",
          },
          {
            q: "Is our data used to train AI models?",
            a: "Child data is never used to train third-party models. Your academy's data is processed in its hosting region.",
          },
          {
            q: "Can a parent or coach see things they shouldn't?",
            a: "No. Each assistant only sees what its user is already allowed to see, using the same permissions as the rest of Academorix.",
          },
          {
            q: "Can my academy switch it off?",
            a: "Yes. An academy can opt out of Academorix Intelligence entirely, and every other part of Academorix keeps working as before.",
          },
          {
            q: "Does it give medical or injury advice?",
            a: "No. Load and readiness warnings flag patterns for a coach to look at. It never makes a medical diagnosis and points health questions to a qualified person.",
          },
          {
            q: "How much will it cost?",
            a: "We haven't set pricing yet. Waitlist members will hear first, before anything changes on your plan.",
          },
        ],
      },
    ],
  },
];

/**
 * Home-page teaser for Academorix Intelligence. The lead places it on the home page; it is
 * deliberately not part of `/ai` and shares no copy or layout with its sections.
 */
export const AI_HOME_SECTION: AiTeaserSection = {
  _type: "aiTeaser",
  _key: "ai-teaser",
  eyebrow: "Academorix Intelligence",
  badge: "New",
  status: "Coming soon",
  title: "An assistant for everyone at the academy",
  titleMark: "everyone",
  summary: "Your records in, explainable suggestions out, and a person makes every call.",
  assistants: [
    {
      name: "Coaches",
      line: "Plans and a pre-session heads-up",
      icon: "clock",
    },
    { name: "Owners", line: "Answers in plain language", icon: "chart" },
    { name: "Athletes", line: "One thing to work on next", icon: "target" },
    { name: "Parents", line: "A weekly digest, EN or AR", icon: "mail" },
  ],
  link: { label: "Explore Academorix AI", href: "/ai" },
};
