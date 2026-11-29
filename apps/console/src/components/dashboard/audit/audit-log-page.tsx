import type { AuditEventView, AuditLogFilter } from "@academorix/api";
import { useAuditLogPages, useAuditSummary, useVerifyAuditChain } from "@academorix/api/react";
import {
  AUDIT_ACTIONS,
  AUDIT_MODULE_LABELS,
  AUDIT_TARGET_LABELS,
  type AuditAction,
  type AuditModule,
  type AuditTargetType,
} from "@academorix/audit";
import { ArrowsRotateRight } from "@gravity-ui/icons";
import { Button } from "@heroui/react";
import { useMemo, useState } from "react";

import { useI18n } from "@/components/i18n/i18n";

import { KpiStrip, KpiStripSkeleton } from "../analytics/kpi-strip";
import { MetricKpi } from "../analytics/metric-kpi";
import { ResourceTable, useResource, type ResourceColumn } from "../crud";
import { ALL } from "../filters";
import { SettingsPageHeader } from "../settings/settings-page-header";
import { ErrorNote } from "../ui";
import { AuditEventDrawer } from "./event-drawer";
import {
  actionLabel,
  auditRecordId,
  ChainBadge,
  changeSummary,
  formatWhen,
  RedactedChip,
  roleLabel,
  targetLabel,
} from "./kit";
import { useNow } from "@/hooks/use-now";

/*
 * Settings → Audit log (/settings/audit). Every recorded change and sensitive read in
 * this academy, newest first. Filters (who / area / action / record type / date / scope)
 * go to the server; "Load older" follows the cursor. A row opens the event drawer with
 * the diff (masked values + reveal where the server allows) and the request trail. The
 * badge re-verifies the whole hash chain.
 */

const DATE_RANGE_IDS = ["1", "7", "30", "90", "365"] as const;

type Translate = ReturnType<typeof useI18n>["t"];

const columns = (t: Translate): readonly ResourceColumn<AuditEventView>[] => [
  {
    id: "at",
    header: t("console.finance.audit.col.when"),
    sortable: true,
    minWidth: 150,
    card: "subtitle",
    value: (e) => e.occurredAt,
    cell: (e) => (
      <time className="type-data type-small whitespace-nowrap" dateTime={e.occurredAt}>
        {formatWhen(e.occurredAt)}
      </time>
    ),
  },
  {
    id: "actor",
    header: t("console.finance.audit.col.who"),
    sortable: true,
    minWidth: 170,
    card: "field",
    value: (e) => e.actor.name,
    cell: (e) => (
      <span>
        <span className="block font-semibold">{e.actor.name}</span>
        <span className="type-small block text-muted">{roleLabel(t, e.actor.role)}</span>
      </span>
    ),
  },
  {
    id: "action",
    header: t("console.finance.audit.col.what"),
    isPrimary: true,
    sortable: true,
    minWidth: 180,
    value: (e) => actionLabel(e),
  },
  {
    id: "target",
    header: t("console.finance.audit.col.record"),
    sortable: true,
    minWidth: 200,
    card: "field",
    value: (e) => targetLabel(e),
  },
  {
    id: "changes",
    header: t("console.finance.audit.col.changes"),
    minWidth: 240,
    value: (e) => changeSummary(t, e),
    cell: (e) => (
      <span className="flex flex-wrap items-center gap-1.5">
        <span className="type-small line-clamp-2" title={changeSummary(t, e)}>
          {changeSummary(t, e)}
        </span>
        <RedactedChip e={e} />
      </span>
    ),
  },
  {
    id: "scope",
    header: t("console.finance.audit.col.scope"),
    defaultHidden: true,
    value: (e) => e.scopePath,
  },
];

