import { Topic } from "encore.dev/pubsub";

/**
 * `files.file-uploaded` v1 — an object landed in the bucket and needs scanning. The files
 * service's own scanner subscribes (a placeholder that marks the file clean until a scanning
 * provider is chosen); an owner service may subscribe to learn when an attachment is usable.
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
