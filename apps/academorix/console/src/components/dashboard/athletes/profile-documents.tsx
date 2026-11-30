import { EmptyState } from "@/components/platform/empty-state";
import { errorSentence, notify } from "@/components/platform/notify";
import type { AdminAthleteDetail, DocumentView, FileRef } from "@academorix/api";
import { ocrDocumentFill, ocrKindForDocument } from "@academorix/api";
import {
  useAddDocument,
  useArchiveDocument,
  useAttachDocumentFile,
  useDeleteDocument,
  useDocumentQueue,
  useFileDownloadUrl,
  useReplaceDocument,
  useUpdateDocument,
  useVerifyDocument,
} from "@academorix/api/react";
import {
  defaultDocumentType,
  DOCUMENT_TYPES,
  offeredDocumentTypes,
  validateDocumentDraft,
  type DocumentType,
  type IsoDate,
} from "@academorix/domain";
import {
  ArrowRotateLeft,
  ArrowsRotateRight,
  Archive,
  CircleCheck,
  Ellipsis,
  Eye,
  FileText,
  Pencil,
  Plus,
  TrashBin,
} from "@gravity-ui/icons";
import { Button, Dropdown, Label, Modal, Switch } from "@heroui/react";
import { FileDropzone } from "@/components/platform/files/file-dropzone";
import { OcrReview } from "@/components/platform/files/ocr-review";
import { ContextMenu, type ContextMenuAction, type ContextMenuSpec } from "@/components/platform";
import type { Translate } from "@academorix/i18n";
import type { AcademorixMessageKey } from "@academorix/i18n/definitions";
import { useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router";

import { moduleOn } from "@/functions/config.function";
import { useHiddenDocumentTypes } from "@/hooks/use-hidden-document-types";
import { useT } from "@/components/i18n/i18n";

import type { FieldValue } from "../crud";
import { useStackedOverlay } from "../drawer";
import { FileScanChip, fileScanHelpKey, useFileScan } from "@/components/platform/files/file-scan";
import { CreateFlow } from "../flows/create-flow";
import { defineCreateFlow } from "../flows/types";
import { formatDate } from "../format";
import { fieldHelp } from "../help/registry";
import { DocumentStatusChip } from "./chips";
import { NoteDialog, type NoteDialogSpec } from "./note-dialog";
import { TabHeader } from "./profile-kit";
import { today, toDocumentDraft } from "./register-flow";

/*
 * Profile tab: Documents (spec 056 §12). Expired and expiring first, with days left; numbers
 * are masked by the server (last 4). Per record: view the scan (PDF or image), edit the
 * details, replace it with a new copy (a new record that must be in date; the old one is archived
 * with its scan and points at the new one),
 * verify, archive / restore (staff) and delete (staff, or the guardian who added it until it
 * is verified). The drop zone sits in the add / edit / replace drawer.
 */

interface DocValues {
  [k: string]: FieldValue | FileRef | null | boolean;
  type: string;
  label: string;
  number: string;
  issuedOn: string | null;
  expiresOn: string | null;
  /** The scan uploaded in the drop zone (replaces the current one on save). */
  scan: FileRef | null;
  scanBusy: boolean;
}

interface DocData {
  initial: DocumentView | null;
  /** Replace mode: a new scan is required and the new copy must be in date. */
  replace: boolean;
}

const RANK = { expired: 0, expiring: 1, valid: 2 } as const;

/**
 * The types to offer: identity documents only while the `identityDocuments` module is on (owner
 * decision P-2 keeps it off for pilot academies). A record being edited keeps its own type.
 */
function documentTypeOptions(
  current: string | null,
  hidden: readonly DocumentType[],
): DocumentType[] {
  const offered = offeredDocumentTypes(moduleOn("identityDocuments"), hidden);
  const own = current && current in DOCUMENT_TYPES ? (current as DocumentType) : null;
  return own && !offered.includes(own) ? [own, ...offered] : offered;
}

/** A new record starts as the first type offered: a passport, or a medical form where identity documents are off. */
const startingDocumentType = (hidden: readonly DocumentType[]): DocumentType =>
  defaultDocumentType(offeredDocumentTypes(moduleOn("identityDocuments"), hidden));

const toDraft = (v: DocValues) =>
  toDocumentDraft({
    type: v.type as DocumentType,
    label: v.label,
    number: v.number,
    issuedOn: v.issuedOn,
    expiresOn: v.expiresOn,
  });

export const documentFormFlow = (
  t: Translate<AcademorixMessageKey>,
  hidden: readonly DocumentType[] = [],
) =>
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
      type: initial?.type ?? startingDocumentType(hidden),
      label: initial?.label ?? "",
      number: "",
      issuedOn: initial?.issuedOn ?? null,
      expiresOn: initial?.expiresOn ?? null,
      scan: null,
      scanBusy: false,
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
              wide: true,
              help: fieldHelp("documentRecord", "type"),
              options: documentTypeOptions(initial?.type ?? null, hidden).map((k) => ({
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
              help: fieldHelp("documentRecord", "label"),
            },
            {
              name: "number",
              label: t("console.athletes.documents.number"),
              kind: "text",
              description: initial?.numberMasked
                ? t("console.athletes.documents.numberKeep", { masked: initial.numberMasked })
                : t("console.athletes.documents.numberHint"),
              help: fieldHelp("documentRecord", "number"),
            },
            {
              name: "issuedOn",
              label: t("console.athletes.documents.issued"),
              kind: "date",
              help: fieldHelp("documentRecord", "issuedOn"),
            },
            {
              name: "expiresOn",
              label: meta.expires
                ? t("console.athletes.documents.expires")
                : t("console.athletes.documents.expiresOptional"),
              kind: "date",
              required: meta.expires,
              help: fieldHelp("documentRecord", "expiresOn"),
            },
          ];
        },
        render: ({ values, set, errors, showErrors, data }) => (
          <div className="mt-4 space-y-2">
            <FileDropzone
              isRequired={data.replace}
              label={
                data.replace
                  ? t("console.athletes.documents.replaceDrop")
                  : t("console.athletes.documents.scanDrop")
              }
              purpose="document"
              value={values.scan}
              onBusyChange={(b) => set("scanBusy", b)}
              onChange={(f) => set("scan", f)}
            />
            {showErrors && errors.scan ? (
              <p className="type-small text-danger" role="alert">
                {errors.scan}
              </p>
            ) : null}
            {values.scan?.status === "clean" && ocrKindForDocument(values.type) ? (
              <OcrReview
                fileId={values.scan.id}
                key={`${values.scan.id}:${values.type}`}
                kind={ocrKindForDocument(values.type)!}
                onApply={(job) => {
                  // Only what was read; the person checks the form before saving.
                  const fill = ocrDocumentFill(job, today());
                  if (fill.number) set("number", fill.number);
                  if (fill.issuedOn) set("issuedOn", fill.issuedOn);
                  if (fill.expiresOn) set("expiresOn", fill.expiresOn);
                }}
              />
            ) : null}
          </div>
        ),
        validate: (v, data): Record<string, string> => {
          const out: Record<string, string> = {};
          const why = validateDocumentDraft(toDraft(v), today());
          if (why) out.expiresOn = why;
          if (v.scanBusy) out.scan = t("files.register.waitUpload");
          else if (data.replace && !v.scan) out.scan = t("console.athletes.documents.scanRequired");
          if (
            data.replace &&
            !out.expiresOn &&
            (DOCUMENT_TYPES[v.type as DocumentType] ?? DOCUMENT_TYPES.other).expires &&
            (v.expiresOn ?? "") <= today()
          )
            out.expiresOn = t("console.athletes.documents.replaceInDate");
          return out;
        },
      },
    ],
  });

