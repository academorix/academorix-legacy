/**
 * @file guardian-attestation.ts
 * @description ACA-2550 (Legal v2.2 T04): people's side of the guardian 18+ and authority
 * attestation. Reads the platform flag `people.guardianAttestation` and turns what the app sent
 * into the evidence to store, or the refusal. The rule itself (what is valid, the text, its
 * version, the codes) is `@academorix/domain` enrollment/guardian-attestation.ts.
 *
 *   flag on   a missing or invalid attestation is refused before anything is written
 *             (invalid_argument; an outdated text version is failed_precondition: reload)
 *   flag off  nothing is refused (today's behaviour); a valid attestation is still stored
 *
 * Where it is asked: the family app's and the public link's registration request
 * (`../../crm/actions/registrations.action.ts`), and accepting a guardian family invite (`invites.ts`). The front desk
 * converting a trialist asks nothing: the guardian attests when they accept the family invite that
 * links them to the child, as every staff-added guardian does.
 *
 * Purpose: one flag read and one refusal shape for both places.
 * Boundary: platform-wide flag (no academy or user switches it); never logs a value.
 * Runtime: Encore service (people).
 * Governing contract: Linear ACA-2550; packages/academorix/api/src/core/flags.ts.
 */
import {
  GUARDIAN_ATTESTATION_REFUSALS,
  guardianAttestationEvidence,
  guardianAttestationProblem,
  type GuardianAttestationEvidence,
  type GuardianAttestationInput,
  type GuardianAttestationVia,
} from "@academorix/domain";
import { APIError } from "encore.dev/api";
import { config } from "~encore/clients";

import { withCode } from "../../../../../../platform/service-kit/errors";

/** The platform flag that turns the refusal on. */
export const GUARDIAN_ATTESTATION_FLAG = "people.guardianAttestation";

/** What a request may carry (every field optional on the wire; the domain rule judges it). */
export type GuardianAttestationWire = Partial<GuardianAttestationInput>;

let lastRead: boolean | null = null;
let pinned: boolean | null = null;

/**
 * Whether a missing or invalid attestation is refused now. A read that fails keeps the last value
 * read, else off: with the flag off in every environment until the apps send the attestation, an
 * outage must not refuse every registration (the evidence is stored either way).
 *
 * @returns true when the flag is on
 */
export async function guardianAttestationOn(): Promise<boolean> {
  if (pinned !== null) return pinned;
  try {
    lastRead = (await config.platformCapabilityFlag({ key: GUARDIAN_ATTESTATION_FLAG })).on;
    return lastRead;
  } catch {
    return lastRead ?? false;
  }
}

/**
 * Tests (`encore test` only): pin the flag, or `null` to read the flag store again.
 *
 * @param on - the value to pin, or null
 */
export function setGuardianAttestationForTest(on: boolean | null): void {
  pinned = on;
}

/**
 * The refusal for an attestation the server can't accept: invalid_argument with the field, or
 * failed_precondition for an outdated text version (the app reloads and asks again).
 *
 * @param input - what the app sent
 * @returns the error to throw, or null when the attestation is valid
 */
export function guardianAttestationRefusal(
  input: GuardianAttestationWire | null | undefined,
): APIError | null {
  const problem = guardianAttestationProblem(input);
  if (!problem) return null;
  const { field, message } = GUARDIAN_ATTESTATION_REFUSALS[problem];
  const details = { fields: [{ field, message }] };
  // Literal codes (the K1 coverage test reads them); the same as GUARDIAN_ATTESTATION_REFUSALS.
  switch (problem) {
    case "missing":
      return withCode(
        APIError.invalidArgument(message).withDetails(details),
        "people_guardian_attestation_required",
      );
    case "not_adult":
      return withCode(
        APIError.invalidArgument(message).withDetails(details),
        "people_guardian_must_be_adult",
      );
    case "no_authority":
      return withCode(
        APIError.invalidArgument(message).withDetails(details),
        "people_guardian_authority_required",
      );
    case "outdated":
      return withCode(
        APIError.failedPrecondition(message).withDetails(details),
        "people_guardian_attestation_outdated",
      );
  }
}

/**
 * The evidence to store for what the app sent; throws the refusal when the attestation is
 * required (`required`, the flag's answer) and isn't valid. Without a requirement an invalid or
 * missing attestation stores nothing and refuses nothing.
 *
 * @param input - what the app sent
 * @param required - whether the flag is on for this act
 * @param by - the signed-in guardian, or null on the public link
 * @param via - where it was given
 * @param at - now
 * @returns the evidence, or null
 */
export function attestationOrRefuse(
  input: GuardianAttestationWire | null | undefined,
  required: boolean,
  by: string | null,
  via: GuardianAttestationVia,
  at: Date = new Date(),
): GuardianAttestationEvidence | null {
  if (required) {
    const refusal = guardianAttestationRefusal(input);
    if (refusal) throw refusal;
  }
  return guardianAttestationEvidence(input, at, by, via);
}

/** The audit line for stored evidence: the version only (who and when are the audit's own). */
export const attestationAuditChange = (e: GuardianAttestationEvidence | null | undefined) =>
  e ? [{ field: "guardianAttestation", after: `v${e.version}`, class: "public" as const }] : [];
