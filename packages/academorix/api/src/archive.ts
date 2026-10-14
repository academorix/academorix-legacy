/*
 * Archive — the console's only "delete". Nothing is hard-deleted: a record is archived,
 * stays readable (history, invoices, attendance keep pointing at it) and drops out of
 * pickers and default lists. One endpoint for every archivable resource, one record or many;
 * each record succeeds or fails on its own (like the athlete bulk bar).
 */

/** Resources the console can archive. */
export const ARCHIVABLE_RESOURCES = [
  "athletes",
  "teams",
  "branches",
  "seasons",
  "business-entities",
] as const;
export type ArchivableResource = (typeof ARCHIVABLE_RESOURCES)[number];

/** Where the domain needs a reason on record (an athlete leaving is safeguarding-relevant). */
export const ARCHIVE_REASON_REQUIRED: ReadonlySet<ArchivableResource> = new Set(["athletes"]);

export const isArchivable = (resource: string): resource is ArchivableResource =>
  (ARCHIVABLE_RESOURCES as readonly string[]).includes(resource);

export interface ArchiveInput {
  idempotencyKey: string;
  resource: ArchivableResource;
  ids: readonly string[];
  /** Required for resources in {@link ARCHIVE_REASON_REQUIRED}. */
  reason?: string;
}

export interface ArchiveResult {
  archived: readonly string[];
  failed: readonly { id: string; reason: string }[];
}

export interface ArchiveApi {
  /** `POST /archive/:resource` — archives each id; already-archived ids succeed (no-op). */
  archiveRecords(input: ArchiveInput): Promise<ArchiveResult>;
}
