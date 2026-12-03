import type { AddOnStackingView } from "@academorix/api";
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

import { cartStackingOffer } from "./stacking-model";

/*
 * Stacking governance on Settings > Plan (P23, ACA-769): when a higher self-serve plan includes
 * add-ons the academy pays for, one line says what they cost a month and how much more that plan
 * costs. When the add-ons cost at least the step up, the line is a tip titled "the better deal";
 * otherwise it is information only. The figures are the server's (the academy's own quote and
 * currency); nothing is computed here. Only for people who manage billing (the server checks it
 * again); hidden while loading, on an error and when there is nothing to compare.
 *
 * The cart (ACA-2492 AC3): the Buy confirmation of an add-on (`CartStackingNotice`, the D28
 * self-serve purchase on Plan and Billing) asks the same read with the add-on about to be bought
 * (`adding`), and shows the same line before the charge when the plan offered includes it. An Ops
 * exception already removes the offer on the server, so the cart shows nothing then either.
 */

type StackingOffer = NonNullable<AddOnStackingView["offer"]>;

/** The line's title and body for one server offer, in the reader's language. */
function useStackingWords(offer: StackingOffer, target: AcademyPlanId) {
  const { t, locale } = useI18n();
  const plan = ACADEMY_PLANS[target].name;
  const amount = (minor: number) => formatMoney(money(minor, offer.currency), locale);
  const values = {
    plan,
    count: offer.addOns.length,
    stacked: amount(offer.stackedMonthlyMinor),
    gap: amount(offer.gapMonthlyMinor),
  };
  return {
    plan,
    title: offer.passesGap ? t("console.plans.stacking.better.title", { plan }) : undefined,
    body: offer.passesGap
      ? t("console.plans.stacking.better.body", values)
      : t("console.plans.stacking.info.body", values),
  };
}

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
  const stacking = useAcademyAddOnStacking(enabled);
  const offer = stacking.data?.offer ?? null;
  if (!enabled || !offer || !isAcademyPlanId(offer.plan) || offer.plan === currentPlan) return null;
  return <StackingLine busy={busy} offer={offer} target={offer.plan} onChoose={onChoose} />;
}

function StackingLine({
  offer,
  target,
  busy,
  onChoose,
}: {
  offer: StackingOffer;
  target: AcademyPlanId;
  busy: boolean;
  onChoose: (plan: AcademyPlanId) => void;
}) {
  const { t } = useI18n();
  const words = useStackingWords(offer, target);
  const choose = t("console.plan.page.select", { plan: words.plan });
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
      title={words.title}
    >
      {words.body}
    </Notice>
  );
}

/**
 * The stacking line inside an add-on's Buy confirmation (the cart, ACA-2492 AC3). Mounted only while
 * that confirmation asks to buy `addOn`; it reads the stacking comparison with the add-on in the
 * cart (`adding`) and shows the line only when the higher plan offered includes it. Text only: the
 * plan is chosen on the Plan page, so the confirmation keeps its two buttons.
 */
export function CartStackingNotice({
  addOn,
  currentPlan,
}: {
  /** The catalogue id of the add-on about to be bought. */
  addOn: string;
  /** The academy's plan now (from billing), or null when unknown. */
  currentPlan: string | null;
}) {
  const stacking = useAcademyAddOnStacking(true, [addOn]);
  const offer = cartStackingOffer(stacking.data?.offer, addOn, currentPlan);
  if (!offer || !isAcademyPlanId(offer.plan)) return null;
  return <CartStackingLine offer={offer} target={offer.plan} />;
}

function CartStackingLine({ offer, target }: { offer: StackingOffer; target: AcademyPlanId }) {
  const words = useStackingWords(offer, target);
  return (
    <Notice
      className="mt-3"
      data-testid="cart-stacking-notice"
      kind={offer.passesGap ? "tip" : "info"}
      title={words.title}
    >
      {words.body}
    </Notice>
  );
}
