// Academorix file contract:
// Purpose: The pure part of the Footbar webhook fan-out: what one delivery does in each academy holding that Footbar user (family consent checked per academy, per child, before any import) and the delivery's recorded outcome.
// Boundary: what webhook-fanout.function declares and nothing the rest of the wearables module owns; no Encore, no I/O (footbar-webhook.action hands in the facts it read).
// Runtime: node
// Governing contract: apps/academorix/docs/src/internal/standards/member-standard-2026-11.md

/*
 * One Footbar delivery names a Footbar user, not an academy, so it reaches every academy where that
 * user is connected (the same child can be connected in two academies, each with its own family
 * consent). First-use family consent (owner decision of 27 Nov 2026, FIG-88) is decided for each
 * academy and each child on its own:
 *   - the worker plans every academy BEFORE it imports anything, so no consent answer is still
 *     outstanding (or failing) once an import has run;
 *   - a consent given in one academy never lets another academy import: the answer is keyed by
 *     (academy, athlete);
 *   - the delivery's recorded outcome never hides a consent skip: when any academy skipped the
 *     child for want of consent, the delivery reads `skipped_family_consent` even if another
 *     academy (with its own family's consent) imported it. The stricter answer wins (ACA-2630 r7).
 * Removing data (a deauthorization, a destroyed session) needs no consent: it only takes away.
 * The webhook is open on purpose (flags.gates.ts, ACA-3064): an academy with `wearables` off is
 * accepted and dropped. Footbar gets its 2xx, and nothing is fetched or imported for that academy
 * (no consent is asked there either); a removal still runs, because it only takes away.
 */

/** The delivery fields the plan reads (the `footbar-webhook-received` message). */
export interface FanoutDelivery {
  /** What Footbar says happened. */
  kind: "session" | "deauthorized" | "user_update";
  /** For a session: `create`, `update` or `destroy`. */
  aspect: string | null;
  /** For a session: Footbar's session id. */
  sessionId: number | null;
}

/** One academy's connection for the delivery's Footbar user, as the worker read it. */
export interface FanoutTarget {
  /** The academy (public tenant id). */
  tenantId: string;
  /** The connection (public id). */
  connectionId: string;
  /** The connection row; null when the academy no longer holds it. */
  connection: { status: string; athleteId: string } | null;
}

/** Answers whether the child's family in THIS academy has given the first-use consent. */
export type ConsentAnswer = (tenantId: string, athleteId: string) => boolean;

/** Answers whether `wearables` is on for THIS academy (the academy's own answer). */
export type ModuleAnswer = (tenantId: string) => boolean;

/** Every academy has the module on (the plan before ACA-3064, and the default). */
export const ALL_ON: ModuleAnswer = () => true;

/** What the worker does in one academy. */
export type AcademyStep =
  /** Nothing: the link is not live there, or the delivery carries nothing to import. */
  | "none"
  /** Footbar revoked access: pause the link and delete its tokens. */
  | "revoke"
  /** Footbar deleted the session: delete the imported copy. */
  | "destroy"
  /** The child's family in this academy has not consented: nothing is fetched or imported. */
  | "skipped_family_consent"
  /** The academy has `wearables` off: accepted and dropped, nothing is fetched or imported. */
  | "skipped_module_off"
  /** Consent given here: re-fetch the session and import it (budget allowing). */
  | "import";

/** The athletes whose consent the plan needs, per academy (ask safety once per academy). */
export function consentQuestions(
  msg: FanoutDelivery,
  targets: readonly FanoutTarget[],
  moduleOn: ModuleAnswer = ALL_ON,
): Map<string, string[]> {
  const out = new Map<string, string[]>();
  for (const t of targets) {
    const athleteId = importCandidate(msg, t);
    if (athleteId === null || !moduleOn(t.tenantId)) continue;
    const ids = out.get(t.tenantId) ?? [];
    if (!ids.includes(athleteId)) ids.push(athleteId);
    out.set(t.tenantId, ids);
  }
  return out;
}

/** Keys a per-academy consent answer so one academy's answer never stands for another's. */
export function consentAnswerFrom(
  allowed: ReadonlyMap<string, ReadonlySet<string>>,
): ConsentAnswer {
  return (tenantId, athleteId) => allowed.get(tenantId)?.has(athleteId) === true;
}

/** Every academy's step, decided before anything is imported. */
export function planFanout(
  msg: FanoutDelivery,
  targets: readonly FanoutTarget[],
  consented: ConsentAnswer,
  moduleOn: ModuleAnswer = ALL_ON,
): AcademyStep[] {
  return targets.map((t) => {
    const athleteId = importCandidate(msg, t);
    if (athleteId === null) return removalStep(msg, t);
    if (!moduleOn(t.tenantId)) return "skipped_module_off";
    return consented(t.tenantId, athleteId) ? "import" : "skipped_family_consent";
  });
}

/** The academies whose module answer the plan needs: those an import could reach. */
export function moduleQuestions(msg: FanoutDelivery, targets: readonly FanoutTarget[]): string[] {
  const out: string[] = [];
  for (const t of targets)
    if (importCandidate(msg, t) !== null && !out.includes(t.tenantId)) out.push(t.tenantId);
  return out;
}

/** Keys the academies' module answers (an academy not asked is never on). */
export function moduleAnswerFrom(on: ReadonlySet<string>): ModuleAnswer {
  return (tenantId) => on.has(tenantId);
}

/** What happened in one academy once its step ran. */
export type AcademyResult = "none" | "processed" | "skipped_family_consent" | "deferred_budget";

/** The outcome recorded on the delivery (and returned by the worker). */
export type DeliveryOutcome =
  | "unknown_user"
  | "processed"
  | "skipped_family_consent"
  | "deferred_budget";

/**
 * The delivery's outcome over every academy it reached. A consent skip anywhere wins, so the
 * record never reads "processed" while a child was held back for want of family consent; then an
 * import anywhere; then a budget deferral; else processed (nothing to do, or a removal).
 */
export function deliveryOutcome(
  targetCount: number,
  results: readonly AcademyResult[],
): DeliveryOutcome {
  if (!targetCount) return "unknown_user";
  if (results.includes("skipped_family_consent")) return "skipped_family_consent";
  if (results.includes("processed")) return "processed";
  if (results.includes("deferred_budget")) return "deferred_budget";
  return "processed";
}

/** The athlete whose session this academy would import (a live link, a session to fetch), else null. */
function importCandidate(msg: FanoutDelivery, t: FanoutTarget): string | null {
  if (!t.connection || t.connection.status !== "connected") return null;
  if (msg.kind !== "session" || msg.sessionId === null || msg.aspect === "destroy") return null;
  return t.connection.athleteId;
}

/** The step for an academy that imports nothing: a removal on a live link, or none. */
function removalStep(msg: FanoutDelivery, t: FanoutTarget): "none" | "revoke" | "destroy" {
  if (!t.connection || t.connection.status !== "connected") return "none";
  if (msg.kind === "deauthorized") return "revoke";
  if (msg.kind === "session" && msg.sessionId !== null && msg.aspect === "destroy")
    return "destroy";
  return "none";
}
