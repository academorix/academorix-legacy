import type {
  QueueDocument,
  SignatureRequestView,
  TemplateVersionView,
  TemplateView,
} from "@academorix/api";
import {
  documentsKeys,
  useAdminAthletes,
  useApi,
  useCancelSignatureRequest,
  useDocumentQueue,
  useDocumentTemplateVersions,
  useDocumentTemplates,
  useRejectDocument,
  useRunExpiryReminders,
  useSaveDocumentTemplate,
  useSendForSignature,
  useSignatureRequest,
  useSignatureRequests,
  useVerifyDocument,
} from "@academorix/api/react";
import {
  fillTemplate,
  insertAtSelection,
  REJECTION_REASONS,
  TEMPLATE_KINDS,
  TEMPLATE_VARIABLES,
  templateBlocks,
  toggleBold,
  toggleLinePrefix,
  validateTemplate,
  type DocumentReviewState,
  type TemplateEdit,
  type TemplateInline,
  type Id,
  type TemplateKind,
} from "@academorix/domain";
import {
  ArrowsRotateRight,
  Bell,
  CircleCheck,
  CircleXmark,
  Clock,
  FileText,
} from "@gravity-ui/icons";
import { LifecycleChip } from "@/components/platform/status";
import { Button, Card, Chip } from "@heroui/react";
import { notify } from "@/components/platform/notify";
import { useQuery } from "@tanstack/react-query";
import { useTenant } from "@academorix/tenancy";
import { useMemo, useRef, useState } from "react";
import { useNavigate, useSearchParams } from "react-router";

import { useActionRunner, useDeclareActions, type ActionDef } from "@/components/platform/actions";
import { FileScanChip, fileScanHelpKey, useFileScan } from "@/components/platform/files/file-scan";
import { useOpenRecord } from "@/components/platform/records/use-open-record";
import { useT } from "@/components/i18n/i18n";

import { Bound, Facts, NoAccess, NotePrompt } from "../commerce/kit";
import {
  bulkConfirm,
  ResourceDetail,
  ResourceTable,
  runBulk,
  useResource,
  type ResourceColumn,
} from "../crud";
import { OverlayForm, OverlaySheet, ResourceDrawer } from "../drawer";
import { KpiStrip, MetricKpi } from "../analytics";
import { ALL } from "../filters";
import { PageShell, PageTabs } from "../layout";
import { formatWhen, ReviewPill, SignaturePill, useCareCan, useCareLabels } from "./kit";
import { signatureTrail } from "./signature-trail-model";
import { fieldHelp } from "../help/registry";

type Translate = ReturnType<typeof useT>;

/*
 * /documents — Documents & forms. Tabs:
 * - Verification queue: every M2 document record with its review state; Verify (M2's own
 *   write) or Reject with a reason the family sees (they upload a new copy in the app).
 * - Expiring: records expiring within 30 days or expired; "Send reminders now" runs the
 *   daily 30 / 14 / 7 / 0-day reminder job.
 * - Signatures: waivers and consent forms sent for e-signature, with who signed, when, and
 *   the document fingerprint (SHA-256 of the exact text).
 * - Templates: the form library (versioned — editing never changes what was signed).
 */
type Tab = "queue" | "expiring" | "signatures" | "templates";

export function DocumentsView() {
  const t = useT();
  const [params, setParams] = useSearchParams();
  const tab = (params.get("tab") as Tab | null) ?? "queue";
  const canReview = useCareCan("documents.manage");
  const canSend = useCareCan("documents.signatures.send");
  const canTemplates = useCareCan("documents.templates.manage");
  const queue = useDocumentQueue({}, canReview);
  const c = queue.data?.counts;

  if (!canReview && !canSend)
    return (
      <PageShell title={t("console.care.care.documents.title")} variant="list">
        <NoAccess what={t("console.care.care.documents.noAccessWhat")} />
      </PageShell>
    );

  return (
    <PageShell
      description={t("console.care.care.documents.description")}
      title={t("console.care.care.documents.title")}
      variant="list"
    >
      {c ? (
        <KpiStrip className="mb-4" label={t("console.care.care.documents.figures")}>
          <MetricKpi label={t("console.care.care.documents.kpiPending")} value={c.pending} />
          <MetricKpi label={t("console.care.care.documents.kpiRejected")} value={c.rejected} />
          <MetricKpi label={t("console.care.care.documents.kpiVerified")} value={c.verified} />
          <MetricKpi
            detail={c.expiring ? t("console.care.care.documents.within30Days") : undefined}
            label={t("console.care.care.documents.kpiExpiring")}
            tone={c.expiring ? "warning" : undefined}
            value={c.expiring}
          />
          <MetricKpi
            label={t("console.care.care.documents.kpiExpired")}
            tone={c.expired ? "danger" : undefined}
            value={c.expired}
          />
        </KpiStrip>
      ) : null}
      <PageTabs
        ariaLabel={t("console.care.care.documents.views")}
        value={tab}
        onChange={(k) => setParams(k === "queue" ? {} : { tab: String(k) }, { replace: true })}
        tabs={[
          { id: "queue", label: t("console.care.care.documents.tabQueue") },
          { id: "expiring", label: t("console.care.care.documents.tabExpiring") },
          { id: "signatures", label: t("console.care.care.documents.tabSignatures") },
          { id: "templates", label: t("console.care.care.documents.tabTemplates") },
        ]}
      >
        {canReview ? (
          <PageTabs.Panel className="pt-4" id="queue">
            <QueueTab />
          </PageTabs.Panel>
        ) : null}
        {canReview ? (
          <PageTabs.Panel className="pt-4" id="expiring">
            <QueueTab expiring />
          </PageTabs.Panel>
        ) : null}
        <PageTabs.Panel className="pt-4" id="signatures">
          <SignaturesTab canSend={canSend} />
        </PageTabs.Panel>
        <PageTabs.Panel className="pt-4" id="templates">
          <TemplatesTab canEdit={canTemplates} />
        </PageTabs.Panel>
      </PageTabs>
    </PageShell>
  );
}

