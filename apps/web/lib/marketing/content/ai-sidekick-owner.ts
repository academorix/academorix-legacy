/**
 * Copy of the owner demo in the Academorix AI sidekick section of the landing home (ACA-2386):
 * the console's Money page, the owner's sidekick panel, the two scripted answers and the
 * "Needs your yes" card.
 *
 * Every string is an English key of the website dictionaries, read on the server in the page's
 * language (`components/land/sections/home/ai-sidekick/copy.ts`; ui.md 5e Frames, "Product pictures
 * speak the visitor's language"). `{n}`, `{amount}`, `{total}`, `{name}` … are filled by the demo
 * from its fixtures (numbers with Latin digits, money through `formatPrice`, names in the page's
 * language). A count that changes its words takes a `Plural`: the demo picks the form with
 * `Intl.PluralRules`; a language with more forms than English (Arabic, Russian) gives them in its
 * dictionary as `<other> (two)`, `<other> (few)`, `<other> (many)` (`copy.ts` adds them).
 * `{guardian}`-style tokens in a draft are merge fields the console fills per family: they are shown
 * as tokens, never filled here, and every language keeps them as written.
 */

/** Forms of a counted phrase by plural category; `other` is always there. */
export interface Plural {
  zero?: string;
  one?: string;
  two?: string;
  few?: string;
  many?: string;
  other: string;
}

export interface OwnerStepCopy {
  /** What the sidekick is doing ("Reading November invoices"); "…" is added while it runs. */
  doing: string;
  /** What it found, on the step's end. */
  found: string;
}

export interface OwnerActionCopy {
  title: string;
  meta: string;
  /** The draft the sidekick wrote, with its merge fields as `{token}`. */
  draft: string;
  yes: string;
  done: string;
  toast: string;
}

export interface OwnerCopy {
  /** Ellipsis added to a running step. */
  running: string;
  frame: {
    label: string;
    scope: string;
    search: string;
    searchKey: string;
    signedIn: string;
    nav: readonly string[];
    page: string;
    period: string;
    collected: string;
    overdue: string;
    overdueNote: Plural;
    due: string;
    /** The console's sense of its short words ("Paid (console)"), see `translate.ts` `context`. */
    table: {
      context: string;
      label: string;
      family: string;
      athlete: string;
      amount: string;
      status: string;
      paid: string;
      overdue: string;
    };
    /** "U12": an age group from its number. */
    age: string;
    /** "Hamdan · U12". */
    athleteLine: string;
  };
  panel: {
    label: string;
    name: string;
    sub: string;
    greet: string;
    log: string;
    chips: string;
    placeholder: string;
    steps: string;
  };
  unpaid: {
    chip: string;
    steps: readonly [OwnerStepCopy, OwnerStepCopy, OwnerStepCopy];
    invoices: Plural;
    paid: Plural;
    overdue: Plural;
    reminders: Plural;
    say: string;
    block: {
      label: string;
      title: string;
      families: Plural;
      daysLate: Plural;
      total: string;
    };
    action: OwnerActionCopy;
  };
  branch: {
    chip: string;
    steps: readonly [OwnerStepCopy, OwnerStepCopy, OwnerStepCopy];
    branches: Plural;
    sessions: Plural;
    places: Plural;
    say: string;
    block: {
      label: string;
      title: string;
      unit: string;
      waiting: string;
      healthy: string;
      under: string;
    };
    families: Plural;
    action: OwnerActionCopy;
  };
  card: {
    needsYes: string;
    edit: string;
    doneEditing: string;
    notNow: string;
    kept: string;
    foot: string;
    draftLabel: string;
  };
}

export const OWNER_COPY: OwnerCopy = {
  running: "…",
  frame: {
    label: "The Academorix console on the Money page, with the owner's sidekick",
    scope: "All branches",
    search: "Search",
    searchKey: "⌘K",
    signedIn: "Signed in as the owner",
    nav: ["Home", "People", "Schedule", "Money", "Reports", "Settings"],
    page: "Money",
    period: "November 2026",
    collected: "Collected",
    overdue: "Overdue",
    overdueNote: { one: "{n} family", other: "{n} families" },
    due: "Due this week",
    table: {
      context: "console",
      label: "November invoices",
      family: "Family",
      athlete: "Athlete",
      amount: "Amount",
      status: "Status",
      paid: "Paid",
      overdue: "Overdue",
    },
    age: "U{n}",
    athleteLine: "{name} · {age}",
  },
  panel: {
    label: "Sidekick, owner view",
    name: "Sidekick",
    sub: "Owner view · all {branches}",
    greet: "I can read money, bookings and people across your {branches}. I draft; you decide.",
    log: "Conversation",
    chips: "Suggested questions",
    placeholder: "Ask about attendance, money or a player",
    steps: "What the sidekick did",
  },
  unpaid: {
    chip: "Who hasn’t paid this month?",
    steps: [
      { doing: "Reading November invoices", found: "{invoices}" },
      { doing: "Matching payments", found: "{paid}" },
      { doing: "Finding overdue", found: "{overdue}, {amount}" },
    ],
    invoices: { one: "{n} invoice", other: "{n} invoices" },
    paid: { other: "{n} paid" },
    overdue: { other: "{n} overdue" },
    reminders: { one: "{n} reminder", other: "{n} reminders" },
    say: "{families} haven’t paid November yet, {total} in total. Two are more than 14 days late.",
    block: {
      label: "Overdue families",
      title: "Overdue · November",
      families: { one: "{n} family", other: "{n} families" },
      daysLate: { one: "{n} day late", other: "{n} days late" },
      total: "Total",
    },
    action: {
      title: "Draft {reminders}",
      meta: "In-app message and email, each with the family’s own amount",
      draft:
        "Hi {guardian}, November fees of {amount} for {athlete} are still open. You can pay in the app in two taps.",
      yes: "Approve and send",
      done: "Sent to {families}",
      toast: "Sent to {families}",
    },
  },
  branch: {
    chip: "Which branch is under-booked?",
    steps: [
      { doing: "Reading next week’s sessions", found: "{branches}, {sessions}" },
      { doing: "Comparing bookings to capacity", found: "{name} at {p}%" },
      { doing: "Checking waiting lists", found: "{n} waiting at {wait}" },
    ],
    branches: { one: "{n} branch", other: "{n} branches" },
    sessions: { one: "{n} session", other: "{n} sessions" },
    places: { one: "{n} place", other: "{n} places" },
    say: "{name} is the quietest next week: {p}% booked, against {avg}% across the academy. {wait}’s U10 has {families} waiting.",
    block: {
      label: "Places booked next week, by branch",
      title: "Booked next week",
      unit: "of capacity",
      waiting: "Waiting list: {n}",
      healthy: "Healthy",
      under: "Under-booked",
    },
    families: { one: "{n} family", other: "{n} families" },
    action: {
      title: "Offer {places} at {name}",
      meta: "To {wait}’s U10 waiting list · Tue and Thu at 17:00",
      draft:
        "Hi {guardian}, a U10 place has opened at Al Barsha on Tuesdays and Thursdays at 17:00. Tap to take it.",
      yes: "Approve and send",
      done: "Offers sent to {families}",
      toast: "Offers sent to {families}",
    },
  },
  card: {
    needsYes: "Needs your yes",
    edit: "Edit",
    doneEditing: "Done editing",
    notNow: "Not now",
    kept: "Kept as a draft. Nothing was sent.",
    foot: "Nothing is sent until you approve.",
    draftLabel: "Draft message",
  },
};
