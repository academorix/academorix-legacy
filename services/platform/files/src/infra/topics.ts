import { Topic } from "encore.dev/pubsub";

/**
 * `files.file-uploaded` v1 — an object landed in the bucket and needs scanning. The files
 * service's own scanner subscribes (`scan.ts`: the local scanner answers at once; with GuardDuty
 * the verdict arrives later, read from the scan-staging copy by the sweeper); an owner service may subscribe to
 * learn when an attachment is usable.
 */
export interface FileUploadedV1 {
  version: 1;
  dedupeKey: string;
  tenantId: string;
  fileId: string;
  purpose: string;
  ownerId: string | null;
  mime: string;
  sizeBytes: number;
  occurredAt: string;
}

export const fileUploaded = new Topic<FileUploadedV1>("file-uploaded", {
  deliveryGuarantee: "at-least-once",
});

/**
 * `files.file-quarantined` v1 — the scanner found malware in an upload (`infected`) or could not
 * scan it (`unscannable`, e.g. a password-protected PDF). The object is already removed and the
 * file is never downloadable. Notifications tells each recipient (the uploader and the academy's
 * `audit.view` holders, resolved here at publish time). Ids only — never the file name.
 *
 * `reason: "no_scanner"` (ACA-2222): files stuck in `scanning` where no scanner is configured,
 * refused by `scan-refuse-stuck`. One event per affected record (the files of one record share
 * it; `fileId` is the first of them), so each recipient gets one in-app notice per record.
 */
export interface FileQuarantinedV1 {
  version: 1;
  dedupeKey: string;
  tenantId: string;
  fileId: string;
  purpose: string;
  verdict: "infected" | "unscannable";
  /** Why it was refused when it wasn't the scanner's own verdict; absent for a scan verdict. */
  reason?: "no_scanner";
  uploadedBy: string;
  recipientUserIds: string[];
  occurredAt: string;
}

export const fileQuarantined = new Topic<FileQuarantinedV1>("file-quarantined", {
  deliveryGuarantee: "at-least-once",
});

/**
 * `files.file-derive` v1 — a `clean` image whose purpose gets derived variants (`derive.ts`).
 * Published by the scan verdict's side effects; only this service's `files-derive` subscription
 * reads it. Ids only.
 * @internal-job
 */
export interface FileDeriveV1 {
  version: 1;
  dedupeKey: string;
  tenantId: string;
  fileId: string;
}

export const fileDerive = new Topic<FileDeriveV1>("file-derive", {
  deliveryGuarantee: "at-least-once",
});

/**
 * `files.brand-logo-ready` v1: an academy logo attached to its academy passed the virus scan, so
 * its public brand-assets address may now be handed out (ACA-1081). Tenancy stores that address
 * for emails and the signed-out screens; until this event it stays null. Ids only.
 */
export interface BrandLogoReadyV1 {
  version: 1;
  dedupeKey: string;
  tenantId: string;
  fileId: string;
}

export const brandLogoReady = new Topic<BrandLogoReadyV1>("brand-logo-ready", {
  deliveryGuarantee: "at-least-once",
});
