/**
 * @file step-up-readers.service.ts
 * @description Purpose: what iam's "Confirm it's you" checks ask (ACA-3565): the platform flag
 * `security.stepUpPolicy`, the academy's `security.stepUp.actions` rows, whether the member has a
 * factor to prove, and identity's ledger, which binds a proof to the kind of change it confirmed.
 * Boundary: `requireStepUpFor` (platform/service-kit/step-up-policy.ts) decides; here only the
 * calls. Here, not in the shared kit: Encore attributes a `~encore/clients` call to the service
 * whose file makes it. The academy is the caller's own (AuthData), never a request field.
 * Governing contract: platform/service-kit/step-up-policy.ts.
 */
import { STEP_UP_POLICY_FLAG, STEP_UP_POLICY_SETTING_KEY } from "@academorix/domain";
import { config, identity, settings } from "~encore/clients";

import type { StepUpPolicyReaders } from "../../../../../service-kit/step-up-policy";

/**
 * The readers for a caller in academy `tenantId` (the caller's AuthData tenant; null outside an
 * academy, where no academy rows exist and an optional act asks).
 */
export function stepUpReaders(tenantId: string | null): StepUpPolicyReaders {
  return {
    flag: () => config.platformCapabilityFlag({ key: STEP_UP_POLICY_FLAG }),
    policy: async () => {
      if (!tenantId) return undefined;
      const r = await settings.tenantValues({
        tenantIds: [tenantId],
        keys: [STEP_UP_POLICY_SETTING_KEY],
      });
      return r.tenants[0]?.values[STEP_UP_POLICY_SETTING_KEY];
    },
    enrolled: () => identity.secondFactorEnrolled(),
    // Identity's ledger: each kind of change has its own window (step-up-claim.action.ts).
    claim: (r) => identity.claimStepUpProof(r),
  };
}
