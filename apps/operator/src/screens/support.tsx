import type { OperatorGrant } from "@academorix/api";
import { useOperatorGrants } from "@academorix/api/react";
import { DataGrid, type DataGridColumn } from "@heroui-pro/react/data-grid";
import { useState } from "react";
import { Link } from "react-router";

import { matchesText } from "@/lib/filter";
import { useI18n } from "@/lib/i18n";
import { Empty, LoadError, Loading, PageHeader, RefreshAction, SearchBox, Toolbar } from "@/ui";

/*
 * Support access (spec 046, row 20.19 "support & audit"): every active grant a member or academy
 * gave operators, soonest expiry first. Read-only here: entering a grant and its activity trail
 * stay in the console's operator view, where every request is recorded and audited.
 */
export function SupportScreen() {
  const { t, format } = useI18n();
  const q = useOperatorGrants();
  const [search, setSearch] = useState("");
  const shown = (q.data ?? []).filter((g) =>
    matchesText(search, g.tenantName, g.impersonatedName, g.grantorName, g.reason),
  );

  const columns: DataGridColumn<OperatorGrant>[] = [
    {
      id: "academy",
      header: t("ops.tenants.col.name"),
      isRowHeader: true,
      cell: (g) =>
        g.tenantId ? (
          <Link className="font-medium text-link hover:underline" to={`/tenants/${g.tenantId}`}>
            {g.tenantName ?? g.tenantId}
          </Link>
        ) : (
          "—"
        ),
    },
    {
      id: "scope",
      header: t("ops.support.col.scope"),
      cell: (g) => t(`ops.support.scope.${g.scope}`),
    },
    { id: "member", header: t("ops.support.col.member"), cell: (g) => g.impersonatedName },
    { id: "grantor", header: t("ops.support.col.grantor"), cell: (g) => g.grantorName },
    {
      id: "reason",
      header: t("ops.support.col.reason"),
      cell: (g) => (
        <span>
          {g.reason}
          {g.special ? (
            <span className="ms-2 type-caption text-warning">{t("ops.support.special")}</span>
          ) : null}
        </span>
      ),
    },
    { id: "expires", header: t("ops.support.col.expires"), cell: (g) => format.date(g.expiresAt) },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        actions={<RefreshAction isPending={q.isFetching} onRefresh={() => void q.refetch()} />}
        description={t("ops.support.note")}
        title={t("ops.support.title")}
      />
      <Toolbar>
        <SearchBox label={t("ops.support.search")} value={search} onChange={setSearch} />
      </Toolbar>
      {q.isPending ? (
        <Loading />
      ) : q.isError ? (
        <LoadError onRetry={() => void q.refetch()} />
      ) : shown.length === 0 ? (
        <Empty>{t("ops.support.empty")}</Empty>
      ) : (
        <DataGrid<OperatorGrant>
          aria-label={t("ops.support.title")}
          columns={columns}
          contentClassName="min-w-[820px]"
          data={shown}
          getRowId={(g) => g.id}
          scrollContainerClassName="overflow-auto"
          variant="secondary"
        />
      )}
    </div>
  );
}