/** "Expires 12 Mar 2027 · in 40 days" for a record; shared with the Guardian 360 documents tab. */
export function expiryText(t: Translate<AcademorixMessageKey>, d: DocumentView): string {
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

export interface ScanFile {
  id: FileRef["id"];
  name: string;
  mime: string;
}

/** The scan in a dialog: a PDF in a frame, an image as an image. The URL is signed per read. */
export function ScanPreview({
  doc,
  file,
  onClose,
}: {
  doc: DocumentView;
  file: ScanFile;
  onClose: () => void;
}) {
  const t = useT();
  // A file opens only once the scan says clean; held back, it says why and never opens.
  const scan = useFileScan(file.id);
  const url = useFileDownloadUrl(scan.canOpen ? file.id : null);
  const src = scan.canOpen ? (url.data?.url ?? null) : null;
  const helpKey = fileScanHelpKey(scan.state);
  return (
    <Modal.Backdrop isOpen onOpenChange={(o) => !o && onClose()}>
      <Modal.Container size="lg">
        <Modal.Dialog aria-label={t("console.athletes.documents.view", { type: doc.typeLabel })}>
          <Modal.CloseTrigger />
          <Modal.Header>
            <Modal.Heading>{doc.typeLabel}</Modal.Heading>
            <p className="type-small text-muted">
              <bdi>{file.name}</bdi>
            </p>
            <FileScanChip state={scan.state} />
          </Modal.Header>
          <Modal.Body>
            {!scan.canOpen && helpKey ? (
              <p className="type-small text-muted" role="status">
                {t(helpKey)}
              </p>
            ) : url.isError ? (
              <p className="type-small text-danger" role="alert">
                {t("console.athletes.documents.previewFailed")}
              </p>
            ) : !src ? (
              <p className="type-small text-muted" role="status">
                {t("console.athletes.documents.previewLoading")}
              </p>
            ) : file.mime === "application/pdf" ? (
              <object
                aria-label={t("console.athletes.documents.view", { type: doc.typeLabel })}
                className="h-[70vh] w-full rounded-surface border border-separator"
                data={src}
                type="application/pdf"
              >
                <p className="type-small p-4 text-muted">
                  {t("console.athletes.documents.previewFailed")}
                </p>
              </object>
            ) : (
              <img
                alt={t("console.athletes.documents.view", { type: doc.typeLabel })}
                className="mx-auto max-h-[70vh] rounded-surface object-contain"
                src={src}
              />
            )}
          </Modal.Body>
          <Modal.Footer>
            {src ? (
              <a
                className="type-small font-medium text-link underline-offset-4 hover:underline"
                href={src}
                rel="noopener noreferrer"
                target="_blank"
              >
                {t("console.athletes.documents.openNewTab")}
              </a>
            ) : null}
            <Button slot="close" variant="tertiary">
              {t("console.athletes.common.close")}
            </Button>
          </Modal.Footer>
        </Modal.Dialog>
      </Modal.Container>
    </Modal.Backdrop>
  );
}

export function DocumentsTab({ detail }: { detail: AdminAthleteDetail }) {
  const t = useT();
  const hiddenTypes = useHiddenDocumentTypes();
  const formFlow = useMemo(() => documentFormFlow(t, hiddenTypes), [t, hiddenTypes]);
  const stack = useStackedOverlay();
  const add = useAddDocument();
  const update = useUpdateDocument();
  const replace = useReplaceDocument();
  const verify = useVerifyDocument();
  const attach = useAttachDocumentFile();
  const archive = useArchiveDocument();
  const remove = useDeleteDocument();
  const [editing, setEditing] = useState<{
    doc: DocumentView | null;
    replace: boolean;
    session: number;
  }>({ doc: null, replace: false, session: 0 });
  const [verifying, setVerifying] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<NoteDialogSpec | null>(null);
  const [previewing, setPreviewing] = useState<DocumentView | null>(null);
  const [showArchived, setShowArchived] = useState(false);
  const can = detail.can.manageDocuments;
  // The scans live in the documents service; staff read them through its queue.
  const queue = useDocumentQueue({ athleteId: detail.athlete.id }, can);
  const scans = useMemo(
    () => new Map((queue.data?.rows ?? []).map((r) => [r.id as string, r.file])),
    [queue.data],
  );

  const sorted = [...detail.documents].sort(
    (a, b) => RANK[a.status] - RANK[b.status] || (a.daysToExpiry ?? 1e9) - (b.daysToExpiry ?? 1e9),
  );
  const docs = sorted.filter((d) => !d.archivedAt);
  const archived = sorted.filter((d) => d.archivedAt);
  // Required documents no placement has (from the eligibility read).
  const missing = [
    ...new Map(
      detail.eligibility.placements
        .flatMap((p) => p.result.requirements)
        .filter((r) => r.state === "missing")
        .map((r) => [r.id, r.label]),
    ).values(),
  ];

  const open = (doc: DocumentView | null, replaceFile = false) => {
    setEditing((e) => ({ doc, replace: replaceFile, session: e.session + 1 }));
    stack.setIsOpen("profile-document", true);
  };

  // `?replace=<document id>` (from the documents queue) opens the replace drawer once.
  const [params, setParams] = useSearchParams();
  const replaceId = params.get("replace");
  useEffect(() => {
    if (!replaceId) return;
    const doc = detail.documents.find((d) => d.id === replaceId && !d.archivedAt);
    if (doc?.canEdit) open(doc, true);
    setParams(
      (p) => {
        p.delete("replace");
        return p;
      },
      { replace: true },
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per id
  }, [replaceId]);

  const attachScan = async (documentId: DocumentView["id"], file: FileRef, type: string) => {
    try {
      await attach.mutateAsync({ documentId, file });
    } catch (e) {
      notify.warning(t("files.register.notAttached"), {
        description: `${t("files.register.notAttachedHelp")} ${errorSentence(e)} (${type})`,
      });
    }
  };

  const confirmDelete = (d: DocumentView) =>
    setConfirm({
      title: t("console.athletes.documents.deleteTitle", { type: d.typeLabel }),
      body: t("console.athletes.documents.deleteBody"),
      confirmLabel: t("console.athletes.documents.delete"),
      tone: "danger",
      run: async () => {
        await remove.mutateAsync({ documentId: d.id });
        notify.success(t("console.athletes.documents.deleted", { type: d.typeLabel }));
      },
    });

  const toggleArchive = (d: DocumentView, archivedNow: boolean) =>
    archive
      .mutateAsync({ documentId: d.id, archived: archivedNow })
      .then(() =>
        notify.success(
          t(
            archivedNow
              ? "console.athletes.documents.archivedToast"
              : "console.athletes.documents.restoredToast",
            { type: d.typeLabel },
          ),
        ),
      )
      .catch((e: unknown) => notify.danger(errorSentence(e)));

  /** The ••• items of a document row. */
  const moreActions = (d: DocumentView): ContextMenuAction[] => {
    const isArchived = Boolean(d.archivedAt);
    return [
      ...(detail.can.verifyDocuments && !d.verifiedAt && !isArchived
        ? [
            {
              id: "verify",
              label: t("console.athletes.documents.verify"),
              icon: <CircleCheck aria-hidden className="size-4 text-muted" />,
            },
          ]
        : []),
      ...(can && !isArchived
        ? [
            {
              id: "archive",
              label: t("console.athletes.documents.archive"),
              icon: <Archive aria-hidden className="size-4 text-muted" />,
            },
          ]
        : []),
      ...(can && isArchived
        ? [
            {
              id: "restore",
              label: t("console.athletes.documents.restore"),
              icon: <ArrowRotateLeft aria-hidden className="size-4 text-muted rtl:-scale-x-100" />,
            },
          ]
        : []),
      ...(d.canEdit
        ? [
            {
              id: "delete",
              label: t("console.athletes.documents.delete"),
              icon: <TrashBin aria-hidden className="size-4" />,
              tone: "danger" as const,
            },
          ]
        : []),
    ];
  };

  const runAction = (d: DocumentView, k: string) => {
    if (k === "view") setPreviewing(d);
    else if (k === "replace") open(d, true);
    else if (k === "edit") open(d);
    else if (k === "verify") {
      setVerifying(d.id);
      verify
        .mutateAsync({ documentId: d.id })
        .then(() => notify.success(t("console.athletes.documents.verified", { type: d.typeLabel })))
        .catch((e: unknown) => notify.danger(errorSentence(e)))
        .finally(() => setVerifying(null));
    } else if (k === "archive") void toggleArchive(d, true);
    else if (k === "restore") void toggleArchive(d, false);
    else if (k === "delete") confirmDelete(d);
  };

  // Right-click / long-press on a document (3D.17): its row buttons plus its ••• items.
  const documentMenu = (el: Element): ContextMenuSpec | null => {
    const id = el.closest("[data-document-id]")?.getAttribute("data-document-id");
    const d = id ? sorted.find((x) => x.id === id) : undefined;
    if (!d) return null;
    const editable = d.canEdit && !d.archivedAt;
    return {
      label: t("console.athletes.documents.moreActions", { type: d.typeLabel }),
      actions: [
        ...(scans.get(d.id)
          ? [
              {
                id: "view",
                label: t("console.athletes.documents.view", { type: d.typeLabel }),
                icon: <Eye aria-hidden className="size-4 text-muted" />,
              },
            ]
          : []),
        ...(editable
          ? [
              {
                id: "replace",
                label: t("console.athletes.documents.replace", { type: d.typeLabel }),
                icon: <ArrowsRotateRight aria-hidden className="size-4 text-muted" />,
              },
              {
                id: "edit",
                label: t("console.athletes.documents.edit", { type: d.typeLabel }),
                icon: <Pencil aria-hidden className="size-4 text-muted" />,
              },
            ]
          : []),
        ...moreActions(d),
      ],
      onAction: (k) => runAction(d, k),
    };
  };

  const row = (d: DocumentView) => {
    const file = scans.get(d.id) ?? null;
    const isArchived = Boolean(d.archivedAt);
    const more = moreActions(d);
    return (
      // data-document-id: how the list's right-click menu finds its document (documentMenu).
      <li
        key={d.id}
        className="rounded-surface border border-separator px-4 py-3"
        data-document-id={d.id}
      >
        <div className="flex flex-col gap-2 sm:flex-row sm:items-start">
          <FileText aria-hidden className="mt-0.5 hidden size-5 shrink-0 text-muted sm:block" />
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
              {file ? <bdi>{file.name}</bdi> : t("console.athletes.documents.noFile")}
              {" · "}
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
            {isArchived ? (
              <span className="type-small inline-flex items-center gap-1 text-muted">
                <Archive aria-hidden className="size-3.5" />
                {t("console.athletes.documents.archivedOn", {
                  date: formatDate(d.archivedAt!.slice(0, 10)),
                })}
              </span>
            ) : (
              <DocumentStatusChip status={d.status} />
            )}
            {file ? (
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
            {d.canEdit && !isArchived ? (
              <Button
                isIconOnly
                aria-label={t("console.athletes.documents.replace", { type: d.typeLabel })}
                size="sm"
                variant="ghost"
                onPress={() => open(d, true)}
              >
                <ArrowsRotateRight aria-hidden className="size-4" />
              </Button>
            ) : null}
            {d.canEdit && !isArchived ? (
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
            {more.length ? (
              <Dropdown>
                <Button
                  isIconOnly
                  aria-label={t("console.athletes.documents.moreActions", { type: d.typeLabel })}
                  isPending={verifying === d.id}
                  size="sm"
                  variant="ghost"
                >
                  <Ellipsis aria-hidden className="size-4" />
                </Button>
                <Dropdown.Popover className="min-w-[200px]" placement="bottom end">
                  <Dropdown.Menu
                    aria-label={t("console.athletes.documents.moreActions", { type: d.typeLabel })}
                    onAction={(k) => runAction(d, String(k))}
                  >
                    {more.map((a) => (
                      <Dropdown.Item
                        key={a.id}
                        id={a.id}
                        textValue={a.label}
                        variant={a.tone === "danger" ? "danger" : undefined}
                      >
                        {a.icon}
                        <Label>{a.label}</Label>
                      </Dropdown.Item>
                    ))}
                  </Dropdown.Menu>
                </Dropdown.Popover>
              </Dropdown>
            ) : null}
          </div>
        </div>
      </li>
    );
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
              className="flex flex-wrap items-center justify-between gap-2 rounded-surface border border-dashed border-separator px-4 py-3"
            >
              <span className="font-medium">{label}</span>
              <DocumentStatusChip status="missing" />
            </li>
          ))}
        </ul>
      ) : null}

      {docs.length === 0 && !missing.length ? (
        <EmptyState
          className="py-6"
          pictogram="report"
          title={t("console.athletes.documents.empty")}
          why={t("console.athletes.documents.emptyWhy")}
        />
      ) : (
        <ContextMenu getMenu={documentMenu}>
          <ul className="space-y-2">{docs.map(row)}</ul>
        </ContextMenu>
      )}

      {archived.length ? (
        <div className="space-y-2">
          <Switch isSelected={showArchived} onChange={setShowArchived}>
            <Switch.Content>
              <Switch.Control>
                <Switch.Thumb />
              </Switch.Control>
              <Label>
                {t("console.athletes.documents.showArchived", { count: archived.length })}
              </Label>
            </Switch.Content>
          </Switch>
          {showArchived ? (
            <ContextMenu getMenu={documentMenu}>
              <ul className="space-y-2">{archived.map(row)}</ul>
            </ContextMenu>
          ) : null}
        </div>
      ) : null}

      <CreateFlow
        key={editing.session}
        data={{ initial: editing.doc, replace: editing.replace }}
        flow={{
          ...formFlow,
          title: editing.doc
            ? t(
                editing.replace
                  ? "console.athletes.documents.replaceTitle"
                  : "console.athletes.documents.edit",
                { type: editing.doc.typeLabel },
              )
            : t("console.athletes.documents.add"),
          description: editing.replace
            ? t("console.athletes.documents.replaceHint")
            : editing.doc?.verifiedAt
              ? t("console.athletes.documents.editClearsVerification")
              : undefined,
        }}
        mode={{ kind: "stacked", id: "profile-document" }}
        size="md"
        onSubmit={async (v) => {
          const draft = toDraft(v);
          if (editing.doc && editing.replace) {
            // A new record: the old one is archived and keeps its scan (row 2.62).
            const created = await replace.mutateAsync({
              documentId: editing.doc.id,
              type: draft.type,
              label: draft.label,
              issuedOn: draft.issuedOn as IsoDate | null,
              expiresOn: draft.expiresOn as IsoDate | null,
              ...(draft.number ? { number: draft.number } : {}),
            });
            if (v.scan) await attachScan(created.id, v.scan, created.typeLabel);
            notify.success(
              t("console.athletes.documents.replaced", { type: editing.doc.typeLabel }),
            );
          } else if (editing.doc) {
            await update.mutateAsync({
              documentId: editing.doc.id,
              type: draft.type,
              label: draft.label,
              issuedOn: draft.issuedOn as IsoDate | null,
              expiresOn: draft.expiresOn as IsoDate | null,
              ...(draft.number ? { number: draft.number } : {}),
            });
            if (v.scan) await attachScan(editing.doc.id, v.scan, editing.doc.typeLabel);
            notify.success(
              t("console.athletes.documents.updated", { type: editing.doc.typeLabel }),
            );
          } else {
            const created = await add.mutateAsync({ athleteId: detail.athlete.id, ...draft });
            if (v.scan) await attachScan(created.id, v.scan, created.typeLabel);
            notify.success(t("console.athletes.documents.added"));
          }
        }}
      />
      {previewing && scans.get(previewing.id) ? (
        <ScanPreview
          doc={previewing}
          file={scans.get(previewing.id)!}
          onClose={() => setPreviewing(null)}
        />
      ) : null}
      <NoteDialog spec={confirm} onClose={() => setConfirm(null)} />
    </div>
  );
}
