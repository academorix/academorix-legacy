import type { FileRef, FilesApi, UploadPurpose, UploadRefusal } from "../../contracts/files";
import {
  DOWNLOAD_URL_SECONDS,
  MAX_OPEN_UPLOADS,
  PREVIEW_PURPOSES,
  PREVIEW_URL_SECONDS,
  UPLOAD_LIMITS,
  UPLOAD_PURPOSES,
  UPLOAD_URL_SECONDS,
} from "../../contracts/files";
import { ApiError, type ApiFieldError } from "../errors";
import { sha256Hex } from "../sha256";
import { recordAudit } from "./admin-state";
import { authStateOf } from "./auth-data";
import { LOCAL_NOW } from "./base";
import { PERSON_IN_PHOTO } from "./field-data";
import {
  filesOf,
  nextId,
  objectStoreOf,
  type StoredFile,
  type StoredUpload,
  type Uploader,
} from "./files-data";
import type { FixtureRuntime } from "./runtime";

/*
 * FILES domain on the demo's object store (apps/academorix/docs/src/internal/specs/oversight-api.md, "Files and exports").
 * The fixture enforces what the server does: the purpose's size and type, the signed URL's
 * 15 minutes, the checksum and size of what arrived, and a scan that takes a moment (`pending`,
 * then `clean`, or `rejected` with its reason). The scan is deterministic: an image with script
 * in it is `unsafe_content`, a file holding the standard anti-virus test string is
 * `malware_found`, and a facility photo whose name or tags mark a person is `photo_refused`.
 */

/** How long the scan of a file takes. */
export const SCAN_MS = 1500;

/** The standard anti-virus test string: a file holding it is "infected" in every scanner. */
const MALWARE_TEST_MARK = "X5O!P%@AP[4\\PZX54(P^)7CC)7}$EICAR";
const ACTIVE_CONTENT = /<script|\son[a-z]+\s*=|javascript:/i;

const text = (bytes: Uint8Array) => new TextDecoder("utf-8", { fatal: false }).decode(bytes);

const invalid = (field: string, message: string, reason: string) =>
  new ApiError("invalid_argument", message, [{ field, message }], reason);
const refused = (message: string, reason: string) =>
  new ApiError("failed_precondition", message, [], reason);

/* ─────────────────────────────────── who ─────────────────────────────────── */

/** The signed-in official, or `null` (never throws: the caller decides). */
function peekOfficial(rt: FixtureRuntime) {
  const world = rt.world();
  const official = world.officials.find((o) => o.id === rt.state.officialId);
  return official ? { world, official } : null;
}

/** The identity an upload of this purpose is made as, or the error a caller gets. */
function uploaderFor(rt: FixtureRuntime, purpose: UploadPurpose): Uploader {
  const me = peekOfficial(rt);
  const academy = (): Uploader => ({ kind: "academy", key: rt.state.academySide.viewer.academy });
  const official = (
    allowed: (o: NonNullable<typeof me>["official"]["can"]) => boolean,
  ): Uploader => {
    if (!me) throw new ApiError("unauthenticated", "Sign in to continue.");
    if (!allowed(me.official.can))
      throw new ApiError("permission_denied", "Your role cannot send this kind of file.");
    return { kind: "official", id: me.official.id };
  };
  switch (purpose) {
    case "brand_logo_light":
    case "brand_logo_dark":
    case "brand_tab_icon":
    case "boundary_import":
    case "directory_metadata":
      return official((c) => c.manageSettings);
    case "appeal_document":
      // An official records an appeal; the academy files its own through its portal session.
      return me?.official.can.issueCaseSteps || !authStateOf(rt).portal
        ? official((c) => c.issueCaseSteps)
        : { kind: "portal" };
    case "quick_note_photo":
      return official((c) => c.conductInspections);
    case "visit_photo":
      // An inspector's photo of a visit, or the academy's own photo for a finding.
      return me?.official.can.conductInspections
        ? { kind: "official", id: me.official.id }
        : academy();
    case "evidence_document":
      return academy();
    case "portal_import":
      return { kind: "portal" };
    case "official_photo":
      // Every member sends their own photo.
      return official(() => true);
  }
}

