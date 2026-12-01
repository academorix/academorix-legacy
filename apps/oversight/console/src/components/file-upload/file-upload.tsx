import { UPLOAD_LIMITS, type FileRef, type UploadPurpose } from "@academorix/oversight-api";
import { useDeleteFile, useOversightUpload } from "@academorix/oversight-api/react";
import { ArrowUpFromLine, Camera } from "@gravity-ui/icons";
import { DropZone, useDropZonePickerContext } from "@heroui-pro/react/drop-zone";
import { useEffect, useState, type ReactNode } from "react";

import { useFmt } from "@/functions/format.function";
import {
  acceptOf,
  isBusy,
  isEmptyFile,
  itemStatus,
  offersCamera,
  pasteMakesSense,
  percentSent,
  phaseLineKey,
  precheck,
  REASON_VALUES,
  reasonKeyOf,
  rowAction,
  typeWords,
  type ReasonKey,
  type RowAction,
  type UploadPhaseName,
} from "@/functions/file-upload.function";
import { useI18n } from "@/components/i18n/i18n";

/*
 * The one upload control of the app (apps/academorix/help/src/internal/standards/ui.md "Uploads"): the Pro drop zone over
 * `useOversightUpload(purpose)`. What a purpose accepts and its size limit are written before anything
 * is chosen (`UPLOAD_LIMITS`, the server holds the same table); a file is dropped, chosen, or pasted
 * where that makes sense (a document or a logo, never a facility photo); a photo purpose also offers
 * the camera (`capture`). Each file is one row: its name and size, a determinate bar while the bytes
 * are sent and an open one while it is read, sent for the last time and scanned, then Ready; a refusal
 * says why in plain words ("A person may be in this photo: it was not kept"); Cancel stops the sending,
 * Try again resumes it where it stopped under the same intent, Remove deletes the file.
 *
 * `onChange(file)` hands the screen the `FileRef` once the file is clean, and `onChange(null)` when it
 * is replaced or removed; the screen sends `file.fileId` in its write, never a name. A file the record
 * already holds (a draft that kept its logo) is passed as `current`, drawn as done. The status is
 * announced politely (`aria-live`), no text is under 12 px, digits are Latin and sizes come from the
 * shared formatter.
 *
 * A photo picked from the gallery is not marked here: the mobile app flags a gallery pick later
 * (docs "Presence and proof": a visit photo must be taken, not chosen), and the server decides what to
 * do with the flag. For now the web accepts the camera or a file and the server's check has the word.
 */

export interface FileUploadProps {
  purpose: UploadPurpose;
  /** The field's name ("Logo on light backgrounds"): the accessible name of every control. */
  label: string;
  /** Show the label above the zone (a screen that names the field itself leaves it out). */
  showLabel?: boolean;
  /** One more line under the accepted kinds. */
  hint?: ReactNode;
  /** A file the record already holds, drawn as done. */
  current?: { name: string; size: number } | null;
  /** The clean file, or `null` when it is replaced or removed. Not used by a deferred control. */
  onChange?: (file: FileRef | null) => void;
  /**
   * Keep the chosen file on this device instead of sending it now (the inspector's photos: they wait in the
   * outbox and go after the answer they belong to, with or without a connection). The file is checked
   * against the purpose's limits as always; `onPicked` gets it, or `null` when it is replaced or removed.
   */
  deferred?: boolean;
  onPicked?: (file: File | null) => void;
  isDisabled?: boolean;
  /** Offer paste (default: where it makes sense for the purpose). */
  paste?: boolean;
  /** Offer the camera (default: for a photo purpose). */
  camera?: boolean;
  /**
   * Told when a file starts or stops being sent, so a form can hold its own button while the file is
   * on its way (a file that is not clean yet is not in the form's value).
   */
  onBusyChange?: (busy: boolean) => void;
  /** Told the reason (`photo_refused`, `too_large`, ...) when a file is refused or fails, so a screen can say more. */
  onFailed?: (reason: string) => void;
}

interface Shown {
  name: string;
  size: number;
  phase: UploadPhaseName;
  reason: string | null;
  /** The sending's progress, while it is on its way. */
  progress: { sent: number; total: number } | null;
  /** A file the record holds, a refused one before sending, or one kept on this device: no retry of a send. */
  kind: "upload" | "current" | "refused" | "held";
}

