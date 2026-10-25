import type { OperatorGrant } from "@academorix/api";
import { useOperatorGrants } from "@academorix/api/react";
import { DataGrid, type DataGridColumn } from "@heroui-pro/react/data-grid";
import { Link } from "react-router";

import { useI18n } from "@/lib/i18n";
import { Empty, LoadError, Loading, PageHeader } from "@/ui";

/*
 * Support access (spec 046, row 20.19 "support & audit"): every active grant a member or academy
 * gave operators, soonest expiry first. Read-only here: entering a grant and its activity trail
 * stay in the console's operator view (linked below; owner O-13: both consoles for v1.0, grants
 * move here in v1.1), where every request is recorded and audited.
 */
/** ops.academorix.com → console.academorix.com/operator (staging.ops → staging.console). */
const consoleOperatorUrl = () =>
  `${window.location.protocol}//${window.location.host.replace(/(^|\.)ops\./, "$1console.")}/operator`;

export function SupportScreen() {
  const { t, format } = useI18n();
  const q = useOperatorGrants();
  if (q.isPending) return <Loading />;
  if (q.isError) return <LoadError onRetry={() => void q.refetch()} />;

  const columns: DataGridColumn<OperatorGrant>[] = [
    {
      id: "academy",
      header: t("ops.tenants.col.name"),
      isRowHeader: true,
      cell: (g) =>
        g.tenantId ? (
          <Link className="font-medium text-accent hover:underline" to={`/tenants/${g.tenantId}`}>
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
            <span className="ms-2 text-xs text-warning">{t("ops.support.special")}</span>
          ) : null}
        </span>
      ),
    },
    { id: "expires", header: t("ops.support.col.expires"), cell: (g) => format.date(g.expiresAt) },
  ];

  return (
    <div className="space-y-6">
      <PageHeader title={t("ops.support.title")} />
      <p className="text-xs text-muted">
        {t("ops.support.note")}{" "}
        <a className="font-medium text-accent hover:underline" href={consoleOperatorUrl()}>
          {t("ops.support.openConsole")}
        </a>
      </p>
      {q.data.length === 0 ? (
        <Empty>{t("ops.support.empty")}</Empty>
      ) : (
        <DataGrid<OperatorGrant>
          aria-label={t("ops.support.title")}
          columns={columns}
          contentClassName="min-w-[820px]"
          data={[...q.data]}
          getRowId={(g) => g.id}
          scrollContainerClassName="overflow-auto"
          variant="secondary"
        />
      )}
    </div>
  );
}
