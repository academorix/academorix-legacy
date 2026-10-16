import { ResourceKpis } from "@/components/platform";
import { FileDropzone } from "@/components/platform/files/file-dropzone";
import { notify } from "@/components/platform/notify";
import type { DisputeView, FileRef } from "@academorix/api";
import {
  useAcceptDisputes,
  useAddDisputeEvidence,
  useAdminDisputes,
  useFileDownloadUrl,
  useRemoveDisputeEvidence,
  useSubmitDisputeEvidence,
} from "@academorix/api/react";
import {
  DISPUTE_EVIDENCE_LIMITS,
  type DisputeEvidence,
  type DisputeId,
  type DisputeStatus,
  type EvidenceKind,
} from "@academorix/domain";
import { CircleCheck, CircleDashed, Plus, TrashBin } from "@gravity-ui/icons";
import { Button } from "@heroui/react";
import { useMemo, useState } from "react";
import { useNavigate, useParams } from "react-router";

import { useT } from "@/lib/i18n";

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
  UrgencyPill,
  useCommerceCan,
  useCommerceLabels,
  useCommerceToasts,
} from "./kit";

/*
 * /disputes — card chargebacks, soonest evidence deadline first, with urgency pills.
 * /disputes/:id — the detail drawer: the evidence checklist for the dispute's reason
 * (`recommendedEvidence`), add evidence (a file uploaded to the private bucket with purpose
 * `dispute_evidence`, or a written statement), remove it before submitting, submit (Stripe sends
 * it to the card network; the server's `submitBlocker` explains why not), accept.
 */

const EVIDENCE_KINDS = Object.keys(EVIDENCE_LABEL) as EvidenceKind[];
/** What Stripe accepts as dispute evidence files (the bucket takes more). */
const EVIDENCE_MIME = DISPUTE_EVIDENCE_LIMITS.mimes;
const STATUSES = Object.keys(DISPUTE_STATUS) as DisputeStatus[];
const URGENCY_RANK = { overdue: 0, urgent: 1, soon: 2, ok: 3, closed: 4 } as const;

