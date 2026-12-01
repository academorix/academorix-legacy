import { describe, expect, it } from "vitest";

import { crc32 } from "../core/zip";
import { assertExportable, suppressionOf, type ExportTable } from "../core/fixture/exports-table";
import { QUEUED_MS, RUNNING_MS } from "../core/fixture/exports";
import { createFixtureOversightApi } from "../core/fixture/index";
import type { StorageLike } from "../core/fixture/runtime";
import {
  DOWNLOAD_URL_SECONDS,
  EXPORT_RETENTION_SECONDS,
  EXPORT_SURFACES,
  EXPORT_SURFACE_IDS,
  fetchDownload,
  isApiError,
  MAX_OPEN_EXPORTS,
  OVERSIGHT_DOMAINS,
  OVERSIGHT_METHOD_DOMAINS,
  OVERSIGHT_WRITES,
  type ExportJob,
  type OversightApi,
  type RequestExportInput,
} from "../index";

/*
 * EXPORTS (apps/academorix/help/src/internal/specs/oversight-api.md, "Files and exports"): server-made files as jobs, for both
 * sample authorities. The fixture's clock is a variable, so a job's minutes and the 24 hours of a
 * file's life move when the test says.
 */

const AUTHORITIES = ["auth_nysa", "auth_cryso"] as const;
const key = (() => {
  let n = 0;
  return () => `exportjobs-test-${(n += 1)}`;
})();

const failure = async (run: () => Promise<unknown>) => {
  try {
    await run();
  } catch (error) {
    return error;
  }
  throw new Error("expected the call to fail");
};

/** The roles an export surface may belong to, most likely first. */
const ROLES = ["chairman", "head_of_licensing", "safeguarding_lead", "technical_director"];

function make(authorityId: string, extra: { exportMaxRows?: number; storage?: StorageLike } = {}) {
  const clock = { at: Date.parse("2026-11-14T12:00:00Z") };
  const api = createFixtureOversightApi({
    latencyMs: 0,
    authorityId,
    clock: () => clock.at,
    ...extra,
  });
  const t = {
    api,
    clock,
    advance: (ms: number) => (clock.at += ms),
    async official(role: string, nth = 0) {
      const o = (await api.demo!.listDemoOfficials()).filter((x) => x.role === role)[nth];
      if (!o) return null;
      await api.demo!.signInAs({ officialId: o.id, idempotencyKey: key() });
      return o;
    },
    request: (input: Omit<RequestExportInput, "idempotencyKey"> & { idempotencyKey?: string }) =>
      api.requestExport({ idempotencyKey: key(), ...input }),
    /** A request, the wait, the download: the file's bytes. */
    async made(input: Omit<RequestExportInput, "idempotencyKey">) {
      const job = await t.request(input);
      t.advance(QUEUED_MS + RUNNING_MS + 1);
      const ready = await api.getExport({ exportId: job.exportId });
      expect(ready.state, JSON.stringify(ready)).toBe("ready");
      const download = await api.createExportDownload({
        exportId: job.exportId,
        idempotencyKey: key(),
      });
      const bytes = new Uint8Array(await (await fetchDownload(download)).arrayBuffer());
      return { job: ready, download, bytes };
    },
  };
  return t;
}

/** The text of bytes, the byte-order mark kept (a decoder drops it by default). */
const decode = (bytes: Uint8Array) => new TextDecoder("utf-8", { ignoreBOM: true }).decode(bytes);

/** A CSV file as rows of cells (the quoting this package writes is all it reads). */
function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  const body = text.replace(/^﻿/, "");
  for (let i = 0; i < body.length; i += 1) {
    const ch = body[i]!;
    if (quoted) {
      if (ch === '"' && body[i + 1] === '"') {
        cell += '"';
        i += 1;
      } else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ",") {
      row.push(cell);
      cell = "";
    } else if (ch === "\r" && body[i + 1] === "\n") {
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
      i += 1;
    } else cell += ch;
  }
  if (cell || row.length) {
    row.push(cell);
    rows.push(row);
  }
  return rows;
}

