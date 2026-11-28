import { canonicalJson } from "../checklist/hash";
import { sha256Hex } from "../core/sha256";
import type { FindingSeverity } from "../contracts/common";
import type { AssuranceLevel } from "../contracts/presence";

/*
 * The academy's receipt, bound (BACKEND-BRIEF.md section 12, "The academy's receipt"). "Received" means the academy
 * saw these findings, so the server binds the receipt to them: the ids, severities and reply dates of the findings the
 * academy's screen showed, as a SHA-256 over their canonical JSON with the visit's id. A receipt is accepted only for
 * a visit that has left the site or is being closed, only once, only for the list the academy saw (a finding added or
 * changed after the screen was drawn makes the digest differ and the academy is shown the list again), and with the
 * assurance the academy's own sign-in gave, never one the request names.
 */

export interface BoundFinding {
  findingId: string;
  severity: FindingSeverity;
  replyBy: string;
}

export interface ReceiptBinding {
  /** The findings' ids, sorted. */
  findingIds: readonly string[];
  /** SHA-256 (hex) of the canonical JSON of the visit id and the findings, sorted by id. */
  digest: string;
}

/** The binding of a receipt to the findings it covers. The same findings in any order give the same digest. */
export function receiptBindingOf(
  visitId: string,
  findings: readonly BoundFinding[],
): ReceiptBinding {
  const sorted = [...findings]
    .map((f) => ({ findingId: f.findingId, severity: f.severity, replyBy: f.replyBy }))
    .sort((a, b) => (a.findingId < b.findingId ? -1 : a.findingId > b.findingId ? 1 : 0));
  const text = canonicalJson({ v: 1, visitId, findings: sorted });
  return {
    findingIds: sorted.map((f) => f.findingId),
    digest: sha256Hex(new TextEncoder().encode(text)),
  };
}

/** Where a visit is, for the receipt. */
export type ReceiptVisitStage = "not_started" | "on_site" | "left_site" | "closing" | "closed";

/** How the academy's official signed in for the receipt (the session's, never the request's). */
export type AcademySignIn = "native_attested" | "passkey" | "password" | "inspector_phone";

/** The assurance a receipt records: what the academy's sign-in really gave. Signing on the inspector's phone is the weakest. */
export function receiptAssuranceOf(signIn: AcademySignIn): AssuranceLevel {
  switch (signIn) {
    case "native_attested":
      return "native_attested";
    case "passkey":
      return "web_passkey";
    case "password":
      return "passcode";
    default:
      return "hand_phone";
  }
}

export interface ReceiptCheckInput {
  visitId: string;
  stage: ReceiptVisitStage;
  /** The receipt was already answered (received or declined). */
  answered: boolean;
  /** The digest the academy's screen showed and sent back. */
  shownDigest: string;
  /** The findings the visit holds now. */
  findings: readonly BoundFinding[];
  signIn: AcademySignIn;
}

export type ReceiptCheck =
  | { ok: true; binding: ReceiptBinding; assurance: AssuranceLevel }
  | {
      ok: false;
      reason: "already_answered" | "visit_not_left" | "findings_changed";
    };

/**
 * Whether a receipt may be recorded. Order: once only (`already_answered`), only after the visit left the site or
 * while it is closed (`visit_not_left`), only for the list the academy saw (`findings_changed`). The digest is
 * compared in full; an empty or malformed digest never matches.
 */
export function checkReceipt(input: ReceiptCheckInput): ReceiptCheck {
  if (input.answered) return { ok: false, reason: "already_answered" };
  if (input.stage !== "left_site" && input.stage !== "closing")
    return { ok: false, reason: "visit_not_left" };
  const binding = receiptBindingOf(input.visitId, input.findings);
  const shown = typeof input.shownDigest === "string" ? input.shownDigest.toLowerCase() : "";
  if (shown.length !== binding.digest.length || shown !== binding.digest)
    return { ok: false, reason: "findings_changed" };
  return { ok: true, binding, assurance: receiptAssuranceOf(input.signIn) };
}
