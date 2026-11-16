/*
 * What a file upload shows, as pure functions (no React, no package runtime: types only, so the node
 * test runs this file as it is). `components/file-upload.tsx` is the one upload control; it reads the
 * phases and the reasons of `useOversightUpload` and asks this file what to say and what to offer.
 *
 *   phase    -> the line a person reads (and the live region says), whether the bar has a value
 *   reason   -> the sentence of the catalogue (`oversight.upload.reason.<key>`) and its values
 *   limits   -> what is accepted, shown before choosing, and checked before anything is sent
 *   retry    -> whether "Try again" resumes the same file or the person must choose another one
 */

export type UploadPhaseName =
  | "idle"
  | "hashing"
  | "creating"
  | "uploading"
  | "completing"
  | "scanning"
  | "done"
  | "failed"
  | "cancelled";

export interface LimitLike {
  maxBytes: number;
  contentTypes: readonly string[];
  extensions: readonly string[];
  facilityOnly: boolean;
}

export interface FileLike {
  name: string;
  size: number;
  type: string;
}

/** The phases in which something is on its way: the drop area is hidden and "Cancel" is offered. */
export const BUSY_PHASES: readonly UploadPhaseName[] = [
  "hashing",
  "creating",
  "uploading",
  "completing",
  "scanning",
];

export const isBusy = (phase: UploadPhaseName): boolean => BUSY_PHASES.includes(phase);

/** The bytes can still be stopped (the check on the server's side cannot be cancelled). */
export const canCancel = (phase: UploadPhaseName): boolean =>
  phase === "hashing" || phase === "creating" || phase === "uploading" || phase === "completing";

/* ------------------------------------------------------------------------------- the phases */

export type PhaseLineKey =
  | "hashing"
  | "creating"
  | "uploading"
  | "completing"
  | "scanning"
  | "done"
  | "cancelled";

/** The catalogue key of the line for a phase (`oversight.upload.phase.<key>`); `null` while idle or failed. */
export function phaseLineKey(phase: UploadPhaseName): PhaseLineKey | null {
  switch (phase) {
    case "hashing":
    case "creating":
    case "uploading":
    case "completing":
    case "scanning":
    case "done":
    case "cancelled":
      return phase;
    default:
      return null;
  }
}

/** Only the sending of the bytes has a number to show; every other wait is a bar with no value. */
export const hasProgressValue = (phase: UploadPhaseName): boolean => phase === "uploading";

/** A whole percentage 0 to 100 of the bytes sent (an empty file counts as sent). */
export function percentSent(progress: { sent: number; total: number } | null): number {
  if (!progress) return 0;
  if (progress.total <= 0) return 100;
  return Math.max(0, Math.min(100, Math.floor((progress.sent / progress.total) * 100)));
}

/* -------------------------------------------------------------------------------- the sizes */

export type SizeUnit = "byte" | "kilobyte" | "megabyte";

/**
 * The unit and the number a size is shown in (a thousand-step: "820 byte", "340 kB", "12 MB"); the
 * app formats the number through the shared formatter (`useFmt().size`), so the digits and the unit's
 * word are the language's. A limit written as 20 * 1024 * 1024 reads "20 MB", not "21 MB".
 */
export function sizeParts(bytes: number): { value: number; unit: SizeUnit } {
  const kb = 1024;
  const mb = kb * 1024;
  if (bytes < kb) return { value: Math.max(0, Math.round(bytes)), unit: "byte" };
  if (bytes < mb) return { value: Math.round((bytes / kb) * 10) / 10, unit: "kilobyte" };
  return { value: Math.round((bytes / mb) * 10) / 10, unit: "megabyte" };
}

/* ------------------------------------------------------------------------------- the limits */

/** The `accept` of the file picker: the purpose's endings. */
export const acceptOf = (limit: Pick<LimitLike, "extensions">): string =>
  limit.extensions.join(",");

/** The endings as words a person knows: `.jpeg` and `.jpg` are one kind, `.geojson` is GEOJSON. */
export function typeWords(limit: Pick<LimitLike, "extensions">): string[] {
  const out: string[] = [];
  for (const ext of limit.extensions) {
    const word = ext.replace(/^\./, "").toUpperCase();
    const same = word === "JPEG" ? "JPG" : word;
    if (!out.includes(same)) out.push(same);
  }
  return out;
}

