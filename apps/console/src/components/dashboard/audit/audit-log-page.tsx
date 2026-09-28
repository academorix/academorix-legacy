import type { AuditEventView, AuditLogFilter } from "@academorix/api";
import { useAuditLogPages, useVerifyAuditChain } from "@academorix/api/react";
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

import { ResourceTable, useResource, type ResourceColumn } from "../crud";
import { ALL } from "../filters";
import { ErrorNote } from "../ui";
import { AuditEventDrawer } from "./event-drawer";
import {
  actionLabel,
  ChainBadge,
  changeSummary,
  formatWhen,
  RedactedChip,
  roleLabel,
  targetLabel,
} from "./kit";

/*
 * Settings → Audit log (/settings/audit). Every recorded change and sensitive read in
 * this academy, newest first. Filters (who / area / action / record type / date / scope)
 * go to the server; "Load older" follows the cursor. A row opens the event drawer with
 * the diff (masked values + reveal where the server allows) and the request trail. The
 * badge re-verifies the whole hash chain.
 */

const DATE_RANGES = [
  { id: "1", label: "Last 24 hours" },
  { id: "7", label: "Last 7 days" },
  { id: "30", label: "Last 30 days" },
  { id: "90", label: "Last 90 days" },
  { id: "365", label: "Last 12 months" },
] as const;

const COLUMNS: readonly ResourceColumn<AuditEventView>[] = [
  {
    id: "at",
    header: "When",
    sortable: true,
    card: "subtitle",
    value: (e) => e.occurredAt,
    cell: (e) => (
      <time className="type-data text-sm whitespace-nowrap" dateTime={e.occurredAt}>
        {formatWhen(e.occurredAt)}
      </time>
    ),
  },
  {
    id: "actor",
    header: "Who",
    sortable: true,
    minWidth: 170,
    card: "field",
    value: (e) => e.actor.name,
    cell: (e) => (
      <span>
        <span className="block font-semibold">{e.actor.name}</span>
        <span className="type-small block text-muted">{roleLabel(e.actor.role)}</span>
      </span>
    ),
  },
  {
    id: "action",
    header: "What",
    isPrimary: true,
    sortable: true,
    minWidth: 180,
    value: (e) => actionLabel(e),
  },
  {
    id: "target",
    header: "Record",
    sortable: true,
    minWidth: 200,
    card: "field",
    value: (e) => targetLabel(e),
  },
  {
    id: "changes",
    header: "Changes",
    minWidth: 240,
    value: (e) => changeSummary(e),
    cell: (e) => (
      <span className="flex flex-wrap items-center gap-1.5">
        <span className="type-small line-clamp-2">{changeSummary(e)}</span>
        <RedactedChip e={e} />
      </span>
    ),
  },
  {
    id: "scope",
    header: "Scope",
    defaultHidden: true,
    value: (e) => e.scopePath,
  },
];

export function AuditLogSettingsPage() {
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
      const d = new Date();
      d.setHours(0, 0, 0, 0);
      f.from = new Date(d.getTime() - (Number(range) - 1) * 86_400_000).toISOString();
    }
    return f;
  }, [actor, area, action, targetType, range, scope]);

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
    <div className="mx-auto w-full max-w-[1100px] space-y-5 px-4 py-6 sm:px-6">
      <title>Audit log · Settings · Academorix Console</title>
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="type-h2">Audit log</h1>
          <p className="type-small mt-1 max-w-[62ch] text-muted">
            Every change to people&apos;s data, money, structure, safety and settings — who, what,
            when and why — plus every read of a child&apos;s sensitive records. Personal and
            special-category values stay hidden unless your role may reveal them.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <ChainBadge chain={verify.data ?? first?.chain} />
          <Button
            isPending={verify.isPending}
            size="sm"
            variant="tertiary"
            onPress={() => verify.mutate()}
          >
            <ArrowsRotateRight aria-hidden className="size-4" />
            Verify
          </Button>
        </div>
      </header>

      {pages.isError && !first ? (
        <ErrorNote error={pages.error} onRetry={() => void pages.refetch()} />
      ) : (
        <ResourceTable
          ariaLabel="Audit log"
          columns={COLUMNS}
          csvFilename="audit-log"
          empty={{ title: "Nothing recorded yet" }}
          filters={[
            {
              id: "actor",
              label: "Who",
              allLabel: "Everyone",
              options: (first?.actors ?? []).map((a) => ({ id: a.userId, label: a.name })),
              value: actor,
              onChange: setActor,
            },
            {
              id: "area",
              label: "Area",
              allLabel: "All areas",
              options: Object.entries(AUDIT_MODULE_LABELS).map(([id, label]) => ({ id, label })),
              value: area,
              onChange: (v) => {
                setArea(v);
                setAction(ALL);
              },
            },
            {
              id: "action",
              label: "Action",
              allLabel: "All actions",
              options: actionOptions,
              value: action,
              onChange: setAction,
            },
            {
              id: "target",
              label: "Record",
              allLabel: "All records",
              options: Object.entries(AUDIT_TARGET_LABELS)
                .map(([id, label]) => ({ id, label }))
                .sort((a, b) => a.label.localeCompare(b.label)),
              value: targetType,
              onChange: setTargetType,
            },
            {
              id: "date",
              label: "Date",
              allLabel: "Any time",
              options: DATE_RANGES,
              value: range,
              onChange: setRange,
            },
            {
              id: "scope",
              label: "Scope",
              allLabel: "Whole academy",
              options: (first?.scopes ?? []).map((s) => ({ id: s.path, label: s.label })),
              value: scope,
              onChange: setScope,
            },
          ]}
          getRowId={(e) => e.id}
          initialSort={{ column: "at", direction: "descending" }}
          pageSize={25}
          resource={log}
          searchPlaceholder="Name, record or action"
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
            Load older events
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
