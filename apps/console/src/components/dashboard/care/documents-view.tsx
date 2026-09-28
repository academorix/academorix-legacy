import type { QueueDocument, SignatureRequestView, TemplateView } from "@academorix/api";
import {
  documentsKeys,
  useAdminAthletes,
  useApi,
  useCancelSignatureRequest,
  useDocumentQueue,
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
  REJECTION_REASONS,
  REVIEW_STATE_LABELS,
  TEMPLATE_KINDS,
  validateTemplate,
  type DocumentReviewState,
  type Id,
  type TemplateKind,
} from "@academorix/domain";
import { Bell, CircleCheck, CircleXmark, FileText } from "@gravity-ui/icons";
import { Button, Card, Chip, Tabs, toast } from "@heroui/react";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { useNavigate, useSearchParams } from "react-router";

import { Bound, errorText, Facts, NoAccess, NotePrompt } from "../commerce/kit";
import { ResourceTable, useResource, type ResourceColumn, type RowAction } from "../crud";
import { OverlayForm, OverlaySheet, ResourceDrawer } from "../drawer";
import { ALL } from "../filters";
import { PageShell } from "../layout";
import { StatTile } from "../ui";
import { formatWhen, ReviewPill, SignaturePill, useCareCan } from "./kit";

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
  const [params, setParams] = useSearchParams();
  const tab = (params.get("tab") as Tab | null) ?? "queue";
  const canReview = useCareCan("documents.manage");
  const canSend = useCareCan("documents.signatures.send");
  const canTemplates = useCareCan("documents.templates.manage");
  const queue = useDocumentQueue({}, canReview);
  const c = queue.data?.counts;

  if (!canReview && !canSend)
    return (
      <PageShell title="Documents & forms" variant="list">
        <NoAccess what="documents" />
      </PageShell>
    );

  return (
    <PageShell
      description="Verify uploads, chase expiring documents, and collect e-signatures on waivers and consent forms."
      title="Documents & forms"
      variant="list"
    >
      {c ? (
        <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-5">
          <StatTile label="Waiting for review" value={c.pending} />
          <StatTile label="Returned to families" value={c.rejected} />
          <StatTile label="Verified" value={c.verified} />
          <StatTile
            detail={c.expiring ? "within 30 days" : undefined}
            label="Expiring"
            tone={c.expiring ? "warning" : undefined}
            value={c.expiring}
          />
          <StatTile label="Expired" tone={c.expired ? "danger" : undefined} value={c.expired} />
        </div>
      ) : null}
      <Tabs
        selectedKey={tab}
        onSelectionChange={(k) =>
          setParams(k === "queue" ? {} : { tab: String(k) }, { replace: true })
        }
      >
        <Tabs.ListContainer>
          <Tabs.List aria-label="Documents views">
            {canReview ? (
              <Tabs.Tab id="queue">
                Verification queue
                <Tabs.Indicator />
              </Tabs.Tab>
            ) : null}
            {canReview ? (
              <Tabs.Tab id="expiring">
                Expiring
                <Tabs.Indicator />
              </Tabs.Tab>
            ) : null}
            <Tabs.Tab id="signatures">
              Signatures
              <Tabs.Indicator />
            </Tabs.Tab>
            <Tabs.Tab id="templates">
              Templates
              <Tabs.Indicator />
            </Tabs.Tab>
          </Tabs.List>
        </Tabs.ListContainer>
        {canReview ? (
          <Tabs.Panel className="pt-4" id="queue">
            <QueueTab />
          </Tabs.Panel>
        ) : null}
        {canReview ? (
          <Tabs.Panel className="pt-4" id="expiring">
            <QueueTab expiring />
          </Tabs.Panel>
        ) : null}
        <Tabs.Panel className="pt-4" id="signatures">
          <SignaturesTab canSend={canSend} />
        </Tabs.Panel>
        <Tabs.Panel className="pt-4" id="templates">
          <TemplatesTab canEdit={canTemplates} />
        </Tabs.Panel>
      </Tabs>
    </PageShell>
  );
}

