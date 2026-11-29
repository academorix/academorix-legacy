import { Check, Xmark } from "@gravity-ui/icons";
import { Button, Chip } from "@heroui/react";
import { ACADEMY_PLANS, MOST_POPULAR_PLAN, type AcademyPlanId } from "@academorix/domain";
import { createElement, type ReactNode } from "react";

import { SummaryTable, type SummaryColumn } from "@/components/platform/summary-table";
import { useI18n } from "@/components/i18n/i18n";

import { feePercent, storageGb } from "./plan-change-model";

/*
 * Plans side by side (R1-71): one column per plan, one row per capacity. Plans are capacity only
 * (owner decision): white label, domain, sender and the branded app are priced add-ons in Apps and
 * never a row here. Capacity comes from the plan definitions the server enforces; the price row is
 * the caller's (the server's quote, offer or held price). The current plan is marked with a chip
 * and the words "Your plan", never colour alone. Drawn with the shared SummaryTable (prices first,
 * the choose buttons last). Enterprise has no self-serve price: it is arranged
 * with sales.
 */

export interface CompareColumn {
  id: AcademyPlanId;
  /** The price line as the server quotes it (already formatted), or null when it has none. */
  price: string | null;
  /** Second price line: a held price or a founding offer's date. */
  priceNote: string | null;
  current: boolean;
  /** Enterprise: no self-serve choice, the action opens sales. */
  contactSales: boolean;
}

export function PlanCompare({
  columns,
  onChoose,
  salesAction,
  busy,
}: {
  columns: readonly CompareColumn[];
  onChoose: (id: AcademyPlanId) => void;
  /** The enterprise column's action (a link to sales). */
  salesAction: ReactNode;
  busy: boolean;
}) {
  const { t } = useI18n();
  const num = (n: number | null, one: (c: number) => string) =>
    n === null ? t("console.plans.r171.unlimited") : one(n);
  const rows: { key: string; label: string; cell: (id: AcademyPlanId) => ReactNode }[] = [
    {
      key: "athletes",
      label: t("console.plans.r171.row.athletes"),
      cell: (id) =>
        num(ACADEMY_PLANS[id].limits.athletes, (c) =>
          t("console.plans.r171.value.athletes", { count: c }),
        ),
    },
    {
      key: "branches",
      label: t("console.plans.r171.row.branches"),
      cell: (id) =>
        num(ACADEMY_PLANS[id].limits.branches, (c) =>
          t("console.plans.r171.value.branches", { count: c }),
        ),
    },
    {
      key: "staff",
      label: t("console.plans.r171.row.staff"),
      cell: (id) =>
        num(ACADEMY_PLANS[id].limits.staffLogins, (c) =>
          t("console.plans.r171.value.staff", { count: c }),
        ),
    },
    {
      key: "ai",
      label: t("console.plans.r171.row.ai"),
      cell: (id) =>
        num(ACADEMY_PLANS[id].aiCreditsPerMonth, (c) =>
          t("console.plans.r171.value.ai", { count: c }),
        ),
    },
    {
      key: "storage",
      label: t("console.plans.r171.row.storage"),
      cell: (id) =>
        num(storageGb(ACADEMY_PLANS[id].storageBytes), (c) =>
          t("console.plans.r171.value.storage", { count: c }),
        ),
    },
    {
      key: "fee",
      label: t("console.plans.r171.row.fee"),
      cell: (id) =>
        t("console.plans.r171.value.fee", { percent: feePercent(ACADEMY_PLANS[id].payFeeBps) }),
    },
    ...(["academyBranding", "customDomains"] as const).map((f) => ({
      key: f,
      label:
        f === "customDomains"
          ? t("console.plans.r171.feature.customDomains")
          : t("console.plans.r171.feature.academyBranding"),
      cell: (id: AcademyPlanId) =>
        featureCell(
          (ACADEMY_PLANS[id].features as readonly string[]).includes(f),
          t("console.plans.r171.included"),
          t("console.plans.r171.notIncluded"),
        ),
    })),
  ];
  const priceRow = {
    key: "price",
    label: t("console.plans.r171.row.price"),
    cell: (id: AcademyPlanId) => {
      const c = columns.find((x) => x.id === id)!;
      return (
        <>
          <span className="block">
            {c.contactSales
              ? t("console.plans.r171.enterprisePrice")
              : (c.price ?? t("console.plans.r171.noPrice"))}
          </span>
          {c.priceNote ? <span className="block text-muted">{c.priceNote}</span> : null}
        </>
      );
    },
  };
  const actionRow = {
    key: "action",
    label: "",
    cell: (id: AcademyPlanId) => {
      const c = columns.find((x) => x.id === id)!;
      return c.contactSales ? (
        salesAction
      ) : (
        <Button
          aria-label={
            c.current
              ? t("console.plans.r171.current")
              : t("console.plan.page.select", { plan: ACADEMY_PLANS[c.id].name })
          }
          isDisabled={c.current || busy || c.price === null}
          size="sm"
          variant={c.id === MOST_POPULAR_PLAN && !c.current ? "primary" : "secondary"}
          onPress={() => onChoose(c.id)}
        >
          {c.current
            ? t("console.plans.r171.current")
            : t("console.plan.page.select", { plan: ACADEMY_PLANS[c.id].name })}
        </Button>
      );
    },
  };
  type Row = (typeof rows)[number];
  const tableColumns: SummaryColumn<Row>[] = [
    {
      id: "capacity",
      header: <span className="sr-only">{t("console.plans.r171.capacity")}</span>,
      cell: (r) => <span className="text-muted">{r.label}</span>,
    },
    ...columns.map((c): SummaryColumn<Row> => ({
      id: c.id,
      header: (
        <span className="flex flex-wrap items-center gap-1.5 font-semibold">
          {ACADEMY_PLANS[c.id].name}
          {c.current ? (
            <Chip color="accent" size="sm" variant="soft">
              {t("console.plans.r171.current")}
            </Chip>
          ) : c.id === MOST_POPULAR_PLAN ? (
            <Chip size="sm" variant="soft">
              {t("console.plan.page.mostPopular")}
            </Chip>
          ) : null}
        </span>
      ),
      cell: (r) => r.cell(c.id),
    })),
  ];
  return (
    <div data-testid="plan-compare">
      <SummaryTable
        caption={t("console.plans.r171.caption")}
        columns={tableColumns}
        getRowId={(r) => r.key}
        minWidth={544}
        rows={[priceRow, ...rows, actionRow]}
      />
    </div>
  );
}

function featureCell(included: boolean, yes: string, no: string): ReactNode {
  return createElement(FeatureCell, { included, yes, no });
}

function FeatureCell({ included, yes, no }: { included: boolean; yes: string; no: string }) {
  return included ? (
    <span className="inline-flex items-center gap-1">
      <Check aria-hidden className="size-4 text-success-soft-foreground" />
      {yes}
    </span>
  ) : (
    <span className="inline-flex items-center gap-1 text-muted">
      <Xmark aria-hidden className="size-4" />
      {no}
    </span>
  );
}
