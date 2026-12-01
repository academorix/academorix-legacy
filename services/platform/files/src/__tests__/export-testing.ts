import { withTenant } from "@academorix/db";

import type { AuthData } from "#lib/auth-data";
import { careFiles } from "../modules/files/services/bucket.service";
import { FileRow } from "../database/entities/entities";
import { EXPORT_PURPOSE } from "../modules/files/actions/exports.action";
import { getOrm } from "../database/orm";
import { onFileUploaded } from "../modules/files/actions/scan.action";

/*
 * Test helper for queued exports (row 20.14). `encore test` doesn't deliver Pub/Sub, so a queued
 * export neither runs on its worker nor gets its file scanned on its own. `run` is the owning
 * service's job endpoint, called as the member who started the export:
 *
 *   const q = await finance.exportLedgerJournal({ from, to }, { authData });
 *   const file = await runExportJob(authData, q.jobId, () =>
 *     finance.runFinanceJob({ jobId: q.jobId }, { authData }),
 *   );
 *
 * While the job runs this scans its export file as soon as it is stored (the job waits for the
 * verdict), then answers the file the job made, or null when it made none (the job failed).
 */

export interface ExportedFile {
  fileId: string;
  filename: string;
  contentType: string;
  content: string;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export async function runExportJob(
  actor: AuthData,
  jobId: string,
  run: () => Promise<unknown>,
): Promise<ExportedFile | null> {
  const tenantID = actor.tenantID;
  if (!tenantID) throw new Error("runExportJob needs a caller inside an academy");
  const a = { ...actor, tenantID };
  const state = { finished: false };
  const running = run().finally(() => {
    state.finished = true;
  });
  const orm = await getOrm();
  const find = () =>
    withTenant(orm, a, (em) => em.findOne(FileRow, { ownerId: jobId, purpose: EXPORT_PURPOSE }));
  let file = await find();
  while (!file && !state.finished) {
    await sleep(50);
    file = await find();
  }
  if (file)
    await onFileUploaded({
      version: 1,
      dedupeKey: file.id as string,
      tenantId: a.tenantID,
      fileId: file.id as string,
      purpose: EXPORT_PURPOSE,
      ownerId: jobId,
      mime: file.mime,
      sizeBytes: file.sizeBytes,
      occurredAt: new Date().toISOString(),
    });
  await running;
  if (!file) return null;
  const bytes = await careFiles.download(file.objectKey);
  return {
    fileId: file.id as string,
    filename: file.name,
    contentType: file.mime,
    content: Buffer.from(bytes).toString("utf8"),
  };
}
