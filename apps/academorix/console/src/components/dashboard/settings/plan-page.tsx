import { useTrack } from "@academorix/analytics/react";
import { isApiError, type AcademyPlanView } from "@academorix/api";
import {
  useAcademyBilling,
  useAcademyPlan,
  useChooseAcademyPlan,
  useFlag,
  useSubscribeAcademyPlan,
} from "@academorix/api/react";
import {
  ACADEMY_PLANS,
  MOST_POPULAR_PLAN,
  SELF_SERVE_PLANS,
  academyPlanMonthlyPrice,
  formatMoney,
  money,
  type AcademyPlanId,
  type BillingInterval,
} from "@academorix/domain";
import { roleMayHave } from "@academorix/iam";
import { Button, Chip, Link } from "@heroui/react";
import { useState } from "react";
import { Label, Radio, RadioGroup } from "react-aria-components";
import { notify } from "@/components/platform/notify";

import { useConsoleSession } from "@/components/console-session/console-session";
import { useI18n } from "@/components/i18n/i18n";
import { landingUrl } from "@/functions/landing.function";
import {
  firstChargeKind,
  heldUntilLabel,
  planPrice,
  serverListPrice,
} from "@/functions/plan-price.function";

import { AddOnRows } from "../plan/add-on-rows";
import { PlanChangeFlow } from "../plan/plan-change-flow";
import { ErrorNote, FormSkeleton } from "../ui";
import { useCheckoutReturn } from "./plan-shared";
import { AiChannelRows } from "./ai-channel-usage";
import { AiCreditRows, InvoiceRows, SubscriptionRows, UsageRows } from "./billing-cards";
import { OverageRows } from "./billing-overage";
import { UsageLedgerCard } from "./billing-usage-ledger";
import { ReadOnlyNote, SettingsCard, SettingsPage } from "./kit";
import { flowReturnUrl } from "@/functions/return-origin.function";

/*
 * Settings → Plan: the academy's REAL Academorix plan (`GET /tenancy/plan`, the tenant's
 * `tenant_plans` row) — its status (15-day trial with days left, or a founding academy's free months
 * with their end, ACA-2135; read-only after the trial,
 * or active), its limits and what the academy uses today — and the plans to choose from, paid
 * monthly or yearly through Stripe Billing (`POST /tenancy/billing/subscribe`: Stripe Checkout
 * the first time, then an in-place change with proration; both work while read-only). Where the
 * environment has no Stripe key, `POST /tenancy/plan/choose` records the choice and the billing
 * team invoices it. Prices are the server's charge per plan (`view.prices`, H1; integer minor
 * units, formatted with formatMoney); while the server says a founding offer applies (L13), its plan
 * shows the server's offer figure for the interval and the date it is held until (`planPrice`, the
 * same rule as the billing card and onboarding). Owner-only (`settings.billing.manage`). A number
 * the server doesn't count yet says so.
 */

export function PlanSettingsPage() {
  const { t } = useI18n();
  const role = useConsoleSession().me?.consoleRole ?? null;
  const owner = roleMayHave(role, "settings.billing.manage");
  const plan = useAcademyPlan(owner);

  if (!owner)
    return (
      <SettingsPage title={t("console.plan.page.title")}>
        <ReadOnlyNote>{t("console.plan.ownerOnly")}</ReadOnlyNote>
      </SettingsPage>
    );

  return (
    <SettingsPage
      description={t("console.plan.page.description")}
      title={t("console.plan.page.title")}
    >
      {plan.isPending ? (
        <FormSkeleton label={t("console.settings.loading")} rows={5} />
      ) : plan.isError ? (
        <ErrorNote error={plan.error} onRetry={() => void plan.refetch()} />
      ) : (
        <PlanBody view={plan.data} />
      )}
    </SettingsPage>
  );
}

