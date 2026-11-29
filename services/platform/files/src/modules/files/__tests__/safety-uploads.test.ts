import { PLAN_STATUS_FIELD, READ_ONLY_REASON, storageAllowance } from "@academorix/domain";
import { fromPublicId, newPublicId, withTenant } from "@academorix/db";
import { beforeAll, describe, expect, it } from "vitest";
import { files, tenancy } from "~encore/clients";

import type { AuthData } from "../../../../../../lib/auth-data";
import { idem } from "../../../../../../lib/testing";
import {
  opsWorld,
  type OpsWorld,
} from "../../../../../../academy/scheduling/src/__tests__/test-world";
import { careFiles } from "../services/bucket";
import { SAFETY_STORAGE_MARGIN_BYTES } from "../actions/api";
import { FileRow } from "../../../database/entities/entities";
import { getOrm } from "../../../database/orm";

/*
 * Owner rule (November 2026): child safety is never metered and never locked by a plan or by
 * billing. A safety record's file (pickup photo, incident attachment, safeguarding evidence,
 * medical media: SAFETY_UPLOAD_PURPOSES) is uploaded even when the academy's storage allowance is
 * full, up to SAFETY_STORAGE_MARGIN_BYTES above it, and while the academy is read-only; every other
 * purpose behaves as before (the storage refusal, the read-only refusal). A signature file is an
 * ordinary upload. Tenant B can't complete tenant A's upload.
 */

let w: OpsWorld;
let B: OpsWorld;
const INT_MAX = 2_147_483_647;
beforeAll(async () => {
  w = await opsWorld("rofil");
  B = await opsWorld("rofilb");
  // Fill Starter's storage allowance (from the price book, never a typed number) to exactly
  // 100 % with kept (clean) files; a file's size is a 32-bit column, hence the chunks.
  await tenancy.setAcademyPlan({ plan: "starter", status: "active" }, { authData: w.owner });
  const allowance = storageAllowance("starter");
  if (allowance === null) throw new Error("Starter should have a storage allowance");
  const full = Math.floor(allowance / INT_MAX);
  const rest = allowance - full * INT_MAX;
  await keep([...Array<number>(full).fill(INT_MAX), ...(rest > 0 ? [rest] : [])]);
});

/** Kept (clean) files of these sizes in w's academy: storage used without real bytes. */
async function keep(sizes: number[]) {
  await withTenant(await getOrm(), w.owner, async (em) => {
    for (const sizeBytes of sizes) {
      const id = newPublicId("file");
      em.create(FileRow, {
        id: id as never,
        tenantId: w.tenantId as never,
        purpose: "document",
        ownerId: null,
        name: "archive.pdf",
        mime: "application/pdf",
        sizeBytes,
        sha256: null,
        durationSeconds: null,
        objectKey: `${fromPublicId("tenant", w.tenantId)}/${fromPublicId("file", id)}`,
        status: "clean",
        uploadedBy: w.owner.userID as never,
        requestKey: idem(),
        readers: [],
        variants: [],
        createdAt: new Date(),
        uploadedAt: new Date(),
        scannedAt: new Date(),
      });
    }
    await em.flush();
  });
}

const ro = (a: AuthData) => ({ ...a, tenantReadOnly: true });
const fields = (e: unknown) =>
  (e as { details?: { fields?: { field: string; message: string }[] } }).details?.fields ?? [];
const refusal = (p: Promise<unknown>) =>
  p.then(
    () => null,
    (x: unknown) => x,
  );

/** request → PUT the bytes → complete, as `who`. */
async function upload(who: AuthData, purpose: string) {
  const bytes = Buffer.from("12345");
  const r = await files.requestUpload(
    { idempotencyKey: idem(), purpose, name: "photo.png", mime: "image/png", sizeBytes: 5 },
    { authData: who },
  );
  await careFiles.upload(
    `${fromPublicId("tenant", w.tenantId)}/${fromPublicId("file", r.file.id)}`,
    bytes,
    { contentType: "image/png" },
  );
  return files.completeUpload({ idempotencyKey: idem(), fileId: r.file.id }, { authData: who });
}

describe("a full storage allowance never refuses a safety record", () => {
  it("an ordinary upload is refused as before", async () => {
    const e = await refusal(
      files.requestUpload(
        {
          idempotencyKey: idem(),
          purpose: "document",
          name: "passport.pdf",
          mime: "application/pdf",
          sizeBytes: 5,
        },
        { authData: w.guardian },
      ),
    );
    expect(e).toMatchObject({ code: "failed_precondition" });
    expect(fields(e)).toEqual([
      { field: "plan_limit", message: "storage" },
      { field: "code", message: "plan_storage_limit_reached" },
    ]);
  });

  it("a pickup photo, an incident attachment, evidence and medical media still go in", async () => {
    for (const [who, purpose] of [
      [w.guardian, "pickup_photo"],
      [w.headCoach, "incident_attachment"],
      [w.headCoach, "safeguarding_evidence"],
      [w.owner, "medical_media"],
    ] as const) {
      const done = await upload(who, purpose);
      expect(done, purpose).toMatchObject({ purpose, status: "scanning" });
    }
  });
});

