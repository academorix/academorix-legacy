import { useTrack } from "@academorix/analytics/react";
import { isApiError, type AcademyPlanView } from "@academorix/api";
import {
  useAcademyBilling,
  useChooseAcademyPlan,
  useSubscribeAcademyPlan,
} from "@academorix/api/react";
import {
  ACADEMY_PLANS,
  ACADEMY_PLAN_IDS,
  SELF_SERVE_PLANS,
  formatMoney,
  money,
  type AcademyPlanId,
  type BillingInterval,
} from "@academorix/domain";
import { Button, Link } from "@heroui/react";
import { useState } from "react";
import { Label, Radio, RadioGroup } from "react-aria-components";
import { Link as RouterLink } from "react-router";

import { ConfirmDialog, type ConfirmSpec } from "@/components/dashboard/crud";
import { Notice } from "@/components/platform/notice";
import { notify } from "@/components/platform/notify";
import { StepProgress } from "@/components/platform/step-progress";
import { useI18n } from "@/components/i18n/i18n";
import { landingUrl } from "@/functions/landing.function";
import { heldUntilLabel, planPrice, serverListPrice } from "@/functions/plan-price.function";
import { flowReturnUrl } from "@/functions/return-origin.function";

import { useCheckoutReturn } from "../settings/plan-shared";
import { PlanCompare, type CompareColumn } from "./plan-compare";
import { StackingNotice } from "./stacking-notice";
import {
  changeDirection,
  downgradeStops,
  effectiveFrom,
  hasBlockingStop,
  storageGb,
  type PlanCapacity,
  type Stop,
} from "./plan-change-model";

/*
 * Settings > Plan, change plan as a step flow (R1-71, under `console.shell.v2`): 1 compare and
 * choose, 2 review, then a confirm that names the price, from when, and what changes (changing plan
 * costs money). A move down lists what stops; a limit the academy is already above blocks the move
 * until it is reduced. Every price is the server's quote (`view.prices`, an applying founding offer
 * wins); the Gulf currency is the academy's price book. The first payment after a trial says what is
 * charged and when. The academy pays through Stripe Checkout the first time, then changes in place;
 * where the environment has no Stripe key the choice is recorded and invoiced.
 */

const LIVE = new Set(["active", "trialing", "past_due"]);

const capacityOf = (id: AcademyPlanId): PlanCapacity => {
  const d = ACADEMY_PLANS[id];
  return {
    athletes: d.limits.athletes,
    branches: d.limits.branches,
    staffLogins: d.limits.staffLogins,
    aiCreditsPerMonth: d.aiCreditsPerMonth,
    storageBytes: d.storageBytes,
    payFeeBps: d.payFeeBps,
    features: d.features,
  };
};

