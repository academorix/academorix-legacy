import type { DisputeView } from "@academorix/api";
import {
  useAcceptDisputes,
  useAddDisputeEvidence,
  useAdminDisputes,
  useSubmitDisputeEvidence,
} from "@academorix/api/react";
import {
  DISPUTE_REASON_LABELS,
  type DisputeId,
  type DisputeStatus,
  type EvidenceKind,
} from "@academorix/domain";
import { CircleCheck, CircleDashed, Plus } from "@gravity-ui/icons";
import { toast } from "@heroui/react";
import { useState } from "react";
import { useNavigate, useParams } from "react-router";

import {
  ConfirmDialog,
  ResourcePageHeader,
  ResourceTable,
  useResource,
  type BulkAction,
  type ResourceColumn,
} from "../crud";
import {
  DrawerFacts,
  DrawerSection,
  ResourceDrawer,
  RouteDrawer,
  RouteOverlayForm,
} from "../drawer";
import { plural } from "../labels";
import { ErrorNote, RowsSkeleton } from "../ui";
import {
  Bound,
  DISPUTE_STATUS,
  DisputeStatusPill,
  EVIDENCE_LABEL,
  fieldErrors,
  formatDateTime,
  money,
  MoneyText,
  NoAccess,
  PermButton,
  runBulk,
  toastError,
  UrgencyPill,
  useCommerceCan,
} from "./kit";

/*
 * /disputes — card chargebacks, soonest evidence deadline first, with urgency pills.
 * /disputes/:id — the detail drawer: the evidence checklist for the dispute's reason
 * (`recommendedEvidence`), add evidence (a name + kind; file upload arrives with object
 * storage), submit (the server's `submitBlocker` explains why not), accept.
 */

const EVIDENCE_KINDS = Object.keys(EVIDENCE_LABEL) as EvidenceKind[];
const STATUSES = Object.keys(DISPUTE_STATUS) as DisputeStatus[];
const URGENCY_RANK = { overdue: 0, urgent: 1, soon: 2, ok: 3, closed: 4 } as const;

const COLUMNS: readonly ResourceColumn<DisputeView>[] = [
  {
    id: "deadline",
    header: "Evidence due",
    isPrimary: true,
    sortable: true,
    // Urgency first, then the due time — soonest on top.
    value: (r) => `${URGENCY_RANK[r.deadline.urgency]}-${r.evidenceDueBy}`,
    cell: (r) => (
      <span className="flex flex-col gap-1">
        <span className="type-data font-semibold whitespace-nowrap">
          {formatDateTime(r.evidenceDueBy)}
        </span>
        <UrgencyPill deadline={r.deadline} />
      </span>
    ),
  },
  { id: "payer", header: "Payer", sortable: true, card: "subtitle", value: (r) => r.payer.name },
  {
    id: "amount",
    header: "Amount",
    align: "end",
    sortable: true,
    card: "field",
    value: (r) => r.amount.amountMinor,
    cell: (r) => <MoneyText value={r.amount} />,
  },
  { id: "reason", header: "Reason", card: "field", value: (r) => DISPUTE_REASON_LABELS[r.reason] },
  {
    id: "order",
    header: "Order / invoice",
    value: (r) => r.orderNumber ?? r.invoiceNumber ?? "",
    cell: (r) => <span className="type-data">{r.orderNumber ?? r.invoiceNumber ?? "—"}</span>,
  },
  {
    id: "evidence",
    header: "Evidence",
    value: (r) => r.evidence.length,
    cell: (r) => {
      const have = r.recommendedEvidence.filter((k) => r.evidence.some((e) => e.kind === k)).length;
      return (
        <span className="type-small">
          {have}/{r.recommendedEvidence.length} recommended · {plural(r.evidence.length, "item")}
        </span>
      );
    },
  },
  {
    id: "status",
    header: "Status",
    sortable: true,
    card: "status",
    value: (r) => DISPUTE_STATUS[r.status].label,
    cell: (r) => <DisputeStatusPill status={r.status} />,
  },
  { id: "ref", header: "Provider ref", defaultHidden: true, value: (r) => r.providerRef },
];

