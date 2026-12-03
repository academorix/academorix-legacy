import { createHash } from "node:crypto";

import {
  ASSISTANT_ATTACHMENT_MESSAGE,
  ASSISTANT_ATTACHMENT_PURPOSE,
  ASSISTANT_ATTACHMENT_TTL_MS,
  MATCH_NOTE_PURPOSE,
  SITE_IMAGE_MIMES,
  storageRefusalBytes,
  validateFile,
  VOICE_NOTE_TYPES,
} from "@academorix/domain";
import { fromPublicId, newPublicId, tryFromPublicId, withTenant } from "@academorix/db";
import { LockMode } from "@mikro-orm/core";
import type { EntityManager } from "@mikro-orm/postgresql";
import { api, APIError, type Header, type Query } from "encore.dev/api";
import { warn } from "encore.dev/log";
import { config, tenancy } from "~encore/clients";

import type { AuthData } from "#lib/auth-data";
import { can, tenantCaller } from "#lib/authz";
import { coded, guard } from "#lib/errors";
import { idempotent, idempotencyActor } from "#lib/idempotency";
import { assertStorageRoom } from "#lib/plan-limits";
import { readOnlyError, suspendedError } from "#lib/read-only";
import { attachmentMimeAllowed, isAssistantAttachment } from "./assistant-attachment.action";
import { recordAudit } from "../functions/audit-publish.function";
import {
  brandAssetUrl,
  isBrandAsset,
  publishBrandAsset,
  SITE_SHARE_IMAGE_PURPOSE,
} from "../../images/functions/brand-assets.function";
import { variantKey } from "../services/bucket.service";
import { careFiles } from "../../../infra/buckets";
import {
  SITE_IMAGE_VARIANTS,
  VARIANTS,
  isDerivable,
  isVariant,
} from "../../images/listeners/derive.listener";
import { idempotencyStore } from "../../../infra/cache";
import { FileRow, type FileEntity } from "../../../database/entities/entities";
import { fileDerive, fileUploaded, type FileUploadedV1 } from "../../../infra/topics";
import { EXPORT_PURPOSE, scheduleExportExpiry } from "./exports.action";
import {
  cleanupRows,
  recordCleanup,
  tryRemoveObjects,
  type CleanupKey,
} from "./object-cleanup.action";
import { getOrm } from "../../../database/orm";
import { isReusable, reuseFingerprint, reuseSince, sha256Of } from "../functions/reuse.function";
import {
  ownedFilesFilter,
  OwnedFilesTimeError,
  type OwnedFilesFilter,
} from "../functions/owned-files-filter.function";
import {
  dequeueScan,
  enqueueScan,
  assertCareUploadsOpen,
  careUploadsOpen,
  careUploadsRefused,
} from "./scan.action";
import {
  isSanitizedSvg,
  MAX_SVG_BYTES,
  SVG_MIME,
} from "../../images/functions/svg-sanitize.function";
import { issueUploadUrl } from "./upload.action";
import { DOWNLOAD_TTL_S, downloadTtlSeconds } from "./voice-link";
import {
  documentNeedsItsRecord,
  DOCUMENTS_OPEN_WITH_REASON_FLAG,
  readsWithoutPermission,
  DOCUMENT_PURPOSE,
  type DocumentOpenFlagRead,
} from "../functions/document-open-gate.function";
import { signedOnlyByItsOwner } from "../functions/owner-signed.function";
import {
  hasPdfMagic,
  needsPdfMagic,
  NOT_A_PDF_CODE,
  NOT_A_PDF_MESSAGE,
} from "../functions/pdf-magic.function";
import {
  SITE_DOWNLOAD_MIME,
  SITE_DOWNLOAD_PURPOSE,
} from "../functions/site-download-purpose.function";
import { SITE_IMAGE_PURPOSE } from "../functions/site-image-purpose.function";
import { SITE_PLAN_PURPOSE } from "../functions/site-plan-purpose.function";
import { SKILL_CLIP_PURPOSE } from "../../video/functions/skill-clip-purpose.function";
import { STAFF_PHOTO_PURPOSE } from "./notice-hold";
import { ORIGINAL } from "./staff-photo-hash";
import {
  linkAttachedStaffPhotoHashes,
  noteStaffPhotoHash,
  refuseStaffPhotoBytes,
  staffPhotoUploadGate,
} from "./staff-photo-hashes";
import { VENUE_RECORDING_PURPOSE } from "./venue-recording-purpose";
import { REMOVING_STATUS, withStorageRetry } from "../services/storage-retry.service";
import { CLIP_OUTPUT_FILE, readJobOutput } from "../../video/actions/video-job-files.action";
import {
  isParquet,
  TRACKING_MAX_BYTES,
  TRACKING_MIME,
  TRACKING_OUTPUT_NAME,
  trackingOwnerOk,
  VIDEO_TRACKING_PURPOSE,
} from "./video-tracking-rules";
import {
  FAKE_PART_BYTES,
  MATCH_VIDEO_PURPOSE,
  removeFromVideoBucket,
  videoPartKeys,
} from "../../video/services/video-storage.service";

/** Highlight clips and reels (video.highlights): private, signed only through their owner. */
export const HIGHLIGHT_PURPOSES: ReadonlySet<string> = new Set([
  "highlight_clip",
  "highlight_reel",
  // Trial-day assessment (video.trialDay): a trialist's blurred clip, owned by the assessment;
  // signed only through video-analysis after it checked registrations.review and the consent.
  "trial_clip",
]);
/** A reel is at most 90 s; 40 MB covers it at the clip step's bitrate. */
const HIGHLIGHT_MAX_BYTES = 40 * 1024 * 1024;

/*
 * Uploads: `requestUpload` checks type (PDF / images) and size (≤ 10 MB) against the domain rule,
 * records a pending row and returns a single-use PUT URL on our own API (15 minutes, `upload.ts`;
 * not a signed bucket URL — the bucket has no browser CORS). The client PUTs the bytes, then calls `completeUpload`: the object must exist with the declared size; the
 * file moves to `scanning`, joins the scan queue and `file-uploaded` goes out. The scanner
 * (`scan.ts`: local EICAR check, or GuardDuty Malware Protection for S3 via a scan-staging
 * copy) marks it `clean`, or quarantines it (`infected` / `unscannable`: object removed,
 * never downloadable). Downloads: a signed GET URL (5 minutes; a message's voice note its length
 * plus a minute, `voice-link.ts`) for a clean file, to its uploader, the readers
 * its owning service granted, or staff with `documents.manage` for document files (`disputes.manage`
 * for dispute evidence, `cases.manage` for commerce case attachments, `expenses.view` for expense
 * receipts and finance documents). An export job's file (purpose `export`, row 20.14) answers its
 * uploader only — the member who started the export — and is removed after a day (`exports.ts`).
 *
 * Storage (row 20.40): a new upload must fit the academy plan's `storageBytes` with every file the
 * academy keeps (quarantined files are gone from the bucket and don't count); over it the request
 * is `failed_precondition` with the `plan_limit` / `storage` field error (the upgrade prompt).
 *
 * SVG (backlog V10): accepted for `brand_logo` only, and only while the `branding.svgLogo`
 * capability flag is on (OFF everywhere by default, pending a security review). The upload PUT
 * stores the sanitiser's rebuilt copy, never the bytes as sent (`upload.ts`, `svg-sanitize.ts`);
 * `completeUpload` proves the stored object is that copy before the file can be scanned.
 */

