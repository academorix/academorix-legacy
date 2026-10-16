import { validateFile } from "@academorix/domain";
import { fromPublicId, newPublicId, withTenant } from "@academorix/db";
import { api, APIError, type Header } from "encore.dev/api";
import { warn } from "encore.dev/log";

import { can, tenantCaller } from "../../lib/authz";
import { guard } from "../../lib/errors";
import { idempotent } from "../../lib/idempotency";
import { recordAudit } from "./audit-publish";
import { careFiles } from "./bucket";
import { idempotencyStore } from "./cache";
import { FileRow, type FileEntity } from "./entities";
import { fileUploaded, type FileUploadedV1 } from "./events";
import { getOrm } from "./orm";
import { dequeueScan, enqueueScan } from "./scan";

/*
 * Uploads: `requestUpload` checks type (PDF / images) and size (≤ 10 MB) against the domain rule,
 * records a pending row and returns a signed PUT URL (15 minutes). The client uploads straight
 * to the bucket, then calls `completeUpload`: the object must exist with the declared size; the
 * file moves to `scanning`, joins the scan queue and `file-uploaded` goes out. The scanner
 * (`scan.ts`: local EICAR check, or GuardDuty Malware Protection for S3 via a scan-staging
 * copy) marks it `clean`, or quarantines it (`infected` / `unscannable`: object removed,
 * never downloadable). Downloads: a signed GET URL (5 minutes) for a clean file, to its uploader, the readers
 * its owning service granted, or staff with `documents.manage` for document files (`disputes.manage`
 * for dispute evidence, `cases.manage` for commerce case attachments, `expenses.view` for expense
 * receipts and finance documents).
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
] as const;
const UPLOAD_TTL_S = 15 * 60;
const DOWNLOAD_TTL_S = 5 * 60;

export interface StoredFileWire {
  id: string;
  name: string;
  mime: string;
  sizeBytes: number;
  sha256: string | null;
  storage: string;
  /** Always null here: a URL is minted per read by `downloadUrl`. */
  url: string | null;
  uploadedBy: string;
  uploadedAt: string;
  status: string;
  purpose: string;
}

export const fileWire = (f: FileEntity): StoredFileWire => ({
  id: f.id,
  name: f.name,
  mime: f.mime,
  sizeBytes: f.sizeBytes,
  sha256: f.sha256 ?? null,
  storage: "object",
  url: null,
  uploadedBy: f.uploadedBy,
  uploadedAt: (f.uploadedAt ?? f.createdAt).toISOString(),
  status: f.status,
  purpose: f.purpose,
});

export const requestUpload = api(
  { expose: true, auth: true, method: "POST", path: "/files/uploads" },
  async (req: {
    idempotencyKey: Header<"Idempotency-Key">;
    purpose: string;
    name: string;
    mime: string;
    sizeBytes: number;
    sha256?: string | null;
  }): Promise<{ file: StoredFileWire; uploadUrl: string; expiresAt: string }> =>
    guard(async () => {
      const a = tenantCaller();
      if (!(PURPOSES as readonly string[]).includes(req.purpose))
        throw APIError.invalidArgument("unknown purpose");
      const why = validateFile({
        name: req.name,
        mime: req.mime,
        sizeBytes: req.sizeBytes,
        sha256: req.sha256 ?? null,
      });
      if (why) throw APIError.invalidArgument(why);
      return idempotent(
        idempotencyStore,
        { tenant: a.tenantID, op: "requestUpload", key: req.idempotencyKey },
        async () => {
          const id = newPublicId("file");
          const key = `${fromPublicId("tenant", a.tenantID)}/${fromPublicId("file", id)}`;
          const f = await withTenant(await getOrm(), a, async (em) =>
            em.create(FileRow, {
              id: id as never,
              tenantId: a.tenantID as never,
              purpose: req.purpose,
              ownerId: null,
              name: req.name.trim(),
              mime: req.mime,
              sizeBytes: req.sizeBytes,
              sha256: req.sha256 ?? null,
              objectKey: key,
              status: "pending",
              uploadedBy: a.userID as never,
              readers: [],
              createdAt: new Date(),
              uploadedAt: null,
              scannedAt: null,
            }),
          );
          const signed = await careFiles.signedUploadUrl(key, { ttl: UPLOAD_TTL_S });
          return {
            file: fileWire(f),
            uploadUrl: signed.url,
            expiresAt: new Date(Date.now() + UPLOAD_TTL_S * 1000).toISOString(),
          };
        },
      );
    }),
);