/** The identity of a signed-in official, as a file's owner. */
export const officialUploader = ({ official }: { official: { id: string } }): Uploader => ({
  kind: "official",
  id: official.id,
});

export const sameUploader = (a: Uploader, b: Uploader): boolean =>
  a.kind === b.kind &&
  (a.kind === "official"
    ? a.id === (b as typeof a).id
    : a.kind === "academy"
      ? a.key === (b as typeof a).key
      : true);

/** The identities this session holds at once: the official, the academy viewer and the portal. */
function identitiesOf(rt: FixtureRuntime): Uploader[] {
  const me = peekOfficial(rt);
  return [
    ...(me ? [{ kind: "official", id: me.official.id } as Uploader] : []),
    { kind: "academy", key: rt.state.academySide.viewer.academy },
    { kind: "portal" },
  ];
}

/** Whether the signed-in official reads a purpose's files that others uploaded. */
function staffMayRead(rt: FixtureRuntime, purpose: UploadPurpose): boolean {
  const me = peekOfficial(rt);
  if (!me) return false;
  const can = me.official.can;
  switch (purpose) {
    case "brand_logo_light":
    case "brand_logo_dark":
    case "brand_tab_icon":
      return true;
    case "evidence_document":
      return can.reviewEvidence;
    case "appeal_document":
      return can.sections.includes("cases");
    case "visit_photo":
    case "quick_note_photo":
      return can.sections.includes("inspections");
    case "boundary_import":
    case "portal_import":
    case "directory_metadata":
      return can.manageSettings;
    case "official_photo":
      // The administrators who decide it open it (`createDownload`, recorded).
      return can.manageAccess;
  }
}

/* ───────────────────────────────── the records ───────────────────────────────── */

function scanOf(rt: FixtureRuntime, f: StoredFile): Pick<FileRef, "scanState" | "reason"> {
  if (rt.now() < f.scanAt) return { scanState: "pending" };
  return f.scan.state === "clean"
    ? { scanState: "clean" }
    : { scanState: "rejected", reason: f.scan.reason };
}

export function fileRef(rt: FixtureRuntime, f: StoredFile): FileRef {
  return {
    fileId: f.id,
    name: f.name,
    size: f.size,
    contentType: f.contentType,
    sha256: f.sha256,
    purpose: f.purpose,
    ...scanOf(rt, f),
  };
}

function readable(rt: FixtureRuntime, id: string): StoredFile {
  const f = filesOf(rt).files[id];
  if (!f || f.deleted) throw new ApiError("not_found", "Not found.");
  const mine = identitiesOf(rt).some((who) => sameUploader(who, f.uploader));
  // A document the server holds is read by the official who opened it, and nobody else.
  const opener = f.readers?.includes(rt.state.officialId ?? "") === true;
  if (f.uploader.kind === "system" && f.readers) {
    if (!opener) throw new ApiError("not_found", "Not found.");
    return f;
  }
  if (!mine && !staffMayRead(rt, f.purpose)) throw new ApiError("not_found", "Not found.");
  return f;
}

/**
 * A file a write takes by `fileId`: the caller's own, of one of the purposes, scanned and clean.
 * `not_found` for another person's or an unknown file, `invalid_argument` (`wrong_purpose`, or the
 * scan's own reason such as `photo_refused`) at `field`, `failed_precondition` (`scan_pending`)
 * while the scan has not answered.
 */
export function claimFile(
  rt: FixtureRuntime,
  fileId: unknown,
  who: Uploader,
  purposes: readonly UploadPurpose[],
  field: string,
): StoredFile {
  const f = typeof fileId === "string" ? filesOf(rt).files[fileId] : undefined;
  if (!f || f.deleted || !sameUploader(f.uploader, who))
    throw new ApiError("not_found", "Not found.");
  if (!purposes.includes(f.purpose))
    throw invalid(field, "This file was sent for something else.", "wrong_purpose");
  const scan = scanOf(rt, f);
  if (scan.scanState === "pending")
    throw refused("The file is still being checked.", "scan_pending");
  if (scan.scanState === "rejected")
    throw invalid(field, "This file was refused.", scan.reason ?? "photo_refused");
  return f;
}