// --- verification queue ---------------------------------------------------------------------

const queueColumns = (t: Translate): readonly ResourceColumn<QueueDocument>[] => [
  {
    id: "doc",
    header: t("console.care.care.documents.colDocument"),
    isPrimary: true,
    value: (d) => `${d.athleteName} ${d.label ?? d.typeLabel}`,
    cell: (d) => (
      <span>
        <span className="font-medium">{d.label ?? d.typeLabel}</span>
        <span className="type-small block text-muted">
          {d.athleteName}
          {d.numberMasked ? ` · ${d.numberMasked}` : ""}
          {d.file ? ` · ${d.file.name}` : ` · ${t("console.care.care.documents.noFileYet")}`}
        </span>
      </span>
    ),
  },
  {
    id: "scan",
    header: t("console.care.care.documents.colScan"),
    value: (d) => d.file?.id ?? "",
    cell: (d) => (d.file ? <ScanCell fileId={d.file.id} /> : <span className="text-muted">—</span>),
  },
  {
    id: "state",
    header: t("console.care.care.documents.colReview"),
    card: "status",
    sortable: true,
    value: (d) => d.state,
    cell: (d) => <ReviewPill state={d.state} />,
  },
  {
    id: "expiry",
    header: t("console.care.care.documents.colExpires"),
    sortable: true,
    value: (d) => d.expiresOn ?? "",
    cell: (d) =>
      d.expiresOn ? (
        <span
          className={
            d.status === "expired" ? "text-danger" : d.status === "expiring" ? "text-warning" : ""
          }
        >
          {d.expiresOn}
          {d.daysToExpiry !== null && d.daysToExpiry <= 30
            ? ` (${d.daysToExpiry < 0 ? t("console.care.care.documents.expiredShort") : t("console.care.care.documents.daysShort", { count: d.daysToExpiry })})`
            : ""}
        </span>
      ) : (
        <span className="text-muted">—</span>
      ),
  },
  {
    id: "uploaded",
    header: t("console.care.care.documents.colAddedBy"),
    card: "field",
    value: (d) => d.uploadedByName,
  },
  {
    id: "note",
    header: t("console.care.care.documents.colNote"),
    value: (d) =>
      d.rejection?.reason ??
      (d.verifiedByName
        ? t("console.care.care.documents.verifiedBy", { name: d.verifiedByName })
        : ""),
    cell: (d) => (
      <span className="type-small text-muted">
        {d.rejection
          ? `${d.rejection.reason} — ${d.rejectedByName}`
          : d.verifiedByName
            ? t("console.care.care.documents.verifiedBy", { name: d.verifiedByName })
            : "—"}
      </span>
    ),
  },
];

/** The file's scan in words; a file that is held back says why and what to do. */
function ScanCell({ fileId }: { fileId: Id<"file"> }) {
  const t = useT();
  const scan = useFileScan(fileId);
  const help = fileScanHelpKey(scan.state);
  return (
    <span className="inline-flex flex-col items-start gap-0.5">
      <FileScanChip state={scan.state} />
      {help && scan.state !== "uploading" && scan.state !== "scanning" ? (
        <span className="type-small text-muted">{t(help)}</span>
      ) : null}
    </span>
  );
}