export function PlanChangeFlow({ view }: { view: AcademyPlanView }) {
  const { t, locale, formatLocale } = useI18n();
  const choose = useChooseAcademyPlan();
  const subscribe = useSubscribeAcademyPlan();
  const billing = useAcademyBilling();
  const track = useTrack();
  useCheckoutReturn(() => void billing.refetch());
  const sub = billing.data?.subscription ?? null;
  const live = !!sub?.status && LIVE.has(sub.status);
  const paid = billing.data?.configured ?? false;
  const [interval, setInterval] = useState<BillingInterval>(sub?.interval ?? "month");
  const [picked, setPicked] = useState<AcademyPlanId | null>(null);
  const [asking, setAsking] = useState(false);

  const currentPlan: AcademyPlanId | null = live
    ? ((sub?.plan as AcademyPlanId) ?? null)
    : view.plan;
  const isCurrent = (id: AcademyPlanId) =>
    live
      ? sub?.plan === id && sub.interval === interval
      : view.status === "active" && view.plan === id;

  const figureOf = (id: AcademyPlanId) => {
    const listed = serverListPrice(view.prices, id, interval);
    return {
      figure: planPrice(view.offer, id, interval, listed?.amountMinor, listed?.currency ?? ""),
      held: listed?.held ?? false,
    };
  };
  const priceText = (id: AcademyPlanId): string | null => {
    const { figure } = figureOf(id);
    if (!figure) return null;
    const p = formatMoney(money(figure.amountMinor, figure.currency), locale);
    return interval === "year"
      ? t("console.plan.page.perYear", { price: p })
      : t("console.plan.page.perMonth", { price: p });
  };
  const noteText = (id: AcademyPlanId): string | null => {
    const { figure, held } = figureOf(id);
    if (figure?.source === "offer") {
      const date = heldUntilLabel(figure.lockedUntil, formatLocale);
      return date
        ? t("console.plan.page.offerHeldUntil", { date })
        : t("console.plan.page.offerHeld");
    }
    if (figure && held)
      return t("console.plan.page.priceHeld", {
        price: formatMoney(money(figure.amountMinor, figure.currency), locale),
        plan: ACADEMY_PLANS[id].name,
      });
    return null;
  };

  const columns: CompareColumn[] = ACADEMY_PLAN_IDS.map((id) => ({
    id,
    price: SELF_SERVE_PLANS.includes(id) ? priceText(id) : null,
    priceNote: SELF_SERVE_PLANS.includes(id) ? noteText(id) : null,
    current: isCurrent(id),
    contactSales: !SELF_SERVE_PLANS.includes(id),
  }));

  const step = picked === null ? "choose" : "review";
  const steps = [
    {
      id: "choose",
      label: t("console.plans.r171.step.choose"),
      status: step === "choose" ? "current" : "done",
    },
    {
      id: "review",
      label: t("console.plans.r171.step.review"),
      status: step === "review" ? "current" : "upcoming",
    },
  ] as const;

  const failed = (e: unknown) =>
    notify.danger(isApiError(e) ? e.message : t("console.plan.page.changeBody"));

  const submit = async () => {
    if (picked === null) return;
    try {
      if (!paid) {
        const v = await choose.mutateAsync({ plan: picked });
        notify.success(t("console.plan.page.chosen", { plan: v.name }));
      } else {
        const r = await subscribe.mutateAsync({
          plan: picked,
          interval,
          successUrl: flowReturnUrl("/settings/plan?checkout=done"),
          cancelUrl: flowReturnUrl("/settings/plan?checkout=cancelled"),
        });
        if (r.checkoutUrl) {
          track("funnel_step", { step: "checkout_started", surface: "console" });
          window.location.assign(r.checkoutUrl);
        } else notify.success(t("console.plan.page.chosen", { plan: r.plan.name }));
      }
      setPicked(null);
    } catch (e) {
      failed(e);
    }
  };

  return (
    <section
      aria-label={t("console.plans.r171.title")}
      className="grid gap-3"
      data-testid="plan-change-flow"
    >
      <StepProgress
        ariaLabel={t("console.plans.r171.steps")}
        labels={{
          done: t("console.plans.r171.step.done"),
          toFinish: t("console.plans.r171.step.toFinish"),
        }}
        steps={steps}
      />
      {step === "choose" || picked === null ? (
        <>
          {paid ? (
            <RadioGroup
              className="flex flex-wrap items-center gap-2"
              orientation="horizontal"
              value={interval}
              onChange={(v) => setInterval(v === "year" ? "year" : "month")}
            >
              <Label className="type-small me-1 text-muted">
                {t("console.plan.page.billedLabel")}
              </Label>
              {(["month", "year"] as const).map((i) => (
                <Radio
                  key={i}
                  className="cursor-pointer rounded-control border border-separator px-3 py-1 type-small outline-none data-[focus-visible]:ring-2 data-[focus-visible]:ring-focus data-[selected]:border-(--lit-edge) data-[selected]:bg-accent-soft data-[selected]:font-semibold data-[selected]:text-accent-soft-foreground"
                  value={i}
                >
                  {i === "month" ? t("console.plan.page.monthly") : t("console.plan.page.yearly")}
                </Radio>
              ))}
            </RadioGroup>
          ) : null}
          <p className="type-small text-muted">
            {t("console.plans.r171.currency", { currency: view.pricing.currency })}
          </p>
          <StackingNotice
            busy={choose.isPending || subscribe.isPending}
            currentPlan={currentPlan}
            enabled={view.canManageBilling === true}
            onChoose={setPicked}
          />
          <PlanCompare
            busy={choose.isPending || subscribe.isPending}
            columns={columns}
            salesAction={
              <Link href={landingUrl("/demo?plan=enterprise")} rel="noopener" target="_blank">
                <Button size="sm" variant="secondary">
                  {t("console.plan.page.contactSales")}
                </Button>
              </Link>
            }
            onChoose={setPicked}
          />
        </>
      ) : (
        <Review
          asking={asking}
          currentPlan={currentPlan}
          interval={interval}
          live={live}
          paid={paid}
          picked={picked}
          pending={choose.isPending || subscribe.isPending}
          priceText={priceText}
          setAsking={setAsking}
          submit={submit}
          view={view}
          onBack={() => setPicked(null)}
        />
      )}
    </section>
  );
}