export function FileUpload({
  purpose,
  label,
  showLabel = false,
  hint,
  current,
  onChange,
  deferred = false,
  onPicked,
  isDisabled = false,
  paste,
  camera,
  onBusyChange,
  onFailed,
}: FileUploadProps) {
  const { t, td } = useI18n();
  const fmt = useFmt();
  const limit = UPLOAD_LIMITS[purpose];
  const upload = useOversightUpload(purpose);
  const remove = useDeleteFile();
  const [refused, setRefused] = useState<{ name: string; size: number; reason: ReasonKey } | null>(
    null,
  );
  const canPaste = paste ?? pasteMakesSense(limit);
  const canCamera = camera ?? offersCamera(limit);
  const { state } = upload;
  const [held, setHeld] = useState<{ name: string; size: number } | null>(null);

  const shown: Shown | null = held
    ? {
        name: held.name,
        size: held.size,
        phase: "done",
        reason: null,
        progress: null,
        kind: "held",
      }
    : refused
      ? {
          name: refused.name,
          size: refused.size,
          phase: "failed",
          reason: refused.reason,
          progress: null,
          kind: "refused",
        }
      : state.phase !== "idle"
        ? {
            name: state.file?.name ?? state.fileName ?? "",
            size: state.file?.size ?? state.progress?.total ?? 0,
            phase: state.phase,
            reason: state.reason,
            progress: state.progress,
            kind: "upload",
          }
        : current
          ? {
              name: current.name,
              size: current.size,
              phase: "done",
              reason: null,
              progress: null,
              kind: "current",
            }
          : null;

  const pick = (file: File | null | undefined) => {
    if (!file || isDisabled) return;
    // Choosing a file is replacing the one that stood here.
    onChange?.(null);
    onPicked?.(null);
    setHeld(null);
    setRefused(null);
    const found = isEmptyFile(file) ? "no_bytes" : precheck(file, limit);
    if (found) {
      upload.reset();
      setRefused({ name: file.name, size: file.size, reason: found });
      return;
    }
    if (deferred) {
      setHeld({ name: file.name, size: file.size });
      onPicked?.(file);
      return;
    }
    // The state of the hook shows the rest; a refused or broken send is not an error to catch here.
    upload.start(file).then(
      (done) => onChange?.(done),
      () => undefined,
    );
  };

  const run = (action: RowAction) => {
    if (action === "cancel") upload.cancel();
    else if (action === "retry")
      void upload.retry().then(
        (done) => onChange?.(done),
        () => undefined,
      );
    else if (action === "remove" || action === "choose_another") {
      // A file this control sent and nothing refers to yet is deleted; one the record holds stays
      // in the files until the record lets go (`file_in_use`).
      const sent = state.file?.fileId;
      upload.reset();
      setRefused(null);
      setHeld(null);
      onChange?.(null);
      onPicked?.(null);
      if (sent) remove.mutate({ fileId: sent }, { onError: () => undefined });
    }
  };

  const types = fmt.list(typeWords(limit));
  const limits = t(
    limit.facilityOnly ? "oversight.upload.limitsPhoto" : "oversight.upload.limits",
    {
      types,
      size: fmt.size(limit.maxBytes),
    },
  );

  const live = shown ? liveText(shown) : "";
  function liveText(row: Shown): string {
    if (row.kind === "current") return "";
    if (row.kind === "held") return `${row.name}: ${t("oversight.upload.held")}`;
    if (row.phase === "failed") return `${row.name}: ${reasonText(row.reason)}`;
    const line = phaseText(row);
    return line ? `${row.name}: ${line}` : "";
  }
  /** Under the name: the size, and where the file stands (a refusal says its reason below instead). */
  function metaText(row: Shown): string {
    const size = fmt.size(row.size);
    if (row.phase === "failed" || row.phase === "cancelled") return size;
    if (row.kind === "current") return `${size} · ${t("oversight.upload.onRecord")}`;
    if (row.kind === "held") return `${size} · ${t("oversight.upload.held")}`;
    return `${size} · ${phaseText(row)}`;
  }
  function phaseText(row: Shown): string {
    const key = phaseLineKey(row.phase);
    if (key === "uploading")
      return t("oversight.upload.phase.uploading", {
        sent: fmt.size(row.progress?.sent ?? 0),
        total: fmt.size(row.progress?.total ?? row.size),
      });
    return key ? t(`oversight.upload.phase.${key}`) : "";
  }
  function reasonText(reason: string | null): string {
    const key = reasonKeyOf(reason);
    const values: Record<string, string> = {};
    for (const v of REASON_VALUES[key] ?? [])
      values[v] = v === "limit" ? fmt.size(limit.maxBytes) : types;
    return td(`oversight.upload.reason.${key}`, t("oversight.upload.reason.unknown"), values);
  }

  const busy = shown ? isBusy(shown.phase) : false;
  useEffect(() => {
    onBusyChange?.(busy);
  }, [busy, onBusyChange]);
  const failedReason = shown?.phase === "failed" ? (shown.reason ?? "unknown") : null;
  useEffect(() => {
    if (failedReason) onFailed?.(failedReason);
  }, [failedReason, onFailed]);
  const action = shown
    ? shown.kind === "current" || shown.kind === "held"
      ? "remove"
      : rowAction(shown.phase, shown.reason)
    : "none";

  return (
    <div
      className="space-y-2"
      onPaste={(event) => {
        if (!canPaste || isDisabled || busy) return;
        const file = Array.from(event.clipboardData?.files ?? [])[0];
        if (!file) return;
        event.preventDefault();
        pick(file);
      }}
    >
      {showLabel ? <p className="text-sm font-medium">{label}</p> : null}
      <p aria-live="polite" className="sr-only" role="status">
        {live}
      </p>
      <DropZone.Root>
        {shown ? (
          <DropZone.FileList>
            <DropZone.FileItem key="file" status={itemStatus(shown.phase)}>
              <DropZone.FileFormatIcon
                color={shown.phase === "failed" || shown.phase === "cancelled" ? "red" : "gray"}
                format={extensionOf(shown.name)}
              />
              <DropZone.FileInfo>
                <DropZone.FileName>
                  <bdi dir="ltr">{shown.name}</bdi>
                </DropZone.FileName>
                <DropZone.FileMeta>{metaText(shown)}</DropZone.FileMeta>
                {busy ? (
                  <DropZone.FileProgress
                    aria-label={t("oversight.upload.progress", { name: shown.name })}
                    isIndeterminate={shown.phase !== "uploading"}
                    maxValue={100}
                    value={shown.phase === "uploading" ? percentSent(shown.progress) : undefined}
                  >
                    <DropZone.FileProgressTrack>
                      <DropZone.FileProgressFill />
                    </DropZone.FileProgressTrack>
                  </DropZone.FileProgress>
                ) : null}
                {shown.phase === "failed" ? (
                  <p className="text-xs text-danger" role="alert">
                    {reasonText(shown.reason)}
                  </p>
                ) : null}
                {shown.phase === "cancelled" ? (
                  <p className="text-xs text-muted">{t("oversight.upload.phase.cancelled")}</p>
                ) : null}
              </DropZone.FileInfo>
              {isDisabled ? null : <RowButton action={action} name={shown.name} onRun={run} />}
            </DropZone.FileItem>
          </DropZone.FileList>
        ) : null}

        {isDisabled || busy ? null : (
          <>
            <DropZone.Area
              aria-label={t("oversight.upload.dropNamed", { label })}
              onDrop={async (event) => {
                const item = event.items.find((i) => i.kind === "file");
                if (item && "getFile" in item) pick(await item.getFile());
              }}
            >
              <DropZone.Icon>
                <ArrowUpFromLine aria-hidden className="size-5" />
              </DropZone.Icon>
              <DropZone.Label>{t("oversight.upload.drop")}</DropZone.Label>
              <DropZone.Description>
                {limits}
                {canPaste ? ` ${t("oversight.upload.paste")}` : ""}
                {hint ? <span className="mt-0.5 block">{hint}</span> : null}
              </DropZone.Description>
              <DropZone.Trigger
                aria-label={t(
                  shown ? "oversight.upload.replaceNamed" : "oversight.upload.chooseNamed",
                  { label },
                )}
              >
                {shown ? t("oversight.upload.replace") : t("oversight.upload.choose")}
              </DropZone.Trigger>
              {canCamera ? (
                <DropZone.Root className="contents">
                  <DropZone.Trigger aria-label={t("oversight.upload.cameraNamed", { label })}>
                    <Camera aria-hidden className="size-4" />
                    {t("oversight.upload.camera")}
                  </DropZone.Trigger>
                  <DropZone.Input
                    accept={acceptOf(limit)}
                    aria-label={t("oversight.upload.cameraNamed", { label })}
                    capture="environment"
                    onSelect={(files: FileList) => pick(files.item(0))}
                  />
                </DropZone.Root>
              ) : null}
            </DropZone.Area>
            <DropZone.Input
              accept={acceptOf(limit)}
              aria-label={t("oversight.upload.chooseNamed", { label })}
              onSelect={(files: FileList) => pick(files.item(0))}
            />
          </>
        )}
      </DropZone.Root>
    </div>
  );
}

