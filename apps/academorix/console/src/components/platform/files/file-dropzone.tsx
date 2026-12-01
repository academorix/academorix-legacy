import {
  checkUploadFile,
  isUploadAborted,
  mimeAccepted,
  mimeOf,
  UPLOAD_ACCEPTED_MIME,
  UPLOAD_MAX_BYTES,
  UPLOAD_MAX_FILES,
  UPLOAD_SVG_MIME,
  type FileRef,
  type FileStatus,
  type UploadPurpose,
  type UploadRejection,
} from "@academorix/api";
import { useEntityDocumentUrl, useFileDownloadUrl, useFileUpload } from "@academorix/api/react";
import type { BusinessEntityId } from "@academorix/domain";
import {
  ArrowRotateLeft,
  CircleCheckFill,
  CircleExclamationFill,
  CircleInfo,
  CloudArrowUpIn,
  ShieldExclamation,
} from "@gravity-ui/icons";
import { Button, Chip, Spinner } from "@heroui/react";
import { DropZone } from "@heroui-pro/react/drop-zone";
import { clsx } from "clsx";
import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";

import { useI18n } from "@/components/i18n/i18n";

import { MediaPicker } from "./media-picker";
import { UPLOADS_UNAVAILABLE_KEY, uploadFailure } from "./upload-failure";

/*
 * <FileDropzone> — the one upload field of the console (README.md next to this file).
 * Built on the HeroUI Pro DropZone; every byte goes through `useFileUpload` (services/platform/files:
 * signed PUT to the private bucket, then the virus scan). The form only ever holds FileRefs.
 * Every slot also carries the shared <MediaPicker> (ACA-893): it shows only where the slot may
 * take a photo from the academy's media library, and hands back a copied FileRef.
 */

type Phase =
  | "preparing"
  | "uploading"
  | "scanning"
  | "clean"
  | "infected"
  | "unscannable"
  | "failed"
  /** ACA-2192: this environment has no virus scanner, so nothing was stored; not an error. */
  | "unavailable";
/** Quarantined by the virus scan: never downloadable, dropped from the form. */
const quarantined = (p: Phase) => p === "infected" || p === "unscannable";

interface Upload {
  key: string;
  /** The picked file — kept for retry and the local preview. */
  file: File;
  name: string;
  mime: string;
  size: number;
  phase: Phase;
  progress: number;
  error: string | null;
  /** Set once completeUpload answered; the ref is then in `value`. */
  refId: string | null;
  /** Local object URL for an image preview (revoked on remove / unmount). */
  previewUrl: string | null;
}

interface Common {
  /** What the file is for — the service's allow-list (`UPLOAD_PURPOSES`). */
  purpose: UploadPurpose;
  /** The field's visible label (defaults to "Drag files here…"). */
  label?: string;
  /** Helper text under the label (defaults to "PDF or JPEG… up to 10 MB each"). */
  description?: string;
  /** MIME types (or `image/*`), narrowed to what the service accepts. */
  accept?: readonly string[];
  /**
   * Academy logo slots only, while the `branding.svgLogo` flag is on: also take an SVG. The
   * service stores a sanitised copy and says why when it refuses one.
   */
  allowSvg?: boolean;
  /** Per-file limit in bytes; never above the service's 10 MB. */
  maxSizeBytes?: number;
  isRequired?: boolean;
  isDisabled?: boolean;
  /** True while any file is still preparing / uploading — block the form's submit. */
  onBusyChange?: (busy: boolean) => void;
  /**
   * Single-file fields: the browser's local copy of the newest image (an object URL, revoked on
   * replace / unmount), so a screen can preview it while the server still scans. null otherwise.
   */
  onPreviewChange?: (url: string | null) => void;
  /**
   * A business entity's legal documents (row 12.33): saved files are signed through the entity,
   * so every academy of the account can open them, and each row gets an Open link.
   */
  entityId?: BusinessEntityId;
  className?: string;
}

export type FileDropzoneProps = Common &
  (
    | {
        multiple: true;
        value: readonly FileRef[];
        onChange: (value: FileRef[]) => void;
        /** Most files the field takes (defaults to the service's 5). */
        maxFiles?: number;
      }
    | {
        multiple?: false;
        value: FileRef | null;
        onChange: (value: FileRef | null) => void;
        maxFiles?: never;
      }
  );

