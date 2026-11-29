import {
  ResourceKpis,
  useActionRunner,
  useDeclareActions,
  type ActionDef,
} from "@/components/platform";
import { useLinkedRecord } from "@/components/platform/records/use-linked-record";
import { useApi, useDecideApprovals, frontDeskKeys } from "@academorix/api/react";
import {
  APPROVAL_KIND_ORDER,
  APPROVAL_KINDS,
  formatMoney,
  type Approval,
} from "@academorix/domain";
import { CircleCheck, CircleXmark, TriangleExclamation } from "@gravity-ui/icons";
import { Chip, Tooltip } from "@heroui/react";
import { useQuery } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { useNavigate } from "react-router";

import { NoAccess, NotePrompt, runBulk } from "../commerce/kit";
import { ResourcePageHeader, ResourceTable, useResource, type ResourceColumn } from "../crud";
import { ALL } from "../filters";
import { useT } from "@/components/i18n/i18n";
import { ApprovalKindChip, useDeskCan } from "./kit";

/*
 * /front-desk/approvals — ONE inbox over every module's pending decisions: refunds over the
 * threshold (M6), transfers and document verification (M2), playing-up overrides (M2),
 * discount requests (M7), staff leave (M8). The inbox never owns a record: each row links
 * to its module, and Approve / Decline run that module's own write under that module's own
 * permission — a row your role can't decide shows why ("Finance, owners and admins
 * approve refunds") and bulk actions skip it with the reason.
 */

const age = (iso: string, t: ReturnType<typeof useT>) => {
  const h = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 3_600_000));
  return h < 24
    ? t("console.rest.approvals.ageHours", { n: h })
    : t("console.rest.approvals.ageDays", { n: Math.round(h / 24) });
};

function DecisionCell({ a }: { a: Approval }) {
  const t = useT();
  if (a.can.decide)
    return (
      <Chip color="accent" size="sm" variant="soft">
        <Chip.Label>{t("console.rest.approvals.youCanDecide")}</Chip.Label>
      </Chip>
    );
  return (
    <Tooltip delay={150}>
      <Tooltip.Trigger
        aria-label={t("console.rest.approvals.cantDecide", {
          reason: a.can.blocker ?? t("console.rest.approvals.notAllowed"),
        })}
        className="inline-flex rounded-control focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus"
      >
        <Chip size="sm" variant="soft">
          <TriangleExclamation aria-hidden className="size-3" />
          <Chip.Label>{t("console.rest.approvals.someoneElse")}</Chip.Label>
        </Chip>
      </Tooltip.Trigger>
      <Tooltip.Content placement="top">
        {a.can.blocker ?? t("console.rest.approvals.youCantDecide")}
      </Tooltip.Content>
    </Tooltip>
  );
}

function PriorityCell({ a }: { a: Approval }) {
  const t = useT();
  return (
    <span className="flex flex-wrap gap-1">
      {a.priority === "high" ? (
        <Chip color="warning" size="sm" variant="soft">
          <TriangleExclamation aria-hidden className="size-3" />
          <Chip.Label>{t("console.rest.approvals.high")}</Chip.Label>
        </Chip>
      ) : null}
      {a.overdue ? (
        <Chip color="danger" size="sm" variant="soft">
          <Chip.Label>{t("console.rest.approvals.overdue")}</Chip.Label>
        </Chip>
      ) : null}
      {a.priority !== "high" && !a.overdue ? <span className="text-muted">—</span> : null}
    </span>
  );
}