// --- verification queue ---------------------------------------------------------------------

const QUEUE_COLUMNS: readonly ResourceColumn<QueueDocument>[] = [
  {
    id: "doc",
    header: "Document",
    isPrimary: true,
    value: (d) => `${d.athleteName} ${d.label ?? d.typeLabel}`,
    cell: (d) => (
      <span>
        <span className="font-medium">{d.label ?? d.typeLabel}</span>
        <span className="type-small block text-muted">
          {d.athleteName}
          {d.numberMasked ? ` · ${d.numberMasked}` : ""}
          {d.file ? ` · ${d.file.name}` : " · no file yet"}
        </span>
      </span>
    ),
  },
  {
    id: "state",
    header: "Review",
    card: "status",
    sortable: true,
    value: (d) => d.state,
    cell: (d) => <ReviewPill state={d.state} />,
  },
  {
    id: "expiry",
    header: "Expires",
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
            ? ` (${d.daysToExpiry < 0 ? "expired" : `${d.daysToExpiry}d`})`
            : ""}
        </span>
      ) : (
        <span className="text-muted">—</span>
      ),
  },
  { id: "uploaded", header: "Added by", card: "field", value: (d) => d.uploadedByName },
  {
    id: "note",
    header: "Note",
    value: (d) =>
      d.rejection?.reason ?? (d.verifiedByName ? `Verified by ${d.verifiedByName}` : ""),
    cell: (d) => (
      <span className="type-small text-muted">
        {d.rejection
          ? `${d.rejection.reason} — ${d.rejectedByName}`
          : d.verifiedByName
            ? `Verified by ${d.verifiedByName}`
            : "—"}
      </span>
    ),
  },
];

function QueueTab({ expiring = false }: { expiring?: boolean }) {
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
  const [rejecting, setRejecting] = useState<QueueDocument | null>(null);
  const actions: RowAction<QueueDocument>[] = [
    {
      id: "verify",
      label: "Verify",
      icon: <CircleCheck aria-hidden className="size-4" />,
      onAction: async (d) => {
        if (d.state === "verified") return;
        try {
          await verify.mutateAsync({ documentId: d.id });
          toast.success(`${d.label ?? d.typeLabel} verified`);
        } catch (e) {
          toast.danger(errorText(e));
        }
      },
    },
    {
      id: "reject",
      label: "Reject…",
      tone: "danger",
      icon: <CircleXmark aria-hidden className="size-4" />,
      onAction: (d) => setRejecting(d),
    },
    {
      id: "open",
      label: "Open athlete",
      onAction: (d) => void navigate(`/athletes/${d.athleteId}`),
    },
  ];
  return (
    <div className="space-y-3">
      {expiring ? (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="type-small text-muted">
            Guardians are reminded 30, 14 and 7 days before expiry and on the day — once each.
          </p>
          <Button
            isPending={reminders.isPending}
            size="sm"
            variant="secondary"
            onPress={async () => {
              try {
                const r = await reminders.mutateAsync({});
                toast.success(
                  r.sent
                    ? `${r.sent} reminder${r.sent === 1 ? "" : "s"} sent for ${r.documents} document${r.documents === 1 ? "" : "s"}`
                    : "No reminders due today",
                );
              } catch (e) {
                toast.danger(errorText(e));
              }
            }}
          >
            <Bell aria-hidden className="size-4" />
            Send reminders now
          </Button>
        </div>
      ) : null}
      <ResourceTable
        ariaLabel={expiring ? "Expiring documents" : "Document verification queue"}
        columns={QUEUE_COLUMNS}
        csvFilename={expiring ? "expiring-documents" : "document-queue"}
        empty={{
          title: expiring ? "Nothing expiring" : "Nothing to review",
          description: "You're all caught up.",
          pictogram: "attendance",
        }}
        filters={[
          {
            id: "state",
            label: "Review",
            allLabel: "Any state",
            options: (["pending", "rejected", "verified"] as DocumentReviewState[]).map((s) => ({
              id: s,
              label: REVIEW_STATE_LABELS[s],
            })),
            value: state,
            onChange: setState,
            match: (d, v) => v === ALL || d.state === v,
          },
        ]}
        getRowId={(d) => d.id}
        resource={resource}
        rowActions={actions}
        searchPlaceholder="Athlete or document"
        onView={(d) => void navigate(`/athletes/${d.athleteId}`)}
      />
      <NotePrompt
        required
        confirmLabel="Return to the family"
        description={
          <>
            The family sees this reason and uploads a new copy in the app. Common reasons:{" "}
            {REJECTION_REASONS.slice(0, 3).join("; ")}.
          </>
        }
        isOpen={rejecting !== null}
        label="Why is it rejected?"
        title={`Reject ${rejecting ? (rejecting.label ?? rejecting.typeLabel).toLowerCase() : "document"}`}
        tone="danger"
        onOpenChange={(o) => !o && setRejecting(null)}
        onSubmit={async (reason) => {
          try {
            await reject.mutateAsync({ documentId: rejecting!.id, reason });
            toast.success("Returned to the family");
          } catch (e) {
            toast.danger(errorText(e));
          }
        }}
      />
    </div>
  );
}