type DropEvent = Parameters<NonNullable<DropZone["AreaProps"]["onDrop"]>>[0];

const PREVIEWABLE = ["image/jpeg", "image/png", "image/webp"];

const FORMAT_LABEL: Readonly<Record<string, string>> = {
  "application/pdf": "PDF",
  "image/jpeg": "JPEG",
  "image/png": "PNG",
  "image/heic": "HEIC",
  "image/webp": "WebP",
  [UPLOAD_SVG_MIME]: "SVG",
};
const FORMAT_COLOR: Readonly<Record<string, "red" | "blue" | "green" | "purple" | "gray">> = {
  "application/pdf": "red",
  "image/jpeg": "blue",
  "image/png": "green",
  "image/heic": "purple",
  "image/webp": "green",
};

const toPhase = (s: FileStatus): Phase => (s === "pending" ? "uploading" : s);
const itemStatus = (p: Phase): "uploading" | "complete" | "failed" =>
  p === "clean"
    ? "complete"
    : p === "failed" || p === "unavailable" || quarantined(p)
      ? "failed"
      : "uploading";

let seq = 0;
const nextKey = () => `u${++seq}`;

export function FileDropzone(props: FileDropzoneProps) {
  const { purpose, isDisabled, isRequired, onBusyChange, onPreviewChange, className, entityId } =
    props;
  const multiple = props.multiple === true;
  const { t, format } = useI18n();
  const uploader = useFileUpload({ purpose });
  const fieldId = useId();

  // --- limits -------------------------------------------------------------------------------
  const allowSvg = props.allowSvg === true && purpose === "brand_logo";
  const accept = useMemo(
    () =>
      (allowSvg ? [...UPLOAD_ACCEPTED_MIME, UPLOAD_SVG_MIME] : UPLOAD_ACCEPTED_MIME).filter(
        (m) => !props.accept || mimeAccepted(m, props.accept),
      ),
    [props.accept, allowSvg],
  );
  const maxSizeBytes = Math.min(props.maxSizeBytes ?? UPLOAD_MAX_BYTES, UPLOAD_MAX_BYTES);
  const maxFiles = multiple ? Math.max(1, props.maxFiles ?? UPLOAD_MAX_FILES) : 1;

  const sizeLabel = useCallback(
    (bytes: number) =>
      bytes >= 1024 * 1024
        ? format.number(bytes / (1024 * 1024), {
            style: "unit",
            unit: "megabyte",
            maximumFractionDigits: 1,
          })
        : format.number(Math.max(1, Math.round(bytes / 1024)), {
            style: "unit",
            unit: "kilobyte",
          }),
    [format],
  );
  const typesLabel = useMemo(
    () =>
      format.list(
        accept.map((m) => FORMAT_LABEL[m] ?? m),
        "disjunction",
      ),
    [accept, format],
  );

  // --- value (always handled as a list) ------------------------------------------------------
  const refs: readonly FileRef[] = useMemo(
    () => (props.multiple ? props.value : props.value ? [props.value] : []),
    [props.multiple, props.value],
  );
  // Async upload steps read the latest value / onChange through refs (synced after render).
  const refsRef = useRef(refs);
  const onChangeRef = useRef(props.onChange);
  useLayoutEffect(() => {
    refsRef.current = refs;
    onChangeRef.current = props.onChange;
  });
  const emit = useCallback(
    (next: FileRef[]) => {
      if (multiple) (onChangeRef.current as (v: FileRef[]) => void)(next);
      else (onChangeRef.current as (v: FileRef | null) => void)(next[next.length - 1] ?? null);
    },
    [multiple],
  );

  // --- local uploads -------------------------------------------------------------------------
  const [uploads, setUploads] = useState<Upload[]>([]);
  const [errors, setErrors] = useState<string[]>([]);
  const controllers = useRef(new Map<string, AbortController>());
  const previews = useRef(new Set<string>());

  const patch = useCallback((key: string, p: Partial<Upload>) => {
    setUploads((prev) => prev.map((u) => (u.key === key ? { ...u, ...p } : u)));
  }, []);

  // Abort in-flight work and free previews on unmount.
  useEffect(() => {
    const ctl = controllers.current;
    const urls = previews.current;
    return () => {
      for (const c of ctl.values()) c.abort();
      for (const u of urls) URL.revokeObjectURL(u);
    };
  }, []);

  const busy = uploads.some((u) => u.phase === "preparing" || u.phase === "uploading");
  useEffect(() => {
    onBusyChange?.(busy);
  }, [busy, onBusyChange]);

  const run = useCallback(
    async (u: Upload) => {
      const ctl = new AbortController();
      controllers.current.set(u.key, ctl);
      patch(u.key, { phase: "preparing", progress: 0, error: null });
      try {
        const ref = await uploader.upload(u.file, {
          allowSvg,
          signal: ctl.signal,
          onProgress: (f) => patch(u.key, { phase: "uploading", progress: f }),
        });
        const base = multiple ? refsRef.current.filter((r) => r.id !== ref.id) : [];
        emit([...base, ref]);
        patch(u.key, { refId: ref.id, phase: toPhase(ref.status), progress: 1 });
        if (ref.status === "scanning" || ref.status === "pending") {
          const status = await uploader.pollStatus(ref.id, { signal: ctl.signal });
          if (status === "infected" || status === "unscannable") {
            // Never leave a quarantined file in the form: drop the ref, keep the row to explain.
            emit(refsRef.current.filter((r) => r.id !== ref.id));
            patch(u.key, { refId: null, phase: status });
          } else {
            emit(refsRef.current.map((r) => (r.id === ref.id ? { ...r, status } : r)));
            patch(u.key, { phase: toPhase(status) });
          }
        }
      } catch (e) {
        if (isUploadAborted(e)) return;
        // No scanner here (ACA-2192): say so plainly; a retry can't help, the field stays optional.
        const failure = uploadFailure(e);
        patch(u.key, {
          phase: failure.phase,
          error: failure.phase === "failed" ? (failure.error ?? t("files.error.generic")) : null,
        });
      } finally {
        controllers.current.delete(u.key);
      }
    },
    [allowSvg, emit, multiple, patch, t, uploader],
  );

  const removeUpload = useCallback((u: Upload) => {
    controllers.current.get(u.key)?.abort();
    controllers.current.delete(u.key);
    if (u.previewUrl) {
      URL.revokeObjectURL(u.previewUrl);
      previews.current.delete(u.previewUrl);
    }
    setUploads((prev) => prev.filter((x) => x.key !== u.key));
  }, []);

  const removeRef = useCallback(
    (id: string) => {
      const local = uploads.find((u) => u.refId === id);
      if (local) removeUpload(local);
      emit(refsRef.current.filter((r) => r.id !== id));
    },
    [emit, removeUpload, uploads],
  );

  const rejectionMessage = useCallback(
    (why: UploadRejection, name: string) => {
      switch (why) {
        case "type":
          return t("files.error.type", { name, types: typesLabel });
        case "size":
          return t("files.error.size", { name, size: sizeLabel(maxSizeBytes) });
        case "empty":
          return t("files.error.empty", { name });
        case "name":
          return t("files.error.name", { name });
      }
    },
    [maxSizeBytes, sizeLabel, t, typesLabel],
  );

  const addFiles = useCallback(
    (incoming: File[]) => {
      if (isDisabled || incoming.length === 0) return;
      const problems: string[] = [];
      const ok: File[] = [];
      for (const f of incoming) {
        const why = checkUploadFile(f, { accept, maxSizeBytes, allowSvg });
        if (why) problems.push(rejectionMessage(why, f.name));
        else ok.push(f);
      }
      let picked = ok;
      if (multiple) {
        const inFlight = uploads.filter((u) => u.refId === null && !quarantined(u.phase)).length;
        const room = Math.max(0, maxFiles - refs.length - inFlight);
        if (picked.length > room) {
          problems.push(t("files.error.count", { count: maxFiles }));
          picked = picked.slice(0, room);
        }
      } else if (picked.length > 0) {
        // Single: the newest file replaces whatever was there.
        if (incoming.length > 1) problems.push(t("files.error.count", { count: 1 }));
        picked = picked.slice(0, 1);
        for (const u of uploads) removeUpload(u);
        if (refs.length) emit([]);
      }
      setErrors(problems);
      const fresh = picked.map((file): Upload => {
        const mime = mimeOf(file);
        const previewUrl = PREVIEWABLE.includes(mime) ? URL.createObjectURL(file) : null;
        if (previewUrl) previews.current.add(previewUrl);
        return {
          key: nextKey(),
          file,
          name: file.name,
          mime,
          size: file.size,
          phase: "preparing",
          progress: 0,
          error: null,
          refId: null,
          previewUrl,
        };
      });
      if (!fresh.length) return;
      setUploads((prev) => [...prev, ...fresh]);
      for (const u of fresh) void run(u);
    },
    [
      accept,
      allowSvg,
      emit,
      isDisabled,
      maxFiles,
      maxSizeBytes,
      multiple,
      refs.length,
      rejectionMessage,
      removeUpload,
      run,
      t,
      uploads,
    ],
  );

  // A photo picked from the media library (ACA-893): already a clean FileRef, kept like an upload.
  const pickFromLibrary = useCallback(
    (ref: FileRef) => {
      if (multiple) {
        const kept = refsRef.current.filter((r) => r.id !== ref.id);
        if (kept.length >= maxFiles) {
          setErrors([t("files.error.count", { count: maxFiles })]);
          return;
        }
        setErrors([]);
        emit([...kept, ref]);
      } else {
        for (const u of uploads) removeUpload(u);
        setErrors([]);
        emit([ref]);
      }
    },
    [emit, maxFiles, multiple, removeUpload, t, uploads],
  );
  // The library hands over EXIF-free WebP copies: only where the slot takes them.
  const libraryFits = accept.includes("image/webp");

  const onDrop = useCallback(
    async (e: DropEvent) => {
      const files: File[] = [];
      for (const item of e.items) if (item.kind === "file") files.push(await item.getFile());
      addFiles(files);
    },
    [addFiles],
  );

  // --- rows: the value's refs (with their local upload, if any), then uploads not in the value --
  const rows = useMemo(() => {
    const byRef = new Map(uploads.filter((u) => u.refId).map((u) => [u.refId!, u]));
    const fromValue = refs.map((r) => ({ ref: r, upload: byRef.get(r.id) ?? null }));
    const loose = uploads
      .filter((u) => !u.refId || !refs.some((r) => r.id === u.refId))
      .map((u) => ({ ref: null, upload: u }));
    return [...fromValue, ...loose];
  }, [refs, uploads]);

  const compact = !multiple && rows.length > 0;
  const localPreview = (!multiple && rows[0]?.upload?.previewUrl) || null;
  useEffect(() => {
    onPreviewChange?.(localPreview);
  }, [localPreview, onPreviewChange]);
  const labelText =
    props.label ?? (multiple ? t("files.dropzone.label") : t("files.dropzone.labelSingle"));
  const descriptionText =
    props.description ??
    t("files.dropzone.description", { types: typesLabel, size: sizeLabel(maxSizeBytes) });
  const triggerText = multiple ? t("files.dropzone.browse") : t("files.dropzone.browseSingle");

  if (compact) {
    const { ref, upload } = rows[0]!;
    return (
      <div className={clsx("w-full space-y-2", className)} aria-busy={busy || undefined}>
        <FileCard
          fileRef={ref}
          upload={upload}
          accept={accept}
          entityId={entityId}
          sizeLabel={sizeLabel}
          isDisabled={isDisabled}
          onFiles={addFiles}
          onRemove={() => (ref ? removeRef(ref.id) : upload && removeUpload(upload))}
          onRetry={upload ? () => void run(upload) : undefined}
        />
        {libraryFits ? (
          <MediaPicker isDisabled={isDisabled} purpose={purpose} onPick={pickFromLibrary} />
        ) : null}
        {errors.length > 0 ? (
          <ul className="m-0 list-none space-y-1 p-0 type-small text-danger" role="alert">
            {errors.map((msg, i) => (
              <li key={i} className="flex items-start gap-1.5">
                <CircleExclamationFill aria-hidden className="mt-0.5 size-3.5 shrink-0" />
                <span>{msg}</span>
              </li>
            ))}
          </ul>
        ) : null}
      </div>
    );
  }

  return (
    <DropZone
      className={clsx("w-full", className)}
      data-busy={busy || undefined}
      aria-busy={busy || undefined}
    >
      <DropZone.Area
        aria-describedby={`${fieldId}-desc`}
        isDisabled={isDisabled}
        onDrop={(e) => void onDrop(e)}
      >
        <DropZone.Icon>
          <CloudArrowUpIn aria-hidden />
        </DropZone.Icon>
        <DropZone.Label>
          {labelText}
          {/* Required carries no mark (ui.md 5g.6); a screen reader still hears it. */}
          {isRequired ? <span className="sr-only">{t("files.dropzone.required")}</span> : null}
        </DropZone.Label>
        <DropZone.Description id={`${fieldId}-desc`}>{descriptionText}</DropZone.Description>
        <DropZone.Trigger isDisabled={isDisabled}>{triggerText}</DropZone.Trigger>
      </DropZone.Area>
      <DropZone.Input
        accept={accept.join(",")}
        aria-label={labelText}
        disabled={isDisabled}
        multiple={multiple}
        onSelect={(list) => addFiles(Array.from(list))}
      />
      {libraryFits ? (
        <MediaPicker
          className="mt-2 self-start"
          isDisabled={isDisabled}
          purpose={purpose}
          onPick={pickFromLibrary}
        />
      ) : null}

      {errors.length > 0 ? (
        <ul className="m-0 list-none space-y-1 p-0 type-small text-danger" role="alert">
          {errors.map((msg, i) => (
            <li key={i} className="flex items-start gap-1.5">
              <CircleExclamationFill aria-hidden className="mt-0.5 size-3.5 shrink-0" />
              <span>{msg}</span>
            </li>
          ))}
        </ul>
      ) : null}

      {rows.length > 0 ? (
        <DropZone.FileList aria-label={t("files.dropzone.list")} role="list">
          {rows.map(({ ref, upload }) => (
            <FileRow
              key={upload?.key ?? ref!.id}
              fileRef={ref}
              upload={upload}
              entityId={entityId}
              sizeLabel={sizeLabel}
              isDisabled={isDisabled}
              onRemove={() => (ref ? removeRef(ref.id) : upload && removeUpload(upload))}
              onRetry={upload ? () => void run(upload) : undefined}
            />
          ))}
        </DropZone.FileList>
      ) : null}

      {busy ? (
        <span className="sr-only" aria-live="polite">
          {t("files.dropzone.busy")}
        </span>
      ) : null}
    </DropZone>
  );
}

