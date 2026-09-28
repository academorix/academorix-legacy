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
import { useState } from "react";
import { useNavigate } from "react-router";

import { NoAccess, NotePrompt, runBulk } from "../commerce/kit";
import {
  ResourcePageHeader,
  ResourceTable,
  useResource,
  type BulkAction,
  type ResourceColumn,
  type RowAction,
} from "../crud";
import { ALL } from "../filters";
import { plural } from "../labels";
import { ApprovalKindChip, useDeskCan } from "./kit";

/*
 * /front-desk/approvals — ONE inbox over every module's pending decisions: refunds over the
 * threshold (M6), transfers and document verification (M2), playing-up overrides (M2),
 * discount requests (M7), staff leave (M8). The inbox never owns a record: each row links
 * to its module, and Approve / Decline run that module's own write under that module's own
 * permission — a row your role can't decide shows why ("Finance, owners and admins
 * approve refunds") and bulk actions skip it with the reason.
 */

const age = (iso: string) => {
  const h = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 3_600_000));
  return h < 24 ? `${h}h` : `${Math.round(h / 24)}d`;
};

function DecisionCell({ a }: { a: Approval }) {
  if (a.can.decide)
    return (
      <Chip color="accent" size="sm" variant="soft">
        <Chip.Label>You can decide</Chip.Label>
      </Chip>
    );
  return (
    <Tooltip delay={150}>
      <Tooltip.Trigger
        aria-label={`Can't decide — ${a.can.blocker ?? "not allowed"}`}
        className="inline-flex rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus"
      >
        <Chip size="sm" variant="soft">
          <TriangleExclamation aria-hidden className="size-3" />
          <Chip.Label>Someone else</Chip.Label>
        </Chip>
      </Tooltip.Trigger>
      <Tooltip.Content placement="top">{a.can.blocker ?? "You can't decide this."}</Tooltip.Content>
    </Tooltip>
  );
}

const COLUMNS: readonly ResourceColumn<Approval>[] = [
  {
    id: "title",
    header: "Request",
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
    header: "Type",
    sortable: true,
    card: "subtitle",
    value: (a) => APPROVAL_KINDS[a.kind].label,
    cell: (a) => <ApprovalKindChip kind={a.kind} />,
  },
  {
    id: "priority",
    header: "Priority",
    sortable: true,
    card: "status",
    value: (a) => (a.priority === "high" ? 0 : 1) + (a.overdue ? 0 : 0.5),
    cell: (a) => (
      <span className="flex flex-wrap gap-1">
        {a.priority === "high" ? (
          <Chip color="warning" size="sm" variant="soft">
            <TriangleExclamation aria-hidden className="size-3" />
            <Chip.Label>High</Chip.Label>
          </Chip>
        ) : null}
        {a.overdue ? (
          <Chip color="danger" size="sm" variant="soft">
            <Chip.Label>Overdue</Chip.Label>
          </Chip>
        ) : null}
        {a.priority !== "high" && !a.overdue ? <span className="text-muted">—</span> : null}
      </span>
    ),
  },
  {
    id: "amount",
    header: "Amount",
    align: "end",
    value: (a) => a.amount?.amountMinor ?? null,
    cell: (a) => <span className="type-data">{a.amount ? formatMoney(a.amount) : "—"}</span>,
  },
  { id: "requestedBy", header: "Requested by", card: "field", value: (a) => a.requestedByName },
  {
    id: "waiting",
    header: "Waiting",
    sortable: true,
    value: (a) => a.requestedAt,
    cell: (a) => <span className="type-data">{age(a.requestedAt)}</span>,
  },
  {
    id: "decision",
    header: "Decision",
    value: (a) => a.can.blocker ?? "",
    cell: (a) => <DecisionCell a={a} />,
  },
];

