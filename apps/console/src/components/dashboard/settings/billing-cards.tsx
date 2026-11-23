import type { AcademyBillingInvoice, AiTopUpsView } from "@academorix/api";
import {
  useAcademyBilling,
  useAcademyBillingPortal,
  useAcademyPlan,
  useAiSettings,
  useBuyAiTopUp,
} from "@academorix/api/react";
import { aiCreditAllowance, formatMoney, isAcademyPlanId, money } from "@academorix/domain";
import { CircleCheck, CircleExclamation, CircleInfo } from "@gravity-ui/icons";
import { Button, Label, Link, ProgressBar } from "@heroui/react";
import { useLocation } from "react-router";

import { OPEN_HELP_EVENT } from "@/components/platform/events";
import { notify } from "@/components/platform/notify";
import { StatusChip, type StatusTone } from "@/components/platform/status";
import { useI18n } from "@/lib/i18n";
import { heldUntilLabel, planPrice, serverListPrice } from "@/lib/plan-price";

import { useDaysLabel } from "../plan/plan-banner";
import { KpiStrip } from "../analytics/kpi-strip";
import { MetricKpi } from "../analytics/metric-kpi";
import { ErrorNote, RowsSkeleton } from "../ui";
import { SettingsRow, SettingsRows } from "./kit";
import { useCheckoutReturn } from "./plan-shared";
import { flowReturnUrl } from "@/lib/return-origin";

/*
 * Settings → Billing (S.10, L.39): how the academy pays Academorix. The plan record
 * (`GET /tenancy/plan`) and the Stripe Billing subscription (`GET /tenancy/billing`): price per
 * interval, status (trial, active, payment failed, cancelled), next renewal, the invoices Stripe
 * issued (hosted page + PDF), and the card — changed in Stripe's hosted portal
 * (`POST /tenancy/billing/portal`). Plans are chosen / changed on Settings → Plan. Where an
 * environment has no Stripe key the card says so. Row 20.32: entitlements with usage meters,
 * the month's AI credits (plan allowance, used, per-feature breakdown), and "Contact billing",
 * which opens a support case with category Billing in the help panel. AI top-up packs: purchased
 * credits left (spent after the allowance, 12 months) and, for billing managers on a paid plan,
 * the packs on sale (`POST /tenancy/billing/ai-top-up` → Stripe Checkout, back to ?checkout=done).
 * L13: while the server says a founding offer applies to the academy's plan, the price row shows the
 * server's offer figure and the date it is held until (`planPrice`, the rule Settings → Plan and
 * onboarding use), so it matches what Stripe Checkout charged.
 */

const SUB_TONE: Record<string, StatusTone> = {
  active: "success",
  trialing: "accent",
  past_due: "warning",
  unpaid: "danger",
  canceled: "danger",
  incomplete: "warning",
  incomplete_expired: "danger",
  paused: "warning",
};

const SUB_STATES = new Set(Object.keys(SUB_TONE));

