import { ResourceKpis, Notice } from "@/components/platform";
import { FileDropzone } from "@/components/platform/files/file-dropzone";
import { FileScanChip, fileScanHelpKey, useFileScan } from "@/components/platform/files/file-scan";
import { notify } from "@/components/platform/notify";
import type { DisputeView, FileRef } from "@academorix/api";
import {
  useAcceptDisputes,
  useAddDisputeEvidence,
  useAdminDisputes,
  useFileDownloadUrl,
  useSubmitDisputeEvidence,
} from "@academorix/api/react";
import { type DisputeId, type DisputeStatus, type EvidenceKind, type Id } from "@academorix/domain";
import { CircleCheck, CircleDashed, Plus } from "@gravity-ui/icons";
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
  DeadlineStrip,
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
 * (`recommendedEvidence`), add evidence (a name + kind; file upload arrives with object
 * storage), submit (the server's `submitBlocker` explains why not), accept.
 */

const EVIDENCE_KINDS = Object.keys(EVIDENCE_LABEL) as EvidenceKind[];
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
  const submit = useSubmitDisputeEvidence();
  const accept = useAcceptDisputes();
  const [kind, setKind] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [text, setText] = useState("");
  const [file, setFile] = useState<FileRef | null>(null);
  const [uploading, setUploading] = useState(false);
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
    setErrors(e);
    if (Object.keys(e).length || uploading) return;
    try {
      await add.mutateAsync({
        disputeId: d.id as DisputeId,
        kind: kind as EvidenceKind,
        name: name.trim(),
        text: text.trim() || undefined,
        fileId: file?.id,
      });
      notify.success(t("console.commerce.disputes.toast.added"));
      setName("");
      setText("");
      setKind(null);
      setFile(null);
    } catch (err) {
      setErrors(fieldErrors(err));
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
          <DeadlineStrip deadline={d.deadline} dueBy={d.evidenceDueBy} openedAt={d.openedAt} />
          {open && d.submitBlocker ? (
            <Notice kind="warning">
              {t("console.commerce.disputes.cantSubmit", { reason: d.submitBlocker })}
            </Notice>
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
                  <li key={k} className="flex items-center gap-2 type-small">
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
              <ul className="divide-y divide-separator rounded-surface border border-separator">
                {d.evidence.map((e, i) => (
                  <li
                    key={`${e.name}-${i}`}
                    className="flex flex-wrap items-center gap-x-3 px-3 py-2 type-small"
                  >
                    <span className="font-medium">{e.name}</span>
                    <span className="text-muted">{L.evidence(e.kind)}</span>
                    {e.fileId ? <EvidenceFile fileId={e.fileId} name={e.name} /> : null}
                    <span className="type-small ms-auto text-muted">
                      {formatDateTime(e.addedAt)}
                    </span>
                  </li>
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
                isDirty={kind !== null || name.trim() !== "" || text.trim() !== "" || !!file}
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
                  error={errors.text}
                  field={{
                    name: "text",
                    label: t("console.commerce.disputes.field.text"),
                    kind: "textarea",
                    description: t("console.commerce.disputes.field.textHint"),
                  }}
                  value={text}
                  onChange={(v) => setText(typeof v === "string" ? v : "")}
                />
                <FileDropzone
                  accept={["application/pdf", "image/jpeg", "image/png"]}
                  description={t("console.commerce.disputes.field.fileHint")}
                  isDisabled={add.isPending}
                  label={t("console.commerce.disputes.field.file")}
                  purpose="dispute_evidence"
                  value={file}
                  onBusyChange={setUploading}
                  onChange={(f) => {
                    setFile(f);
                    if (f && !name.trim()) setName(f.name);
                  }}
                />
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

/**
 * An evidence file: its scan state as an icon and a word; only a file the scan found clean opens
 * (through a short-lived signed URL; `disputes.manage` may read it). A file still being checked,
 * or one the scan refused, shows what that means instead of a link.
 */
function EvidenceFile({ fileId, name }: { fileId: Id<"file">; name: string }) {
  const t = useT();
  const scan = useFileScan(fileId);
  const u = useFileDownloadUrl(scan.canOpen ? fileId : null);
  const help = fileScanHelpKey(scan.state);
  return (
    <span className="inline-flex flex-wrap items-center gap-2">
      <FileScanChip state={scan.state} />
      {scan.canOpen && u.data ? (
        <a
          aria-label={t("console.commerce.disputes.viewFileNamed", { name })}
          className="type-small font-semibold text-link underline-offset-4 hover:underline"
          href={u.data.url}
          rel="noopener noreferrer"
          target="_blank"
        >
          {t("console.commerce.disputes.viewFile")}
        </a>
      ) : help ? (
        <span className="type-small text-muted">{t(help)}</span>
      ) : null}
    </span>
  );
}
