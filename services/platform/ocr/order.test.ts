import { fromPublicId, newPublicId, withTenant } from "@academorix/db";
import { ERROR_CODE_FIELD } from "@academorix/domain";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { config, files, ocr, tenancy } from "~encore/clients";

import type { AuthData } from "../../lib/auth-data";
import { authAs, grant, idem, testSlug } from "../../lib/testing";
import { auditRecorded } from "../audit/events";
import { careFiles } from "../files/bucket";
import { onFileUploaded } from "../files/scan";
import { OcrFieldRow, OcrJobRow } from "./entities";
import { ocrExtractionConfirmed, ocrJobQueued } from "./events";
import { getOrm } from "./orm";
import { OCR_NOT_AVAILABLE } from "./providers";

/*
 * The order of the ocr writes and the one read, pinned through what a caller, the two topics and
 * the audit topic can see:
 *
 *   session (tenant)  ->  [submit: the residency gate, kind, file id, root scope]
 *                     ->  [editField: the 200-character limit]
 *                     ->  Idempotency-Key checks and replay lookup
 *                     ->  one transaction (the job must be the caller's own: read from the row there)
 *                     ->  [confirm, retry, submit: the event]  ->  audit (only on a change)  ->  answer
 *
 * ocr has no permission key: the rule is membership of the academy plus "the job is the submitter's
 * own", checked from the row inside the transaction. So there is no "permission before the key"
 * case; the tenant check (and, per endpoint, the checks listed above) come before the key, the key
 * before the database, a refusal is never remembered, a replay runs nothing, a no-op publishes and
 * audits nothing, and `editField` has never recorded an audit line. Any change to how these
 * endpoints are built, by hand or by the service generator, must keep every case here green
 * without editing it.
 *
 * Fake data only: the ICAO specimen passport (ERIKSSON / UTO), the same one ocr.test.ts uses.
 * Jobs are written straight into the tables, so no engine, file or provider is involved (only the
 * submit cases upload a file, as ocr.test.ts does). No audit line and no event may carry a value.
 */

interface Stable {
  code: string;
  message: string;
  /** The stable catalogue code carried in `details` ("ocr_document_scan_not_found", ...), if any. */
  stable: string | undefined;
}

const failure = async (p: Promise<unknown>): Promise<Stable | "ok"> => {
  try {
    await p;
    return "ok";
  } catch (e) {
    const err = e as {
      code?: string;
      message?: string;
      details?: { fields?: { field: string; message: string }[] };
    };
    return {
      code: err.code ?? String(e),
      message: err.message ?? "",
      stable: err.details?.fields?.find((f) => f.field === ERROR_CODE_FIELD)?.message,
    };
  }
};

const refusal = (code: string, stable: string, message: string): Stable => ({
  code,
  message,
  stable,
});

// The header is optional on the wire; the typed client wants it, so a missing key is cast.
const noKey = "";

const NO_TENANT = refusal(
  "failed_precondition",
  "no_active_tenant",
  "no active tenant; switch tenant first",
);
const KEY_REQUIRED = refusal(
  "invalid_argument",
  "idempotency_key_required",
  "Idempotency-Key header is required",
);
const KEY_INVALID = refusal(
  "invalid_argument",
  "idempotency_key_invalid",
  "Idempotency-Key must be 8–128 characters [A-Za-z0-9_.:-]",
);
const BAD_ID = refusal("invalid_argument", "ocr_not_document_scan_id", "not a document scan id");
const NOT_FOUND = refusal("not_found", "ocr_document_scan_not_found", "document scan not found");
const TOO_LONG = refusal("invalid_argument", "ocr_value_is_too_long", "value is too long");
const WINDOW_CLOSED = refusal(
  "failed_precondition",
  "ocr_this_review_window_has_closed_scan",
  "This review window has closed; scan it again",
);
const SCAN_CLOSED = refusal(
  "failed_precondition",
  "ocr_failed_precondition",
  "This document scan is closed",
);

/** The specimen passport: [key, value, confidence, issue]. The document number is the doubtful one. */
const PASSPORT: [string, string, number, string | null][] = [
  ["surname", "ERIKSSON", 0.95, null],
  ["given_names", "ANNA MARIA", 0.95, null],
  ["document_number", "L898902C3", 0.5, "low_confidence"],
  ["nationality", "UTO", 0.95, null],
  ["birth_date", "1974-08-12", 0.95, null],
  ["sex", "F", 0.95, null],
  ["expiry_date", "2032-04-15", 0.95, null],
  ["issuing_country", "UTO", 0.95, null],
];

