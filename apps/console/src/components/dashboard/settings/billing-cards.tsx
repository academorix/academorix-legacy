import type { AcademyBillingInvoice } from "@academorix/api";
import { useAcademyBilling, useAcademyBillingPortal, useAcademyPlan } from "@academorix/api/react";
import { formatMoney, isAcademyPlanId, money, quotedPeriodMinor } from "@academorix/domain";
import { CircleCheck, CircleExclamation, CircleInfo } from "@gravity-ui/icons";
import { Button, Link } from "@heroui/react";

import { ContactSupportForm } from "@/components/help/contact-form";
import { notify } from "@/components/platform/notify";
import { StatusChip, type StatusTone } from "@/components/platform/status";
import { useI18n } from "@/lib/i18n";

import { useDaysLabel } from "../plan/plan-banner";
import { ErrorNote, RowsSkeleton } from "../ui";
import { SettingsRow, SettingsRows } from "./kit";
import { pricingQuote } from "./plan-page";

/*
 * Settings → Billing (S.10, L.39): how the academy pays Academorix. The plan record
 * (`GET /tenancy/plan`) and the Stripe Billing subscription (`GET /tenancy/billing`): price per
 * interval, status (trial, active, payment failed, cancelled), next renewal, the invoices Stripe
 * issued (hosted page + PDF), and the card — changed in Stripe's hosted portal
 * (`POST /tenancy/billing/portal`). Plans are chosen / changed on Settings → Plan. Where an
 * environment has no Stripe key the card says so and billing questions go to the billing team.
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
  const minor =
    v.plan !== null && isAcademyPlanId(v.plan) && v.plan !== "enterprise"
      ? quotedPeriodMinor(pricingQuote(v), v.plan, interval)
      : null;
  const price = minor === null ? null : formatMoney(money(minor, v.pricing.currency), locale);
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
        returnUrl: `${window.location.origin}/settings/billing`,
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
        to="/settings/plan"
        value={v.plan === null ? t("console.plan.page.custom") : v.name}
      />
      {price ? (
        <SettingsRow
          label={t("console.settings.billing.price")}
          value={
            interval === "year"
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
            <StatusChip
              icon={CircleInfo}
              label={t("console.settings.billing.notConfigured")}
              tone="default"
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
          to="/settings/plan"
          value={t("console.settings.billing.noSubscription")}
        />
      )}
    </SettingsRows>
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
          <span className="text-sm tabular-nums">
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
              className="text-sm"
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
              className="text-sm"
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

export function BillingRequest() {
  return (
    <div className="px-4 py-4 sm:px-5">
      <ContactSupportForm initialCategory="billing" />
    </div>
  );
}
