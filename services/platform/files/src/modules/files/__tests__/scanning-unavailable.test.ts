import { fromPublicId, withGlobal, withTenant } from "@academorix/db";
import { errorCodeOf } from "@academorix/domain";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { files } from "~encore/clients";

import { idem } from "#lib/testing";
import {
  opsWorld,
  type OpsWorld,
} from "../../../../../../academorix/scheduling/src/__tests__/test-world";
import { careFiles } from "../../../infra/buckets";
import { FileRow } from "../../../database/entities/entities";
import { getOrm } from "../../../database/orm";
import {
  overrideScanProvider,
  refuseStuckScans,
  scanAvailable,
  scannerConfiguredFor,
  simulateNoScanner,
} from "../actions/scan.action";
import {
  GCP_REGION_BY_ENV_NAME,
  GCP_SCANNER_BY_ENV_NAME,
  isScannerUrl,
} from "../services/scan-gcp.service";
import { storeUpload } from "../actions/upload.action";

/*
 * ACA-2192: where no virus scanner is configured, an upload is refused before any upload URL is
 * issued (`files_scanning_unavailable`) and nothing is stored; with a scanner the flow is as
 * before. Files already stuck in `scanning` are never served, and the ops cleanup refuses them
 * (object removed, `unscannable`), never clean.
 */

const failure = async (p: Promise<unknown>) => {
  try {
    await p;
    return { code: "ok", errorCode: null as string | null };
  } catch (e) {
    const x = e as { code?: string; details?: unknown };
    return {
      code: x.code ?? String(e),
      errorCode: (errorCodeOf(x.details) ?? null) as string | null,
    };
  }
};

let w: OpsWorld;
beforeAll(async () => {
  w = await opsWorld("fsu");
});
afterEach(() => {
  simulateNoScanner(false);
  overrideScanProvider(null);
});

const pdf = Buffer.from("%PDF-1.4 scanning unavailable");

const request = (key = idem()) =>
  files.requestUpload(
    {
      idempotencyKey: key,
      purpose: "document",
      name: "passport.pdf",
      mime: "application/pdf",
      sizeBytes: pdf.length,
    },
    { authData: w.guardian },
  );

async function rowsFor(requestKey: string) {
  return withTenant(await getOrm(), w.guardian, (em) =>
    em.count(FileRow, { uploadedBy: w.guardian.userID as never, requestKey }),
  );
}

async function objectsUnderTenant(): Promise<number> {
  let n = 0;
  for await (const _ of careFiles.list({
    prefix: `${fromPublicId("tenant", w.guardian.tenantID!)}/`,
  }))
    n++;
  return n;
}

/**
 * A completed upload that never gets a verdict, as on an environment whose scanner is missing:
 * the provider throws (like `GCP_NOT_CONFIGURED`), so the file stays `scanning` and queued.
 */
async function stuckUpload() {
  overrideScanProvider({
    name: "fake",
    scan: async () => {
      throw new Error("virus scan not configured (test)");
    },
  });
  const r = await request();
  const token = new URL(r.uploadUrl!).searchParams.get("t")!;
  expect((await storeUpload(token, "application/pdf", pdf)).status).toBe(200);
  const done = await files.completeUpload(
    { idempotencyKey: idem(), fileId: r.file.id },
    { authData: w.guardian },
  );
  expect(done.status).toBe("scanning");
  const row = await withTenant(await getOrm(), w.guardian, (em) =>
    em.findOneOrFail(FileRow, { id: r.file.id as never }),
  );
  return { fileId: r.file.id, objectKey: row.objectKey };
}

const queued = async (objectKey: string) =>
  (
    await withGlobal(await getOrm(), (em) =>
      em.execute<{ n: number }[]>(
        "SELECT count(*)::int AS n FROM scan_queue WHERE object_key = ?",
        [objectKey],
      ),
    )
  )[0]!.n;