/** What a row (list item or single-file card) shows: local copy first, else a signed URL once clean. */
function useRowView(fileRef: FileRef | null, upload: Upload | null, entityId?: BusinessEntityId) {
  const { t, format } = useI18n();
  const name = upload?.name ?? fileRef?.name ?? "";
  const mime = upload?.mime ?? fileRef?.mime ?? "";
  const size = upload?.size ?? fileRef?.sizeBytes ?? 0;
  const phase: Phase = upload?.phase ?? toPhase(fileRef?.status ?? "clean");

  // A saved image (no local file): a short-lived signed URL, only once it is clean. An entity's
  // documents are signed through the entity, for every saved clean file (the Open link).
  const saved = !upload && fileRef && fileRef.status === "clean" ? fileRef.id : null;
  const remote = useFileDownloadUrl(
    !entityId &&
      !upload?.previewUrl &&
      fileRef &&
      fileRef.status === "clean" &&
      PREVIEWABLE.includes(mime)
      ? fileRef.id
      : null,
  );
  const vouched = useEntityDocumentUrl(entityId ?? null, entityId ? saved : null);
  const openUrl = vouched.data?.url ?? null;
  const preview =
    upload?.previewUrl ??
    remote.data?.url ??
    (openUrl && PREVIEWABLE.includes(mime) ? openUrl : null);

  const statusText =
    phase === "preparing"
      ? t("files.status.preparing")
      : phase === "uploading"
        ? t("files.status.uploading", { percent: format.percent(upload?.progress ?? 0) })
        : phase === "scanning"
          ? t("files.status.scanning")
          : phase === "clean"
            ? t("files.status.clean")
            : phase === "infected"
              ? t("files.status.infected")
              : phase === "unscannable"
                ? t("files.status.unscannable")
                : phase === "unavailable"
                  ? t(UPLOADS_UNAVAILABLE_KEY)
                  : (upload?.error ?? t("files.status.failed"));
  return { name, mime, size, phase, preview, statusText, openUrl };
}