function QueueTab({ expiring = false }: { expiring?: boolean }) {
  const t = useT();
  const labels = useCareLabels();
  const columns = useMemo(() => queueColumns(t), [t]);
  const navigate = useNavigate();
  const [state, setState] = useState<string>(expiring ? ALL : "pending");
  const api = useApi();
  const rows = useQuery({
    queryKey: documentsKeys.queue("all", expiring, ""),
    queryFn: () => api.documentQueue({ expiring }),
    select: (d) => d.rows,
  });
  const resource = useResource<QueueDocument>({
    noun: "document",
    plural: "documents",
    module: "M2",
    list: rows,
  });
  const verify = useVerifyDocument();
  const reject = useRejectDocument();
  const reminders = useRunExpiryReminders();
  /** Documents being returned to the family: one from its row, several from the bulk bar. */
  const [rejecting, setRejecting] = useState<readonly QueueDocument[] | null>(null);
  // A document's display id + Activity (spec 056); `?open=<document id>` opens it from a link.
  const [, setOpenId, opened] = useOpenRecord(rows.data, (d) => d.id);
  // The action system (R1-11): declared once, placed in the row menu and the bulk bar. Reject
  // collects a reason the family sees, so its dialog is the confirmation. The server still
  // decides who may verify or reject.
  const runner = useActionRunner();
  const verifyDoc = async (d: QueueDocument) => {
    if (d.state === "verified") return;
    try {
      await verify.mutateAsync({ documentId: d.id });
      notify.success(
        t("console.care.care.documents.verifiedToast", { document: d.label ?? d.typeLabel }),
      );
    } catch (e) {
      notify.apiError(e);
    }
  };
  const actionDefs: ActionDef<QueueDocument>[] = [
    {
      id: "verify",
      label: t("console.care.care.documents.verify"),
      icon: <CircleCheck aria-hidden className="size-4" />,
      needs: "many",
      cost: "reversible",
      appliesTo: (d) => d.state !== "verified",
      confirm: (picked) =>
        bulkConfirm(
          t,
          t("console.care.care.documents.verify"),
          picked.filter((d) => d.state !== "verified").length,
        ),
      run: (picked) =>
        picked.length === 1
          ? verifyDoc(picked[0]!)
          : runBulk(t, picked, (d) => verify.mutateAsync({ documentId: d.id }), {
              applies: (d) => d.state !== "verified",
            }),
    },
    {
      id: "reject",
      label: t("console.care.care.documents.reject"),
      icon: <CircleXmark aria-hidden className="size-4" />,
      needs: "many",
      // The family sees the reason: the reason dialog collects it and is the confirmation.
      cost: "people",
      tone: "danger",
      collects: true,
      appliesTo: (d) => d.state !== "rejected",
      audience: (picked) => picked.length,
      run: (picked) => {
        const eligible = picked.length === 1 ? picked : picked.filter((d) => d.state === "pending");
        if (eligible.length === 0) notify.warning(t("console.bulk.result.none"));
        else setRejecting(eligible);
      },
    },
    {
      // The new copy is added on the athlete's Documents tab, which opens its replace drawer.
      id: "replace",
      label: t("console.care.care.documents.replace"),
      icon: <ArrowsRotateRight aria-hidden className="size-4" />,
      needs: "one",
      cost: "free",
      spots: ["row"],
      appliesTo: (d) =>
        !d.archivedAt &&
        (d.state === "rejected" || d.status === "expired" || d.status === "expiring"),
      run: ([d]) =>
        void navigate(`/people/athletes/${d!.athleteId}?tab=documents&replace=${d!.id}`),
    },
    {
      id: "open",
      label: t("console.care.care.documents.openAthlete"),
      needs: "one",
      cost: "free",
      spots: ["row"],
      run: ([d]) => void navigate(`/people/athletes/${d!.athleteId}`),
    },
    {
      id: "activity",
      label: t("console.activity.open"),
      needs: "one",
      cost: "free",
      spots: ["row"],
      run: ([d]) => setOpenId(d!.id),
    },
  ];
  useDeclareActions(
    expiring
      ? t("console.care.care.documents.tabExpiring")
      : t("console.care.care.documents.tabQueue"),
    actionDefs,
    runner,
  );
  return (
    <div className="space-y-3">
      {expiring ? (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="type-small text-muted">
            {t("console.care.care.documents.reminderSchedule")}
          </p>
          <Button
            isPending={reminders.isPending}
            size="sm"
            variant="secondary"
            onPress={async () => {
              try {
                const r = await reminders.mutateAsync({});
                notify.success(
                  r.sent
                    ? t("console.care.care.documents.remindersSent", {
                        sent: r.sent,
                        documents: r.documents,
                      })
                    : t("console.care.care.documents.noRemindersDue"),
                );
              } catch (e) {
                notify.apiError(e);
              }
            }}
          >
            <Bell aria-hidden className="size-4" />
            {t("console.care.care.documents.sendRemindersNow")}
          </Button>
        </div>
      ) : null}
      <ResourceTable
        ariaLabel={
          expiring
            ? t("console.care.care.documents.expiringTable")
            : t("console.care.care.documents.queueTable")
        }
        columns={columns}
        csvFilename={expiring ? "expiring-documents" : "document-queue"}
        empty={{
          title: expiring
            ? t("console.care.care.documents.nothingExpiring")
            : t("console.care.care.documents.nothingToReview"),
          description: t("console.care.care.documents.caughtUp"),
          pictogram: "attendance",
        }}
        filters={[
          {
            id: "state",
            label: t("console.care.care.documents.colReview"),
            allLabel: t("console.care.care.documents.anyState"),
            options: (["pending", "rejected", "verified"] as DocumentReviewState[]).map((s) => ({
              id: s,
              label: labels.reviewState(s),
            })),
            value: state,
            onChange: setState,
            match: (d, v) => v === ALL || d.state === v,
          },
        ]}
        actions={{ defs: actionDefs, runner }}
        displayId={(d) => d.id}
        getRowId={(d) => d.id}
        resource={resource}
        searchPlaceholder={t("console.care.care.documents.searchQueue")}
        onView={(d) => void navigate(`/people/athletes/${d.athleteId}`)}
      />
      {runner.host}
      {opened ? (
        <ResourceDetail
          isOpen
          record={{ type: "document", id: opened.id, history: "document" }}
          sections={[
            {
              title: t("console.care.care.documents.colDocument"),
              fields: [
                {
                  label: t("console.care.care.documents.colReview"),
                  value: labels.reviewState(opened.state),
                },
                {
                  label: t("console.care.care.documents.colAddedBy"),
                  value: opened.uploadedByName,
                },
              ],
            },
          ]}
          subtitle={opened.athleteName}
          title={opened.label ?? opened.typeLabel}
          onOpenChange={(o) => !o && setOpenId(null)}
        />
      ) : null}
      <NotePrompt
        required
        confirmLabel={t("console.care.care.documents.returnToFamily")}
        description={t("console.care.care.documents.rejectHint", {
          reasons: REJECTION_REASONS.slice(0, 3).join("; "),
        })}
        isOpen={rejecting !== null}
        label={t("console.care.care.documents.whyRejected")}
        title={
          rejecting && rejecting.length > 1
            ? t("console.care.care.documents.rejectBulkTitle", { count: rejecting.length })
            : t("console.care.care.documents.rejectTitle", {
                document: rejecting?.[0]
                  ? (rejecting[0].label ?? rejecting[0].typeLabel).toLowerCase()
                  : t("console.care.care.documents.documentWord"),
              })
        }
        tone="danger"
        onOpenChange={(o) => !o && setRejecting(null)}
        onSubmit={async (reason) => {
          if (!rejecting?.length) return;
          if (rejecting.length > 1) {
            await runBulk(t, rejecting, (d) => reject.mutateAsync({ documentId: d.id, reason }), {
              done: (count) => t("console.care.care.documents.returnedBulk", { count }),
            });
            return;
          }
          try {
            await reject.mutateAsync({ documentId: rejecting[0]!.id, reason });
            notify.success(t("console.care.care.documents.returnedToast"));
          } catch (e) {
            notify.apiError(e);
          }
        }}
      />
    </div>
  );
}

