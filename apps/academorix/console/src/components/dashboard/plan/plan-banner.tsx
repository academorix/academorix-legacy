import type { AcademyPlanView } from "@academorix/api";
import { useAcademyPlan } from "@academorix/api/react";
import { Clock, CreditCard, Gift, Lock } from "@gravity-ui/icons";
import { Button } from "@heroui/react";
import type { ReactNode } from "react";
import { useNavigate } from "react-router";

import { Notice } from "@/components/platform/notice";
import {
  stripVariantOf,
  type StripRead,
  type StripVariant,
  type StripVariantOf,
} from "@/components/platform/shell/strip-model";
import {
  StripHold,
  StripWords,
  useStripShape,
  type BannerRead,
} from "@/components/platform/shell/strip-pending";
import { useConsoleSession } from "@/components/console-session/console-session";
import { useI18n, useT } from "@/components/i18n/i18n";

import { longDate, trialBannerText, trialCopy } from "./trial-copy";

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

/** The plan banner's looks: the billing lock's and the trial's (`STRIP_VARIANTS`). */
export type PlanVariant = StripVariantOf<"billing"> | StripVariantOf<"trial">;

/**
 * Which look the plan's banner has, from the server's answer only: read-only or past due
 * (`status`, `billingStatus`), for a billing manager or not (`canManageBilling`), the trial or the
 * founding countdown (`trialKind`). Null when the plan shows no banner.
 */
export function planStripVariant(view: AcademyPlanView, manager: boolean): PlanVariant | null {
  if (view.status === "active" && view.billingStatus === "past_due")
    return manager ? "pastDue" : "pastDueOther";
  if (view.status === "read_only") return manager ? "readOnly" : "readOnlyOther";
  // A running trial is news only for someone who can choose a plan.
  if (view.status !== "trialing" || !manager) return null;
  return trialCopy(view)?.kind === "founding" ? "founding" : "trial";
}

/** Which app-strip banner the plan is: a billing lock (read-only, past due) or the trial countdown. */
export function planStripKind(view: AcademyPlanView, manager: boolean): "billing" | "trial" | null {
  const variant = planStripVariant(view, manager);
  if (variant === null) return null;
  return stripVariantOf("billing", variant) ? "billing" : "trial";
}

/** The app strip's reads (`platform/shell/strip-model.ts`): the billing lock and the trial. */
export function usePlanStripReads(): { billing: StripRead; trial: StripRead } {
  const role = useConsoleSession().me?.consoleRole ?? null;
  const plan = useAcademyPlan(role !== null);
  const settled = role === null || plan.status !== "pending";
  const variant = plan.data
    ? planStripVariant(plan.data, plan.data.canManageBilling === true)
    : null;
  const billing = stripVariantOf("billing", variant);
  const trial = stripVariantOf("trial", variant);
  return {
    billing: billing ? { settled, show: true, variant: billing } : { settled, show: false },
    trial: trial ? { settled, show: true, variant: trial } : { settled, show: false },
  };
}

/**
 * The plan's banner. In the app strip's slot (`slotted`: the banner the visit decided, `variant`:
 * its look) it keeps its box from the first paint (`strip-pending.tsx`), in the look it will show.
 */
export function PlanBanner({
  slotted,
  variant = null,
}: {
  slotted?: "billing" | "trial";
  variant?: StripVariant | null;
}) {
  const role = useConsoleSession().me?.consoleRole ?? null;
  const plan = useAcademyPlan(role !== null);
  const view = plan.data;
  const read: BannerRead =
    role !== null && plan.status === "pending"
      ? "pending"
      : view && planStripKind(view, view.canManageBilling === true)
        ? "show"
        : "hide";
  const shape = useStripShape(slotted !== undefined, read);
  if (shape === "show" && view)
    return <PlanBannerView manager={view.canManageBilling === true} view={view} />;
  if (shape === "pending" || shape === "kept")
    return (
      <StripHold shape={shape}>
        <PlanBannerPending variant={pendingVariant(slotted ?? "trial", variant)} />
      </StripHold>
    );
  return null;
}

