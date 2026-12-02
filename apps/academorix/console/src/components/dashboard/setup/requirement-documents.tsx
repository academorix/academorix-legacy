import {
  isApiError,
  type AcademyRequirement,
  type AcademyRequirementStatus,
  type FileRef,
} from "@academorix/api";
import { useAcademyRequirements, useSubmitRequirement } from "@academorix/api/react";
import {
  CircleCheck,
  CircleExclamation,
  CircleXmark,
  Clock,
  FileArrowUp,
  FileText,
} from "@gravity-ui/icons";
import { Button } from "@heroui/react";
import { useState } from "react";
import { useNavigate, useParams } from "react-router";

import { Notice } from "@/components/platform";
import { FileDropzone } from "@/components/platform/files/file-dropzone";
import { notify } from "@/components/platform/notify";
import { StatusChip, type StatusTone } from "@/components/platform/status";
import { useT, useTn } from "@/components/i18n/i18n";

import { recordRouteGate } from "../crud/record-route";
import { Field } from "../crud/resource-form";
import {
  DrawerFacts,
  DrawerSection,
  ResourceDrawer,
  RouteDrawer,
  RouteOverlayForm,
  useRouteOverlay,
} from "../drawer";
import { formatDate } from "../format";
import { SettingsCard } from "../settings/kit";
import { ErrorNote, FormSkeleton } from "../ui";
import {
  canSend,
  orderRequirements,
  referenceProblem,
  REFERENCE_MAX,
  sendInput,
  waitingOnAcademy,
} from "./requirement-documents-model";

type T = ReturnType<typeof useT>;

/*
 * Settings, Requirements: the documents Stripe, the telecom regulator, the academy's safety duty or
 * Academorix asked for (ACA-2444). Owners and admins see each one with its status in words and an
 * icon, the reviewer's note when there is one, and the reference masked to its last 4; they answer
 * by uploading into the private `requirement_document` slot (the console's one upload flow: virus
 * scan, never a public URL) and sending it, which puts it in review. The server decides who may see
 * this (`permission_denied` for anyone else, shown as a plain no-access note).
 */

const STATUS_STYLE: Record<AcademyRequirementStatus, { tone: StatusTone; icon: typeof FileText }> =
  {
    asked: { tone: "warning", icon: FileArrowUp },
    reupload_requested: { tone: "warning", icon: CircleExclamation },
    rejected: { tone: "danger", icon: CircleXmark },
    in_review: { tone: "accent", icon: Clock },
    approved: { tone: "success", icon: CircleCheck },
  };

const kindLabel = (t: T, kind: string) =>
  t.dynamic(`console.setup.requirements.documents.kind.${kind}`, kind);
const requesterLabel = (t: T, requester: string) =>
  t.dynamic(`console.setup.requirements.documents.requester.${requester}`, requester);

export function RequirementStatusChip({ status }: { status: AcademyRequirementStatus }) {
  const t = useT();
  const style = STATUS_STYLE[status] ?? { tone: "default" as const, icon: FileText };
  return (
    <StatusChip
      icon={style.icon}
      label={t.dynamic(`console.setup.requirements.documents.status.${status}`, status)}
      tone={style.tone}
    />
  );
}

/** The "Documents asked for" card on Settings, Requirements. */
export function RequirementDocumentsCard() {
  const t = useT();
  const navigate = useNavigate();
  const q = useAcademyRequirements();
  const title = t("console.setup.requirements.documents.title");

  if (q.isPending)
    return (
      <SettingsCard title={title}>
        <FormSkeleton label={t("console.setup.loading")} rows={2} />
      </SettingsCard>
    );
  if (q.isError)
    return isApiError(q.error, "permission_denied") ? (
      <Notice kind="info" layout="card" title={title}>
        {t("console.setup.requirements.documents.noAccess")}
      </Notice>
    ) : (
      <SettingsCard title={title}>
        <ErrorNote error={q.error} onRetry={() => void q.refetch()} />
      </SettingsCard>
    );

  const items = orderRequirements(q.data.items);
  const waiting = waitingOnAcademy(items);
  return (
    <SettingsCard
      flush={items.length > 0}
      helper={
        waiting > 0
          ? t("console.setup.requirements.documents.waiting", { count: waiting })
          : undefined
      }
      title={title}
    >
      {items.length === 0 ? (
        <p className="type-small text-muted">{t("console.setup.requirements.documents.none")}</p>
      ) : (
        <ul className="divide-y divide-separator">
          {items.map((r) => (
            <li key={r.id} className="flex flex-wrap items-start gap-3 px-4 py-3">
              <FileText aria-hidden className="mt-0.5 size-[18px] shrink-0 text-muted" />
              <div className="min-w-0 flex-1 space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="type-small font-semibold">{kindLabel(t, r.kind)}</span>
                  <RequirementStatusChip status={r.status} />
                </div>
                <p className="type-caption text-muted">{rowLine(t, r)}</p>
                {r.reason ? (
                  <p className="type-small" dir="auto">
                    {t("console.setup.requirements.documents.reviewerNote", { note: r.reason })}
                  </p>
                ) : null}
              </div>
              {canSend(r.status) ? (
                <Button
                  aria-label={t("console.setup.requirements.documents.sendOf", {
                    document: kindLabel(t, r.kind),
                  })}
                  size="sm"
                  variant="secondary"
                  onPress={() => void navigate(`documents/${r.id}`)}
                >
                  {t(
                    r.status === "asked"
                      ? "console.setup.requirements.documents.send"
                      : "console.setup.requirements.documents.sendAgain",
                  )}
                </Button>
              ) : null}
            </li>
          ))}
        </ul>
      )}
    </SettingsCard>
  );
}

