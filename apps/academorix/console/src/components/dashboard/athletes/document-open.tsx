import type { DocumentView, FileRef, OpenedDocument } from "@academorix/api";
import { useOpenDocument } from "@academorix/api/react";
import type { DocumentOpenReason } from "@academorix/domain";
import { Lock } from "@gravity-ui/icons";
import { Button, Label, Modal, Tag, TagGroup } from "@heroui/react";
import { useRef, useState } from "react";

import { Notice } from "@/components/platform";
import { FileScanChip, fileScanHelpKey, useFileScan } from "@/components/platform/files/file-scan";
import { useT } from "@/components/i18n/i18n";

import { DecisionDialog } from "../crud/decision-dialog";
import {
  firstNameOf,
  OPEN_NOTE_MAX,
  OPEN_REASON_CHOICES,
  OPEN_REASON_KEYS,
  openRequest,
  openStepMissing,
} from "./document-open-model";

/*
 * Opening a child's document from its record (ACA-3225; board DocumentCheck section 2, "Opening a
 * document: first the reason, then the file"; RegistrationMapP1 "How sensitive values are shown").
 *
 * 1. The scan is checked first: a file still being checked, or one that failed the check, says
 *    why and never asks for a reason (there is nothing to open).
 * 2. The reason step: three choices (Checking the upload, The family asked about it, Other
 *    reason, which needs a few words), required, and the line that it goes in the child's access
 *    log with the staff member's name and the time.
 * 3. The server writes the line and the audit entry, then answers a five-minute private link
 *    (`openDocument`). The file shows here only: no "open in a new tab", no link to copy. A
 *    refusal keeps the dialog open with the server's words.
 */

export interface ScanFile {
  id: FileRef["id"];
  name: string;
  mime: string;
}

/** The reason step: the dialog before any file is asked for. */
function DocumentOpenDialog({
  doc,
  athleteName,
  onOpened,
  onCancel,
}: {
  doc: Pick<DocumentView, "id" | "typeLabel">;
  athleteName: string;
  onOpened: (opened: OpenedDocument, reason: DocumentOpenReason) => void;
  onCancel: () => void;
}) {
  const t = useT();
  const open = useOpenDocument();
  const [reason, setReason] = useState<DocumentOpenReason | null>(null);
  // The dialog closes itself after a confirm that resolved: that close is the file opening,
  // not a cancel.
  const done = useRef(false);
  const first = firstNameOf(athleteName);
  return (
    <DecisionDialog
      isOpen
      body={t("console.documents.open.subtitle")}
      cancelLabel={t("console.documents.open.cancel")}
      confirmLabel={t("console.documents.open.confirm")}
      extra={
        <div className="space-y-2">
          <Label className="type-small font-medium">{t("console.documents.open.why")}</Label>
          <TagGroup
            aria-label={t("console.documents.open.why")}
            selectedKeys={reason ? [reason] : []}
            selectionMode="single"
            onSelectionChange={(keys) => {
              const k = [...keys][0];
              setReason(OPEN_REASON_CHOICES.find((r) => r === k) ?? null);
            }}
          >
            <TagGroup.List className="flex-wrap gap-2 p-0.5">
              {OPEN_REASON_CHOICES.map((r) => (
                <Tag
                  key={r}
                  className="h-8 rounded-full border border-separator bg-surface px-3 font-normal whitespace-nowrap data-[hovered=true]:bg-surface-secondary data-[selected=true]:border-(--lit-edge) data-[selected=true]:bg-accent-soft data-[selected=true]:font-semibold"
                  id={r}
                  textValue={t(OPEN_REASON_KEYS[r])}
                >
                  {t(OPEN_REASON_KEYS[r])}
                </Tag>
              ))}
            </TagGroup.List>
          </TagGroup>
          <p className="type-small text-muted">
            {t("console.documents.open.hint", { name: first })}
          </p>
        </div>
      }
      note={
        reason === "other"
          ? {
              label: t("console.documents.open.noteLabel"),
              required: true,
              requiredMessage: t("console.documents.open.noteRequired"),
              maxLength: OPEN_NOTE_MAX,
              name: "openReasonNote",
            }
          : undefined
      }
      title={t("console.documents.open.title", { name: athleteName, document: doc.typeLabel })}
      tone="default"
      onConfirm={async (note) => {
        const missing = openStepMissing(reason, note);
        if (missing === "reason") throw new Error(t("console.documents.open.reasonRequired"));
        if (missing === "note") throw new Error(t("console.documents.open.noteRequired"));
        const chosen = reason!;
        // A refusal throws: the dialog stays open with the server's words (DecisionDialog).
        const opened = await open.mutateAsync({
          documentId: doc.id,
          ...openRequest(chosen, note),
        });
        done.current = true;
        onOpened(opened, chosen);
      }}
      onOpenChange={(o) => !o && !done.current && onCancel()}
    />
  );
}

