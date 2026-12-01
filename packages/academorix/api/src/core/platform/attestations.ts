import { FLAG_CATALOGUE, type FlagDefinition, type FlagKey } from "../flags";

/*
 * Attestations (ACA-2587). Some platform flags are not rollouts but a person's statement that
 * something outside the code is true: the owner signed the video privacy assessment
 * (`video.privacy.assessmentSigned`), the AI assessment was revised for inference in any
 * geography (`ai.anthropic.globalAssessed`). Each one names the text it attests to and that
 * text's version. Config records every attestation with the operator who made it, the time and
 * the version (`flag_attestations`, config migration 6); a flag switched on without a record that
 * holds reads as off.
 *
 * When `version` changes here, every earlier attestation stops holding: the flag reads off and the
 * Ops console asks for it again. An override switched on before versioning existed (no record at
 * all) is "legacy, attested before versioning": nobody is named and no time is invented, and it
 * holds only while `version` is still `legacyCovers`, the version in force when versioning
 * shipped.
 *
 * The statement is the exact English text the operator confirms (the version is the version of
 * this text and of the document it names); it is shown as written, never translated, so the
 * version always describes what was read.
 */

export interface AttestationDefinition {
  /** The document the attestation is about (repository path). */
  document: string;
  /** The version of the statement and of the document it names. A change asks again. */
  version: string;
  /** The version an override switched on before versioning (no record) is taken to cover. */
  legacyCovers: string;
  /** What the operator confirms, in English, exactly as shown. */
  statement: string;
}

export const ATTESTATIONS = {
  "video.privacy.assessmentSigned": {
    document: "apps/academorix/docs/src/internal/policies/dpia-video-analysis.md",
    version: "2026-11-26",
    legacyCovers: "2026-11-26",
    statement:
      "The owner has signed the video analysis privacy assessment (apps/academorix/docs/src/internal/policies/dpia-video-analysis.md, version of 26 November 2026, section 18 sign-off block). I have seen the signed copy.",
  },
  "ai.anthropic.globalAssessed": {
    document:
      "apps/academorix/docs/src/internal/policies/dpia-ai-us-inference-addendum-2026-11-25.md",
    version: "2026-11-25",
    legacyCovers: "2026-11-25",
    statement:
      "The AI assessment (apps/academorix/docs/src/internal/policies/dpia-ai-us-inference-addendum-2026-11-25.md) has been revised and signed for Claude API inference in any geography, not only the United States. I have seen the signed revision.",
  },
} as const satisfies Partial<Record<FlagKey, AttestationDefinition>>;

export type AttestationKey = keyof typeof ATTESTATIONS;

export const ATTESTATION_KEYS: readonly AttestationKey[] = [
  "video.privacy.assessmentSigned",
  "ai.anthropic.globalAssessed",
];

export function isAttestationKey(key: string): key is AttestationKey {
  return Object.hasOwn(ATTESTATIONS, key);
}

export function attestationOf(key: string): AttestationDefinition | null {
  return isAttestationKey(key) ? ATTESTATIONS[key] : null;
}

/** The newest attestation row of one key (`flag_attestations`), or null when there is none. */
export interface AttestationRecord {
  /** attested: the operator confirmed `version`; withdrawn: the switch went off. */
  state: "attested" | "withdrawn";
  version: string;
}

/**
 * current: switched on and attested at the version in force.
 * legacy: switched on before versioning (no record), still at the version it is taken to cover.
 * stale: switched on, but the attestation is for another version (or was withdrawn): reads off,
 *   and the operator is asked again.
 * off: not switched on.
 */
export type AttestationStatus = "current" | "legacy" | "stale" | "off";

export function attestationStatus(
  def: AttestationDefinition,
  override: unknown,
  latest: AttestationRecord | null,
): AttestationStatus {
  if (override !== true) return "off";
  if (!latest) return def.version === def.legacyCovers ? "legacy" : "stale";
  return latest.state === "attested" && latest.version === def.version ? "current" : "stale";
}

/** The attestation holds: the flag may read on. */
export const attestationHolds = (s: AttestationStatus): boolean =>
  s === "current" || s === "legacy";

/**
 * The global overrides the flags are layered from, with every attestation flag that is switched
 * on but not held by a record removed (it then reads as its catalogue default, off everywhere).
 * Pure; `latest` holds the newest record per key.
 */
export function attestedOverrides(
  global: Readonly<Record<string, unknown>>,
  latest: Readonly<Partial<Record<string, AttestationRecord>>>,
): Record<string, unknown> {
  const out: Record<string, unknown> = { ...global };
  for (const key of ATTESTATION_KEYS) {
    const status = attestationStatus(ATTESTATIONS[key], out[key], latest[key] ?? null);
    if (status === "stale") delete out[key];
  }
  return out;
}

/** Some attestation flag is switched on, so its records must be read (most reads skip them). */
export const needsAttestationRecords = (global: Readonly<Record<string, unknown>>): boolean =>
  ATTESTATION_KEYS.some((k) => global[k] === true);

/**
 * Why a write of an attestation flag is refused; null when it may go ahead. Switching one on needs
 * the version the operator was shown, and it must be the version in force (a console showing an
 * older text is refused, so it reloads and shows the new one). Switching off needs nothing.
 */
export function attestationWriteProblem(
  key: string,
  value: unknown,
  attestedVersion: string | null | undefined,
): "version_required" | "version_stale" | null {
  const def = attestationOf(key);
  if (!def || value !== true) return null;
  const v = (attestedVersion ?? "").trim();
  if (!v) return "version_required";
  return v === def.version ? null : "version_stale";
}

/**
 * The attestation row a write of `key` appends: `attested` at the version in force when it is
 * switched on (again), `withdrawn` when a switch that was on goes off or back to the default;
 * null when nothing is attested or withdrawn, and for every other flag.
 */
export function attestationChange(
  key: string,
  before: unknown,
  value: unknown,
): AttestationRecord | null {
  const def = attestationOf(key);
  if (!def) return null;
  if (value === true) return { state: "attested", version: def.version };
  if (before === true) return { state: "withdrawn", version: def.version };
  return null;
}

/** Every attestation flag is a global-only boolean, off by default everywhere (checked by test). */
export function attestationCatalogueProblems(): string[] {
  const problems: string[] = [];
  for (const key of ATTESTATION_KEYS) {
    const flag: FlagDefinition = FLAG_CATALOGUE[key];
    if (flag.type !== "boolean") problems.push(`${key}: not a boolean`);
    if (flag.tenantOverridable || flag.userOverridable)
      problems.push(`${key}: overridable below the platform`);
    for (const env of ["development", "staging", "production"] as const)
      if (flag.default[env] !== false) problems.push(`${key}: on by default in ${env}`);
    const def = ATTESTATIONS[key];
    for (const v of [def.version, def.legacyCovers])
      if (v.length < 1 || v.length > 40)
        problems.push(`${key}: version "${v}" is not 1–40 characters`);
  }
  return problems;
}
