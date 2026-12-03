import { PageState } from "@/components/platform/page-states";
import type { AdminAthleteDetail, GuardianView, QueueDocument } from "@academorix/api";
import { useDocumentQueue, useSignatureRequests } from "@academorix/api/react";
import { Eye, FileText } from "@gravity-ui/icons";
import { Button } from "@heroui/react";
import { useState } from "react";
import { Link } from "react-router";

import { EmptyState } from "@/components/platform/empty-state";
import { recordHref } from "@/components/platform/records/record-links";
import { useT } from "@/components/i18n/i18n";

import { formatWhen, ReviewPill, SignaturePill } from "../care/kit";
import { DrawerSection } from "../drawer";
import { formatDate } from "../format";
import { DocumentStatusChip } from "./chips";
import { ScanPreview } from "./document-open";
import { expiryText } from "./profile-documents";

/*
 * Guardian 360 → Documents (12.28). A guardian has no document records of their own: this tab
 * shows the records they added for their children (the review queue narrowed to `uploadedBy`)
 * and the forms sent to them for e-signature (narrowed to `signerUserId`), both from the
 * documents service. Both reads only narrow what the caller may already see: the queue needs
 * `documents.manage` (the server's `can.manageDocuments` on the detail says whether to ask),
 * and a caller who doesn't send forms reads only the requests addressed to themselves. Numbers
 * are masked by the server; scans open through signed URLs.
 */

const RANK = { expired: 0, expiring: 1, valid: 2 } as const;

export function GuardianDocuments({
  detail,
  guardian: g,
}: {
  detail: AdminAthleteDetail;
  guardian: GuardianView;
}) {
  const t = useT();
  const canReview = detail.can.manageDocuments;
  const queue = useDocumentQueue({ state: "all", uploadedBy: g.userId }, canReview);
  const forms = useSignatureRequests({ status: "all", signerUserId: g.userId });
  const [previewing, setPreviewing] = useState<QueueDocument | null>(null);

  const added = [...(queue.data?.rows ?? [])].sort(
    (a, b) => RANK[a.status] - RANK[b.status] || (a.daysToExpiry ?? 1e9) - (b.daysToExpiry ?? 1e9),
  );
  const requests = forms.data ?? [];

  return (
    <div className="space-y-6">
      {canReview ? (
        <DrawerSection
          action={
            <Link
              className="type-small font-medium text-link underline-offset-4 hover:underline"
              to="/people/documents"
            >
              {t("console.people360.guardian.documents.queue")}
            </Link>
          }
          title={t("console.people360.guardian.documents.added")}
        >
          <PageState
            error={queue.error}
            isPending={!queue.data}
            label={t("console.people360.guardian.documents.loading")}
            onRetry={() => void queue.refetch()}
            rows={3}
          >
            {added.length === 0 ? (
              <EmptyState
                pictogram="report"
                title={t("console.people360.guardian.documents.noneAdded")}
                why={t("console.people360.guardian.documents.noneAddedWhy")}
              />
            ) : (
              <ul className="space-y-2">
                {added.map((d) => (
                  <li
                    key={d.id}
                    className="flex flex-col gap-2 rounded-surface border border-separator px-4 py-3 sm:flex-row sm:items-start"
                  >
                    <FileText
                      aria-hidden
                      className="mt-0.5 hidden size-5 shrink-0 text-muted sm:block"
                    />
                    <div className="min-w-0 flex-1">
                      <p className="font-medium">
                        <Link
                          className="text-link underline-offset-4 hover:underline"
                          to={recordHref("document", d.id)}
                        >
                          {d.typeLabel}
                        </Link>
                        {d.label ? <span className="text-muted"> · {d.label}</span> : null}
                      </p>
                      <p className="type-small text-muted">
                        {t("console.people360.guardian.documents.forChild", {
                          name: d.athleteName,
                        })}
                        {" · "}
                        {d.numberMasked ? (
                          <span className="type-data">{d.numberMasked} · </span>
                        ) : null}
                        {expiryText(t, d)}
                      </p>
                      {d.state === "rejected" && d.rejection ? (
                        <p className="type-small text-warning">
                          {t("console.people360.guardian.documents.rejected", {
                            reason: d.rejection.reason,
                          })}
                        </p>
                      ) : null}
                    </div>
                    <div className="flex shrink-0 flex-wrap items-center gap-1">
                      <ReviewPill state={d.state} />
                      <DocumentStatusChip status={d.status} />
                      {d.file ? (
                        <Button
                          isIconOnly
                          aria-label={t("console.athletes.documents.view", { type: d.typeLabel })}
                          size="sm"
                          variant="ghost"
                          onPress={() => setPreviewing(d)}
                        >
                          <Eye aria-hidden className="size-4" />
                        </Button>
                      ) : null}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </PageState>
        </DrawerSection>
      ) : null}

      <DrawerSection
        action={
          <Link
            className="type-small font-medium text-link underline-offset-4 hover:underline"
            to="/people/documents?tab=signatures"
          >
            {t("console.people360.guardian.documents.allForms")}
          </Link>
        }
        title={t("console.people360.guardian.documents.forms")}
      >
        <PageState
          error={forms.error}
          isPending={!forms.data}
          label={t("console.people360.guardian.documents.loading")}
          onRetry={() => void forms.refetch()}
          rows={2}
        >
          {requests.length === 0 ? (
            <EmptyState
              pictogram="report"
              title={t("console.people360.guardian.documents.noForms")}
              why={t("console.people360.guardian.documents.noFormsWhy")}
            />
          ) : (
            <ul className="divide-y divide-separator rounded-surface border border-separator">
              {requests.map((r) => (
                <li
                  key={r.id}
                  className="flex flex-wrap items-start justify-between gap-2 px-4 py-3"
                >
                  <div className="min-w-0">
                    <p className="font-medium">{r.templateTitle}</p>
                    <p className="type-small text-muted">
                      {t("console.people360.guardian.documents.forChild", { name: r.athleteName })}
                      {" · "}
                      {r.signature
                        ? t("console.people360.guardian.documents.signedOn", {
                            name: r.signature.signerName,
                            when: formatWhen(r.signature.signedAt),
                          })
                        : t("console.people360.guardian.documents.sentOn", {
                            when: formatWhen(r.requestedAt),
                          })}
                      {r.dueOn && !r.signature
                        ? ` · ${t("console.people360.guardian.documents.dueOn", {
                            date: formatDate(r.dueOn),
                          })}`
                        : ""}
                    </p>
                  </div>
                  <SignaturePill status={r.effectiveStatus} />
                </li>
              ))}
            </ul>
          )}
        </PageState>
      </DrawerSection>

      {previewing?.file ? (
        <ScanPreview
          athleteName={previewing.athleteName}
          doc={previewing}
          file={previewing.file}
          onClose={() => setPreviewing(null)}
        />
      ) : null}
    </div>
  );
}