function Review({
  view,
  picked,
  currentPlan,
  interval,
  live,
  paid,
  pending,
  asking,
  setAsking,
  priceText,
  submit,
  onBack,
}: {
  view: AcademyPlanView;
  picked: AcademyPlanId;
  currentPlan: AcademyPlanId | null;
  interval: BillingInterval;
  live: boolean;
  paid: boolean;
  pending: boolean;
  asking: boolean;
  setAsking: (v: boolean) => void;
  priceText: (id: AcademyPlanId) => string | null;
  submit: () => Promise<void>;
  onBack: () => void;
}) {
  const { t, formatLocale } = useI18n();
  const name = ACADEMY_PLANS[picked].name;
  const price = priceText(picked);
  const direction = changeDirection(ACADEMY_PLAN_IDS, currentPlan, picked);
  const stops: Stop[] =
    direction === "downgrade" && currentPlan
      ? downgradeStops(capacityOf(currentPlan), capacityOf(picked), view.usage)
      : [];
  const blocked = hasBlockingStop(stops);
  const trialing = view.status === "trialing";
  const from = effectiveFrom({ live, trialing, trialDaysLeft: view.daysLeft, interval });
  const trialDate = heldUntilLabel(view.trialEndsAt, formatLocale);
  const starts = {
    now: t("console.plans.r171.starts.now"),
    trialEnd: t("console.plans.r171.starts.trialEnd", { date: trialDate ?? "" }),
    monthStart: t("console.plans.r171.starts.monthStart"),
    today: t("console.plans.r171.starts.today"),
  }[from];
  const first = !paid
    ? t("console.plans.r171.first.invoiced")
    : live
      ? t("console.plans.r171.first.live", { price: price ?? "" })
      : {
          trialEnd: t("console.plans.r171.first.trial", {
            price: price ?? "",
            date: trialDate ?? "",
          }),
          monthStart: t("console.plans.r171.first.month", { price: price ?? "" }),
          today: t("console.plans.r171.first.year", { price: price ?? "" }),
          now: "",
        }[from];

  const featureLabel = (f: string | undefined) =>
    f === "customDomains"
      ? t("console.plans.r171.feature.customDomains")
      : t("console.plans.r171.feature.academyBranding");
  const rowLabel = (k: string) =>
    ({
      athletes: t("console.plans.r171.row.athletes"),
      branches: t("console.plans.r171.row.branches"),
      staff: t("console.plans.r171.row.staff"),
      ai: t("console.plans.r171.row.ai"),
      storage: t("console.plans.r171.row.storage"),
    })[k] ?? k;
  const stopLine = (s: Stop): string => {
    if (s.kind === "feature")
      return t("console.plans.r171.stop.feature", {
        feature: featureLabel(s.feature),
      });
    const rowKey = { staffLogins: "staff", aiCredits: "ai" }[s.kind as string] ?? s.kind;
    const label = rowLabel(rowKey);
    const val = (n: number | null) =>
      n === null
        ? t("console.plans.r171.unlimited")
        : s.kind === "storage"
          ? String(storageGb(n))
          : String(n);
    const unit = s.kind === "storage" ? ` ${t("console.plans.r171.gb")}` : "";
    const base = t("console.plans.r171.stop.limit", {
      what: label,
      from: val(s.from) + unit,
      to: val(s.to) + unit,
    });
    if (s.over === 0) return base;
    return `${base} ${s.blocking ? t("console.plans.r171.stop.block", { over: s.over }) : t("console.plans.r171.stop.billed", { over: s.over })}`;
  };

  const spec: ConfirmSpec = {
    title: t("console.plans.r171.confirm.title", { plan: name }),
    confirmLabel: t("console.plans.r171.confirm.label", { plan: name }),
    tone: stops.length > 0 ? "danger" : "default",
    body: (
      <div className="grid gap-2">
        <p>{t("console.plans.r171.confirm.price", { price: price ?? "", plan: name })}</p>
        <p>{starts}</p>
        {stops.length > 0 ? (
          <ul className="list-disc ps-5">
            {stops.map((s) => (
              <li key={`${s.kind}${s.feature ?? ""}`}>{stopLine(s)}</li>
            ))}
          </ul>
        ) : null}
      </div>
    ),
  };

  const rows: [string, string][] = [
    [t("console.plans.r171.rowPlan"), name],
    [t("console.plans.r171.rowPrice"), price ?? t("console.plans.r171.noPrice")],
    [t("console.plans.r171.rowStarts"), starts],
    [t("console.plans.r171.rowFirst"), first],
  ];
  return (
    <div className="grid gap-3" data-testid="plan-review">
      <h3 className="font-semibold">{t("console.plans.r171.reviewTitle")}</h3>
      <dl className="type-small grid gap-px overflow-hidden rounded-surface border border-separator bg-separator sm:grid-cols-[12rem_1fr]">
        {rows.map(([k, v]) => (
          <div key={k} className="contents">
            <dt className="bg-surface p-3 text-muted">{k}</dt>
            <dd className="bg-surface p-3">{v}</dd>
          </div>
        ))}
      </dl>
      {direction === "upgrade" || direction === "new" ? (
        <Notice kind="info">{t("console.plans.r171.upNote")}</Notice>
      ) : null}
      {stops.length > 0 ? (
        <Notice
          kind={blocked ? "danger" : "warning"}
          title={t("console.plans.r171.stopsTitle", { plan: name })}
        >
          <ul className="list-disc ps-5">
            {stops.map((s) => (
              <li key={`${s.kind}${s.feature ?? ""}`}>{stopLine(s)}</li>
            ))}
          </ul>
          {blocked ? <p className="mt-1">{t("console.plans.r171.blocked")}</p> : null}
        </Notice>
      ) : null}
      <Notice kind="info">
        {t("console.plans.r171.addons")}{" "}
        <RouterLink className="text-accent underline" to="/apps">
          {t("console.plans.r171.addonsLink")}
        </RouterLink>
      </Notice>
      <div className="flex flex-wrap justify-end gap-2">
        <Button variant="tertiary" onPress={onBack}>
          {t("console.plans.r171.back")}
        </Button>
        <Button
          isDisabled={blocked || price === null || pending}
          variant="primary"
          onPress={() => setAsking(true)}
        >
          {t("console.plans.r171.confirm.label", { plan: name })}
        </Button>
      </div>
      <ConfirmDialog isOpen={asking} spec={spec} onConfirm={submit} onOpenChange={setAsking} />
    </div>
  );
}
