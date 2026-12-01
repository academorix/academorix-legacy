import type { DocumentExtractionProvider, ExtractedField } from "@academorix/domain";
import { fromPublicId, withTenant } from "@academorix/db";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { config, files, ocr, tenancy } from "~encore/clients";

import type { AuthData } from "#lib/auth-data";
import { authAs, grant, idem, testSlug } from "#lib/testing";
import { careFiles } from "../../../../../platform/files/src/modules/files/services/bucket.service";
import { onFileUploaded } from "../../../../../platform/files/src/modules/files/actions/scan.action";
import { OcrFieldRow, OcrJobRow } from "../database/entities/entities";
import { ocrJobQueued } from "../modules/ocr/events/ocr-events.event";
import { runExtraction } from "../modules/ocr/listeners/extract-job.listener";
import { getOrm } from "../database/orm";
import {
  chooseOcrProvider,
  OCR_NOT_AVAILABLE,
  textractAllowed,
} from "../modules/ocr/services/ocr-providers.service";
import { runOcrSweep } from "../modules/ocr/actions/ocr-sweep.action";

/*
 * OCR (row 12.13, ADR 0024): submit only my own clean upload, extraction parks fields for review,
 * identity kinds confirm only with every flag resolved, the owner reads confirmed values once.
 * Isolation: another academy and another member of the same academy get not_found; RLS bounds
 * a direct query to the tenant.
 */

const field = (key: string, value: string, confidence = 0.95): ExtractedField => ({
  key,
  value,
  confidence,
  source: "engine",
});

/** A deterministic engine: a passport read with one doubtful document number. */
const fake: DocumentExtractionProvider = {
  key: "fake",
  supports: () => true,
  extract: async () => ({
    fields: [
      field("surname", "ERIKSSON"),
      field("given_names", "ANNA MARIA"),
      field("document_number", "L898902C3", 0.5),
      field("nationality", "UTO"),
      field("birth_date", "1974-08-12"),
      field("sex", "F"),
      field("expiry_date", "2032-04-15"),
      field("issuing_country", "UTO"),
    ],
  }),
};

async function academy(prefix: string): Promise<{ a: AuthData; other: AuthData }> {
  const t = await tenancy.provisionTenant({
    accountId: null,
    accountName: `${prefix} group`,
    slug: testSlug(prefix),
    name: `${prefix} academy`,
    businessType: "academy",
    brandColor: "#123456",
    reportingCurrency: "AED",
    sports: [],
    flags: {},
    scopeConfig: { enabled: ["academy", "team"] },
  });
  const member = () => authAs({ tenantID: t.tenantId, grants: [grant("admin", t.rootPath)] });
  return { a: member(), other: member() };
}

/** Upload, store and scan a file as `who` (the local scanner marks it clean). */
async function cleanFile(who: AuthData): Promise<string> {
  const up = await files.requestUpload(
    {
      idempotencyKey: idem(),
      purpose: "document",
      name: "passport.jpg",
      mime: "image/jpeg",
      sizeBytes: 5,
    },
    { authData: who },
  );
  const key = `${fromPublicId("tenant", who.tenantID!)}/${fromPublicId("file", up.file.id)}`;
  await careFiles.upload(key, Buffer.from("12345"), { contentType: "image/jpeg" });
  await files.completeUpload({ idempotencyKey: idem(), fileId: up.file.id }, { authData: who });
  await onFileUploaded({
    version: 1,
    dedupeKey: idem(),
    tenantId: who.tenantID!,
    fileId: up.file.id,
    purpose: "document",
    ownerId: null,
    mime: "image/jpeg",
    sizeBytes: 5,
    occurredAt: new Date().toISOString(),
  });
  return up.file.id;
}

const submit = (who: AuthData, fileId: string, kind = "passport") =>
  ocr.submitJob({ idempotencyKey: idem(), fileId, kind }, { authData: who });

const queued = (who: AuthData, jobId: string) => ({
  version: 1 as const,
  tenantId: who.tenantID!,
  jobId,
  occurredAt: new Date().toISOString(),
});

/** The platform flag `documents.ocr.textract` (off everywhere): a global override for the suite. */
const operator = { ...authAs({ tenantID: null, operator: true }), secondFactor: "totp" as const };
const textractFlag = (value: boolean | null) =>
  config.setFlagOverride(
    {
      idempotencyKey: idem(),
      layer: "global",
      key: "documents.ocr.textract",
      value,
      reason: "ocr test",
    },
    { authData: operator },
  );

