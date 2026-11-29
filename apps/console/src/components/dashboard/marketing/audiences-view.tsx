import type { AudienceView } from "@academorix/api";
import { useAudiences } from "@academorix/api/react";
import { FileArrowUp, Plus } from "@gravity-ui/icons";
import { Button } from "@heroui/react";
import { useMemo } from "react";
import { useNavigate } from "react-router";

import { ResourceKpis, type KpiSpec } from "@/components/platform";
import { useT } from "@/components/i18n/i18n";

import { ResourceTable, useResource, type ResourceColumn } from "../crud";
import { PageHeader } from "../ui";
import { useFormatDateTime, useFormatNumber, useMayManageMarketing } from "./shared";

/*
 * /marketing/audiences — saved, named audiences (3.1). A row opens the builder drawer
 * (/marketing/audiences/:audienceId) with live counts; "New audience" opens it empty.
 */
export function AudiencesView() {
  const t = useT();
  const q = useAudiences();
  const navigate = useNavigate();
  const mayManage = useMayManageMarketing();
  const when = useFormatDateTime();
  const n = useFormatNumber();
  const audiences = useResource({
    noun: t("marketing.audience.noun"),
    plural: t("marketing.audience.plural"),
    module: "M10",
    list: { ...q, data: q.data?.items },
  });
  const columns = audienceColumns(t, n, when);
  const audienceKpis: readonly KpiSpec<AudienceView>[] = useMemo(
    () => [
      {
        id: "total",
        label: t("marketing.kpi.audiences.total"),
        value: (rows) => rows.length,
      },
      {
        id: "previewed",
        label: t("marketing.kpi.audiences.previewed"),
        value: (rows) => rows.filter((r) => r.lastCount !== null).length,
      },
      {
        id: "never",
        label: t("marketing.kpi.audiences.never"),
        value: (rows) => rows.filter((r) => r.lastCount === null).length,
        warn: "warning",
      },
      {
        id: "largest",
        label: t("marketing.kpi.audiences.largest"),
        value: (rows) => {
          const counts = rows.filter((r) => r.lastCount !== null).map((r) => r.lastCount as number);
          return counts.length > 0 ? Math.max(...counts) : 0;
        },
      },
    ],
    [t],
  );
  return (
    <div className="space-y-6">
      <PageHeader
        actions={
          mayManage ? (
            <div className="flex flex-wrap gap-2">
              <Button
                variant="secondary"
                onPress={() => void navigate("/marketing/audiences/import")}
              >
                <FileArrowUp aria-hidden className="size-4" />
                {t("marketing.import.open")}
              </Button>
              <Button onPress={() => void navigate("/marketing/audiences/new")}>
                <Plus aria-hidden className="size-4" />
                {t("marketing.audience.new")}
              </Button>
            </div>
          ) : null
        }
        description={t("marketing.audience.pageDescription")}
        title={t("marketing.audience.pageTitle")}
      />
      <ResourceKpis
        label={t("marketing.kpi.audiences.label")}
        rows={q.data?.items ?? null}
        items={audienceKpis}
      />
      <ResourceTable
        ariaLabel={t("marketing.audience.pageTitle")}
        columns={columns}
        csvFilename="marketing-audiences"
        empty={{
          title: t("marketing.audience.empty"),
          description: t("marketing.audience.emptyHint"),
          pictogram: "report",
        }}
        getRowId={(r) => r.id}
        initialSort={{ column: "name", direction: "ascending" }}
        resource={audiences}
        onView={(r) => void navigate(`/marketing/audiences/${r.id}`)}
      />
    </div>
  );
}

/** The audiences table columns. Module-level: its cells are not components defined during render. */
function audienceColumns(
  t: ReturnType<typeof useT>,
  n: ReturnType<typeof useFormatNumber>,
  when: ReturnType<typeof useFormatDateTime>,
): readonly ResourceColumn<AudienceView>[] {
  return [
    {
      id: "name",
      header: t("marketing.audience.name"),
      isPrimary: true,
      sortable: true,
      value: (r) => r.name,
      cell: (r) => <span className="font-semibold">{r.name}</span>,
    },
    {
      id: "filters",
      header: t("marketing.audience.filters"),
      card: "subtitle",
      value: (r) => r.description,
    },
    {
      id: "count",
      header: t("marketing.audience.lastCount"),
      align: "end",
      sortable: true,
      card: "field",
      value: (r) => r.lastCount ?? -1,
      cell: (r) => (r.lastCount === null ? "—" : n(r.lastCount)),
    },
    {
      id: "updated",
      header: t("marketing.common.updated"),
      align: "end",
      sortable: true,
      card: "field",
      value: (r) => r.updatedAt,
      cell: (r) => <time dateTime={r.updatedAt}>{when(r.updatedAt)}</time>,
    },
  ];
}