function useDisputeColumns() {
  const t = useT();
  const L = useCommerceLabels();
  return useMemo<readonly ResourceColumn<DisputeView>[]>(
    () => [
      {
        id: "deadline",
        header: t("console.commerce.disputes.col.evidenceDue"),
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
      {
        id: "payer",
        header: t("console.commerce.disputes.col.payer"),
        sortable: true,
        card: "subtitle",
        value: (r) => r.payer.name,
      },
      {
        id: "amount",
        header: t("console.commerce.disputes.col.amount"),
        align: "end",
        sortable: true,
        card: "field",
        value: (r) => r.amount.amountMinor,
        cell: (r) => <MoneyText value={r.amount} />,
      },
      {
        id: "reason",
        header: t("console.commerce.disputes.col.reason"),
        card: "field",
        value: (r) => L.disputeReason(r.reason),
      },
      {
        id: "order",
        header: t("console.commerce.disputes.col.order"),
        value: (r) => r.orderNumber ?? r.invoiceNumber ?? "",
        cell: (r) => <span className="type-data">{r.orderNumber ?? r.invoiceNumber ?? "—"}</span>,
      },
      {
        id: "evidence",
        header: t("console.commerce.disputes.col.evidence"),
        value: (r) => r.evidence.length,
        cell: (r) => {
          const have = r.recommendedEvidence.filter((k) =>
            r.evidence.some((e) => e.kind === k),
          ).length;
          return (
            <span className="type-small">
              {t("console.commerce.disputes.evidenceSummary", {
                have,
                total: r.recommendedEvidence.length,
                count: r.evidence.length,
              })}
            </span>
          );
        },
      },
      {
        id: "status",
        header: t("console.commerce.disputes.col.status"),
        sortable: true,
        card: "status",
        value: (r) => L.disputeStatus(r.status),
        cell: (r) => <DisputeStatusPill status={r.status} />,
      },
      {
        id: "ref",
        header: t("console.commerce.disputes.col.providerRef"),
        defaultHidden: true,
        value: (r) => r.providerRef,
      },
    ],
    [t, L],
  );
}

export function DisputesView() {
  const t = useT();
  const L = useCommerceLabels();
  const { runBulk } = useCommerceToasts();
  const columns = useDisputeColumns();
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
          label: t("console.commerce.disputes.accept"),
          tone: "danger",
          onAction: (rows) =>
            runBulk(
              () => accept.mutateAsync({ disputeIds: rows.map((r) => r.id as DisputeId) }),
              "accepted",
            ),
          confirm: (rows) => ({
            title: t("console.commerce.disputes.acceptConfirm.title", { count: rows.length }),
            body: t("console.commerce.disputes.acceptConfirm.body"),
            confirmLabel: t("console.commerce.disputes.accept"),
          }),
        },
      ]
    : [];

  if (!manage.can)
    return (
      <div className="space-y-6">
        <ResourcePageHeader
          module="M6"
          status="live"
          title={t("console.commerce.disputes.title")}
        />
        <NoAccess what={t("console.commerce.disputes.noAccessWhat")} />
      </div>
    );

  const due = (disputes.rows ?? []).filter((d) => d.status === "needs_response");

  return (
    <div className="space-y-6">
      <ResourcePageHeader
        count={disputes.rows?.length}
        description={
          due.length
            ? t("console.commerce.disputes.descriptionDue", { count: due.length })
            : t("console.commerce.disputes.descriptionClear")
        }
        module="M6"
        status="live"
        title={t("console.commerce.disputes.title")}
      />
      <ResourceKpis
        items={[
          { id: "total", label: t("console.commerce.disputes.kpi.total"), value: (r) => r.length },
          {
            id: "needsResponse",
            label: t("console.commerce.disputes.kpi.needsResponse"),
            warn: "warning",
            value: (r) => r.filter((x) => x.status === "needs_response").length,
          },
          {
            id: "overdue",
            label: t("console.commerce.disputes.kpi.overdue"),
            warn: "danger",
            value: (r) => r.filter((x) => x.deadline.overdue).length,
          },
          {
            id: "underReview",
            label: t("console.commerce.disputes.kpi.underReview"),
            value: (r) => r.filter((x) => x.status === "under_review").length,
          },
          {
            id: "won",
            label: t("console.commerce.disputes.kpi.won"),
            value: (r) => r.filter((x) => x.status === "won").length,
          },
        ]}
        label={t("console.commerce.disputes.kpi.label")}
        rows={disputes.rows}
      />
      <ResourceTable
        ariaLabel={t("console.commerce.disputes.title")}
        bulkActions={bulkActions}
        columns={columns}
        csvFilename="disputes"
        empty={{
          title: t("console.commerce.disputes.empty.title"),
          description: t("console.commerce.disputes.empty.description"),
          pictogram: "payment",
        }}
        filters={[
          {
            id: "status",
            label: t("console.commerce.disputes.col.status"),
            allLabel: t("console.commerce.disputes.filter.allStatuses"),
            options: STATUSES.map((s) => ({ id: s, label: L.disputeStatus(s) })),
            match: (r, v) => r.status === v,
          },
        ]}
        getRowId={(r) => r.id}
        initialSort={{ column: "deadline", direction: "ascending" }}
        resource={disputes}
        rowActions={[
          {
            id: "open",
            label: t("console.commerce.disputes.open"),
            onAction: (r) => void navigate(r.id),
          },
        ]}
        searchPlaceholder={t("console.commerce.disputes.search")}
        onView={(r) => void navigate(r.id)}
      />
    </div>
  );
}

export function DisputeDetailRoute() {
  const t = useT();
  const { id } = useParams();
  return (
    <RouteDrawer ariaLabel={t("console.commerce.disputes.dispute")} size="lg">
      <DisputeDetail id={id} />
    </RouteDrawer>
  );
}