// --- signatures ------------------------------------------------------------------------------

const SIG_COLUMNS: readonly ResourceColumn<SignatureRequestView>[] = [
  {
    id: "form",
    header: "Form",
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
    header: "Status",
    card: "status",
    sortable: true,
    value: (r) => r.effectiveStatus,
    cell: (r) => <SignaturePill status={r.effectiveStatus} />,
  },
  { id: "signers", header: "Signers", card: "field", value: (r) => r.signerNames.join(", ") },
  {
    id: "signed",
    header: "Signed",
    sortable: true,
    value: (r) => r.signature?.signedAt ?? "",
    cell: (r) =>
      r.signature ? `${r.signature.signerName} · ${formatWhen(r.signature.signedAt)}` : "—",
  },
  {
    id: "sent",
    header: "Sent",
    sortable: true,
    value: (r) => r.requestedAt,
    cell: (r) => formatWhen(r.requestedAt),
  },
];

function SignaturesTab({ canSend }: { canSend: boolean }) {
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
            Send for signature
          </Button>
        </div>
      ) : null}
      <ResourceTable
        ariaLabel="Signature requests"
        columns={SIG_COLUMNS}
        csvFilename="signature-requests"
        empty={{ title: "No forms sent yet", pictogram: "report" }}
        filters={[
          {
            id: "status",
            label: "Status",
            allLabel: "Any status",
            options: ["pending", "signed", "declined", "expired", "cancelled"].map((s) => ({
              id: s,
              label: s[0]!.toUpperCase() + s.slice(1),
            })),
            value: status,
            onChange: setStatus,
            match: (r, v) => v === ALL || r.effectiveStatus === v,
          },
        ]}
        getRowId={(r) => r.id}
        resource={resource}
        rowActions={[
          { id: "view", label: "View", onAction: (r) => setViewing(r.id) },
          {
            id: "cancel",
            label: "Cancel request",
            tone: "danger",
            confirm: (r) => ({
              title: "Cancel this request?",
              body: `${r.templateTitle} for ${r.athleteName}. The family can no longer sign it.`,
              confirmLabel: "Cancel request",
              tone: "danger",
            }),
            onAction: async (r) => {
              try {
                await cancel.mutateAsync({ requestId: r.id });
                toast.success("Request cancelled");
              } catch (e) {
                toast.danger(errorText(e));
              }
            },
          },
        ]}
        searchPlaceholder="Form or athlete"
        onView={(r) => setViewing(r.id)}
      />
      <SendDrawer isOpen={sending} onDone={() => setSending(false)} />
      <OverlaySheet
        ariaLabel="Signature"
        isOpen={viewing !== null}
        size="lg"
        onOpenChange={(o) => !o && setViewing(null)}
      >
        {viewing ? <SignatureDetail id={viewing} /> : null}
      </OverlaySheet>
    </div>
  );
}

