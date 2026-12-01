import type { BoostSummary } from "@academorix/api";
import {
  useCancelBoost,
  useEndBoost,
  usePauseBoost,
  useResumeBoost,
  useSubmitBoost,
  type useBoosts,
} from "@academorix/api/react";
import { formatMoney } from "@academorix/domain";
import { useMemo, useState } from "react";

import { Notice, ResourceKpis, type KpiSpec } from "@/components/platform";
import { notify } from "@/components/platform/notify";
import { useT } from "@/components/i18n/i18n";

import { ResourceTable, useResource, type ResourceColumn, type RowAction } from "../../crud";
import { formatDate, formatNumber } from "../../format";
import { ErrorNote } from "../../ui";
import { boostRowActions, boostTotals } from "./ads-model";
import { BoostDetailDrawer } from "./boost-detail";
import { BoostStatusChip } from "./status-chip";

/*
 * Ads → Boosts (board BoostFlowP2, the list with its figures): every boost with its status word,
 * its dates and Meta's figures exactly as Meta reports them. Pause, resume, end, send and cancel
 * follow the boost's life and the server's `canManage`; approving opens the boost (the server's
 * `canApprove` for that boost decides). End and cancel ask first; pause and resume don't (each
 * undoes the other).
 */

type Translate = ReturnType<typeof useT>;

function promoteLine(t: Translate, b: BoostSummary): string {
  const what = b.promote ? t(`marketing.ads.promote.${b.promote}`) : t("marketing.ads.row.boost");
  return b.onMeta
    ? t("marketing.ads.row.onMeta", { what })
    : t("marketing.ads.row.ownOnly", { what });
}

