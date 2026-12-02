import { useOrganizationBilling } from "@academorix/api/react";
import { isApiError } from "@academorix/api";
import { formatMoney } from "@academorix/domain";
import { Chip } from "@heroui/react";
import { useMemo } from "react";

import { ArrowLink } from "@/components/platform/arrow-link";
import { EmptyState } from "@/components/platform/empty-state";
import { Kpi, KpiGroup } from "@/components/platform/kpi";
import { Notice } from "@/components/platform/notice";
import { SummaryTable, type SummaryColumn } from "@/components/platform/summary-table";
import { useI18n } from "@/components/i18n/i18n";

import { ErrorNote, RowsSkeleton } from "../ui";
import { SettingsCard, SettingsPage } from "./kit";
import {
  billingView,
  type InvoiceLineView,
  type InvoiceView,
  type LimitKind,
  type QuoteView,
  type UsageMeter,
} from "./organization-billing-model";

/*
 * Organization → Billing (R1-107, board OrgBilling): what the organization above the active
 * academy uses against its one plan, what one more academy or branch would add (quoted before it
 * is created), and the invoices the next period produces (one for the organization, one per
 * academy with its own billing entity). Everything is the server's answer (`GET /account/billing`
 * through `useOrganizationBilling`); `organization-billing-model.ts` only arranges it. Who may see
 * it is the server's answer too: anyone it refuses sees "for owners and admins", never a retry.
 * Money is integer minor units through `formatMoney`, in the answer's one currency, never summed
 * across currencies; each invoice shows the total the server worked out.
 */

