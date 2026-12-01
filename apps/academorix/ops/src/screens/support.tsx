import type { OperatorGrant } from "@academorix/api";
import { useOperatorGrants } from "@academorix/api/react";
import { type DataGridColumn } from "@heroui-pro/react/data-grid";
import { useState } from "react";
import { Link, useSearchParams } from "react-router";

import { KpiTile, KpiTiles } from "@/components/kpi-tiles/kpi-tiles";
import { ListScreen } from "@/components/list-screen/list-screen";
import { OpsGrid } from "@/components/ops-grid/ops-grid";
import { ToneChip } from "@/components/tone-chip/tone-chip";
import { matchesText } from "@/functions/filter.function";
import { useI18n } from "@/components/i18n/i18n";
import { endsSoon, supportAccess } from "@/functions/support-view";

type I18n = ReturnType<typeof useI18n>;

/** The grid's columns. A module-level function, not a component's local: its cells are not components defined during render. */
function grantColumns({
  t,
  format,
  readAt,
}: Pick<I18n, "t" | "format"> & { readAt: number }): DataGridColumn<OperatorGrant>[] {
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
    {
      id: "expires",
      header: t("ops.support.col.expires"),
      cell: (g) => (
        <span className="flex flex-wrap items-center gap-2">
          <time dateTime={g.expiresAt} title={format.dateTime(g.expiresAt)}>
            {format.relative(g.expiresAt)}
          </time>
          {endsSoon(g, readAt) ? (
            <ToneChip label={t("ops.support.endsSoon")} tone="warning" />
          ) : null}
        </span>
      ),
    },
  ];
}

/*
 * Support access (spec 046, row 20.19 "support & audit"): every active grant a member or academy
 * gave operators, soonest expiry first. Read-only here: entering a grant and its activity trail
 * stay in the console's operator view, where every request is recorded and audited.
 *
 * An academy page's "Start support session" (ACA-2634) lands here searched on the academy's name.
 *
 * Board OpsSupport (ACA-2638 client part): the figures say how many grants are open now and when
 * the next one ends, and a grant ending within the hour says so in words. The sessions list, "Start
 * a session" from Ops, the academy preview and the log export need server reads (left on ACA-2638).
 */
export function SupportScreen() {
  const { t, format } = useI18n();
  const q = useOperatorGrants();
  // An academy page's "Start support session" opens this list on its own name (`?q=`, ACA-2634).
  const [params] = useSearchParams();
  const [search, setSearch] = useState(() => params.get("q") ?? "");
  const shown = (q.data ?? []).filter((g) =>
    matchesText(search, g.tenantName, g.impersonatedName, g.grantorName, g.reason),
  );

  // Measured against the time of the read (refreshed every 30 s), so the page stays pure.
  const readAt = q.dataUpdatedAt;
  const columns = grantColumns({ t, format, readAt });
  const figure = supportAccess(q.data ?? [], readAt);
  const special = (q.data ?? []).filter((g) => g.special).length;

  return (
    <ListScreen
      description={t("ops.support.note")}
      emptyText={t("ops.support.empty")}
      isEmpty={shown.length === 0}
      kpis={
        q.data ? (
          <KpiTiles label={t("ops.support.figures")}>
            <KpiTile
              hint={
                figure.nextEndsAt
                  ? t("ops.support.nextEnds", { when: format.relative(figure.nextEndsAt) })
                  : undefined
              }
              label={t("ops.support.openNow")}
              value={format.number(figure.open)}
            />
            <KpiTile label={t("ops.support.specialCount")} value={format.number(special)} />
          </KpiTiles>
        ) : undefined
      }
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
