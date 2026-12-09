/*
 * Which recorded acceptance of a legal document still counts (ACA-2165, ACA-2547). An acceptance
 * records the version and the SHA-256 of the text the signer was shown, and is never rewritten.
 * A new version asks for a new acceptance only when it is material: a non-material correction
 * (v1.0.1 corrects only the company's registered name, `apps/academorix/docs/src/internal/policies/legal/v1.0.1/CHANGES.md`; v1.0.2
 * adds the Terms' trial clause and the "pilot agreement" naming, `apps/academorix/docs/src/internal/policies/legal/v1.0.2/CHANGES.md`)
 * names the version it supersedes (v1.0.3, the AI route of ACA-3058, is material: everyone accepts
 * again, `apps/academorix/docs/src/internal/policies/legal/v1.0.3/CHANGES.md`; v1.0.4, the brand in Arabic script, is a
 * non-material correction of v1.0.3, `apps/academorix/docs/src/internal/policies/legal/v1.0.4/CHANGES.md`; v1.0.5, the
 * owner-signed interim EU hosting in Helsinki, Finland, is material: everyone accepts again,
 * `apps/academorix/docs/src/internal/policies/legal/v1.0.5/CHANGES.md`), and an acceptance of that version (or of anything it in turn
 * superseded without a material change) still satisfies the current one: nobody is asked again. The founding agreement's versions are
 * platform settings, not in this list: only its exact current version counts.
 *
 * Only a MATERIAL version asks anyone again (CTO ruling of 3 Dec 2026, ACA-3953): the academy
 * re-acceptance (`renewal_due`, through `satisfyingVersions`) and the first-use family consent
 * version (`FAMILY_CONSENT_VERSION`, built from `materialVersionOf`) both follow the newest material
 * version the current one rests on, never the current version itself. Every row declares `material`.
 */

/** One version of the in-repository legal documents (terms, DPA, privacy notice). */
export interface LegalVersionInfo {
  version: string;
  /** A material change: everyone accepts again. False for a correction that changes no right or duty. */
  material: boolean;
  /** The version a non-material correction supersedes (its acceptances still count); null for the first. */
  supersedes: string | null;
}

/** The versions of the legal documents, oldest first; the last is current (`LEGAL_VERSION`). */
export const LEGAL_VERSIONS: readonly LegalVersionInfo[] = [
  { version: "1.0", material: true, supersedes: null },
  { version: "1.0.1", material: false, supersedes: "1.0" },
  { version: "1.0.2", material: false, supersedes: "1.0.1" },
  // The AI route (2 Dec 2026, ACA-3058): the default provider and the route of athlete data change.
  { version: "1.0.3", material: true, supersedes: "1.0.2" },
  // The brand written in Arabic script in the Arabic privacy notice and DPA (3 Dec 2026, ACA-3058).
  { version: "1.0.4", material: false, supersedes: "1.0.3" },
  // The interim EU hosting in Milan, Italy (3 Dec 2026, ACA-3137; signed by the owner, 3 Dec 2026,
  // FIG-88): where academy data is stored changes, so academies and families are asked again.
  { version: "1.0.5", material: true, supersedes: "1.0.4" },
  // The Hetzner hosting in Helsinki, Finland (9 Dec 2026, ACA-4070; the owner signed the Hetzner pack,
  // 9 Dec 2026): a new hosting provider and place, so academies and families are asked again.
  { version: "1.0.6", material: true, supersedes: "1.0.5" },
];

/**
 * The versions whose acceptance satisfies `current`: itself, then, while each version is a
 * non-material correction, the version it supersedes. A material version stops the chain.
 */
export function satisfyingVersions(
  current: string,
  versions: readonly LegalVersionInfo[] = LEGAL_VERSIONS,
): string[] {
  const out = [current];
  let info = versions.find((v) => v.version === current);
  while (info && !info.material && info.supersedes !== null && !out.includes(info.supersedes)) {
    const prev: string = info.supersedes;
    out.push(prev);
    info = versions.find((v) => v.version === prev);
  }
  return out;
}

/**
 * The material version `current` rests on: `current` itself when it is material, else the version
 * its chain of non-material corrections starts from (v1.0.4 rests on v1.0.3, v1.0.2 on v1.0). It is
 * the key every re-ask follows (ACA-3953): a non-material version leaves it unchanged, so nobody is
 * asked again; a material one moves it. A version not in `versions` rests on itself.
 */
export function materialVersionOf(
  current: string,
  versions: readonly LegalVersionInfo[] = LEGAL_VERSIONS,
): string {
  const chain = satisfyingVersions(current, versions);
  return (
    chain.find((v) => versions.find((info) => info.version === v)?.material === true) ??
    chain[chain.length - 1] ??
    current
  );
}

/**
 * Whether an acceptance of `accepted` satisfies the version accepted now. The founding agreement
 * (`inRepo` false) counts only at its exact version.
 */
export function acceptanceSatisfies(
  accepted: string,
  current: string,
  inRepo: boolean,
  versions: readonly LegalVersionInfo[] = LEGAL_VERSIONS,
): boolean {
  if (!inRepo) return accepted === current;
  return satisfyingVersions(current, versions).includes(accepted);
}

/** The fields of a recorded acceptance this rule reads. */
export interface AcceptanceLike {
  kind: string;
  version: string;
  acceptedAt: string;
}

/**
 * The acceptance that counts for `kind` at `current` (null: to do): the latest one whose version
 * satisfies it. The record is returned as stored, with the version and hash the person accepted.
 */
export function satisfyingAcceptance<T extends AcceptanceLike>(
  kind: string,
  current: string | null,
  acceptances: readonly T[],
  inRepo: boolean,
  versions: readonly LegalVersionInfo[] = LEGAL_VERSIONS,
): T | null {
  if (current === null) return null;
  return (
    acceptances
      .filter((a) => a.kind === kind && acceptanceSatisfies(a.version, current, inRepo, versions))
      .sort((a, b) => b.acceptedAt.localeCompare(a.acceptedAt))[0] ?? null
  );
}