function SignatureDetail({ id }: { id: Id<"signatureRequest"> }) {
  const q = useSignatureRequest(id);
  const d = q.data;
  return (
    <ResourceDrawer
      cancelLabel="Close"
      meta={d ? <SignaturePill status={d.effectiveStatus} /> : null}
      subtitle={d ? `${d.athleteName} · version ${d.templateVersion}` : undefined}
      title={d?.templateTitle ?? "Form"}
    >
      {d ? (
        <div className="space-y-5">
          <Facts
            items={[
              { label: "Sent by", value: `${d.requestedByName} · ${formatWhen(d.requestedAt)}` },
              { label: "Signers", value: d.signerNames.join(", ") },
              { label: "Due", value: d.dueOn ?? "—" },
              {
                label: "Valid until",
                value: d.validUntil ?? (d.signature ? "Until the form changes" : "—"),
              },
              {
                label: "Document fingerprint (SHA-256)",
                value: <code className="text-xs [overflow-wrap:anywhere]">{d.documentHash}</code>,
              },
              ...(d.declineReason ? [{ label: "Declined because", value: d.declineReason }] : []),
            ]}
          />
          {d.signature ? (
            <Card className="space-y-2 p-4">
              <p className="type-label text-muted">Signature</p>
              <svg
                aria-label={`Signature of ${d.signature.signerName}`}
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
                Typed name “{d.signature.typedName}” · {d.signature.signerName} ·{" "}
                {formatWhen(d.signature.signedAt)}
              </p>
            </Card>
          ) : null}
          <div>
            <p className="type-label mb-1 text-muted">Text signed</p>
            <p className="whitespace-pre-wrap text-sm">{d.text}</p>
          </div>
        </div>
      ) : null}
    </ResourceDrawer>
  );
}

function SendDrawer({ isOpen, onDone }: { isOpen: boolean; onDone: () => void }) {
  return (
    <OverlaySheet
      ariaLabel="Send for signature"
      isOpen={isOpen}
      size="md"
      onOpenChange={(o) => !o && onDone()}
    >
      {isOpen ? <SendBody onDone={onDone} /> : null}
    </OverlaySheet>
  );
}