export const completeUpload = api(
  { expose: true, auth: true, method: "PUT", path: "/files/:fileId/complete" },
  async (req: {
    idempotencyKey: Header<"Idempotency-Key">;
    fileId: string;
  }): Promise<StoredFileWire> =>
    guard(async () => {
      const a = tenantCaller();
      fromPublicId("file", req.fileId);
      let event: FileUploadedV1 | null = null;
      const out = await withTenant(await getOrm(), a, async (em) => {
        const f = await em.findOne(FileRow, { id: req.fileId as never });
        if (!f || f.uploadedBy !== a.userID) throw APIError.notFound("file not found");
        if (f.status !== "pending") return fileWire(f);
        if (!(await careFiles.exists(f.objectKey)))
          throw APIError.failedPrecondition("The file hasn't been uploaded yet");
        const attrs = await careFiles.attrs(f.objectKey);
        if (attrs.size !== f.sizeBytes || attrs.size > 10 * 1024 * 1024) {
          await careFiles.remove(f.objectKey).catch(() => undefined);
          throw APIError.invalidArgument("The uploaded file doesn't match what was declared");
        }
        f.status = "scanning";
        f.uploadedAt = new Date();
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
      if (event) await fileUploaded.publish(event);
      return out;
    }),
);

export const downloadUrl = api(
  { expose: true, auth: true, method: "GET", path: "/files/:fileId/download" },
  async ({
    fileId,
  }: {
    fileId: string;
  }): Promise<{ url: string; expiresAt: string; file: StoredFileWire }> =>
    guard(async () => {
      const a = tenantCaller();
      fromPublicId("file", fileId);
      const f = await withTenant(await getOrm(), a, (em) =>
        em.findOne(FileRow, { id: fileId as never }),
      );
      const allowed =
        !!f &&
        (f.uploadedBy === a.userID ||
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
          // A staff profile photo, once its owner (tenancy's staff record) attached it, is shown
          // across the academy — rosters, the family app's coach card, the front desk — so any
          // member of the tenant may read it (`withTenant` above already bounds the tenant).
          (f.purpose === "profile_photo" && f.ownerId !== null) ||
          // The academy logo, once the saved theme attached it, brands every member's shell.
          (f.purpose === "brand_logo" && f.ownerId !== null) ||
          // Safety staff read credential scans and incident / clearance attachments (special
          // category: the safety service grants no wider reader).
          ((f.purpose === "staff_credential" || f.purpose === "incident_attachment") &&
            can(a, "safety.manage", null)) ||
          // Activity attachments, once on a comment, are read by whoever reads the activity
          // (`console.workspace` at the academy root, as services/platform/activity requires).
          (f.purpose === "activity_attachment" &&
            f.ownerId !== null &&
            can(a, "console.workspace", a.grantedPaths[0]?.split(".")[0] ?? null)));
      // Safeguarding evidence has no permission bypass, and once attached to a case it stops
      // answering its uploader: the raiser can't read the case back. Only the readers the safety
      // service granted (the DSL rota, readers the DSL adds) can.
      const sealed =
        !!f &&
        f.purpose === "safeguarding_evidence" &&
        f.ownerId !== null &&
        !f.readers.includes(a.userID);
      if (!f || !allowed || sealed) throw APIError.notFound("file not found");
      if (f.status !== "clean")
        throw APIError.failedPrecondition(
          f.status === "infected"
            ? "This file failed the virus scan"
            : f.status === "unscannable"
              ? "This file couldn't be checked for viruses"
              : "This file is still being checked",
        );
      const signed = await careFiles.signedDownloadUrl(f.objectKey, { ttl: DOWNLOAD_TTL_S });
      return {
        url: signed.url,
        expiresAt: new Date(Date.now() + DOWNLOAD_TTL_S * 1000).toISOString(),
        file: fileWire(f),
      };
    }),
);

// --- internal (owner services) --------------------------------------------------------------------

/** Attach uploaded files to a record and grant its readers (messaging, documents). */
export const attachFiles = api(
  { expose: false, auth: true, method: "POST", path: "/internal/files/attach" },
  async (req: {
    fileIds: string[];
    ownerId: string;
    readers: string[];
  }): Promise<{ files: StoredFileWire[] }> =>
    guard(async () => {
      const a = tenantCaller();
      return withTenant(await getOrm(), a, async (em) => {
        const out: StoredFileWire[] = [];
        for (const id of req.fileIds) {
          fromPublicId("file", id);
          const f = await em.findOne(FileRow, { id: id as never });
          // Only the uploader's own files can be attached by their request.
          if (!f || f.uploadedBy !== a.userID) throw APIError.notFound("file not found");
          if (f.status === "pending")
            throw APIError.failedPrecondition("Finish uploading the file first");
          if (f.status === "infected")
            throw APIError.failedPrecondition("This file failed the virus scan");
          if (f.status === "unscannable")
            throw APIError.failedPrecondition("This file couldn't be checked for viruses");
          f.ownerId = req.ownerId;
          f.readers = [...new Set([...f.readers, ...req.readers])];
          out.push(fileWire(f));
        }
        return { files: out };
      });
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
 * Remove the files a record owned (an Activity comment deleted): the objects leave the bucket
 * and the rows go, so no reader can download them afterwards. Bounded to one purpose so an
 * owner can only remove its own kind of file.
 */
export const removeOwnedFiles = api(
  { expose: false, auth: true, method: "POST", path: "/internal/files/remove-owned" },
  async (req: { ownerId: string; purpose: string }): Promise<{ removed: number }> =>
    guard(async () => {
      const a = tenantCaller();
      return withTenant(await getOrm(), a, async (em) => {
        const rows = await em.find(FileRow, { ownerId: req.ownerId, purpose: req.purpose });
        for (const f of rows) {
          await careFiles
            .remove(f.objectKey)
            .catch((e) => warn("files: remove failed", { fileId: f.id, error: String(e) }));
          await dequeueScan(f.objectKey);
        }
        if (rows.length) await em.nativeDelete(FileRow, { id: { $in: rows.map((f) => f.id) } });
        return { removed: rows.length };
      });
    }),
);

/**
 * Which owner service may hand a file's bytes to an outside processor, and the permission its
 * caller must hold. Only dispute evidence today: commerce forwards it to Stripe Files when the
 * academy submits its response to a chargeback (ADR 0012). Nothing else leaves the bucket.
 */
const HANDOFF: Record<string, Parameters<typeof can>[1]> = {
  dispute_evidence: "disputes.manage",
};
/** Stripe's combined dispute-evidence limit; nothing larger is ever handed off. */
const HANDOFF_MAX_BYTES = 4_718_592;

/**
 * The bytes of one CLEAN file the owner attached (`ownerId`), for the owner to forward to a
 * processor in the same request (base64; held in memory only, never stored or logged by either
 * side). Bounded to the purposes in `HANDOFF`, to the owning record, and to callers holding the
 * purpose's permission; anything else answers `not_found`.
 */
export const providerHandoff = api(
  { expose: false, auth: true, method: "POST", path: "/internal/files/provider-handoff" },
  async (req: {
    fileId: string;
    ownerId: string;
    purpose: string;
  }): Promise<{ file: StoredFileWire; contentBase64: string }> =>
    guard(async () => {
      const a = tenantCaller();
      fromPublicId("file", req.fileId);
      const perm = HANDOFF[req.purpose];
      if (!perm || !can(a, perm, null)) throw APIError.notFound("file not found");
      const f = await withTenant(await getOrm(), a, (em) =>
        em.findOne(FileRow, { id: req.fileId as never }),
      );
      if (!f || f.purpose !== req.purpose || f.ownerId !== req.ownerId)
        throw APIError.notFound("file not found");
      if (f.status !== "clean")
        throw APIError.failedPrecondition(
          f.status === "infected"
            ? `"${f.name}" failed the virus scan`
            : f.status === "unscannable"
              ? `"${f.name}" couldn't be checked for viruses`
              : `"${f.name}" is still being checked for viruses: try again in a minute`,
        );
      if (f.sizeBytes > HANDOFF_MAX_BYTES)
        throw APIError.failedPrecondition(`"${f.name}" is too large to send`);
      const bytes = await careFiles.download(f.objectKey);
      return { file: fileWire(f), contentBase64: Buffer.from(bytes).toString("base64") };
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