const PURPOSES = [
  "document",
  "message",
  "signature",
  "pickup_photo",
  "template",
  "card_photo",
  // safety: a staff credential scan, an incident / return-to-play attachment, safeguarding
  // evidence (read rules in `downloadUrl`).
  "staff_credential",
  "incident_attachment",
  "safeguarding_evidence",
  "profile_photo",
  "dispute_evidence",
  "commerce_attachment",
  "expense_receipt",
  "finance_document",
  // the academy's logo (spec 043): tenancy attaches it to the tenant when the theme is saved.
  "brand_logo",
  // activity (spec 056 §14): a comment's attachment, read by the academy workspace.
  "activity_attachment",
  "staff_document",
  // a business entity's legal papers (row 12.33): tenancy attaches them to the entity.
  "entity_document",
  // medical: an injury's scan / photo on its recovery timeline (row 12.5), special category.
  "medical_media",
  // studio: the reference image of a prop (kit, ball, cones, trophy — row 12.25); an object,
  // never a person. Studio attaches it to the prop it made from it.
  "studio_prop_image",
  // development: a photo on a goal check-in (row 2.33). Development attaches it to the check-in
  // and signs it per read (`ownedFileUrl`) for whoever may see the goal, while photo consent stands.
  "goal_photo",
  // assistant: a coach's own photo or clip for an auto story (plan ai-full-scope §17); the story
  // draft accepts only the caller's own clean `story_media` image or video uploads.
  "story_media",
  // community (spec 055): a post's or story's photo. Never downloadable through `downloadUrl`
  // by anyone but its uploader: the community service signs the EXIF-free derived variant only,
  // after its own audience and photo-consent checks (`ownedFileUrl` with `variant`).
  "community_media",
  // tenancy (2026-11-14): a staff official photo. Tenancy attaches it to the staff record and
  // signs only the derived copy through `ownedFileUrl(s)`; never readable through `downloadUrl`
  // except by its uploader.
  "staff_official_photo",
  // A document an academy sends for review of a requirement. Private, scanned, never public, never a
  // variant; once attached it belongs to that one record for good (ONE_OWNER_PURPOSES) and is
  // deleted with it. `downloadUrl` answers its uploader and, once attached, the academy's owners /
  // admins (`mayRead`); reviewers get it only through the owner service's `ownedFileUrl` (the file's
  // owner and purpose must match). Two owner services attach it:
  // - tenancy (ACA-2165): the Requirements page's items (trade licence, owner / coach identity, a
  //   signatory's authority letter); tenancy signs the reviewer's links as the academy.
  // - verification (ACA-2444): the requirement register (trade licence, proof of address,
  //   background check, sender name letter); Ops reviewers get a 5-minute link, every opening
  //   audited.
  "requirement_document",
  // marketing (ACA-712, SEO audit A5): the website's share image (link previews). Marketing
  // attaches it to the academy (`attachSiteShareImage`, `site.content.edit`); only its EXIF-free
  // 1024 px copy then goes to the public bucket (`brand-assets.ts`). Images only.
  SITE_SHARE_IMAGE_PURPOSE,
  // marketing (sites revamp, content contract §2): a picture on the academy's public website.
  // JPEG / PNG / WebP only; marketing attaches it to the site and signs only its EXIF-free
  // derived widths (192 / 480 / 750 / 960 / 1600) for `GET /sites/image`, after its own consent check.
  SITE_IMAGE_PURPOSE,
  // marketing (sites revamp wave 3f): a PDF on the academy's public website (a download
  // section). PDF only; marketing attaches it to the site and signs it for
  // `GET /sites/download/:key` only while a visitor can see the section.
  SITE_DOWNLOAD_PURPOSE,
  // support (ACA-949): a file a member sends because support asked for it inside a case. Private,
  // scanned; support attaches it to the file request (one owner for good). Its uploader reads it;
  // the operator gets a link only through support (`ownedFileUrl`, request + purpose), never public.
  "support_file",
  // media day (services/showcase/mediaday): a child's reference photo and the kit photos of one
  // portrait job. Attached to the athlete by mediaday; never readable through `downloadUrl`.
  "portrait_reference",
  "portrait_kit",
  // assistant (ACA-1513): an image or PDF attached to one chat question. Images (JPEG, PNG, WebP)
  // and PDFs only, the document slot's 10 MB; never attached to a record; read only by the AI
  // engine for that question's steps (a two-minute signed URL, `assistant-attachment.ts`) and
  // removed a day after upload (the export purge queue).
  ASSISTANT_ATTACHMENT_PURPOSE,
  // ACA-2584 (CTO ruling, FIG-88): the scan of a guardian's signed paper consent form (photo,
  // medical, emergency treatment, transport; trial video). Private, scanned, never public, never a
  // variant; once attached it belongs to that one paper form record for good (ONE_OWNER_PURPOSES)
  // and its removal is strict (it shows a child's name and a guardian's signature). Readers are
  // never granted: `downloadUrl` answers its uploader only, and everyone else gets a 5-minute link
  // through the owner service's `ownedFileUrl` after its own check (safety: the child's guardians
  // and staff who see the consent report; people: trial staff and the trialist's guardian).
  "consent_paper_form",
  // video-analysis (ADR 0080): a match's tracking file (every track's position per analysed frame,
  // Parquet), copied from the analysis job's outputs and owned by the match. Sealed: never signed
  // by `downloadUrl` or `ownedFileUrl`; only the Doha CPU job reads it (`videoJobTrackingInputUrl`).
  // Strict removal; removed with the raw video (30 days), the match and the academy, and replaced
  // by its rewrite without a withdrawn athlete's tracks.
  VIDEO_TRACKING_PURPOSE,
  // facilities (ACA-2832): a venue recorder's recording of a session, uploaded by the box itself in
  // parts like a match video and owned by the recording (`vcr_`). Sealed like a match video: never
  // signed by `downloadUrl` or `ownedFileUrl`, its uploader included; purged after 30 days.
  VENUE_RECORDING_PURPOSE,
  // video-analysis (ACA-1430, flag `video.matchNote`): a coach's spoken note on a match. Audio only
  // (the voice-note types, 5 MB, 5 minutes). Video-analysis attaches it to the match and is the only
  // service that signs it (`ownedFileUrl`, after its own coach check); never readable through
  // `downloadUrl`, its uploader included.
  MATCH_NOTE_PURPOSE,
  // planner (ACA-3919, the plot step): a site plan the academy uploads to measure its plot on. A
  // drawing or a photo of a place (JPEG, PNG, WebP) or a PDF; private, scanned, never public, never a
  // variant. The planner attaches it to one plan for good (ONE_OWNER_PURPOSES) and signs it through
  // `ownedFileUrl` for whoever may read that plan (`planning.view` / `planning.plan`); `downloadUrl`
  // answers its uploader only.
  SITE_PLAN_PURPOSE,
] as const;

/** What a site plan may be (planner, ACA-3919): a picture of the plan or a PDF. */
const SITE_PLAN_MIMES: readonly string[] = [
  "image/jpeg",
  "image/png",
  "image/webp",
  "application/pdf",
];

/**
 * Purposes whose original is never signed by `ownedFileUrl`: only a derived variant, so EXIF /
 * GPS never leaves (community photos, staff official photos, website pictures).
 */
const VARIANT_ONLY: ReadonlySet<string> = new Set([
  "community_media",
  "staff_official_photo",
  SITE_IMAGE_PURPOSE,
]);

/**
 * Media day files (services/showcase/mediaday): the reference photo and kit photos a portrait job
 * reads, and the portrait it makes. Private: the generic download route answers nobody for them
 * (not even the uploader); only mediaday signs a portrait, through `ownedFileUrl`, once its own
 * consent, review and approval checks pass.
 */
export const MEDIADAY_PURPOSES: ReadonlySet<string> = new Set([
  "portrait_reference",
  "portrait_kit",
  "portrait_result",
]);

/** Showcase's rendered outputs (spec 059): private, signed only through Showcase. */
export const SHOWCASE_OUTPUT_PURPOSE = "showcase_output";

/**
 * Safety records (owner rule, November 2026: child safety is never metered and never locked by a
 * plan or by billing): a pickup person's photo, an incident / return-to-play attachment,
 * safeguarding evidence and an injury's scan or photo. While the academy is read-only only these
 * uploads go on (`requestUpload` / `completeUpload` carry `safety-always`, platform/service-kit/read-only.ts
 * SAFETY_ALWAYS; every other purpose is refused there with the read-only error, exactly as before).
 * A full storage allowance doesn't stop them either, up to SAFETY_STORAGE_MARGIN_BYTES above it
 * (`assertRoomFor`). The bytes count toward the allowance like any file; a file is attached only by
 * the owner of its purpose (`attachFiles` `purposes`), so a safety upload can't become a message or
 * document. A suspended academy refuses these too.
 */
export const SAFETY_UPLOAD_PURPOSES: ReadonlySet<string> = new Set([
  "pickup_photo",
  "incident_attachment",
  "safeguarding_evidence",
  "medical_media",
]);

/**
 * How far past the plan's storage allowance safety records may go: one fixed margin per academy
 * (1 GB), counted on the academy's whole stored total, so no member can store without limit. Only a
 * safety upload may use it; every other upload stops at the allowance as before. No migration: the
 * check is one comparison on the same `storedBytes` total.
 */
export const SAFETY_STORAGE_MARGIN_BYTES = 1024 ** 3;

/** The storage check for an upload of `purpose`: the allowance, plus the margin for safety records. */
export function assertRoomFor(
  purpose: string,
  allowance: number | null,
  used: number,
  adding: number,
): void {
  if (allowance === null) return;
  if (
    SAFETY_UPLOAD_PURPOSES.has(purpose) &&
    used + adding <= allowance + SAFETY_STORAGE_MARGIN_BYTES
  )
    return;
  assertStorageRoom(allowance, used, adding);
}

/** Whether this caller's own pending upload `fileId` is a safety record (see above). */
async function isOwnSafetyUpload(a: AuthData & { tenantID: string }, fileId: string) {
  if (!tryFromPublicId("file", fileId)) return false;
  const f = await withTenant(await getOrm(), a, (em) =>
    em.findOne(FileRow, { id: fileId as never, uploadedBy: a.userID as never }),
  );
  return !!f && SAFETY_UPLOAD_PURPOSES.has(f.purpose);
}

const UPLOAD_TTL_S = 15 * 60;

export interface StoredFileWire {
  id: string;
  name: string;
  mime: string;
  sizeBytes: number;
  sha256: string | null;
  storage: string;
  /**
   * Null for every file but an attached academy logo, whose public `brand-assets` address it is
   * (row 15.31); any other URL is minted per read by `downloadUrl`.
   */
  url: string | null;
  uploadedBy: string;
  uploadedAt: string;
  status: string;
  purpose: string;
  /** Voice notes only: the recording's length in whole seconds. */
  durationSeconds?: number | null;
}

export const fileWire = (f: FileEntity): StoredFileWire => ({
  id: f.id,
  name: f.name,
  mime: f.mime,
  sizeBytes: f.sizeBytes,
  sha256: f.sha256 ?? null,
  storage: "object",
  // ACA-1081 (CTO 26 Nov): no address for a file still being checked or found infected.
  url: f.status === "clean" ? brandAssetUrl(f) : null,
  uploadedBy: f.uploadedBy,
  uploadedAt: (f.uploadedAt ?? f.createdAt).toISOString(),
  status: f.status,
  purpose: f.purpose,
  durationSeconds: f.durationSeconds ?? null,
});

/**
 * Bytes the academy keeps (inside `withTenant`); quarantined files were removed from the bucket,
 * and an export's file is gone within a day, so neither counts against the plan.
 */
export async function storedBytes(em: EntityManager): Promise<number> {
  const [r] = await em.execute<{ used: string }[]>(
    `SELECT COALESCE(SUM(size_bytes), 0)::text AS used FROM files
      WHERE status NOT IN ('infected', 'unscannable')
        AND purpose <> 'export'
        AND tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid`,
  );
  return Number(r?.used ?? 0);
}

/**
 * M11: the caller's own identical clean upload in this academy, scanned within the reuse window,
 * copied to a new object (its own row, owner and readers) with the earlier verdict. The server
 * re-hashes the stored bytes first; any mismatch or failure falls back to a normal upload.
 */
