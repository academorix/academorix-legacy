/**
 * English copy of the Academorix AI sidekick's Family demo on the landing home (ACA-2386): a
 * guardian asks about one child's week on her phone, and an EN / العربية switch inside the demo
 * re-types the whole answer right to left. The Arabic twin is `./ar/ai-sidekick-family.constant.ts`.
 *
 * Two parts: `page` follows the page's language (the notes beside the phone and the phone's name),
 * `phone` follows the language the phone is answering in, whatever the page's. Every figure arrives
 * already formatted (`FamilyWeekVars`: Latin digits, money through `formatMoney`), so the copy only
 * places it. All names are invented (the demo's fixtures).
 */

/** The facts the answer is built from, already formatted for the answer's language. */
export interface FamilyWeekVars {
  /** The child's and the guardian's first names. */
  child: string;
  guardian: string;
  /** How many sessions the child has this week, and how many goals he reached. */
  sessions: number;
  goals: number;
  /** The day the goal was reached ("Monday"), and the goal ("20 juggles in a row"). */
  goalDay: string;
  goal: string;
  /** The invoice's own label ("December fees"), its amount ("AED 650.00") and due day. */
  fees: string;
  amount: string;
  dueLong: string;
  dueShort: string;
  /** The sessions still to come, as a list ("Wed 18:00 and Sat 09:30"). */
  slots: string;
}

export interface AiSidekickFamilyPhoneCopy {
  /** The assistant's name in the panel head. */
  name: string;
  sub: (v: FamilyWeekVars) => string;
  greet: (v: FamilyWeekVars) => string;
  /** The suggested question, typed into the composer when it plays. */
  chip: (v: FamilyWeekVars) => string;
  placeholder: (v: FamilyWeekVars) => string;
  /** Accessible names inside the phone. */
  panelLabel: string;
  answerLanguage: string;
  conversation: string;
  suggested: string;
  stepsLabel: string;
  /** What the sidekick did, in order: the step and what it found. */
  steps: (v: FamilyWeekVars) => readonly { t: string; r: string }[];
  /** The answer, streamed word by word. */
  say: (v: FamilyWeekVars) => string;
  weekTitle: (v: FamilyWeekVars) => string;
  sessionCount: (n: number) => string;
  status: { attended: string; today: string; booked: string };
  goalReached: (v: FamilyWeekVars) => string;
  due: (v: FamilyWeekVars) => string;
  /** The "Needs your yes" card. */
  action: {
    badge: string;
    title: string;
    meta: (v: FamilyWeekVars) => string;
    yes: string;
    notNow: string;
    foot: string;
    done: string;
    dismissed: string;
    toast: string;
  };
}

export interface AiSidekickFamilyPageCopy {
  /** The phone's accessible name. */
  phoneLabel: string;
  /** The two notes beside the phone on a wide screen. */
  notes: {
    only: { title: string; body: (v: Pick<FamilyWeekVars, "child" | "guardian">) => string };
    language: { title: string; body: string };
  };
}

export interface AiSidekickFamilyCopy {
  page: AiSidekickFamilyPageCopy;
  phone: AiSidekickFamilyPhoneCopy;
}

const plural = (n: number, one: string, other: string) => `${n} ${n === 1 ? one : other}`;

export const AI_SIDEKICK_FAMILY: AiSidekickFamilyCopy = {
  page: {
    phoneLabel: "A guardian's phone: the sidekick answers about her child",
    notes: {
      only: {
        title: "Only their child",
        body: (v) =>
          `${v.guardian} sees ${v.child}’s sessions, goals and invoices. Never another family’s.`,
      },
      language: {
        title: "English or Arabic",
        body: "Tap العربية and the whole answer re-types right to left, with the same digits.",
      },
    },
  },
  phone: {
    name: "Sidekick",
    sub: (v) => `Family view · ${v.child}`,
    greet: (v) =>
      `Hi ${v.guardian}. I can see ${v.child}’s sessions, goals and invoices, and no other child’s.`,
    chip: (v) => `What’s ${v.child} doing this week?`,
    placeholder: (v) => `Ask about ${v.child}`,
    panelLabel: "Sidekick, family view",
    answerLanguage: "Answer language",
    conversation: "Conversation",
    suggested: "Suggested questions",
    stepsLabel: "What the sidekick did",
    steps: (v) => [
      { t: `Reading ${v.child}’s schedule`, r: plural(v.sessions, "session", "sessions") },
      { t: "Checking his goals", r: `${v.goals} reached` },
      { t: "Reading invoices", r: `${v.amount} due` },
    ],
    say: (v) =>
      `${v.child} has ${plural(v.sessions, "session", "sessions")} this week, and on ${v.goalDay} he reached his goal: ${v.goal}. ${v.fees} are due on ${v.dueLong}.`,
    weekTitle: (v) => `${v.child} · this week`,
    sessionCount: (n) => plural(n, "session", "sessions"),
    status: { attended: "Attended", today: "Today", booked: "Booked" },
    goalReached: (v) => `Goal reached: ${v.goal}`,
    due: (v) => `Due ${v.dueShort}`,
    action: {
      badge: "Needs your yes",
      title: "Add this week’s sessions to your calendar",
      meta: (v) => v.slots,
      yes: "Add",
      notNow: "Not now",
      foot: "Your calendar changes only when you say yes.",
      done: "Added to your calendar",
      dismissed: "Kept as a draft. Nothing changed.",
      toast: "Added to your calendar",
    },
  },
};

/**
 * The Arabic twin, re-exported here so the demo reads both languages from this module: the
 * `ar/` parts of the content folder are the snapshot, which only this folder may import.
 */
export { AI_SIDEKICK_FAMILY_AR } from "./ar/ai-sidekick-family.constant";
