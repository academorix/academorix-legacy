/*
 * Attestation flags on the Feature flags page (ACA-2587). An attestation flag (the owner signed
 * the video privacy assessment; the AI assessment was revised for global inference) is switched on
 * only by confirming its statement, and the version confirmed is sent with the write. These are the
 * page's pure rules; the server decides again (config refuses a missing or old version).
 */

export type AttestationStatusWord = "current" | "legacy" | "stale" | "off";

export interface AttestationLike {
  version: string;
  status: AttestationStatusWord;
}

export interface FlagWithAttestation {
  key: string;
  attestation: AttestationLike | null;
}

export type AttestationTone = "success" | "warning" | "danger" | "default";

/** The chip tone of a status (the chip also carries an icon and the words). */
export function attestationTone(status: AttestationStatusWord): AttestationTone {
  if (status === "current") return "success";
  if (status === "legacy") return "warning";
  if (status === "stale") return "danger";
  return "default";
}

/** The i18n key of a status's words. */
export function attestationStatusKey(
  status: AttestationStatusWord,
):
  | "ops.flags.attest.status.current"
  | "ops.flags.attest.status.legacy"
  | "ops.flags.attest.status.stale"
  | "ops.flags.attest.status.off" {
  if (status === "current") return "ops.flags.attest.status.current";
  if (status === "legacy") return "ops.flags.attest.status.legacy";
  if (status === "stale") return "ops.flags.attest.status.stale";
  return "ops.flags.attest.status.off";
}

/** The attestation flags that are switched on but read off until confirmed again. */
export function staleAttestations<T extends FlagWithAttestation>(flags: readonly T[]): T[] {
  return flags.filter((f) => f.attestation?.status === "stale");
}

/** Switching this flag on asks the operator to confirm the statement first. */
export function needsConfirmation(flag: FlagWithAttestation | null, pick: string | null): boolean {
  return !!flag?.attestation && pick === "on";
}

/**
 * What the write carries for an attestation: the version shown when the operator confirmed it.
 * `blocked` while confirmation is needed and not given; `none` when nothing is attested.
 */
export function attestationPayload(
  flag: FlagWithAttestation | null,
  pick: string | null,
  confirmed: boolean,
): { kind: "none" } | { kind: "blocked" } | { kind: "attest"; attestedVersion: string } {
  if (!flag?.attestation || !needsConfirmation(flag, pick)) return { kind: "none" };
  if (!confirmed) return { kind: "blocked" };
  return { kind: "attest", attestedVersion: flag.attestation.version };
}
