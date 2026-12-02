/**
 * @file care-upload-flag.test.ts
 * @description Purpose: the platform flag `files.careFiles.requireScanner` end to end in the files
 * service (ACA-3142): ON refuses the upload link, the bytes and the completion with
 * `files_scanning_unavailable`, and nothing is stored (no row, no object, nothing queued); OFF leaves
 * the flow as it was; a flag read that fails is open here (`encore test` is not a self-hosted
 * environment; the self-host refusal is pinned in care-upload-gate.test.ts).
 * Boundary: Encore test (database + bucket); the flag read is replaced through
 * `overrideCareFlagRead`, never the real config store.
 * Runtime: encore test (services).
 * Governing contract: Linear ACA-3142; actions/scan.action.ts (`careUploadGate`).
 */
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
import { careUploadGate, overrideCareFlagRead } from "../actions/scan.action";
import { storeUpload } from "../actions/upload.action";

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
  w = await opsWorld("fcf");
});
afterEach(() => {
  overrideCareFlagRead(null);
});

const flagOn = () => overrideCareFlagRead(async () => ({ ok: true, on: true, source: "store" }));
const flagOff = () => overrideCareFlagRead(async () => ({ ok: true, on: false, source: "store" }));
const flagUnreadable = () => overrideCareFlagRead(async () => ({ ok: false }));

const pdf = Buffer.from("%PDF-1.4 care files flag");

const request = (key = idem()) =>
  files.requestUpload(
    {
      idempotencyKey: key,
      purpose: "document",
      name: "consent.pdf",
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

const queued = async (objectKey: string) =>
  (
    await withGlobal(await getOrm(), (em) =>
      em.execute<{ n: number }[]>(
        "SELECT count(*)::int AS n FROM scan_queue WHERE object_key = ?",
        [objectKey],
      ),
    )
  )[0]!.n;

describe("files.careFiles.requireScanner (ACA-3142)", () => {
  it("ON: the upload link is refused, nothing stored (no row, no object)", async () => {
    flagOn();
    const before = await objectsUnderTenant();
    const key = idem();
    expect(await failure(request(key))).toEqual({
      code: "failed_precondition",
      errorCode: "files_scanning_unavailable",
    });
    expect(await rowsFor(key)).toBe(0);
    expect(await objectsUnderTenant()).toBe(before);
    expect(await careUploadGate()).toEqual({ open: false, reason: "refused_by_flag" });
    expect((await files.uploadsAvailable()).available).toBe(false);
  });

  it("ON after a link was issued: the bytes are refused and completing removes the pending row", async () => {
    flagOff();
    const r = await request();
    const token = new URL(r.uploadUrl!).searchParams.get("t")!;
    const row = await withTenant(await getOrm(), w.guardian, (em) =>
      em.findOneOrFail(FileRow, { id: r.file.id as never }),
    );
    flagOn();
    expect(await storeUpload(token, "application/pdf", pdf)).toMatchObject({
      status: 503,
      code: "files_scanning_unavailable",
    });
    expect(await careFiles.exists(row.objectKey)).toBe(false);
    // Bytes that got there anyway (a PUT just before the flag went on) are removed on complete.
    await careFiles.upload(row.objectKey, pdf, { contentType: "application/pdf" });
    const out = await failure(
      files.completeUpload({ idempotencyKey: idem(), fileId: r.file.id }, { authData: w.guardian }),
    );
    expect(out.errorCode).toBe("files_scanning_unavailable");
    expect(await careFiles.exists(row.objectKey)).toBe(false);
    expect(await queued(row.objectKey)).toBe(0);
    const left = await withTenant(await getOrm(), w.guardian, (em) =>
      em.count(FileRow, { id: r.file.id as never }),
    );
    expect(left).toBe(0);
  });

  it("OFF: unchanged, a pending row and an upload URL, the bytes stored", async () => {
    flagOff();
    const key = idem();
    const r = await request(key);
    expect(r.file.status).toBe("pending");
    expect(r.uploadUrl).toMatch(/\/file-uploads\?t=[A-Za-z0-9_-]{43}$/);
    expect(await rowsFor(key)).toBe(1);
    const token = new URL(r.uploadUrl!).searchParams.get("t")!;
    expect((await storeUpload(token, "application/pdf", pdf)).status).toBe(200);
    expect((await files.uploadsAvailable()).available).toBe(true);
  });

  it("an unreadable flag is open off self-host (Encore Cloud keeps its scanner gate)", async () => {
    flagUnreadable();
    expect(await careUploadGate()).toEqual({ open: true, reason: null });
    const key = idem();
    const r = await request(key);
    expect(r.file.status).toBe("pending");
  });
});