describe("ocr", () => {
  let A: AuthData;
  let A2: AuthData;
  let B: AuthData;
  let fileA: string;

  beforeAll(async () => {
    // The live ocr-extract subscriber (no engine configured) would race each test's own
    // runExtraction call and fail the job not_configured first; the tests drive extraction.
    vi.spyOn(ocrJobQueued, "publish").mockResolvedValue("msg");
    ({ a: A, other: A2 } = await academy("ocra"));
    ({ a: B } = await academy("ocrb"));
    fileA = await cleanFile(A);
    await textractFlag(true);
  });

  afterAll(async () => {
    await textractFlag(null);
  });

  it("submit: unknown kind is invalid; someone else's file is not_found", async () => {
    await expect(submit(A, fileA, "tax_return")).rejects.toMatchObject({
      code: "invalid_argument",
    });
    await expect(submit(A2, fileA)).rejects.toMatchObject({ code: "not_found" });
    await expect(submit(B, fileA)).rejects.toMatchObject({ code: "not_found" });
  });

  it("the same Idempotency-Key replays the same job", async () => {
    const key = idem();
    const one = await ocr.submitJob(
      { idempotencyKey: key, fileId: fileA, kind: "passport" },
      { authData: A },
    );
    const two = await ocr.submitJob(
      { idempotencyKey: key, fileId: fileA, kind: "passport" },
      { authData: A },
    );
    expect(two.id).toBe(one.id);
    expect(one.status).toBe("queued");
  });

  it("no engine configured: the job fails not_configured", async () => {
    const j = await submit(A, fileA);
    await runExtraction(queued(A, j.id), null);
    const after = await ocr.getJob({ id: j.id }, { authData: A });
    expect(after).toMatchObject({ status: "failed", failureReason: "not_configured" });
  });

  it("review: a doubtful identity field blocks confirm until the submitter corrects it", async () => {
    const j = await submit(A, fileA);
    await runExtraction(queued(A, j.id), fake);
    await runExtraction(queued(A, j.id), fake); // a redelivery changes nothing
    const read = await ocr.getJob({ id: j.id }, { authData: A });
    expect(read.status).toBe("needs_review");
    expect(read.fields).toHaveLength(8);
    expect(read.attention).toEqual([{ key: "document_number", issue: "low_confidence" }]);
    expect(read.canConfirm).toBe(false);
    await expect(
      ocr.confirmJob({ idempotencyKey: idem(), id: j.id }, { authData: A }),
    ).rejects.toMatchObject({ code: "failed_precondition" });

    await expect(
      ocr.editField(
        { idempotencyKey: idem(), id: j.id, key: "favourite_colour", value: "x" },
        { authData: A },
      ),
    ).rejects.toMatchObject({ code: "invalid_argument" });
    const edited = await ocr.editField(
      { idempotencyKey: idem(), id: j.id, key: "document_number", value: "L898902C3" },
      { authData: A },
    );
    const doc = edited.fields.find((f) => f.key === "document_number")!;
    expect(doc).toMatchObject({ source: "user", confidence: 1, issue: null, band: "high" });
    expect(edited.canConfirm).toBe(true);

    // The owner can't read a draft.
    await expect(ocr.confirmedFields({ jobId: j.id }, { authData: A })).rejects.toMatchObject({
      code: "failed_precondition",
    });
    const done = await ocr.confirmJob({ idempotencyKey: idem(), id: j.id }, { authData: A });
    expect(done.status).toBe("confirmed");
    // A second confirm is a no-op; a discard after confirm is refused.
    expect(
      (await ocr.confirmJob({ idempotencyKey: idem(), id: j.id }, { authData: A })).status,
    ).toBe("confirmed");
    await expect(
      ocr.discardJob({ idempotencyKey: idem(), id: j.id }, { authData: A }),
    ).rejects.toMatchObject({ code: "failed_precondition" });

    const owner = await ocr.confirmedFields({ jobId: j.id }, { authData: A2 });
    expect(owner.kind).toBe("passport");
    expect(owner.fields.find((f) => f.key === "document_number")?.value).toBe("L898902C3");
  });

  it("discard deletes the extracted values", async () => {
    const j = await submit(A, fileA);
    await runExtraction(queued(A, j.id), fake);
    const out = await ocr.discardJob({ idempotencyKey: idem(), id: j.id }, { authData: A });
    expect(out).toMatchObject({ status: "discarded", fields: [] });
    const left = await withTenant(await getOrm(), A, (em) =>
      em.count(OcrFieldRow, { jobId: j.id as never }),
    );
    expect(left).toBe(0);
  });

  it("isolation: another member or academy gets not_found; RLS bounds direct reads", async () => {
    const j = await submit(A, fileA);
    for (const who of [A2, B])
      await expect(ocr.getJob({ id: j.id }, { authData: who })).rejects.toMatchObject({
        code: "not_found",
      });
    await expect(
      ocr.discardJob({ idempotencyKey: idem(), id: j.id }, { authData: B }),
    ).rejects.toMatchObject({ code: "not_found" });
    await expect(ocr.confirmedFields({ jobId: j.id }, { authData: B })).rejects.toMatchObject({
      code: "not_found",
    });
    const orm = await getOrm();
    expect(await withTenant(orm, A, (em) => em.count(OcrJobRow, {}))).toBeGreaterThan(0);
    expect(await withTenant(orm, B, (em) => em.count(OcrJobRow, {}))).toBe(0);
  });

  it("retry re-queues a failed read; a second retry is a no-op; a live job can't be retried", async () => {
    // The test drives extraction itself; the live ocr-extract subscription would race it for the claim.
    const publish = vi.spyOn(ocrJobQueued, "publish").mockResolvedValue("msg");
    try {
      const j = await submit(A, fileA);
      await expect(
        ocr.retryJob({ idempotencyKey: idem(), id: j.id }, { authData: B }),
      ).rejects.toMatchObject({ code: "not_found" });
      await runExtraction(queued(A, j.id), null);
      const again = await ocr.retryJob({ idempotencyKey: idem(), id: j.id }, { authData: A });
      expect(again).toMatchObject({ status: "queued", failureReason: null });
      expect(
        (await ocr.retryJob({ idempotencyKey: idem(), id: j.id }, { authData: A })).status,
      ).toBe("queued");
      await runExtraction(queued(A, j.id), fake);
      await expect(
        ocr.retryJob({ idempotencyKey: idem(), id: j.id }, { authData: A }),
      ).rejects.toMatchObject({ code: "failed_precondition" });
    } finally {
      // Keep the suite-wide mock (beforeAll): restoring it would let the real subscription
      // run later tests' jobs without a provider and fail them.
      publish.mockClear();
    }
  });

  it("sweep: expires a review past its window, then purges its values after retention", async () => {
    const j = await submit(A, fileA);
    await runExtraction(queued(A, j.id), fake);
    const due = (await ocr.getJob({ id: j.id }, { authData: A })).reviewDueAt!;
    const later = new Date(new Date(due).getTime() + 60_000);
    const count = async () =>
      withTenant(await getOrm(), A, (em) => em.count(OcrFieldRow, { jobId: j.id as never }));

    expect((await runOcrSweep(later)).expired).toBeGreaterThanOrEqual(1);
    expect((await ocr.getJob({ id: j.id }, { authData: A })).status).toBe("expired");
    expect(await count()).toBe(8); // kept until the retention clock runs out

    await runOcrSweep(new Date(later.getTime() + 29 * 86_400_000));
    expect(await count()).toBe(8);
    await runOcrSweep(new Date(later.getTime() + 31 * 86_400_000));
    expect(await count()).toBe(0);
    // The job row stays (ids and codes only).
    expect((await ocr.getJob({ id: j.id }, { authData: A })).status).toBe("expired");
  });
});