async function reuseEarlier(
  a: AuthData & { tenantID: string },
  req: {
    idempotencyKey: string;
    purpose: string;
    name: string;
    mime: string;
    sizeBytes: number;
    sha256?: string | null;
    durationSeconds?: number | null;
  },
  id: string,
  key: string,
  allowance: number | null,
): Promise<FileEntity | null> {
  const sha = reuseFingerprint(req.sha256);
  // An assistant attachment is never a copy of an earlier file (ACA-1513): it is uploaded and
  // scanned on its own, and its hash is the server's own (`completeUpload`).
  if (!sha || isAssistantAttachment(req.purpose)) return null;
  const now = new Date();
  const orm = await getOrm();
  const src = await withTenant(orm, a, (em) =>
    em.findOne(
      FileRow,
      {
        uploadedBy: a.userID as never,
        sha256: sha,
        sizeBytes: req.sizeBytes,
        mime: req.mime,
        status: "clean",
        scannedAt: { $gte: reuseSince(now) } as never,
      },
      { orderBy: { scannedAt: "desc" } },
    ),
  );
  if (
    !src ||
    !isReusable(
      {
        ...src,
        uploadedBy: src.uploadedBy as string,
        sha256: src.sha256 ?? null,
        scannedAt: src.scannedAt ?? null,
      },
      { userId: a.userID, sha256: sha, sizeBytes: req.sizeBytes, mime: req.mime },
      now,
    )
  )
    return null;
  try {
    const bytes = await careFiles.download(src.objectKey);
    if (bytes.length !== req.sizeBytes || sha256Of(bytes) !== sha) return null;
    // The earlier verdict was for another purpose: a purpose with a content rule (a website
    // download must be a PDF) checks the identical bytes again before the copy is made.
    if (needsPdfMagic(req.purpose) && !hasPdfMagic(bytes))
      throw coded.invalidArgument(NOT_A_PDF_CODE, NOT_A_PDF_MESSAGE);
    // ACA-683 #8d: a reuse into a slot families see is compared with the staff photos like an
    // upload (the earlier file may predate the staff photo); refused, no copy is made.
    await refuseStaffPhotoBytes(
      a,
      { fileId: id, purpose: req.purpose, mime: req.mime, bytes },
      req.idempotencyKey,
    );
    const f = await withTenant(orm, a, async (em) => {
      if (allowance !== null)
        assertRoomFor(req.purpose, allowance, await storedBytes(em), req.sizeBytes);
      await careFiles.upload(key, bytes, { contentType: req.mime });
      return em.create(FileRow, {
        id: id as never,
        tenantId: a.tenantID as never,
        purpose: req.purpose,
        ownerId: null,
        name: req.name.trim(),
        mime: req.mime,
        sizeBytes: req.sizeBytes,
        sha256: sha,
        durationSeconds: req.durationSeconds ?? null,
        objectKey: key,
        status: "clean",
        uploadedBy: a.userID as never,
        requestKey: req.idempotencyKey,
        readers: [],
        variants: [],
        createdAt: now,
        uploadedAt: now,
        // The original scan time: reuse never extends the verdict's window.
        scannedAt: src.scannedAt ?? null,
      });
    });
    await recordAudit(a, a.tenantID, {
      action: "file.uploaded",
      scopePath: a.grantedPaths[0] ?? "",
      target: { type: "file", id: f.id, label: f.purpose },
      changes: [
        { field: "mime", after: f.mime, class: "internal" },
        { field: "sizeBytes", after: f.sizeBytes, class: "internal" },
        // Not for safeguarding evidence: the source is the reporter's own earlier upload, whose
        // event names them (ACA-2200).
        ...(f.purpose === "safeguarding_evidence"
          ? []
          : [{ field: "reusedFrom", after: src.id, class: "internal" as const }]),
      ],
      idempotencyKey: req.idempotencyKey,
    });
    // ACA-683 #8d: a staff photo keeps its content hash from the moment it exists (flag on only,
    // #8d d4: `noteStaffPhotoHash` reads the flag before it decodes or writes anything).
    if (f.purpose === STAFF_PHOTO_PURPOSE)
      await noteStaffPhotoHash(a.tenantID, f.id as string, ORIGINAL, bytes, f.mime);
    if (isDerivable(f))
      await fileDerive.publish({
        version: 1,
        dedupeKey: `file-derive:${f.id}`,
        tenantId: a.tenantID,
        fileId: f.id,
      });
    return f;
  } catch (e) {
    if (e instanceof APIError) throw e; // the storage allowance: a real answer
    warn("files: reuse skipped", { error: e instanceof Error ? e.message : "unknown" });
    return null;
  }
}

export const requestUpload = api(
  {
    expose: true,
    auth: true,
    method: "POST",
    path: "/files/uploads",
    tags: ["safety-always"],
    sensitive: true,
  },
  async (req: {
    idempotencyKey: Header<"Idempotency-Key">;
    purpose: string;
    name: string;
    mime: string;
    sizeBytes: number;
    sha256?: string | null;
    /** A voice note's length in whole seconds (message attachments only, 1 to 300). */
    durationSeconds?: number | null;
  }): Promise<{
    file: StoredFileWire;
    /** Null when `reused`: nothing to upload or confirm. */
    uploadUrl: string | null;
    expiresAt: string;
    /** M11: the caller's identical earlier upload was reused; the file is already `clean`. */
    reused?: boolean;
  }> =>
    guard(async () => {
      const a = tenantCaller();
      // Read-only academy: only a safety record's upload goes on (SAFETY_UPLOAD_PURPOSES).
      if (a.tenantReadOnly === true && !SAFETY_UPLOAD_PURPOSES.has(req.purpose))
        throw readOnlyError();
      if (!(PURPOSES as readonly string[]).includes(req.purpose))
        throw coded.invalidArgument("files_unknown_purpose", "unknown purpose");
      // A website picture is a JPEG, PNG or WebP photo (no PDF, HEIC, SVG or audio).
      if (
        req.purpose === SITE_IMAGE_PURPOSE &&
        !(SITE_IMAGE_MIMES as readonly string[]).includes(req.mime)
      )
        throw coded.invalidArgument(
          "files_invalid_argument",
          "A website picture must be a JPEG, PNG or WebP image",
        );
      // A site plan is a picture (JPEG, PNG, WebP) or a PDF (planner, ACA-3919).
      if (req.purpose === SITE_PLAN_PURPOSE && !SITE_PLAN_MIMES.includes(req.mime))
        throw coded.invalidArgument(
          "files_invalid_argument",
          "A site plan must be a JPEG, PNG or WebP picture, or a PDF",
        );
      // A website download is a PDF (canvas EditorEmbedBlocks).
      if (req.purpose === SITE_DOWNLOAD_PURPOSE && req.mime !== SITE_DOWNLOAD_MIME)
        throw coded.invalidArgument("files_invalid_argument", "A website download must be a PDF");
      // A coach's spoken note on a match is a voice recording and nothing else.
      if (req.purpose === MATCH_NOTE_PURPOSE && !VOICE_NOTE_TYPES[req.mime])
        throw coded.invalidArgument("files_invalid_argument", "A match note is a voice recording");
      // Audio is admitted only as a message's voice note or a match's spoken note (≤ 5 MB,
      // ≤ 5 minutes); it takes the same scan queue as every upload and is not attachable or
      // downloadable before a verdict.
      // An SVG only as the academy logo, behind the flag (V10); off, it is refused as before.
      const allowSvg =
        req.mime === SVG_MIME &&
        req.purpose === "brand_logo" &&
        (await config.capabilityFlag({ key: "branding.svgLogo" })).on;
      const why = validateFile(
        {
          name: req.name,
          mime: req.mime,
          sizeBytes: req.sizeBytes,
          sha256: req.sha256 ?? null,
          durationSeconds: req.durationSeconds ?? null,
        },
        { voice: req.purpose === "message" || req.purpose === MATCH_NOTE_PURPOSE, allowSvg },
      );
      if (why) throw coded.invalidArgument("files_invalid_argument", why);
      // An assistant attachment is an image the model reads (no HEIC) or a PDF (ACA-1513).
      if (isAssistantAttachment(req.purpose) && !attachmentMimeAllowed(req.mime))
        throw coded.invalidArgument(
          "files_assistant_attachment_type",
          ASSISTANT_ATTACHMENT_MESSAGE.assistant_attachment_type,
        );
      // A share image is a picture a link preview shows: never a PDF (ACA-712).
      if (req.purpose === SITE_SHARE_IMAGE_PURPOSE && !req.mime.startsWith("image/"))
        throw coded.invalidArgument(
          "files_invalid_argument",
          "The share image must be a picture (JPEG, PNG, WebP or HEIC)",
        );
      // No scanner in this environment (ACA-2192), or care-files writes refused by the flag
      // (ACA-3142): refuse before any row, link or object exists; an upload stored here would sit
      // in `scanning` forever and never be served.
      await assertCareUploadsOpen();
      // The stored outcome carries no link (a replay would hand back an expired one): the upload
      // URL is signed after the helper returns, for the caller who is asking.
      const out = await idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "requestUpload",
          key: req.idempotencyKey,
        },
        async () => {
          const id = newPublicId("file");
          const key = `${fromPublicId("tenant", a.tenantID)}/${fromPublicId("file", id)}`;
          const allowance = storageRefusalBytes((await tenancy.planLimits()).plan);
          const prior = await withTenant(await getOrm(), a, (em) =>
            em.findOne(FileRow, {
              uploadedBy: a.userID as never,
              requestKey: req.idempotencyKey,
              status: "pending",
            }),
          );
          if (prior)
            return {
              file: fileWire(prior),
              upload: { objectKey: prior.objectKey, mime: prior.mime, sizeBytes: prior.sizeBytes },
            };
          const reused = await reuseEarlier(a, req, id, key, allowance);
          if (reused) return { file: fileWire(reused), upload: null, reused: true };
          const f = await withTenant(await getOrm(), a, async (em) => {
            // shortcut: abandoned pending uploads count until removed; no advisory lock, so two
            // concurrent uploads can pass the last few MB together — fine for a storage allowance.
            // A safety record may use the margin above the allowance (assertRoomFor).
            if (allowance !== null)
              assertRoomFor(req.purpose, allowance, await storedBytes(em), req.sizeBytes);
            // An assistant attachment lives one day (ACA-1513): queued for removal with its row.
            if (isAssistantAttachment(req.purpose))
              await scheduleExportExpiry(
                em,
                a.tenantID,
                id,
                key,
                new Date(),
                ASSISTANT_ATTACHMENT_TTL_MS,
              );
            return em.create(FileRow, {
              id: id as never,
              tenantId: a.tenantID as never,
              purpose: req.purpose,
              ownerId: null,
              name: req.name.trim(),
              mime: req.mime,
              sizeBytes: req.sizeBytes,
              sha256: req.sha256 ?? null,
              durationSeconds: req.durationSeconds ?? null,
              objectKey: key,
              status: "pending",
              uploadedBy: a.userID as never,
              requestKey: req.idempotencyKey,
              readers: [],
              variants: [],
              createdAt: new Date(),
              uploadedAt: null,
              scannedAt: null,
            });
          });
          return {
            file: fileWire(f),
            upload: { objectKey: key, mime: req.mime, sizeBytes: req.sizeBytes },
          };
        },
      );
      if (!out.upload)
        return {
          file: out.file,
          uploadUrl: null,
          expiresAt: new Date().toISOString(),
          ...(out.reused ? { reused: true } : {}),
        };
      // A replay may come after the file was completed (and scanned): the link is signed only
      // while the caller's own row is still pending, else the answer is the file as it stands now.
      const row = await withTenant(await getOrm(), a, (em) =>
        em.findOne(FileRow, { id: out.file.id as never, uploadedBy: a.userID as never }),
      );
      if (!row || row.status !== "pending")
        return {
          file: row ? fileWire(row) : out.file,
          uploadUrl: null,
          expiresAt: new Date().toISOString(),
        };
      return {
        file: fileWire(row),
        uploadUrl: await issueUploadUrl({
          objectKey: row.objectKey,
          mime: row.mime,
          sizeBytes: row.sizeBytes,
          fileId: row.id as string,
          tenantId: a.tenantID,
        }),
        expiresAt: new Date(Date.now() + UPLOAD_TTL_S * 1000).toISOString(),
      };
    }),
);