export function SubscriptionRows() {
  const { t, locale } = useI18n();
  const days = useDaysLabel();
  const plan = useAcademyPlan();
  const billing = useAcademyBilling();
  const portal = useAcademyBillingPortal();
  // The Plan and Subscription rows open the plan page; on that page they are plain rows (no
  // chevron that goes nowhere).
  const onPlanPage = useLocation().pathname.startsWith("/settings/plan");
  const planLink = onPlanPage ? undefined : "/settings/plan";
  useCheckoutReturn(() => {
    void plan.refetch();
    void billing.refetch();
  });
  if (plan.isPending || billing.isPending)
    return (
      <div className="p-4">
        <RowsSkeleton label={t("console.settings.loading")} rows={3} />
      </div>
    );
  if (plan.isError) return <ErrorNote error={plan.error} onRetry={() => void plan.refetch()} />;
  if (billing.isError)
    return <ErrorNote error={billing.error} onRetry={() => void billing.refetch()} />;
  const v = plan.data;
  const b = billing.data;
  const sub = b.subscription;
  const date = (iso: string) =>
    new Intl.DateTimeFormat(locale, { dateStyle: "long" }).format(new Date(iso));
  const interval = sub?.interval ?? "month";
  const figure =
    v.plan !== null && isAcademyPlanId(v.plan) && v.plan !== "enterprise"
      ? planPrice(
          v.offer,
          v.plan,
          interval,
          // The server's charge for the plan (H1): a held price while the academy stays on it.
          serverListPrice(v.prices, v.plan, interval)?.amountMinor,
          serverListPrice(v.prices, v.plan, interval)?.currency ?? v.pricing.currency,
        )
      : null;
  const price = figure ? formatMoney(money(figure.amountMinor, figure.currency), locale) : null;
  const heldDate = figure?.source === "offer" ? heldUntilLabel(figure.lockedUntil, locale) : null;
  const held =
    figure?.source !== "offer"
      ? undefined
      : heldDate
        ? t("console.plan.page.offerHeldUntil", { date: heldDate })
        : t("console.plan.page.offerHeld");
  const status =
    v.status === "trialing"
      ? t("console.plan.page.statusTrialing", { days: days(v.daysLeft ?? 0) })
      : v.status === "read_only"
        ? t("console.plan.page.statusReadOnly")
        : t("console.plan.page.statusActive");
  const subState = sub?.status && SUB_STATES.has(sub.status) ? sub.status : null;

  const openPortal = async () => {
    try {
      const r = await portal.mutateAsync({
        returnUrl: flowReturnUrl("/settings/plan"),
      });
      window.location.assign(r.url);
    } catch (e) {
      notify.apiError(e);
    }
  };

  return (
    <SettingsRows>
      <SettingsRow
        description={v.plan === null ? t("console.plan.page.customBody") : undefined}
        label={t("console.plan.page.plan")}
        to={planLink}
        value={v.plan === null ? t("console.plan.page.custom") : v.name}
      />
      {price ? (
        <SettingsRow
          description={held}
          label={t("console.settings.billing.price")}
          value={
            // ACA-2135: a free founding offer reads "Free", never "AED 0.00 a month".
            figure?.source === "offer" && figure.amountMinor === 0
              ? t("console.plan.page.offerFree")
              : interval === "year"
                ? t("console.settings.billing.perYear", { price })
                : t("console.settings.billing.perMonth", { price })
          }
        />
      ) : null}
      {v.status ? <SettingsRow label={t("console.plan.page.status")} value={status} /> : null}
      {v.trialEndsAt && v.status !== "active" ? (
        <SettingsRow
          label={
            v.status === "read_only"
              ? t("console.plan.page.trialEnded")
              : t("console.plan.page.trialEnds")
          }
          value={date(v.trialEndsAt)}
        />
      ) : null}
      {!b.configured ? (
        <SettingsRow
          description={t("console.settings.billing.notConfiguredBody")}
          label={t("console.settings.billing.subscription")}
          trailing={
            // Billing not set up is a state to act on: warning with an icon, not grey (S7).
            <StatusChip
              icon={CircleExclamation}
              label={t("console.settings.billing.notConfigured")}
              tone="warning"
            />
          }
        />
      ) : sub ? (
        <>
          <SettingsRow
            description={
              sub.paymentFailed || sub.status === "past_due"
                ? t("console.settings.billing.paymentFailedBody")
                : sub.cancelAtPeriodEnd && sub.currentPeriodEnd
                  ? t("console.settings.billing.cancelsOn", { date: date(sub.currentPeriodEnd) })
                  : undefined
            }
            label={t("console.settings.billing.subscription")}
            trailing={
              <StatusChip
                icon={
                  subState === "active" || subState === "trialing" ? CircleCheck : CircleExclamation
                }
                label={
                  subState
                    ? t.dynamic(`console.settings.billing.status.${subState}`, subState)
                    : (sub.status ?? "—")
                }
                tone={subState ? SUB_TONE[subState]! : "default"}
              />
            }
          />
          {sub.currentPeriodEnd && !sub.cancelAtPeriodEnd ? (
            <SettingsRow
              label={
                sub.status === "trialing"
                  ? t("console.settings.billing.firstCharge")
                  : t("console.settings.billing.renews")
              }
              value={date(sub.currentPeriodEnd)}
            />
          ) : null}
          {b.canManage ? (
            <SettingsRow
              description={t("console.settings.billing.portalBody")}
              label={t("console.settings.billing.paymentMethod")}
              trailing={
                <Button
                  isPending={portal.isPending}
                  size="sm"
                  variant={sub.paymentFailed ? "primary" : "secondary"}
                  onPress={() => void openPortal()}
                >
                  {t("console.settings.billing.manage")}
                </Button>
              }
            />
          ) : null}
        </>
      ) : (
        <SettingsRow
          description={t("console.settings.billing.noSubscriptionBody")}
          label={t("console.settings.billing.subscription")}
          to={planLink}
          value={t("console.settings.billing.noSubscription")}
        />
      )}
      <SettingsRow
        description={t("console.settings.billing.contactBody")}
        label={t("console.settings.billing.contact")}
        trailing={
          <Button
            size="sm"
            variant="secondary"
            onPress={() =>
              window.dispatchEvent(
                new CustomEvent(OPEN_HELP_EVENT, { detail: { contact: "billing" } }),
              )
            }
          >
            {t("console.settings.billing.contactAction")}
          </Button>
        }
      />
    </SettingsRows>
  );
}

