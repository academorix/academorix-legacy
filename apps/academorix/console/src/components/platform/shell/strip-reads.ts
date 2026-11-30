import { useOpenInAppStripRead } from "@/components/dashboard/apps/open-in-app";
import { usePlanStripReads } from "@/components/dashboard/plan/plan-banner";
import { useSandboxStripRead } from "@/components/dashboard/sandbox/sandbox-banner";
import { useFactorStripRead } from "@/components/dashboard/security/factor-gate";
import { useSupportAccessStripRead } from "@/components/help/academy-notice";
import { useImpersonationStripRead } from "@/components/impersonation-banner/impersonation-banner";
import { useSampleStripRead } from "@/components/onboarding/sample-banner";

import type { StripReads } from "./strip-model";

/**
 * Every app-strip banner's read, each from the module that owns the banner (the same rule its
 * banner draws with). Set-up mode's read is the console's one `useSetup`, passed in.
 */
export function useStripReads(setup: { settled: boolean; active: boolean }): StripReads {
  const impersonation = useImpersonationStripRead();
  const plan = usePlanStripReads();
  const factor = useFactorStripRead();
  const sandbox = useSandboxStripRead();
  const supportAccess = useSupportAccessStripRead();
  const sample = useSampleStripRead();
  const openInApp = useOpenInAppStripRead();
  return {
    impersonation,
    billing: plan.billing,
    factor,
    sandbox,
    supportAccess,
    sample,
    setup: { settled: setup.settled, show: setup.active },
    trial: plan.trial,
    openInApp,
  };
}
