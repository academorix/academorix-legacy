import type { AccessLogQuery, AdminAccessLogRow } from "@academorix/api";
import { useAdminAccessLog } from "@academorix/api/react";
import { ACCESS_RESOURCE_LABELS, type AccessResource, type Id } from "@academorix/domain";
import { useMemo, useState } from "react";

import { ResourceKpis } from "@/components/platform";
import { useT } from "@/components/i18n/i18n";

import { ResourcePageHeader, ResourceTable, useResource, type ResourceColumn } from "../crud";
import { ALL } from "../filters";
import { formatWhen, useSafetyLabels } from "./kit";
import { reasonOrNone } from "./safeguarding-model";

/*
 * Access log (/health/access-log): every staff read of a child's profile, medical card,
 * photos, documents, incident or safeguarding record. Guardians see their own child's
 * slice in the family app ("Who viewed my child's data"). Filters go to the server.
 */

type Translate = ReturnType<typeof useT>;
type Labels = ReturnType<typeof useSafetyLabels>;

const actionLabel = (t: Translate, a: AdminAccessLogRow["action"]) =>
  ({
    view: t("console.care.safety.accessLog.viewed"),
    edit: t("console.care.safety.accessLog.edited"),
    export: t("console.care.safety.accessLog.exported"),
  })[a];

const columns = (t: Translate, labels: Labels): readonly ResourceColumn<AdminAccessLogRow>[] => [
  {
    id: "at",
    header: t("console.care.safety.accessLog.time"),
    sortable: true,
    card: "subtitle",
    value: (r) => r.at,
    cell: (r) => (
      <time className="type-data type-small whitespace-nowrap" dateTime={r.at}>
        {formatWhen(r.at)}
      </time>
    ),
  },
  {
    id: "actor",
    header: t("console.care.safety.accessLog.who"),
    isPrimary: true,
    sortable: true,
    minWidth: 180,
    value: (r) => r.actorName,
    cell: (r) => (
      <span>
        <span className="block font-semibold">{r.actorName}</span>
        <span className="type-small block text-muted">
          {t.dynamic(`console.shell.role.${r.actorRole}`, r.actorRole.replace(/_/g, " "))}
        </span>
      </span>
    ),
  },
  {
    id: "athlete",
    header: t("console.care.safety.accessLog.athlete"),
    sortable: true,
    card: "field",
    value: (r) => r.athleteName,
  },
  {
    id: "resource",
    header: t("console.care.safety.accessLog.record"),
    sortable: true,
    card: "field",
    value: (r) => labels.accessResource(r.resource),
  },
  {
    id: "action",
    header: t("console.care.safety.accessLog.action"),
    card: "field",
    value: (r) => actionLabel(t, r.action),
  },
  {
    id: "reason",
    header: t("console.care.safety.accessLog.reason"),
    minWidth: 220,
    value: (r) => r.reason,
    cell: (r) =>
      reasonOrNone(r.reason) ?? (
        <span className="text-muted">{t("console.care.safety.accessLog.noReason")}</span>
      ),
  },
];

export function AccessLogView() {
  const t = useT();
  const labels = useSafetyLabels();
  const cols = useMemo(() => columns(t, labels), [t, labels]);
  const [athlete, setAthlete] = useState(ALL);
  const [actor, setActor] = useState(ALL);
  const [resourceKind, setResourceKind] = useState(ALL);

  const query = useMemo<AccessLogQuery | undefined>(() => {
    const q: AccessLogQuery = {};
    if (athlete !== ALL) q.athleteId = athlete as Id<"athlete">;
    if (actor !== ALL) q.actorUserId = actor as Id<"user">;
    if (resourceKind !== ALL) q.resource = resourceKind as AccessResource;
    return Object.keys(q).length ? q : undefined;
  }, [athlete, actor, resourceKind]);

  // The unfiltered log supplies the filter options; the filtered one fills the table.
  const all = useAdminAccessLog();
  const list = useAdminAccessLog(query);
  const log = useResource<AdminAccessLogRow>({
    noun: "entry",
    plural: "entries",
    module: "M11",
    list,
  });

  const options = useMemo(() => {
    const rows = all.data ?? [];
    const uniq = (pairs: [string, string][]) =>
      [...new Map(pairs).entries()]
        .map(([id, label]) => ({ id, label }))
        .sort((a, b) => a.label.localeCompare(b.label));
    return {
      athletes: uniq(rows.map((r) => [r.athleteId, r.athleteName])),
      actors: uniq(rows.map((r) => [r.actorUserId, r.actorName])),
    };
  }, [all.data]);

  return (
    <div className="space-y-6">
      <ResourcePageHeader
        count={list.data?.length}
        description={t("console.care.safety.accessLog.description")}
        module="M11"
        status="live"
        title={t("console.care.safety.accessLog.title")}
      />
      {/* Figures over the same (filtered) entries the table shows. */}
      <ResourceKpis
        items={[
          {
            id: "entries",
            label: t("console.care.safety.accessLog.kpi.entries"),
            value: (r) => r.length,
          },
          {
            id: "staff",
            label: t("console.care.safety.accessLog.kpi.staff"),
            value: (r) => new Set(r.map((x) => x.actorUserId)).size,
          },
          {
            id: "athletes",
            label: t("console.care.safety.accessLog.kpi.athletes"),
            value: (r) => new Set(r.map((x) => x.athleteId)).size,
          },
          {
            id: "exports",
            label: t("console.care.safety.accessLog.kpi.exports"),
            warn: "warning",
            value: (r) => r.filter((x) => x.action === "export").length,
          },
        ]}
        label={t("console.care.safety.accessLog.kpi.label")}
        rows={list.data ?? null}
      />
      <ResourceTable
        ariaLabel={t("console.care.safety.accessLog.title")}
        columns={cols}
        csvFilename="access-log"
        empty={{
          title: t("console.care.safety.accessLog.empty"),
          description: t("console.care.safety.accessLog.emptyWhy"),
        }}
        filters={[
          {
            id: "athlete",
            label: t("console.care.safety.accessLog.athlete"),
            allLabel: t("console.care.safety.accessLog.allAthletes"),
            options: options.athletes,
            value: athlete,
            onChange: setAthlete,
          },
          {
            id: "actor",
            label: t("console.care.safety.accessLog.who"),
            allLabel: t("console.care.safety.accessLog.everyone"),
            options: options.actors,
            value: actor,
            onChange: setActor,
          },
          {
            id: "resource",
            label: t("console.care.safety.accessLog.record"),
            allLabel: t("console.care.safety.accessLog.allRecords"),
            options: (Object.keys(ACCESS_RESOURCE_LABELS) as AccessResource[]).map((id) => ({
              id,
              label: labels.accessResource(id),
            })),
            value: resourceKind,
            onChange: setResourceKind,
          },
        ]}
        getRowId={(r) => r.id}
        initialSort={{ column: "at", direction: "descending" }}
        resource={log}
        searchPlaceholder={t("console.care.safety.accessLog.searchPlaceholder")}
      />
    </div>
  );
}
