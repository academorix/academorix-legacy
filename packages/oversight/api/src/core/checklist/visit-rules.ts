import type { VisitException, VisitExceptionKind } from "../../contracts/presence";
import type { DeviceProofKind, ReviewFlag, VisitRules } from "../../contracts/visit-mode";

/**
 * Whether the presence lock may be switched ON. A lock refuses a start that is not at the place, so it is only as strong
 * as the proof of the phone: while only the simulated proof exists (anyone can write it) the lock would be a show.
 * This rule says only whether the proof is good enough to START a lock. A caller that is asked to keep an already-on lock
 * as it is, or to switch it off, must not ask it: the fixture checks the lock's current state first
 * (`saveVisitRules`), so a save that leaves the lock on is never refused when the proof falls back to simulated.
 */
export const presenceLockMayBeOn = (proof: DeviceProofKind): boolean => proof === "device";

/*
 * Whether a change to the authority's rules for visits WEAKENS them (a pure rule the fixture and `services/oversight`
 * both run). A change that weakens the control on a visit asks for a second factor (`security_setting`); one that
 * keeps or strengthens it does not. The rule FAILS CLOSED: a value that is missing, NaN or not the expected word counts
 * as a weakening, so a caller that passes a merged `after` badly gets the second factor, never a free pass.
 *
 *   presence lock       on -> anything but on
 *   place margin        wider (an inspector may be farther from the branch and still count as at the place)
 *   attempts            more tries at one academy before a notice goes out
 *   review sample       a smaller share of clean visits reviewed
 *   visits in a row     more visits by one inspector to one academy in a row
 *   code validity       a licence code that proves the place for longer
 *   extension cap       more extra time in all for a mystery checklist
 *   phone retention     another official's unsent items kept longer on a shared phone
 *   second person       a longer wait before a second person confirms an immediate measure
 *   start code          a supervisor's start code that works for longer
 *   code tries          more wrong tries at a code before it locks
 *   press age, challenge and binding time   longer
 *   reveal days         a mystery visit revealed to the academy sooner
 *   mystery checklist   a longer window to answer it after leaving
 *   time accounting     the detailed time kept for fewer months
 *   immediate measure   a measure that ends sooner (it protects for less time)
 *   report days         a report that may come later (the academy is told later)
 *
 * Every other field of `VisitRules` is a control by default: a field added later is a type error here until it is given
 * a direction (`DIRECTION`) or named in `NOT_CONTROLS`. Nothing the authority sets is outside the table: only the
 * revision, the right to edit and the kind of device proof are NOT controls.
 */

type NotControls = "revision" | "canEdit" | "deviceProof";
type Controls = Pick<VisitRules, Exclude<keyof VisitRules, NotControls>>;

/** For each numeric control, which way is weaker. */
const DIRECTION: Record<Exclude<keyof Controls, "presenceLock">, "more" | "less"> = {
  placeMarginMeters: "more",
  attemptsBeforeNotice: "more",
  reviewSamplePct: "less",
  maxVisitsPerInspectorInARow: "more",
  licenceCodeValidMinutes: "more",
  mysteryExtensionMaxMinutes: "more",
  foreignUnsentMaxDays: "more",
  immediateMeasureSecondPersonHours: "more",
  supervisorCodeMinutes: "more",
  codeAttempts: "more",
  pressWindowHours: "more",
  presenceChallengeMinutes: "more",
  deviceBindingMinutes: "more",
  mysteryRevealDays: "less",
  mysteryChecklistMinutes: "more",
  timeAccountingMonths: "less",
  immediateMeasureHours: "less",
  reportDays: "more",
};

export const weakensVisitRules = (before: Controls, after: Controls): boolean => {
  if (before.presenceLock === "on" && after.presenceLock !== "on") return true;
  for (const [field, direction] of Object.entries(DIRECTION) as [
    keyof typeof DIRECTION,
    "more" | "less",
  ][]) {
    const was = before[field];
    const now = after[field];
    // Written as the negation of "not weaker" so that undefined and NaN fall on the weaker side.
    if (direction === "more" ? !(now <= was) : !(now >= was)) return true;
  }
  return false;
};

type Decision = NonNullable<VisitException["decision"]>;

/**
 * The decisions that need a reason, per kind of exception: "any" for a start approval, else the listed decisions. The table
 * is a `Record` over every kind, so a new kind is a type error here until someone says which of its decisions let
 * something go; a decision that is not a real decision of the contract is a type error too (a typo cannot drop the rule).
 */
const REASON_DECISIONS: Record<VisitExceptionKind, readonly Decision[] | "any"> = {
  start_approval: "any",
  place_proposal: ["accept"],
  appears_permanently_closed: ["dismiss"],
  incident_measure: ["lift"],
  attempted_visit: [],
  entry_refused: [],
  cannot_make: [],
  conflict: [],
  help_requested: [],
};

/**
 * Whether a decision on an exception needs a reason typed (10 to 500 characters; a pure rule the fixture, the screen and
 * `services/oversight` all run). The decisions that let something go need one, so the record says why: a place accepted
 * (the branch is not where the licence says), a closure dismissed (the visit said it looked closed), a measure lifted
 * (an immediate measure on a visit was in force), and every start approval. Confirming, rejecting and acknowledging
 * take a reason if the person writes one.
 */
export const decisionNeedsReason = (
  kind: VisitExceptionKind,
  decision: string | undefined,
): boolean => {
  const needing = REASON_DECISIONS[kind];
  return (
    needing === "any" ||
    (decision !== undefined && (needing as readonly string[]).includes(decision))
  );
};

/**
 * Whether a decision on a visit's review needs a reason typed (10 to 500 characters; the fixture, the sheet and
 * `services/oversight` run this one rule). A follow-up or an escalation always does. Accepting does not, unless the
 * visit was flagged for a sign that the record may have been tampered with or that it began off the place: that
 * acceptance says why.
 */
export const reviewDecisionNeedsReason = (
  decision: string,
  flags: readonly ReviewFlag[],
): boolean =>
  decision !== "accepted" || flags.includes("tamper_signal") || flags.includes("off_site_start");
