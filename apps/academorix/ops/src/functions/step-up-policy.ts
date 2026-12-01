/*
 * Ops > Step-up policy (R1-108c, ACA-1051, board OpsStepUpPolicy), pure: which operator changes
 * ask for a fresh second factor ("Confirm it's you") before they run.
 *
 *   always     fixed in code by the support service (`operatorWith(cap, { stepUp: true })`): the
 *              editor lists them, one line per roster capability, and offers no control.
 *   optional   the lower-stakes changes the platform setting `support.operator.stepUpActions`
 *              may make ask too. Which ones exist comes from the setting's definition (its
 *              options, from `pnpm settings:gen`); what is on now and whether the caller may
 *              change it come from the server (`GET /settings/effective?scope=platform`).
 *
 * The policy only ADDS a step-up: the Settings Service refuses an id outside the options, and
 * the support service reads a broken value as "every optional change asks". Presentation only:
 * the server checks the step-up on every write whatever this screen shows.
 */

/** The platform setting the editor writes (support's settings; the Settings Service validates it). */
export const STEP_UP_ACTIONS_KEY = "support.operator.stepUpActions";

export interface StepUpAlways {
  /** `ops.stepUp.always.<id>` names it, `ops.stepUp.always.<id>.desc` lists what it covers. */
  id: string;
  /** The roster capability those changes need (`ops.operators.cap.<capability>`). */
  capability: string;
}

/** The changes that always ask, in the support service's order (step-up-actions.ts). */
export const STEP_UP_ALWAYS: readonly StepUpAlways[] = [
  { id: "academyStanding", capability: "support" },
  { id: "billing", capability: "billing" },
  { id: "platformConfig", capability: "platform_config" },
  { id: "releases", capability: "releases" },
  { id: "roster", capability: "roster" },
  { id: "verification", capability: "verification_review" },
];

/** One option of the setting (its id and the words that name it). */
export interface StepUpOption {
  id: string;
  i18n: string;
}

/**
 * The optional changes that ask now, from the stored value: the listed ids the definition still
 * offers. A value that is not a list reads as every option asking, as the server reads it.
 */
export function asksOf(value: unknown, options: readonly StepUpOption[]): Set<string> {
  const offered = options.map((o) => o.id);
  if (!Array.isArray(value)) return new Set(offered);
  return new Set(offered.filter((id) => value.includes(id)));
}

/** The draft with one option switched on or off (a new set; the old one is left alone). */
export function toggled(draft: ReadonlySet<string>, id: string, on: boolean): Set<string> {
  const next = new Set(draft);
  if (on) next.add(id);
  else next.delete(id);
  return next;
}

/** What saving the draft would change, each list in the options' order. */
export interface StepUpChange {
  /** Options that will ask and did not. */
  added: string[];
  /** Options that will no longer ask. */
  removed: string[];
}

export function changeOf(
  saved: ReadonlySet<string>,
  draft: ReadonlySet<string>,
  options: readonly StepUpOption[],
): StepUpChange {
  const ids = options.map((o) => o.id);
  return {
    added: ids.filter((id) => draft.has(id) && !saved.has(id)),
    removed: ids.filter((id) => saved.has(id) && !draft.has(id)),
  };
}

/** How many options the draft changes (0 = nothing to save). */
export const changeCount = (c: StepUpChange): number => c.added.length + c.removed.length;

/**
 * Taking a step-up away is the weaker direction: the dialog warns and confirms in the danger
 * tone. Adding one never weakens anything.
 */
export const weakens = (c: StepUpChange): boolean => c.removed.length > 0;

/** The value to save: the draft's ids in the options' order (a stable list for the history). */
export function valueOf(draft: ReadonlySet<string>, options: readonly StepUpOption[]): string[] {
  return options.map((o) => o.id).filter((id) => draft.has(id));
}
