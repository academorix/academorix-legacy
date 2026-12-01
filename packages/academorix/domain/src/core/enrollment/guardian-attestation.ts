/**
 * @file guardian-attestation.ts
 * @description Legal v2.2 T04 (ACA-2550): the guardian's adult-and-authority attestation. Before a
 * guardian asks for a place for a child (the family app, the academy's public link) or accepts a
 * family invite that links them to a child, they state that they are 18 or over and that they are
 * the child's parent or legal guardian, or hold that person's authority to act for the child. The
 * server keeps the evidence with the act: who, when, and which version of the text they agreed to.
 *
 * Purpose: one rule for what a valid attestation is, the current text and its version, and the
 * evidence stored, shared by the people service (which enforces it behind the
 * `people.guardianAttestation` flag) and the apps (which show the text and send the version).
 * Boundary: pure; no I/O, no clock (the caller passes the time).
 * Runtime: any (domain package).
 * Governing contract: Linear ACA-2550; Legal & Compliance Framework v2.2 T04.
 */

/**
 * The version of the attestation text below. Changing a word of the text needs a new version: the
 * stored evidence names the version the guardian agreed to, and an app still showing an older text
 * is refused (`outdated`) until it reloads.
 */
export const GUARDIAN_ATTESTATION_VERSION = "2026-11-30";

/** The words the guardian agrees to (English; the apps translate them under the same version). */
export const GUARDIAN_ATTESTATION_TEXT =
  "I am 18 or older. I am this child's parent or legal guardian, or I have the authority of their parent or legal guardian to register them and to act for them with this academy.";

/** What an app sends: both statements ticked, and the version of the text it showed. */
export interface GuardianAttestationInput {
  /** "I am 18 or older." */
  adult: boolean;
  /** "I am the parent or legal guardian, or act with their authority." */
  authority: boolean;
  /** The `GUARDIAN_ATTESTATION_VERSION` the app showed. */
  version: string;
}

/** Where an attestation was given. */
export type GuardianAttestationVia = "family_app" | "public_link" | "family_invite";

/** The evidence stored with the registration request or the family invite. */
export interface GuardianAttestationEvidence {
  /** The text version agreed to. */
  version: string;
  adult: true;
  authority: true;
  /** ISO time the server accepted it. */
  attestedAt: string;
  /** The signed-in guardian (`usr_…`); null on the public link, whose request names the guardian. */
  attestedBy: string | null;
  via: GuardianAttestationVia;
}

/** Why an attestation can't be accepted. */
export type GuardianAttestationProblem = "missing" | "not_adult" | "no_authority" | "outdated";

/**
 * What is wrong with an attestation, or null when it is valid against `current`. Anything not
 * exactly `true` for a statement fails it (a string "true" or a missing field is not a yes).
 *
 * @param input - the attestation the app sent, if any
 * @param current - the version the server holds (defaults to `GUARDIAN_ATTESTATION_VERSION`)
 * @returns the first problem in the order missing, not adult, no authority, outdated; or null
 */
export function guardianAttestationProblem(
  input: Partial<Record<keyof GuardianAttestationInput, unknown>> | null | undefined,
  current: string = GUARDIAN_ATTESTATION_VERSION,
): GuardianAttestationProblem | null {
  if (!input || typeof input !== "object") return "missing";
  if (input.adult !== true) return "not_adult";
  if (input.authority !== true) return "no_authority";
  if (input.version !== current) return "outdated";
  return null;
}

/**
 * The evidence to store for a valid attestation, or null when it isn't valid (nothing is stored
 * for an attestation the server would refuse).
 *
 * @param input - the attestation the app sent, if any
 * @param at - when the server accepted it
 * @param by - the signed-in guardian's user id, or null on the public link
 * @param via - where it was given
 * @param current - the version the server holds (defaults to `GUARDIAN_ATTESTATION_VERSION`)
 * @returns the evidence, or null
 */
export function guardianAttestationEvidence(
  input: Partial<Record<keyof GuardianAttestationInput, unknown>> | null | undefined,
  at: Date,
  by: string | null,
  via: GuardianAttestationVia,
  current: string = GUARDIAN_ATTESTATION_VERSION,
): GuardianAttestationEvidence | null {
  if (guardianAttestationProblem(input, current)) return null;
  return {
    version: current,
    adult: true,
    authority: true,
    attestedAt: at.toISOString(),
    attestedBy: by,
    via,
  };
}

/** The stable error code and plain words for each problem (people service refusals). */
export const GUARDIAN_ATTESTATION_REFUSALS = {
  missing: {
    code: "people_guardian_attestation_required",
    message: "Confirm that you are 18 or older and that you can act for this child",
    field: "guardianAttestation",
  },
  not_adult: {
    code: "people_guardian_must_be_adult",
    message: "A parent or guardian aged 18 or older needs to do this",
    field: "guardianAttestation.adult",
  },
  no_authority: {
    code: "people_guardian_authority_required",
    message: "Only a parent or legal guardian, or someone with their authority, can do this",
    field: "guardianAttestation.authority",
  },
  outdated: {
    code: "people_guardian_attestation_outdated",
    message: "The wording you agreed to has changed. Reload and confirm again",
    field: "guardianAttestation.version",
  },
} as const satisfies Record<
  GuardianAttestationProblem,
  { code: string; message: string; field: string }
>;