function DisputeDetail({ id }: { id: string | undefined }) {
  const t = useT();
  const L = useCommerceLabels();
  const { runBulk, toastError } = useCommerceToasts();
  const q = useAdminDisputes();
  const manage = useCommerceCan("disputes.manage");
  const add = useAddDisputeEvidence();
  const remove = useRemoveDisputeEvidence();
  const submit = useSubmitDisputeEvidence();
  const accept = useAcceptDisputes();
  const [kind, setKind] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [form, setForm] = useState<"file" | "statement">("file");
  const [file, setFile] = useState<FileRef | null>(null);
  const [uploading, setUploading] = useState(false);
  const [text, setText] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [confirmAccept, setConfirmAccept] = useState(false);

  if (q.isError)
    return (
      <ResourceDrawer
        cancelLabel={t("console.commerce.disputes.close")}
        title={t("console.commerce.disputes.dispute")}
      >
        <ErrorNote error={q.error} onRetry={() => void q.refetch()} />
      </ResourceDrawer>
    );
  if (!q.data)
    return (
      <ResourceDrawer
        cancelLabel={t("console.commerce.disputes.close")}
        title={t("console.commerce.disputes.dispute")}
      >
        <RowsSkeleton label={t("console.commerce.disputes.loading")} rows={6} />
      </ResourceDrawer>
    );
  const d = q.data.find((x) => x.id === id);
  if (!d)
    return (
      <ResourceDrawer
        cancelLabel={t("console.commerce.disputes.close")}
        title={t("console.commerce.disputes.dispute")}
      >
        <p className="text-muted">{t("console.commerce.disputes.notFound")}</p>
      </ResourceDrawer>
    );

  const open = d.status === "needs_response";
  const addEvidence = async () => {
    const e: Record<string, string> = {};
    if (!kind) e.kind = t("console.commerce.disputes.error.kind");
    if (name.trim().length < 3) e.name = t("console.commerce.disputes.error.name");
    if (form === "file" && !file) e.file = t("console.commerce.disputes.error.file");
    if (form === "statement" && !text.trim()) e.text = t("console.commerce.disputes.error.text");
    setErrors(e);
    if (Object.keys(e).length || uploading) return;
    try {
      await add.mutateAsync({
        disputeId: d.id as DisputeId,
        kind: kind as EvidenceKind,
        name: name.trim(),
        ...(form === "file" ? { fileId: file!.id } : { text: text.trim() }),
      });
      notify.success(t("console.commerce.disputes.toast.added"));
      setName("");
      setKind(null);
      setFile(null);
      setText("");
    } catch (err) {
      setErrors(fieldErrors(err));
      notify.apiError(err);
    }
  };
  const removeEvidence = async (e: DisputeEvidence) => {
    try {
      await remove.mutateAsync({ disputeId: d.id as DisputeId, evidenceId: e.id });
      notify.success(t("console.commerce.disputes.toast.removed"));
    } catch (err) {
      notify.apiError(err);
    }
  };

  return (
    <>
      <ResourceDrawer
        cancelLabel={t("console.commerce.disputes.close")}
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
                  label: t("console.commerce.disputes.submit"),
                  onPress: () => undefined,
                  isDisabled: true,
                }
              : {
                  label: t("console.commerce.disputes.submit"),
                  isPending: submit.isPending,
                  onPress: async () => {
                    try {
                      await submit.mutateAsync({ disputeId: d.id as DisputeId });
                      notify.success(t("console.commerce.disputes.toast.submitted"), {
                        description: t("console.commerce.disputes.toast.submittedDescription"),
                      });
                    } catch (e) {
                      toastError(e, t("console.commerce.disputes.toast.couldntSubmit"));
                    }
                  },
                }
            : undefined
        }
        secondary={
          manage.can && open
            ? [
                {
                  label: t("console.commerce.disputes.acceptDispute"),
                  variant: "danger-soft",
                  onPress: () => setConfirmAccept(true),
                },
              ]
            : undefined
        }
        subtitle={`${d.payer.name} · ${L.disputeReason(d.reason)}`}
        title={t("console.commerce.disputes.detailTitle", { amount: money(d.amount) })}
      >
        <div className="space-y-6">
          {open && d.submitBlocker ? (
            <p
              className="type-small rounded-md bg-warning-soft px-3 py-2 text-warning-soft-foreground"
              role="note"
            >
              {t("console.commerce.disputes.cantSubmit", { reason: d.submitBlocker })}
            </p>
          ) : null}
          <DrawerFacts
            items={[
              { label: t("console.commerce.disputes.col.amount"), value: money(d.amount) },
              {
                label: t("console.commerce.disputes.col.evidenceDue"),
                value: formatDateTime(d.evidenceDueBy),
              },
              {
                label: t("console.commerce.disputes.col.order"),
                value: d.orderNumber ?? d.invoiceNumber ?? "—",
              },
              {
                label: t("console.commerce.disputes.providerReference"),
                value: <span className="type-data">{d.providerRef}</span>,
              },
              { label: t("console.commerce.disputes.opened"), value: formatDateTime(d.openedAt) },
              {
                label: t("console.commerce.disputes.submitted"),
                value: d.submittedAt ? formatDateTime(d.submittedAt) : "—",
              },
            ]}
          />
          <DrawerSection title={t("console.commerce.disputes.recommended")}>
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
                    <span>{L.evidence(k)}</span>
                    <span className="type-small text-muted">
                      {has
                        ? t("console.commerce.disputes.evidenceAdded")
                        : t("console.commerce.disputes.evidenceMissing")}
                    </span>
                  </li>
                );
              })}
            </ul>
          </DrawerSection>
          <DrawerSection
            title={t("console.commerce.disputes.evidenceCount", { count: d.evidence.length })}
          >
            {d.evidence.length ? (
              <ul className="divide-y divide-separator rounded-md border border-separator">
                {d.evidence.map((e) => (
                  <EvidenceRow
                    key={e.id}
                    evidence={e}
                    kindLabel={L.evidence(e.kind)}
                    removing={remove.isPending}
                    onRemove={manage.can && open ? () => void removeEvidence(e) : undefined}
                  />
                ))}
              </ul>
            ) : (
              <p className="type-small text-muted">{t("console.commerce.disputes.noEvidence")}</p>
            )}
          </DrawerSection>
          {manage.can && open ? (
            <DrawerSection title={t("console.commerce.disputes.addEvidence")}>
              {/* Typed evidence is unsaved work: closing or navigating away asks first. */}
              <RouteOverlayForm
                className="space-y-2"
                id={`dispute-evidence-${d.id}`}
                isDirty={kind !== null || name.trim() !== "" || file !== null || text.trim() !== ""}
                onSubmit={() => void addEvidence()}
              >
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <Bound
                    error={errors.kind}
                    field={{
                      name: "kind",
                      label: t("console.commerce.disputes.field.kind"),
                      kind: "select",
                      required: true,
                      options: EVIDENCE_KINDS.map((k) => ({
                        id: k,
                        label: d.recommendedEvidence.includes(k)
                          ? t("console.commerce.disputes.field.kindRecommended", {
                              kind: L.evidence(k),
                            })
                          : L.evidence(k),
                      })),
                    }}
                    value={kind}
                    onChange={(v) => setKind(typeof v === "string" ? v : null)}
                  />
                  <Bound
                    error={errors.name}
                    field={{
                      name: "name",
                      label: t("console.commerce.disputes.field.name"),
                      kind: "text",
                      required: true,
                      placeholder: t("console.commerce.disputes.field.namePlaceholder"),
                      description: t("console.commerce.disputes.field.nameHint"),
                    }}
                    value={name}
                    onChange={(v) => setName(typeof v === "string" ? v : "")}
                  />
                </div>
                <Bound
                  field={{
                    name: "form",
                    label: t("console.commerce.disputes.field.form"),
                    kind: "select",
                    required: true,
                    options: [
                      { id: "file", label: t("console.commerce.disputes.form.file") },
                      { id: "statement", label: t("console.commerce.disputes.form.statement") },
                    ],
                  }}
                  value={form}
                  onChange={(v) => setForm(v === "statement" ? "statement" : "file")}
                />
                {form === "file" ? (
                  <div className="space-y-1.5" data-field="file">
                    <FileDropzone
                      accept={EVIDENCE_MIME}
                      description={t("console.commerce.disputes.field.fileHelp")}
                      isRequired
                      label={t("console.commerce.disputes.field.file")}
                      purpose="dispute_evidence"
                      value={file}
                      onBusyChange={setUploading}
                      onChange={setFile}
                    />
                    {errors.file ? (
                      <p className="type-small text-danger" role="alert">
                        {errors.file}
                      </p>
                    ) : null}
                  </div>
                ) : (
                  <Bound
                    error={errors.text}
                    field={{
                      name: "text",
                      label: t("console.commerce.disputes.field.text"),
                      kind: "textarea",
                      required: true,
                      description: t("console.commerce.disputes.field.textHelp"),
                    }}
                    value={text}
                    onChange={(v) => setText(typeof v === "string" ? v : "")}
                  />
                )}
                <PermButton
                  allowed={manage}
                  isPending={add.isPending || uploading}
                  size="sm"
                  onPress={() => void addEvidence()}
                >
                  <Plus aria-hidden className="size-4" />
                  {t("console.commerce.disputes.addEvidence")}
                </PermButton>
              </RouteOverlayForm>
            </DrawerSection>
          ) : null}
        </div>
      </ResourceDrawer>
      <ConfirmDialog
        isOpen={confirmAccept}
        spec={{
          title: t("console.commerce.disputes.acceptOne.title"),
          body: t("console.commerce.disputes.acceptOne.body", {
            amount: money(d.amount),
            payer: d.payer.name,
          }),
          confirmLabel: t("console.commerce.disputes.acceptDispute"),
        }}
        onConfirm={() =>
          runBulk(() => accept.mutateAsync({ disputeIds: [d.id as DisputeId] }), "accepted")
        }
        onOpenChange={setConfirmAccept}
      />
    </>
  );
}

