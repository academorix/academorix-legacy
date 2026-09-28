/*
 * Academorix AI — "Coming soon" copy for the console previews (TASKLIST.md, "Academorix
 * AI: marketed as Coming soon"). Nothing here calls a model; the mocks are illustrative.
 */

export type AiPageId = "overview" | "coach" | "academy" | "athlete" | "parent" | "video";

export interface AiPage {
  id: AiPageId;
  title: string;
  tagline: string;
  /** Who it's for. */
  audience: string;
  /** What it does, in detail. */
  capabilities: readonly { title: string; detail: string }[];
  /** A guardrail specific to this assistant, shown next to the principles. */
  guardrail?: string;
  /** "Later" rather than "coming soon". */
  later?: boolean;
}

export const AI_INPUTS = [
  "Assessments",
  "Attendance & RSVP history",
  "Training load / session effort",
  "Match & event stats",
  "Swim times & PBs",
  "Coach notes",
  "Payments",
  "Video (later — consented athletes only)",
] as const;

export const AI_ANALYSIS = [
  "Progress trends per sport attribute",
  "Strengths and focus areas",
  "Improvement velocity against the athlete's own history",
  "Anonymised age-group benchmarks",
  "Load and readiness warnings",
  "Drop-out risk",
] as const;

export const AI_OUTPUTS = [
  "Explainable insights — “because attendance fell 30% in 4 weeks”",
  "Development-plan suggestions",
  "Digests for coaches, owners and families",
  "Drafts a human approves before anything is sent",
] as const;

export const AI_PRINCIPLES = [
  {
    title: "Humans decide",
    detail:
      "No automated selection, grading or pricing decisions about children. AI suggests; a coach or owner decides.",
  },
  {
    title: "Explainable",
    detail: "Every insight shows the data it used, so you can check it before you act on it.",
  },
  {
    title: "Permission-scoped",
    detail:
      "An assistant only sees what its user is allowed to see — the same access rules as the rest of the console.",
  },
  {
    title: "Child data never trains third-party models",
    detail:
      "Your academy's data is not used to train anyone else's models. The academy can opt out entirely.",
  },
  {
    title: "In-region",
    detail: "Processing stays in your region, alongside the rest of your academy's data.",
  },
] as const;

export const AI_PAGES: Readonly<Record<AiPageId, AiPage>> = {
  overview: {
    id: "overview",
    title: "Academorix Intelligence",
    tagline:
      "The engine behind every assistant: what your academy already records, turned into insights you can explain.",
    audience: "Owners, coaches, athletes and families — each through their own assistant",
    capabilities: [
      {
        title: "Uses only what you already record",
        detail:
          "Assessments, attendance, training load, match stats, swim times, coach notes and payments. No new data entry.",
      },
      {
        title: "Player analysis",
        detail:
          "Trends per sport attribute, strengths and focus areas, improvement against the athlete's own history, and anonymised age-group benchmarks.",
      },
      {
        title: "Early warnings",
        detail:
          "Load and readiness warnings, and drop-out risk — flagged to the right coach with the reason. Never a medical diagnosis.",
      },
      {
        title: "Explainable outputs",
        detail:
          "Insights, development-plan suggestions and digests that show their working, and drafts that a person approves.",
      },
    ],
  },
  coach: {
    id: "coach",
    title: "Coach assistant",
    tagline: "Walk into every session knowing who needs attention and what to work on.",
    audience: "Head coaches and assistant coaches",
    capabilities: [
      {
        title: "Session plans",
        detail:
          "Built from the curriculum and the team's weakest attributes, with drill suggestions you can swap in one tap.",
      },
      {
        title: "Who needs attention",
        detail:
          "A digest before each session: missed sessions, dips in form, load warnings — each with the reason.",
      },
      {
        title: "Voice to notes",
        detail:
          "Speak after the session; it drafts session notes and assessment entries for you to confirm.",
      },
      {
        title: "Parent updates, drafted",
        detail:
          "Drafts an update for a family from your notes. You edit and approve before anything is sent.",
      },
    ],
  },
  academy: {
    id: "academy",
    title: "Academy assistant",
    tagline: "Ask your academy a question in plain language and get an answer you can check.",
    audience: "Owners and admins",
    capabilities: [
      {
        title: "Ask in plain language",
        detail:
          "“Which teams are under 70% attendance this month?” — answered from your data, with the records it used.",
      },
      {
        title: "Churn and arrears forecasts",
        detail:
          "Which families are likely to leave or fall behind on payments, and why — early enough to act.",
      },
      {
        title: "Capacity and pricing insights",
        detail:
          "Where you have spare places, where the waitlist is long, and how plans are used. Suggestions only — you set prices.",
      },
      {
        title: "Weekly business report",
        detail: "Enrolment, attendance, revenue and arrears in one summary every Monday.",
      },
    ],
  },
  athlete: {
    id: "athlete",
    title: "Athlete assistant",
    tagline:
      "Age-appropriate goals and “what to work on next” — from their own coach's assessments.",
    audience: "Athletes (with guardian consent)",
    capabilities: [
      {
        title: "Personal goals",
        detail:
          "Goals that follow the athlete's assessments and the coach's plan, written for their age.",
      },
      {
        title: "Home drills",
        detail: "Short drills to practise between sessions, matched to their focus areas.",
      },
      {
        title: "What to work on next",
        detail: "One clear next step after each assessment, with the reason.",
      },
      {
        title: "Motivation",
        detail:
          "Celebrates streaks and personal bests — measured against their own history, never against teammates.",
      },
    ],
    guardrail: "Guardrails on every answer, and no open chat for under-13s.",
  },
  parent: {
    id: "parent",
    title: "Parent summarizer",
    tagline: "One clear weekly digest per child, in English or Arabic.",
    audience: "Parents and guardians",
    capabilities: [
      {
        title: "Weekly digest per child",
        detail:
          "Attendance, progress, the coach's notes summarised, upcoming sessions and payments due.",
      },
      {
        title: "English ⇄ Arabic",
        detail: "Every digest and coach message available in both languages.",
      },
      {
        title: "Only what you may see",
        detail: "Built from the same records the family app shows — nothing more.",
      },
    ],
  },
  video: {
    id: "video",
    title: "Video analysis",
    tagline: "Highlights and technique metrics from session video.",
    audience: "Coaches and consented athletes",
    later: true,
    capabilities: [
      {
        title: "Highlights",
        detail: "Key moments from matches and sessions, clipped automatically.",
      },
      {
        title: "Technique metrics",
        detail: "Pose and technique measures for coaching — for example stroke rate in swimming.",
      },
      {
        title: "Consent first",
        detail:
          "Runs only for athletes whose guardians have consented. Everyone else is left out of the analysis.",
      },
    ],
    guardrail: "Only for consented athletes; faces are never used without consent.",
  },
};
