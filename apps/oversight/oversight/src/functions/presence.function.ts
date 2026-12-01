import type {
  DevicePlace,
  PlaceCheck,
  PreIssuedChallenge,
  PresenceCase,
  StampKind,
  StampSignals,
  VisitChecklist,
  VisitPlace,
} from "@academorix/oversight-api";
import { PRESENCE_CASES } from "@academorix/oversight-api";
import {
  distanceBetweenM,
  distanceToOutlineM,
  MODULE_REASON,
  normaliseCode,
} from "@academorix/oversight-api/checklist";
import { holdsAPerson } from "@academorix/oversight-api/privacy";

import type { PlaceReading } from "./device-place.function.ts";
import type { OutboxItem } from "./outbox.function.ts";

/*
 * The presence lock as pure rules for the inspector's start (PRESENCE-AND-PROOF.md, OVERSIGHT-INSPECTION-IMPACT.md
 * section 3.10; no React, the node test runs this file as it is): where the phone stands against the place, what
 * the Start button does for that, which pre-issued challenge a stamp with no signal may use, and the sixteen ways
 * through the lock with the form each one needs. The server decides "at the place or not" again with the same
 * rules (`judgeStamp`); what is here only tells the person early and works offline from the outline in the pack.
 */

/* --------------------------------------------------------------------------------- distance in words */

export type DistanceParts =
  | { kind: "here" }
  | { kind: "metres"; n: number }
  | { kind: "km"; n: number };

/**
 * A distance for people: "at the place" inside the margin, metres rounded to ten under a kilometre, kilometres to
 * one decimal above (a phone's position is never good to a metre, so the words do not pretend).
 */
export function distanceParts(metres: number): DistanceParts {
  if (!Number.isFinite(metres) || metres <= 0) return { kind: "here" };
  if (metres < 1000) return { kind: "metres", n: Math.max(10, Math.round(metres / 10) * 10) };
  return { kind: "km", n: Math.round(metres / 100) / 10 };
}

/* ------------------------------------------------------------------------------------ where the phone is */

export type PlaceStatus = "unknown" | "at_place" | "near" | "off_site" | "no_signal";

/** The outline check the phone makes itself from its pack (the same rule as the server's `checkPlace`). */
export interface LocalCheck {
  state: "at_place" | "near" | "off_site";
  distanceM: number;
  marginM: number;
}

/** How near still counts as "near" (three margins), as the server's check draws it. */
export const NEAR_MARGINS = 3;

export function localPlaceCheck(
  place: Pick<VisitPlace, "outline" | "at" | "marginM">,
  position: DevicePlace,
): LocalCheck {
  // A place with no outline (a session in a park, an appointment) is the point itself.
  const metres =
    place.outline.length >= 3
      ? distanceToOutlineM(position.at, place.outline)
      : distanceBetweenM(position.at, place.at);
  const state =
    metres <= place.marginM
      ? "at_place"
      : metres <= place.marginM * NEAR_MARGINS
        ? "near"
        : "off_site";
  return { state, distanceM: Math.round(metres), marginM: place.marginM };
}

/** What the phone knows of where it stands: no reading yet, none possible, the server's check, or its own. */
export function placeStatusOf(input: {
  reading: PlaceReading | null;
  check: Pick<PlaceCheck, "state"> | null;
  local: Pick<LocalCheck, "state"> | null;
}): PlaceStatus {
  if (input.reading === null) return "unknown";
  if (input.reading.kind === "declined") return "no_signal";
  return (input.check ?? input.local)?.state ?? "unknown";
}

/* ------------------------------------------------------------------------------------------ the start */

export type LockedWhy = "off_site" | "near" | "no_signal" | "offline_no_challenge";

/**
 * What the Start button does now.
 *   start        the lock is off: the plain start, as before
 *   bind         the lock is on and this browser has no bound device yet: bind it first
 *   check        the lock is on and the place has not been read: read it (Check my place)
 *   stamp_live   at the place with a connection: a challenge, the signature, the stamp, then the start
 *   stamp_queued at the place by the pack's outline with no connection: a stamp with a pre-issued challenge, then the start, both kept on the phone
 *   locked       not at the place: the start stays locked, and says why
 */
export type StartAction =
  | { kind: "start" }
  | { kind: "bind" }
  | { kind: "check" }
  | { kind: "stamp_live" }
  | { kind: "stamp_queued" }
  | { kind: "locked"; why: LockedWhy };