describe("uploads without a scanner (ACA-2192)", () => {
  it("is refused before any upload URL: files_scanning_unavailable, no row, no object", async () => {
    const before = await objectsUnderTenant();
    simulateNoScanner(true);
    expect(scanAvailable()).toBe(false);
    const key = idem();
    const out = await failure(request(key));
    expect(out).toEqual({ code: "failed_precondition", errorCode: "files_scanning_unavailable" });
    expect(await rowsFor(key)).toBe(0);
    expect(await objectsUnderTenant()).toBe(before);
  });

  it("with a scanner configured, the flow is unchanged: a pending row and an upload URL", async () => {
    expect(scanAvailable()).toBe(true);
    const key = idem();
    const r = await request(key);
    expect(r.file.status).toBe("pending");
    expect(r.uploadUrl).toMatch(/\/file-uploads\?t=[A-Za-z0-9_-]{43}$/);
    expect(await rowsFor(key)).toBe(1);
  });

  it("a link issued before the scanner went away stores nothing, and completing is refused", async () => {
    const r = await request();
    const token = new URL(r.uploadUrl!).searchParams.get("t")!;
    const row = await withTenant(await getOrm(), w.guardian, (em) =>
      em.findOneOrFail(FileRow, { id: r.file.id as never }),
    );
    simulateNoScanner(true);
    const put = await storeUpload(token, "application/pdf", pdf);
    expect(put).toMatchObject({ status: 503, code: "files_scanning_unavailable" });
    expect(await careFiles.exists(row.objectKey)).toBe(false);
    // Bytes that got there anyway (a PUT just before) are removed on complete, never scanned.
    await careFiles.upload(row.objectKey, pdf, { contentType: "application/pdf" });
    const out = await failure(
      files.completeUpload({ idempotencyKey: idem(), fileId: r.file.id }, { authData: w.guardian }),
    );
    expect(out.errorCode).toBe("files_scanning_unavailable");
    expect(await careFiles.exists(row.objectKey)).toBe(false);
    expect(await queued(row.objectKey)).toBe(0);
    // ACA-2224: the pending row goes too, so it no longer counts against the academy's storage.
    const left = await withTenant(await getOrm(), w.guardian, (em) =>
      em.count(FileRow, { id: r.file.id as never }),
    );
    expect(left).toBe(0);
  });

  it("knows which deployed environments have a scanner (fail-closed on unknown names)", () => {
    // Google Cloud: only once the owner's scan URL replaces the placeholder (scan-gcp.ts).
    for (const name of ["production-gcp", "staging-gcp"]) {
      const entry = GCP_SCANNER_BY_ENV_NAME[name] ?? null;
      const real =
        entry !== null && isScannerUrl(entry.url) && entry.region === GCP_REGION_BY_ENV_NAME[name];
      expect(scannerConfiguredFor(name, "gcp")).toBe(real);
    }
    expect(scannerConfiguredFor("some-new-env", "gcp")).toBe(false);
    // AWS environments need the scan-staging bucket and both secrets (none under encore test).
    expect(scannerConfiguredFor("prod", "aws")).toBe(false);
    expect(scannerConfiguredFor("unknown", "aws")).toBe(false);
  });
});

describe("files stuck in scanning (ACA-2192)", () => {
  it("are never served; the cleanup lists them, then refuses them (unscannable, object gone), never clean", async () => {
    const { fileId, objectKey } = await stuckUpload();
    const download = () => failure(files.downloadUrl({ fileId }, { authData: w.guardian }));
    expect((await download()).code).toBe("failed_precondition");

    // While a scanner is configured the cleanup lists but refuses nothing (the sweeper decides).
    const withScanner = await refuseStuckScans({ dryRun: false, tenantId: w.guardian.tenantID! });
    expect(withScanner.scannerConfigured).toBe(true);
    expect(withScanner.refused).toBe(0);
    expect(withScanner.files.map((f) => f.fileId)).toContain(fileId);

    simulateNoScanner(true);
    const listed = await refuseStuckScans({ tenantId: w.guardian.tenantID! });
    expect(listed.refused).toBe(0);
    expect(listed.files).toContainEqual(
      expect.objectContaining({ fileId, purpose: "document", tenantId: w.guardian.tenantID }),
    );
    let row = await withTenant(await getOrm(), w.guardian, (em) =>
      em.findOneOrFail(FileRow, { id: fileId as never }),
    );
    expect(row.status).toBe("scanning");
    expect(await careFiles.exists(objectKey)).toBe(true);

    const done = await refuseStuckScans({ dryRun: false, tenantId: w.guardian.tenantID! });
    expect(done.refused).toBeGreaterThanOrEqual(1);
    row = await withTenant(await getOrm(), w.guardian, (em) =>
      em.findOneOrFail(FileRow, { id: fileId as never }),
    );
    expect(row.status).toBe("unscannable");
    expect(await careFiles.exists(objectKey)).toBe(false);
    expect(await queued(objectKey)).toBe(0);
    expect((await download()).code).toBe("failed_precondition");

    // Nothing left: a second run lists none of this academy's files.
    const again = await refuseStuckScans({ dryRun: false, tenantId: w.guardian.tenantID! });
    expect(again.files.map((f) => f.fileId)).not.toContain(fileId);
  });

  it("queue rows whose file is gone or decided never hold the cleanup at its first page (ACA-2224)", async () => {
    const { fileId } = await stuckUpload();
    const tenant = fromPublicId("tenant", w.guardian.tenantID!);
    const prefix = `${tenant}/gone-${Date.now()}-`;
    // More rows than one batch, all older than the stuck file and none of them waiting a verdict.
    await withGlobal(await getOrm(), (em) =>
      em.execute(
        `INSERT INTO scan_queue (object_key, tenant_id, file_id, queued_at)
         SELECT ? || g::text, ?::uuid, gen_random_uuid(), now() - interval '1 day'
           FROM generate_series(1, 250) g`,
        [prefix, tenant],
      ),
    );
    try {
      simulateNoScanner(true);
      const seen: string[] = [];
      let after: string | undefined;
      let lastNext: string | null | undefined;
      for (let call = 0; call < 5; call++) {
        const page = await refuseStuckScans({ tenantId: w.guardian.tenantID!, after });
        seen.push(...page.files.map((f) => f.fileId));
        if (!page.more) {
          lastNext = page.next;
          break;
        }
        after = page.next!;
      }
      // the last page, when the loop reached it, has no next page
      expect(lastNext ?? null).toBeNull();
      expect(seen).toContain(fileId);
    } finally {
      await withGlobal(await getOrm(), (em) =>
        em.execute("DELETE FROM scan_queue WHERE object_key LIKE ?", [`${prefix}%`]),
      );
    }
  });

  it("refuses a cursor it didn't give", async () => {
    await expect(refuseStuckScans({ after: "not-a-cursor" })).rejects.toThrow(/cursor/);
  });
});