export const completeUpload = api(
  {
    expose: true,
    auth: true,
    method: "PUT",
    path: "/files/:fileId/complete",
    tags: ["safety-always"],
    sensitive: true,
  },
  async (req: {
    idempotencyKey: Header<"Idempotency-Key">;
    fileId: string;
  }): Promise<StoredFileWire> =>
    guard(async () => {
      const a = tenantCaller();
      // Read-only academy: only the caller's own safety-record upload completes; anything else
      // (a missing or another member's file included) gets the read-only answer, as before.
      if (a.tenantReadOnly === true && !(await isOwnSafetyUpload(a, req.fileId)))
        throw readOnlyError();
      fromPublicId("file", req.fileId);
      let event: FileUploadedV1 | null = null;
      let refusedKey = null as string | null;
      let gated = null as {
        fileId: string;
        objectKey: string;
        purpose: string;
        mime: string;
        sizeBytes: number;
      } | null;
      // The care-files write gate (ACA-3142), read before the transaction (it may ask config).
      const writesOpen = await careUploadsOpen();
      const out = await withTenant(await getOrm(), a, async (em) => {
        const f = await em.findOne(FileRow, { id: req.fileId as never });
        if (!f || f.uploadedBy !== a.userID)
          throw coded.notFound("files_file_not_found", "file not found");
        if (f.status !== "pending") return fileWire(f);
        // A link issued before the scanner went away (ACA-2192), or before the care-files flag
        // went on (ACA-3142): nothing is kept to sit unscanned. The pending row goes too
        // (ACA-2224), or it would count against storage for good; it is removed in this
        // transaction and the refusal is thrown after it commits.
        if (!writesOpen) {
          refusedKey = f.objectKey;
          await em.nativeDelete(FileRow, { id: f.id });
          return null;
        }
        if (!(await careFiles.exists(f.objectKey)))
          throw coded.failedPrecondition(
            "files_file_has_not_been_uploaded_yet",
            "The file hasn't been uploaded yet",
          );
        const attrs = await careFiles.attrs(f.objectKey);
        if (f.mime === SVG_MIME) {
          // The stored object is the sanitised copy, so its size differs from the declared one.
          // Prove it: sanitising it again must change nothing. Anything else is removed.
          const stored = attrs.size <= MAX_SVG_BYTES ? await careFiles.download(f.objectKey) : null;
          if (f.purpose !== "brand_logo" || !stored || !isSanitizedSvg(stored)) {
            await careFiles.remove(f.objectKey).catch(() => undefined);
            throw coded.invalidArgument(
              "files_this_svg_could_not_be_made_safe",
              "This SVG couldn't be made safe to use",
            );
          }
          f.sizeBytes = stored.length;
          f.sha256 = createHash("sha256").update(stored).digest("hex");
        } else if (attrs.size !== f.sizeBytes || attrs.size > 10 * 1024 * 1024) {
          await careFiles.remove(f.objectKey).catch(() => undefined);
          throw coded.invalidArgument(
            "files_uploaded_file_does_not_match_what",
            "The uploaded file doesn't match what was declared",
          );
        }
        if (isAssistantAttachment(f.purpose)) {
          // ACA-1513: the hash the restricted-file match uses is the server's own, from the stored
          // bytes (never the client's claim), and a declared PDF must start like one.
          const stored = await careFiles.download(f.objectKey);
          if (f.mime === "application/pdf" && !hasPdfMagic(stored)) {
            await careFiles.remove(f.objectKey).catch(() => undefined);
            throw coded.invalidArgument(NOT_A_PDF_CODE, NOT_A_PDF_MESSAGE);
          }
          f.sha256 = createHash("sha256").update(stored).digest("hex");
        }
        if (needsPdfMagic(f.purpose) && !hasPdfMagic(await careFiles.download(f.objectKey))) {
          // Finding 47: a website download declared as a PDF must start like one (size is checked above).
          await careFiles.remove(f.objectKey).catch(() => undefined);
          throw coded.invalidArgument(NOT_A_PDF_CODE, NOT_A_PDF_MESSAGE);
        }
        f.status = "scanning";
        f.uploadedAt = new Date();
        gated = {
          fileId: f.id as string,
          objectKey: f.objectKey,
          purpose: f.purpose,
          mime: f.mime,
          sizeBytes: f.sizeBytes,
        };
        // Same transaction as the status: a file is never `scanning` without a queue row, so a
        // lost publish or a crash here still reaches the sweeper (and its overdue alert).
        await enqueueScan(a.tenantID, f.id, f.objectKey, em);
        event = {
          version: 1,
          dedupeKey: `file-uploaded:${f.id}`,
          tenantId: a.tenantID,
          fileId: f.id,
          purpose: f.purpose,
          ownerId: f.ownerId ?? null,
          mime: f.mime,
          sizeBytes: f.sizeBytes,
          occurredAt: new Date().toISOString(),
        };
        await recordAudit(a, a.tenantID, {
          action: "file.uploaded",
          scopePath: a.grantedPaths[0] ?? "",
          target: { type: "file", id: f.id, label: f.purpose },
          changes: [
            { field: "mime", after: f.mime, class: "internal" },
            { field: "sizeBytes", after: f.sizeBytes, class: "internal" },
          ],
          idempotencyKey: req.idempotencyKey,
        });
        return fileWire(f);
      });
      if (refusedKey !== null) {
        await careFiles.remove(refusedKey).catch(() => undefined);
        throw careUploadsRefused();
      }
      // ACA-683 #8d: compared with the academy's staff photos on the stored bytes, which can no
      // longer change (the row left `pending`, so no upload link stores into it again). Refused:
      // the row, its scan entry and its object go before the refusal is thrown (nothing is kept,
      // no scan event). A staff photo upload records its own hash here instead.
      if (gated) await staffPhotoUploadGate(a, gated, req.idempotencyKey);
      if (event) await fileUploaded.publish(event);
      return out!;
    }),
);

/**
 * Who may read a file (its signed download, and its scan status): the uploader, granted readers,
 * or the staff permission its purpose names. Safeguarding evidence attached to a case is sealed.
 */