export function startActionOf(input: {
  lock: "on" | "off";
  online: boolean;
  deviceBound: boolean;
  status: PlaceStatus;
  /** A pre-issued challenge of purpose `start` is still on the phone. */
  hasPackChallenge: boolean;
}): StartAction {
  if (input.lock === "off") return { kind: "start" };
  if (!input.deviceBound) return { kind: "bind" };
  if (input.status === "unknown") return { kind: "check" };
  if (input.status === "no_signal") return { kind: "locked", why: "no_signal" };
  if (input.status === "off_site" || input.status === "near")
    return { kind: "locked", why: input.status };
  // At the place.
  if (input.online) return { kind: "stamp_live" };
  return input.hasPackChallenge
    ? { kind: "stamp_queued" }
    : { kind: "locked", why: "offline_no_challenge" };
}

/** A challenge is left this much of its life before it is used (a challenge about to run out is not taken). */
export const CHALLENGE_MARGIN_MS = 30_000;

/**
 * A pre-issued challenge as the phone may hold it: a pack saved on the phone before the batch per purpose names no
 * purpose, and its challenges are a start's.
 */
export type HeldChallenge = Omit<PreIssuedChallenge, "purpose"> & { purpose?: StampKind };

/** What of a waiting item the challenge rules read: a stamp waiting on the phone has used its challenge. */
export type WaitingItem = Pick<OutboxItem, "payload">;

/** The challenge ids already on a stamp waiting on the phone, or handed out and not yet queued. */
function usedChallengeIds(
  items: readonly WaitingItem[],
  reserved: ReadonlySet<string>,
): Set<string> {
  const used = new Set<string>(reserved);
  for (const i of items) if (i.payload.kind === "stamp") used.add(i.payload.challengeId);
  return used;
}

/** A challenge's purpose; a pack saved on the phone before the batch per purpose carried start challenges only. */
function purposeOf(c: HeldChallenge): StampKind {
  return c.purpose ?? "start";
}

function usable(c: HeldChallenge, kind: StampKind, used: ReadonlySet<string>, nowMs: number) {
  return (
    purposeOf(c) === kind &&
    !used.has(c.challengeId) &&
    Date.parse(c.expiresAt) - nowMs > CHALLENGE_MARGIN_MS
  );
}

/**
 * The pre-issued challenge a stamp with no signal may use: one of the stamp's own purpose (a start, a piece of
 * evidence or the close), not already on a stamp waiting on the phone nor handed out by `reserved`, and not about to
 * run out.
 */
export function pickPackChallenge(
  challenges: readonly HeldChallenge[] | null | undefined,
  kind: StampKind,
  items: readonly WaitingItem[],
  nowMs: number,
  reserved: ReadonlySet<string> = new Set(),
): HeldChallenge | null {
  if (!challenges) return null;
  const used = usedChallengeIds(items, reserved);
  return challenges.find((c) => usable(c, kind, used, nowMs)) ?? null;
}

/**
 * A picker that remembers what it handed out. The outbox items a screen holds are the ones of its last render, and a
 * stamp is queued only after the place is read, so two pieces of evidence taken quickly with no signal would both see
 * the same free challenge; the second stamp would then fail as `challenge_used` and hold the visit's lane. A challenge
 * handed out here is never handed out again by the same picker, even when its stamp is in the end not queued (that
 * challenge is then left unused on this screen, never used twice).
 */
export function challengePicker(): (
  challenges: readonly HeldChallenge[] | null | undefined,
  kind: StampKind,
  items: readonly WaitingItem[],
  nowMs: number,
) => HeldChallenge | null {
  const handedOut = new Set<string>();
  return (challenges, kind, items, nowMs) => {
    const challenge = pickPackChallenge(challenges, kind, items, nowMs, handedOut);
    if (challenge) handedOut.add(challenge.challengeId);
    return challenge;
  };
}

/** How many usable pre-issued challenges of one purpose (a start unless said) are left on the phone. */
export function packChallengesLeft(
  challenges: readonly HeldChallenge[] | null | undefined,
  items: readonly WaitingItem[],
  nowMs: number,
  kind: StampKind = "start",
): number {
  if (!challenges) return 0;
  const used = usedChallengeIds(items, new Set());
  return challenges.filter((c) => usable(c, kind, used, nowMs)).length;
}

/**
 * What the browser says about itself in a stamp: it has no attestation, and a stamp made with no signal is marked so
 * (the server flags it and does not read the delay as a wrong clock). The server derives `silent` itself.
 */
export function stampSignalsOf(input: { offline: boolean }): StampSignals {
  return { attestation: "unavailable", ...(input.offline ? { offline: true } : {}) };
}

/** The visit as the start screen sees it: the lock, and whether the visit has started. */
export function lockOf(checklist: Pick<VisitChecklist, "presence">): "on" | "off" {
  return checklist.presence?.lock ?? "off";
}

/* ---------------------------------------------------------------------------- the sixteen ways through */

