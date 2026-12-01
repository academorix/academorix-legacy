import type {
  AcademyPersonRole,
  HandshakeRefusalReason,
  HandshakeSeed,
  HandshakeSkipReason,
  Representative,
  VisitChecklist,
} from "@academorix/oversight-api";
import { HANDSHAKE_ROTATE_SECONDS, normaliseCode } from "@academorix/oversight-api/checklist";
import { holdsAPerson } from "@academorix/oversight-api/privacy";

/*
 * The handshake as pure rules (INSPECTION-END-TO-END.md section 4, apps/academorix/help/src/internal/specs/oversight-api.md 12.5; no React, the
 * node test runs this file as it is). The inspector's phone holds a seed in memory and shows the six digits it
 * gives for the moment; the academy reads them on its own screen, sees who is at the door and confirms. It is a
 * confirmation, never a key: a refusal or a skip is recorded and the visit goes on. Nothing here ever judges the
 * academy: a handshake state is a fact of the visit, said in neutral words.
 */

export type HandshakeState = "not_started" | "confirmed" | "skipped" | "refused";
/** The two moments the inspector shows a code: arriving and leaving. (`reveal` belongs to a mystery visit's end.) */
export type InspectorPhase = "start" | "close";
export const INSPECTOR_PHASES: readonly InspectorPhase[] = ["start", "close"];

/** How often the inspector's screen asks whether the academy has answered, while its code is on show. */
export const POLL_MS = 3000;

/* ----------------------------------------------------------------------------------------- who is asked */

/** What the visit offers the inspector for a phase: nothing, or the code (a first time, or again after an answer that was not a yes). */
export type HandshakeOffer = { kind: "none" } | { kind: "offer"; state: HandshakeState };

/**
 * Whether a visit's page offers the handshake for a phase. Never for a mystery visit (it has none at the start and
 * nothing on screen that looks like an inspection); only to the visit's own inspector; the start before the visit
 * has begun, the close while it is open.
 */
export function offerOf(
  checklist: Pick<VisitChecklist, "visitKind" | "canAnswer" | "state" | "handshake">,
  phase: InspectorPhase,
): HandshakeOffer {
  if (checklist.visitKind === "mystery") return { kind: "none" };
  if (!checklist.canAnswer) return { kind: "none" };
  if (phase === "start" && checklist.state !== "not_started") return { kind: "none" };
  if (phase === "close" && checklist.state !== "in_progress") return { kind: "none" };
  return { kind: "offer", state: checklist.handshake?.[phase] ?? "not_started" };
}

/* ------------------------------------------------------------------------------------ the changing code */

/** The seed as the phone keeps it: in memory, with the end of its life as a number. Never stored, never sent on. */
export interface HeldSeed {
  handshakeId: string;
  phase: InspectorPhase;
  seed: string;
  rotateSeconds: number;
  expiresAtMs: number;
  /** The token the public page is opened with, for an academy off Academorix. */
  publicToken: string;
}

export function heldSeedOf(seed: HandshakeSeed): HeldSeed | null {
  if (seed.phase !== "start" && seed.phase !== "close") return null;
  return {
    handshakeId: seed.handshakeId,
    phase: seed.phase,
    seed: seed.seed,
    rotateSeconds: seed.rotateSeconds > 0 ? seed.rotateSeconds : HANDSHAKE_ROTATE_SECONDS,
    expiresAtMs: Date.parse(seed.expiresAt),
    publicToken: seed.publicToken,
  };
}

/** "482913" is read as "482 913": two groups of three, in Latin digits. */
export const groupCode = (code: string): string => `${code.slice(0, 3)} ${code.slice(3)}`;

export interface CodeFace {
  /** Six digits. */
  code: string;
  /** The same, grouped for reading. */
  text: string;
  /** Whole seconds until the digits change (1 to `rotateSeconds`). */
  secondsLeft: number;
  /** How much of this window is left, 0 to 1 (for a bar). */
  fractionLeft: number;
  /** Which window of the clock the code belongs to (a change of it is a change of the digits). */
  window: number;
}

/** What turns a seed and a moment into the six digits. The demo installs its keyless mix (`src/functions/demo/device-proofs.function.ts`); a production build installs none until the service's own derivation exists (platform ask A12). */
export type CodeDeriver = (seed: string, atMs: number, rotateSeconds: number) => string;

let deriver: CodeDeriver | null = null;

/** Installs the build's code derivation; `null` removes it. */
export function installCodeDeriver(next: CodeDeriver | null): void {
  deriver = next;
}

/** Whether the seed has come to the end of its life: the code is then not shown. */
export const seedExpired = (held: HeldSeed, nowMs: number): boolean =>
  Number.isFinite(held.expiresAtMs) && nowMs >= held.expiresAtMs;