function mayRead(a: AuthData, f: FileEntity): boolean {
  const allowed =
    f.uploadedBy === a.userID ||
    f.readers.includes(a.userID) ||
    (f.purpose === "document" && can(a, "documents.manage", null)) ||
    // Commerce staff read the evidence / case attachments of their academy; the family is
    // granted per note by commerce (`attachFiles` readers) when a note is visible to them.
    (f.purpose === "dispute_evidence" && can(a, "disputes.manage", null)) ||
    (f.purpose === "commerce_attachment" && can(a, "cases.manage", null)) ||
    // Finance staff read expense receipts and vendor / recurring-expense papers (contract,
    // lease, trade licence); a submitter without expenses.view reads only their own upload.
    ((f.purpose === "expense_receipt" || f.purpose === "finance_document") &&
      can(a, "expenses.view", null)) ||
    // The staff file's HR papers (passport, visa, CV, contract …) — payroll staff only,
    // once attached to the staff member (finance `saveStaffDocument`).
    (f.purpose === "staff_document" && f.ownerId !== null && can(a, "payroll.view", null)) ||
    // A business entity's legal papers (trade licence, VAT certificate), once tenancy
    // attached them to the entity: the owners / admins who manage Settings → Invoicing.
    (f.purpose === "entity_document" &&
      f.ownerId !== null &&
      can(a, "settings.tenant.view", null)) ||
    // A requirement document (ACA-2165: licence, identity, authority letter), once tenancy attached
    // it to the requirement item: the academy's owners / admins who see its Requirements page.
    (f.purpose === "requirement_document" &&
      f.ownerId !== null &&
      can(a, "settings.tenant.view", null)) ||
    // A staff profile photo, once its owner (tenancy's staff record) attached it, is shown
    // across the academy — rosters, the family app's coach card, the front desk — so any
    // member of the tenant may read it (`withTenant` above already bounds the tenant).
    (f.purpose === "profile_photo" && f.ownerId !== null) ||
    // The academy logo, once the saved theme attached it, brands every member's shell.
    (f.purpose === "brand_logo" && f.ownerId !== null) ||
    // The website's share image, once marketing attached it to the academy: it is public anyway.
    (f.purpose === SITE_SHARE_IMAGE_PURPOSE && f.ownerId !== null) ||
    // A stylised avatar's render / model (row 12.25), once development attached it to the
    // athlete: development only hands the id to members who can see that athlete.
    ((f.purpose === "avatar_render" || f.purpose === "avatar_model") && f.ownerId !== null) ||
    // A Studio prop's reference image and model (row 12.25), once studio attached them to
    // the prop: the academy's Studio users, who list and place props.
    ((f.purpose === "studio_prop_image" || f.purpose === "studio_prop_model") &&
      f.ownerId !== null &&
      can(a, "studio.use", null)) ||
    // Safety staff read credential scans and incident / clearance attachments (special
    // category: the safety service grants no wider reader).
    ((f.purpose === "staff_credential" || f.purpose === "incident_attachment") &&
      can(a, "safety.manage", null)) ||
    // Activity attachments, once on a comment, are read by whoever reads the activity
    // (`console.workspace` at the academy root, as services/platform/activity requires).
    (f.purpose === "activity_attachment" &&
      f.ownerId !== null &&
      can(a, "console.workspace", a.grantedPaths[0]?.split(".")[0] ?? null));
  // Safeguarding evidence has no permission bypass, and once attached to a case it stops
  // answering its uploader: the raiser can't read the case back. Only the readers the safety
  // service granted (the DSL rota, readers the DSL adds) can.
  // A match's raw video (video analysis, ADR 0041) answers nobody, its uploader included: only
  // the worker reads it inside the private bucket, and it is purged after 30 days.
  const sealed =
    (f.purpose === "safeguarding_evidence" &&
      f.ownerId !== null &&
      !f.readers.includes(a.userID)) ||
    f.purpose === MATCH_VIDEO_PURPOSE ||
    // A highlight clip / reel (video.highlights) or a trial clip is signed only through its
    // owner, video-analysis (`ownedFileUrl`), which checks the coach, the family and the consent
    // of everyone left visible on every read; never by the generic route, not even for its
    // uploader.
    HIGHLIGHT_PURPOSES.has(f.purpose) ||
    // A Media day reference photo, kit photo or portrait is signed only through its owner,
    // mediaday (`ownedFileUrl`), after its consent and approval checks; never by the generic
    // route, not even for its uploader.
    MEDIADAY_PURPOSES.has(f.purpose) ||
    // A Showcase output (spec 059) is signed only through Showcase, after it checks again that
    // every picture is still listed and every athlete shown still consents; never by this route.
    f.purpose === SHOWCASE_OUTPUT_PURPOSE ||
    // A player card photo or its cut-out (ACA-3979), once development attached it to the athlete,
    // is signed only through development (`ownedFileUrl`), which serves it to the athlete
    // themself, their guardians and assigned coaches while photo consent stands; never by this
    // route, not even for its uploader (an owner / admin who set it, a coach who left the team).
    (f.purpose === "card_photo" && f.ownerId !== null) ||
    // A skills challenge clip is sealed the same way (only the worker reads it).
    f.purpose === SKILL_CLIP_PURPOSE ||
    // A match's tracking file (ADR 0080): only the Doha CPU job reads it, through its own link.
    f.purpose === VIDEO_TRACKING_PURPOSE ||
    // A venue recorder's recording (ACA-2832) answers nobody, like a match's raw video.
    f.purpose === VENUE_RECORDING_PURPOSE ||
    // A coach's spoken note on a match (ACA-1430) is signed only through video-analysis
    // (`ownedFileUrl`), after it checked the coach and the match; never by the generic route, not
    // even for its uploader. A coach may say a child's name in it.
    f.purpose === MATCH_NOTE_PURPOSE ||
    // An injury scan / photo, once medical attached it to a timeline entry (ACA-3992): signed
    // only inside medical's profile read (read reason, `record.viewed`, the family's Who viewed),
    // never here, not even for medical staff or its uploader.
    signedOnlyByItsOwner(f) ||
    // A media item taken down (ACA-893: staff with media.manage, or a consent withdrawal) is
    // signed for nobody, its uploader included, from the moment it is hidden.
    f.hiddenAt != null ||
    // A copy held for a staff photo notice (ACA-683 #8c) is signed for nobody until released.
    f.noticeHeldAt != null;
  return allowed && !sealed;
}

/** `documents.openWithReason` as files read it; a read that fails is `{ ok: false }` (refuses). */
async function readDocumentOpenFlag(): Promise<DocumentOpenFlagRead> {
  try {
    const r = await config.platformCapabilityFlag({ key: DOCUMENTS_OPEN_WITH_REASON_FLAG });
    return { ok: true, on: r.on, source: r.source };
  } catch {
    return { ok: false };
  }
}

export const downloadUrl = api(
  { expose: true, auth: true, method: "GET", path: "/files/:fileId/download", sensitive: true },
  async ({
    fileId,
    variant,
  }: {
    fileId: string;
    /**
     * A derived size ("256" | "1024": WebP, EXIF stripped) for a photo / logo / activity image;
     * the original is signed while it has none (not derived yet, or not an image). An SVG logo
     * also has PNG copies: "favicon-16" | "favicon-32" | "favicon-48" | "apple-180" |
     * "maskable-192" | "maskable-512" | "email".
     */
    variant?: Query<"variant">;
  }): Promise<{ url: string; expiresAt: string; file: StoredFileWire }> =>
    guard(async () => {
      const a = tenantCaller();
      fromPublicId("file", fileId);
      if (variant != null && !isVariant(variant))
        throw coded.invalidArgument("files_unknown_variant", "unknown variant");
      const f = await withTenant(await getOrm(), a, (em) =>
        em.findOne(FileRow, { id: fileId as never }),
      );
      if (!f || !mayRead(a, f) || f.status === REMOVING_STATUS)
        throw coded.notFound("files_file_not_found", "file not found");
      // ACA-3225: staff open a child's document from its record (documents' `openDocument`),
      // reason first; this route answers only its granted readers, and its uploader until it is
      // attached (a staff uploader too goes through the record once it is). The flag is read only
      // for a reader the gate could refuse.
      if (
        f.purpose === DOCUMENT_PURPOSE &&
        !readsWithoutPermission(f, a.userID) &&
        documentNeedsItsRecord(f, a.userID, await readDocumentOpenFlag())
      )
        throw coded.failedPrecondition(
          "files_document_opens_from_its_record",
          "Open this document from the athlete's record; it asks why first",
        );
      if (f.status !== "clean")
        throw coded.failedPrecondition(
          "files_failed_precondition",
          f.status === "infected"
            ? "This file failed the virus scan"
            : f.status === "unscannable"
              ? "This file couldn't be checked for viruses"
              : "This file is still being checked",
        );
      const key =
        variant != null && f.variants.includes(variant)
          ? variantKey(f.objectKey, variant)
          : f.objectKey;
      // A message's voice note is signed for one playback only (FU 47, `voice-link.ts`): the
      // link anyone holding a copy could replay lives for the note's length plus a minute.
      const ttl = downloadTtlSeconds(f);
      const signed = await careFiles.signedDownloadUrl(key, { ttl });
      return {
        url: signed.url,
        expiresAt: new Date(Date.now() + ttl * 1000).toISOString(),
        file: fileWire(f),
      };
    }),
);

/**
 * `GET /files/:fileId/status` (backlog M10): where a file stands (pending, scanning, clean,
 * infected, unscannable) for whoever may read it, without signing a download. The console polls
 * this while a file is checked, so a file still scanning is an answer, not an error.
 */
export const fileStatus = api(
  {
    expose: true,
    tags: ["safety-read"],
    auth: true,
    method: "GET",
    path: "/files/:fileId/status",
    sensitive: true,
  },
  async ({ fileId }: { fileId: string }): Promise<StoredFileWire> =>
    guard(async () => {
      const a = tenantCaller();
      fromPublicId("file", fileId);
      const f = await withTenant(await getOrm(), a, (em) =>
        em.findOne(FileRow, { id: fileId as never }),
      );
      // The recorder of a spoken note (ACA-1430) polls the check on their own upload: the status
      // only, never a link (the generic download stays sealed for a `match_note` file).
      const ownMatchNote =
        !!f && f.purpose === MATCH_NOTE_PURPOSE && f.uploadedBy === a.userID && !f.hiddenAt;
      if (!f || !(mayRead(a, f) || ownMatchNote))
        throw coded.notFound("files_file_not_found", "file not found");
      // Suspended: the status of a safety record's file only (an upload a safety act needs);
      // anything else answers like every other call of a suspended academy.
      if (a.tenantStatus === "suspended" && !SAFETY_UPLOAD_PURPOSES.has(f.purpose))
        throw suspendedError();
      return fileWire(f);
    }),
);

// --- internal (owner services) --------------------------------------------------------------------

/** Purposes whose file, once attached to a record, is never attached to another. */
const ONE_OWNER_PURPOSES: ReadonlySet<string> = new Set([
  "community_media",
  "staff_official_photo",
  // An identity or licence document belongs to one requirement item for good (ACA-2165).
  "requirement_document",
  SITE_IMAGE_PURPOSE,
  SITE_DOWNLOAD_PURPOSE,
  // A file sent to support belongs to the one request it answered (ACA-949).
  "support_file",
  // A child's reference and kit photos belong to one athlete's portrait job (Media day).
  "portrait_reference",
  "portrait_kit",
  // A signed paper consent form belongs to its one paper form record (ACA-2584).
  "consent_paper_form",
  // A spoken note belongs to the one match it was kept with (ACA-1430): attached to another match
  // it would stop signing for the first.
  MATCH_NOTE_PURPOSE,
  // A site plan belongs to the one plan it was measured for (ACA-3919): another plan needs its own
  // upload, so a plan's readers never see a drawing made for a plan they can't read.
  SITE_PLAN_PURPOSE,
  // A player card photo or cut-out belongs to the one athlete it was set for (ACA-3979): moved to
  // another athlete it would be signed again for that card's readers, so a coach who left the
  // first child's team could show that child's photo on a card they still coach.
  "card_photo",
]);

/**
 * Purposes whose `removeOwnedFiles` reports a failed object deletion instead of logging it and
 * dropping the row (other purposes keep their best-effort removal, unchanged): a staff official
 * photo, and a pickup person's photo (special category; account erasure removes the erased
 * guardian's own one, so a bucket failure must roll the erasure back for a retry instead of
 * leaving the photo in the bucket with no row pointing at it — task list 0.17, ACA-826).
 */