// --- signatures ------------------------------------------------------------------------------

const sigColumns = (t: Translate): readonly ResourceColumn<SignatureRequestView>[] => [
  {
    id: "form",
    header: t("console.care.care.documents.colForm"),
    isPrimary: true,
    value: (r) => `${r.templateTitle} ${r.athleteName}`,
    cell: (r) => (
      <span>
        <span className="font-medium">{r.templateTitle}</span>
        <span className="type-small block text-muted">
          {r.athleteName} · v{r.templateVersion}
        </span>
      </span>
    ),
  },
  {
    id: "status",
    header: t("console.care.care.documents.colStatus"),
    card: "status",
    sortable: true,
    value: (r) => r.effectiveStatus,
    cell: (r) => <SignaturePill status={r.effectiveStatus} />,
  },
  {
    id: "signers",
    header: t("console.care.care.documents.colSigners"),
    card: "field",
    value: (r) => r.signerNames.join(", "),
  },
  {
    id: "signed",
    header: t("console.care.care.documents.colSigned"),
    sortable: true,
    value: (r) => r.signature?.signedAt ?? "",
    cell: (r) =>
      r.signature ? `${r.signature.signerName} · ${formatWhen(r.signature.signedAt)}` : "—",
  },
  {
    id: "sent",
    header: t("console.care.care.documents.colSent"),
    sortable: true,
    value: (r) => r.requestedAt,
    cell: (r) => formatWhen(r.requestedAt),
  },
];

function SignaturesTab({ canSend }: { canSend: boolean }) {
  const t = useT();
  const columns = useMemo(() => sigColumns(t), [t]);
  const [status, setStatus] = useState<string>(ALL);
  const list = useSignatureRequests({});
  const resource = useResource<SignatureRequestView>({
    noun: "request",
    plural: "requests",
    module: "M2",
    list,
  });
  const cancel = useCancelSignatureRequest();
  const [sending, setSending] = useState(false);
  const [viewing, setViewing] = useState<Id<"signatureRequest"> | null>(null);
  return (
    <div className="space-y-3">
      {canSend ? (
        <div className="flex justify-end">
          <Button size="sm" variant="primary" onPress={() => setSending(true)}>
            {t("console.care.care.documents.sendForSignature")}
          </Button>
        </div>
      ) : null}
      <ResourceTable
        ariaLabel={t("console.care.care.documents.signatureRequests")}
        columns={columns}
        csvFilename="signature-requests"
        empty={{
          title: t("console.care.care.documents.noFormsSent"),
          description: t("console.care.care.documents.noFormsSentWhy"),
          pictogram: "report",
        }}
        filters={[
          {
            id: "status",
            label: t("console.care.care.documents.colStatus"),
            allLabel: t("console.care.care.documents.anyStatus"),
            options: ["pending", "signed", "declined", "expired", "cancelled"].map((s) => ({
              id: s,
              label: t.dynamic(
                `console.care.care.documents.status.${s}`,
                s[0]!.toUpperCase() + s.slice(1),
              ),
            })),
            value: status,
            onChange: setStatus,
            match: (r, v) => v === ALL || r.effectiveStatus === v,
          },
        ]}
        bulkActions={[
          {
            id: "cancel",
            label: t("console.care.care.documents.cancelRequest"),
            tone: "danger",
            confirm: (picked) =>
              bulkConfirm(
                t,
                t("console.care.care.documents.cancelRequest"),
                picked.filter((r) => r.effectiveStatus === "pending").length,
                "danger",
              ),
            onAction: (picked) =>
              runBulk(t, picked, (r) => cancel.mutateAsync({ requestId: r.id }), {
                applies: (r) => r.effectiveStatus === "pending",
              }),
          },
        ]}
        getRowId={(r) => r.id}
        resource={resource}
        rowActions={[
          {
            id: "view",
            label: t("console.care.care.documents.view"),
            onAction: (r) => setViewing(r.id),
          },
          {
            id: "cancel",
            label: t("console.care.care.documents.cancelRequest"),
            tone: "danger",
            confirm: (r) => ({
              title: t("console.care.care.documents.cancelTitle"),
              body: t("console.care.care.documents.cancelBody", {
                form: r.templateTitle,
                athlete: r.athleteName,
              }),
              confirmLabel: t("console.care.care.documents.cancelRequest"),
              tone: "danger",
            }),
            onAction: async (r) => {
              try {
                await cancel.mutateAsync({ requestId: r.id });
                notify.success(t("console.care.care.documents.requestCancelled"));
              } catch (e) {
                notify.apiError(e);
              }
            },
          },
        ]}
        searchPlaceholder={t("console.care.care.documents.searchSignatures")}
        onView={(r) => setViewing(r.id)}
      />
      <SendDrawer isOpen={sending} onDone={() => setSending(false)} />
      <OverlaySheet
        ariaLabel={t("console.care.care.documents.signature")}
        isOpen={viewing !== null}
        size="lg"
        onOpenChange={(o) => !o && setViewing(null)}
      >
        {viewing ? <SignatureDetail id={viewing} /> : null}
      </OverlaySheet>
    </div>
  );
}