function SendBody({ onDone }: { onDone: () => void }) {
  const templates = useDocumentTemplates();
  const athletes = useAdminAthletes();
  const send = useSendForSignature();
  const [templateId, setTemplateId] = useState("");
  const [athleteIds, setAthleteIds] = useState<string[]>([]);
  const [dueOn, setDueOn] = useState("");
  const [shown, setShown] = useState(false);
  const error = !templateId
    ? "Choose a form"
    : athleteIds.length === 0
      ? "Choose at least one athlete"
      : undefined;
  const id = "send-for-signature";
  return (
    <ResourceDrawer
      primary={{ label: "Send", form: id, isPending: send.isPending }}
      subtitle="Each athlete's guardians get it in the app; any one of them can sign."
      title="Send for signature"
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
            toast.success(
              `Sent to ${r.sent.length} famil${r.sent.length === 1 ? "y" : "ies"}${r.skipped.length ? ` · ${r.skipped.length} skipped (${r.skipped[0]!.reason.toLowerCase()})` : ""}`,
            );
            onDone();
          } catch (e) {
            toast.danger(errorText(e));
          }
        }}
      >
        <div className="space-y-4">
          <Bound
            field={{
              name: "template",
              label: "Form",
              kind: "select",
              required: true,
              options: (templates.data ?? []).map((t) => ({
                id: t.id,
                label: `${t.title} (v${t.version})`,
              })),
            }}
            value={templateId}
            onChange={(v) => setTemplateId(String(v ?? ""))}
          />
          <Bound
            error={shown ? error : undefined}
            field={{
              name: "athletes",
              label: "Athletes",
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
            field={{ name: "due", label: "Sign by (optional)", kind: "date" }}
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
  const templates = useDocumentTemplates(true);
  const [editing, setEditing] = useState<TemplateView | "new" | null>(null);
  return (
    <div className="space-y-3">
      {canEdit ? (
        <div className="flex justify-end">
          <Button size="sm" variant="primary" onPress={() => setEditing("new")}>
            New template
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
                  {TEMPLATE_KINDS[t.kind].label} · v{t.version} ·{" "}
                  {t.validForMonths ? `valid ${t.validForMonths} months` : "valid until changed"}
                </p>
              </div>
              <FileText aria-hidden className="size-4 text-muted" />
            </div>
            <p className="type-small line-clamp-3 text-muted">{t.body}</p>
            <div className="flex flex-wrap gap-1.5">
              {t.requiredForRegistration ? (
                <Chip size="sm" variant="soft">
                  <Chip.Label>Required at registration</Chip.Label>
                </Chip>
              ) : null}
              {t.status === "archived" ? (
                <Chip size="sm" variant="soft">
                  <Chip.Label>Archived</Chip.Label>
                </Chip>
              ) : null}
              <Chip size="sm" variant="soft">
                <Chip.Label>
                  {t.stats.signed}/{t.stats.sent} signed
                </Chip.Label>
              </Chip>
            </div>
            {t.canEdit ? (
              <Button size="sm" variant="secondary" onPress={() => setEditing(t)}>
                Edit
              </Button>
            ) : null}
          </Card>
        ))}
      </div>
      <OverlaySheet
        ariaLabel="Template"
        isOpen={editing !== null}
        size="md"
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
  const save = useSaveDocumentTemplate();
  const [kind, setKind] = useState<TemplateKind>(t?.kind ?? "waiver");
  const [title, setTitle] = useState(t?.title ?? "");
  const [body, setBody] = useState(t?.body ?? "");
  const [months, setMonths] = useState<string>(t?.validForMonths ? String(t.validForMonths) : "");
  const [required, setRequired] = useState(t?.requiredForRegistration ?? false);
  const [archived, setArchived] = useState(t?.status === "archived");
  const [shown, setShown] = useState(false);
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
      primary={{ label: t ? "Save" : "Create", form: id, isPending: save.isPending }}
      subtitle={
        t
          ? "Changing the title or text makes a new version; signed copies keep theirs."
          : "Use {athlete} and {academy} — they're filled in when a guardian signs."
      }
      title={t ? `Edit ${t.title}` : "New template"}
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
            toast.success(
              t && r.version > t.version ? `Saved as version ${r.version}` : "Template saved",
            );
            onDone();
          } catch (e) {
            toast.danger(errorText(e));
          }
        }}
      >
        <div className="space-y-4">
          <Bound
            field={{
              name: "kind",
              label: "Kind",
              kind: "select",
              options: (Object.keys(TEMPLATE_KINDS) as TemplateKind[]).map((k) => ({
                id: k,
                label: TEMPLATE_KINDS[k].label,
              })),
            }}
            value={kind}
            onChange={(v) => setKind((v as TemplateKind) ?? "waiver")}
          />
          <Bound
            field={{ name: "title", label: "Title", kind: "text", required: true }}
            value={title}
            onChange={(v) => setTitle(String(v ?? ""))}
          />
          <Bound
            field={{ name: "body", label: "Text", kind: "textarea", required: true }}
            value={body}
            onChange={(v) => setBody(String(v ?? ""))}
          />
          <Bound
            field={{
              name: "months",
              label: "Valid for (months)",
              kind: "number",
              min: 1,
              max: 60,
              description: "Leave empty: valid until the form changes.",
            }}
            value={months}
            onChange={(v) => setMonths(v === null || v === undefined ? "" : String(v))}
          />
          <Bound
            field={{ name: "required", label: "Required at registration", kind: "switch" }}
            value={required}
            onChange={(v) => setRequired(!!v)}
          />
          {t ? (
            <Bound
              field={{ name: "archived", label: "Archived", kind: "switch" }}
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