const extensionOf = (name: string): string => {
  const at = name.lastIndexOf(".");
  return at < 0 ? "" : name.slice(at + 1, at + 5).toUpperCase();
};

/** The row's one button: Cancel, Try again, Choose another or Remove, named with the file. */
function RowButton({
  action,
  name,
  onRun,
}: {
  action: RowAction;
  name: string;
  onRun: (action: RowAction) => void;
}) {
  const { t } = useI18n();
  const picker = useDropZonePickerContext();
  if (action === "none") return null;
  if (action === "retry")
    return (
      <DropZone.FileRetryTrigger
        aria-label={t("oversight.upload.retryNamed", { name })}
        onPress={() => onRun("retry")}
      >
        {t("oversight.upload.retry")}
      </DropZone.FileRetryTrigger>
    );
  if (action === "choose_another")
    return (
      <DropZone.FileRetryTrigger
        aria-label={t("oversight.upload.chooseAnotherNamed", { name })}
        onPress={() => {
          onRun("choose_another");
          picker.openFilePicker();
        }}
      >
        {t("oversight.upload.chooseAnother")}
      </DropZone.FileRetryTrigger>
    );
  const cancel = action === "cancel";
  return (
    <DropZone.FileRemoveTrigger
      aria-label={t(cancel ? "oversight.upload.cancelNamed" : "oversight.upload.removeNamed", {
        name,
      })}
      onPress={() => onRun(action)}
    >
      {t(cancel ? "oversight.upload.cancel" : "oversight.upload.remove")}
    </DropZone.FileRemoveTrigger>
  );
}
