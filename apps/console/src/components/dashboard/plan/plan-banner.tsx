import type { AcademyPlanView } from "@academorix/api";
import { useAcademyPlan } from "@academorix/api/react";
import { Clock, CreditCard, Gift, Lock } from "@gravity-ui/icons";
import { Button } from "@heroui/react";
import { useNavigate } from "react-router";

import { Notice } from "@/components/platform/notice";
import type { StripRead } from "@/components/platform/shell/strip-model";
import { useConsoleSession } from "@/lib/console-session";
import { useI18n, useT } from "@/lib/i18n";

import { trialBannerText, trialCopy } from "./trial-copy";

/*
 * The academy's trial state under the top bar (owner decision 2026-10-03):
 *   trialing  — "Your 15-day free trial ends in N days" + Choose plan. Only for people who can
 *               act on it (billing managers): a coach is not shown a countdown (backlog S18).
 *               A founding academy (ACA-2135, the server's `trialKind`) reads "Founding academy:
 *               free until <date>" + View plan instead, never the 15-day copy (trial-copy.ts).
 *   read_only — the trial ended: everything is kept and readable, writes are paused until a
 *               plan is chosen. Shown to everyone; only billing managers get the action.
 *   past_due  — the subscription's renewal failed and Stripe is retrying (`billingStatus`):
 *               billing managers are asked to update the card before the academy goes read-only.
 * The server decides (`GET /tenancy/plan`), including who manages billing (`canManageBilling`);
 * nothing is recomputed here. The billing lock and the trial are two banners of the app strip's one
 * slot (`platform/shell/strip-model.ts`), at their own severity.
 */

export function useDaysLabel() {
  const t = useT();
  return (days: number) => t("console.plan.days", { count: days });
}

/** Which app-strip banner the plan is: a billing lock (read-only, past due) or the trial countdown. */
export function planStripKind(view: AcademyPlanView, manager: boolean): "billing" | "trial" | null {
  if (view.status === "active" && view.billingStatus === "past_due") return "billing";
  if (view.status === "read_only") return "billing";
  // A running trial is news only for someone who can choose a plan.
  return view.status === "trialing" && manager ? "trial" : null;
}

/** The app strip's reads (`platform/shell/strip-model.ts`): the billing lock and the trial. */
export function usePlanStripReads(): { billing: StripRead; trial: StripRead } {
  const role = useConsoleSession().me?.consoleRole ?? null;
  const plan = useAcademyPlan(role !== null);
  const settled = role === null || plan.status !== "pending";
  const kind = plan.data ? planStripKind(plan.data, plan.data.canManageBilling === true) : null;
  return {
    billing: { settled, show: kind === "billing" },
    trial: { settled, show: kind === "trial" },
  };
}

export function PlanBanner() {
  const role = useConsoleSession().me?.consoleRole ?? null;
  const plan = useAcademyPlan(role !== null);
  if (!plan.data) return null;
  return <PlanBannerView manager={plan.data.canManageBilling === true} view={plan.data} />;
}

export function PlanBannerView({ view, manager }: { view: AcademyPlanView; manager: boolean }) {
  const { t, locale } = useI18n();
  const navigate = useNavigate();
  const kind = planStripKind(view, manager);
  if (kind === null) return null;
  if (view.status === "active" && view.billingStatus === "past_due")
    return (
      <Notice
        actions={
          manager ? (
            <Button size="sm" variant="primary" onPress={() => void navigate("/settings/plan")}>
              {t("console.plan.pastDue.action")}
            </Button>
          ) : null
        }
        data-testid="past-due-banner"
        icon={CreditCard}
        kind="warning"
        layout="banner"
        role="alert"
      >
        {t(manager ? "console.plan.pastDue.banner" : "console.plan.pastDue.bannerOther")}
      </Notice>
    );
  const readOnly = view.status === "read_only";
  const founding = trialCopy(view)?.kind === "founding";
  const message = readOnly
    ? t(manager ? "console.plan.readOnly.banner" : "console.plan.readOnly.bannerOther")
    : (trialBannerText(view, (k, v) => t.dynamic(k, k, v), locale) ?? "");
  const Icon = readOnly ? Lock : founding ? Gift : Clock;
  return (
    <Notice
      actions={
        manager ? (
          <Button
            size="sm"
            variant={readOnly ? "primary" : "secondary"}
            onPress={() => void navigate("/settings/plan")}
          >
            {founding ? t("console.plan.founding.action") : t("console.plan.choosePlan")}
          </Button>
        ) : null
      }
      data-testid={readOnly ? "read-only-banner" : founding ? "founding-banner" : "trial-banner"}
      icon={Icon}
      kind={readOnly ? "warning" : "tip"}
      layout="banner"
      role={readOnly ? "alert" : "status"}
    >
      {message}
    </Notice>
  );
}