export function AuditLogSettingsPage() {
  const openedAt = useNow();
  const { t } = useI18n();
  const COLUMNS = useMemo(() => columns(t), [t]);
  const DATE_RANGES = useMemo(
    () => DATE_RANGE_IDS.map((id) => ({ id, label: t(`console.finance.audit.range.${id}`) })),
    [t],
  );
  const [actor, setActor] = useState(ALL);
  const [area, setArea] = useState(ALL);
  const [action, setAction] = useState(ALL);
  const [targetType, setTargetType] = useState(ALL);
  const [range, setRange] = useState(ALL);
  const [scope, setScope] = useState(ALL);
  const [open, setOpen] = useState<AuditEventView | null>(null);

  const filter = useMemo<Omit<AuditLogFilter, "cursor">>(() => {
    const f: Omit<AuditLogFilter, "cursor"> = { limit: 100 };
    if (actor !== ALL) f.actorUserId = actor;
    if (area !== ALL) f.module = area as AuditModule;
    if (action !== ALL) f.action = action as AuditAction;
    if (targetType !== ALL) f.targetType = targetType as AuditTargetType;
    if (scope !== ALL) f.scopePath = scope;
    if (range !== ALL) {
      const d = new Date(openedAt);
      d.setHours(0, 0, 0, 0);
      f.from = new Date(d.getTime() - (Number(range) - 1) * 86_400_000).toISOString();
    }
    return f;
  }, [openedAt, actor, area, action, targetType, range, scope]);

  const pages = useAuditLogPages(filter);
  const verify = useVerifyAuditChain();
  const first = pages.data?.pages[0];
  const items = useMemo(() => pages.data?.pages.flatMap((p) => p.items), [pages.data]);

  const log = useResource<AuditEventView>({
    noun: "event",
    plural: "events",
    module: "M11",
    list: {
      data: items,
      isPending: pages.isPending,
      isError: pages.isError,
      error: pages.error,
      isFetching: pages.isFetching,
      refetch: () => pages.refetch(),
    },
  });

  const actionOptions = useMemo(
    () =>
      (Object.keys(AUDIT_ACTIONS) as AuditAction[])
        .filter((a) => area === ALL || AUDIT_ACTIONS[a].module === area)
        .map((a) => ({ id: a, label: AUDIT_ACTIONS[a].label })),
    [area],
  );

  return (
    <div className="mx-auto w-full max-w-[1600px] space-y-5 px-4 py-6 sm:px-6">
      <title>{t("console.finance.audit.documentTitle")}</title>
      <SettingsPageHeader
        actions={
          <div className="flex items-center gap-2">
            <ChainBadge chain={verify.data ?? first?.chain} />
            <Button
              isPending={verify.isPending}
              size="sm"
              variant="tertiary"
              onPress={() => verify.mutate()}
            >
              <ArrowsRotateRight aria-hidden className="size-4" />
              {t("console.finance.audit.verify")}
            </Button>
          </div>
        }
        description={t("console.finance.audit.intro")}
        itemId="audit"
        title={t("console.finance.audit.title")}
      />

      <AuditKpis />

      {pages.isError && !first ? (
        <ErrorNote error={pages.error} onRetry={() => void pages.refetch()} />
      ) : (
        <ResourceTable
          ariaLabel={t("console.finance.audit.title")}
          columns={COLUMNS}
          csvFilename="audit-log"
          empty={{ title: t("console.finance.audit.empty") }}
          filters={[
            {
              id: "actor",
              label: t("console.finance.audit.filter.who"),
              allLabel: t("console.finance.audit.filter.everyone"),
              options: (first?.actors ?? []).map((a) => ({ id: a.userId, label: a.name })),
              value: actor,
              onChange: setActor,
            },
            {
              id: "area",
              label: t("console.finance.audit.filter.area"),
              allLabel: t("console.finance.audit.filter.allAreas"),
              options: Object.entries(AUDIT_MODULE_LABELS).map(([id, label]) => ({ id, label })),
              value: area,
              onChange: (v) => {
                setArea(v);
                setAction(ALL);
              },
            },
            {
              id: "action",
              label: t("console.finance.audit.filter.action"),
              allLabel: t("console.finance.audit.filter.allActions"),
              options: actionOptions,
              value: action,
              onChange: setAction,
            },
            {
              id: "target",
              label: t("console.finance.audit.filter.record"),
              allLabel: t("console.finance.audit.filter.allRecords"),
              options: Object.entries(AUDIT_TARGET_LABELS)
                .map(([id, label]) => ({ id, label }))
                .sort((a, b) => a.label.localeCompare(b.label)),
              value: targetType,
              onChange: setTargetType,
            },
            {
              id: "date",
              label: t("console.finance.audit.filter.date"),
              allLabel: t("console.finance.audit.filter.anyTime"),
              options: DATE_RANGES,
              value: range,
              onChange: setRange,
            },
            {
              id: "scope",
              label: t("console.finance.audit.filter.scope"),
              allLabel: t("console.finance.audit.filter.wholeAcademy"),
              options: (first?.scopes ?? []).map((s) => ({ id: s.path, label: s.label })),
              value: scope,
              onChange: setScope,
            },
          ]}
          displayId={auditRecordId}
          getRowId={(e) => e.id}
          initialSort={{ column: "at", direction: "descending" }}
          resource={log}
          searchPlaceholder={t("console.finance.audit.search")}
          onView={setOpen}
        />
      )}

      {pages.hasNextPage ? (
        <div className="flex justify-center">
          <Button
            isPending={pages.isFetchingNextPage}
            variant="secondary"
            onPress={() => void pages.fetchNextPage()}
          >
            {t("console.finance.audit.loadOlder")}
          </Button>
        </div>
      ) : null}

      <AuditEventDrawer
        canReveal={first?.canReveal ?? { pii: false, special: false }}
        event={open}
        onOpenChange={(o) => !o && setOpen(null)}
      />
    </div>
  );
}

/** The log's KPI group (row 12.35): counted by the server, not from the loaded page. */
function AuditKpis() {
  const { t } = useI18n();
  const q = useAuditSummary();
  const label = t("console.finance.audit.kpi.label");
  if (q.isError) return null;
  if (!q.data) return <KpiStripSkeleton count={4} label={label} />;
  const s = q.data;
  return (
    <KpiStrip label={label}>
      <MetricKpi label={t("console.finance.audit.kpi.events24h")} value={s.events24h} />
      <MetricKpi label={t("console.finance.audit.kpi.events7d")} value={s.events7d} />
      <MetricKpi label={t("console.finance.audit.kpi.security7d")} value={s.security7d} />
      <MetricKpi
        detail={t("console.finance.audit.kpi.actors7d", { count: s.actors7d })}
        label={t("console.finance.audit.kpi.reads7d")}
        value={s.sensitiveReads7d}
      />
    </KpiStrip>
  );
}