/** The entries of a zip with the store method: name and bytes, each checked against its CRC. */
function unzip(bytes: Uint8Array) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const entries: { name: string; data: Uint8Array; crcOk: boolean }[] = [];
  let at = 0;
  while (view.getUint32(at, true) === 0x04034b50) {
    const crc = view.getUint32(at + 14, true);
    const size = view.getUint32(at + 18, true);
    const nameLength = view.getUint16(at + 26, true);
    const name = decode(bytes.subarray(at + 30, at + 30 + nameLength));
    const data = bytes.subarray(at + 30 + nameLength, at + 30 + nameLength + size);
    entries.push({ name, data, crcOk: crc32(data) === crc });
    at += 30 + nameLength + size;
  }
  return entries;
}

describe("the exports registry", () => {
  it("lists the calls in the exports domain, the writes as writes and the reads as reads", () => {
    expect(OVERSIGHT_DOMAINS).toContain("exports");
    for (const m of ["requestExport", "getExport", "createExportDownload", "cancelExport"])
      expect(OVERSIGHT_METHOD_DOMAINS[m as keyof typeof OVERSIGHT_METHOD_DOMAINS]).toBe("exports");
    for (const w of ["requestExport", "createExportDownload", "cancelExport"])
      expect(OVERSIGHT_WRITES).toContain(w);
    expect(OVERSIGHT_WRITES).not.toContain("getExport");
    // The log is the one that exists: there is no second list of exports.
    expect(OVERSIGHT_METHOD_DOMAINS.listReportExports).toBe("reports");
    expect("listExports" in OVERSIGHT_METHOD_DOMAINS).toBe(false);
  });

  it("describes every surface: columns, whether it holds children, whether it is sensitive", () => {
    expect(Object.keys(EXPORT_SURFACES).sort()).toEqual([...EXPORT_SURFACE_IDS].sort());
    expect(EXPORT_SURFACES.export_safeguarding.sensitive).toBe(true);
    expect(EXPORT_SURFACES.export_roles.sensitive).toBe(true);
    expect(EXPORT_SURFACES.export_register.childrenFigures).toBe(true);
    expect(EXPORT_SURFACES.export_overview.childrenFigures).toBe(true);
    expect(EXPORT_SURFACES.export_national.childrenFigures).toBe(false);
    expect(DOWNLOAD_URL_SECONDS).toBe(300);
    expect(EXPORT_RETENTION_SECONDS).toBe(86_400);
  });
});

describe("the privacy guard of every file", () => {
  const floor = 6;
  const table = (cells: ExportTable["blocks"][number]["rows"], children = true): ExportTable => ({
    title: "t",
    blocks: [{ columns: [{ id: "a", label: "A", children }], rows: cells }],
  });
  const refusal = (t: ExportTable): unknown => {
    try {
      assertExportable(t, floor);
    } catch (e) {
      return e;
    }
    return null;
  };
  it("refuses an unbanded small count, a raw number about children and a reference to a child", () => {
    for (const bad of [
      table([[{ kind: "count", value: { kind: "value", n: 3 } }]]),
      table([[{ kind: "number", n: 12 }]]),
      table([[{ kind: "text", text: "ATH-•••• 7731" }]], false),
    ])
      expect(refusal(bad)).toMatchObject({
        code: "failed_precondition",
        reason: "suppression_violation",
      });
  });

  it("lets a cut count, a count at the floor, a rate and a banded count through", () => {
    assertExportable(
      table([
        [{ kind: "count", value: { kind: "suppressed", reason: "floor" } }],
        [{ kind: "count", value: { kind: "value", n: floor } }],
        [{ kind: "rate", value: { kind: "tooFew" } }],
        [{ kind: "safety", value: { kind: "band", band: "under", floor } }],
      ]),
      floor,
    );
    // A safety count is what the screen shows: exact from an office up.
    assertExportable(table([[{ kind: "safety", value: { kind: "exact", n: 2 } }]]), floor);
    expect(
      suppressionOf(
        table([
          [{ kind: "count", value: { kind: "suppressed", reason: "floor" } }],
          [{ kind: "count", value: { kind: "suppressed", reason: "secondary" } }],
        ]),
      ),
    ).toEqual({ underFloor: 1, hidden: 2 });
  });
});