const columnsOf = (t: ReturnType<typeof useT>): readonly ResourceColumn<Approval>[] => [
  {
    id: "title",
    header: t("console.rest.approvals.col.request"),
    isPrimary: true,
    value: (a) => a.title,
    cell: (a) => (
      <span>
        <span className="font-medium">{a.title}</span>
        <span className="type-small block text-muted">{a.summary}</span>
      </span>
    ),
  },
  {
    id: "kind",
    header: t("console.rest.approvals.col.type"),
    sortable: true,
    card: "subtitle",
    value: (a) => APPROVAL_KINDS[a.kind].label,
    cell: (a) => <ApprovalKindChip kind={a.kind} />,
  },
  {
    id: "priority",
    header: t("console.rest.approvals.col.priority"),
    sortable: true,
    card: "status",
    value: (a) => (a.priority === "high" ? 0 : 1) + (a.overdue ? 0 : 0.5),
    cell: (a) => <PriorityCell a={a} />,
  },
  {
    id: "amount",
    header: t("console.rest.approvals.col.amount"),
    align: "end",
    value: (a) => a.amount?.amountMinor ?? null,
    cell: (a) => <span className="type-data">{a.amount ? formatMoney(a.amount) : "—"}</span>,
  },
  {
    id: "requestedBy",
    header: t("console.rest.approvals.col.requestedBy"),
    card: "field",
    value: (a) => a.requestedByName,
  },
  {
    id: "waiting",
    header: t("console.rest.approvals.col.waiting"),
    sortable: true,
    value: (a) => a.requestedAt,
    cell: (a) => <span className="type-data">{age(a.requestedAt, t)}</span>,
  },
  {
    id: "decision",
    header: t("console.rest.approvals.col.decision"),
    value: (a) => a.can.blocker ?? "",
    cell: (a) => <DecisionCell a={a} />,
  },
];

const approvalId = (a: Approval) => a.id;