/**
 * The form each way through the lock needs.
 *   code          the licence code on the academy's own screen (weak signal or indoors)
 *   propose_place the right place, from where the inspector stands, with a photo of the new sign
 *   attempt       nobody there or closed: what was found and a photo of the gate
 *   closed        the place appears permanently closed: a photo, then the licensing officer decides
 *   refused       entry refused: by whom (a role) and a note
 *   help          not safe: the safety prompt, then "I need help" with the place shared
 *   cannot_make   the inspector cannot make it: the safety prompt, then why
 *   conflict      a conflict of interest, by kind
 *   approval      anything else: ask the supervisor, then enter the one-time code
 *   reschedule    an interrupted visit moves to another day or time
 *   none          nothing to fill in: the sheet says what happens and where it is done
 */
export type WayForm =
  | "code"
  | "propose_place"
  | "attempt"
  | "closed"
  | "refused"
  | "help"
  | "cannot_make"
  | "conflict"
  | "approval"
  | "reschedule"
  | "none";

/** When a way can be taken: before the visit starts, while it is open, or whenever. */
export type WayWhen = "before_start" | "open" | "always";

export interface WaySpec {
  form: WayForm;
  when: WayWhen;
  /** The safety prompt comes first. */
  safety: boolean;
}

/** One entry for each of the sixteen cases; a case with no entry would not compile. */
export const WAYS: Readonly<Record<PresenceCase, WaySpec>> = {
  not_there_yet: { form: "none", when: "before_start", safety: false },
  weak_signal: { form: "code", when: "before_start", safety: false },
  not_at_this_address: { form: "propose_place", when: "before_start", safety: false },
  nobody_there: { form: "attempt", when: "before_start", safety: false },
  appears_permanently_closed: { form: "closed", when: "open", safety: false },
  entry_refused: { form: "refused", when: "open", safety: false },
  not_safe: { form: "help", when: "open", safety: true },
  cannot_make_it: { form: "cannot_make", when: "before_start", safety: true },
  reassigned: { form: "none", when: "always", safety: false },
  conflict_of_interest: { form: "conflict", when: "open", safety: false },
  interrupted: { form: "reschedule", when: "open", safety: false },
  refuses_to_sign: { form: "none", when: "always", safety: false },
  no_signal_or_phone: { form: "none", when: "always", safety: false },
  no_fixed_place: { form: "none", when: "always", safety: false },
  tampering_suspected: { form: "none", when: "always", safety: false },
  anything_else: { form: "approval", when: "before_start", safety: false },
};

/** The sixteen, in the document's order. */
export const WAY_ORDER: readonly PresenceCase[] = PRESENCE_CASES;

export type WayAvailability =
  | { available: true }
  | { available: false; why: "started" | "closed" | "reassigned" };

/** Whether the visit is in a state where a way can be taken (an information row is always open). */
export function wayAvailability(
  way: PresenceCase,
  visit: { state: VisitChecklist["state"]; reassigned: boolean },
): WayAvailability {
  const spec = WAYS[way];
  if (spec.form === "none") return { available: true };
  if (visit.reassigned) return { available: false, why: "reassigned" };
  if (visit.state === "closed") return { available: false, why: "closed" };
  if (spec.when === "before_start" && visit.state === "in_progress")
    return { available: false, why: "started" };
  return { available: true };
}

/** The ways of the sheet that carry a form, in order. */
export const FORM_WAYS: readonly PresenceCase[] = WAY_ORDER.filter((w) => WAYS[w].form !== "none");

/* ----------------------------------------------------------------------------------- what is typed */

export const REASON_MIN = MODULE_REASON.min;
export const REASON_MAX = MODULE_REASON.max;
export const NOTE_MAX = 300;
/** The name of the person who refused, as they gave it: an adult's, optional, short. */
export const NAME_GIVEN_MAX = 60;

/** Why a reason cannot be sent: ten to five hundred characters, naming no person. */
export function reasonProblemOf(text: string): "short" | "long" | "person" | null {
  const t = text.trim();
  if (t.length < REASON_MIN) return "short";
  if (t.length > REASON_MAX) return "long";
  return holdsAPerson(t) ? "person" : null;
}

/** A note is optional: up to three hundred characters, naming no person. */
export function noteProblemOf(text: string, max: number = NOTE_MAX): "long" | "person" | null {
  const t = text.trim();
  if (t === "") return null;
  if (t.length > max) return "long";
  return holdsAPerson(t) ? "person" : null;
}

/** The six digits of a code the person typed (Latin whatever script), or `null` while it is not whole. */
export function sixDigits(typed: string): string | null {
  const digits = normaliseCode(typed);
  return /^\d{6}$/.test(digits) ? digits : null;
}