function FileRow({
  fileRef,
  upload,
  entityId,
  sizeLabel,
  isDisabled,
  onRemove,
  onRetry,
}: {
  fileRef: FileRef | null;
  upload: Upload | null;
  entityId?: BusinessEntityId;
  sizeLabel: (bytes: number) => string;
  isDisabled?: boolean;
  onRemove: () => void;
  onRetry?: () => void;
}) {
  const { t } = useI18n();
  const { name, mime, size, phase, preview, statusText, openUrl } = useRowView(
    fileRef,
    upload,
    entityId,
  );

  return (
    <DropZone.FileItem role="listitem" status={itemStatus(phase)}>
      {preview ? (
        <img
          alt={t("files.preview.alt", { name })}
          className="size-10 shrink-0 rounded-surface border border-separator object-cover"
          src={preview}
        />
      ) : (
        <DropZone.FileFormatIcon
          aria-hidden
          color={FORMAT_COLOR[mime] ?? "gray"}
          format={FORMAT_LABEL[mime] ?? ""}
        />
      )}
      <DropZone.FileInfo>
        <DropZone.FileName title={name}>
          <bdi>{name}</bdi>
        </DropZone.FileName>
        <DropZone.FileMeta>
          <span className="inline-flex flex-wrap items-center gap-1">
            <span>{sizeLabel(size)}</span>
            <span aria-hidden>·</span>
            <span
              aria-live="polite"
              className={clsx(
                "inline-flex items-center gap-1",
                phase === "clean" && "text-success",
                (phase === "failed" || quarantined(phase)) && "text-danger",
              )}
            >
              {phase === "clean" ? <CircleCheckFill aria-hidden className="size-3" /> : null}
              {quarantined(phase) ? <ShieldExclamation aria-hidden className="size-3" /> : null}
              {phase === "failed" ? <CircleExclamationFill aria-hidden className="size-3" /> : null}
              {phase === "unavailable" ? <CircleInfo aria-hidden className="size-3" /> : null}
              {statusText}
            </span>
          </span>
        </DropZone.FileMeta>
        {phase === "preparing" || phase === "uploading" || phase === "scanning" ? (
          <DropZone.FileProgress
            aria-label={statusText}
            isIndeterminate={phase !== "uploading"}
            value={Math.round((upload?.progress ?? 0) * 100)}
          >
            <DropZone.FileProgressTrack>
              <DropZone.FileProgressFill />
            </DropZone.FileProgressTrack>
          </DropZone.FileProgress>
        ) : null}
      </DropZone.FileInfo>
      {openUrl ? (
        <a
          aria-label={t("files.action.openNamed", { name })}
          className="inline-flex min-h-11 items-center px-2 type-small font-semibold text-mark underline-offset-4 hover:underline sm:min-h-9"
          href={openUrl}
          rel="noopener noreferrer"
          target="_blank"
        >
          {t("files.action.open")}
        </a>
      ) : null}
      {phase === "failed" && onRetry ? (
        <DropZone.FileRetryTrigger
          aria-label={t("files.action.retryNamed", { name })}
          isDisabled={isDisabled}
          onPress={onRetry}
        >
          <ArrowRotateLeft aria-hidden className="size-4 rtl:-scale-x-100" />
          <span className="sr-only sm:not-sr-only sm:ms-1">{t("files.action.retry")}</span>
        </DropZone.FileRetryTrigger>
      ) : null}
      <DropZone.FileRemoveTrigger
        aria-label={t("files.action.remove", { name })}
        isDisabled={isDisabled}
        onPress={onRemove}
      />
    </DropZone.FileItem>
  );
}