const STRICT_REMOVAL_PURPOSES: ReadonlySet<string> = new Set([
  "staff_official_photo",
  "pickup_photo",
  // A website picture may show children and is deleted when photo consent is withdrawn: the
  // original and every width must be gone, or the row stays and the removal is retried.
  SITE_IMAGE_PURPOSE,
  // A scan of a signed paper consent form shows a child's name and a guardian's signature
  // (ACA-2584): a failed delete keeps the row for the owner's retry.
  "consent_paper_form",
  // A match's tracking file holds children's positions: a rewrite after a consent withdrawal must
  // leave no old copy, so its removal is retried until the object is gone (ADR 0080).
  VIDEO_TRACKING_PURPOSE,
  // Media day (ACA-867, CTO 2 Dec 2026): a child's reference photo and the academy's kit photos.
  // The retention sweep, the family's delete and a consent withdrawal must leave no object behind:
  // a failed delete keeps the row (`removing`) until the object is really gone, and mediaday's
  // sweep retries it with backoff and raises an ops alert after five failed tries.
  "portrait_reference",
  "portrait_kit",
]);

/**
 * Every width a strict-removal purpose can have, recorded on the row or not: a derive that failed
 * or crashed between two uploads leaves widths in the bucket while the row's list is still short,
 * so the strict path deletes by the full list, as tenant erasure does (erasure.ts). An absent
 * width counts as removed (`withStorageRetry`), so this is idempotent.
 */
const STRICT_REMOVAL_WIDTHS: readonly string[] = [
  ...new Set<string>([...VARIANTS, ...SITE_IMAGE_VARIANTS]),
];

/**
 * Remove a strict purpose's objects (the original and every width it can have) and its scan queue
 * entry. Runs with no transaction open; each delete is retried (storage-retry.ts) and an object
 * already gone counts as removed. A delete that still fails throws, so the rows stay `removing`
 * for the owner's retry (review 2026-11-14, H4).
 */
export async function removeStrictFile(f: FileEntity): Promise<void> {
  // Every possible width, not only the recorded ones: an unrecorded orphan of a child's picture
  // must not outlive the row (the recorded list can be shorter than the bucket).
  const widths = new Set<string>([...STRICT_REMOVAL_WIDTHS, ...f.variants.filter(isVariant)]);
  for (const key of [f.objectKey, ...[...widths].map((v) => variantKey(f.objectKey, v))])
    await withStorageRetry(() => careFiles.remove(key));
  await dequeueScan(f.objectKey);
}

/**
 * Every bucket object a file row stands for, so `removeOwnedFiles` can record the ones whose
 * removal failed before the row goes (C-12): the original (a video is stored only as parts under
 * it, `video-storage.ts`), the derived variants, and, for an academy logo or the site's share
 * image, the public `brand-assets` copy (the original unless it is an SVG, which is never
 * published, and its variants: `brand-assets.ts`). A key that was never published counts as gone.
 */
export function fileObjectKeys(
  f: Pick<FileEntity, "purpose" | "ownerId" | "objectKey" | "mime" | "sizeBytes" | "variants">,
): CleanupKey[] {
  const keys: CleanupKey[] = [];
  const care = (objectKey: string) => keys.push({ bucket: "care-files", objectKey });
  if (
    f.purpose === MATCH_VIDEO_PURPOSE ||
    f.purpose === SKILL_CLIP_PURPOSE ||
    f.purpose === VENUE_RECORDING_PURPOSE
  )
    for (const k of videoPartKeys(f.objectKey, f.sizeBytes, FAKE_PART_BYTES)) care(k);
  else care(f.objectKey);
  const variants = f.variants.filter(isVariant);
  for (const v of variants) care(variantKey(f.objectKey, v));
  if (isBrandAsset(f)) {
    const brand = (objectKey: string) => keys.push({ bucket: "brand-assets", objectKey });
    if (f.mime !== SVG_MIME) brand(f.objectKey);
    for (const v of variants) brand(variantKey(f.objectKey, v));
  }
  return keys;
}

/** Attach uploaded files to a record and grant its readers (messaging, documents). */
export const attachFiles = api(
  {
    expose: false,
    auth: true,
    method: "POST",
    path: "/internal/files/attach",
    tags: ["writes-as-caller"],
  },
  async (req: {
    fileIds: string[];
    ownerId: string;
    readers: string[];
    /**
     * The purposes this owner accepts (messaging: `message`, documents: `document`). A file of any
     * other purpose is refused, so an upload made under one purpose's rules (a safety record past
     * the storage allowance, a read-only academy) can't be attached as something else. Omitted =
     * any purpose (the owners that check the purpose themselves, through `fileInfo`).
     */
    purposes?: string[];
  }): Promise<{ files: StoredFileWire[] }> =>
    guard(async () => {
      const a = tenantCaller();
      const attached = await withTenant(await getOrm(), a, async (em) => {
        const out: FileEntity[] = [];
        for (const id of req.fileIds) {
          fromPublicId("file", id);
          // Locked, so two attaches of one file to different records can't both pass the
          // one-owner check below.
          const f = await em.findOne(
            FileRow,
            { id: id as never },
            { lockMode: LockMode.PESSIMISTIC_WRITE },
          );
          // Only the uploader's own files can be attached by their request.
          // A file being removed (removeOwnedFiles, erasure) is as good as gone.
          // A media item taken down (ACA-893) is gone for every new record too.
          // A copy held for a staff photo notice (ACA-683 #8c) goes to no new record either.
          if (
            !f ||
            f.uploadedBy !== a.userID ||
            f.status === REMOVING_STATUS ||
            f.hiddenAt ||
            f.noticeHeldAt
          )
            throw coded.notFound("files_file_not_found", "file not found");
          if (req.purposes && !req.purposes.includes(f.purpose))
            throw coded.invalidArgument(
              "files_file_was_uploaded_for_something_else",
              "This file was uploaded for something else. Upload it again here.",
            );
          if (f.status === "pending")
            throw coded.failedPrecondition(
              "files_finish_uploading_file_first",
              "Finish uploading the file first",
            );
          if (f.status === "infected")
            throw coded.failedPrecondition(
              "files_this_file_failed_virus_scan",
              "This file failed the virus scan",
            );
          if (f.status === "unscannable")
            throw coded.failedPrecondition(
              "files_this_file_could_not_be_checked",
              "This file couldn't be checked for viruses",
            );
          // A community photo belongs to one post for good (review 2026-11-12, H1): attaching it
          // to another record would stop it signing for the post it is evidence on, take it out
          // of that post's purge and publish it again. Indistinguishable from a missing file.
          // A staff official photo likewise belongs to one staff record (review 2026-11-14, M3):
          // re-attached elsewhere it would stop signing for the first record while that record
          // still counted as having an approved photo. A second record needs its own upload. A
          // website picture belongs to its academy's site for good.
          if (ONE_OWNER_PURPOSES.has(f.purpose) && f.ownerId && f.ownerId !== req.ownerId)
            throw coded.notFound("files_file_not_found", "file not found");
          f.ownerId = req.ownerId;
          f.readers = [...new Set([...f.readers, ...req.readers])];
          out.push(f);
        }
        return out;
      });
      // An academy logo already scanned clean goes public now; one still scanning goes when
      // its verdict lands (`scan.ts`).
      for (const f of attached) await publishBrandAsset(f);
      // A staff photo's hash rows learn their staff record (ACA-683 #8d d5), outside the
      // transaction (the flag is read first): the leaver purge and the erasure find them by it.
      await linkAttachedStaffPhotoHashes(
        a.tenantID,
        attached
          .filter((f) => f.purpose === STAFF_PHOTO_PURPOSE)
          .map((f) => ({ fileId: String(f.id), ownerId: f.ownerId ?? null })),
      );
      return { files: attached.map(fileWire) };
    }),
);

/** Grant more readers (a new thread member, a reviewer). */
export const grantReaders = api(
  { expose: false, auth: true, method: "POST", path: "/internal/files/readers" },
  async (req: { ownerId: string; readers: string[] }): Promise<{ files: number }> =>
    guard(async () => {
      const a = tenantCaller();
      return withTenant(await getOrm(), a, async (em) => {
        const rows = await em.find(FileRow, { ownerId: req.ownerId });
        for (const f of rows) f.readers = [...new Set([...f.readers, ...req.readers])];
        return { files: rows.length };
      });
    }),
);

/**
 * Remove the files a record owned (an Activity comment deleted, a document dropped from a
 * business entity): the objects leave the bucket and the rows go, so no reader can download them
 * afterwards. Bounded to one purpose so an owner can only remove its own kind of file; `fileIds`
 * narrows it to some of them (absent = all). `keepFileIds` leaves the named ones out and
 * `createdBefore` (ISO 8601) takes only files uploaded no later than that moment, so an owed purge
 * can remove everything a record had at a withdrawal except what was set after it (a player card
 * photo, ACA-3979). Both are AND-only filters (`ownedFilesFilter`): absent, null or empty, the
 * query is exactly the one every other caller had before them.
 *
 * No storage call runs inside an open transaction (F34, ACA-1700): (1) a short transaction reads
 * the rows and marks them `removing`, so from then on no URL is signed for them, they can't be
 * attached and a scan verdict leaves them alone (it acts on `scanning` only); (2) the objects
 * leave the bucket, each delete retried; (3) a second short transaction drops the rows. A strict
 * purpose whose delete still fails throws and its rows stay `removing` (never served), so the
 * owner keeps its record of the deletion and retries; an object already gone counts as removed,
 * so the retry finishes. Every other purpose records the keys whose delete still failed in
 * `object_cleanup` in the transaction that drops the rows (C-12, ACA-1779), so the hourly sweep
 * retries them instead of the objects being lost; its answer does not change.
 */