export function DisputesView() {
  const navigate = useNavigate();
  const manage = useCommerceCan("disputes.manage");
  const list = useAdminDisputes();
  const disputes = useResource<DisputeView>({
    noun: "dispute",
    plural: "disputes",
    module: "M6",
    list,
  });
  const accept = useAcceptDisputes();

  const bulkActions: BulkAction<DisputeView>[] = manage.can
    ? [
        {
          id: "accept",
          label: "Accept",
          tone: "danger",
          onAction: (rows) =>
            runBulk(
              () => accept.mutateAsync({ disputeIds: rows.map((r) => r.id as DisputeId) }),
              "accepted",
            ),
          confirm: (rows) => ({
            title: `Accept ${plural(rows.length, "dispute")}?`,
            body: "Accepting concedes the chargeback: the amount stays with the family and the dispute closes. This can't be undone.",
            confirmLabel: "Accept",
          }),
        },
      ]
    : [];

  if (!manage.can)
    return (
      <div className="space-y-6">
        <ResourcePageHeader module="M6" status="live" title="Disputes" />
        <NoAccess what="disputes" />
      </div>
    );

  const due = (disputes.rows ?? []).filter((d) => d.status === "needs_response");

  return (
    <div className="space-y-6">
      <ResourcePageHeader
        count={disputes.rows?.length}
        description={`Card chargebacks. Respond with evidence before the deadline or accept. ${due.length ? `${plural(due.length, "dispute")} need a response.` : "Nothing needs a response."}`}
        module="M6"
        status="live"
        title="Disputes"
      />
      <ResourceTable
        ariaLabel="Disputes"
        bulkActions={bulkActions}
        columns={COLUMNS}
        csvFilename="disputes"
        empty={{
          title: "No disputes",
          description: "Chargebacks from card networks appear here.",
          pictogram: "payment",
        }}
        filters={[
          {
            id: "status",
            label: "Status",
            allLabel: "All statuses",
            options: STATUSES.map((s) => ({ id: s, label: DISPUTE_STATUS[s].label })),
            match: (r, v) => r.status === v,
          },
        ]}
        getRowId={(r) => r.id}
        initialSort={{ column: "deadline", direction: "ascending" }}
        resource={disputes}
        rowActions={[{ id: "open", label: "Open", onAction: (r) => void navigate(r.id) }]}
        searchPlaceholder="Payer, order or reference"
        onView={(r) => void navigate(r.id)}
      />
    </div>
  );
}

export function DisputeDetailRoute() {
  const { id } = useParams();
  return (
    <RouteDrawer ariaLabel="Dispute" size="lg">
      <DisputeDetail id={id} />
    </RouteDrawer>
  );
}