const TRAIL_LABEL = {
  sent: "console.care.care.documents.trail.sent",
  waiting: "console.care.care.documents.trail.waiting",
  signed: "console.care.care.documents.trail.signed",
  declined: "console.care.care.documents.trail.declined",
  expired: "console.care.care.documents.trail.expired",
  cancelled: "console.care.care.documents.trail.cancelled",
} as const;

/** Sent, then how it ended, as the server returns it. Each step has an icon and a word. */
function SignatureTrail({ d }: { d: SignatureRequestView }) {
  const t = useT();
  const steps = signatureTrail(d);
  return (
    <ol aria-label={t("console.care.care.documents.trail.label")} className="space-y-2">
      {steps.map((s) => {
        const Icon =
          s.state === "stopped" ? CircleXmark : s.state === "current" ? Clock : CircleCheck;
        return (
          <li key={s.id} className="flex items-start gap-2">
            <Icon
              aria-hidden
              className={`mt-0.5 size-4 shrink-0 ${s.state === "stopped" ? "text-danger" : s.state === "current" ? "text-muted" : "text-success"}`}
            />
            <span className="type-small min-w-0">
              <span className="font-medium">{t(TRAIL_LABEL[s.id])}</span>
              {s.at ? <span className="text-muted"> · {formatWhen(s.at)}</span> : null}
              {s.detail ? <span className="block text-muted">{s.detail}</span> : null}
            </span>
          </li>
        );
      })}
    </ol>
  );
}

function SignatureDetail({ id }: { id: Id<"signatureRequest"> }) {
  const t = useT();
  const q = useSignatureRequest(id);
  const d = q.data;
  return (
    <ResourceDrawer
      cancelLabel={t("console.care.care.documents.close")}
      meta={d ? <SignaturePill status={d.effectiveStatus} /> : null}
      subtitle={
        d
          ? t("console.care.care.documents.athleteVersion", {
              athlete: d.athleteName,
              version: d.templateVersion,
            })
          : undefined
      }
      title={d?.templateTitle ?? t("console.care.care.documents.colForm")}
    >
      {d ? (
        <div className="space-y-5">
          <SignatureTrail d={d} />
          <Facts
            items={[
              {
                label: t("console.care.care.documents.sentBy"),
                value: `${d.requestedByName} · ${formatWhen(d.requestedAt)}`,
              },
              {
                label: t("console.care.care.documents.colSigners"),
                value: d.signerNames.join(", "),
              },
              { label: t("console.care.care.documents.due"), value: d.dueOn ?? "—" },
              {
                label: t("console.care.care.documents.validUntil"),
                value:
                  d.validUntil ??
                  (d.signature ? t("console.care.care.documents.untilFormChanges") : "—"),
              },
              {
                label: t("console.care.care.documents.fingerprint"),
                value: (
                  <code className="type-caption [overflow-wrap:anywhere]">{d.documentHash}</code>
                ),
              },
              ...(d.declineReason
                ? [
                    {
                      label: t("console.care.care.documents.declinedBecause"),
                      value: d.declineReason,
                    },
                  ]
                : []),
            ]}
          />
          {d.signature ? (
            <Card className="space-y-2 p-4">
              <p className="type-label text-muted">{t("console.care.care.documents.signature")}</p>
              <svg
                aria-label={t("console.care.care.documents.signatureOf", {
                  name: d.signature.signerName,
                })}
                className="h-24 w-full"
                preserveAspectRatio="xMinYMid meet"
                role="img"
                viewBox="0 0 300 100"
              >
                <path
                  d={d.signature.drawnSvgPath}
                  fill="none"
                  stroke="currentColor"
                  strokeWidth={2.2}
                />
              </svg>
              <p className="type-small">
                {t("console.care.care.documents.typedName", { name: d.signature.typedName })} ·{" "}
                {d.signature.signerName} · {formatWhen(d.signature.signedAt)}
              </p>
            </Card>
          ) : null}
          <div>
            <p className="type-label mb-1 text-muted">
              {t("console.care.care.documents.textSigned")}
            </p>
            <p className="whitespace-pre-wrap type-small">{d.text}</p>
          </div>
        </div>
      ) : null}
    </ResourceDrawer>
  );
}

