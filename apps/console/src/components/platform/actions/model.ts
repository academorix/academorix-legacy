import type { ReactNode } from "react";

import type { CommandShortcut } from "../command-center/registry";

/*
 * The action system (R1-11). An action is declared once: its name, what it needs (nothing, one
 * record, many) and what it costs. The shell places it in up to five spots (page, view, row,
 * bulk, record) and asks by cost before it runs. This file is plain data and pure functions so
 * placement and the cost levels can be tested without React. The server still decides who may
 * run an action: `allowed` only hides what the role matrix already refuses, and a hidden action
 * stays refused when it is called.
 */

/** Where an action can sit. */
export const ACTION_SPOTS = ["page", "view", "row", "bulk", "record"] as const;
export type ActionSpot = (typeof ACTION_SPOTS)[number];

/** What an action needs before it can run. */
export type ActionNeeds = "nothing" | "one" | "many";

/**
 * What a mistake costs.
 * - `free`: nothing is lost, run it.
 * - `reversible`: it can be undone (or put back by another action), run it and say so.
 * - `people`: it reaches people (a message, a notice, a publish): the ConfirmDialog naming who is
 *   reached (ui.md "Confirming": sends and publishes take the dialog; check BLOCK 4, 17 Nov).
 * - `money`: it moves money: a dialog naming the amount and the person.
 * - `irreversible`: it cannot be undone: type the name, then hold.
 */
export type ActionCost = "free" | "reversible" | "people" | "money" | "irreversible";

/** The spots an action of each kind may take, and the ones it takes when it says nothing. */
export const NEEDS_SPOTS: Readonly<Record<ActionNeeds, readonly ActionSpot[]>> = {
  nothing: ["page", "view"],
  one: ["row", "record"],
  many: ["row", "bulk", "record"],
};
const DEFAULT_SPOTS: Readonly<Record<ActionNeeds, readonly ActionSpot[]>> = {
  nothing: ["page"],
  one: ["row", "record"],
  many: ["row", "bulk"],
};

export interface ActionMoney {
  /** Integer minor units, as `Money` in the domain. */
  amountMinor: number;
  currency: string;
}

/** The existing confirm rule's text (same shape as the CRUD kit's `ConfirmSpec`). */
export interface ActionConfirmText {
  title: string;
  body: ReactNode;
  confirmLabel: string;
  tone?: "danger" | "default";
}

export interface ActionDef<T = unknown> {
  /** Stable and dotted-or-dashed: `suspend`, `message`. Unique within the resource. */
  id: string;
  /** Already translated; it is also the verb the confirmations repeat. */
  label: string;
  /** One sentence for the Assistant and screen readers; already translated. */
  description?: string;
  icon?: ReactNode;
  needs: ActionNeeds;
  cost: ActionCost;
  /** Narrow the default spots; always cut down to what `needs` allows. */
  spots?: readonly ActionSpot[];
  /** Only for a key that is really bound; shown in menus and tooltips, never on the button. */
  shortcut?: CommandShortcut;
  /**
   * A page action that makes something new, in the id of the nav item it belongs to (`athletes`,
   * `teams`). The "New" menu lists it in place of that page's fixed entry. Only for `nothing`
   * needs and a cost below `people`: the menu runs it straight, with no dialog of its own.
   */
  creates?: string;
  /** Draw as a danger action. Always true for `irreversible`. */
  tone?: "danger";
  /** The role matrix already lets this person see it. The server still decides when it runs. Default true. */
  allowed?: boolean;
  /** Per record: false hides the action on a row or a record (a refund on an unpaid invoice). Bulk ignores it. */
  appliesTo?: (record: T) => boolean;
  /** "Not now": a reason sentence, or null when it can run. The action stays visible and disabled. */
  notNow?: (records: readonly T[]) => string | null;
  /**
   * The action opens its own form or composer, which is its confirmation (a reason dialog, a
   * message sheet). The runner adds no dialog of its own for a cost below `money`, and does not
   * track states for it: the form owns the working state.
   */
  collects?: boolean;
  /** The existing confirm rule: ask first with this text. */
  confirm?: (records: readonly T[]) => ActionConfirmText;
  /** The person or thing the action is about: "Adam Saleh", "3 athletes". Required for money and irreversible. */
  subject?: (records: readonly T[]) => string;
  /** How many people it reaches (`people`). Defaults to the number of records. */
  audience?: (records: readonly T[]) => number;
  /** How much it moves (`money`). */
  amount?: (records: readonly T[]) => ActionMoney | null;
  /** A toast sentence on success, when the action does not tell the person itself. */
  done?: (records: readonly T[]) => string;
  run: (records: readonly T[], ctx: { spot: ActionSpot }) => void | Promise<unknown>;
}

/** The spots an action really takes. */
export function spotsOf(def: Pick<ActionDef, "needs" | "spots">): ActionSpot[] {
  const allowed = NEEDS_SPOTS[def.needs];
  const wanted = def.spots ?? DEFAULT_SPOTS[def.needs];
  return ACTION_SPOTS.filter((s) => wanted.includes(s) && allowed.includes(s));
}

// --- confirmation by cost -----------------------------------------------------------------

