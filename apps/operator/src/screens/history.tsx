import type { OperatorChange } from "@academorix/api";
import {
  useOperatorChangeHistory,
  useOperatorTenants,
  useSupportSession,
} from "@academorix/api/react";
import { DataGrid, type DataGridColumn } from "@heroui-pro/react/data-grid";
import { Chip } from "@heroui/react";
import { useEffect, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router";

import { Picker } from "@/components/picker";
import {
  academyFilterApplies,
  actorsOf,
  filtersFrom,
  HISTORY_SOURCES,
  paramsOf,
  queryOf,
  readValue,
  type HistoryFilters,
  type HistorySource,
} from "@/lib/history";
import { useI18n } from "@/lib/i18n";
import {
  Choice,
  Empty,
  LoadError,
  Loading,
  PageHeader,
  RefreshAction,
  SearchBox,
  Toolbar,
} from "@/ui";

/** The "no filter" choice of a picker (an id no academy or account can have). */
const ANY = "any";

/*
 * Change history: what was changed, by whom, why and when. One record at a time — flag overrides
 * (config's history), platform settings (masked by the server where a key is sensitive), the
 * release policy and platform status, and the operator trail (every operator action and roster
 * change; the server offers it to `roster` holders only) — filtered by key, academy and actor.
 * The filters live in the address, so a view can be linked. Read-only; the server filters.
 */
export function HistoryScreen() {
  const { t, format } = useI18n();
  const session = useSupportSession();
  // Presentation only: the trail source needs `roster` (the server refuses it otherwise).
  const allowed = useMemo(
    () =>
      HISTORY_SOURCES.filter(
        (s) => s !== "trail" || (session.data?.capabilities ?? []).includes("roster"),
      ),
    [session.data?.capabilities],
  );
  const [params, setParams] = useSearchParams();
  const filters = filtersFrom(params, allowed);
  const setFilters = (next: Partial<HistoryFilters>) =>
    setParams(paramsOf({ ...filters, ...next }), { replace: true });

  // The key is typed: wait for a pause before asking the server.
  const [keyText, setKeyText] = useState(filters.key);
  useEffect(() => setKeyText(filters.key), [filters.key]);
  useEffect(() => {
    if (keyText.trim() === filters.key) return;
    const timer = window.setTimeout(() => setFilters({ key: keyText.trim() }), 350);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- re-armed by the typed text only
  }, [keyText]);

  const q = useOperatorChangeHistory(queryOf(filters));
  const tenants = useOperatorTenants({ enabled: academyFilterApplies(filters.source) });
  const entries = useMemo(() => q.data?.entries ?? [], [q.data?.entries]);
  // The actors of this page, plus the one being filtered on (it may have no line left).
  const actors = useMemo(() => {
    const list = actorsOf(entries);
    return filters.actorId && !list.some((a) => a.id === filters.actorId)
      ? [{ id: filters.actorId, label: filters.actorId }, ...list]
      : list;
  }, [entries, filters.actorId]);

  const value = (json: string | null) => {
    const v = readValue(json);
    return v.kind === "none" ? (
      <span className="text-muted">{t("ops.history.none")}</span>
    ) : v.kind === "text" ? (
      <span className="break-all" dir="ltr">
        {v.text}
      </span>
    ) : (
      t(v.kind === "on" ? "ops.flags.on" : "ops.flags.off")
    );
  };

  const columns: DataGridColumn<OperatorChange>[] = [
    {
      id: "at",
      header: t("ops.trail.col.at"),
      isRowHeader: true,
      cell: (e) => format.dateTime(e.at),
    },
    { id: "actor", header: t("ops.history.col.actor"), cell: (e) => e.actorName || "—" },
    {
      id: "what",
      header: t("ops.history.col.what"),
      cell: (e) => (
        <div className="space-y-1">
          {e.action ? (
            <code className="block type-caption" dir="ltr">
              {e.action}
            </code>
          ) : null}
          {e.key ? (
            <code className="block type-caption text-muted" dir="ltr">
              {e.key}
            </code>
          ) : null}
          {e.layer === "user" && e.subjectUserId ? (
            <Chip size="sm" variant="soft">
              <span dir="ltr">{e.subjectUserId}</span>
            </Chip>
          ) : null}
        </div>
      ),
    },
    {
      id: "academy",
      header: t("ops.tenants.col.name"),
      cell: (e) =>
        e.tenantId ? (
          <Link className="text-link hover:underline" to={`/tenants/${e.tenantId}`}>
            {e.tenantName ?? e.tenantId}
          </Link>
        ) : (
          t("ops.trail.platform")
        ),
    },
    { id: "before", header: t("ops.history.col.before"), cell: (e) => value(e.before) },
    { id: "after", header: t("ops.history.col.after"), cell: (e) => value(e.after) },
    {
      id: "reason",
      header: t("ops.support.col.reason"),
      cell: (e) => <span dir="auto">{e.reason || "—"}</span>,
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        actions={<RefreshAction isPending={q.isFetching} onRefresh={() => void q.refetch()} />}
        description={t("ops.history.note")}
        title={t("ops.history.title")}
      />
      <Choice<HistorySource>
        label={t("ops.history.source")}
        options={allowed.map((s) => ({ id: s, label: t(`ops.history.source.${s}`) }))}
        value={filters.source}
        onChange={(source) => setFilters({ source })}
      />
      <Toolbar>
        <div className="space-y-1">
          <SearchBox label={t("ops.history.key")} value={keyText} onChange={setKeyText} />
          <p className="type-caption text-muted">{t("ops.history.keyHint")}</p>
        </div>
        {academyFilterApplies(filters.source) ? (
          <Picker
            className="w-full sm:w-64"
            label={t("ops.history.academy")}
            options={[
              { id: ANY, label: t("ops.history.anyAcademy") },
              ...(tenants.data ?? []).map((x) => ({ id: x.id, label: x.name })),
            ]}
            value={filters.tenantId || ANY}
            onChange={(id) => setFilters({ tenantId: !id || id === ANY ? "" : id })}
          />
        ) : null}
        <Picker
          className="w-full sm:w-64"
          label={t("ops.history.actor")}
          options={[{ id: ANY, label: t("ops.history.anyActor") }, ...actors]}
          value={filters.actorId || ANY}
          onChange={(id) => setFilters({ actorId: !id || id === ANY ? "" : id })}
        />
      </Toolbar>
      {q.isPending ? (
        <Loading />
      ) : q.isError ? (
        <LoadError onRetry={() => void q.refetch()} />
      ) : entries.length === 0 ? (
        <Empty>{t("ops.history.empty")}</Empty>
      ) : (
        <DataGrid<OperatorChange>
          aria-label={t("ops.history.title")}
          columns={columns}
          contentClassName="min-w-[1080px]"
          data={[...entries]}
          getRowId={(e) => `${e.source}:${e.id}`}
          scrollContainerClassName="overflow-auto"
          variant="secondary"
        />
      )}
    </div>
  );
}