export function BoostsTab({ query }: { query: ReturnType<typeof useBoosts> }) {
  const t = useT();
  const pause = usePauseBoost();
  const resume = useResumeBoost();
  const end = useEndBoost();
  const submit = useSubmitBoost();
  const cancel = useCancelBoost();
  const [openId, setOpenId] = useState<BoostSummary["id"] | null>(null);
  const items = query.data?.items;
  const canManage = query.data?.canManage ?? false;
  const resource = useResource({
    noun: t("marketing.ads.noun"),
    plural: t("marketing.ads.plural"),
    module: "M10",
    list: { ...query, data: items },
  });
  const totals = useMemo(() => boostTotals(items ?? []), [items]);
  const kpis: readonly KpiSpec<BoostSummary>[] = useMemo(
    () => [
      {
        id: "reach",
        label: t("marketing.ads.kpi.reach"),
        value: (rows) => boostTotals(rows).reach,
      },
      {
        id: "clicks",
        label: t("marketing.ads.kpi.clicks"),
        value: (rows) => boostTotals(rows).clicks,
      },
      {
        id: "signUps",
        label: t("marketing.ads.kpi.signUps"),
        value: (rows) => boostTotals(rows).signUps,
      },
      {
        id: "spent",
        label: t("marketing.ads.kpi.spent"),
        money: (rows) =>
          rows.flatMap((r) =>
            r.results ? [{ amountMinor: r.results.spendMinor, currency: r.results.currency }] : [],
          ),
      },
    ],
    [t],
  );

  const run = async (
    write: (input: { boostId: BoostSummary["id"]; version: number }) => Promise<unknown>,
    b: BoostSummary,
    done: string,
  ) => {
    try {
      await write({ boostId: b.id, version: b.version });
      notify.success(done);
    } catch (e) {
      notify.apiError(e);
    }
  };

  const columns: readonly ResourceColumn<BoostSummary>[] = [
    {
      id: "boost",
      header: t("marketing.ads.col.boost"),
      isPrimary: true,
      sortable: true,
      value: (b) => b.name,
      cell: (b) => (
        <span className="flex min-w-0 flex-col">
          <span className="truncate font-semibold" dir="auto">
            {b.name}
          </span>
          <span className="type-caption text-muted">{promoteLine(t, b)}</span>
        </span>
      ),
    },
    {
      id: "status",
      header: t("marketing.ads.col.status"),
      card: "status",
      sortable: true,
      value: (b) => t(`marketing.ads.status.${b.shownStatus}`),
      cell: (b) => <BoostStatusChip status={b.shownStatus} />,
    },
    {
      id: "dates",
      header: t("marketing.ads.col.dates"),
      card: "field",
      sortable: true,
      value: (b) => b.startsAt,
      cell: (b) => (
        <span className="whitespace-nowrap">
          {t("marketing.ads.dates", { start: formatDate(b.startsAt), end: formatDate(b.endsAt) })}
        </span>
      ),
    },
    {
      id: "reach",
      header: t("marketing.ads.col.reach"),
      align: "end",
      card: "field",
      sortable: true,
      value: (b) => b.results?.reach ?? -1,
      cell: (b) =>
        b.results ? (
          <span className="tabular-nums">{formatNumber(b.results.reach)}</span>
        ) : (
          <span className="text-muted">{t("marketing.ads.figures.none")}</span>
        ),
    },
    {
      id: "clicks",
      header: t("marketing.ads.col.clicks"),
      align: "end",
      card: "field",
      sortable: true,
      value: (b) => b.results?.clicks ?? -1,
      cell: (b) =>
        b.results ? <span className="tabular-nums">{formatNumber(b.results.clicks)}</span> : null,
    },
    {
      id: "signUps",
      header: t("marketing.ads.col.signUps"),
      align: "end",
      card: "field",
      sortable: true,
      value: (b) => b.results?.signUps ?? -1,
      cell: (b) =>
        b.results && b.results.signUps !== null ? (
          <span className="tabular-nums">{formatNumber(b.results.signUps)}</span>
        ) : null,
    },
    {
      id: "spent",
      header: t("marketing.ads.col.spent"),
      align: "end",
      card: "field",
      sortable: true,
      value: (b) => b.results?.spendMinor ?? -1,
      cell: (b) =>
        b.results ? (
          <span className="tabular-nums">
            {formatMoney({ amountMinor: b.results.spendMinor, currency: b.results.currency })}
          </span>
        ) : (
          <span className="text-muted">{t("marketing.ads.spent.nothing")}</span>
        ),
    },
  ];

  const rowActions: readonly RowAction<BoostSummary>[] = [
    {
      id: "open",
      label: t("marketing.ads.action.open"),
      onAction: (b) => setOpenId(b.id),
    },
    {
      id: "submit",
      label: t("marketing.ads.action.submit"),
      isAvailable: (b) => boostRowActions(b.state, canManage).submit,
      onAction: (b) => run(submit.mutateAsync, b, t("marketing.ads.done.submit")),
    },
    {
      id: "pause",
      label: t("marketing.ads.action.pause"),
      isAvailable: (b) => boostRowActions(b.state, canManage).pause,
      onAction: (b) => run(pause.mutateAsync, b, t("marketing.ads.done.pause")),
    },
    {
      id: "resume",
      label: t("marketing.ads.action.resume"),
      isAvailable: (b) => boostRowActions(b.state, canManage).resume,
      onAction: (b) => run(resume.mutateAsync, b, t("marketing.ads.done.resume")),
    },
    {
      id: "end",
      label: t("marketing.ads.action.end"),
      tone: "danger",
      isAvailable: (b) => boostRowActions(b.state, canManage).end,
      confirm: (b) => ({
        title: t("marketing.ads.end.title", { name: b.name }),
        body: t("marketing.ads.end.body"),
        confirmLabel: t("marketing.ads.end.confirm"),
        tone: "danger",
      }),
      onAction: (b) => run(end.mutateAsync, b, t("marketing.ads.done.end")),
    },
    {
      id: "cancel",
      label: t("marketing.ads.action.cancel"),
      tone: "danger",
      isAvailable: (b) => boostRowActions(b.state, canManage).cancel,
      confirm: (b) => ({
        title: t("marketing.ads.cancel.title", { name: b.name }),
        body: t("marketing.ads.cancel.body"),
        confirmLabel: t("marketing.ads.cancel.confirm"),
        tone: "danger",
      }),
      onAction: (b) => run(cancel.mutateAsync, b, t("marketing.ads.done.cancel")),
    },
  ];

  if (query.isError) return <ErrorNote error={query.error} onRetry={() => void query.refetch()} />;

  return (
    <div className="space-y-4">
      {query.data && !query.data.available ? (
        <Notice kind="info" title={t("marketing.ads.off.title")}>
          {t("marketing.ads.off.body")}
        </Notice>
      ) : null}
      {totals.any ? (
        <div className="space-y-2">
          <ResourceKpis items={kpis} label={t("marketing.ads.kpi.label")} rows={items ?? null} />
          <p className="type-caption text-muted">{t("marketing.ads.totalsNote")}</p>
        </div>
      ) : null}
      <ResourceTable
        ariaLabel={t("marketing.ads.tabs.boosts")}
        columns={columns}
        csvFilename="marketing-boosts"
        empty={{
          title: t("marketing.ads.empty"),
          description: t("marketing.ads.emptyHint"),
          pictogram: "report",
        }}
        getRowId={(b) => b.id}
        initialSort={{ column: "dates", direction: "descending" }}
        resource={resource}
        rowActions={rowActions}
        onView={(b) => setOpenId(b.id)}
      />
      <BoostDetailDrawer boostId={openId} onClose={() => setOpenId(null)} />
    </div>
  );
}