/**
 * The digits for a moment, worked out here from the seed with the installed derivation: the same six digits the
 * server derives, with no connection. `null` once the seed has expired, and in a build with no derivation
 * installed (a production build: no code is shown that anyone could work out from the seed alone).
 */
export function codeFaceOf(held: HeldSeed, nowMs: number): CodeFace | null {
  if (!deriver || seedExpired(held, nowMs)) return null;
  const windowMs = held.rotateSeconds * 1000;
  const window = Math.floor(nowMs / windowMs);
  const endsAt = (window + 1) * windowMs;
  const code = deriver(held.seed, nowMs, held.rotateSeconds);
  return {
    code,
    text: groupCode(code),
    secondsLeft: Math.max(1, Math.ceil((endsAt - nowMs) / 1000)),
    fractionLeft: Math.min(1, Math.max(0, (endsAt - nowMs) / windowMs)),
    window,
  };
}

/* ------------------------------------------------------------------------------------ the inspector's stage */

export type BeginState = "idle" | "pending" | "offline" | "refused" | "failed";

export type HandshakeStage =
  /** The seed is being made. */
  | "starting"
  /** The seed needs a connection once to be made and there is none. */
  | "no_connection"
  /** The server did not make it (the visit is closed, not started) or something else failed. */
  | "failed"
  /** The code is on screen and the academy is confirming. */
  | "showing"
  /** The seed's life is over: a new code is one press away. */
  | "expired"
  | "confirmed"
  | "refused"
  | "skipped";

/**
 * Where the inspector's screen is. The academy's answer is read from the visit (`handshake.<phase>`), so an
 * answer already on the visit when the code was made (an earlier refusal) is the baseline and does not count as
 * this code's answer: only a change from it does (a yes where there was a no). A second refusal of a new code
 * shows no change on the visit: the contract has no read of one handshake's state (spec gap).
 */
export function stageOf(input: {
  held: HeldSeed | null;
  nowMs: number;
  begin: BeginState;
  baseline: HandshakeState;
  current: HandshakeState;
  /** The inspector skipped it on this screen. */
  skippedHere: boolean;
}): HandshakeStage {
  if (input.skippedHere) return "skipped";
  if (input.current === "confirmed") return "confirmed";
  if (input.current !== input.baseline) {
    if (input.current === "refused") return "refused";
    if (input.current === "skipped") return "skipped";
  }
  if (!input.held) {
    if (input.begin === "pending" || input.begin === "idle") return "starting";
    if (input.begin === "offline") return "no_connection";
    return "failed";
  }
  return seedExpired(input.held, input.nowMs) ? "expired" : "showing";
}

/** Whether the inspector's screen should be asking the visit again: the code is on show and no answer has come. */
export const shouldPoll = (stage: HandshakeStage): boolean => stage === "showing";

/** The reasons for skipping, in the contract's order. */
export const SKIP_REASONS: readonly HandshakeSkipReason[] = [
  "academy_off_system",
  "no_one_to_scan",
  "camera_failed",
  "other",
];

/** The reasons an academy gives for not confirming, in the contract's order. */
export const REFUSAL_REASONS: readonly HandshakeRefusalReason[] = [
  "not_expected",
  "cannot_verify",
  "no_one_available",
  "other",
];

/** The address an academy off Academorix opens: the token sits in the fragment, which no server and no referrer ever sees. */
export const publicLinkOf = (origin: string, token: string): string =>
  `${origin.replace(/\/$/, "")}/confirm-visit#${token}`;