/**
 * One entitlement: `used` of `limit`. `limit` null = unlimited, undefined = the plan sets none
 * (custom); `used` null = not counted yet. A bar shows only when there is a number to fill.
 */
function MeterRow({
  label,
  used,
  limit,
}: {
  label: string;
  used: number | null;
  limit: number | null | undefined;
}) {
  const { t } = useI18n();
  const text =
    used === null
      ? t("console.plan.page.notCounted")
      : limit === undefined
        ? t("console.plan.page.usedOnly", { used })
        : limit === null
          ? `${used} · ${t("console.plan.page.unlimited")}`
          : t("console.plan.page.of", { used, limit });
  const pct = used !== null && limit ? Math.min(100, Math.round((used / limit) * 100)) : null;
  return (
    <li className="border-t border-separator px-4 py-3 first:border-t-0 sm:px-5">
      {pct === null ? (
        <div className="flex items-center justify-between gap-3">
          <span className="font-medium">{label}</span>
          <span className="type-small text-muted">{text}</span>
        </div>
      ) : (
        <ProgressBar
          className="space-y-2"
          color={pct >= 100 ? "danger" : pct >= 80 ? "warning" : "default"}
          value={pct}
          valueLabel={text}
        >
          <div className="flex items-center justify-between gap-3">
            <Label className="font-medium">{label}</Label>
            <ProgressBar.Output className="type-small text-muted" />
          </div>
          <ProgressBar.Track>
            <ProgressBar.Fill />
          </ProgressBar.Track>
        </ProgressBar>
      )}
    </li>
  );
}

/** What the plan includes and what the academy uses today (`GET /tenancy/plan`). */
export function UsageRows() {
  const { t } = useI18n();
  const plan = useAcademyPlan();
  if (plan.isPending)
    return (
      <div className="p-4">
        <RowsSkeleton label={t("console.settings.loading")} rows={3} />
      </div>
    );
  if (plan.isError) return <ErrorNote error={plan.error} onRetry={() => void plan.refetch()} />;
  const { usage, limits } = plan.data;
  // The HeroUI Pro KPI group (backlog E23): what is in use against the plan's limit.
  return (
    <KpiStrip className="rounded-none border-0 shadow-none" label={t("console.plan.page.usage")}>
      <UsageKpi
        label={t("console.plan.page.athletes")}
        limit={limits?.athletes}
        used={usage.athletes}
      />
      <UsageKpi
        label={t("console.plan.page.branches")}
        limit={limits?.branches}
        used={usage.branches}
      />
      <UsageKpi
        label={t("console.plan.page.staff")}
        limit={limits?.staffLogins}
        used={usage.staffLogins}
      />
    </KpiStrip>
  );
}