function PlanBody({ view }: { view: AcademyPlanView }) {
  const { t } = useI18n();
  const v2 = useFlag("console.shell.v2");
  // One page: current plan -> usage -> above the plan -> usage this month (R1-73) -> choose ->
  // AI credits -> invoices (launch feedback #38).
  return (
    <>
      <SettingsCard flush title={t("console.plan.page.current")}>
        <SubscriptionRows />
      </SettingsCard>
      <SettingsCard
        flush
        helper={t("console.settings.billing.usageHelper")}
        title={t("console.plan.page.usage")}
      >
        <UsageRows />
      </SettingsCard>
      {view.overage ? (
        <SettingsCard
          flush
          helper={t("console.billing.overage.helper")}
          title={t("console.billing.overage.title")}
        >
          <OverageRows overage={view.overage} />
        </SettingsCard>
      ) : null}
      <UsageLedgerCard enabled={view.canManageBilling === true} />
      {view.plan === null ? null : v2 ? (
        <SettingsCard helper={t("console.plans.r171.helper")} title={t("console.plans.r171.title")}>
          <PlanChangeFlow view={view} />
        </SettingsCard>
      ) : (
        <ChoosePlan view={view} />
      )}
      <SettingsCard
        flush
        helper={t("console.billing.addOns.helper")}
        title={t("console.billing.addOns.title")}
      >
        <AddOnRows />
      </SettingsCard>
      <SettingsCard
        flush
        helper={t("console.settings.billing.ai.helper")}
        title={t("console.settings.billing.ai.title")}
      >
        <AiCreditRows />
      </SettingsCard>
      <SettingsCard
        flush
        helper={t("console.ai.channels.helper")}
        title={t("console.ai.channels.title")}
      >
        <AiChannelRows />
      </SettingsCard>
      <SettingsCard flush title={t("console.settings.billing.invoicesTitle")}>
        <InvoiceRows />
      </SettingsCard>
    </>
  );
}

const LIVE = new Set(["active", "trialing", "past_due"]);

