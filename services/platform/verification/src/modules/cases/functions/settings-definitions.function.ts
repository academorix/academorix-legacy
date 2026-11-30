// Academorix file contract:
// Purpose: settings definitions function, part of the cases module.
// Boundary: what settings-definitions.function declares and nothing the rest of the cases module owns.
// Runtime: node
// Governing contract: apps/academorix/docs/src/internal/standards/member-standard-2026-11.md
import { defineSettings } from "@academorix/settings";

import {
  COUNTRY_ID_TYPES,
  DEFAULT_VERIFICATION_POLICY,
  KYB_GATES,
  KYC_SUBJECTS,
  VERIFICATION_COUNTRIES,
  VERIFICATION_KEYS,
  countriesError,
  idTypesError,
  kybGatesError,
  subjectsError,
  type VerificationCountry,
} from "./policy.function";

/*
 * The KYC / KYB policy (ACA-704, ID-D18) as `verification.*` keys: data and pure validators only
 * (the Settings Service's registry and `pnpm academorix gen settings` import it). The defaults are the CTO's
 * decision; policy.ts explains each key and the service reads them in policy-read.ts.
 *
 * Countries, documents, who needs a check and when KYB is due are Ops' platform values
 * (`operatorOnly`): one policy for every academy. Whether staff who work with children are
 * checked is each academy's own choice, off until it turns it on.
 */

const PLATFORM = { scopes: ["platform"], permission: {}, operatorOnly: true } as const;

const idTypesKey = (country: VerificationCountry, order: number) =>
  [
    VERIFICATION_KEYS.idTypes(country),
    {
      type: "string[]",
      default: [...DEFAULT_VERIFICATION_POLICY.idTypes[country]],
      ...PLATFORM,
      validate: idTypesError(country),
      sensitivity: "public",
      i18n: {
        label: `setting.verification.idTypes.${country.toLowerCase()}`,
        description: `setting.verification.idTypes.${country.toLowerCase()}.description`,
      },
      keywords: ["kyc", "identity", "document", "id"],
      page: "platform",
      group: "verification",
      order,
      ui: {
        control: "multiselect",
        options: COUNTRY_ID_TYPES[country].map((id) => ({
          id,
          i18n: `setting.option.verificationIdType.${id}`,
        })),
      },
      surfaces: ["console"],
    },
  ] as const;

export default defineSettings("verification", {
  [VERIFICATION_KEYS.countries]: {
    type: "string[]",
    default: [...DEFAULT_VERIFICATION_POLICY.countries],
    ...PLATFORM,
    validate: countriesError,
    sensitivity: "public",
    i18n: {
      label: "setting.verification.countries.enabled",
      description: "setting.verification.countries.enabled.description",
    },
    keywords: ["kyc", "identity", "country", "uae", "saudi"],
    page: "platform",
    group: "verification",
    order: 1,
    ui: {
      control: "multiselect",
      options: VERIFICATION_COUNTRIES.map((id) => ({
        id,
        i18n: `setting.option.verificationCountry.${id}`,
      })),
    },
    surfaces: ["console"],
  },
  ...Object.fromEntries(VERIFICATION_COUNTRIES.map((c, i) => idTypesKey(c, 2 + i))),
  [VERIFICATION_KEYS.subjects]: {
    type: "string[]",
    default: [...DEFAULT_VERIFICATION_POLICY.subjects],
    ...PLATFORM,
    validate: subjectsError,
    sensitivity: "public",
    i18n: {
      label: "setting.verification.kyc.subjects",
      description: "setting.verification.kyc.subjects.description",
    },
    keywords: ["kyc", "identity", "owner", "beneficiary", "signatory"],
    page: "platform",
    group: "verification",
    order: 10,
    ui: {
      control: "multiselect",
      options: KYC_SUBJECTS.map((id) => ({ id, i18n: `setting.option.kycSubject.${id}` })),
    },
    surfaces: ["console"],
  },
  [VERIFICATION_KEYS.kybRequiredBefore]: {
    type: "string[]",
    default: [...DEFAULT_VERIFICATION_POLICY.kybRequiredBefore],
    ...PLATFORM,
    validate: kybGatesError,
    sensitivity: "public",
    i18n: {
      label: "setting.verification.kyb.requiredBefore",
      description: "setting.verification.kyb.requiredBefore.description",
    },
    keywords: ["kyb", "business", "payout", "connect"],
    page: "platform",
    group: "verification",
    order: 11,
    ui: {
      control: "multiselect",
      options: KYB_GATES.map((id) => ({ id, i18n: `setting.option.kybGate.${id}` })),
    },
    surfaces: ["console"],
  },
  [VERIFICATION_KEYS.childContactStaff]: {
    type: "boolean",
    default: DEFAULT_VERIFICATION_POLICY.childContactStaff,
    scopes: ["tenant"],
    permission: { tenant: "settings.tenant.edit" },
    sensitivity: "public",
    i18n: {
      label: "setting.verification.kyc.childContactStaff",
      description: "setting.verification.kyc.childContactStaff.description",
    },
    keywords: ["kyc", "identity", "staff", "coach", "safeguarding"],
    page: "security",
    group: "verification",
    order: 1,
    surfaces: ["console"],
  },
});
