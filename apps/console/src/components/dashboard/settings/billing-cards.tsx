import { useAcademyPlan } from "@academorix/api/react";
import { academyPlanMonthlyPrice, formatMoney } from "@academorix/domain";

import { ContactSupportForm } from "@/components/help/contact-form";
import { useI18n } from "@/lib/i18n";

import { useDaysLabel } from "../plan/plan-banner";
import { ErrorNote, RowsSkeleton } from "../ui";
import { SettingsRow, SettingsRows } from "./kit";

/*
 * Settings → Billing (S.10, BL 3.1): how the academy pays Academorix. The subscription is the
 * academy's real plan record (`GET /tenancy/plan`) with its list price (`ACADEMY_PLANS`, integer
 * fils); changing plan happens on Settings → Plan. Academorix invoices plans through its billing
 * team (BL 2.3 manual process), so invoices, receipts and payment changes go to them as a
 * billing support ticket (`POST /support/tickets`, category `billing`) with the academy attached.
 */

export function SubscriptionRows() {
  const { t, locale } = useI18n();
  const days = useDaysLabel();
  const plan = useAcademyPlan();
  if (plan.isPending)
    return (
      <div className="p-4">
        <RowsSkeleton label={t("console.settings.loading")} rows={3} />
      </div>
    );
  if (plan.isError) return <ErrorNote error={plan.error} onRetry={() => void plan.refetch()} />;
  const v = plan.data;
  const status =
    v.status === "trialing"
      ? t("console.plan.page.statusTrialing", { days: days(v.daysLeft ?? 0) })
      : v.status === "read_only"
        ? t("console.plan.page.statusReadOnly")
        : t("console.plan.page.statusActive");
  return (
    <SettingsRows>
      <SettingsRow
        description={v.plan === null ? t("console.plan.page.customBody") : undefined}
        label={t("console.plan.page.plan")}
        to="/settings/plan"
        value={v.plan === null ? t("console.plan.page.custom") : v.name}
      />
      {v.plan !== null ? (
        <SettingsRow
          label={t("console.settings.billing.price")}
          value={t("console.settings.billing.perMonth", {
            price: formatMoney(academyPlanMonthlyPrice(v.plan), locale),
          })}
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
          value={new Intl.DateTimeFormat(locale, { dateStyle: "long" }).format(
            new Date(v.trialEndsAt),
          )}
        />
      ) : null}
    </SettingsRows>
  );
}

export function BillingRequest() {
  return (
    <div className="px-4 py-4 sm:px-5">
      <ContactSupportForm initialCategory="billing" />
    </div>
  );
}
