import type {
  AcademyRef,
  FindingSeverity,
  Idempotent,
  IsoDate,
  IsoDateTime,
  LocalizedText,
  PersonPicture,
} from "./common";
import type { AcademyPersonRole, AssuranceLevel } from "./presence";
import type { VisitKind } from "./visit-kinds";

/*
 * INSPECTIONS domain and the academy's side: the handshake and the receipt (INSPECTION-END-TO-END.md
 * sections 4 and 8; OVERSIGHT-INSPECTION-IMPACT.md section 3.7).
 *
 * - The inspector's phone shows a code that changes every `rotateSeconds`. The academy's person on duty
 *   scans or reads it on their own screen and sees the inspector's name, **official photo**, the
 *   authority and the kind of visit, then confirms. Both screens show a tick. The handshake is a
 *   **confirmation, never a key**: a visit goes on when it is refused or skipped, and the record says why.
 * - The code is derived from a seed the phone holds, so it works offline; the seed and the public token
 *   are secrets shown once (`WITHHELD_CALLS`). The lookup answers one thing for an unknown, expired or
 *   used code (`not_found`), is rate limited, and never carries a position, a flag or a mystery visit.
 * - An academy that is **not on Academorix** confirms on a public page opened by the same token, with a
 *   one-time code sent to the contact on its licence. Before that code the page reveals nothing; after it
 *   only the inspector's name and photo, the authority and the kind of visit.
 * - The academy signs **"Received"**, never "agreed". Signing on the inspector's phone ("hand the
 *   phone") is the weakest form and is flagged (assurance `hand_phone`, owner question 9, assumed).
 */

export type HandshakePhase = "start" | "close" | "reveal";

export interface BeginHandshakeInput extends Idempotent {
  inspectionId: string;
  phase: HandshakePhase;
}

/** What the inspector's phone needs to show the code and keep it changing. A secret: never cached. */
export interface HandshakeSeed {
  handshakeId: string;
  phase: HandshakePhase;
  /** The secret the phone derives the code from (`handshakeCodeOf`). */
  seed: string;
  rotateSeconds: number;
  expiresAt: IsoDateTime;
  /** The token the public page is opened with, for an academy off Academorix. */
  publicToken: string;
}

export interface HandshakeCodeInput {
  code: string;
}

export interface LookupHandshakeInput extends Idempotent, HandshakeCodeInput {}

/** The person the academy sees: name and approved photo (an official's, shown on the academy's screen only). */
export interface HandshakeInspector {
  name: LocalizedText;
  initials: string;
  picture?: PersonPicture;
}

export interface HandshakeLookup {
  handshakeId: string;
  phase: HandshakePhase;
  inspector: HandshakeInspector;
  authority: { name: LocalizedText; shortName: string };
  kind: VisitKind;
}

/** Who stands for the academy: a role and the name as given. Adults only. */
export interface Representative {
  role: AcademyPersonRole;
  displayName: string;
}

export interface ConfirmHandshakeInput extends Idempotent, HandshakeCodeInput {
  representative: Representative;
}

export interface HandshakeConfirmation {
  handshakeId: string;
  phase: HandshakePhase;
  confirmedAt: IsoDateTime;
  representative: Representative;
}

export type HandshakeRefusalReason =
  | "not_expected"
  | "cannot_verify"
  | "no_one_available"
  | "other";

export interface RefuseHandshakeInput extends Idempotent, HandshakeCodeInput {
  reason: HandshakeRefusalReason;
}

export interface HandshakeRefusal {
  handshakeId: string;
  phase: HandshakePhase;
  /** A refusal is recorded as obstruction, like a refused entry; the visit goes on. */
  recordedAs: "obstruction";
  refusedAt: IsoDateTime;
}

export type HandshakeSkipReason =
  | "academy_off_system"
  | "no_one_to_scan"
  | "camera_failed"
  | "other";

export interface SkipHandshakeInput extends Idempotent {
  inspectionId: string;
  phase: HandshakePhase;
  reason: HandshakeSkipReason;
}