/** The values that must never reach an audit line or an event. */
const VALUES = ["L898902C3", "ERIKSSON", "ANNA MARIA", "1974-08-12", "2032-04-15"];

interface SeedOptions {
  status?: string;
  /** Default: a week ahead for `needs_review`, none otherwise. */
  reviewDueAt?: Date | null;
  /** Default true for `needs_review` and `confirmed`: the specimen's eight fields. */
  fields?: boolean;
  /** Default false: the document number is flagged. True: every field is clear (confirmable). */
  clear?: boolean;
}

interface World {
  tenantId: string;
  /** The root ltree label of the academy (the audit scope). */
  root: string;
  /** The submitter of the seeded jobs. */
  a: AuthData;
  /** Another member of the same academy. */
  a2: AuthData;
  /** A member with no grant at all (no role, no scope). */
  bare: AuthData;
  /** A member of another academy. */
  b: AuthData;
  seed: (who: AuthData, opts?: SeedOptions) => Promise<string>;
  /** The job's row as the academy sees it. */
  row: (id: string) => Promise<{ status: string; reviewDueAt: Date | null } | null>;
  fieldCount: (id: string) => Promise<number>;
  /** The stored value of one field. */
  value: (id: string, key: string) => Promise<string | null | undefined>;
}

async function provision(prefix: string) {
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
  const member = (name: string, role: string | null) =>
    authAs({
      tenantID: t.tenantId,
      grants: role ? [grant(role, t.rootPath)] : [],
      name,
    });
  return { t, member };
}

// One academy per case, so an audit count never carries another case's lines.
async function world(): Promise<World> {
  const { t, member } = await provision("ord");
  const other = await provision("ordb");
  const a = member("submitter", "admin");
  const root = a.grantedPaths[0]!.split(".")[0]!;
  return {
    tenantId: t.tenantId,
    root,
    a,
    a2: member("colleague", "admin"),
    bare: member("bare", null),
    b: other.member("outsider", "admin"),
    seed: async (who, opts = {}) => {
      const status = opts.status ?? "needs_review";
      const withFields = opts.fields ?? (status === "needs_review" || status === "confirmed");
      const id = newPublicId("ocrJob");
      const now = new Date();
      await withTenant(await getOrm(), a, async (em) => {
        em.create(OcrJobRow, {
          id: id as never,
          tenantId: t.tenantId as never,
          kind: "passport",
          fileId: newPublicId("file") as never,
          submittedBy: who.userID as never,
          rootPath: root,
          status,
          failureReason: status === "failed" ? "engine_error" : null,
          provider: null,
          createdAt: now,
          updatedAt: now,
          reviewDueAt:
            opts.reviewDueAt !== undefined
              ? opts.reviewDueAt
              : status === "needs_review"
                ? new Date(now.getTime() + 7 * 86_400_000)
                : null,
          finishedAt: null,
        });
        // The tables are linked by a foreign key, but the entities declare no relation, so one flush
        // would insert the fields before their job: the job goes first (as submit.ts does), then fields.
        await em.flush();
        if (withFields)
          for (const [key, value, confidence, issue] of PASSPORT)
            em.create(OcrFieldRow, {
              jobId: id as never,
              key,
              tenantId: t.tenantId as never,
              value,
              confidence: opts.clear ? 0.95 : confidence,
              source: "engine",
              issue: opts.clear ? null : issue,
            });
        await em.flush();
      });
      return id;
    },
    row: async (id) =>
      withTenant(await getOrm(), a, async (em) => {
        const j = await em.findOne(OcrJobRow, { id: id as never });
        return j ? { status: j.status, reviewDueAt: j.reviewDueAt ?? null } : null;
      }),
    fieldCount: async (id) =>
      withTenant(await getOrm(), a, (em) => em.count(OcrFieldRow, { jobId: id as never })),
    value: async (id, key) =>
      withTenant(
        await getOrm(),
        a,
        async (em) => (await em.findOne(OcrFieldRow, { jobId: id as never, key }))?.value,
      ),
  };
}

/** The platform flag `documents.ocr.textract` (off everywhere): a global override for this file. */
const operator = { ...authAs({ tenantID: null, operator: true }), secondFactor: "totp" as const };
const textractFlag = (value: boolean | null) =>
  config.setFlagOverride(
    {
      idempotencyKey: idem(),
      layer: "global",
      key: "documents.ocr.textract",
      value,
      reason: "ocr order test",
    },
    { authData: operator },
  );

