import type { AcademyPlanView } from "@academorix/api";
import { useAcademyPlan } from "@academorix/api/react";
import { roleMayHave } from "@academorix/iam";
import { Clock, Lock } from "@gravity-ui/icons";
import { Button } from "@heroui/react";
import { useNavigate } from "react-router";

import { useConsoleSession } from "@/lib/console-session";
import { useT } from "@/lib/i18n";

/*
 * The academy's trial state under the top bar (owner decision 2026-10-03):
 *   trialing  — "Your 15-day free trial ends in N days" + Choose plan (billing managers);
 *   read_only — the trial ended: everything is kept and readable, writes are paused until a
 *               plan is chosen. Shown to everyone; only billing managers get the action.
 * The server decides (`GET /tenancy/plan`); nothing is recomputed here.
 */

export function useDaysLabel() {
  const t = useT();
  return (days: number) => t("console.plan.days", { count: days });
}

export function PlanBanner() {
  const role = useConsoleSession().me?.consoleRole ?? null;
  const plan = useAcademyPlan(role !== null);
  if (!plan.data) return null;
  return <PlanBannerView manager={roleMayHave(role, "settings.billing.manage")} view={plan.data} />;
}

export function PlanBannerView({ view, manager }: { view: AcademyPlanView; manager: boolean }) {
  const t = useT();
  const days = useDaysLabel();
  const navigate = useNavigate();
  if (view.status !== "trialing" && view.status !== "read_only") return null;
  const readOnly = view.status === "read_only";
  const message = readOnly
    ? t(manager ? "console.plan.readOnly.banner" : "console.plan.readOnly.bannerOther")
    : t(manager ? "console.plan.trial.banner" : "console.plan.trial.bannerOther", {
        days: days(view.daysLeft ?? 0),
      });
  const Icon = readOnly ? Lock : Clock;
  return (
    <div
      className={`flex flex-wrap items-center gap-x-3 gap-y-2 border-b px-4 py-2 sm:px-6 ${
        readOnly
          ? "border-warning/40 bg-warning-soft text-warning-soft-foreground"
          : "border-separator bg-accent-soft text-accent-soft-foreground"
      }`}
      data-testid={readOnly ? "read-only-banner" : "trial-banner"}
      role={readOnly ? "alert" : "status"}
    >
      <Icon aria-hidden className="size-4 shrink-0" />
      <p className="type-small min-w-0 flex-1">{message}</p>
      {manager ? (
        <Button
          size="sm"
          variant={readOnly ? "primary" : "secondary"}
          onPress={() => void navigate("/settings/plan")}
        >
          {t("console.plan.choosePlan")}
        </Button>
      ) : null}
    </div>
  );
}
