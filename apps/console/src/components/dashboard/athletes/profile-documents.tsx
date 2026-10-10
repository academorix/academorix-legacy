import { errorSentence, notify } from "@/components/platform/notify";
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
import type { Translate } from "@academorix/i18n";
import type { AcademorixMessageKey } from "@academorix/i18n/definitions";
import { useMemo, useState } from "react";

import { useT } from "@/lib/i18n";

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

export const documentFormFlow = (t: Translate<AcademorixMessageKey>) =>
  defineCreateFlow<DocValues, DocData>({
    id: "m2.document",
    resource: "documents",
    tier: "drawer",
    module: "M2",
    title: t("console.athletes.documents.add"),
    submitLabel: t("console.athletes.documents.save"),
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
        title: t("console.athletes.documents.record"),
        description: t("console.athletes.documents.recordHint"),
        fields: ({ initial }, v) => {
          const meta = DOCUMENT_TYPES[v.type as DocumentType] ?? DOCUMENT_TYPES.other;
          return [
            {
              name: "type",
              label: t("console.athletes.documents.document"),
              kind: "select",
              required: true,
              options: (Object.keys(DOCUMENT_TYPES) as DocumentType[]).map((k) => ({
                id: k,
                label: DOCUMENT_TYPES[k].label,
              })),
            },
            {
              name: "label",
              label:
                v.type === "other"
                  ? t("console.athletes.documents.name")
                  : t("console.athletes.documents.nameOptional"),
              kind: "text",
              required: v.type === "other",
            },
            {
              name: "number",
              label: t("console.athletes.documents.number"),
              kind: "text",
              wide: true,
              description: initial?.numberMasked
                ? t("console.athletes.documents.numberKeep", { masked: initial.numberMasked })
                : t("console.athletes.documents.numberHint"),
            },
            { name: "issuedOn", label: t("console.athletes.documents.issued"), kind: "date" },
            {
              name: "expiresOn",
              label: meta.expires
                ? t("console.athletes.documents.expires")
                : t("console.athletes.documents.expiresOptional"),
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

function expiryText(t: Translate<AcademorixMessageKey>, d: DocumentView): string {
  if (d.daysToExpiry === null) return t("console.athletes.documents.noExpiry");
  if (d.daysToExpiry < 0)
    return t("console.athletes.documents.expiredAgo", {
      date: formatDate(d.expiresOn!),
      count: -d.daysToExpiry,
    });
  if (d.daysToExpiry === 0) return t("console.athletes.documents.expiresToday");
  return t("console.athletes.documents.expiresIn", {
    date: formatDate(d.expiresOn!),
    count: d.daysToExpiry,
  });
}

export function DocumentsTab({ detail }: { detail: AdminAthleteDetail }) {
  const t = useT();
  const formFlow = useMemo(() => documentFormFlow(t), [t]);
  const stack = useStackedOverlay();
  const add = useAddDocument();
  const update = useUpdateDocument();
  const verify = useVerifyDocument();
  const attach = useAttachDocumentFile();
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
              {t("console.athletes.documents.add")}
            </Button>
          ) : null
        }
        title={t("console.athletes.profile.tab.documents")}
      >
        {t("console.athletes.documents.hint")}
      </TabHeader>

      {missing.length ? (
        <ul aria-label={t("console.athletes.documents.missingLabel")} className="space-y-2">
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
          {t("console.athletes.documents.empty")}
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
                    {expiryText(t, d)}
                  </p>
                  <p className="type-small text-muted">
                    {t("console.athletes.documents.addedBy", { name: d.uploadedByName })}
                    {d.verifiedByName ? (
                      <span className="text-success">
                        {" "}
                        · <CircleCheck aria-hidden className="inline size-3.5" />{" "}
                        {t("console.athletes.documents.verifiedBy", { name: d.verifiedByName })}
                      </span>
                    ) : (
                      ` · ${t("console.athletes.documents.notVerified")}`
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
                          .then(() =>
                            notify.success(
                              t("console.athletes.documents.verified", { type: d.typeLabel }),
                            ),
                          )
                          .catch((e: unknown) => notify.danger(errorSentence(e)))
                          .finally(() => setVerifying(null));
                      }}
                    >
                      {t("console.athletes.documents.verify")}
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
                      aria-label={t("console.athletes.documents.edit", { type: d.typeLabel })}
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
          ...formFlow,
          title: editing.doc
            ? t("console.athletes.documents.edit", { type: editing.doc.typeLabel.toLowerCase() })
            : t("console.athletes.documents.add"),
          description: editing.doc?.verifiedAt
            ? t("console.athletes.documents.editClearsVerification")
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
            notify.success(t("console.athletes.documents.updated"));
          } else {
            await add.mutateAsync({ athleteId: detail.athlete.id, ...draft });
            notify.success(t("console.athletes.documents.added"));
          }
        }}
      />
    </div>
  );
}
