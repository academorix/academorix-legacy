import type { AdminAthleteDetail, DocumentView } from "@academorix/api";
import {
  useAddDocument,
  useAttachDocumentFile,
  useUpdateDocument,
  useVerifyDocument,
} from "@academorix/api/react";
import {
  DOCUMENT_TYPES,
  validateDocumentDraft,
  type DocumentType,
  type IsoDate,
} from "@academorix/domain";
import { CircleCheck, Paperclip, Pencil, Plus } from "@gravity-ui/icons";
import { Button } from "@heroui/react";
import { FileDropzone } from "@/components/platform/files/file-dropzone";
import { useT } from "@/lib/i18n";
import { errorSentence, notify } from "@/components/platform/notify";
import { useState } from "react";

import type { FieldValue } from "../crud/types";
import { useStackedOverlay } from "../drawer";
import { CreateFlow } from "../flows/create-flow";
import { defineCreateFlow } from "../flows/types";
import { formatDate } from "../format";
import { DocumentStatusChip } from "./chips";
import { TabHeader } from "./profile-kit";
import { today, toDocumentDraft } from "./register-flow";

/*
 * Profile tab: Documents. Expired and expiring first, with days left; numbers are
 * masked by the server (last 4). Staff add, edit (clears verification) and verify;
 * the scan itself arrives with Documents & Media.
 */

interface DocValues {
  [k: string]: FieldValue;
  type: string;
  label: string;
  number: string;
  issuedOn: string | null;
  expiresOn: string | null;
}

interface DocData {
  initial: DocumentView | null;
}

const RANK = { expired: 0, expiring: 1, valid: 2 } as const;

const toDraft = (v: DocValues) =>
  toDocumentDraft({
    type: v.type as DocumentType,
    label: v.label,
    number: v.number,
    issuedOn: v.issuedOn,
    expiresOn: v.expiresOn,
  });

export const documentFormFlow = defineCreateFlow<DocValues, DocData>({
  id: "m2.document",
  resource: "documents",
  tier: "drawer",
  module: "M2",
  title: "Add document",
  submitLabel: "Save document",
  review: false,
  draft: false,
  initialValues: ({ initial }) => ({
    type: initial?.type ?? "passport",
    label: initial?.label ?? "",
    number: "",
    issuedOn: initial?.issuedOn ?? null,
    expiresOn: initial?.expiresOn ?? null,
  }),
  steps: [
    {
      id: "document",
      title: "Document record",
      description: "The scan uploads with Documents & Media; record the details now.",
      fields: ({ initial }, v) => {
        const meta = DOCUMENT_TYPES[v.type as DocumentType] ?? DOCUMENT_TYPES.other;
        return [
          {
            name: "type",
            label: "Document",
            kind: "select",
            required: true,
            options: (Object.keys(DOCUMENT_TYPES) as DocumentType[]).map((t) => ({
              id: t,
              label: DOCUMENT_TYPES[t].label,
            })),
          },
          {
            name: "label",
            label: v.type === "other" ? "Name" : "Name (optional)",
            kind: "text",
            required: v.type === "other",
          },
          {
            name: "number",
            label: "Number",
            kind: "text",
            wide: true,
            description: initial?.numberMasked
              ? `Leave blank to keep ${initial.numberMasked}. Only the last 4 characters are ever shown.`
              : "Only the last 4 characters are ever shown.",
          },
          { name: "issuedOn", label: "Issued", kind: "date" },
          {
            name: "expiresOn",
            label: meta.expires ? "Expires" : "Expires (if it does)",
            kind: "date",
            required: meta.expires,
          },
        ];
      },
      validate: (v): Record<string, string> => {
        const why = validateDocumentDraft(toDraft(v), today());
        return why ? { expiresOn: why } : {};
      },
    },
  ],
});

function expiryText(d: DocumentView): string {
  if (d.daysToExpiry === null) return "No expiry";
  if (d.daysToExpiry < 0)
    return `Expired ${formatDate(d.expiresOn!)} (${-d.daysToExpiry} day${d.daysToExpiry === -1 ? "" : "s"} ago)`;
  if (d.daysToExpiry === 0) return "Expires today";
  return `Expires ${formatDate(d.expiresOn!)} (in ${d.daysToExpiry} day${d.daysToExpiry === 1 ? "" : "s"})`;
}