export const removeOwnedFiles = api(
  {
    expose: false,
    auth: true,
    method: "POST",
    path: "/internal/files/remove-owned",
    tags: ["writes-as-caller"],
  },
  async (req: {
    ownerId: string;
    purpose: string;
    fileIds?: string[];
    keepFileIds?: string[];
    createdBefore?: string;
  }): Promise<{ removed: number }> =>
    guard(async () => {
      const a = tenantCaller();
      if (req.fileIds?.length === 0) return { removed: 0 };
      for (const id of [...(req.fileIds ?? []), ...(req.keepFileIds ?? [])])
        fromPublicId("file", id);
      // Without `keepFileIds` / `createdBefore` this is the filter every caller always had; the
      // two only AND onto it (ACA-3979 p6: existing callers unchanged, null counts as absent).
      let where: OwnedFilesFilter;
      try {
        where = ownedFilesFilter(req);
      } catch (e) {
        if (e instanceof OwnedFilesTimeError)
          throw coded.invalidArgument("files_invalid_argument", "createdBefore must be a time");
        throw e;
      }
      const orm = await getOrm();
      // (1) Read and mark, in one short transaction.
      const rows = await withTenant(orm, a, async (em) => {
        const found = await em.find(FileRow, where as never);
        if (found.length)
          await em.nativeUpdate(
            FileRow,
            { id: { $in: found.map((f) => f.id) } },
            { status: REMOVING_STATUS },
          );
        return found;
      });
      if (!rows.length) return { removed: 0 };
      // (2) The bucket, with no transaction open. A strict failure throws here: the rows stay
      // `removing` for the owner's retry (review 2026-11-14, H4). Any other purpose keeps the
      // keys whose delete still failed, for the sweep (C-12).
      const left: CleanupKey[] = [];
      for (const f of rows) {
        // A video's copy in the real bucket goes with that bucket's own part layout (K10); its parts
        // in care-files (the local fake) are among `fileObjectKeys`. A real bucket error throws:
        // the rows stay `removing` for the owner's retry.
        if (
          f.purpose === MATCH_VIDEO_PURPOSE ||
          f.purpose === SKILL_CLIP_PURPOSE ||
          f.purpose === VENUE_RECORDING_PURPOSE
        )
          await removeFromVideoBucket(f.objectKey, f.sizeBytes);
        if (STRICT_REMOVAL_PURPOSES.has(f.purpose)) await removeStrictFile(f);
        else {
          left.push(...(await tryRemoveObjects(fileObjectKeys(f))));
          await dequeueScan(f.objectKey);
        }
      }
      // (3) Drop the rows and record what is left in a second short transaction, so the row
      // delete and the record of its leftover objects commit together. If it fails, the rows
      // stay `removing` and the retry finds their objects already gone.
      await withTenant(orm, a, async (em) => {
        await recordCleanup(em, cleanupRows(a.tenantID, "removed_owned", left));
        await em.nativeDelete(FileRow, { id: { $in: rows.map((f) => f.id) } });
      });
      return { removed: rows.length };
    }),
);

/** Metadata for files (never a URL). */
export const fileInfo = api(
  { expose: false, auth: true, method: "POST", path: "/internal/files/info" },
  async (req: { fileIds: string[] }): Promise<{ files: StoredFileWire[] }> =>
    guard(async () => {
      const a = tenantCaller();
      for (const id of req.fileIds) fromPublicId("file", id);
      return withTenant(await getOrm(), a, async (em) => ({
        files: req.fileIds.length
          ? (await em.find(FileRow, { id: { $in: req.fileIds as never[] } })).map(fileWire)
          : [],
      }));
    }),
);

/**
 * Which record each file is attached to (null: not attached yet). For an owner service that must
 * refuse a file already attached elsewhere before it writes anything (community photos, H1).
 */
export const fileOwners = api(
  { expose: false, auth: true, method: "POST", path: "/internal/files/owners" },
  async (req: {
    fileIds: string[];
  }): Promise<{ owners: { fileId: string; ownerId: string | null }[] }> =>
    guard(async () => {
      const a = tenantCaller();
      for (const id of req.fileIds) fromPublicId("file", id);
      return withTenant(await getOrm(), a, async (em) => ({
        owners: req.fileIds.length
          ? (await em.find(FileRow, { id: { $in: req.fileIds as never[] } })).map((f) => ({
              fileId: f.id as string,
              ownerId: f.ownerId ?? null,
            }))
          : [],
      }));
    }),
);

/**
 * The bytes of a clean file, for OCR's extraction (ADR 0024 decision 6), development's avatar
 * provider and studio's prop provider (row 12.25) and commerce's dispute evidence submission to
 * Stripe (row 2.2): base64, never a URL, and only when the caller names the file's own uploader
 * (OCR passes the job's submitter), so an internal caller can't read an arbitrary file of the
 * academy. No caller stores the bytes.
 */
export const fileContent = api(
  { expose: false, auth: true, method: "POST", path: "/internal/files/content" },
  async (req: { fileId: string; uploadedBy: string }): Promise<{ mime: string; base64: string }> =>
    guard(async () => {
      const a = tenantCaller();
      fromPublicId("file", req.fileId);
      const f = await withTenant(await getOrm(), a, (em) =>
        em.findOne(FileRow, { id: req.fileId as never }),
      );
      if (!f || f.uploadedBy !== req.uploadedBy || f.hiddenAt || f.noticeHeldAt)
        throw coded.notFound("files_file_not_found", "file not found");
      if (f.status !== "clean")
        throw coded.failedPrecondition("files_this_file_is_not_ready", "This file is not ready");
      const bytes = await careFiles.download(f.objectKey);
      return { mime: f.mime, base64: Buffer.from(bytes).toString("base64") };
    }),
);

/**
 * Files a service generated server-side (row 12.25: a stylised avatar's GLB model and PNG render,
 * a Studio prop's GLB model; row 20.14: an export job's file, `ownerId` = the background job,
 * kept one day; row 2.70: the image of a link preview, fetched by messaging under its SSRF guard).
 * Never a client upload purpose; the bytes take the same scan queue as an upload, and the owning
 * service names the record (`ownerId`) so `removeOwnedFiles` can delete them on consent withdrawal
 * or when the message goes.
 */
const GENERATED: Record<string, readonly string[]> = {
  avatar_model: ["model/gltf-binary"],
  avatar_render: ["image/png"],
  studio_prop_model: ["model/gltf-binary"],
  // Row 20.14: a queued export's file (report / ledger / marketing CSV, a pay run's bank CSV or
  // WPS SIF). Read only by the member who started the export (`downloadUrl`: its uploader, no
  // permission bypass), and removed after a day (`exports.ts`).
  export: ["text/csv", "text/plain"],
  link_preview: ["image/jpeg", "image/png", "image/webp"],
  // Sites revamp wave 3f: the picture of a video or social post on an academy's website, copied
  // by marketing under the SSRF guard (never hotlinked). Owned by the site (`site`) like an
  // uploaded website picture; only its EXIF-free derived widths are ever signed.
  [SITE_IMAGE_PURPOSE]: ["image/jpeg", "image/png", "image/webp"],
  // Brand import (safety finding #26): the website's logo, downloaded by tenancy under its SSRF
  // guard. Stored UNATTACHED (ownerId null) for its uploader, exactly like a member's upload:
  // the theme save attaches it, and only then does it go public. Never SVG.
  brand_logo: ["image/png", "image/jpeg", "image/webp"],
  // Player highlight reels (video.highlights): blurred clips and the joined reel, owned by the
  // reel (video-analysis); removed on rejection, consent withdrawal and the season's end.
  highlight_clip: ["video/mp4"],
  highlight_reel: ["video/mp4"],
  // Trial-day assessment (video.trialDay): one trialist's blurred clip, owned by the assessment
  // (video-analysis); removed on consent withdrawal and when the trial's retention ends.
  trial_clip: ["video/mp4"],
  // Media day (services/showcase/mediaday): the portrait a job made, owned by the athlete;
  // removed with the athlete's consent withdrawal. Image types as `checkPortraitResult` accepts.
  portrait_result: ["image/png", "image/jpeg", "image/webp"],
  // A match's tracking file (ADR 0080), copied from the analysis job's outputs by video-analysis.
  [VIDEO_TRACKING_PURPOSE]: [TRACKING_MIME],
  // Showcase (spec 059, services/comms/showcase): a rendered output, owned by the output. Private:
  // signed only through Showcase (`ownedFileUrl`) after its consent checks; hidden with every copy
  // on a take-down (`takeDownShowcaseOutputs`). Written without metadata by the renderer.
  showcase_output: ["image/png", "image/webp", "video/mp4"],
};
const GENERATED_MAX_BYTES = 10 * 1024 * 1024;
/** An export is a day's temporary file, not kept storage: a larger cap and no plan allowance. */
const EXPORT_MAX_BYTES = 50 * 1024 * 1024;

export const storeGenerated = api(
  {
    expose: false,
    auth: true,
    method: "POST",
    path: "/internal/files/generated",
    sensitive: true,
    tags: ["writes-as-caller"],
  },
  async (req: {
    purpose: string;
    ownerId: string;
    name: string;
    mime: string;
    base64: string;
  }): Promise<{ file: StoredFileWire }> =>
    guard(async () => {
      const a = tenantCaller();
      // No scanner in this environment (ACA-2223, the same gate as an upload, ACA-2192), or
      // care-files writes refused by the flag (ACA-3142): a generated file takes the scan queue
      // too, so refuse first (before the kind check), before any object or row exists. It
      // would sit in `scanning` forever, never served; the owning service shows its own failure.
      await assertCareUploadsOpen();
      assertGeneratedKind(req.purpose, req.mime);
      return storeGeneratedBytes(a, req, Buffer.from(req.base64, "base64"));
    }),
);

/** A generated file's purpose and type must be a known pair (GENERATED). */
function assertGeneratedKind(purpose: string, mime: string): void {
  if (!GENERATED[purpose]?.includes(mime))
    throw coded.invalidArgument("files_unknown_generated_file_kind", "unknown generated file kind");
}

/**
 * Store a generated file's bytes as the caller's academy: the size cap of its kind, the plan's
 * storage room, the scan queue and `file-uploaded` (`storeGenerated`, and a Doha CPU job's clip
 * copied into its slot, `storeVideoJobOutput` below). The kind was checked before.
 */
