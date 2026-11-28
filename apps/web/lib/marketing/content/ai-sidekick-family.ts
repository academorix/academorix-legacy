/**
 * English copy of the Academorix AI sidekick's Family demo on the landing home (ACA-2386): a
 * guardian asks about one child's week on her phone, and a language switch inside the demo re-types
 * the whole answer in the other language the phone speaks.
 *
 * Every string is an English key of the website dictionaries, read on the server in the page's
 * language (`components/land/sections/home/ai-sidekick/copy.ts`; ui.md 5e Frames, "Product pictures
 * speak the visitor's language"). Two parts: `page` follows the page's language (the notes beside the
 * phone and the phone's name); `phone` is read once per language the phone answers in (the page's,
 * and Arabic, or English on a right-to-left page). `{tokens}` are filled by the demo with the
 * fixture's words in that language (`fixtures-family.ts`: names, the academy's titles, dates) and
 * money through `formatMoney`, Latin digits. A count takes a `Plural` (Arabic and Russian add their
 * own forms in the dictionary, `<other> (few)` and the like). All names are invented.
 */
import type { Plural } from "./ai-sidekick-owner";

export interface AiSidekickFamilyPhoneCopy {
  /** The assistant's name in the panel head. */
  name: string;
  /** "Family view · {child}" */
  sub: string;
  greet: string;
  /** The suggested question, typed into the composer when it plays. */
  chip: string;
  placeholder: string;
  /** Accessible names inside the phone. */
  panelLabel: string;
  answerLanguage: string;
  conversation: string;
  suggested: string;
  stepsLabel: string;
  /** What the sidekick did, in order (what it found is a count or an amount). */
  steps: { schedule: string; goals: string; invoices: string };
  sessions: Plural;
  goals: Plural;
  /** "{amount} due": what the invoices step found. */
  amountDue: string;
  /** The answer, streamed word by word. */
  say: string;
  weekTitle: string;
  status: { attended: string; today: string; booked: string };
  goalReached: string;
  due: string;
  /** Two sessions ahead, as one phrase ("Wed 18:00 and Sat 09:30"). */
  and: string;
  /** One session ahead: "{day} {time}". */
  slot: string;
  /** The "Needs your yes" card. */
  action: {
    badge: string;
    title: string;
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
    only: { title: string; body: string };
    language: {
      /** "{first} or {second}": the two languages the phone answers in. */
      title: string;
      /** The switch re-types the answer right to left (to Arabic) or left to right (to English). */
      toRtl: string;
      toLtr: string;
    };
  };
  /** The phone's second language, named in the page's language. */
  names: { ar: string; en: string };
}

export interface AiSidekickFamilyCopy {
  page: AiSidekickFamilyPageCopy;
  phone: AiSidekickFamilyPhoneCopy;
}

export const AI_SIDEKICK_FAMILY: AiSidekickFamilyCopy = {
  page: {
    phoneLabel: "A guardian's phone: the sidekick answers about her child",
    notes: {
      only: {
        title: "Only their child",
        body: "{guardian} sees {child}’s sessions, goals and invoices. Never another family’s.",
      },
      language: {
        title: "{first} or {second}",
        toRtl: "Tap {language} and the whole answer re-types right to left, with the same digits.",
        toLtr: "Tap {language} and the whole answer re-types left to right, with the same digits.",
      },
    },
    names: { ar: "Arabic", en: "English" },
  },
  phone: {
    name: "Sidekick",
    sub: "Family view · {child}",
    greet: "Hi {guardian}. I can see {child}’s sessions, goals and invoices, and no other child’s.",
    chip: "What’s {child} doing this week?",
    placeholder: "Ask about {child}",
    panelLabel: "Sidekick, family view",
    answerLanguage: "Answer language",
    conversation: "Conversation",
    suggested: "Suggested questions",
    stepsLabel: "What the sidekick did",
    steps: {
      schedule: "Reading {child}’s schedule",
      goals: "Checking his goals",
      invoices: "Reading invoices",
    },
    sessions: { one: "{n} session", other: "{n} sessions" },
    goals: { one: "{n} goal reached", other: "{n} goals reached" },
    amountDue: "{amount} due",
    say: "{child} has {sessions} this week, and on {goalDay} he reached his goal: {goal}. {fees} are due on {dueLong}.",
    weekTitle: "{child} · this week",
    status: { attended: "Attended", today: "Today", booked: "Booked" },
    goalReached: "Goal reached: {goal}",
    due: "Due {dueShort}",
    and: "{a} and {b}",
    slot: "{day} {time}",
    action: {
      badge: "Needs your yes",
      title: "Add this week’s sessions to your calendar",
      yes: "Add",
      notNow: "Not now",
      foot: "Your calendar changes only when you say yes.",
      done: "Added to your calendar",
      dismissed: "Kept as a draft. Nothing changed.",
      toast: "Added to your calendar",
    },
  },
};
