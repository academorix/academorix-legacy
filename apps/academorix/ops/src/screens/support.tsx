import type { OperatorGrant } from "@academorix/api";
import { useOperatorGrants } from "@academorix/api/react";
import { type DataGridColumn } from "@heroui-pro/react/data-grid";
import { useState } from "react";
import { Link } from "react-router";

import { ListScreen } from "@/components/list-screen/list-screen";
import { OpsGrid } from "@/components/ops-grid/ops-grid";
import { matchesText } from "@/functions/filter.function";
import { useI18n } from "@/components/i18n/i18n";

type I18n = ReturnType<typeof useI18n>;

/** The grid's columns. A module-level function, not a component's local: its cells are not components defined during render. */
function grantColumns({ t, format }: Pick<I18n, "t" | "format">): DataGridColumn<OperatorGrant>[] {
  return [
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
}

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

  const columns = grantColumns({ t, format });

  return (
    <ListScreen
      description={t("ops.support.note")}
      emptyText={t("ops.support.empty")}
      isEmpty={shown.length === 0}
      query={q}
      search={{ label: t("ops.support.search"), value: search, onChange: setSearch }}
      title={t("ops.support.title")}
    >
      <OpsGrid<OperatorGrant>
        aria-label={t("ops.support.title")}
        columns={columns}
        contentClassName="min-w-[820px]"
        data={shown}
        getRowId={(g) => g.id}
      />
    </ListScreen>
  );
}
