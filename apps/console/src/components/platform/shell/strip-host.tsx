import { OpenInApp, OpenInAppHandoff } from "@/components/dashboard/apps/open-in-app";
import { PlanBanner } from "@/components/dashboard/plan/plan-banner";
import { SandboxBanner } from "@/components/dashboard/sandbox/sandbox-banner";
import { FactorBanner } from "@/components/dashboard/security/factor-gate";
import { SetupBanner } from "@/components/dashboard/setup/setup-banner";
import { AcademyNotice } from "@/components/help/academy-notice";
import {
  ImpersonationBanner,
  SupportSessionWatch,
} from "@/components/impersonation-banner/impersonation-banner";
import { SampleBanner } from "@/components/onboarding/sample-banner";

import { useStripDecision } from "./strip-context";
import type { StripKind, StripVariant } from "./strip-model";

/*
 * The app strip above the top bar (ui.md "The app strip: one slot, most severe first"). Where
 * each old banner went is `notice-homes.ts`, proved by its test.
 *
 * One slot for every app-wide banner: the console decides once per page visit which one it holds,
 * the most severe that is true (`strip-model.ts`, `strip-state.tsx`), before the visit paints. A
 * read that answers later never adds or swaps a banner, so the top bar never moves after paint.
 * Beside the slot, whatever it holds: the support session's watcher and the "Open in the app"
 * handoff page (it covers the screen, so it moves nothing).
 */
export function StripHost() {
  return (
    <>
      <SupportSessionWatch />
      <OpenInAppHandoff />
      <StripSlot />
    </>
  );
}

/**
 * The one slot: the decided banner, or nothing. A banner it holds keeps its box from the first
 * paint, before its own read answers (`strip-pending.tsx`).
 */
export function StripSlot() {
  const decision = useStripDecision();
  const kind = decision?.kind ?? null;
  return (
    <div data-slot="app-strip" data-strip={kind ?? undefined}>
      {kind ? <StripBanner kind={kind} variant={decision?.variant ?? null} /> : null}
    </div>
  );
}

/** The banner, told its look (`variant`) so its pending shape is the look it will show. */
function StripBanner({ kind, variant }: { kind: StripKind; variant: StripVariant | null }) {
  switch (kind) {
    case "impersonation":
      return <ImpersonationBanner />;
    case "billing":
    case "trial":
      return <PlanBanner slotted={kind} variant={variant} />;
    case "factor":
      return <FactorBanner slotted />;
    case "sandbox":
      return <SandboxBanner slotted variant={variant} />;
    case "supportAccess":
      return <AcademyNotice slotted />;
    case "sample":
      return <SampleBanner slotted variant={variant} />;
    case "setup":
      return <SetupBanner slotted />;
    case "openInApp":
      return <OpenInApp slotted />;
  }
}
