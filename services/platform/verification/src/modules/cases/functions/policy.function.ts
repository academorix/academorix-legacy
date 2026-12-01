// Academorix file contract:
// Purpose: The KYC / KYB policy as settings (ACA-704, ID-D18; CTO decision on the owner's 26 Nov "apply all recommendations", replacing the open questions in apps/academorix/docs/src/internal/integrations/kyc-phase-0-decisions.md): verification.countries.enabled      countries a new check may start in: UAE on at launch, Saudi Arabia configured (its document list below) but off verification.idTypes.ae / .sa       documents accepted per country:
// Boundary: what policy.function declares and nothing the rest of the cases module owns.
// Runtime: node
// Governing contract: apps/academorix/docs/src/internal/standards/member-standard-2026-11.md
/*
 * The KYC / KYB policy as settings (ACA-704, ID-D18; CTO decision on the owner's 26 Nov "apply all
 * recommendations", replacing the open questions in apps/academorix/docs/src/internal/integrations/kyc-phase-0-decisions.md):
 *
 *   verification.countries.enabled      countries a new check may start in: UAE on at launch,
 *                                       Saudi Arabia configured (its document list below) but off
 *   verification.idTypes.ae / .sa       documents accepted per country: Emirates ID or passport
 *                                       plus visa; Saudi Arabia national ID or Iqama
 *   verification.kyc.subjects           who needs document KYC: the academy owner, payout
 *                                       beneficiaries and signatories
 *   verification.kyc.childContactStaff  staff who work with children: optional per academy, off
 *   verification.kyb.requiredBefore     business verification before the first payout and before
 *                                       a Connect paid plan
 *
 * Minors are never checked (not a setting: `evaluatePolicy` refuses before reading any of this),
 * and no raw ID number, image or provider payload is kept (ADR 0012). Pure: no Encore import, so
 * the settings registry (settings-definitions.ts) and the domain both use it.
 */

/** Countries the policy knows, each with the documents it may accept there. */
export type VerificationCountry = "AE" | "SA";
export type IdType = "emirates_id" | "passport_visa" | "national_id" | "iqama";

export const COUNTRY_ID_TYPES: Readonly<Record<VerificationCountry, readonly IdType[]>> = {
  AE: ["emirates_id", "passport_visa"],
  SA: ["national_id", "iqama"],
};
export const VERIFICATION_COUNTRIES = Object.keys(COUNTRY_ID_TYPES) as VerificationCountry[];
export const isVerificationCountry = (v: unknown): v is VerificationCountry =>
  VERIFICATION_COUNTRIES.includes(v as VerificationCountry);

/** Who needs document KYC (besides staff with child contact, which each academy decides). */
export type KycSubject = "academy_owner" | "payout_beneficiary" | "signatory";
export const KYC_SUBJECTS: readonly KycSubject[] = [
  "academy_owner",
  "payout_beneficiary",
  "signatory",
];

/** The moments business verification (KYB) must be done before. */
export type KybGate = "first_payout" | "connect_paid_plan";
export const KYB_GATES: readonly KybGate[] = ["first_payout", "connect_paid_plan"];

export const VERIFICATION_KEYS = {
  countries: "verification.countries.enabled",
  idTypes: (c: VerificationCountry) => `verification.idTypes.${c.toLowerCase()}`,
  subjects: "verification.kyc.subjects",
  childContactStaff: "verification.kyc.childContactStaff",
  kybRequiredBefore: "verification.kyb.requiredBefore",
} as const;

export interface VerificationPolicy {
  /** Countries a new check may start in. */
  countries: readonly VerificationCountry[];
  /** Documents accepted per country (configured even while the country is off). */
  idTypes: Readonly<Record<VerificationCountry, readonly IdType[]>>;
  subjects: readonly KycSubject[];
  /** The academy asks staff with child contact for a check (off unless it turns it on). */
  childContactStaff: boolean;
  kybRequiredBefore: readonly KybGate[];
}

export const DEFAULT_VERIFICATION_POLICY: VerificationPolicy = {
  countries: ["AE"],
  idTypes: COUNTRY_ID_TYPES,
  subjects: KYC_SUBJECTS,
  childContactStaff: false,
  kybRequiredBefore: KYB_GATES,
};

const subsetOf = <T extends string>(v: unknown, all: readonly T[]): v is T[] =>
  Array.isArray(v) && v.every((x) => all.includes(x as T)) && new Set(v).size === v.length;

/** The settings' validators (null = valid). Each list holds known ids only, once each. */
export const countriesError = (v: unknown): string | null =>
  subsetOf(v, VERIFICATION_COUNTRIES) ? null : `only ${VERIFICATION_COUNTRIES.join(", ")}`;
export const idTypesError =
  (country: VerificationCountry) =>
  (v: unknown): string | null =>
    subsetOf(v, COUNTRY_ID_TYPES[country]) && v.length > 0
      ? null
      : `choose at least one of ${COUNTRY_ID_TYPES[country].join(", ")}`;
export const subjectsError = (v: unknown): string | null =>
  subsetOf(v, KYC_SUBJECTS) ? null : `only ${KYC_SUBJECTS.join(", ")}`;
export const kybGatesError = (v: unknown): string | null =>
  subsetOf(v, KYB_GATES) ? null : `only ${KYB_GATES.join(", ")}`;

/**
 * The policy from stored values (keyed by setting key). A value that fails its validator (an old
 * or hand-edited row) falls back to the decided default for that key, never to "anything goes".
 */
export function policyFromValues(values: Readonly<Record<string, unknown>>): VerificationPolicy {
  const d = DEFAULT_VERIFICATION_POLICY;
  const pick = <T>(key: string, error: (v: unknown) => string | null, fallback: T): T =>
    key in values && error(values[key]) === null ? (values[key] as T) : fallback;
  const idTypes = Object.fromEntries(
    VERIFICATION_COUNTRIES.map((c) => [
      c,
      pick(VERIFICATION_KEYS.idTypes(c), idTypesError(c), d.idTypes[c]),
    ]),
  ) as Record<VerificationCountry, readonly IdType[]>;
  const staff = values[VERIFICATION_KEYS.childContactStaff];
  return {
    countries: pick(VERIFICATION_KEYS.countries, countriesError, d.countries),
    idTypes,
    subjects: pick(VERIFICATION_KEYS.subjects, subjectsError, d.subjects),
    childContactStaff: typeof staff === "boolean" ? staff : d.childContactStaff,
    kybRequiredBefore: pick(
      VERIFICATION_KEYS.kybRequiredBefore,
      kybGatesError,
      d.kybRequiredBefore,
    ),
  };
}

/** Documents accepted in `country` while it is on; empty when the country is off or unknown. */
export function acceptedIdTypes(p: VerificationPolicy, country: string): readonly IdType[] {
  return isVerificationCountry(country) && p.countries.includes(country) ? p.idTypes[country] : [];
}

/** Business verification is required before `gate`. */
export const kybRequiredBefore = (p: VerificationPolicy, gate: KybGate): boolean =>
  p.kybRequiredBefore.includes(gate);
