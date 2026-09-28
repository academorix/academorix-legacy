import type { AccessLogQuery, AdminAccessLogRow } from "@academorix/api";
import { useAdminAccessLog } from "@academorix/api/react";
import { ACCESS_RESOURCE_LABELS, type AccessResource, type Id } from "@academorix/domain";
import { useMemo, useState } from "react";

import { ResourcePageHeader, ResourceTable, useResource, type ResourceColumn } from "../crud";
import { ALL } from "../filters";
import { ROLE_LABEL } from "../workspace/labels";
import { formatWhen } from "./kit";

/*
 * Access log (/health/access-log): every staff read of a child's profile, medical card,
 * photos, documents, incident or safeguarding record. Guardians see their own child's
 * slice in the family app ("Who viewed my child's data"). Filters go to the server.
 */

const ACTION_LABEL: Record<AdminAccessLogRow["action"], string> = {
  view: "Viewed",
  edit: "Edited",
  export: "Exported",
};

const COLUMNS: readonly ResourceColumn<AdminAccessLogRow>[] = [
  {
    id: "at",
    header: "Time",
    sortable: true,
    card: "subtitle",
    value: (r) => r.at,
    cell: (r) => (
      <time className="type-data text-sm whitespace-nowrap" dateTime={r.at}>
        {formatWhen(r.at)}
      </time>
    ),
  },
  {
    id: "actor",
    header: "Who",
    isPrimary: true,
    sortable: true,
    minWidth: 180,
    value: (r) => r.actorName,
    cell: (r) => (
      <span>
        <span className="block font-semibold">{r.actorName}</span>
        <span className="type-small block text-muted">
          {ROLE_LABEL[r.actorRole] ?? r.actorRole.replace(/_/g, " ")}
        </span>
      </span>
    ),
  },
  {
    id: "athlete",
    header: "Athlete",
    sortable: true,
    card: "field",
    value: (r) => r.athleteName,
  },
  {
    id: "resource",
    header: "Record",
    sortable: true,
    card: "field",
    value: (r) => ACCESS_RESOURCE_LABELS[r.resource],
  },
  {
    id: "action",
    header: "Action",
    card: "field",
    value: (r) => ACTION_LABEL[r.action],
  },
  {
    id: "reason",
    header: "Reason",
    minWidth: 220,
    value: (r) => r.reason,
    cell: (r) => r.reason || <span className="text-muted">—</span>,
  },
];

export function AccessLogView() {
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
        description="Every staff read of a child's sensitive records, with the reason given. Medical cards, incidents and safeguarding records always need a reason. Guardians see their own child's entries."
        module="M11"
        status="live"
        title="Access log"
      />
      <ResourceTable
        ariaLabel="Access log"
        columns={COLUMNS}
        csvFilename="access-log"
        empty={{ title: "Nothing logged yet" }}
        filters={[
          {
            id: "athlete",
            label: "Athlete",
            allLabel: "All athletes",
            options: options.athletes,
            value: athlete,
            onChange: setAthlete,
          },
          {
            id: "actor",
            label: "Who",
            allLabel: "Everyone",
            options: options.actors,
            value: actor,
            onChange: setActor,
          },
          {
            id: "resource",
            label: "Record",
            allLabel: "All records",
            options: Object.entries(ACCESS_RESOURCE_LABELS).map(([id, label]) => ({ id, label })),
            value: resourceKind,
            onChange: setResourceKind,
          },
        ]}
        getRowId={(r) => r.id}
        initialSort={{ column: "at", direction: "descending" }}
        resource={log}
        searchPlaceholder="Name, record or reason"
      />
    </div>
  );
}