function ChoosePlan({ view }: { view: AcademyPlanView }) {
  const { t, locale } = useI18n();
  const choose = useChooseAcademyPlan();
  const subscribe = useSubscribeAcademyPlan();
  const track = useTrack();
  const billing = useAcademyBilling();
  useCheckoutReturn(() => void billing.refetch());
  const sub = billing.data?.subscription ?? null;
  const live = !!sub?.status && LIVE.has(sub.status);
  const [interval, setInterval] = useState<BillingInterval>(sub?.interval ?? "month");
  const paid = billing.data?.configured ?? false;
  const current = live
    ? sub!.interval === interval
      ? sub!.plan
      : null
    : view.status === "active"
      ? view.plan
      : null;
  // Until billing has answered `paid` is not known: a press then took the no-billing route, which
  // a Stripe backend refuses ("Choose and pay for a plan in Settings → Billing"). Wait for it.
  const pending = choose.isPending || subscribe.isPending || billing.isPending;
  const failed = (e: unknown) =>
    notify.danger(isApiError(e) ? e.message : t("console.plan.page.changeBody"));
  const pick = (plan: AcademyPlanId) => {
    if (!paid)
      return choose.mutate(
        { plan },
        {
          onSuccess: (v) => notify.success(t("console.plan.page.chosen", { plan: v.name })),
          onError: failed,
        },
      );
    subscribe.mutate(
      {
        plan,
        interval,
        successUrl: flowReturnUrl("/settings/plan?checkout=done"),
        cancelUrl: flowReturnUrl("/settings/plan?checkout=cancelled"),
      },
      {
        onSuccess: (r) => {
          if (r.checkoutUrl) {
            track("funnel_step", { step: "checkout_started", surface: "console" });
            window.location.assign(r.checkoutUrl);
          } else notify.success(t("console.plan.page.chosen", { plan: r.plan.name }));
        },
        onError: failed,
      },
    );
  };
  // The academy's regional price book (row 20.17): its billing country's book and currency. The
  // founding offer's plan shows the server's offer figure while it applies (L13, `planPrice`).
  // H1: the server's charge per plan (`prices`), never a price worked out here from the book.
  const listedOf = (id: AcademyPlanId) => serverListPrice(view.prices, id, interval);
  const figureOf = (id: AcademyPlanId) => {
    const listed = listedOf(id);
    return planPrice(view.offer, id, interval, listed?.amountMinor, listed?.currency ?? "");
  };
  /** "Your price stays AED 799 while you stay on Business" for a grandfathered price (D1). */
  const keptOf = (id: AcademyPlanId) => {
    const figure = figureOf(id);
    if (figure?.source !== "list" || !listedOf(id)?.held) return null;
    return t("console.plan.page.priceHeld", {
      price: formatMoney(money(figure.amountMinor, figure.currency), locale),
      plan: ACADEMY_PLANS[id].name,
    });
  };
  const priceOf = (id: AcademyPlanId) => {
    const figure = figureOf(id);
    if (figure === null) return "—";
    // ACA-2135: a free founding offer reads "Free", never "AED 0.00 a month".
    if (figure.source === "offer" && figure.amountMinor === 0)
      return t("console.plan.page.offerFree");
    const price = formatMoney(money(figure.amountMinor, figure.currency), locale);
    return interval === "year"
      ? t("console.plan.page.perYear", { price })
      : t("console.plan.page.perMonth", { price });
  };
  const heldOf = (id: AcademyPlanId) => {
    const figure = figureOf(id);
    if (figure?.source !== "offer") return null;
    const date = heldUntilLabel(figure.lockedUntil, locale);
    return date
      ? t("console.plan.page.offerHeldUntil", { date })
      : t("console.plan.page.offerHeld");
  };
  const limitsOf = (id: AcademyPlanId) => {
    const l = ACADEMY_PLANS[id].limits;
    return t("console.plan.page.limits", {
      athletes: l.athletes ?? t("console.plan.page.unlimited"),
      branches:
        l.branches === null
          ? t("console.plan.page.unlimited")
          : t("console.plan.page.branchCount", { count: l.branches }),
      staff:
        l.staffLogins === null
          ? t("console.plan.page.staffUnlimited")
          : t("console.plan.page.staffCount", { count: l.staffLogins }),
    });
  };
  return (
    <SettingsCard
      helper={paid ? t("console.plan.page.changeBodyBilling") : t("console.plan.page.changeBody")}
      title={t("console.plan.page.choose")}
    >
      {paid ? (
        <RadioGroup
          className="mb-3 flex flex-wrap items-center gap-2"
          orientation="horizontal"
          value={interval}
          onChange={(v) => setInterval(v === "year" ? "year" : "month")}
        >
          <Label className="type-small me-1 text-muted">{t("console.plan.page.billedLabel")}</Label>
          {(["month", "year"] as const).map((i) => (
            <Radio
              key={i}
              className="cursor-pointer rounded-full border border-separator px-3 py-1 type-small outline-none data-[focus-visible]:ring-2 data-[focus-visible]:ring-focus data-[selected]:border-(--lit-edge) data-[selected]:bg-accent-soft data-[selected]:font-semibold data-[selected]:text-accent-soft-foreground"
              value={i}
            >
              {i === "month" ? t("console.plan.page.monthly") : t("console.plan.page.yearly")}
            </Radio>
          ))}
        </RadioGroup>
      ) : null}
      {paid && !live ? (
        // D19: what the first charge will be, from the trial, its days left and the interval.
        <p className="type-small mb-3 text-muted">
          {
            {
              // ACA-2135: a founding academy's trial is its free months, not the 15-day trial.
              trial:
                view.trialKind === "founding"
                  ? t("console.plan.page.firstChargeFounding")
                  : t("console.plan.page.firstChargeTrial"),
              monthly: t("console.plan.page.firstChargeMonthly"),
              yearly: t("console.plan.page.firstChargeYearly"),
            }[firstChargeKind(view.status, view.daysLeft, interval)]
          }
        </p>
      ) : null}
      <ul className="grid gap-3" data-testid="plan-choices">
        {SELF_SERVE_PLANS.map((id) => {
          const def = ACADEMY_PLANS[id];
          const isCurrent = current === id;
          const held = heldOf(id) ?? keptOf(id);
          return (
            <li
              key={id}
              className="flex flex-col gap-3 rounded-surface border border-separator p-4 sm:flex-row sm:items-center"
            >
              <div className="min-w-0 flex-1 space-y-1">
                <p className="flex flex-wrap items-center gap-2 font-semibold">
                  {def.name}
                  {id === MOST_POPULAR_PLAN ? (
                    <Chip color="accent" size="sm" variant="soft">
                      {t("console.plan.page.mostPopular")}
                    </Chip>
                  ) : null}
                </p>
                <p className="type-small">{priceOf(id)}</p>
                {held ? <p className="type-small text-muted">{held}</p> : null}
                <p className="type-small text-muted">{limitsOf(id)}</p>
              </div>
              <Button
                aria-label={t("console.plan.page.select", { plan: def.name })}
                isDisabled={isCurrent || pending}
                size="sm"
                variant={
                  isCurrent ? "secondary" : id === MOST_POPULAR_PLAN ? "primary" : "secondary"
                }
                onPress={() => pick(id)}
              >
                {isCurrent
                  ? t("console.plan.page.selected")
                  : t("console.plan.page.select", { plan: def.name })}
              </Button>
            </li>
          );
        })}
        <li className="flex flex-col gap-3 rounded-surface border border-separator p-4 sm:flex-row sm:items-center">
          <div className="min-w-0 flex-1 space-y-1">
            <p className="font-semibold">{ACADEMY_PLANS.enterprise.name}</p>
            <p className="type-small">
              {t("console.plan.page.fromPerMonth", {
                price: formatMoney(academyPlanMonthlyPrice("enterprise"), locale),
              })}
            </p>
            <p className="type-small text-muted">{t("console.plan.page.enterprise")}</p>
          </div>
          <Link href={landingUrl("/demo?plan=enterprise")} rel="noopener" target="_blank">
            <Button size="sm" variant="secondary">
              {t("console.plan.page.contactSales")}
            </Button>
          </Link>
        </li>
      </ul>
    </SettingsCard>
  );
}