/** Upload, store and scan a file as `who` (the local scanner marks it clean), as ocr.test.ts does. */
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

describe("order of the ocr writes and the job read", () => {
  const audits = vi.spyOn(auditRecorded, "publish");
  // The live ocr-extract subscriber (no engine configured) would race a submitted or retried job
  // and fail it not_configured; nothing here drives extraction, so the queue topic is stubbed
  // (and counted), as ocr.test.ts does.
  const queued = vi.spyOn(ocrJobQueued, "publish").mockResolvedValue("msg");
  const confirmed = vi.spyOn(ocrExtractionConfirmed, "publish").mockResolvedValue("msg");

  beforeAll(() => {
    audits.mockClear();
    queued.mockClear();
    confirmed.mockClear();
  });
  afterAll(() => {
    audits.mockRestore();
    queued.mockRestore();
    confirmed.mockRestore();
  });

  /** The ocr audit lines this tenant published, oldest first. */
  const lines = (tenantId: string, action?: string) =>
    audits.mock.calls
      .map(([m]) => m)
      .filter(
        (m) =>
          m.tenantId === tenantId &&
          m.action.startsWith("ocr_job.") &&
          (!action || m.action === action),
      );

  /** The call order of the tenant's audit line for `action` (Vitest's global counter). */
  const auditAt = (tenantId: string, action: string) => {
    const i = audits.mock.calls.findIndex(([m]) => m.tenantId === tenantId && m.action === action);
    return i < 0 ? undefined : audits.mock.invocationCallOrder[i];
  };

  /** The queue events and confirmations of this tenant. */
  const queuedFor = (tenantId: string) =>
    queued.mock.calls.map(([m]) => m).filter((m) => m.tenantId === tenantId);
  const confirmedFor = (tenantId: string) =>
    confirmed.mock.calls.map(([m]) => m).filter((m) => m.tenantId === tenantId);

  /** No audit line and no event of this tenant carries a field value. */
  const noValues = (tenantId: string) => {
    const seen = JSON.stringify([lines(tenantId), queuedFor(tenantId), confirmedFor(tenantId)]);
    for (const v of VALUES) expect(seen).not.toContain(v);
  };

  it("O1 the tenant is checked before anything else, on every write and on the read", async () => {
    const nowhere = authAs({ tenantID: null, name: "nowhere" });
    expect(
      await failure(
        ocr.submitJob({ idempotencyKey: noKey, fileId: "x", kind: "nope" }, { authData: nowhere }),
      ),
    ).toEqual(NO_TENANT);
    // A 201-character value and no key: the tenant error still wins.
    expect(
      await failure(
        ocr.editField(
          { idempotencyKey: noKey, id: "x", key: "surname", value: "v".repeat(201) },
          { authData: nowhere },
        ),
      ),
    ).toEqual(NO_TENANT);
    for (const write of [ocr.confirmJob, ocr.discardJob, ocr.retryJob])
      expect(
        await failure(write({ idempotencyKey: noKey, id: "not-an-id" }, { authData: nowhere })),
      ).toEqual(NO_TENANT);
    expect(await failure(ocr.getJob({ id: "not-an-id" }, { authData: nowhere }))).toEqual(
      NO_TENANT,
    );
  });

  it("O2 editField: the 200-character limit beats the key, the key beats the database", async () => {
    const w = await world();
    const job = await w.seed(w.a);
    const edit = (
      id: string,
      value: string | null,
      key: string,
      field = "surname",
      who: AuthData = w.a,
    ) => failure(ocr.editField({ idempotencyKey: key, id, key: field, value }, { authData: who }));

    // 201 characters: refused before the key and before the database (an unknown or a malformed
    // job id, a missing key, a key of the wrong shape: the answer is always the limit).
    const long = "v".repeat(201);
    for (const id of [job, newPublicId("ocrJob"), "not-an-id"])
      for (const key of [noKey, "short", idem()])
        expect(await edit(id, long, key)).toEqual(TOO_LONG);

    // 200 characters passes the limit: now the key, still before the database.
    const ok = "v".repeat(200);
    for (const id of [job, newPublicId("ocrJob"), "not-an-id"]) {
      expect(await edit(id, ok, noKey)).toEqual(KEY_REQUIRED);
      expect(await edit(id, ok, "short")).toEqual(KEY_INVALID);
    }
    // A null value has no length: the key is judged next.
    expect(await edit(job, null, noKey)).toEqual(KEY_REQUIRED);

    // With a good key the database is reached: the id is judged there.
    expect(await edit("not-an-id", ok, idem())).toEqual(BAD_ID);
    expect(await edit(newPublicId("ocrJob"), ok, idem())).toEqual(NOT_FOUND);

    // Nothing was written or audited by any of these.
    expect(await w.value(job, "surname")).toBe("ERIKSSON");
    expect(lines(w.tenantId)).toHaveLength(0);
    expect(confirmedFor(w.tenantId)).toHaveLength(0);
  });

  it("O3 confirm, discard and retry: the key before the database; the id read from the row's rules", async () => {
    const w = await world();
    for (const write of [ocr.confirmJob, ocr.discardJob, ocr.retryJob]) {
      // No key, then a key of the wrong shape: the key message, whatever the id is.
      for (const id of ["not-an-id", newPublicId("ocrJob")]) {
        expect(await failure(write({ idempotencyKey: noKey, id }, { authData: w.a }))).toEqual(
          KEY_REQUIRED,
        );
        expect(await failure(write({ idempotencyKey: "short", id }, { authData: w.a }))).toEqual(
          KEY_INVALID,
        );
      }
      // With a key the id is judged inside the transaction: malformed, then unknown.
      expect(
        await failure(write({ idempotencyKey: idem(), id: "not-an-id" }, { authData: w.a })),
      ).toEqual(BAD_ID);
      expect(
        await failure(
          write({ idempotencyKey: idem(), id: newPublicId("ocrJob") }, { authData: w.a }),
        ),
      ).toEqual(NOT_FOUND);
    }
    // The read needs no key and judges the id the same way.
    expect(await failure(ocr.getJob({ id: "not-an-id" }, { authData: w.a }))).toEqual(BAD_ID);
    expect(await failure(ocr.getJob({ id: newPublicId("ocrJob") }, { authData: w.a }))).toEqual(
      NOT_FOUND,
    );
    expect(lines(w.tenantId)).toHaveLength(0);
    expect(queuedFor(w.tenantId)).toHaveLength(0);
    expect(confirmedFor(w.tenantId)).toHaveLength(0);
  });

  it("O4 submit: the residency gate, the kind, the file id, the root scope, then the key", async () => {
    const w = await world();
    const fileId = newPublicId("file");
    const submit = (
      who: AuthData,
      over: Partial<{ idempotencyKey: string; fileId: string; kind: string }> = {},
    ) =>
      failure(
        ocr.submitJob(
          { idempotencyKey: noKey, fileId, kind: "passport", ...over },
          { authData: who },
        ),
      );
    try {
      // Flag off (its default): the gate answers first, before the kind, the file id or the key,
      // and before anything is stored, with an otherwise good request and key too.
      await textractFlag(null);
      const gate = refusal("failed_precondition", "ocr_not_available", OCR_NOT_AVAILABLE);
      expect(await submit(w.a, { kind: "tax_return" })).toEqual(gate);
      expect(await submit(w.a, { fileId: "not-an-id", kind: "tax_return" })).toEqual(gate);
      expect(await submit(w.a, { idempotencyKey: idem() })).toEqual(gate);
      expect(await submit(w.bare)).toEqual(gate);
      const jobs = await withTenant(await getOrm(), w.a, (em) => em.count(OcrJobRow, {}));
      expect(jobs).toBe(0);

      // Flag on: the kind, then the file id, then the root scope, then the key.
      await textractFlag(true);
      expect(await submit(w.a, { kind: "tax_return", fileId: "not-an-id" })).toEqual(
        refusal("invalid_argument", "ocr_unknown_document_kind", "unknown document kind"),
      );
      expect(await submit(w.a, { fileId: "not-an-id" })).toEqual(
        refusal("invalid_argument", "ocr_not_file_id", "not a file id"),
      );
      // A member with no grant has no root scope; that is judged before the key.
      expect(await submit(w.bare)).toEqual(
        refusal(
          "failed_precondition",
          "ocr_academy_has_no_root_scope",
          "the academy has no root scope",
        ),
      );
      expect(await submit(w.a)).toEqual(KEY_REQUIRED);
      expect(await submit(w.a, { idempotencyKey: "short" })).toEqual(KEY_INVALID);
    } finally {
      await textractFlag(null);
    }
    expect(await withTenant(await getOrm(), w.a, (em) => em.count(OcrJobRow, {}))).toBe(0);
    expect(lines(w.tenantId)).toHaveLength(0);
    expect(queuedFor(w.tenantId)).toHaveLength(0);
  });

  it("O5 a replay returns the first answer and runs nothing", async () => {
    const w = await world();
    const job = await w.seed(w.a);
    const key = idem();
    const first = await ocr.discardJob({ idempotencyKey: key, id: job }, { authData: w.a });
    expect(first).toMatchObject({ id: job, status: "discarded", fields: [] });
    expect(await w.fieldCount(job)).toBe(0);

    // The job is put back behind the endpoint's back: the replay still answers the first body,
    // does not touch the row and does not audit again.
    await withTenant(await getOrm(), w.a, async (em) => {
      const j = await em.findOneOrFail(OcrJobRow, { id: job as never });
      j.status = "needs_review";
      await em.flush();
    });
    const again = await ocr.discardJob({ idempotencyKey: key, id: job }, { authData: w.a });
    expect(again).toEqual(first);
    expect((await w.row(job))?.status).toBe("needs_review");

    const discarded = lines(w.tenantId, "ocr_job.discarded");
    expect(discarded).toHaveLength(1);
    expect(discarded[0]).toMatchObject({ idempotencyKey: key });
    expect(lines(w.tenantId)).toHaveLength(1);

    // The key is per caller and per academy: a colleague and another academy sending the same
    // key for the same id are refused, never served A's stored answer.
    for (const who of [w.a2, w.b])
      expect(
        await failure(ocr.discardJob({ idempotencyKey: key, id: job }, { authData: who })),
      ).toEqual(NOT_FOUND);
    expect(lines(w.tenantId)).toHaveLength(1);
    noValues(w.tenantId);
  });

  it("O6 the op is part of the replay key: one key can serve different jobs and fields", async () => {
    const w = await world();
    const key = idem();

    // The same key for discard of job X and discard of job Y: both run.
    const x = await w.seed(w.a);
    const y = await w.seed(w.a);
    expect((await ocr.discardJob({ idempotencyKey: key, id: x }, { authData: w.a })).status).toBe(
      "discarded",
    );
    expect((await ocr.discardJob({ idempotencyKey: key, id: y }, { authData: w.a })).status).toBe(
      "discarded",
    );
    expect(lines(w.tenantId, "ocr_job.discarded")).toHaveLength(2);

    // The same key for two different fields of one job: both edits apply.
    const z = await w.seed(w.a);
    await ocr.editField(
      { idempotencyKey: key, id: z, key: "surname", value: "ERIKSON" },
      { authData: w.a },
    );
    await ocr.editField(
      { idempotencyKey: key, id: z, key: "given_names", value: "ANNA" },
      { authData: w.a },
    );
    expect(await w.value(z, "surname")).toBe("ERIKSON");
    expect(await w.value(z, "given_names")).toBe("ANNA");

    // The same key for confirm of one job and discard of another: neither is served for the other.
    const c = await w.seed(w.a, { clear: true });
    const d = await w.seed(w.a);
    expect((await ocr.confirmJob({ idempotencyKey: key, id: c }, { authData: w.a })).status).toBe(
      "confirmed",
    );
    expect((await ocr.discardJob({ idempotencyKey: key, id: d }, { authData: w.a })).status).toBe(
      "discarded",
    );
    expect((await w.row(c))?.status).toBe("confirmed");
    expect((await w.row(d))?.status).toBe("discarded");
  });

  it("O7 what each write audits, and what it does not: ids, kind and counts, never a value", async () => {
    const w = await world();
    const k = { confirm: idem(), discard: idem(), retry: idem(), submit: idem() };

    const toConfirm = await w.seed(w.a, { clear: true });
    await ocr.confirmJob({ idempotencyKey: k.confirm, id: toConfirm }, { authData: w.a });
    const toDiscard = await w.seed(w.a);
    await ocr.discardJob({ idempotencyKey: k.discard, id: toDiscard }, { authData: w.a });
    const toRetry = await w.seed(w.a, { status: "failed" });
    await ocr.retryJob({ idempotencyKey: k.retry, id: toRetry }, { authData: w.a });

    const only = (action: string) => {
      const found = lines(w.tenantId, action);
      expect(found).toHaveLength(1);
      return found[0];
    };
    expect(only("ocr_job.confirmed")).toMatchObject({
      action: "ocr_job.confirmed",
      tenantId: w.tenantId,
      scopePath: w.root,
      idempotencyKey: k.confirm,
      target: { type: "ocr_job", id: toConfirm },
      changes: [
        { field: "status", before: "needs_review", after: "confirmed", class: "public" },
        { field: "field_count", after: 8, class: "public" },
        { field: "edited_count", after: 0, class: "public" },
      ],
    });
    expect(only("ocr_job.discarded")).toMatchObject({
      action: "ocr_job.discarded",
      tenantId: w.tenantId,
      scopePath: w.root,
      idempotencyKey: k.discard,
      target: { type: "ocr_job", id: toDiscard },
      changes: [{ field: "status", before: "needs_review", after: "discarded", class: "public" }],
    });
    expect(only("ocr_job.retried")).toMatchObject({
      action: "ocr_job.retried",
      tenantId: w.tenantId,
      scopePath: w.root,
      idempotencyKey: k.retry,
      target: { type: "ocr_job", id: toRetry },
      changes: [{ field: "status", before: "failed", after: "queued", class: "public" }],
    });

    // The submit line: the kind, after. (A real upload, as ocr.test.ts does; the flag is on.)
    try {
      await textractFlag(true);
      const file = await cleanFile(w.a);
      const job = await ocr.submitJob(
        { idempotencyKey: k.submit, fileId: file, kind: "passport" },
        { authData: w.a },
      );
      expect(job).toMatchObject({ kind: "passport", status: "queued", fields: [] });
      expect(only("ocr_job.submitted")).toMatchObject({
        action: "ocr_job.submitted",
        tenantId: w.tenantId,
        scopePath: w.root,
        idempotencyKey: k.submit,
        target: { type: "ocr_job", id: job.id },
        changes: [{ field: "kind", after: "passport", class: "public" }],
      });
    } finally {
      await textractFlag(null);
    }
    noValues(w.tenantId);
  });

  it("O8 a no-op publishes and audits nothing; editField never audits", async () => {
    const w = await world();

    // Discard of a discarded job (a new key): the same answer, no new line.
    const gone = await w.seed(w.a);
    const first = await ocr.discardJob({ idempotencyKey: idem(), id: gone }, { authData: w.a });
    const second = await ocr.discardJob({ idempotencyKey: idem(), id: gone }, { authData: w.a });
    expect(second).toEqual(first);
    expect(lines(w.tenantId, "ocr_job.discarded")).toHaveLength(1);

    // Confirm of a confirmed job: no second event, no second line.
    const done = await w.seed(w.a, { clear: true });
    await ocr.confirmJob({ idempotencyKey: idem(), id: done }, { authData: w.a });
    expect(confirmedFor(w.tenantId)).toHaveLength(1);
    const again = await ocr.confirmJob({ idempotencyKey: idem(), id: done }, { authData: w.a });
    expect(again.status).toBe("confirmed");
    expect(confirmedFor(w.tenantId)).toHaveLength(1);
    expect(lines(w.tenantId, "ocr_job.confirmed")).toHaveLength(1);

    // Retry of a queued or processing job: no queue event, no line.
    for (const status of ["queued", "processing"]) {
      const live = await w.seed(w.a, { status });
      const out = await ocr.retryJob({ idempotencyKey: idem(), id: live }, { authData: w.a });
      expect(out.status).toBe(status);
    }
    expect(queuedFor(w.tenantId)).toHaveLength(0);
    expect(lines(w.tenantId, "ocr_job.retried")).toHaveLength(0);

    // editField, on a change: it publishes nothing and has never audited.
    const edited = await w.seed(w.a);
    const before = lines(w.tenantId).length;
    const out = await ocr.editField(
      { idempotencyKey: idem(), id: edited, key: "surname", value: "ERIKSON" },
      { authData: w.a },
    );
    expect(out.fields.find((f) => f.key === "surname")).toMatchObject({
      value: "ERIKSON",
      source: "user",
      confidence: 1,
    });
    expect(lines(w.tenantId)).toHaveLength(before);
    expect(queuedFor(w.tenantId)).toHaveLength(0);
    expect(confirmedFor(w.tenantId)).toHaveLength(1);
  });

  it("O9 the event comes before the audit line, both after the commit", async () => {
    const w = await world();

    const job = await w.seed(w.a, { clear: true });
    const key = idem();
    await ocr.confirmJob({ idempotencyKey: key, id: job }, { authData: w.a });
    const events = confirmedFor(w.tenantId);
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({
      version: 1,
      tenantId: w.tenantId,
      jobId: job,
      kind: "passport",
      correlationId: key,
    });
    const confirmedEvent =
      confirmed.mock.invocationCallOrder[
        confirmed.mock.calls.findIndex(([m]) => m.tenantId === w.tenantId)
      ]!;
    expect(confirmedEvent).toBeLessThan(auditAt(w.tenantId, "ocr_job.confirmed")!);

    const failed = await w.seed(w.a, { status: "failed" });
    await ocr.retryJob({ idempotencyKey: idem(), id: failed }, { authData: w.a });
    const queuedEvents = queuedFor(w.tenantId);
    expect(queuedEvents).toHaveLength(1);
    expect(queuedEvents[0]).toMatchObject({ version: 1, tenantId: w.tenantId, jobId: failed });
    const queuedEvent =
      queued.mock.invocationCallOrder[
        queued.mock.calls.findIndex(([m]) => m.tenantId === w.tenantId)
      ]!;
    expect(queuedEvent).toBeLessThan(auditAt(w.tenantId, "ocr_job.retried")!);

    // Both are after the commit: the new state is what the owner reads.
    expect((await w.row(job))?.status).toBe("confirmed");
    expect((await w.row(failed))?.status).toBe("queued");
    noValues(w.tenantId);
  });

  it("O10 an expired review: the expiry sticks, nothing is audited or published, the refusal is not stored", async () => {
    const w = await world();
    const past = () => new Date(Date.now() - 3_600_000);

    // editField on a review past its window.
    const edited = await w.seed(w.a, { reviewDueAt: past() });
    const key = idem();
    const edit = () =>
      failure(
        ocr.editField(
          { idempotencyKey: key, id: edited, key: "surname", value: "CHANGED" },
          { authData: w.a },
        ),
      );
    expect(await edit()).toEqual(WINDOW_CLOSED);
    // The error came after the commit: the job reads `expired` and no field changed.
    expect((await ocr.getJob({ id: edited }, { authData: w.a })).status).toBe("expired");
    expect((await w.row(edited))?.status).toBe("expired");
    expect(await w.value(edited, "surname")).toBe("ERIKSSON");
    // The same key again runs again (the failure was not stored): the job is now closed.
    expect(await edit()).toEqual(SCAN_CLOSED);

    // confirm on a review past its window: the same.
    const toConfirm = await w.seed(w.a, { reviewDueAt: past(), clear: true });
    const confirmKey = idem();
    expect(
      await failure(
        ocr.confirmJob({ idempotencyKey: confirmKey, id: toConfirm }, { authData: w.a }),
      ),
    ).toEqual(WINDOW_CLOSED);
    expect((await w.row(toConfirm))?.status).toBe("expired");
    expect(
      await failure(
        ocr.confirmJob({ idempotencyKey: confirmKey, id: toConfirm }, { authData: w.a }),
      ),
    ).toEqual(SCAN_CLOSED);

    expect(lines(w.tenantId)).toHaveLength(0);
    expect(confirmedFor(w.tenantId)).toHaveLength(0);
    expect(queuedFor(w.tenantId)).toHaveLength(0);
  });

  it("O11 a refusal changes nothing, audits nothing and publishes nothing", async () => {
    const w = await world();
    const flagged = await w.seed(w.a);

    // Confirm with a flagged field.
    expect(
      await failure(ocr.confirmJob({ idempotencyKey: idem(), id: flagged }, { authData: w.a })),
    ).toEqual(
      refusal(
        "failed_precondition",
        "ocr_check_highlighted_fields_first",
        "Check the highlighted fields first",
      ),
    );
    expect((await w.row(flagged))?.status).toBe("needs_review");

    // editField: an unknown field; a job still being read; a closed job.
    expect(
      await failure(
        ocr.editField(
          { idempotencyKey: idem(), id: flagged, key: "favourite_colour", value: "x" },
          { authData: w.a },
        ),
      ),
    ).toEqual(
      refusal(
        "invalid_argument",
        "ocr_unknown_field_for_this_document_kind",
        "unknown field for this document kind",
      ),
    );
    const reading = await w.seed(w.a, { status: "queued" });
    expect(
      await failure(
        ocr.editField(
          { idempotencyKey: idem(), id: reading, key: "surname", value: "x" },
          { authData: w.a },
        ),
      ),
    ).toEqual(
      refusal(
        "failed_precondition",
        "ocr_failed_precondition",
        "This document is still being read",
      ),
    );
    const closed = await w.seed(w.a, { status: "confirmed" });
    expect(
      await failure(
        ocr.editField(
          { idempotencyKey: idem(), id: closed, key: "surname", value: "x" },
          { authData: w.a },
        ),
      ),
    ).toEqual(SCAN_CLOSED);

    // Discard of a confirmed job; retry of a job under review.
    expect(
      await failure(ocr.discardJob({ idempotencyKey: idem(), id: closed }, { authData: w.a })),
    ).toEqual(
      refusal(
        "failed_precondition",
        "ocr_this_document_scan_is_closed",
        "This document scan is closed",
      ),
    );
    expect(
      await failure(ocr.retryJob({ idempotencyKey: idem(), id: flagged }, { authData: w.a })),
    ).toEqual(
      refusal(
        "failed_precondition",
        "ocr_only_scan_that_could",
        "Only a scan that couldn't be read can be retried",
      ),
    );

    expect((await w.row(flagged))?.status).toBe("needs_review");
    expect((await w.row(closed))?.status).toBe("confirmed");
    expect(await w.value(flagged, "surname")).toBe("ERIKSSON");
    expect(await w.fieldCount(flagged)).toBe(8);
    expect(lines(w.tenantId)).toHaveLength(0);
    expect(confirmedFor(w.tenantId)).toHaveLength(0);
    expect(queuedFor(w.tenantId)).toHaveLength(0);
  });

  it("O12 the job must be the caller's own: read from the row, no permission key", async () => {
    const w = await world();
    const job = await w.seed(w.a);

    // A colleague of the same academy (even an admin) and another academy: not_found, the same
    // answer as for an unknown id, on the read and on every write; the refusal is not stored.
    for (const who of [w.a2, w.b]) {
      expect(await failure(ocr.getJob({ id: job }, { authData: who }))).toEqual(NOT_FOUND);
      const key = idem();
      for (let i = 0; i < 2; i++) {
        expect(
          await failure(
            ocr.editField(
              { idempotencyKey: key, id: job, key: "surname", value: "x" },
              { authData: who },
            ),
          ),
        ).toEqual(NOT_FOUND);
        for (const write of [ocr.confirmJob, ocr.discardJob, ocr.retryJob])
          expect(await failure(write({ idempotencyKey: key, id: job }, { authData: who }))).toEqual(
            NOT_FOUND,
          );
      }
    }
    expect((await w.row(job))?.status).toBe("needs_review");
    expect(await w.fieldCount(job)).toBe(8);
    expect(lines(w.tenantId)).toHaveLength(0);

    // A member with no role and no scope at all still reads, edits and discards their own job:
    // there is no permission to hold, only the row.
    const own = await w.seed(w.bare);
    expect(await ocr.getJob({ id: own }, { authData: w.bare })).toMatchObject({ id: own });
    expect(
      (
        await ocr.editField(
          { idempotencyKey: idem(), id: own, key: "surname", value: "ERIKSON" },
          { authData: w.bare },
        )
      ).fields.find((f) => f.key === "surname")?.value,
    ).toBe("ERIKSON");
    const out = await ocr.discardJob({ idempotencyKey: idem(), id: own }, { authData: w.bare });
    expect(out).toMatchObject({ status: "discarded", fields: [] });
    expect(lines(w.tenantId, "ocr_job.discarded")).toHaveLength(1);
    noValues(w.tenantId);
  });

  it("O13 getJob answers the caller's job in the contract's shape", async () => {
    const w = await world();
    const flagged = await w.seed(w.a);
    const clear = await w.seed(w.a, { clear: true });

    const read = await ocr.getJob({ id: flagged }, { authData: w.a });
    expect(Object.keys(read).sort()).toEqual([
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
    ]);
    expect(read).toMatchObject({
      id: flagged,
      kind: "passport",
      status: "needs_review",
      failureReason: null,
      canConfirm: false,
      attention: [{ key: "document_number", issue: "low_confidence" }],
    });
    expect(read.fields).toHaveLength(8);
    expect(Object.keys(read.fields[0]!).sort()).toEqual([
      "band",
      "confidence",
      "issue",
      "key",
      "required",
      "source",
      "type",
      "value",
    ]);
    // The submitter sees the values (the one read of them), with their band.
    expect(read.fields.find((f) => f.key === "document_number")).toMatchObject({
      value: "L898902C3",
      band: "low",
      source: "engine",
      issue: "low_confidence",
    });

    expect(await ocr.getJob({ id: clear }, { authData: w.a })).toMatchObject({
      canConfirm: true,
      attention: [],
    });
    // A read audits and publishes nothing.
    expect(lines(w.tenantId)).toHaveLength(0);
    expect(confirmedFor(w.tenantId)).toHaveLength(0);
  });
});