/** Single-file field with a value: one compact card; a drop on it replaces the file. */
function FileCard({
  fileRef,
  upload,
  accept,
  entityId,
  sizeLabel,
  isDisabled,
  onFiles,
  onRemove,
  onRetry,
}: {
  fileRef: FileRef | null;
  upload: Upload | null;
  accept: readonly string[];
  entityId?: BusinessEntityId;
  sizeLabel: (bytes: number) => string;
  isDisabled?: boolean;
  onFiles: (files: File[]) => void;
  onRemove: () => void;
  onRetry?: () => void;
}) {
  const { t } = useI18n();
  const { name, mime, size, phase, preview, statusText } = useRowView(fileRef, upload, entityId);
  const inputRef = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  const working = phase === "preparing" || phase === "uploading" || phase === "scanning";
  const bad = phase === "failed" || quarantined(phase);

  return (
    <div
      className={clsx(
        "flex flex-wrap items-center gap-3 rounded-surface border p-3",
        over ? "border-mark bg-accent/10" : "border-separator bg-surface",
      )}
      role="group"
      aria-label={name}
      title={over ? undefined : t("files.card.dropHint")}
      onDragOver={(e) => {
        if (isDisabled) return;
        e.preventDefault();
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setOver(false);
        if (!isDisabled) onFiles(Array.from(e.dataTransfer.files));
      }}
    >
      {preview ? (
        <img
          alt={t("files.preview.alt", { name })}
          className="size-12 shrink-0 rounded-surface border border-separator bg-surface-secondary object-contain"
          src={preview}
        />
      ) : (
        <DropZone.FileFormatIcon
          aria-hidden
          color={FORMAT_COLOR[mime] ?? "gray"}
          format={FORMAT_LABEL[mime] ?? ""}
        />
      )}
      <div className="min-w-0 flex-1">
        <p className="truncate type-small font-medium" title={name}>
          <bdi>{name}</bdi>
        </p>
        <p className="type-caption text-muted">{sizeLabel(size)}</p>
      </div>
      <Chip
        aria-live="polite"
        color={
          phase === "clean"
            ? "success"
            : bad
              ? "danger"
              : phase === "unavailable"
                ? "warning"
                : "default"
        }
        size="sm"
        variant="soft"
      >
        {working ? <Spinner size="sm" /> : null}
        {phase === "clean" ? <CircleCheckFill aria-hidden className="size-3" /> : null}
        {quarantined(phase) ? <ShieldExclamation aria-hidden className="size-3" /> : null}
        {phase === "failed" ? <CircleExclamationFill aria-hidden className="size-3" /> : null}
        {phase === "unavailable" ? <CircleInfo aria-hidden className="size-3" /> : null}
        <Chip.Label>{statusText}</Chip.Label>
      </Chip>
      <div className="flex items-center gap-1">
        {phase === "failed" && onRetry ? (
          <Button
            aria-label={t("files.action.retryNamed", { name })}
            isDisabled={isDisabled}
            size="sm"
            variant="secondary"
            onPress={onRetry}
          >
            <ArrowRotateLeft aria-hidden className="size-4 rtl:-scale-x-100" />
            {t("files.action.retry")}
          </Button>
        ) : null}
        <Button
          aria-label={t("files.card.replaceNamed", { name })}
          isDisabled={isDisabled}
          size="sm"
          variant="tertiary"
          onPress={() => inputRef.current?.click()}
        >
          {t("files.dropzone.replace")}
        </Button>
        <Button
          aria-label={t("files.action.remove", { name })}
          isDisabled={isDisabled}
          size="sm"
          variant="danger-soft"
          onPress={onRemove}
        >
          {t("files.card.remove")}
        </Button>
      </div>
      <input
        ref={inputRef}
        accept={accept.join(",")}
        aria-hidden
        className="sr-only"
        disabled={isDisabled}
        tabIndex={-1}
        type="file"
        onChange={(e) => {
          onFiles(Array.from(e.target.files ?? []));
          e.target.value = "";
        }}
      />
    </div>
  );
}