describe.each(AUTHORITIES)("export jobs (%s)", (authorityId) => {
  it("walks queued, running, ready on the clock, with an etag and a time to wait", async () => {
    const t = make(authorityId);
    await t.official("chairman");
    const job = await t.request({ surface: "export_register", format: "csv" });
    expect(job).toMatchObject({
      state: "queued",
      surface: "export_register",
      format: "csv",
      etag: expect.any(String),
    });
    expect(job.retryAfterSeconds).toBeGreaterThanOrEqual(1);
    expect(job.file).toBeUndefined();
    const seen: ExportJob[] = [job];
    t.advance(QUEUED_MS + 1);
    seen.push(await t.api.getExport({ exportId: job.exportId }));
    expect(seen[1]!.state).toBe("running");
    expect(seen[1]!.retryAfterSeconds).toBeGreaterThanOrEqual(1);
    t.advance(RUNNING_MS);
    seen.push(await t.api.getExport({ exportId: job.exportId }));
    const ready = seen[2]!;
    expect(ready.state).toBe("ready");
    expect(ready.retryAfterSeconds).toBeUndefined();
    expect(ready.file).toMatchObject({
      contentType: "text/csv; charset=utf-8",
      rows: expect.any(Number),
    });
    expect(ready.file!.name).toMatch(/^register-\d{8}\.csv$/);
    // The etag moves with the state, and only then.
    expect(new Set(seen.map((j) => j.etag)).size).toBe(3);
    expect((await t.api.getExport({ exportId: job.exportId })).etag).toBe(ready.etag);
    // The file lives 24 hours from when it was made.
    expect(Date.parse(ready.expiresAt!) - t.clock.at).toBe(EXPORT_RETENTION_SECONDS * 1000 - 1);
  });

  it("replays requestExport on its key, writes one log line and one audit line", async () => {
    const t = make(authorityId);
    await t.official("chairman");
    const before = await t.api.listReportExports();
    const audits = (await t.api.listAuditEntries({ kind: "export", limit: 100 })).total;
    const input = { surface: "export_bands", format: "csv" as const, idempotencyKey: key() };
    const first = await t.api.requestExport(input);
    expect(await t.api.requestExport(input)).toEqual(first);
    const log = await t.api.listReportExports();
    expect(log.items.length).toBe(before.items.length + 1);
    expect(log.thisMonth).toBe(before.thisMonth + 1);
    expect(log.items[0]).toMatchObject({
      reportId: "export_bands",
      format: "csv",
      exportId: first.exportId,
      state: "queued",
    });
    // The sample lines of the log, and a file made on the device, have no job.
    expect(log.items.at(-1)!.exportId).toBeUndefined();
    const after = await t.api.listAuditEntries({ kind: "export", limit: 100 });
    expect(after.total).toBe(audits + 1);
    expect(after.items[0]!.what.key).toBe("exported_report");
    t.advance(QUEUED_MS + RUNNING_MS + 1);
    expect((await t.api.listReportExports()).items[0]).toMatchObject({
      state: "ready",
      expiresAt: expect.any(String),
    });
    // A recorded export (the file is the device's) stays what it was: a line and no job.
    const recorded = await t.api.recordReportExport({
      reportId: "export_bands",
      format: "csv",
      idempotencyKey: key(),
    });
    expect(recorded.exportId).toBeUndefined();
    expect((await t.api.listReportExports()).items[0]!.id).toBe(recorded.id);
  });

  it("makes every surface's file from the rows the screen shows, and none can hold a child", async () => {
    const t = make(authorityId);
    const made = new Map<string, string>();
    for (const surface of EXPORT_SURFACE_IDS) {
      let last: unknown;
      for (const role of ROLES) {
        if (!(await t.official(role))) continue;
        try {
          const filters: RequestExportInput["filters"] =
            surface === "export_compare"
              ? {
                  academyIds: (await t.api.listAcademies({ limit: 2 })).items.map(
                    (r) => r.academy.id,
                  ),
                }
              : undefined;
          const out = await t.made({ surface, format: "csv", ...(filters ? { filters } : {}) });
          const text = decode(out.bytes);
          // A byte-order mark, CRLF rows, a heading, and as many rows as the job says.
          expect(text.startsWith("﻿"), surface).toBe(true);
          const rows = parseCsv(text);
          expect(rows.length - 1, surface).toBe(out.job.file!.rows);
          expect(out.job.file!.size).toBe(out.bytes.length);
          expect(rows[0]!.every((h) => h.length > 0)).toBe(true);
          // No reference to a child, in any cell of any file.
          expect(text, surface).not.toMatch(/ATH-|•••/);
          made.set(surface, text);
          last = undefined;
          break;
        } catch (e) {
          last = e;
        }
      }
      expect(last, `${surface}: ${String(last)}`).toBeUndefined();
    }
    expect(made.size).toBe(EXPORT_SURFACE_IDS.length);
  });

  it("cuts a small count in the file as the screen cuts it, and never prints it", async () => {
    const t = make(authorityId);
    await t.official("chairman");
    const profile = (await t.api.getSession()).profile;
    const floor = Math.max(6, profile.minCount);
    // The register's athletes column: every number is at the floor or above, or the words.
    const register = parseCsv(
      decode((await t.made({ surface: "export_register", format: "csv" })).bytes),
    );
    const athletes = register[0]!.indexOf("Athletes");
    expect(athletes).toBeGreaterThanOrEqual(0);
    for (const row of register.slice(1)) {
      const cell = row[athletes]!;
      expect(cell === "" || cell === `Fewer than ${floor}` || Number(cell) >= floor, cell).toBe(
        true,
      );
    }
    // The overview's participation rows (counts of children): at the floor or above, or the words.
    const overview = parseCsv(
      decode((await t.made({ surface: "export_overview", format: "csv" })).bytes),
    );
    const value = overview[0]!.indexOf("Value");
    const children = overview.slice(1).filter((r) => r[0]!.startsWith("Participation"));
    expect(children.length).toBeGreaterThan(0);
    for (const row of children) {
      const cell = row[value]!;
      expect(/^\d+$/.test(cell) ? Number(cell) >= floor : true, `${row[1]}: ${cell}`).toBe(true);
    }
    // Where the screen cuts something the file says so, and the job counts what was cut.
    const job = (await t.made({ surface: "export_overview", format: "csv" })).job;
    expect(job.suppression).not.toBeNull();
    expect(job.suppression!.hidden).toBeGreaterThanOrEqual(job.suppression!.underFloor);
    expect(job.suppression!.hidden).toBe(
      overview.flat().filter((c) => c === `Fewer than ${floor}`).length,
    );
  });

  it("makes the catalogue reports as files too, small counts cut, in csv and as a workbook", async () => {
    const t = make(authorityId);
    await t.official("chairman");
    const floor = Math.max(6, (await t.api.getSession()).profile.minCount);
    for (const reportId of ["participation_sport_age", "retention_12_months", "girls_in_sport"]) {
      const csv = await t.made({ surface: reportId, format: "csv" });
      const rows = parseCsv(decode(csv.bytes));
      // Every whole number in a report of children is at the floor or above.
      for (const cell of rows.flat().filter((c) => /^\d+$/.test(c)))
        expect(Number(cell), `${reportId}: ${cell}`).toBeGreaterThanOrEqual(floor);
      expect(csv.job.suppression).not.toBeNull();
    }
    const card = (await t.api.listReports()).groups
      .flatMap((g) => g.reports)
      .find((r) => r.id === "licences_renewals")!;
    expect(card.formats).toContain("xlsx");
    const book = await t.made({ surface: "licences_renewals", format: "xlsx" });
    expect(book.job.file!.contentType).toContain("spreadsheetml");
    expect(decode(book.bytes.subarray(0, 2))).toBe("PK");
    const files = unzip(book.bytes);
    expect(files.map((f) => f.name)).toEqual([
      "[Content_Types].xml",
      "_rels/.rels",
      "xl/workbook.xml",
      "xl/_rels/workbook.xml.rels",
      "xl/worksheets/sheet1.xml",
    ]);
    expect(files.every((f) => f.crcOk)).toBe(true);
    const sheet = decode(files.find((f) => f.name === "xl/worksheets/sheet1.xml")!.data);
    expect(sheet.startsWith("<?xml")).toBe(true);
    expect(sheet).toContain("<sheetData>");
    expect(sheet).not.toMatch(/<f>/);
    expect(sheet).not.toMatch(/\b(ATH-)/);
  });

  it("makes every report of the catalogue as a file, none with a child or an uncut small count", async () => {
    const t = make(authorityId);
    const seen = new Set<string>();
    for (const role of ["chairman", "safeguarding_lead"]) {
      await t.official(role);
      const catalogue = await t.api.listReports();
      for (const card of [...catalogue.groups.flatMap((g) => g.reports), ...catalogue.composed]) {
        if (card.locked || seen.has(card.id)) continue;
        seen.add(card.id);
        const format = card.formats.includes("csv") ? "csv" : card.formats[0]!;
        const out = await t.made({ surface: card.id, format });
        const text = decode(out.bytes);
        expect(text, card.id).not.toMatch(/ATH-|•••/);
        expect(out.job.suppression === null, card.id).toBe(!card.childrenFigures);
      }
    }
    // Sixteen reports have a body and the minister's has its own call.
    expect(seen.size).toBeGreaterThanOrEqual(17);
  });

  it("makes a PDF a reader can open", async () => {
    const t = make(authorityId);
    await t.official("chairman");
    const pdf = await t.made({ surface: "export_national", format: "pdf" });
    const text = decode(pdf.bytes);
    expect(text.startsWith("%PDF-1.4")).toBe(true);
    expect(text.trimEnd().endsWith("%%EOF")).toBe(true);
    // The cross-reference table is where the trailer says it is.
    const at = Number(/startxref\n(\d+)\n%%EOF/.exec(text)![1]);
    expect(decode(pdf.bytes.subarray(at, at + 4))).toBe("xref");
    expect(pdf.job.file!.contentType).toBe("application/pdf");
  });

  it("refuses what the surface does not make, and says which field", async () => {
    const t = make(authorityId);
    await t.official("chairman");
    const ask = async (input: Omit<RequestExportInput, "idempotencyKey">) =>
      (await failure(() => t.request(input))) as {
        code: string;
        reason?: string;
        details: { field: string }[];
      };
    expect(await ask({ surface: "export_nothing", format: "csv" })).toMatchObject({
      code: "invalid_argument",
      reason: "unknown_surface",
    });
    // A surface made as CSV and PDF is not made as a workbook.
    expect(await ask({ surface: "export_register", format: "xlsx" })).toMatchObject({
      reason: "unsupported_format",
    });
    const filter = await ask({
      surface: "export_register",
      format: "csv",
      filters: { colour: "red" },
    });
    expect(filter).toMatchObject({ reason: "unknown_filter" });
    expect(filter.details[0]!.field).toBe("filters.colour");
    expect(
      await ask({ surface: "export_register", format: "csv", columns: ["academy", "shoe"] }),
    ).toMatchObject({
      reason: "unknown_column",
    });
    expect(
      await ask({ surface: "licences_renewals", format: "csv", columns: ["x"] }),
    ).toMatchObject({
      reason: "unknown_column",
    });
    expect(await ask({ surface: "export_register", format: "csv", language: "tlh" })).toMatchObject(
      {
        reason: "unknown_language",
      },
    );
    expect(await ask({ surface: "export_compare", format: "csv" })).toMatchObject({
      code: "invalid_argument",
    });
    // A report that is another role's.
    expect(await ask({ surface: "safeguarding_timeliness", format: "pdf" })).toMatchObject({
      code: "permission_denied",
    });
    await t.official("call_centre");
    expect(
      isApiError(
        await failure(() => t.request({ surface: "export_bands", format: "csv" })),
        "permission_denied",
      ),
    ).toBe(true);
  });

  it("picks the columns and their order", async () => {
    const t = make(authorityId);
    await t.official("chairman");
    const out = await t.made({
      surface: "export_register",
      format: "csv",
      columns: ["band", "academy"],
      filters: { band: "meets" },
    });
    const rows = parseCsv(decode(out.bytes));
    expect(rows[0]).toEqual(["Band", "Academy"]);
    expect(rows.slice(1).every((r) => r.length === 2 && r[0] === "Meets")).toBe(true);
    expect(rows.length - 1).toBe(out.job.file!.rows);
  });

  it("keeps a job its asker's, and gives a download that works five minutes", async () => {
    const t = make(authorityId);
    await t.official("chairman");
    const out = await t.made({ surface: "export_bands", format: "csv" });
    expect(out.download).toMatchObject({
      method: "GET",
      lastsSeconds: DOWNLOAD_URL_SECONDS,
      exportId: out.job.exportId,
      fileName: out.job.file!.name,
      size: out.job.file!.size,
      sha256: out.job.file!.sha256,
    });
    expect(out.download.url).not.toMatch(/^https?:/);
    const dl = await t.api.listAuditEntries({ kind: "export", limit: 5 });
    expect(dl.items[0]!.what.key).toBe("downloaded_export");
    t.advance(DOWNLOAD_URL_SECONDS * 1000 + 1);
    expect(await failure(() => fetchDownload(out.download))).toMatchObject({
      code: "permission_denied",
      reason: "expired",
    });
    // Another official cannot see, download or cancel it.
    await t.official("head_of_licensing");
    for (const run of [
      () => t.api.getExport({ exportId: out.job.exportId }),
      () => t.api.createExportDownload({ exportId: out.job.exportId, idempotencyKey: key() }),
      () => t.api.cancelExport({ exportId: out.job.exportId, idempotencyKey: key() }),
    ])
      expect(isApiError(await failure(run), "not_found")).toBe(true);
  });

  it("refuses a download before the file is ready and after it was cancelled", async () => {
    const t = make(authorityId);
    await t.official("chairman");
    const job = await t.request({ surface: "export_bands", format: "csv" });
    expect(
      await failure(() =>
        t.api.createExportDownload({ exportId: job.exportId, idempotencyKey: key() }),
      ),
    ).toMatchObject({ code: "failed_precondition", reason: "not_ready" });
    const cancelled = await t.api.cancelExport({ exportId: job.exportId, idempotencyKey: key() });
    expect(cancelled.state).toBe("cancelled");
    t.advance(QUEUED_MS + RUNNING_MS + 1);
    expect((await t.api.getExport({ exportId: job.exportId })).state).toBe("cancelled");
    expect(
      await failure(() =>
        t.api.createExportDownload({ exportId: job.exportId, idempotencyKey: key() }),
      ),
    ).toMatchObject({ reason: "cancelled" });
    // Cancelling again is a no-op; cancelling a finished job is refused.
    expect(
      (await t.api.cancelExport({ exportId: job.exportId, idempotencyKey: key() })).state,
    ).toBe("cancelled");
    const done = await t.made({ surface: "export_bands", format: "csv" });
    expect(
      await failure(() =>
        t.api.cancelExport({ exportId: done.job.exportId, idempotencyKey: key() }),
      ),
    ).toMatchObject({ code: "failed_precondition", reason: "already_done" });
    const audit = await t.api.listAuditEntries({ kind: "export", limit: 20 });
    expect(audit.items.some((a) => a.what.key === "cancelled_export")).toBe(true);
  });

  it("keeps the file for 24 hours and then it is gone", async () => {
    const t = make(authorityId);
    await t.official("chairman");
    const job = await t.request({ surface: "export_bands", format: "csv" });
    t.advance(EXPORT_RETENTION_SECONDS * 1000 + QUEUED_MS + RUNNING_MS);
    await t.official("chairman");
    const gone = await t.api.getExport({ exportId: job.exportId });
    expect(gone.state).toBe("expired");
    expect(gone.file).toBeUndefined();
    expect(
      await failure(() =>
        t.api.createExportDownload({ exportId: job.exportId, idempotencyKey: key() }),
      ),
    ).toMatchObject({ code: "failed_precondition", reason: "expired" });
    expect((await t.api.listReportExports()).items[0]!.state).toBe("expired");
  });

  it("fails a job that would be too large, and limits how many are open", async () => {
    const small = make(authorityId, { exportMaxRows: 2 });
    await small.official("chairman");
    const job = await small.request({ surface: "export_register", format: "csv" });
    small.advance(QUEUED_MS + RUNNING_MS + 1);
    const failed = await small.api.getExport({ exportId: job.exportId });
    expect(failed).toMatchObject({ state: "failed", reason: "too_many_rows" });
    expect(failed.file).toBeUndefined();
    expect(
      await failure(() =>
        small.api.createExportDownload({ exportId: job.exportId, idempotencyKey: key() }),
      ),
    ).toMatchObject({ reason: "failed" });

    const t = make(authorityId);
    await t.official("chairman");
    for (let i = 0; i < MAX_OPEN_EXPORTS; i += 1)
      await t.request({ surface: "export_bands", format: "csv" });
    const refused = (await failure(() =>
      t.request({ surface: "export_bands", format: "csv" }),
    )) as { code: string; reason: string; retryAfterSeconds?: number };
    expect(refused).toMatchObject({ code: "resource_exhausted", reason: "too_many_exports" });
    expect(refused.retryAfterSeconds).toBeGreaterThan(0);
    // Once they have run, the person may ask again.
    t.advance(QUEUED_MS + RUNNING_MS + 1);
    await t.request({ surface: "export_bands", format: "csv" });
  });

  it("makes the file again after a reload, from the job the demo kept", async () => {
    const map = new Map<string, string>();
    const storage: StorageLike = {
      getItem: (k) => map.get(k) ?? null,
      setItem: (k, v) => void map.set(k, v),
      removeItem: (k) => void map.delete(k),
    };
    const first = make(authorityId, { storage });
    await first.official("chairman");
    const job = await first.request({ surface: "export_bands", format: "csv" });
    first.advance(QUEUED_MS + RUNNING_MS + 1);
    const sha = (await first.api.getExport({ exportId: job.exportId })).file!.sha256;

    // The page reloads: same stored demo, same time, a new object store with no bytes.
    const clock = first.clock;
    const reloaded: OversightApi = createFixtureOversightApi({
      latencyMs: 0,
      authorityId,
      storage,
      clock: () => clock.at,
    });
    const download = await reloaded.createExportDownload({
      exportId: job.exportId,
      idempotencyKey: key(),
    });
    const bytes = new Uint8Array(await (await fetchDownload(download)).arrayBuffer());
    expect(bytes.length).toBe(download.size);
    expect(decode(bytes).startsWith("﻿")).toBe(true);
    expect(download.sha256).toBe(sha);
  });
});