describe("the document-reading gate (documents.ocr.textract, off by default)", () => {
  it("with the flag off, submit is refused before anything is stored or read", async () => {
    const { a } = await academy("ocrgate");
    const file = await cleanFile(a);
    await textractFlag(null);
    await expect(submit(a, file)).rejects.toMatchObject({
      code: "failed_precondition",
      message: OCR_NOT_AVAILABLE,
    });
  });

  it("no provider is built when the flag is off, even with both secrets set", () => {
    const keys = {
      accessKeyId: "sentinel-ocr-key-0a1b-never-printed",
      secretAccessKey: "sentinel-ocr-secret-0c2d-never-printed",
    };
    expect(chooseOcrProvider({ allowed: false, ...keys })).toBeNull();
    expect(chooseOcrProvider({ allowed: true, ...keys })).not.toBeNull();
    expect(
      chooseOcrProvider({
        allowed: true,
        accessKeyId: undefined,
        secretAccessKey: keys.secretAccessKey,
      }),
    ).toBeNull();
  });

  it("the gate is read as the platform, with no caller (the ocr-extract subscription has none)", async () => {
    await textractFlag(true);
    try {
      // No authData: a caller-scoped read would be refused (unauthenticated) and answer false.
      expect(await textractAllowed()).toBe(true);
    } finally {
      await textractFlag(null);
    }
    expect(await textractAllowed()).toBe(false);
  });
});