export function OrganizationBillingPage() {
  const { t, formatLocale, format } = useI18n();
  const billing = useOrganizationBilling();
  const view = useMemo(() => (billing.data ? billingView(billing.data) : null), [billing.data]);
  const num = { format: (value: number) => format.number(value) };
  const money = (amountMinor: number) =>
    view ? formatMoney({ amountMinor, currency: view.currency }, formatLocale) : "";
  const branchWord = t("scope.branch.other");
  // The academy's own word for its branch level (AGENTS.md rule 10), never a hard-coded "Branches".
  const meterLabel = (kind: LimitKind) =>
    kind === "branches"
      ? branchWord
      : kind === "academies"
        ? t("console.settings.organization.billing.meter.academies")
        : kind === "activeAthletes"
          ? t("console.settings.organization.billing.meter.activeAthletes")
          : t("console.settings.organization.billing.meter.staffSeats");

  const header = {
    title: t("console.settings.organization.billing.title"),
    description: t("console.settings.organization.billing.description"),
    actions: (
      <ArrowLink to="/settings/plan">
        {t("console.settings.organization.billing.seePlans")}
      </ArrowLink>
    ),
  };

  if (isApiError(billing.error, "permission_denied"))
    return (
      <SettingsPage description={header.description} title={header.title}>
        <SettingsCard title={t("console.settings.organization.billing.planTitle")}>
          <EmptyState
            pictogram="payment"
            title={t("console.settings.organization.billing.ownersOnlyTitle")}
            why={t("console.settings.organization.billing.ownersOnlyBody")}
          />
        </SettingsCard>
      </SettingsPage>
    );

  if (!view)
    return (
      <SettingsPage {...header}>
        {billing.isError ? (
          <ErrorNote error={billing.error} onRetry={() => void billing.refetch()} />
        ) : (
          <RowsSkeleton label={t("console.settings.organization.billing.loading")} rows={4} />
        )}
      </SettingsPage>
    );

  const meterDetail = (m: UsageMeter) => {
    if (m.limit === null)
      return t("console.settings.organization.billing.noLimit", { plan: view.planName });
    if (m.tone === "danger")
      return t("console.settings.organization.billing.overLimit", { percent: m.percent ?? 0 });
    if (m.tone === "warning")
      return t("console.settings.organization.billing.warned", { percent: m.percent ?? 0 });
    return t("console.settings.organization.billing.percentUsed", { percent: m.percent ?? 0 });
  };

  const quoteText = (q: QuoteView) =>
    q.kind === "included"
      ? t("console.settings.organization.billing.quote.included")
      : q.kind === "notSold"
        ? t("console.settings.organization.billing.quote.notSold")
        : t(
            view.interval === "year"
              ? "console.settings.organization.billing.quote.addOnYear"
              : "console.settings.organization.billing.quote.addOnMonth",
            { amount: money(q.periodMinor), seats: q.seats },
          );

  const kindWord = (k: InvoiceLineView["kind"]) =>
    k === "branch"
      ? t("scope.branch.one")
      : k === "academy"
        ? t("console.settings.organization.billing.kind.academy")
        : t("console.settings.organization.billing.kind.plan");

  const lineColumns: SummaryColumn<InvoiceLineView>[] = [
    {
      id: "item",
      header: t("console.settings.organization.billing.col.item"),
      cell: (l) => (
        <span className="flex min-w-0 flex-wrap items-center gap-1.5">
          <span className="truncate font-medium">{l.label}</span>
          {l.addOn ? (
            <Chip size="sm" variant="soft">
              <Chip.Label>{t("console.settings.organization.billing.addOnChip")}</Chip.Label>
            </Chip>
          ) : null}
        </span>
      ),
    },
    {
      id: "kind",
      header: t("console.settings.organization.billing.col.kind"),
      cell: (l) => kindWord(l.kind),
    },
    {
      id: "amount",
      align: "end",
      header: t("console.settings.organization.billing.col.amount"),
      cell: (l) => money(l.amountMinor),
    },
  ];

  const invoiceTitle = (inv: InvoiceView) =>
    inv.kind === "organization"
      ? t("console.settings.organization.billing.invoice.organization")
      : t("console.settings.organization.billing.invoice.entity", {
          academies: inv.academyNames.join(", "),
        });

  return (
    <SettingsPage {...header}>
      {view.custom ? (
        <Notice kind="info" title={t("console.settings.organization.billing.customTitle")}>
          {t("console.settings.organization.billing.customBody")}
        </Notice>
      ) : null}
      {view.partial ? (
        <Notice kind="warning">{t("console.settings.organization.billing.partial")}</Notice>
      ) : null}

      <SettingsCard
        flush
        helper={t("console.settings.organization.billing.usageHelper")}
        title={t("console.settings.organization.billing.usageTitle")}
      >
        <KpiGroup label={t("console.settings.organization.billing.usageTitle")}>
          {view.meters.map((m) => (
            <Kpi
              key={m.kind}
              detail={meterDetail(m)}
              label={meterLabel(m.kind)}
              meter={
                m.limit === null
                  ? undefined
                  : {
                      value: Math.min(m.used, m.limit),
                      max: m.limit,
                      valueText: t("console.settings.organization.billing.ofLimit", {
                        used: num.format(m.used),
                        limit: num.format(m.limit),
                      }),
                    }
              }
              progress={m.percent === null ? null : m.percent / 100}
              tone={m.tone === "danger" ? "danger" : m.tone === "warning" ? "warning" : undefined}
              value={
                m.limit === null
                  ? num.format(m.used)
                  : t("console.settings.organization.billing.ofLimit", {
                      used: num.format(m.used),
                      limit: num.format(m.limit),
                    })
              }
            />
          ))}
        </KpiGroup>
      </SettingsCard>

      <SettingsCard title={t("console.settings.organization.billing.planTitle")}>
        <dl className="grid grid-cols-1 gap-x-6 gap-y-3 sm:grid-cols-2">
          <PlanFact
            label={t("console.settings.organization.billing.planName")}
            value={view.planName}
          />
          <PlanFact
            label={t("console.settings.organization.billing.period")}
            value={
              view.interval === "year"
                ? t("console.settings.organization.billing.interval.year")
                : t("console.settings.organization.billing.interval.month")
            }
          />
          {view.custom ? null : (
            <>
              <PlanFact
                label={t("console.settings.organization.billing.addOnAcademies")}
                value={num.format(view.addOnSeats.academy)}
              />
              <PlanFact
                label={t("console.settings.organization.billing.addOnLevel", {
                  level: branchWord,
                })}
                value={num.format(view.addOnSeats.branch)}
              />
            </>
          )}
        </dl>
      </SettingsCard>

      {view.custom ? null : (
        <SettingsCard
          helper={t("console.settings.organization.billing.nextHelper")}
          title={t("console.settings.organization.billing.nextTitle")}
        >
          <dl className="grid grid-cols-1 gap-x-6 gap-y-3 sm:grid-cols-2">
            <PlanFact
              label={t("console.settings.organization.billing.nextAcademy")}
              value={quoteText(view.quotes.academy)}
            />
            <PlanFact
              label={t("console.settings.organization.billing.nextLevel", {
                level: t("scope.branch.one"),
              })}
              value={quoteText(view.quotes.branch)}
            />
          </dl>
        </SettingsCard>
      )}

      {view.custom ? null : view.invoices.length === 0 ? (
        <SettingsCard title={t("console.settings.organization.billing.invoicesTitle")}>
          <EmptyState
            pictogram="invoice"
            title={t("console.settings.organization.billing.noInvoicesTitle")}
            why={t("console.settings.organization.billing.noInvoicesBody")}
          />
        </SettingsCard>
      ) : (
        view.invoices.map((inv) => (
          <SettingsCard
            key={inv.id}
            flush
            helper={t("console.settings.organization.billing.invoicesHelper")}
            title={invoiceTitle(inv)}
          >
            <SummaryTable
              caption={invoiceTitle(inv)}
              columns={lineColumns}
              getRowId={(l) => l.id}
              rows={inv.lines}
              totals={[
                ...(inv.addOnMinor > 0
                  ? [
                      {
                        id: "addOns",
                        label: t("console.settings.organization.billing.ofWhichAddOns"),
                        value: money(inv.addOnMinor),
                      },
                    ]
                  : []),
                {
                  id: "total",
                  label: t("console.settings.organization.billing.total"),
                  value: money(inv.totalMinor),
                  tone: "strong",
                },
              ]}
            />
          </SettingsCard>
        ))
      )}
    </SettingsPage>
  );
}

function PlanFact({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex min-w-0 flex-col gap-0.5">
      <dt className="type-caption text-muted">{label}</dt>
      <dd className="type-body">{value}</dd>
    </div>
  );
}