const endingOf = (name: string): string => {
  const at = name.lastIndexOf(".");
  return at < 0 ? "" : name.slice(at).toLowerCase();
};

/**
 * What the app can tell before sending a byte: the file is too large, or its ending is not one the
 * purpose accepts. The server checks the same table and has the last word (a file with the right
 * ending and the wrong content is refused there).
 */
export function precheck(
  file: FileLike,
  limit: LimitLike,
): "too_large" | "unsupported_type" | null {
  if (!limit.extensions.includes(endingOf(file.name))) return "unsupported_type";
  if (file.size > limit.maxBytes) return "too_large";
  return null;
}

/** A file with nothing in it is not a file to send. */
export const isEmptyFile = (file: Pick<FileLike, "size">): boolean => file.size <= 0;

/* -------------------------------------------------------------------------------- the reasons */

/**
 * The reasons the upload contract names (`UploadRefusal`, `UploadFailure`, the error codes a send can
 * end in), each as the key under `oversight.upload.reason.`. Anything else is `unknown`.
 */
export const REASON_KEYS = [
  "too_large",
  "unsupported_type",
  "photo_refused",
  "unsafe_content",
  "malware_found",
  "rejected",
  "rejected_by_scan",
  "expired",
  "checksum_mismatch",
  "size_mismatch",
  "no_bytes",
  "too_many_uploads",
  "scan_timeout",
  "not_allowed",
  "permission_denied",
  "unavailable",
] as const;
export type ReasonKey = (typeof REASON_KEYS)[number] | "unknown";

export function reasonKeyOf(reason: string | null | undefined): ReasonKey {
  return (REASON_KEYS as readonly string[]).includes(reason ?? "")
    ? (reason as ReasonKey)
    : "unknown";
}

/** The values a reason's sentence needs: the limit for a large file, the accepted kinds for a wrong one. */
export type ReasonValue = "limit" | "types";
export const REASON_VALUES: Partial<Record<ReasonKey, readonly ReasonValue[]>> = {
  too_large: ["limit"],
  unsupported_type: ["types"],
};

/**
 * Whether "Try again" carries on with the same file. A refusal of the file itself (too large, wrong
 * kind, a person in the photo, unsafe, malware, no permission) is final: the person chooses another.
 */
export function retryable(reason: string | null | undefined): boolean {
  const key = reasonKeyOf(reason);
  return !(
    key === "too_large" ||
    key === "unsupported_type" ||
    key === "photo_refused" ||
    key === "unsafe_content" ||
    key === "malware_found" ||
    key === "rejected" ||
    key === "rejected_by_scan" ||
    key === "not_allowed" ||
    key === "permission_denied"
  );
}

export type RowAction = "cancel" | "retry" | "choose_another" | "remove" | "none";

/**
 * The one action a row leads with: Cancel while the bytes are on their way, Try again after a failure
 * that can carry on (and after a cancel), "Choose another" after a refusal, Remove once it is done.
 * Remove is also offered next to a refusal that kept the refused file (the server holds it).
 */
export function rowAction(phase: UploadPhaseName, reason: string | null): RowAction {
  if (canCancel(phase)) return "cancel";
  if (phase === "done") return "remove";
  if (phase === "cancelled") return "retry";
  if (phase === "failed") return retryable(reason) ? "retry" : "choose_another";
  return "none";
}

/** The state of the drop zone's file row. */
export function itemStatus(phase: UploadPhaseName): "complete" | "failed" | "uploading" {
  if (phase === "done") return "complete";
  if (phase === "failed" || phase === "cancelled") return "failed";
  return "uploading";
}

/**
 * Whether the file is one a person may paste from the clipboard: a document or a picture of a
 * document (evidence, an appeal, a logo), never a facility photo (a photo is taken for the visit, with
 * the camera) and never a data file.
 */
export function pasteMakesSense(limit: Pick<LimitLike, "facilityOnly" | "extensions">): boolean {
  if (limit.facilityOnly) return false;
  return limit.extensions.some((e) => e === ".png" || e === ".jpg" || e === ".jpeg");
}

/** A photo purpose offers the camera (`capture`), next to choosing a file. */
export const offersCamera = (limit: Pick<LimitLike, "facilityOnly">): boolean => limit.facilityOnly;
