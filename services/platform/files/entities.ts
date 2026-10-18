import { publicIdPk, publicIdRef, tenantColumns, tenantFilters } from "@academorix/db";
import { defineEntity, p, type InferEntity } from "@mikro-orm/core";

const ts = () => p.datetime().columnType("timestamptz");

export const FileRow = defineEntity({
  name: "FileRow",
  tableName: "files",
  filters: tenantFilters(),
  properties: {
    id: publicIdPk("file"),
    ...tenantColumns(),
    purpose: p.text(),
    ownerId: p.text().nullable(),
    name: p.text(),
    mime: p.text(),
    sizeBytes: p.integer(),
    sha256: p.text().nullable(),
    objectKey: p.text(),
    status: p.text(),
    uploadedBy: publicIdRef("user"),
    readers: p.array().columnType("text[]").defaultRaw("'{}'"),
    /** Derived image sizes written under `<objectKey>/v/<size>` (`derive.ts`). */
    variants: p.array().columnType("text[]").defaultRaw("'{}'"),
    createdAt: ts(),
    uploadedAt: ts().nullable(),
    scannedAt: ts().nullable(),
  },
});

export const ENTITIES = [FileRow];
export type FileEntity = InferEntity<typeof FileRow>;
