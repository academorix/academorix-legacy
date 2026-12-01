import type { DocumentExtractionProvider, ExtractedField } from "@academorix/domain";
import { fromPublicId, newPublicId } from "@academorix/db";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { config, files, ocr, tenancy } from "~encore/clients";

import type { AuthData } from "#lib/auth-data";
import { authAs, grant, idem, testSlug } from "#lib/testing";
import { careFiles } from "../../../../../platform/files/src/modules/files/services/bucket.service";
import { onFileUploaded } from "../../../../../platform/files/src/modules/files/actions/scan.action";
import { ocrJobQueued } from "../modules/ocr/events/ocr-events.event";
import { runExtraction } from "../modules/ocr/listeners/extract-job.listener";

/*
 * V3: what a conversion of this service to a declaration (service.declaration.ts, queries) must
 * not change, pinned on the hand-written endpoint BEFORE the move and run again after it. A
 * document scan holds identity document values, so the point is WHO MAY READ IT. For the one
 * declarable endpoint (getJob, a read; the rule stays in the body):
 *   - only the submitter reads a job: another member of the same academy and a member of
 *     another academy get not_found (no existence leak), as does an unknown scan id;
 *   - an id that is not a scan id is invalid_argument; a caller with no active academy is
 *     failed_precondition;
 *   - the submitter's answer has the same keys and values, queued and after a read.
 * Volatile fields (ids, times) are never compared across runs.
 */

const keys = (o: object) => Object.keys(o).sort();
const code = (p: Promise<unknown>) =>
  p.then(
    () => "ok",
    (e: { code?: string }) => e.code ?? "unknown",
  );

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

/** The platform flag `documents.ocr.textract` (off everywhere): a global override for the suite. */
const operator = { ...authAs({ tenantID: null, operator: true }), secondFactor: "totp" as const };
const textractFlag = (value: boolean | null) =>
  config.setFlagOverride(
    {
      idempotencyKey: idem(),
      layer: "global",
      key: "documents.ocr.textract",
      value,
      reason: "ocr declaration order test",
    },
    { authData: operator },
  );

const jobKeys = [
  "attention",
  "canConfirm",
  "createdAt",
  "failureReason",
  "fields",
  "fileId",
  "id",
  "kind",
  "reviewDueAt",
  "status",
];
const fieldKeys = ["band", "confidence", "issue", "key", "required", "source", "type", "value"];

describe("getJob (GET /ocr/jobs/:id)", () => {
  let A: AuthData;
  let A2: AuthData;
  let B: AuthData;
  let fileA = "";
  let jobId = "";

  beforeAll(async () => {
    // The live ocr-extract subscriber (no engine configured) would race the test's own
    // runExtraction call and fail the job not_configured first; the test drives extraction.
    vi.spyOn(ocrJobQueued, "publish").mockResolvedValue("msg");
    ({ a: A, other: A2 } = await academy("ocrdecla"));
    ({ a: B } = await academy("ocrdeclb"));
    fileA = await cleanFile(A);
    await textractFlag(true);
    jobId = (
      await ocr.submitJob(
        { idempotencyKey: idem(), fileId: fileA, kind: "passport" },
        { authData: A },
      )
    ).id;
  });

  afterAll(async () => {
    await textractFlag(null);
  });

  it("the submitter reads a queued job: the answer's keys and values", async () => {
    const j = await ocr.getJob({ id: jobId }, { authData: A });
    expect(keys(j)).toEqual(jobKeys);
    expect(j).toMatchObject({
      id: jobId,
      kind: "passport",
      status: "queued",
      failureReason: null,
      fileId: fileA,
      fields: [],
      canConfirm: false,
      reviewDueAt: null,
    });
    expect(Array.isArray(j.attention)).toBe(true);
    // A read changes nothing: the same answer twice.
    expect(await ocr.getJob({ id: jobId }, { authData: A })).toEqual(j);
  });

  it("only the submitter: another member or another academy gets not_found", async () => {
    for (const who of [A2, B])
      expect(await code(ocr.getJob({ id: jobId }, { authData: who }))).toBe("not_found");
  });

  it("an unknown scan id is not_found; an id of another kind is invalid_argument", async () => {
    expect(await code(ocr.getJob({ id: newPublicId("ocrJob") }, { authData: A }))).toBe(
      "not_found",
    );
    expect(await code(ocr.getJob({ id: newPublicId("file") }, { authData: A }))).toBe(
      "invalid_argument",
    );
    expect(await code(ocr.getJob({ id: "not-an-id" }, { authData: A }))).toBe("invalid_argument");
  });

  it("a caller with no active academy is failed_precondition", async () => {
    const noTenant = authAs({ tenantID: null });
    expect(await code(ocr.getJob({ id: jobId }, { authData: noTenant }))).toBe(
      "failed_precondition",
    );
  });

  it("after a read: fields in the contract's order, with what needs attention", async () => {
    await runExtraction(
      { version: 1, tenantId: A.tenantID!, jobId, occurredAt: new Date().toISOString() },
      fake,
    );
    const j = await ocr.getJob({ id: jobId }, { authData: A });
    expect(keys(j)).toEqual(jobKeys);
    expect(j.status).toBe("needs_review");
    expect(j.reviewDueAt).not.toBeNull();
    expect(j.fields.map((f) => f.key)).toEqual([
      "surname",
      "given_names",
      "document_number",
      "nationality",
      "birth_date",
      "sex",
      "expiry_date",
      "issuing_country",
    ]);
    for (const f of j.fields) expect(keys(f)).toEqual(fieldKeys);
    expect(j.fields.find((f) => f.key === "document_number")).toMatchObject({
      value: "L898902C3",
      confidence: 0.5,
      band: "low",
      source: "engine",
      issue: "low_confidence",
    });
    expect(j.attention).toEqual([{ key: "document_number", issue: "low_confidence" }]);
    expect(j.canConfirm).toBe(false);
    for (const who of [A2, B])
      expect(await code(ocr.getJob({ id: jobId }, { authData: who }))).toBe("not_found");
  });
});