export function ApprovalsView() {
  const navigate = useNavigate();
  const api = useApi();
  const allowed = useDeskCan("approvals.view");
  const inbox = useQuery({
    queryKey: frontDeskKeys.approvals(),
    queryFn: () => api.approvals(),
    enabled: allowed.can,
  });
  const list = useQuery({
    queryKey: frontDeskKeys.approvals(),
    queryFn: () => api.approvals(),
    select: (d) => d.rows,
    enabled: allowed.can,
  });
  const approvals = useResource<Approval>({
    noun: "request",
    plural: "requests",
    module: "M9",
    list,
  });
  const decide = useDecideApprovals();
  const [kind, setKind] = useState<string>(ALL);
  const [declining, setDeclining] = useState<readonly Approval[] | null>(null);

  if (!allowed.can)
    return (
      <div className="space-y-6">
        <ResourcePageHeader module="M9" status="live" title="Approvals" />
        <NoAccess what="the approvals inbox" />
      </div>
    );

  const decidable = (rows: readonly Approval[]) => rows.filter((r) => r.can.decide);
  const approveRows = (rows: readonly Approval[]) =>
    runBulk(
      () => decide.mutateAsync({ approvalIds: rows.map((r) => r.id), approve: true }),
      "approved",
    );

  const bulkActions: BulkAction<Approval>[] = [
    {
      id: "approve",
      label: "Approve",
      icon: <CircleCheck aria-hidden className="size-4" />,
      onAction: (rows) => approveRows(rows),
      confirm: (rows) => ({
        title: `Approve ${plural(decidable(rows).length, "request")}?`,
        body: `Each is carried out by its own module. ${
          rows.length - decidable(rows).length
            ? `${plural(rows.length - decidable(rows).length, "request")} your role can't decide will be skipped with the reason.`
            : ""
        }`,
        confirmLabel: "Approve",
        tone: "default",
      }),
    },
    {
      id: "decline",
      label: "Decline",
      tone: "danger",
      icon: <CircleXmark aria-hidden className="size-4" />,
      onAction: (rows) => setDeclining(rows),
    },
  ];

  const rowActions: RowAction<Approval>[] = [
    {
      id: "approve",
      label: "Approve",
      onAction: (a) => approveRows([a]),
      confirm: (a) => ({
        title: "Approve this request?",
        body: `${a.title} — ${a.summary}`,
        confirmLabel: "Approve",
        tone: "default" as const,
      }),
    },
    {
      id: "decline",
      label: "Decline",
      tone: "danger" as const,
      onAction: (a) => setDeclining([a]),
    },
    { id: "open", label: "Open record", onAction: (a) => void navigate(a.href) },
  ];

  const c = inbox.data?.counts;
  const hidden = inbox.data?.hiddenKinds ?? [];

  return (
    <div className="space-y-6">
      <ResourcePageHeader
        count={c?.total}
        description={
          <>
            Everything waiting for a decision, across modules. Approve or decline here, or open the
            record in its module.{" "}
            {c
              ? `${plural(c.total, "request")} · ${c.overdue} overdue · ${c.decidable} you can decide.`
              : ""}
            {hidden.length
              ? ` Not shown for your role: ${hidden.map((k) => APPROVAL_KINDS[k].plural.toLowerCase()).join(", ")}.`
              : ""}
          </>
        }
        module="M9"
        status="live"
        title="Approvals"
      />
      <ResourceTable
        ariaLabel="Approvals"
        bulkActions={bulkActions}
        columns={COLUMNS}
        csvFilename="approvals"
        empty={{
          title: "Nothing waiting",
          description: "You're all caught up.",
          pictogram: "attendance",
        }}
        filters={[
          {
            id: "kind",
            label: "Type",
            allLabel: "All types",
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
        rowActions={rowActions}
        resource={approvals}
        searchPlaceholder="Athlete, family, requester or reason"
        onView={(a) => void navigate(a.href)}
      />
      <NotePrompt
        required={declining?.some((a) => a.noteRequiredToReject) ?? true}
        confirmLabel={`Decline ${declining && declining.length > 1 ? plural(declining.length, "request") : "request"}`}
        description="The requester (and the family, for refunds and transfers) sees this note."
        isOpen={declining !== null}
        label="Why is it declined?"
        title="Decline"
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