export function DocumentsTab({ detail }: { detail: AdminAthleteDetail }) {
  const stack = useStackedOverlay();
  const add = useAddDocument();
  const update = useUpdateDocument();
  const verify = useVerifyDocument();
  const attach = useAttachDocumentFile();
  const t = useT();
  const [attaching, setAttaching] = useState<string | null>(null);
  const [editing, setEditing] = useState<{ doc: DocumentView | null; session: number }>({
    doc: null,
    session: 0,
  });
  const [verifying, setVerifying] = useState<string | null>(null);
  const can = detail.can.manageDocuments;

  const docs = [...detail.documents].sort(
    (a, b) => RANK[a.status] - RANK[b.status] || (a.daysToExpiry ?? 1e9) - (b.daysToExpiry ?? 1e9),
  );
  // Required documents no placement has (from the eligibility read).
  const missing = [
    ...new Map(
      detail.eligibility.placements
        .flatMap((p) => p.result.requirements)
        .filter((r) => r.state === "missing")
        .map((r) => [r.id, r.label]),
    ).values(),
  ];

  const open = (doc: DocumentView | null) => {
    setEditing((e) => ({ doc, session: e.session + 1 }));
    stack.setIsOpen("profile-document", true);
  };

  return (
    <div className="space-y-4">
      <TabHeader
        action={
          can ? (
            <Button variant="primary" onPress={() => open(null)}>
              <Plus aria-hidden className="size-4" />
              Add document
            </Button>
          ) : null
        }
        title="Documents"
      >
        Expiring means within 30 days. Missing or expired documents never block enrollment.
      </TabHeader>

      {missing.length ? (
        <ul aria-label="Missing documents" className="space-y-2">
          {missing.map((label) => (
            <li
              key={label}
              className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-dashed border-separator px-4 py-3"
            >
              <span className="font-medium">{label}</span>
              <DocumentStatusChip status="missing" />
            </li>
          ))}
        </ul>
      ) : null}

      {docs.length === 0 && !missing.length ? (
        <p className="type-small rounded-md bg-surface-secondary px-3 py-3 text-muted">
          No documents recorded.
        </p>
      ) : (
        <ul className="space-y-2">
          {docs.map((d) => (
            <li key={d.id} className="rounded-lg border border-separator px-4 py-3">
              <div className="flex flex-col gap-2 sm:flex-row sm:items-start">
                <div className="min-w-0 flex-1">
                  <p className="font-medium">
                    {d.typeLabel}
                    {d.label ? <span className="text-muted"> · {d.label}</span> : null}
                  </p>
                  <p className="type-small text-muted">
                    {d.numberMasked ? <span className="type-data">{d.numberMasked} · </span> : null}
                    {expiryText(d)}
                  </p>
                  <p className="type-small text-muted">
                    Added by {d.uploadedByName}
                    {d.verifiedByName ? (
                      <span className="text-success">
                        {" "}
                        · <CircleCheck aria-hidden className="inline size-3.5" /> Verified by{" "}
                        {d.verifiedByName}
                      </span>
                    ) : (
                      " · Not verified"
                    )}
                  </p>
                </div>
                <div className="flex shrink-0 flex-wrap items-center gap-1">
                  <DocumentStatusChip status={d.status} />
                  {detail.can.verifyDocuments && !d.verifiedAt ? (
                    <Button
                      isPending={verifying === d.id}
                      size="sm"
                      variant="secondary"
                      onPress={() => {
                        setVerifying(d.id);
                        verify
                          .mutateAsync({ documentId: d.id })
                          .then(() => notify.success(`${d.typeLabel} verified`))
                          .catch((e: unknown) => notify.danger(errorSentence(e)))
                          .finally(() => setVerifying(null));
                      }}
                    >
                      Verify
                    </Button>
                  ) : null}
                  {d.canEdit ? (
                    <Button
                      aria-expanded={attaching === d.id}
                      size="sm"
                      variant="secondary"
                      onPress={() => setAttaching((cur) => (cur === d.id ? null : d.id))}
                    >
                      <Paperclip aria-hidden className="size-4" />
                      {t("files.document.upload")}
                    </Button>
                  ) : null}
                  {d.canEdit ? (
                    <Button
                      isIconOnly
                      aria-label={`Edit ${d.typeLabel}`}
                      size="sm"
                      variant="ghost"
                      onPress={() => open(d)}
                    >
                      <Pencil aria-hidden className="size-4" />
                    </Button>
                  ) : null}
                </div>
              </div>
              {attaching === d.id ? (
                <FileDropzone
                  className="mt-3"
                  isDisabled={attach.isPending}
                  label={t("files.document.label", { name: d.typeLabel })}
                  purpose="document"
                  value={null}
                  onChange={(file) => {
                    if (!file) return;
                    attach
                      .mutateAsync({ documentId: d.id, file })
                      .then(() => {
                        notify.success(t("files.document.attached", { name: d.typeLabel }));
                        setAttaching(null);
                      })
                      .catch((e: unknown) => notify.danger(errorSentence(e)));
                  }}
                />
              ) : null}
            </li>
          ))}
        </ul>
      )}

      <CreateFlow
        key={editing.session}
        data={{ initial: editing.doc }}
        flow={{
          ...documentFormFlow,
          title: editing.doc ? `Edit ${editing.doc.typeLabel.toLowerCase()}` : "Add document",
          description: editing.doc?.verifiedAt
            ? "Saving a change clears its verification."
            : undefined,
        }}
        mode={{ kind: "stacked", id: "profile-document" }}
        size="md"
        onSubmit={async (v) => {
          const draft = toDraft(v);
          if (editing.doc) {
            await update.mutateAsync({
              documentId: editing.doc.id,
              type: draft.type,
              label: draft.label,
              issuedOn: draft.issuedOn as IsoDate | null,
              expiresOn: draft.expiresOn as IsoDate | null,
              ...(draft.number ? { number: draft.number } : {}),
            });
            notify.success("Document updated");
          } else {
            await add.mutateAsync({ athleteId: detail.athlete.id, ...draft });
            notify.success("Document added");
          }
        }}
      />
    </div>
  );
}
