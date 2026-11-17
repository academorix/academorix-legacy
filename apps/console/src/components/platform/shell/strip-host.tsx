import { ImpersonationBanner } from "@/components/impersonation-banner";
import { PlanBanner } from "@/components/dashboard/plan/plan-banner";
import { FactorBanner } from "@/components/dashboard/security/factor-gate";

/*
 * The strips above the top bar. Today: the notices that must stay visible on every page because
 * they are about security or money (a support session acting for the academy, a missing second
 * factor, the plan and billing state). They stack here and scroll away with nothing; the other
 * banners keep their place until R1-10 sorts them.
 */
export function StripHost() {
  return (
    <div data-slot="strip-host">
      <ImpersonationBanner />
      <FactorBanner />
      <PlanBanner />
    </div>
  );
}