function SendDrawer({ isOpen, onDone }: { isOpen: boolean; onDone: () => void }) {
  const t = useT();
  return (
    <OverlaySheet
      ariaLabel={t("console.care.care.documents.sendForSignature")}
      isOpen={isOpen}
      size="md"
      onOpenChange={(o) => !o && onDone()}
    >
      {isOpen ? <SendBody onDone={onDone} /> : null}
    </OverlaySheet>
  );
}

function SendBody({ onDone }: { onDone: () => void }) {
  const t = useT();
  const templates = useDocumentTemplates();
  const athletes = useAdminAthletes();
  const send = useSendForSignature();
  const [templateId, setTemplateId] = useState("");
  const [athleteIds, setAthleteIds] = useState<string[]>([]);
  const [dueOn, setDueOn] = useState("");
  const [shown, setShown] = useState(false);
  const error = !templateId
    ? t("console.care.care.documents.chooseForm")
    : athleteIds.length === 0
      ? t("console.care.care.documents.chooseAthlete")
      : undefined;
  const id = "send-for-signature";
  return (
    <ResourceDrawer
      primary={{
        label: t("console.care.care.documents.send"),
        form: id,
        isPending: send.isPending,
      }}
      subtitle={t("console.care.care.documents.sendSubtitle")}
      title={t("console.care.care.documents.sendForSignature")}
    >
      <OverlayForm
        id={id}
        isDirty={!!templateId || athleteIds.length > 0}
        onSubmit={async () => {
          setShown(true);
          if (error) return;
          try {
            const r = await send.mutateAsync({
              templateId: templateId as Id<"documentTemplate">,
              athleteIds: athleteIds as Id<"athlete">[],
              dueOn: dueOn || null,
            });
            notify.success(
              `${t("console.care.care.documents.sentToFamilies", { count: r.sent.length })}${r.skipped.length ? ` · ${t("console.care.care.documents.skipped", { count: r.skipped.length, reason: r.skipped[0]!.reason.toLowerCase() })}` : ""}`,
            );
            onDone();
          } catch (e) {
            notify.apiError(e);
          }
        }}
      >
        <div className="space-y-4">
          <Bound
            field={{
              name: "template",
              label: t("console.care.care.documents.colForm"),
              kind: "select",
              required: true,
              options: (templates.data ?? []).map((tpl) => ({
                id: tpl.id,
                label: `${tpl.title} (v${tpl.version})`,
              })),
            }}
            value={templateId}
            onChange={(v) => setTemplateId(String(v ?? ""))}
          />
          <Bound
            error={shown ? error : undefined}
            field={{
              name: "athletes",
              label: t("console.care.care.documents.athletes"),
              kind: "multiselect",
              required: true,
              options: (athletes.data ?? []).map((a) => ({
                id: a.athlete.id,
                label: `${a.athlete.firstName} ${a.athlete.lastName}`,
              })),
            }}
            value={athleteIds}
            onChange={(v) => setAthleteIds(Array.isArray(v) ? (v as string[]) : [])}
          />
          <Bound
            field={{ name: "due", label: t("console.care.care.documents.signBy"), kind: "date" }}
            value={dueOn}
            onChange={(v) => setDueOn(String(v ?? ""))}
          />
        </div>
      </OverlayForm>
    </ResourceDrawer>
  );
}

// --- templates -------------------------------------------------------------------------------

function TemplatesTab({ canEdit }: { canEdit: boolean }) {
  const tr = useT();
  const templates = useDocumentTemplates(true);
  const [editing, setEditing] = useState<TemplateView | "new" | null>(null);
  return (
    <div className="space-y-3">
      {canEdit ? (
        <div className="flex justify-end">
          <Button size="sm" variant="primary" onPress={() => setEditing("new")}>
            {tr("console.care.care.documents.newTemplate")}
          </Button>
        </div>
      ) : null}
      <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
        {(templates.data ?? []).map((t) => (
          <Card key={t.id} className="space-y-2 p-4">
            <div className="flex items-start justify-between gap-2">
              <div>
                <p className="font-medium">{t.title}</p>
                <p className="type-small text-muted">
                  {tr.dynamic(
                    `console.care.care.documents.templateKind.${t.kind}`,
                    TEMPLATE_KINDS[t.kind].label,
                  )}{" "}
                  · v{t.version} ·{" "}
                  {t.validForMonths
                    ? tr("console.care.care.documents.validMonths", { count: t.validForMonths })
                    : tr("console.care.care.documents.validUntilChanged")}
                </p>
              </div>
              <FileText aria-hidden className="size-4 text-muted" />
            </div>
            <p className="type-small line-clamp-3 text-muted">{t.body}</p>
            <div className="flex flex-wrap gap-1.5">
              {t.requiredForRegistration ? (
                <Chip size="sm" variant="soft">
                  <Chip.Label>
                    {tr("console.care.care.documents.requiredAtRegistration")}
                  </Chip.Label>
                </Chip>
              ) : null}
              {t.status === "archived" ? (
                <LifecycleChip
                  label={tr("console.care.care.documents.archived")}
                  status="archived"
                />
              ) : null}
              <Chip size="sm" variant="soft">
                <Chip.Label>
                  {tr("console.care.care.documents.signedOfSent", {
                    signed: t.stats.signed,
                    sent: t.stats.sent,
                  })}
                </Chip.Label>
              </Chip>
            </div>
            {t.canEdit ? (
              <Button size="sm" variant="secondary" onPress={() => setEditing(t)}>
                {tr("console.care.care.documents.edit")}
              </Button>
            ) : null}
          </Card>
        ))}
      </div>
      <OverlaySheet
        ariaLabel={tr("console.care.care.documents.template")}
        isOpen={editing !== null}
        size="lg"
        onOpenChange={(o) => !o && setEditing(null)}
      >
        {editing ? (
          <TemplateForm t={editing === "new" ? null : editing} onDone={() => setEditing(null)} />
        ) : null}
      </OverlaySheet>
    </div>
  );
}

