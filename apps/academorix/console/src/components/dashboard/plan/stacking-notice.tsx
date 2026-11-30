import { useAcademyAddOnStacking } from "@academorix/api/react";
import {
  ACADEMY_PLANS,
  formatMoney,
  isAcademyPlanId,
  money,
  type AcademyPlanId,
} from "@academorix/domain";
import { Button } from "@heroui/react";

import { Notice } from "@/components/platform/notice";
import { useI18n } from "@/components/i18n/i18n";

/*
 * Stacking governance on Settings > Plan (P23, ACA-769): when a higher self-serve plan includes
 * add-ons the academy pays for, one line says what they cost a month and how much more that plan
 * costs. When the add-ons cost at least the step up, the line is a tip titled "the better deal";
 * otherwise it is information only. The figures are the server's (the academy's own quote and
 * currency); nothing is computed here. Only for people who manage billing (the server checks it
 * again); hidden while loading, on an error and when there is nothing to compare.
 */

export function StackingNotice({
  enabled,
  currentPlan,
  busy,
  onChoose,
}: {
  /** `canManageBilling` from the plan view. */
  enabled: boolean;
  /** The plan the academy is on now (the offer is never the same plan). */
  currentPlan: AcademyPlanId | null;
  busy: boolean;
  onChoose: (plan: AcademyPlanId) => void;
}) {
  const { t, locale } = useI18n();
  const stacking = useAcademyAddOnStacking(enabled);
  const offer = stacking.data?.offer ?? null;
  if (!enabled || !offer || !isAcademyPlanId(offer.plan) || offer.plan === currentPlan) return null;
  const target = offer.plan;
  const plan = ACADEMY_PLANS[target].name;
  const amount = (minor: number) => formatMoney(money(minor, offer.currency), locale);
  const values = {
    plan,
    count: offer.addOns.length,
    stacked: amount(offer.stackedMonthlyMinor),
    gap: amount(offer.gapMonthlyMinor),
  };
  const choose = t("console.plan.page.select", { plan });
  return (
    <Notice
      actions={
        <Button
          aria-label={choose}
          isDisabled={busy}
          size="sm"
          variant={offer.passesGap ? "primary" : "secondary"}
          onPress={() => onChoose(target)}
        >
          {choose}
        </Button>
      }
      data-testid="plan-stacking-notice"
      kind={offer.passesGap ? "tip" : "info"}
      title={offer.passesGap ? t("console.plans.stacking.better.title", { plan }) : undefined}
    >
      {offer.passesGap
        ? t("console.plans.stacking.better.body", values)
        : t("console.plans.stacking.info.body", values)}
    </Notice>
  );
}