/** The records the demo says refer to these files: a file no record refers to may be deleted. */
export function attachFiles(rt: FixtureRuntime, owner: string, fileIds: readonly string[]): void {
  const files = filesOf(rt).files;
  for (const f of Object.values(files)) {
    const has = f.attachedTo.includes(owner);
    const wants = fileIds.includes(f.id);
    if (wants && !has) f.attachedTo = [...f.attachedTo, owner];
    else if (!wants && has) f.attachedTo = f.attachedTo.filter((o) => o !== owner);
  }
}

/**
 * A sample file the server itself made (the document an opening shows, the file of an export):
 * kept like any other, owned by the system. With `readers` (official ids) only those officials
 * read it: the one who opened the document.
 */
export function storeSystemFile(
  rt: FixtureRuntime,
  purpose: UploadPurpose,
  name: string,
  contentType: string,
  bytes: Uint8Array,
  readers?: readonly string[],
): StoredFile {
  const files = filesOf(rt);
  const f: StoredFile = {
    id: nextId(rt, "fil"),
    purpose,
    name,
    contentType,
    size: bytes.length,
    sha256: sha256Hex(bytes),
    uploader: { kind: "system" },
    createdAt: rt.now(),
    scanAt: rt.now(),
    scan: { state: "clean" },
    attachedTo: [],
    ...(readers ? { readers: [...readers] } : {}),
  };
  files.files[f.id] = f;
  objectStoreOf(rt).put(f.id, bytes);
  return f;
}

/* ───────────────────────────────── the checks ───────────────────────────────── */

/** The media types a file name's ending may go with: a name and a type that disagree are refused. */
const TYPES_OF_EXTENSION: Readonly<Record<string, readonly string[]>> = {
  ".svg": ["image/svg+xml"],
  ".png": ["image/png"],
  ".jpg": ["image/jpeg"],
  ".jpeg": ["image/jpeg"],
  ".heic": ["image/heic"],
  ".pdf": ["application/pdf"],
  ".zip": ["application/zip"],
  ".geojson": ["application/geo+json", "application/json"],
  ".json": ["application/json", "application/geo+json"],
  ".csv": ["text/csv"],
  ".xml": ["application/xml", "text/xml"],
};

const extensionOf = (name: string) => {
  const m = /\.[A-Za-z0-9]+$/.exec(name);
  return m ? m[0].toLowerCase() : "";
};

/** The declared metadata against the purpose's limits (what `createUpload` checks). */
function checkDeclared(input: Record<string, unknown>): {
  purpose: UploadPurpose;
  fileName: string;
  contentType: string;
  size: number;
  sha256: string;
  tags: string[];
} {
  const purpose = input.purpose as UploadPurpose;
  if (!UPLOAD_PURPOSES.includes(purpose))
    throw invalid("purpose", "Choose what the file is for.", "unknown_purpose");
  const limit = UPLOAD_LIMITS[purpose];
  const problems: ApiFieldError[] = [];
  const fileName = typeof input.fileName === "string" ? input.fileName.trim() : "";
  if (!fileName || fileName.length > 120 || /[\\/]/.test(fileName))
    problems.push({ field: "fileName", message: "A file name of up to 120 characters." });
  const contentType = typeof input.contentType === "string" ? input.contentType.trim() : "";
  const size = input.size;
  const sha256 = typeof input.sha256 === "string" ? input.sha256 : "";
  if (!/^[0-9a-f]{64}$/.test(sha256))
    problems.push({ field: "sha256", message: "The file's SHA-256 as 64 lower-case hex digits." });
  if (typeof size !== "number" || !Number.isInteger(size) || size < 1)
    problems.push({ field: "size", message: "The file's size in bytes." });
  const tags = Array.isArray(input.tags)
    ? (input.tags as unknown[]).filter((t): t is string => typeof t === "string").slice(0, 8)
    : [];
  if (problems.length)
    throw new ApiError("invalid_argument", "Some fields need another look.", problems);
  const ending = extensionOf(fileName);
  if (
    !limit.contentTypes.includes(contentType) ||
    !limit.extensions.includes(ending) ||
    !TYPES_OF_EXTENSION[ending]?.includes(contentType)
  )
    throw invalid("contentType", "This kind of file is not accepted here.", "unsupported_type");
  if ((size as number) > limit.maxBytes)
    throw invalid("size", "The file is larger than this accepts.", "too_large");
  return { purpose, fileName, contentType, size: size as number, sha256, tags };
}