/** "For Stripe · Sent 14 Nov 2026 · Reference •••• 3210" (what is known, nothing else). */
function rowLine(t: T, r: AcademyRequirement): string {
  const parts = [
    t("console.setup.requirements.documents.for", { requester: requesterLabel(t, r.requester) }),
  ];
  if (r.sentAt)
    parts.push(t("console.setup.requirements.documents.sentOn", { date: formatDate(r.sentAt) }));
  if (r.referenceMasked)
    parts.push(
      t("console.setup.requirements.documents.referenceLine", { reference: r.referenceMasked }),
    );
  return parts.join(" · ");
}

/** /settings/requirements/documents/:id — send (or send again) the document for one requirement. */
export function RequirementDocumentRoute() {
  const t = useT();
  const { id } = useParams();
  return (
    <RouteDrawer
      ariaLabel={t("console.setup.requirements.documents.drawerTitle")}
      kind="requirement-document"
      prev="/settings/requirements"
    >
      <RequirementDocumentDrawer id={id} />
    </RouteDrawer>
  );
}

function RequirementDocumentDrawer({ id }: { id: string | undefined }) {
  const t = useT();
  const tn = useTn();
  const q = useAcademyRequirements();
  const submit = useSubmitRequirement();
  const overlay = useRouteOverlay();
  const [file, setFile] = useState<FileRef | null>(null);
  const [busy, setBusy] = useState(false);
  const [reference, setReference] = useState("");
  const [tried, setTried] = useState(false);

  const found = q.data?.items.find((x) => x.id === id);
  const gate = recordRouteGate({
    q,
    found: Boolean(found),
    title: t("console.setup.requirements.documents.drawerTitle"),
    cancelLabel: t("console.setup.requirements.documents.close"),
    skeleton: <FormSkeleton label={t("console.setup.loading")} rows={3} />,
    notFound: t("console.setup.requirements.documents.notFound"),
  });
  if (gate) return gate;
  const r = found!;
  const sendable = canSend(r.status);
  const refProblem = referenceProblem(reference);
  const formId = `requirement-document-${r.id}`;

  const send = async () => {
    setTried(true);
    if (!file || busy || refProblem) return;
    try {
      await submit.mutateAsync(sendInput(r, file.id, reference));
      notify.success(t("console.setup.requirements.documents.sent"), {
        description: t("console.setup.requirements.documents.sentDescription"),
      });
      overlay.handleSuccess();
    } catch (e) {
      notify.apiError(e);
    }
  };

  return (
    <ResourceDrawer
      cancelLabel={t("console.setup.requirements.documents.close")}
      meta={<RequirementStatusChip status={r.status} />}
      primary={
        sendable
          ? {
              label: t("console.setup.requirements.documents.submit"),
              form: formId,
              isPending: submit.isPending,
              isDisabled: busy,
            }
          : undefined
      }
      subtitle={t("console.setup.requirements.documents.for", {
        requester: requesterLabel(t, r.requester),
      })}
      title={kindLabel(t, r.kind)}
    >
      <div className="space-y-6">
        {r.reason ? (
          <Notice kind="warning" title={t("console.setup.requirements.documents.whatToFix")}>
            <span dir="auto">{r.reason}</span>
          </Notice>
        ) : null}
        <DrawerFacts
          items={[
            {
              label: t("console.setup.requirements.documents.fact.document"),
              value: kindLabel(t, r.kind),
            },
            {
              label: t("console.setup.requirements.documents.fact.requester"),
              value: requesterLabel(t, r.requester),
            },
            {
              label: t("console.setup.requirements.documents.fact.sent"),
              value: r.sentAt ? formatDate(r.sentAt) : "—",
            },
            {
              label: t("console.setup.requirements.documents.fact.reference"),
              value: r.referenceMasked ? (
                <span className="type-data" dir="ltr">
                  {r.referenceMasked}
                </span>
              ) : (
                "—"
              ),
            },
          ]}
        />
        {sendable ? (
          <DrawerSection title={t("console.setup.requirements.documents.uploadTitle")}>
            <RouteOverlayForm
              className="space-y-4"
              id={formId}
              isDirty={file !== null || reference.trim() !== ""}
              onSubmit={() => void send()}
            >
              <FileDropzone
                accept={["application/pdf", "image/*"]}
                description={t("console.setup.requirements.documents.uploadHelp")}
                isRequired
                label={t("console.setup.requirements.documents.uploadLabel")}
                purpose="requirement_document"
                value={file}
                onBusyChange={setBusy}
                onChange={setFile}
              />
              {tried && !file ? (
                <p className="type-small text-danger" role="alert">
                  <CircleExclamation aria-hidden className="me-1 inline size-4" />
                  {t("console.setup.requirements.documents.fileRequired")}
                </p>
              ) : null}
              <Field
                error={
                  tried && refProblem
                    ? t("console.setup.requirements.documents.referenceError", {
                        max: REFERENCE_MAX,
                      })
                    : undefined
                }
                field={{
                  name: "reference",
                  label: t("console.setup.requirements.documents.referenceLabel"),
                  kind: "text",
                  description: t("console.setup.requirements.documents.referenceHelp"),
                }}
                value={reference}
                onBlur={() => setTried(reference.trim() !== "" || tried)}
                onChange={(v) => setReference(typeof v === "string" ? v : "")}
              />
              <p className="type-caption text-muted">
                {tn("console.setup.requirements.documents.privacy")}
              </p>
            </RouteOverlayForm>
          </DrawerSection>
        ) : (
          <Notice kind={r.status === "approved" ? "success" : "info"}>
            {t(
              r.status === "approved"
                ? "console.setup.requirements.documents.approvedNote"
                : "console.setup.requirements.documents.inReviewNote",
            )}
          </Notice>
        )}
      </div>
    </ResourceDrawer>
  );
}