export function ApprovalsView() {
  const t = useT();
  const COLUMNS = useMemo(() => columnsOf(t), [t]);
  const navigate = useNavigate();
  const api = useApi();
  const allowed = useDeskCan("approvals.view");
  const inbox = useQuery({
    queryKey: frontDeskKeys.approvals(),
    queryFn: () => api.approvals(),
    enabled: allowed.can,
  });
  // `?id=<approval id>` (the phone's "Open in console", spec 054 B8) shows that request only.
  const [list, linkedChip] = useLinkedRecord(
    useQuery({
      queryKey: frontDeskKeys.approvals(),
      queryFn: () => api.approvals(),
      select: (d) => d.rows,
      enabled: allowed.can,
    }),
    "id",
    approvalId,
  );
  const approvals = useResource<Approval>({
    noun: "request",
    plural: "requests",
    module: "M9",
    list,
  });
  const decide = useDecideApprovals();
  const [kind, setKind] = useState<string>(ALL);
  const [declining, setDeclining] = useState<readonly Approval[] | null>(null);

  const decidable = (rows: readonly Approval[]) => rows.filter((r) => r.can.decide);
  const approveRows = (rows: readonly Approval[]) =>
    runBulk(
      () => decide.mutateAsync({ approvalIds: rows.map((r) => r.id), approve: true }),
      "approved",
    );

  // The action system (R1-11). An approval or a decline reaches other modules and the people in
  // them (a refund pays a family, a leave request tells a coach), so both are `people`, and the
  // dialog below says what is decided. Decline collects its reason in its own form.
  const runner = useActionRunner();
  const actionDefs: ActionDef<Approval>[] = [
    {
      id: "approve",
      label: t("console.rest.approvals.approve"),
      icon: <CircleCheck aria-hidden className="size-4" />,
      needs: "many",
      cost: "people",
      audience: (rows) => decidable(rows).length,
      confirm: (rows) =>
        rows.length === 1
          ? {
              title: t("console.rest.approvals.approveOne"),
              body: `${rows[0]!.title} — ${rows[0]!.summary}`,
              confirmLabel: t("console.rest.approvals.approve"),
              tone: "default",
            }
          : {
              title: t("console.rest.approvals.approveMany", { count: decidable(rows).length }),
              body: `${t("console.rest.approvals.approveManyBody")} ${
                rows.length - decidable(rows).length
                  ? t("console.rest.approvals.skipped", {
                      count: rows.length - decidable(rows).length,
                    })
                  : ""
              }`,
              confirmLabel: t("console.rest.approvals.approve"),
              tone: "default",
            },
      run: (rows) => approveRows(rows),
    },
    {
      id: "decline",
      label: t("console.rest.approvals.decline"),
      icon: <CircleXmark aria-hidden className="size-4" />,
      needs: "many",
      cost: "people",
      tone: "danger",
      collects: true,
      audience: (rows) => decidable(rows).length,
      run: (rows) => setDeclining(rows),
    },
    {
      id: "open",
      label: t("console.rest.approvals.openRecord"),
      needs: "one",
      cost: "free",
      spots: ["row"],
      run: ([a]) => void navigate(a!.href),
    },
  ];
  useDeclareActions(t("console.actions.pageHeading"), actionDefs, runner);

  if (!allowed.can)
    return (
      <div className="space-y-6">
        <ResourcePageHeader module="M9" status="live" title={t("console.rest.approvals.title")} />
        <NoAccess what="the approvals inbox" />
      </div>
    );

  const c = inbox.data?.counts;
  const hidden = inbox.data?.hiddenKinds ?? [];

  return (
    <div className="space-y-6">
      <ResourcePageHeader
        count={c?.total}
        description={
          <>
            {t("console.rest.approvals.description")}{" "}
            {c
              ? t("console.rest.approvals.counts", {
                  count: c.total,
                  overdue: c.overdue,
                  decidable: c.decidable,
                })
              : ""}
            {hidden.length
              ? ` ${t("console.rest.approvals.hiddenKinds", {
                  kinds: hidden.map((k) => APPROVAL_KINDS[k].plural.toLowerCase()).join(", "),
                })}`
              : ""}
          </>
        }
        module="M9"
        status="live"
        title={t("console.rest.approvals.title")}
      />
      {linkedChip}
      <ResourceKpis
        items={[
          {
            id: "total",
            label: t("console.frontDesk.approvals.kpi.total"),
            value: (r) => r.length,
          },
          {
            id: "high",
            label: t("console.frontDesk.approvals.kpi.high"),
            warn: "warning",
            value: (r) => r.filter((x) => x.priority === "high").length,
          },
          {
            id: "overdue",
            label: t("console.frontDesk.approvals.kpi.overdue"),
            warn: "danger",
            value: (r) => r.filter((x) => x.overdue).length,
          },
          {
            id: "refunds",
            label: t("console.frontDesk.approvals.kpi.refunds"),
            value: (r) => r.filter((x) => x.kind === "refund").length,
          },
        ]}
        label={t("console.frontDesk.approvals.kpi.label")}
        rows={approvals.rows}
      />
      <ResourceTable
        actions={{ defs: actionDefs, runner }}
        ariaLabel={t("console.rest.approvals.title")}
        columns={COLUMNS}
        csvFilename="approvals"
        empty={{
          title: t("console.rest.approvals.emptyTitle"),
          description: t("console.rest.approvals.emptyBody"),
          pictogram: "attendance",
        }}
        filters={[
          {
            id: "kind",
            label: t("console.rest.approvals.col.type"),
            allLabel: t("console.rest.approvals.allTypes"),
            options: APPROVAL_KIND_ORDER.map((k) => ({
              id: k,
              label: `${APPROVAL_KINDS[k].plural}${c ? ` (${c.byKind[k]})` : ""}`,
            })),
            value: kind,
            onChange: setKind,
            match: (a, v) => v === ALL || a.kind === v,
          },
        ]}
        getRowId={(a) => a.id}
        resource={approvals}
        searchPlaceholder={t("console.rest.approvals.search")}
        onView={(a) => void navigate(a.href)}
      />
      {runner.host}
      <NotePrompt
        required={declining?.some((a) => a.noteRequiredToReject) ?? true}
        confirmLabel={t("console.rest.approvals.declineConfirm", { count: declining?.length ?? 1 })}
        description={t("console.rest.approvals.declineHint")}
        isOpen={declining !== null}
        label={t("console.rest.approvals.declineWhy")}
        title={t("console.rest.approvals.decline")}
        tone="danger"
        onOpenChange={(open) => !open && setDeclining(null)}
        onSubmit={(note) =>
          runBulk(
            () =>
              decide.mutateAsync({
                approvalIds: (declining ?? []).map((a) => a.id),
                approve: false,
                note,
              }),
            "declined",
          )
        }
      />
    </div>
  );
}