/** One evidence row: a file opens through a freshly signed URL; a statement shows its text. */
function EvidenceRow({
  evidence: e,
  kindLabel,
  removing,
  onRemove,
}: {
  evidence: DisputeEvidence;
  kindLabel: string;
  removing: boolean;
  onRemove?: () => void;
}) {
  const t = useT();
  const signed = useFileDownloadUrl(e.fileId);
  return (
    <li className="space-y-1 px-3 py-2 text-sm">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <span className="font-medium">
          <bdi>{e.name}</bdi>
        </span>
        <span className="text-muted">{kindLabel}</span>
        <span className="type-small text-muted">
          {e.fileId
            ? t("console.commerce.disputes.formLabel.file")
            : e.text
              ? t("console.commerce.disputes.formLabel.statement")
              : t("console.commerce.disputes.formLabel.label")}
        </span>
        <span className="type-small ms-auto text-muted">{formatDateTime(e.addedAt)}</span>
        {e.fileId && signed.data?.url ? (
          <a
            aria-label={t("console.commerce.disputes.downloadLabel", { name: e.name })}
            className="type-small text-accent underline"
            href={signed.data.url}
            rel="noreferrer"
            target="_blank"
          >
            {t("console.commerce.disputes.download")}
          </a>
        ) : e.fileId && signed.isError ? (
          <span className="type-small text-muted">
            {t("console.commerce.disputes.fileChecking")}
          </span>
        ) : null}
        {onRemove ? (
          <Button
            aria-label={t("console.commerce.disputes.removeLabel", { name: e.name })}
            isDisabled={removing}
            size="sm"
            variant="ghost"
            onPress={onRemove}
          >
            <TrashBin aria-hidden className="size-4" />
            {t("console.commerce.disputes.remove")}
          </Button>
        ) : null}
      </div>
      {e.text ? (
        <p className="type-small whitespace-pre-wrap text-muted">
          <bdi>{e.text}</bdi>
        </p>
      ) : null}
    </li>
  );
}