/** One plan limit as a KPI: the figure in use, the limit under it, a bar that warns near the cap. */
function UsageKpi({
  label,
  used,
  limit,
}: {
  label: string;
  used: number | null;
  limit: number | null | undefined;
}) {
  const { t } = useI18n();
  const ratio = used !== null && limit ? used / limit : null;
  const detail =
    used === null
      ? t("console.plan.page.notCounted")
      : limit === undefined
        ? t("console.plan.page.usedOnly", { used })
        : limit === null
          ? t("console.plan.page.unlimited")
          : t("console.plan.page.of", { used, limit });
  return (
    <MetricKpi
      detail={detail}
      label={label}
      progress={ratio === null ? undefined : Math.min(1, ratio)}
      tone={
        ratio === null ? undefined : ratio >= 1 ? "danger" : ratio >= 0.8 ? "warning" : undefined
      }
      value={used}
    />
  );
}

/** This month's AI credits: the plan's allowance, what was used, and by which feature. */
export function AiCreditRows() {
  const { t, locale } = useI18n();
  const plan = useAcademyPlan();
  const ai = useAiSettings();
  const billing = useAcademyBilling();
  if (plan.isPending || ai.isPending)
    return (
      <div className="p-4">
        <RowsSkeleton label={t("console.settings.loading")} rows={2} />
      </div>
    );
  if (plan.isError) return <ErrorNote error={plan.error} onRetry={() => void plan.refetch()} />;
  if (ai.isError) return <ErrorNote error={ai.error} onRetry={() => void ai.refetch()} />;
  const usage = ai.data.usage;
  if (!usage)
    return <p className="type-small px-4 py-4 text-muted sm:px-5">{t("console.plan.ownerOnly")}</p>;
  // The allowance renews on the 1st of next month (UTC), like the server's month start.
  const renews = new Date(usage.since);
  renews.setUTCMonth(renews.getUTCMonth() + 1, 1);
  const resets = new Intl.DateTimeFormat(locale, { dateStyle: "long" }).format(renews);
  const v = plan.data;
  return (
    <SettingsRows>
      <MeterRow
        label={t("console.settings.billing.ai.used")}
        limit={v.plan === null ? undefined : aiCreditAllowance(v.plan)}
        used={usage.calls}
      />
      <SettingsRow
        description={ai.data.enabled ? undefined : t("console.settings.billing.ai.offBody")}
        label={t("console.settings.billing.ai.resets")}
        value={resets}
      />
      {usage.byCapability.map((c) => (
        <SettingsRow
          key={c.capability}
          label={t.dynamic(`console.settings.billing.ai.capability.${c.capability}`, c.capability)}
          value={t("console.settings.billing.ai.calls", { count: c.calls })}
        />
      ))}
      {billing.data ? (
        <AiTopUpRows
          canBuy={billing.data.canManage && billing.data.configured && !!billing.data.subscription}
          topUps={billing.data.aiTopUps}
        />
      ) : null}
    </SettingsRows>
  );
}

