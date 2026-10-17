import type { OperatorTenant } from "@academorix/api";
import { useOperatorTenants } from "@academorix/api/react";
import { ACADEMY_PLANS, isAcademyPlanId } from "@academorix/domain";
import { DataGrid, type DataGridColumn } from "@heroui-pro/react/data-grid";
import { Label, SearchField } from "@heroui/react";
import { useMemo, useState } from "react";

import { matchesAcademy } from "@/lib/filter";
import { useI18n } from "@/lib/i18n";
import { Empty, LoadError, Loading, PageHeader } from "@/ui";

/* Tenants (ADR-0015 module 1): every academy with status, plan and usage COUNTS — never a person. */
export function TenantsScreen() {
  const { t, format } = useI18n();
  const q = useOperatorTenants();
  const [search, setSearch] = useState("");
  const rows = useMemo(
    () => (q.data ?? []).filter((a) => matchesAcademy(search, a)),
    [q.data, search],
  );
  const count = (n: number | null) => (n === null ? "—" : format.number(n));

  const columns: DataGridColumn<OperatorTenant>[] = [
    { id: "name", header: t("ops.tenants.col.name"), isRowHeader: true, cell: (a) => a.name },
    { id: "slug", header: t("ops.tenants.col.slug"), cell: (a) => <span dir="ltr">{a.slug}</span> },
    { id: "status", header: t("ops.tenants.col.status"), cell: (a) => a.status },
    {
      id: "plan",
      header: t("ops.tenants.col.plan"),
      cell: (a) => (isAcademyPlanId(a.plan) ? ACADEMY_PLANS[a.plan].name : "—"),
    },
    {
      id: "planStatus",
      header: t("ops.tenants.col.planStatus"),
      cell: (a) => planStatusLabel(t, a.planStatus),
    },
    ...(["branches", "athletes", "staffLogins"] as const).map(
      (k): DataGridColumn<OperatorTenant> => ({
        id: k,
        header: t(`ops.tenants.col.${k}`),
        align: "end",
        cellClassName: "tabular-nums",
        cell: (a) => count(a.usage[k]),
      }),
    ),
  ];

  return (
    <div className="space-y-6">
      <PageHeader title={t("ops.tenants.title")}>
        <SearchField className="w-full sm:w-72" name="search" value={search} onChange={setSearch}>
          <Label className="sr-only">{t("ops.tenants.search")}</Label>
          <SearchField.Group>
            <SearchField.SearchIcon />
            <SearchField.Input placeholder={t("ops.tenants.search")} />
            <SearchField.ClearButton />
          </SearchField.Group>
        </SearchField>
      </PageHeader>
      {q.isPending ? (
        <Loading />
      ) : q.isError ? (
        <LoadError onRetry={() => void q.refetch()} />
      ) : rows.length === 0 ? (
        <Empty>{t("ops.tenants.empty")}</Empty>
      ) : (
        <DataGrid<OperatorTenant>
          aria-label={t("ops.tenants.title")}
          columns={columns}
          contentClassName="min-w-[880px]"
          data={rows}
          getRowId={(a) => a.id}
          scrollContainerClassName="overflow-auto"
          variant="secondary"
        />
      )}
    </div>
  );
}

export function planStatusLabel(t: ReturnType<typeof useI18n>["t"], status: string | null): string {
  if (status === "trialing") return t("ops.planStatus.trialing");
  if (status === "active") return t("ops.planStatus.active");
  if (status === "read_only") return t("ops.planStatus.readOnly");
  return status ?? "—";
}