/** The look the pending shape paints: the kept one, else the slot's default (a manager's). */
function pendingVariant(kind: "billing" | "trial", variant: StripVariant | null): PlanVariant {
  return kind === "billing"
    ? (stripVariantOf("billing", variant) ?? "readOnly")
    : (stripVariantOf("trial", variant) ?? "trial");
}

/** A placeholder end date for the founding line's width; its words sit under a skeleton. */
const PENDING_FOUNDING_DATE = "2027-09-30T12:00:00.000Z";

/** The banner's frame, action and lines while the plan is out, in the look it will show. */
function PlanBannerPending({ variant }: { variant: PlanVariant }) {
  const { t, formatLocale } = useI18n();
  const words =
    variant === "trial"
      ? t("console.plan.trial.banner", { days: t("console.plan.days", { count: 14 }) })
      : variant === "founding"
        ? t("console.plan.founding.banner", {
            date: longDate(PENDING_FOUNDING_DATE, formatLocale) ?? "",
          })
        : planLockText(variant, t);
  return <PlanNotice message={<StripWords>{words}</StripWords>} variant={variant} />;
}

type Translate = ReturnType<typeof useI18n>["t"];

/** The billing lock's sentence: for a billing manager or for everyone else. */
function planLockText(variant: StripVariantOf<"billing">, t: Translate): string {
  switch (variant) {
    case "pastDue":
      return t("console.plan.pastDue.banner");
    case "pastDueOther":
      return t("console.plan.pastDue.bannerOther");
    case "readOnly":
      return t("console.plan.readOnly.banner");
    case "readOnlyOther":
      return t("console.plan.readOnly.bannerOther");
  }
}

/**
 * The plan banner's frame for a look: its icon, tone and action (a billing manager's only). The
 * loaded banner and its pending shape both draw it, so the two never differ in frame or controls.
 * `onAction` and `live` (test id, role) belong to the loaded banner.
 */
function PlanNotice({
  variant,
  message,
  onAction,
  live = false,
}: {
  variant: PlanVariant;
  message: ReactNode;
  onAction?: () => void;
  live?: boolean;
}) {
  const t = useT();
  const billing = stripVariantOf("billing", variant);
  const pastDue = variant === "pastDue" || variant === "pastDueOther";
  const founding = variant === "founding";
  const action =
    variant === "pastDue"
      ? t("console.plan.pastDue.action")
      : variant === "readOnly" || variant === "trial"
        ? t("console.plan.choosePlan")
        : founding
          ? t("console.plan.founding.action")
          : null;
  const Icon = pastDue ? CreditCard : billing ? Lock : founding ? Gift : Clock;
  const testId = pastDue
    ? "past-due-banner"
    : billing
      ? "read-only-banner"
      : founding
        ? "founding-banner"
        : "trial-banner";
  return (
    <Notice
      actions={
        action === null ? null : (
          <Button size="sm" variant={billing ? "primary" : "secondary"} onPress={onAction}>
            {action}
          </Button>
        )
      }
      data-testid={live ? testId : undefined}
      icon={Icon}
      kind={billing ? "warning" : "tip"}
      layout="banner"
      role={live ? (billing ? "alert" : "status") : undefined}
    >
      {message}
    </Notice>
  );
}

export function PlanBannerView({ view, manager }: { view: AcademyPlanView; manager: boolean }) {
  const { t, formatLocale } = useI18n();
  const navigate = useNavigate();
  const variant = planStripVariant(view, manager);
  if (variant === null) return null;
  const lock = stripVariantOf("billing", variant);
  const message = lock
    ? planLockText(lock, t)
    : (trialBannerText(view, (k, v) => t.dynamic(k, k, v), formatLocale) ?? "");
  return (
    <PlanNotice
      live
      message={message}
      variant={variant}
      onAction={() => void navigate("/settings/plan")}
    />
  );
}
