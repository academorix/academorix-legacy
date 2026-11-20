import { OpenInApp } from "@/components/dashboard/apps/open-in-app";
import { PlanBanner } from "@/components/dashboard/plan/plan-banner";
import { SandboxBanner } from "@/components/dashboard/sandbox/sandbox-banner";
import { FactorBanner } from "@/components/dashboard/security/factor-gate";
import { SetupBanner } from "@/components/dashboard/setup/setup-banner";
import { AcademyNotice } from "@/components/help/academy-notice";
import { ImpersonationBanner } from "@/components/impersonation-banner";
import { SampleBanner } from "@/components/onboarding/sample-banner";

/*
 * The app strips above the top bar (ui.md 5e: one notice per level, the more severe stays).
 * Where each old banner went is `notice-homes.ts`, proved by its test.
 *
 * Always visible, stacked, never hidden behind another notice: they are about security or money
 * (a support session acting for the academy, a missing second factor, the plan and billing lock).
 * The slim "Open in the app" bar is a nudge, not a state, so it sits above the group below.
 *
 * "strip-quiet" is the one-at-a-time group: the academy's support access, the sandbox, sample
 * data, and set-up mode, most severe first. Only the first one that is true is drawn; when it
 * clears (or is dismissed) the next shows. Each is a `Notice` with its own words, so a person
 * who hears "sandbox" is never also told "set-up mode" on the same screen.
 */
export function StripHost() {
  return (
    <div data-slot="strip-host">
      <ImpersonationBanner />
      <FactorBanner />
      <PlanBanner />
      <OpenInApp />
      <div className="[&>*:not(:first-child)]:hidden" data-slot="strip-quiet">
        <AcademyNotice />
        <SandboxBanner />
        <SampleBanner />
        <SetupBanner />
      </div>
    </div>
  );
}