/** The token a public address carries in its fragment (`#pt_...` or `#t=pt_...`), or `null` when it carries none that could be one. */
export function tokenOfHash(hash: string): string | null {
  const raw = hash.replace(/^#/, "").trim();
  const value = raw.startsWith("t=") ? raw.slice(2) : raw;
  return /^[A-Za-z0-9_-]{8,128}$/.test(value) ? value : null;
}

/* ---------------------------------------------------------------------------------- who stands for the academy */

export const REPRESENTATIVE_ROLES: readonly AcademyPersonRole[] = [
  "owner",
  "manager",
  "coach",
  "reception",
  "security",
  "other",
];
/** The name as given: an adult's, at most this long. */
export const REPRESENTATIVE_NAME_MAX = 60;

export type RepresentativeProblem = "role" | "name" | "long" | "person";

export interface RepresentativeDraft {
  role: string | null;
  name: string;
}

/**
 * What stops a representative from being sent: a role is needed, a name of one to sixty characters, naming no
 * person (the contract's rule for free text: a reference to a child, an email address or an identifying number
 * is refused; a name itself cannot be recognised, so the field's hint and the writer's duty stay).
 */
export function representativeProblemsOf(draft: RepresentativeDraft): RepresentativeProblem[] {
  const out: RepresentativeProblem[] = [];
  if (!draft.role || !REPRESENTATIVE_ROLES.includes(draft.role as AcademyPersonRole))
    out.push("role");
  const name = draft.name.trim();
  if (name.length === 0) out.push("name");
  else if (name.length > REPRESENTATIVE_NAME_MAX) out.push("long");
  else if (holdsAPerson(name)) out.push("person");
  return out;
}

/** The representative the draft is, or `null` while it has a problem. */
export function representativeOf(draft: RepresentativeDraft): Representative | null {
  if (representativeProblemsOf(draft).length > 0) return null;
  return { role: draft.role as AcademyPersonRole, displayName: draft.name.trim() };
}

/* ----------------------------------------------------------------------------------- the receipt at the close */

export type ReceiptChoice = "received" | "declined" | "refused";
export const RECEIPT_CHOICES: readonly ReceiptChoice[] = ["received", "declined", "refused"];
/** Where the academy signs: its own screen, or the inspector's phone handed to its person (the weakest form). */
export type SignedOn = "academy_screen" | "this_phone";

export interface ClosePart {
  receipt: ReceiptChoice;
  /** The older form of the same answer (`closeVisit` still takes it): refusing to sign is a decline of it. */
  signature: "signed" | "declined";
  representative?: Representative;
  /** The academy signed on the inspector's phone: flagged `hand_phone`. */
  handPhone?: true;
}

export type ClosePartResult =
  | { ok: true; part: ClosePart }
  | { ok: false; problems: RepresentativeProblem[] };

/**
 * What the sign-off sends for the academy's part. "Received" means the academy saw the findings, not that it
 * agrees. Signing on this phone needs the person's role and name (nobody else knows who held the phone) and is
 * flagged as the weakest form; refusing to sign is recorded and never stops the close.
 */
export function closePartOf(input: {
  choice: ReceiptChoice;
  signedOn: SignedOn;
  role: string | null;
  name: string;
}): ClosePartResult {
  const signature = input.choice === "received" ? "signed" : "declined";
  if (input.choice === "received" && input.signedOn === "this_phone") {
    const representative = representativeOf({ role: input.role, name: input.name });
    if (!representative)
      return {
        ok: false,
        problems: representativeProblemsOf({ role: input.role, name: input.name }),
      };
    return {
      ok: true,
      part: { receipt: "received", signature, representative, handPhone: true },
    };
  }
  return { ok: true, part: { receipt: input.choice, signature } };
}

/* ------------------------------------------------------------------------------ the facts on the visit page */

export interface HandshakeFact {
  phase: InspectorPhase;
  state: HandshakeState;
}

/** The two handshakes of a visit as facts, start first. Absent on a visit that has no handshake (an older read). */
export function handshakeFactsOf(
  handshake: VisitChecklist["handshake"] | undefined,
): readonly HandshakeFact[] {
  if (!handshake) return [];
  return INSPECTOR_PHASES.map((phase) => ({ phase, state: handshake[phase] }));
}

/** The catalogue key of a fact's sentence: `oversight.handshake.fact.<phase>.<state>`. */
export const factKey = (fact: HandshakeFact): string =>
  `oversight.handshake.fact.${fact.phase}.${fact.state}`;

/* ------------------------------------------------------------------------------ what an answer of a call means */

interface ErrorLike {
  code?: unknown;
  reason?: unknown;
  kind?: unknown;
}

const errorOf = (e: unknown): ErrorLike => (typeof e === "object" && e !== null ? e : {});

/** What a refused lookup of the academy's side is, for the page to answer in the right words. */
export type LookupFailure = "not_found" | "locked" | "offline" | "not_available" | "other";

export function lookupFailureOf(error: unknown): LookupFailure {
  const e = errorOf(error);
  if (e.code === "not_found") return "not_found";
  if (e.code === "resource_exhausted") return "locked";
  if (e.code === "unavailable" && e.kind === "network") return "offline";
  if (e.code === "permission_denied") return "not_available";
  return "other";
}

/**
 * What a refused step of the public page is. The contract answers ONE `code_invalid` for a code that was never
 * sent, one that ran out, one already used and another academy's, so the page cannot tell them apart and says so:
 * it names the ways a code can fail and offers a new one. `locked` is the fifth wrong try.
 */
export type PublicFailure =
  | "wrong_code"
  | "locked"
  | "limited"
  | "offline"
  | "person"
  | "fields"
  | "other";

export function publicFailureOf(error: unknown): PublicFailure {
  const e = errorOf(error);
  if (e.reason === "code_invalid") return "wrong_code";
  if (e.code === "resource_exhausted")
    return e.reason === "too_many_attempts" ? "locked" : "limited";
  if (e.code === "unavailable" && e.kind === "network") return "offline";
  if (e.code === "invalid_argument") return e.reason === "person_in_text" ? "person" : "fields";
  return "other";
}

/** The code the person typed, as six Latin digits, or `null` while it is not whole. */
export function enteredCode(typed: string): string | null {
  const digits = normaliseCode(typed);
  return /^\d{6}$/.test(digits) ? digits : null;
}