function DisputeDetail({ id }: { id: string | undefined }) {
  const q = useAdminDisputes();
  const manage = useCommerceCan("disputes.manage");
  const add = useAddDisputeEvidence();
  const submit = useSubmitDisputeEvidence();
  const accept = useAcceptDisputes();
  const [kind, setKind] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [confirmAccept, setConfirmAccept] = useState(false);

  if (q.isError)
    return (
      <ResourceDrawer cancelLabel="Close" title="Dispute">
        <ErrorNote error={q.error} onRetry={() => void q.refetch()} />
      </ResourceDrawer>
    );
  if (!q.data)
    return (
      <ResourceDrawer cancelLabel="Close" title="Dispute">
        <RowsSkeleton label="Loading dispute" rows={6} />
      </ResourceDrawer>
    );
  const d = q.data.find((x) => x.id === id);
  if (!d)
    return (
      <ResourceDrawer cancelLabel="Close" title="Dispute">
        <p className="text-muted">This dispute doesn&apos;t exist or you can&apos;t see it.</p>
      </ResourceDrawer>
    );

  const open = d.status === "needs_response";
  const addEvidence = async () => {
    const e: Record<string, string> = {};
    if (!kind) e.kind = "Choose the kind of evidence.";
    if (name.trim().length < 3) e.name = "Name the document (e.g. the file name).";
    setErrors(e);
    if (Object.keys(e).length) return;
    try {
      await add.mutateAsync({
        disputeId: d.id as DisputeId,
        kind: kind as EvidenceKind,
        name: name.trim(),
      });
      toast.success("Evidence added");
      setName("");
      setKind(null);
    } catch (err) {
      setErrors(fieldErrors(err));
      toastError(err);
    }
  };

  return (
    <>
      <ResourceDrawer
        cancelLabel="Close"
        meta={
          <>
            <DisputeStatusPill status={d.status} />
            <UrgencyPill deadline={d.deadline} />
          </>
        }
        primary={
          manage.can && open
            ? d.submitBlocker
              ? {
                  label: "Submit evidence",
                  onPress: () => undefined,
                  isDisabled: true,
                }
              : {
                  label: "Submit evidence",
                  isPending: submit.isPending,
                  onPress: async () => {
                    try {
                      await submit.mutateAsync({ disputeId: d.id as DisputeId });
                      toast.success("Evidence submitted", {
                        description: "The dispute is now under review.",
                      });
                    } catch (e) {
                      toastError(e, "Couldn't submit");
                    }
                  },
                }
            : undefined
        }
        secondary={
          manage.can && open
            ? [
                {
                  label: "Accept dispute",
                  variant: "danger-soft",
                  onPress: () => setConfirmAccept(true),
                },
              ]
            : undefined
        }
        subtitle={`${d.payer.name} · ${DISPUTE_REASON_LABELS[d.reason]}`}
        title={`Dispute ${money(d.amount)}`}
      >
        <div className="space-y-6">
          {open && d.submitBlocker ? (
            <p
              className="type-small rounded-md bg-warning-soft px-3 py-2 text-warning-soft-foreground"
              role="note"
            >
              Can&apos;t submit yet: {d.submitBlocker}
            </p>
          ) : null}
          <DrawerFacts
            items={[
              { label: "Amount", value: money(d.amount) },
              { label: "Evidence due", value: formatDateTime(d.evidenceDueBy) },
              { label: "Order / invoice", value: d.orderNumber ?? d.invoiceNumber ?? "—" },
              {
                label: "Provider reference",
                value: <span className="type-data">{d.providerRef}</span>,
              },
              { label: "Opened", value: formatDateTime(d.openedAt) },
              { label: "Submitted", value: d.submittedAt ? formatDateTime(d.submittedAt) : "—" },
            ]}
          />
          <DrawerSection title="Recommended evidence">
            <ul className="space-y-1.5">
              {d.recommendedEvidence.map((k) => {
                const has = d.evidence.some((e) => e.kind === k);
                const Icon = has ? CircleCheck : CircleDashed;
                return (
                  <li key={k} className="flex items-center gap-2 text-sm">
                    <Icon
                      aria-hidden
                      className={has ? "size-4 text-success" : "size-4 text-muted"}
                    />
                    <span>{EVIDENCE_LABEL[k]}</span>
                    <span className="type-small text-muted">{has ? "Added" : "Missing"}</span>
                  </li>
                );
              })}
            </ul>
          </DrawerSection>
          <DrawerSection title={`Evidence (${d.evidence.length})`}>
            {d.evidence.length ? (
              <ul className="divide-y divide-separator rounded-md border border-separator">
                {d.evidence.map((e, i) => (
                  <li
                    key={`${e.name}-${i}`}
                    className="flex flex-wrap items-center gap-x-3 px-3 py-2 text-sm"
                  >
                    <span className="font-medium">{e.name}</span>
                    <span className="text-muted">{EVIDENCE_LABEL[e.kind]}</span>
                    <span className="type-small ms-auto text-muted">
                      {formatDateTime(e.addedAt)}
                    </span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="type-small text-muted">No evidence yet.</p>
            )}
          </DrawerSection>
          {manage.can && open ? (
            <DrawerSection title="Add evidence">
              {/* Typed evidence is unsaved work: closing or navigating away asks first. */}
              <RouteOverlayForm
                className="space-y-2"
                id={`dispute-evidence-${d.id}`}
                isDirty={kind !== null || name.trim() !== ""}
                onSubmit={() => void addEvidence()}
              >
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <Bound
                    error={errors.kind}
                    field={{
                      name: "kind",
                      label: "Kind",
                      kind: "select",
                      required: true,
                      options: EVIDENCE_KINDS.map((k) => ({
                        id: k,
                        label: `${EVIDENCE_LABEL[k]}${d.recommendedEvidence.includes(k) ? " (recommended)" : ""}`,
                      })),
                    }}
                    value={kind}
                    onChange={(v) => setKind(typeof v === "string" ? v : null)}
                  />
                  <Bound
                    error={errors.name}
                    field={{
                      name: "name",
                      label: "Document name",
                      kind: "text",
                      required: true,
                      placeholder: "attendance-march.pdf",
                      description: "File name only — uploads arrive with object storage.",
                    }}
                    value={name}
                    onChange={(v) => setName(typeof v === "string" ? v : "")}
                  />
                </div>
                <PermButton
                  allowed={manage}
                  isPending={add.isPending}
                  size="sm"
                  onPress={() => void addEvidence()}
                >
                  <Plus aria-hidden className="size-4" />
                  Add evidence
                </PermButton>
              </RouteOverlayForm>
            </DrawerSection>
          ) : null}
        </div>
      </ResourceDrawer>
      <ConfirmDialog
        isOpen={confirmAccept}
        spec={{
          title: "Accept this dispute?",
          body: `${money(d.amount)} stays with ${d.payer.name} and the dispute closes. This can't be undone.`,
          confirmLabel: "Accept dispute",
        }}
        onConfirm={() =>
          runBulk(() => accept.mutateAsync({ disputeIds: [d.id as DisputeId] }), "accepted")
        }
        onOpenChange={setConfirmAccept}
      />
    </>
  );
}
