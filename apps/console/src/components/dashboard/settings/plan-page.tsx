import { useTrack } from "@academorix/analytics/react";
import { isApiError, type AcademyPlanView } from "@academorix/api";
import {
  useAcademyBilling,
  useAcademyPlan,
  useChooseAcademyPlan,
  useSubscribeAcademyPlan,
} from "@academorix/api/react";
import {
  ACADEMY_PLANS,
  MOST_POPULAR_PLAN,
  SELF_SERVE_PLANS,
  academyPlanMonthlyPrice,
  formatMoney,
  money,
  quotedPeriodMinor,
  type AcademyPlanId,
  type BillingInterval,
} from "@academorix/domain";
import { roleMayHave } from "@academorix/iam";
import { Button, Chip, Link } from "@heroui/react";
import { useEffect, useState } from "react";
import { Label, Radio, RadioGroup } from "react-aria-components";
import { useSearchParams } from "react-router";
import { notify } from "@/components/platform/notify";

import { useConsoleSession } from "@/lib/console-session";
import { useI18n } from "@/lib/i18n";
import { landingUrl } from "@/lib/landing";

import { useDaysLabel } from "../plan/plan-banner";
import { ErrorNote, FormSkeleton } from "../ui";
import { ReadOnlyNote, SettingsCard, SettingsPage, SettingsRow, SettingsRows } from "./kit";

/*
 * Settings → Plan: the academy's REAL Academorix plan (`GET /tenancy/plan`, the tenant's
 * `tenant_plans` row) — its status (15-day trial with days left, read-only after the trial,
 * or active), its limits and what the academy uses today — and the plans to choose from, paid
 * monthly or yearly through Stripe Billing (`POST /tenancy/billing/subscribe`: Stripe Checkout
 * the first time, then an in-place change with proration; both work while read-only). Where the
 * environment has no Stripe key, `POST /tenancy/plan/choose` records the choice and the billing
 * team invoices it. Prices come from
 * `ACADEMY_PLANS` (integer fils, formatted with formatMoney). Owner-only
 * (`settings.billing.manage`). A number the server doesn't count yet says so.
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
  const { t, locale } = useI18n();
  const days = useDaysLabel();
  const limits = view.limits;
  const usage = (used: number | null, limit: number | null | undefined) => {
    if (used === null) return t("console.plan.page.notCounted");
    if (limit === undefined) return t("console.plan.page.usedOnly", { used });
    if (limit === null) return `${used} · ${t("console.plan.page.unlimited")}`;
    return t("console.plan.page.of", { used, limit });
  };
  const trialEnd = view.trialEndsAt
    ? new Intl.DateTimeFormat(locale, { dateStyle: "long" }).format(new Date(view.trialEndsAt))
    : null;
  const status =
    view.status === "trialing"
      ? t("console.plan.page.statusTrialing", { days: days(view.daysLeft ?? 0) })
      : view.status === "read_only"
        ? t("console.plan.page.statusReadOnly")
        : t("console.plan.page.statusActive");
  const statusBody =
    view.status === "trialing"
      ? t("console.plan.page.trialBody")
      : view.status === "read_only"
        ? t("console.plan.page.readOnlyBody")
        : undefined;
  return (
    <>
      <SettingsCard flush title={t("console.plan.page.current")}>
        <SettingsRows>
          <SettingsRow
            description={view.plan === null ? t("console.plan.page.customBody") : undefined}
            label={t("console.plan.page.plan")}
            value={view.plan === null ? t("console.plan.page.custom") : view.name}
          />
          {view.status ? (
            <SettingsRow
              description={statusBody}
              label={t("console.plan.page.status")}
              value={status}
            />
          ) : null}
          {trialEnd && view.status !== "active" ? (
            <SettingsRow
              label={
                view.status === "read_only"
                  ? t("console.plan.page.trialEnded")
                  : t("console.plan.page.trialEnds")
              }
              value={trialEnd}
            />
          ) : null}
        </SettingsRows>
      </SettingsCard>
      <SettingsCard flush title={t("console.plan.page.usage")}>
        <SettingsRows>
          <SettingsRow
            label={t("console.plan.page.branches")}
            value={usage(view.usage.branches, limits?.branches)}
          />
          <SettingsRow
            label={t("console.plan.page.athletes")}
            value={usage(view.usage.athletes, limits?.athletes)}
          />
          <SettingsRow
            label={t("console.plan.page.staff")}
            value={usage(view.usage.staffLogins, limits?.staffLogins)}
          />
        </SettingsRows>
      </SettingsCard>
      {view.plan !== null ? <ChoosePlan view={view} /> : null}
    </>
  );
}

const LIVE = new Set(["active", "trialing", "past_due"]);

/** The view's price-book quote, in the shape `quotedPeriodMinor` takes. */
export const pricingQuote = (v: AcademyPlanView) => ({
  book: v.pricing.priceBook,
  version: v.pricing.version,
  currency: v.pricing.currency,
});

/**
 * Back from Stripe Checkout (`?checkout=done|cancelled`, set as the session's return URLs):
 * say what happened once, drop the flag from the URL and, after a payment, refetch while the
 * signed webhook lands (the subscription exists only once Stripe reports it).
 */
export function useCheckoutReturn(refetch: () => void) {
  const { t } = useI18n();
  const [params, setParams] = useSearchParams();
  const result = params.get("checkout");
  useEffect(() => {
    if (result !== "done" && result !== "cancelled") return;
    if (result === "done") notify.success(t("console.settings.billing.checkoutDone"));
    else notify.info(t("console.settings.billing.checkoutCancelled"));
    setParams(
      (p) => {
        p.delete("checkout");
        return p;
      },
      { replace: true },
    );
    // shortcut: timed refetches, not a pushed event; upgrade when billing changes reach the client live.
    if (result === "done") for (const ms of [2000, 5000, 10000]) setTimeout(refetch, ms);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per return, keyed on the flag
  }, [result]);
}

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
  const pending = choose.isPending || subscribe.isPending;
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
    const origin = window.location.origin;
    subscribe.mutate(
      {
        plan,
        interval,
        successUrl: `${origin}/settings/billing?checkout=done`,
        cancelUrl: `${origin}/settings/plan?checkout=cancelled`,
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
  // The academy's regional price book (row 20.17): its billing country's book and currency.
  const quote = pricingQuote(view);
  const priceOf = (id: AcademyPlanId) => {
    const minor = quotedPeriodMinor(quote, id, interval);
    if (minor === null) return "—";
    const price = formatMoney(money(minor, quote.currency), locale);
    return interval === "year"
      ? t("console.plan.page.perYear", { price })
      : t("console.plan.page.perMonth", { price });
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
              className="cursor-pointer rounded-full border border-separator px-3 py-1 text-sm outline-none data-[focus-visible]:ring-2 data-[focus-visible]:ring-focus data-[selected]:border-accent data-[selected]:bg-accent-soft data-[selected]:text-accent-soft-foreground"
              value={i}
            >
              {i === "month" ? t("console.plan.page.monthly") : t("console.plan.page.yearly")}
            </Radio>
          ))}
        </RadioGroup>
      ) : null}
      <ul className="grid gap-3" data-testid="plan-choices">
        {SELF_SERVE_PLANS.map((id) => {
          const def = ACADEMY_PLANS[id];
          const isCurrent = current === id;
          return (
            <li
              key={id}
              className="flex flex-col gap-3 rounded-md border border-separator p-4 sm:flex-row sm:items-center"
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
        <li className="flex flex-col gap-3 rounded-md border border-separator p-4 sm:flex-row sm:items-center">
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