/**
 * How an action is confirmed, weakest first.
 * - `none`: run it.
 * - `in-place`: the control itself turns into the confirmation, naming who is reached.
 * - `dialog`: the shared ConfirmDialog (the existing rule).
 * - `money`: a dialog naming the amount and the person.
 * - `hold`: a dialog where the name is typed, then the button is held.
 */
export type Confirmation = "none" | "in-place" | "dialog" | "money" | "hold";
const STRENGTH: readonly Confirmation[] = ["none", "in-place", "dialog", "money", "hold"];

const BY_COST: Readonly<Record<ActionCost, Confirmation>> = {
  free: "none",
  reversible: "none",
  people: "dialog",
  money: "money",
  irreversible: "hold",
};

/** The confirmation a cost asks for, on top of which an explicit `confirm` can only add a dialog. */
export function confirmationFor(def: {
  cost: ActionCost;
  confirm?: unknown;
  collects?: boolean;
}): Confirmation {
  const base = BY_COST[def.cost];
  const explicit: Confirmation = def.confirm && !def.collects ? "dialog" : "none";
  return STRENGTH.indexOf(explicit) > STRENGTH.indexOf(base) ? explicit : base;
}

/**
 * Where the confirmation can appear. A button can turn into its own confirmation; a menu item,
 * a context-menu item and a command have nothing to turn into after they close, so in place
 * becomes the dialog there.
 */
export function surfaceFor(c: Confirmation, anchor: "button" | "menu"): Confirmation {
  return c === "in-place" && anchor === "menu" ? "dialog" : c;
}

/** Does the typed text name the thing? Case, spacing and Unicode form are forgiven; empty never matches. */
export function typedNameMatches(typed: string, name: string): boolean {
  const norm = (s: string) => s.normalize("NFKC").trim().replace(/\s+/g, " ").toLocaleLowerCase();
  const n = norm(name);
  return n.length > 0 && norm(typed) === n;
}

/** How long the button is held, in ms. */
export const HOLD_MS = 1500;

/** 0 to 1: how far a hold has got. */
export function holdFraction(elapsedMs: number, holdMs: number = HOLD_MS): number {
  if (!(elapsedMs > 0)) return 0;
  return Math.min(1, elapsedMs / holdMs);
}

// --- the six states -----------------------------------------------------------------------

export const ACTION_STATES = ["ready", "working", "done", "failed", "notNow", "long"] as const;
export type ActionState = (typeof ACTION_STATES)[number];

export type ActionEvent = "start" | "slow" | "succeed" | "fail" | "reset" | "block" | "unblock";

/** `working` turns into `long` after this many ms. */
export const LONG_MS = 4000;
/** `done` and `failed` settle back to `ready` after this many ms. */
export const SETTLE_MS = 2500;

/** The state machine. An event that does not apply leaves the state as it is. */
export function nextState(state: ActionState, event: ActionEvent): ActionState {
  switch (event) {
    case "start":
      return state === "ready" || state === "done" || state === "failed" ? "working" : state;
    case "slow":
      return state === "working" ? "long" : state;
    case "succeed":
      return state === "working" || state === "long" ? "done" : state;
    case "fail":
      return state === "working" || state === "long" ? "failed" : state;
    case "reset":
      return state === "done" || state === "failed" ? "ready" : state;
    case "block":
      return state === "ready" ? "notNow" : state;
    case "unblock":
      return state === "notNow" ? "ready" : state;
  }
}

// --- placement ----------------------------------------------------------------------------

export interface PlacedAction<T = unknown> {
  def: ActionDef<T>;
  id: string;
  label: string;
  icon?: ReactNode;
  tone?: "danger";
  confirmation: Confirmation;
  /** Why it cannot run now, or null. */
  notNow: string | null;
}

/**
 * The actions of `defs` that sit in `spot` for these records, safe ones first and danger ones
 * after, each group in declaration order. A row or record spot takes exactly one record; a bulk
 * spot takes one or more; page and view take none.
 */
export function placeActions<T>(
  defs: readonly ActionDef<T>[],
  spot: ActionSpot,
  records: readonly T[] = [],
): PlacedAction<T>[] {
  const count = records.length;
  const placed = defs
    .filter((d) => d.allowed !== false && spotsOf(d).includes(spot))
    .filter((d) => {
      if (spot === "page" || spot === "view") return true;
      if (spot === "bulk") return count >= 1;
      if (count !== 1) return false;
      return d.appliesTo ? records.every((r) => d.appliesTo!(r)) : true;
    })
    .map((d): PlacedAction<T> => {
      const danger = d.tone === "danger" || d.cost === "irreversible";
      return {
        def: d,
        id: d.id,
        label: d.label,
        icon: d.icon,
        tone: danger ? "danger" : undefined,
        confirmation: confirmationFor(d),
        notNow: d.notNow ? d.notNow(records) : null,
      };
    });
  return [...placed.filter((p) => !p.tone), ...placed.filter((p) => p.tone)];
}

/** The words a confirmation of a placed action reads from: its subject and the number reached. */
export function subjectOf<T>(def: ActionDef<T>, records: readonly T[]): string {
  return def.subject ? def.subject(records) : "";
}
export function audienceOf<T>(def: ActionDef<T>, records: readonly T[]): number {
  return def.audience ? def.audience(records) : records.length;
}