function TemplateForm({ t, onDone }: { t: TemplateView | null; onDone: () => void }) {
  const tr = useT();
  const save = useSaveDocumentTemplate();
  const [kind, setKind] = useState<TemplateKind>(t?.kind ?? "waiver");
  const [title, setTitle] = useState(t?.title ?? "");
  const [body, setBody] = useState(t?.body ?? "");
  const [months, setMonths] = useState<string>(t?.validForMonths ? String(t.validForMonths) : "");
  const [required, setRequired] = useState(t?.requiredForRegistration ?? false);
  const [archived, setArchived] = useState(t?.status === "archived");
  const [shown, setShown] = useState(false);
  const bodyRef = useRef<HTMLDivElement>(null);
  /** Apply a formatting edit at the textarea's selection, then put the cursor back. */
  const edit = (fn: (body: string, start: number, end: number) => TemplateEdit) => {
    const el = bodyRef.current?.querySelector("textarea");
    const r = fn(body, el?.selectionStart ?? body.length, el?.selectionEnd ?? body.length);
    setBody(r.body);
    requestAnimationFrame(() => {
      el?.focus();
      el?.setSelectionRange(r.start, r.end);
    });
  };
  const draft = {
    kind,
    title,
    body,
    validForMonths: months ? Number(months) : null,
    requiredForRegistration: required,
  };
  const error = validateTemplate(draft) ?? undefined;
  const id = "template-form";
  return (
    <ResourceDrawer
      primary={{
        label: t
          ? tr("console.care.care.documents.save")
          : tr("console.care.care.documents.create"),
        form: id,
        isPending: save.isPending,
      }}
      subtitle={
        t
          ? tr("console.care.care.documents.editSubtitle")
          : tr("console.care.care.documents.newSubtitle", {
              athlete: "{athlete}",
              academy: "{academy}",
            })
      }
      title={
        t
          ? tr("console.care.care.documents.editTitle", { title: t.title })
          : tr("console.care.care.documents.newTemplate")
      }
    >
      <OverlayForm
        id={id}
        isDirty={!!title || !!body}
        onSubmit={async () => {
          setShown(true);
          if (error) return;
          try {
            const r = await save.mutateAsync({
              ...draft,
              ...(t ? { templateId: t.id } : {}),
              status: archived ? "archived" : "active",
            });
            notify.success(
              t && r.version > t.version
                ? tr("console.care.care.documents.savedAsVersion", { version: r.version })
                : tr("console.care.care.documents.templateSaved"),
            );
            onDone();
          } catch (e) {
            notify.apiError(e);
          }
        }}
      >
        <div className="space-y-4">
          <Bound
            field={{
              name: "kind",
              label: tr("console.care.care.documents.kind"),
              kind: "select",
              options: (Object.keys(TEMPLATE_KINDS) as TemplateKind[]).map((k) => ({
                id: k,
                label: tr.dynamic(
                  `console.care.care.documents.templateKind.${k}`,
                  TEMPLATE_KINDS[k].label,
                ),
              })),
            }}
            value={kind}
            onChange={(v) => setKind((v as TemplateKind) ?? "waiver")}
          />
          <Bound
            field={{
              name: "title",
              label: tr("console.care.care.documents.titleField"),
              kind: "text",
              required: true,
            }}
            value={title}
            onChange={(v) => setTitle(String(v ?? ""))}
          />
          <div ref={bodyRef}>
            <Bound
              field={{
                name: "body",
                label: tr("console.care.care.documents.textField"),
                kind: "textarea",
                required: true,
              }}
              value={body}
              onChange={(v) => setBody(String(v ?? ""))}
            />
          </div>
          <div
            aria-label={tr("console.care.care.documents.formatting")}
            className="flex flex-wrap items-center gap-1.5"
            role="toolbar"
          >
            <Button
              size="sm"
              variant="ghost"
              onPress={() => edit((b, s, e) => toggleLinePrefix(b, s, e, "# "))}
            >
              {tr("console.care.care.documents.formatHeading")}
            </Button>
            <Button
              size="sm"
              variant="ghost"
              onPress={() => edit((b, s, e) => toggleLinePrefix(b, s, e, "- "))}
            >
              {tr("console.care.care.documents.formatBullet")}
            </Button>
            <Button size="sm" variant="ghost" onPress={() => edit(toggleBold)}>
              {tr("console.care.care.documents.formatBold")}
            </Button>
            <span className="type-small ms-2 text-muted">
              {tr("console.care.care.documents.insertVariable")}
            </span>
            {TEMPLATE_VARIABLES.map((v) => (
              <Button
                key={v}
                size="sm"
                variant="ghost"
                onPress={() => edit((b, s, e) => insertAtSelection(b, s, e, `{${v}}`))}
              >
                {tr.dynamic(`console.care.care.documents.variable.${v}`, `{${v}}`)}
              </Button>
            ))}
          </div>
          <p className="type-small text-muted">{tr("console.care.care.documents.formatHint")}</p>
          <TemplatePreview title={title} body={body} />
          {t ? (
            <TemplateVersions
              currentVersion={t.version}
              templateId={t.id}
              onRestore={(v) => {
                setTitle(v.title);
                setBody(v.body);
                setMonths(v.validForMonths ? String(v.validForMonths) : "");
                setRequired(v.requiredForRegistration);
                notify.success(
                  tr("console.care.care.documents.restoredVersion", { version: v.version }),
                );
              }}
            />
          ) : null}
          <Bound
            field={{
              name: "months",
              help: fieldHelp("documentType", "months"),
              label: tr("console.care.care.documents.validFor"),
              kind: "number",
              min: 1,
              max: 60,
              description: tr("console.care.care.documents.validForHint"),
            }}
            value={months}
            onChange={(v) => setMonths(v === null || v === undefined ? "" : String(v))}
          />
          <Bound
            field={{
              name: "required",
              help: fieldHelp("documentType", "required"),
              label: tr("console.care.care.documents.requiredAtRegistration"),
              kind: "switch",
            }}
            value={required}
            onChange={(v) => setRequired(!!v)}
          />
          {t ? (
            <Bound
              field={{
                name: "archived",
                label: tr("console.care.care.documents.archived"),
                kind: "switch",
              }}
              value={archived}
              onChange={(v) => setArchived(!!v)}
            />
          ) : null}
          {shown && error ? <p className="type-small text-danger">{error}</p> : null}
        </div>
      </OverlayForm>
    </ResourceDrawer>
  );
}