/** Purchased AI credits left, and the packs a billing manager can buy (Stripe Checkout). */
function AiTopUpRows({ topUps, canBuy }: { topUps: AiTopUpsView; canBuy: boolean }) {
  const { t, locale } = useI18n();
  const buy = useBuyAiTopUp();
  const date = (iso: string) =>
    new Intl.DateTimeFormat(locale, { dateStyle: "long" }).format(new Date(iso));
  const purchase = async (pack: AiTopUpsView["packs"][number]["id"]) => {
    try {
      const r = await buy.mutateAsync({
        pack,
        successUrl: flowReturnUrl("/settings/billing?checkout=done"),
        cancelUrl: flowReturnUrl("/settings/billing?checkout=cancelled"),
      });
      window.location.assign(r.checkoutUrl);
    } catch (e) {
      notify.apiError(e);
    }
  };
  return (
    <>
      <SettingsRow
        description={
          topUps.nextExpiresAt
            ? t("console.settings.billing.ai.topUpExpires", { date: date(topUps.nextExpiresAt) })
            : t("console.settings.billing.ai.topUpBody")
        }
        label={t("console.settings.billing.ai.topUpLeft")}
        value={t("console.settings.billing.ai.calls", { count: topUps.remaining })}
      />
      {canBuy
        ? topUps.packs.map((p) => {
            const price = formatMoney(p.price, locale);
            return (
              <SettingsRow
                key={p.id}
                label={t("console.settings.billing.ai.pack", { count: p.credits })}
                trailing={
                  <span className="flex items-center gap-3">
                    <span className="type-data tabular-nums">{price}</span>
                    <Button
                      aria-label={t("console.settings.billing.ai.buyLabel", {
                        count: p.credits,
                        price,
                      })}
                      isDisabled={buy.isPending}
                      size="sm"
                      variant="secondary"
                      onPress={() => void purchase(p.id)}
                    >
                      {t("console.settings.billing.ai.buy")}
                    </Button>
                  </span>
                }
              />
            );
          })
        : null}
    </>
  );
}

const INVOICE_TONE: Record<string, StatusTone> = {
  paid: "success",
  open: "warning",
  uncollectible: "danger",
  void: "default",
  draft: "default",
};

/** The invoices Stripe issued for the subscription, newest first. */
export function InvoiceRows() {
  const { t, locale } = useI18n();
  const billing = useAcademyBilling();
  if (billing.isPending)
    return (
      <div className="p-4">
        <RowsSkeleton label={t("console.settings.loading")} rows={2} />
      </div>
    );
  if (billing.isError)
    return <ErrorNote error={billing.error} onRetry={() => void billing.refetch()} />;
  const list = billing.data.invoices;
  if (!billing.data.canManage)
    return <p className="type-small px-4 py-4 text-muted sm:px-5">{t("console.plan.ownerOnly")}</p>;
  if (!list.length)
    return (
      <p className="type-small px-4 py-4 text-muted sm:px-5">
        {t("console.settings.billing.noInvoices")}
      </p>
    );
  return (
    <SettingsRows>
      {list.map((i) => (
        <InvoiceRow key={i.id} invoice={i} locale={locale} />
      ))}
    </SettingsRows>
  );
}

function InvoiceRow({ invoice: i, locale }: { invoice: AcademyBillingInvoice; locale: string }) {
  const { t } = useI18n();
  const known = i.status in INVOICE_TONE;
  return (
    <SettingsRow
      description={new Intl.DateTimeFormat(locale, { dateStyle: "medium" }).format(
        new Date(i.createdAt),
      )}
      label={i.number ?? t("console.settings.billing.invoice")}
      trailing={
        <span className="flex flex-wrap items-center justify-end gap-2">
          <span className="type-data tabular-nums">
            {formatMoney(i.status === "paid" ? i.amountPaid : i.amountDue, locale)}
          </span>
          <StatusChip
            icon={i.status === "paid" ? CircleCheck : CircleInfo}
            label={
              known
                ? t.dynamic(`console.settings.billing.invoiceStatus.${i.status}`, i.status)
                : i.status
            }
            tone={INVOICE_TONE[i.status] ?? "default"}
          />
          {i.hostedUrl ? (
            <Link
              aria-label={t("console.settings.billing.viewInvoice", { number: i.number ?? "" })}
              className="type-small"
              href={i.hostedUrl}
              rel="noopener noreferrer"
              target="_blank"
            >
              {t("console.settings.billing.view")}
            </Link>
          ) : null}
          {i.pdfUrl ? (
            <Link
              aria-label={t("console.settings.billing.downloadInvoice", { number: i.number ?? "" })}
              className="type-small"
              href={i.pdfUrl}
              rel="noopener noreferrer"
              target="_blank"
            >
              {t("console.settings.billing.pdf")}
            </Link>
          ) : null}
        </span>
      }
    />
  );
}
