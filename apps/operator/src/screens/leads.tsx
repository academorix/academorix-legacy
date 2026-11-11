import type { OperatorLead } from "@academorix/api";
import { useOperatorLeads } from "@academorix/api/react";
import { DataGrid, type DataGridColumn } from "@heroui-pro/react/data-grid";
import { KPI } from "@heroui-pro/react/kpi";
import { useState } from "react";
import { Link } from "react-router";

import { matchesAcademy } from "@/lib/filter";
import { useI18n } from "@/lib/i18n";
import { Empty, LoadError, Loading, PageHeader, RefreshAction, SearchBox, Toolbar } from "@/ui";

const STAGES = ["setup", "exploring", "activated", "lapsed"] as const;

/*
 * Leads (feedback #62): academies that signed up and are not paying yet, by stage — sign-up not
 * finished, trial without athletes, trial in use, trial ended. Demo requests from the website go
 * to the team inbox (they are not stored here). Counts and academy names only.
 */
export function LeadsScreen() {
  const { t, format } = useI18n();
  const q = useOperatorLeads();
  const [search, setSearch] = useState("");
  if (q.isPending) return <Loading />;
  if (q.isError) return <LoadError onRetry={() => void q.refetch()} />;
  const leads = q.data;
  const shown = leads.filter((l) => matchesAcademy(search, l));
  const count = (n: number | null) => (n === null ? "—" : format.number(n));

  const columns: DataGridColumn<OperatorLead>[] = [
    {
      id: "name",
      header: t("ops.tenants.col.name"),
      isRowHeader: true,
      cell: (l) => (
        <Link className="font-medium text-link hover:underline" to={`/tenants/${l.tenantId}`}>
          {l.name}
        </Link>
      ),
    },
    { id: "stage", header: t("ops.leads.col.stage"), cell: (l) => t(`ops.leads.stage.${l.stage}`) },
    { id: "created", header: t("ops.tenants.col.created"), cell: (l) => format.date(l.createdAt) },
    {
      id: "trialEnds",
      header: t("ops.subs.col.trialEnds"),
      cell: (l) => (l.trialEndsAt ? format.date(l.trialEndsAt) : "—"),
    },
    { id: "country", header: t("ops.tenants.col.country"), cell: (l) => l.country ?? "—" },
    {
      id: "athletes",
      header: t("ops.tenants.col.athletes"),
      align: "end",
      cellClassName: "tabular-nums",
      cell: (l) => count(l.athletes),
    },
    {
      id: "staff",
      header: t("ops.tenants.col.staffLogins"),
      align: "end",
      cellClassName: "tabular-nums",
      cell: (l) => count(l.staffLogins),
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        actions={<RefreshAction isPending={q.isFetching} onRefresh={() => void q.refetch()} />}
        description={t("ops.leads.note")}
        title={t("ops.leads.title")}
      />
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        {STAGES.map((s) => (
          <KPI key={s} className="min-w-0 bg-surface">
            <KPI.Header>
              <KPI.Title className="truncate">{t(`ops.leads.stage.${s}`)}</KPI.Title>
            </KPI.Header>
            <KPI.Content className="grid-cols-1">
              <span className="text-2xl leading-tight tabular-nums">
                {format.number(leads.filter((l) => l.stage === s).length)}
              </span>
            </KPI.Content>
          </KPI>
        ))}
      </div>
      <Toolbar>
        <SearchBox label={t("ops.tenants.search")} value={search} onChange={setSearch} />
      </Toolbar>
      {shown.length === 0 ? (
        <Empty>{t("ops.leads.empty")}</Empty>
      ) : (
        <DataGrid<OperatorLead>
          aria-label={t("ops.leads.title")}
          columns={columns}
          contentClassName="min-w-[820px]"
          data={shown}
          getRowId={(l) => l.tenantId}
          scrollContainerClassName="overflow-auto"
          variant="secondary"
        />
      )}
    </div>
  );
}