export interface HandshakeSkip {
  inspectionId: string;
  phase: HandshakePhase;
  reason: HandshakeSkipReason;
  /** The record says "not confirmed by the academy". */
  recordedAs: "not_confirmed";
  at: IsoDateTime;
}

export interface RequestPublicHandshakeCodeInput extends Idempotent {
  token: string;
}

/** The same answer for every token, known or not: nothing is revealed before the code. */
export interface PublicHandshakeCodeRequested {
  sent: true;
  /** Seconds before another code may be asked for. */
  retryAfterSeconds: number;
}

export interface CompletePublicHandshakeInput extends Idempotent {
  token: string;
  /** The one-time code that was sent to the contact on the licence. */
  code: string;
  representative: Representative;
}

export interface PublicHandshakeResult {
  inspector: HandshakeInspector;
  authority: { name: LocalizedText; shortName: string };
  kind: VisitKind;
  confirmedAt: IsoDateTime;
}

/* ------------------------------------------------------------------ the receipt */

export type ReceiptState = "waiting" | "received" | "declined" | "refused";

export interface ReceiptFinding {
  findingId: string;
  /** A key of the app's checklist wording (`oversight.field.item.<key>`) or a standard key. */
  textKey: string;
  severity: FindingSeverity;
  replyBy: IsoDate;
}

/** The summary on the academy's own screen before the inspector leaves the gate. */
export interface VisitReceipt {
  visitId: string;
  academy: AcademyRef;
  kind: VisitKind;
  date: IsoDate;
  inspector: HandshakeInspector;
  /** Both sides hold the same times: from the start handshake and the close handshake. */
  startedAt?: IsoDateTime;
  endedAt?: IsoDateTime;
  findings: readonly ReceiptFinding[];
  state: ReceiptState;
  receivedAt?: IsoDateTime;
  representative?: Representative;
  assurance?: AssuranceLevel;
}

export interface SignReceivedInput extends Idempotent {
  visitId: string;
  /** `received`: saw the findings, not that the academy agrees. `declined`: will not receive. */
  decision: "received" | "declined";
  representative: Representative;
}

export interface HandshakeApi {
  /**
   * The inspector's phone asks for the seed of the changing code for a phase. `failed_precondition` with
   * reason `not_started` (for `close`) or `visit_closed`. Never for a mystery visit. A secret.
   */
  beginHandshake(input: BeginHandshakeInput): Promise<HandshakeSeed>;
  /**
   * The academy reads the code: the inspector's name and photo, the authority, the kind of visit.
   * `not_found` for an unknown, expired or used code, with one message. Rate limited.
   */
  lookupHandshake(input: LookupHandshakeInput): Promise<HandshakeLookup>;
  /** The academy confirms: both sides hold a tick and the same time. Needs an academy official. */
  confirmHandshake(input: ConfirmHandshakeInput): Promise<HandshakeConfirmation>;
  /** The academy refuses: recorded as obstruction; the visit goes on. */
  refuseHandshake(input: RefuseHandshakeInput): Promise<HandshakeRefusal>;
  /** The inspector skips it with a reason (an academy off Academorix, no one to scan, a broken camera). */
  skipHandshake(input: SkipHandshakeInput): Promise<HandshakeSkip>;
  /** The public page: sends the one-time code to the contact on the licence. The same answer for every token. */
  requestPublicHandshakeCode(
    input: RequestPublicHandshakeCodeInput,
  ): Promise<PublicHandshakeCodeRequested>;
  /** The public page: confirms with the one-time code. `code_invalid` (identical for every failure) and `too_many_attempts`. */
  completePublicHandshake(input: CompletePublicHandshakeInput): Promise<PublicHandshakeResult>;
  /** The academy's summary of a visit, on its own screen. `not_found` for a visit that is not its own. */
  getVisitReceipt(query: { visitId: string }): Promise<VisitReceipt>;
  /** The academy signs "Received" (or declines). Needs an academy official; recorded with its assurance. */
  signReceived(input: SignReceivedInput): Promise<VisitReceipt>;
}