/** The file, once opened: shown here only, with the line that says the view is logged. */
function OpenedScan({
  doc,
  file,
  athleteName,
  opened,
  reason,
  onClose,
}: {
  doc: Pick<DocumentView, "typeLabel">;
  file: ScanFile;
  athleteName: string;
  opened: OpenedDocument;
  reason: DocumentOpenReason;
  onClose: () => void;
}) {
  const t = useT();
  const label = t("console.athletes.documents.view", { type: doc.typeLabel });
  const first = firstNameOf(athleteName);
  return (
    <Modal.Backdrop isOpen onOpenChange={(o) => !o && onClose()}>
      <Modal.Container size="lg">
        <Modal.Dialog aria-label={label}>
          <Modal.CloseTrigger />
          <Modal.Header>
            <Modal.Heading>
              {t("console.documents.viewer.title", { document: doc.typeLabel, name: athleteName })}
            </Modal.Heading>
            <p className="type-small text-muted">
              <bdi>{file.name}</bdi>
            </p>
          </Modal.Header>
          <Modal.Body className="space-y-3">
            <Notice icon={Lock} kind="info" title={t("console.documents.viewer.loggedTitle")}>
              {opened.loggedForFamily
                ? t("console.documents.viewer.logged", {
                    name: first,
                    reason: t(OPEN_REASON_KEYS[reason]),
                  })
                : t("console.documents.viewer.loggedAudit")}
            </Notice>
            {file.mime === "application/pdf" ? (
              <object
                aria-label={label}
                className="h-[70vh] w-full rounded-surface border border-separator"
                data={opened.url}
                type="application/pdf"
              >
                <p className="type-small p-4 text-muted">
                  {t("console.athletes.documents.previewFailed")}
                </p>
              </object>
            ) : (
              <img
                alt={label}
                className="mx-auto max-h-[70vh] rounded-surface object-contain"
                referrerPolicy="no-referrer"
                src={opened.url}
              />
            )}
          </Modal.Body>
          <Modal.Footer>
            <Button slot="close" variant="tertiary">
              {t("console.athletes.common.close")}
            </Button>
          </Modal.Footer>
        </Modal.Dialog>
      </Modal.Container>
    </Modal.Backdrop>
  );
}

/** The scan still being checked (or refused by the check): says why, and nothing opens. */
function HeldScan({
  doc,
  file,
  onClose,
}: {
  doc: Pick<DocumentView, "typeLabel">;
  file: ScanFile;
  onClose: () => void;
}) {
  const t = useT();
  const scan = useFileScan(file.id);
  const helpKey = fileScanHelpKey(scan.state);
  return (
    <Modal.Backdrop isOpen onOpenChange={(o) => !o && onClose()}>
      <Modal.Container size="sm">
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
            <p className="type-small text-muted" role="status">
              {helpKey ? t(helpKey) : t("console.athletes.documents.previewLoading")}
            </p>
          </Modal.Body>
          <Modal.Footer>
            <Button slot="close" variant="tertiary">
              {t("console.athletes.common.close")}
            </Button>
          </Modal.Footer>
        </Modal.Dialog>
      </Modal.Container>
    </Modal.Backdrop>
  );
}

/**
 * A child's document scan, opened from its record: the scan check, then the reason, then the
 * file (ACA-3225). Each open asks again; the link is never kept.
 */
export function ScanPreview({
  doc,
  file,
  athleteName,
  onClose,
}: {
  doc: Pick<DocumentView, "id" | "typeLabel">;
  file: ScanFile;
  athleteName: string;
  onClose: () => void;
}) {
  const scan = useFileScan(file.id);
  const [opened, setOpened] = useState<{
    doc: OpenedDocument;
    reason: DocumentOpenReason;
  } | null>(null);
  if (opened)
    return (
      <OpenedScan
        athleteName={athleteName}
        doc={doc}
        file={file}
        opened={opened.doc}
        reason={opened.reason}
        onClose={onClose}
      />
    );
  if (scan.isPending) return null;
  if (!scan.canOpen) return <HeldScan doc={doc} file={file} onClose={onClose} />;
  return (
    <DocumentOpenDialog
      athleteName={athleteName}
      doc={doc}
      onCancel={onClose}
      onOpened={(d, reason) => setOpened({ doc: d, reason })}
    />
  );
}