/** The form as a family reads it: the academy's name and logo, sample names filled in. */
function TemplatePreview({ title, body }: { title: string; body: string }) {
  const tr = useT();
  const { branding } = useTenant();
  const academy = branding?.name ?? "";
  const text = fillTemplate(body, {
    athlete: tr("console.care.care.documents.sampleAthlete"),
    academy,
  });
  return (
    <section aria-label={tr("console.care.care.documents.preview")} className="space-y-2">
      <div>
        <p className="font-medium">{tr("console.care.care.documents.preview")}</p>
        <p className="type-small text-muted">{tr("console.care.care.documents.previewHint")}</p>
      </div>
      <Card className="space-y-3 border-s-4 border-accent p-4">
        <div className="flex items-center gap-2">
          {branding?.logoUrl ? (
            <img alt="" className="size-8 rounded-surface object-contain" src={branding.logoUrl} />
          ) : null}
          <span className="type-small text-muted">{academy}</span>
        </div>
        <p className="font-heading type-body-lg">{title}</p>
        <TemplateText text={text} />
      </Card>
    </section>
  );
}

/** A filled template body in the ADR 0031 format (headings, bullets, bold). */
function TemplateText({ text }: { text: string }) {
  const inline = (runs: TemplateInline[]) =>
    runs.map((r, i) =>
      r.bold ? <strong key={i}>{r.text}</strong> : <span key={i}>{r.text}</span>,
    );
  return (
    <div className="type-small space-y-2">
      {templateBlocks(text).map((b, i) =>
        b.kind === "heading" ? (
          <p key={i} className="font-heading type-body">
            {inline(b.inline)}
          </p>
        ) : b.kind === "list" ? (
          <ul key={i} className="list-disc space-y-1 ps-5">
            {b.items.map((item, j) => (
              <li key={j}>{inline(item)}</li>
            ))}
          </ul>
        ) : (
          <p key={i} className="whitespace-pre-wrap">
            {inline(b.inline)}
          </p>
        ),
      )}
    </div>
  );
}

/** Saved versions, newest first; "Use this text" loads one into the form (saving makes a new version). */
function TemplateVersions({
  templateId,
  currentVersion,
  onRestore,
}: {
  templateId: Id<"documentTemplate">;
  currentVersion: number;
  onRestore: (v: TemplateVersionView) => void;
}) {
  const tr = useT();
  const versions = useDocumentTemplateVersions(templateId);
  if (!versions.data?.length) return null;
  return (
    <section aria-label={tr("console.care.care.documents.versions")} className="space-y-2">
      <p className="font-medium">{tr("console.care.care.documents.versions")}</p>
      <ul className="divide-y divide-default rounded-surface border border-default">
        {versions.data.map((v) => (
          <li key={v.version} className="flex items-center justify-between gap-2 p-3">
            <div className="min-w-0">
              <p className="truncate">{v.title}</p>
              <p className="type-small text-muted">
                {tr("console.care.care.documents.versionLine", {
                  version: v.version,
                  date: formatWhen(v.createdAt),
                  signed: v.signed,
                  sent: v.sent,
                })}
              </p>
            </div>
            {v.version === currentVersion ? (
              <Chip size="sm" variant="soft">
                <Chip.Label>{tr("console.care.care.documents.currentVersion")}</Chip.Label>
              </Chip>
            ) : (
              <Button size="sm" variant="secondary" onPress={() => onRestore(v)}>
                {tr("console.care.care.documents.restoreVersion")}
              </Button>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