async function storeGeneratedBytes(
  a: ReturnType<typeof tenantCaller>,
  req: { purpose: string; ownerId: string; name: string; mime: string },
  bytes: Buffer,
): Promise<{ file: StoredFileWire }> {
  // No scanner in this environment (ACA-2223, the same gate as an upload, ACA-2192): a
  // generated file takes the scan queue too, so refuse before any object or row exists. It
  // would sit in `scanning` forever, never served; the owning service shows its own failure.
  // The care-files flag (ACA-3142) refuses here too.
  await assertCareUploadsOpen();
  const isExport = req.purpose === EXPORT_PURPOSE;
  const unattached = req.purpose === "brand_logo";
  const max = isExport
    ? EXPORT_MAX_BYTES
    : HIGHLIGHT_PURPOSES.has(req.purpose)
      ? HIGHLIGHT_MAX_BYTES
      : req.purpose === VIDEO_TRACKING_PURPOSE
        ? TRACKING_MAX_BYTES
        : GENERATED_MAX_BYTES;
  if (bytes.length === 0 || bytes.length > max)
    throw coded.invalidArgument(
      "files_generated_file_is_empty_or_too",
      "generated file is empty or too large",
    );
  const id = newPublicId("file");
  const key = `${fromPublicId("tenant", a.tenantID)}/${fromPublicId("file", id)}`;
  const allowance = isExport ? null : storageRefusalBytes((await tenancy.planLimits()).plan);
  await careFiles.upload(key, bytes, { contentType: req.mime });
  let event: FileUploadedV1 | null = null;
  const f = await withTenant(await getOrm(), a, async (em) => {
    if (allowance !== null) assertStorageRoom(allowance, await storedBytes(em), bytes.length);
    const now = new Date();
    const row = em.create(FileRow, {
      id: id as never,
      tenantId: a.tenantID as never,
      purpose: req.purpose,
      ownerId: unattached ? null : req.ownerId,
      name: req.name.trim(),
      mime: req.mime,
      sizeBytes: bytes.length,
      sha256: null,
      objectKey: key,
      status: "scanning",
      uploadedBy: a.userID as never,
      readers: [],
      variants: [],
      createdAt: now,
      uploadedAt: now,
      scannedAt: null,
    });
    await enqueueScan(a.tenantID, id, key, em);
    if (req.purpose === EXPORT_PURPOSE) await scheduleExportExpiry(em, a.tenantID, id, key, now);
    event = {
      version: 1,
      dedupeKey: `file-uploaded:${id}`,
      tenantId: a.tenantID,
      fileId: id,
      purpose: req.purpose,
      ownerId: unattached ? null : req.ownerId,
      mime: req.mime,
      sizeBytes: bytes.length,
      occurredAt: now.toISOString(),
    };
    return row;
  }).catch(async (e: unknown) => {
    await careFiles.remove(key).catch(() => undefined);
    throw e;
  });
  if (event) await fileUploaded.publish(event);
  return { file: fileWire(f) };
}

/**
 * Copy one file a Doha CPU job wrote into its file slot, as the person who started the job
 * (video-analysis' server-built caller; the tenant comes from the caller, never the request): a
 * blurred MP4 named by its clip or reel id, at most a reel's size, or a match's tracking file
 * (`tracking.parquet`, ADR 0080: a Parquet file, owned by a match, at most 128 MB), stored like a
 * generated file (scan queue, plan storage room, `file-uploaded`). The job's copy goes when the job
 * settles.
 */
export const storeVideoJobOutput = api(
  {
    expose: false,
    auth: true,
    method: "POST",
    path: "/internal/files/video-jobs/outputs/store",
    tags: ["writes-as-caller"],
  },
  async (req: {
    jobId: string;
    name: string;
    purpose: string;
    ownerId: string;
    fileName: string;
    /** The attempt that wrote it (the job row's `attempts`): the Doha outputs are per attempt. */
    attempt?: number;
  }): Promise<{ file: StoredFileWire }> =>
    guard(async () => {
      const a = tenantCaller();
      const tracking = req.purpose === VIDEO_TRACKING_PURPOSE;
      const known = tracking
        ? req.name === TRACKING_OUTPUT_NAME && trackingOwnerOk(req.ownerId)
        : HIGHLIGHT_PURPOSES.has(req.purpose) && CLIP_OUTPUT_FILE.test(req.name);
      if (!known) throw coded.invalidArgument("files_unknown_output_name", "unknown output name");
      const mime = tracking ? TRACKING_MIME : "video/mp4";
      assertGeneratedKind(req.purpose, mime);
      const bytes = await readJobOutput(
        a.tenantID,
        req.jobId,
        req.attempt,
        req.name,
        tracking ? TRACKING_MAX_BYTES : HIGHLIGHT_MAX_BYTES,
        () =>
          coded.invalidArgument(
            "files_generated_file_is_empty_or_too",
            "generated file is empty or too large",
          ),
      );
      if (!bytes) throw coded.notFound("files_job_output_not_found", "the job left no such file");
      // A tracking file is Parquet or nothing (the worker writes no other format).
      if (tracking && !isParquet(bytes))
        throw coded.invalidArgument("files_not_a_tracking_file", "not a tracking file");
      return storeGeneratedBytes(
        a,
        { purpose: req.purpose, ownerId: req.ownerId, name: req.fileName, mime },
        bytes,
      );
    }),
);

/**
 * A signed URL for a file its owner service vouches for: the row must carry this `ownerId` and
 * `purpose`. Tenancy calls it as the uploading academy so a sibling academy of the same account
 * can read a business entity's legal papers (row 12.33); development signs a goal check-in's
 * photos for whoever may see the goal (row 2.33). The caller's own check happens there.
 */
export const ownedFileUrl = api(
  {
    expose: false,
    auth: true,
    sensitive: true, // the response is a signed link to a child's photo, reel or clip: never in a trace
    method: "POST",
    path: "/internal/files/owned-url",
  },
  async (req: {
    fileId: string;
    ownerId: string;
    purpose: string;
    /**
     * A derived size ("256" | "1024": WebP, EXIF / GPS stripped) where the file has one; the
     * original is signed while it has none. A community photo (`community_media`), a staff
     * official photo (`staff_official_photo`) and a website picture (`site_image`) are the
     * exception: only ever a variant, so while it isn't made yet (or none is asked for) the
     * answer is `failed_precondition`, never the
     * original's URL.
     */
    variant?: string;
  }): Promise<{ url: string; expiresAt: string }> =>
    guard(async () => {
      const a = tenantCaller();
      fromPublicId("file", req.fileId);
      if (req.variant != null && !isVariant(req.variant))
        throw coded.invalidArgument("files_unknown_variant", "unknown variant");
      // A tracking file (ADR 0080) is read by the Doha CPU job only, never through a signed link.
      if (req.purpose === VIDEO_TRACKING_PURPOSE || req.purpose === VENUE_RECORDING_PURPOSE)
        throw coded.notFound("files_file_not_found", "file not found");
      const f = await withTenant(await getOrm(), a, (em) =>
        em.findOne(FileRow, {
          id: req.fileId as never,
          ownerId: req.ownerId,
          purpose: req.purpose,
        }),
      );
      // Taken down (ACA-893): hidden from every surface at once. Held for a staff photo notice
      // (ACA-683 #8c): the same until released.
      if (!f || f.hiddenAt || f.noticeHeldAt)
        throw coded.notFound("files_file_not_found", "file not found");
      if (f.status !== "clean")
        throw coded.failedPrecondition("files_this_file_is_not_ready", "This file is not ready");
      // A staff official photo is only ever its derived copy, never the original.
      if (req.variant == null && f.purpose === "staff_official_photo")
        throw coded.failedPrecondition("files_this_file_is_not_ready", "This file is not ready");
      if (
        (req.variant != null && VARIANT_ONLY.has(f.purpose) && !f.variants.includes(req.variant)) ||
        // A website picture is signed only as one of its widths, never as the original.
        (req.variant == null && f.purpose === SITE_IMAGE_PURPOSE)
      )
        throw coded.failedPrecondition("files_this_file_is_not_ready", "This file is not ready");
      const key =
        req.variant != null && f.variants.includes(req.variant)
          ? variantKey(f.objectKey, req.variant)
          : f.objectKey;
      const signed = await careFiles.signedDownloadUrl(key, { ttl: DOWNLOAD_TTL_S });
      return {
        url: signed.url,
        expiresAt: new Date(Date.now() + DOWNLOAD_TTL_S * 1000).toISOString(),
      };
    }),
);

/**
 * `ownedFileUrl` for a page of records at once (community's feed): one signed URL per file the
 * owner service vouches for. A file that is missing, not clean, or whose derived variant isn't
 * made yet is left out, never answered with its original. At most 300 files per call.
 *
 * `held` names the vouched-for files left out only because they are held for a staff photo notice
 * (ACA-683 #8c / #8d d2): ids only, never a link. Community's image check waits on those instead
 * of treating them as "not ready", so a post's hold lifts once the photo hold lifts.
 */
export const ownedFileUrls = api(
  {
    expose: false,
    auth: true,
    sensitive: true, // the response is signed links to children's files: never in a trace
    method: "POST",
    path: "/internal/files/owned-urls",
  },
  async (req: {
    items: { fileId: string; ownerId: string }[];
    purpose: string;
    /** Sign this derived size only ("256" | "1024": WebP, EXIF stripped). */
    variant: string;
  }): Promise<{
    urls: { fileId: string; url: string; expiresAt: string }[];
    /** Files left out because they are held for a staff photo notice (ids only). */
    held?: string[];
  }> =>
    guard(async () => {
      const a = tenantCaller();
      if (!isVariant(req.variant))
        throw coded.invalidArgument("files_unknown_variant", "unknown variant");
      const items = req.items.slice(0, 300);
      if (items.length === 0) return { urls: [], held: [] };
      for (const i of items) fromPublicId("file", i.fileId);
      const owners = new Map(items.map((i) => [i.fileId, i.ownerId]));
      const rows = await withTenant(await getOrm(), a, (em) =>
        em.find(FileRow, { id: { $in: [...owners.keys()] as never[] }, purpose: req.purpose }),
      );
      const expiresAt = new Date(Date.now() + DOWNLOAD_TTL_S * 1000).toISOString();
      const urls: { fileId: string; url: string; expiresAt: string }[] = [];
      const held: string[] = [];
      for (const f of rows) {
        if (f.ownerId !== owners.get(f.id) || f.status !== "clean" || f.hiddenAt) continue;
        // Held for a staff photo notice (ACA-683 #8c): left out (the feed shows it not ready).
        if (f.noticeHeldAt) {
          held.push(f.id);
          continue;
        }
        if (!f.variants.includes(req.variant)) continue;
        const signed = await careFiles.signedDownloadUrl(variantKey(f.objectKey, req.variant), {
          ttl: DOWNLOAD_TTL_S,
        });
        urls.push({ fileId: f.id, url: signed.url, expiresAt });
      }
      return { urls, held };
    }),
);