/** What the scan finds in the bytes the demo holds (deterministic). */
function scanBytes(
  purpose: UploadPurpose,
  name: string,
  tags: readonly string[],
  contentType: string,
  bytes: Uint8Array,
): StoredFile["scan"] {
  const body = text(bytes.subarray(0, 1_000_000));
  if (body.includes(MALWARE_TEST_MARK)) return { state: "rejected", reason: "malware_found" };
  if (contentType === "image/svg+xml" && ACTIVE_CONTENT.test(body))
    return { state: "rejected", reason: "unsafe_content" };
  if (
    UPLOAD_LIMITS[purpose].facilityOnly &&
    (PERSON_IN_PHOTO.test(name) || tags.some((t) => PERSON_IN_PHOTO.test(t)))
  )
    return { state: "rejected", reason: "photo_refused" satisfies UploadRefusal };
  return { state: "clean" };
}

/* ─────────────────────────────────── the calls ─────────────────────────────────── */

export function filesFixture(rt: FixtureRuntime): FilesApi {
  return {
    createUpload: (input) =>
      rt.write("createUpload", input.idempotencyKey, () => {
        const who = uploaderFor(rt, input?.purpose);
        const declared = checkDeclared(input as unknown as Record<string, unknown>);
        const files = filesOf(rt);
        const store = objectStoreOf(rt);
        const now = rt.now();
        const mine = Object.values(files.uploads).filter(
          (u) => sameUploader(u.uploader, who) && !u.fileId && u.expiresAt > now,
        );
        // The very same file again (a new intent after a reload): carry on where it stopped.
        const same = mine.find(
          (u) =>
            u.purpose === declared.purpose &&
            u.fileName === declared.fileName &&
            u.contentType === declared.contentType &&
            u.size === declared.size &&
            u.sha256 === declared.sha256,
        );
        if (!same && mine.length >= MAX_OPEN_UPLOADS)
          throw new ApiError(
            "resource_exhausted",
            "Too many uploads are open. Finish or wait for one to expire.",
            [],
            "too_many_uploads",
            undefined,
            60,
          );
        const upload: StoredUpload = same ?? {
          id: nextId(rt, "upl"),
          ...declared,
          uploader: who,
          createdAt: now,
          expiresAt: now + UPLOAD_URL_SECONDS * 1000,
        };
        if (!same) files.uploads[upload.id] = upload;
        const signed = store.sign("upload", upload.id, UPLOAD_URL_SECONDS);
        // A resumed upload's URL works for a fresh quarter of an hour.
        upload.expiresAt = signed.expiresAt;
        const resumeFrom = same ? store.receivedOf(upload.id) : 0;
        return {
          uploadId: upload.id,
          url: signed.url,
          method: "PUT" as const,
          headers: { "Content-Type": upload.contentType },
          expiresAt: new Date(signed.expiresAt).toISOString(),
          maxSize: UPLOAD_LIMITS[upload.purpose].maxBytes,
          ...(resumeFrom > 0 ? { resumeFrom } : {}),
        };
      }),

    completeUpload: ({ uploadId, idempotencyKey }) =>
      rt.write("completeUpload", idempotencyKey, () => {
        const files = filesOf(rt);
        const upload = typeof uploadId === "string" ? files.uploads[uploadId] : undefined;
        if (!upload || !identitiesOf(rt).some((w) => sameUploader(w, upload.uploader)))
          throw new ApiError("not_found", "Not found.");
        if (upload.fileId) return fileRef(rt, files.files[upload.fileId]!);
        const store = objectStoreOf(rt);
        if (rt.now() > upload.expiresAt) throw refused("The upload link has expired.", "expired");
        const received = store.receivedOf(upload.id);
        if (received === 0) throw refused("No bytes arrived.", "no_bytes");
        if (received !== upload.size)
          throw refused("The file that arrived is not the size declared.", "size_mismatch");
        const bytes = store.uploaded(upload.id)!;
        if (sha256Hex(bytes) !== upload.sha256)
          throw refused("The file that arrived is not the one declared.", "checksum_mismatch");
        const stored: StoredFile = {
          id: nextId(rt, "fil"),
          purpose: upload.purpose,
          name: upload.fileName,
          contentType: upload.contentType,
          size: upload.size,
          sha256: upload.sha256,
          uploader: upload.uploader,
          createdAt: rt.now(),
          scanAt: rt.now() + SCAN_MS,
          scan: scanBytes(upload.purpose, upload.fileName, upload.tags, upload.contentType, bytes),
          attachedTo: [],
        };
        files.files[stored.id] = stored;
        upload.fileId = stored.id;
        store.put(stored.id, bytes);
        store.remove(upload.id);
        return fileRef(rt, stored);
      }),

    getFile: ({ fileId }) => rt.read("getFile", () => fileRef(rt, readable(rt, fileId))),

    createDownload: ({ fileId, idempotencyKey }) =>
      rt.write("createDownload", idempotencyKey, () => {
        const f = readable(rt, fileId);
        if (scanOf(rt, f).scanState !== "clean")
          throw refused("The file is not clean.", "not_clean");
        const signed = objectStoreOf(rt).sign("file", f.id, DOWNLOAD_URL_SECONDS);
        // The authority's audit log holds its officials' downloads (never the file's name or bytes); an
        // academy's own file read through its portal is its own record. A preview is never recorded.
        if (rt.state.officialId)
          recordAudit(rt, rt.caller(), LOCAL_NOW, {
            kind: "read",
            what: { key: "downloaded_file" },
            academy: "all",
          });
        return {
          url: signed.url,
          method: "GET" as const,
          expiresAt: new Date(signed.expiresAt).toISOString(),
          lastsSeconds: DOWNLOAD_URL_SECONDS,
          fileName: f.name,
          contentType: f.contentType,
          size: f.size,
          sha256: f.sha256,
          fileId: f.id,
        };
      }),

    // A preview draws the brand's own image: no download is recorded, nothing reaches the audit log.
    createPreview: ({ fileId, idempotencyKey }) =>
      rt.write("createPreview", idempotencyKey, () => {
        const f = readable(rt, fileId);
        if (!(PREVIEW_PURPOSES as readonly string[]).includes(f.purpose))
          throw refused("This file has no preview: open it as a download.", "not_previewable");
        if (scanOf(rt, f).scanState !== "clean")
          throw refused("The file is not clean.", "not_clean");
        const signed = objectStoreOf(rt).sign("file", f.id, PREVIEW_URL_SECONDS);
        return {
          fileId: f.id,
          url: signed.url,
          method: "GET" as const,
          expiresAt: new Date(signed.expiresAt).toISOString(),
          lastsSeconds: PREVIEW_URL_SECONDS,
          contentType: f.contentType,
          size: f.size,
        };
      }),

    deleteFile: ({ fileId, idempotencyKey }) =>
      rt.write("deleteFile", idempotencyKey, () => {
        const f = filesOf(rt).files[fileId];
        if (!f || f.deleted || !identitiesOf(rt).some((w) => sameUploader(w, f.uploader)))
          throw new ApiError("not_found", "Not found.");
        if (f.attachedTo.length)
          throw refused("A record still refers to this file.", "file_in_use");
        f.deleted = true;
        objectStoreOf(rt).remove(f.id);
        return { fileId };
      }),
  };
}