describe("signature files are ordinary uploads", () => {
  it("a signature upload is refused at a full allowance like a document", async () => {
    const e = await refusal(
      files.requestUpload(
        {
          idempotencyKey: idem(),
          purpose: "signature",
          name: "s.png",
          mime: "image/png",
          sizeBytes: 5,
        },
        { authData: w.guardian },
      ),
    );
    expect(fields(e)).toContainEqual({ field: "plan_limit", message: "storage" });
  });
});

describe("a read-only academy uploads safety records only", () => {
  it("a pickup photo goes in; a document is refused with today's read-only error", async () => {
    const done = await upload(ro(w.guardian), "pickup_photo");
    expect(done.status).toBe("scanning");

    const e = await refusal(
      files.requestUpload(
        {
          idempotencyKey: idem(),
          purpose: "document",
          name: "passport.pdf",
          mime: "application/pdf",
          sizeBytes: 5,
        },
        { authData: ro(w.guardian) },
      ),
    );
    expect(e).toMatchObject({ code: "failed_precondition", message: READ_ONLY_REASON });
    expect(fields(e)).toEqual([
      { field: PLAN_STATUS_FIELD, message: "read_only" },
      { field: "code", message: "academy_read_only" },
    ]);
  });

  it("completing an ordinary upload (or a missing one) gets the read-only answer as before", async () => {
    // Requested by B before its academy turned read-only (B's storage is unlimited).
    const doc = await files.requestUpload(
      {
        idempotencyKey: idem(),
        purpose: "document",
        name: "passport.pdf",
        mime: "application/pdf",
        sizeBytes: 5,
      },
      { authData: B.guardian },
    );
    for (const fileId of [doc.file.id, newPublicId("file"), "not-an-id"]) {
      const e = await refusal(
        files.completeUpload({ idempotencyKey: idem(), fileId }, { authData: ro(B.guardian) }),
      );
      expect(e, fileId).toMatchObject({ code: "failed_precondition", message: READ_ONLY_REASON });
    }
  });

  it("tenant isolation: read-only tenant B can't complete tenant A's pending safety upload", async () => {
    const r = await files.requestUpload(
      {
        idempotencyKey: idem(),
        purpose: "pickup_photo",
        name: "photo.png",
        mime: "image/png",
        sizeBytes: 5,
      },
      { authData: w.guardian },
    );
    const e = await refusal(
      files.completeUpload(
        { idempotencyKey: idem(), fileId: r.file.id },
        { authData: ro(B.guardian) },
      ),
    );
    expect(e).toMatchObject({ code: "failed_precondition", message: READ_ONLY_REASON });
    const row = await withTenant(await getOrm(), w.owner, (em) =>
      em.findOneOrFail(FileRow, { id: r.file.id as never }),
    );
    expect(row.status).toBe("pending");
  });
});

describe("the safety margin is bounded", () => {
  it("past the allowance plus the margin, a safety record gets the normal storage error", async () => {
    // Fill the margin too (the earlier safety uploads were a few bytes).
    await keep([SAFETY_STORAGE_MARGIN_BYTES]);
    const e = await refusal(
      files.requestUpload(
        {
          idempotencyKey: idem(),
          purpose: "pickup_photo",
          name: "photo.png",
          mime: "image/png",
          sizeBytes: 5,
        },
        { authData: w.guardian },
      ),
    );
    expect(e).toMatchObject({ code: "failed_precondition" });
    expect(fields(e)).toEqual([
      { field: "plan_limit", message: "storage" },
      { field: "code", message: "plan_storage_limit_reached" },
    ]);
  });
});

describe("a suspended academy reads the status of safety records' files only (L2b)", () => {
  it("a pickup photo's status answers; a document's answers academy_suspended", async () => {
    const make = (purpose: string, mime: string) =>
      files.requestUpload(
        { idempotencyKey: idem(), purpose, name: "f", mime, sizeBytes: 5 },
        { authData: B.guardian },
      );
    const photo = await make("pickup_photo", "image/png");
    const doc = await make("document", "application/pdf");
    const suspended = { authData: { ...B.guardian, tenantStatus: "suspended" as const } };
    expect((await files.fileStatus({ fileId: photo.file.id }, suspended)).purpose).toBe(
      "pickup_photo",
    );
    const e = await refusal(files.fileStatus({ fileId: doc.file.id }, suspended));
    expect(e).toMatchObject({ code: "failed_precondition" });
    expect(fields(e)).toContainEqual({ field: "tenant_status", message: "academy_suspended" });
    // Active again, the document's status answers as before.
    expect(
      (await files.fileStatus({ fileId: doc.file.id }, { authData: B.guardian })).purpose,
    ).toBe("document");
  });
});
