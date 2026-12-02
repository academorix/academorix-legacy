import { describe, expect, it } from "vitest";

import { AUTHORITIES, failure, key, makeAuth, reasonOf } from "../testing/auth-test-kit";
import { SCAN_MS } from "../core/fixture/files";
import {
  isApiError,
  isUnauthenticated,
  OVERSIGHT_METHOD_DOMAINS,
  OVERSIGHT_WRITES,
  PORTAL_REPORT_REFUSALS,
  sha256Hex,
  uploadBytes,
  type PortalCase,
  type PortalSignInStep,
} from "../index";

/*
 * PORTAL appeals and typed report errors (apps/academorix/docs/src/internal/specs/oversight-api.md, PORTAL): the academy files
 * its appeal through its own portal session, and a refused report says which field, row and column.
 */

type T = ReturnType<typeof makeAuth>;
const GROUNDS =
  "The coach's check was sent on time and the record of it is attached to this appeal.";

async function signInPortal(t: T, academyId: string) {
  // Sign-ins are limited to ten a minute: the clock moves on between the test's many.
  t.advance(13_000);
  const begun = (await t.api.beginPortalSignIn()) as Extract<PortalSignInStep, { step: "handoff" }>;
  const back = await t.api.demo!.answerAsIdentityProvider({
    state: begun.state,
    academyId,
    role: "owner",
    idempotencyKey: key(),
  });
  const done = await t.api.completePortalSignIn(back);
  expect(done.step).toBe("signed_in");
}

/** The first academy that can sign in and has a case it may appeal (and one that has none). */
async function academies(t: T) {
  const viewers = (await t.api.demo!.listAcademyViewers()).filter((v) => v.role === "owner");
  const found: { academyId: string; appealable?: PortalCase; other?: PortalCase }[] = [];
  for (const v of viewers) {
    await signInPortal(t, v.academyId);
    const { items: cases } = await t.api.listPortalCases();
    found.push({
      academyId: v.academyId,
      appealable: cases.find((c) => c.appealable !== null),
      other: cases.find((c) => c.appealable === null),
    });
  }
  return found;
}

async function upload(t: T, name: string, text: string) {
  const bytes = new TextEncoder().encode(text);
  const ticket = await t.api.createUpload({
    purpose: "appeal_document",
    fileName: name,
    contentType: "application/pdf",
    size: bytes.length,
    sha256: sha256Hex(bytes),
    idempotencyKey: key(),
  });
  await uploadBytes(ticket, new Blob([bytes as BlobPart]));
  const file = await t.api.completeUpload({ uploadId: ticket.uploadId, idempotencyKey: key() });
  t.advance(SCAN_MS + 1);
  return t.api.getFile({ fileId: file.fileId });
}

describe.each(AUTHORITIES)("the academy's own appeal (%s)", (authorityId) => {
  it("is in the portal domain; the filing is a write", () => {
    for (const m of ["listPortalCases", "fileAppealAsAcademy", "getPortalAppeal"] as const)
      expect(OVERSIGHT_METHOD_DOMAINS[m]).toBe("portal");
    expect(OVERSIGHT_WRITES).toContain("fileAppealAsAcademy");
    expect(OVERSIGHT_WRITES).not.toContain("listPortalCases");
    expect(OVERSIGHT_WRITES).not.toContain("getPortalAppeal");
    expect(OVERSIGHT_WRITES).toContain("fileAppeal");
  });

  it("needs the academy's own portal session", async () => {
    const t = makeAuth(authorityId);
    for (const run of [
      () => t.api.listPortalCases(),
      () => t.api.getPortalAppeal({ caseId: "CC-2026-027" }),
      () =>
        t.api.fileAppealAsAcademy({
          caseId: "CC-2026-027",
          grounds: GROUNDS,
          idempotencyKey: key(),
        }),
    ])
      expect(isUnauthenticated(await failure(run))).toBe(true);
    // An official's session is not the academy's.
    await t.signInAs("head_of_licensing");
    expect(isUnauthenticated(await failure(() => t.api.listPortalCases()))).toBe(true);
  });

  it("pages the academy's cases by cursor: one at a time they add up to the whole list", async () => {
    const t = makeAuth(authorityId);
    const viewers = (await t.api.demo!.listAcademyViewers()).filter((v) => v.role === "owner");
    for (const v of viewers) {
      await signInPortal(t, v.academyId);
      const whole = await t.api.listPortalCases({ limit: 100 });
      expect(whole.items).toHaveLength(whole.total);
      expect(whole.nextCursor).toBeUndefined();
      const walked: string[] = [];
      let cursor: string | undefined;
      for (let pages = 0; pages < whole.total + 1; pages += 1) {
        const page = await t.api.listPortalCases({ limit: 1, ...(cursor ? { cursor } : {}) });
        expect(page.total).toBe(whole.total);
        expect(page.items.length).toBeLessThanOrEqual(1);
        walked.push(...page.items.map((c) => c.caseId));
        cursor = page.nextCursor;
        if (cursor === undefined) break;
      }
      expect(walked).toEqual(whole.items.map((c) => c.caseId));
    }
  });

  it("lists the academy's own cases only, and files an appeal once, with its documents", async () => {
    const t = makeAuth(authorityId);
    const all = await academies(t);
    const mine = all.find((a) => a.appealable);
    expect(mine, "a sample academy with an appealable case").toBeDefined();
    const target = mine!.appealable!;
    await signInPortal(t, mine!.academyId);
    const listed = (await t.api.listPortalCases()).items;
    expect(listed.find((c) => c.caseId === target.caseId)!.appealable).toMatchObject({
      open: true,
    });
    // Another academy cannot read this case or file against it: the same answer as an unknown case.
    const stranger = all.find((a) => a.academyId !== mine!.academyId)!;
    await signInPortal(t, stranger.academyId);
    for (const run of [
      () => t.api.getPortalAppeal({ caseId: target.caseId }),
      () =>
        t.api.fileAppealAsAcademy({
          caseId: target.caseId,
          grounds: GROUNDS,
          idempotencyKey: key(),
        }),
    ])
      expect(isApiError(await failure(run), "not_found")).toBe(true);

    await signInPortal(t, mine!.academyId);
    const doc = await upload(t, "check.pdf", "%PDF the coach's check");
    expect(doc.scanState).toBe("clean");
    const k = key();
    const filed = await t.api.fileAppealAsAcademy({
      caseId: target.caseId,
      grounds: GROUNDS,
      documentFileIds: [doc.fileId],
      idempotencyKey: k,
    });
    expect(filed).toMatchObject({ caseId: target.caseId, grounds: { text: GROUNDS } });
    expect(["in_progress", "late_waiting"]).toContain(filed.status);
    expect(filed.documents).toHaveLength(1);
    expect(filed.documents[0]).toMatchObject({ fileId: doc.fileId, fileName: "check.pdf" });
    // The academy reads its own view: no committee, no recorder, no confirmations.
    expect(Object.keys(filed)).not.toEqual(expect.arrayContaining(["committee"]));
    expect(JSON.stringify(filed)).not.toMatch(/committee|recordedBy|confirmations/);
    expect(filed.decision).toBeNull();
    // A replay on the same key answers the first filing; a second filing on a new key is refused.
    expect(
      await t.api.fileAppealAsAcademy({
        caseId: target.caseId,
        grounds: GROUNDS,
        documentFileIds: [doc.fileId],
        idempotencyKey: k,
      }),
    ).toEqual(filed);
    expect(
      reasonOf(
        await failure(() =>
          t.api.fileAppealAsAcademy({
            caseId: target.caseId,
            grounds: GROUNDS,
            idempotencyKey: key(),
          }),
        ),
      ),
    ).toBe("appeal_exists");
    expect(await t.api.getPortalAppeal({ caseId: target.caseId })).toEqual(filed);
    expect(
      (await t.api.listPortalCases()).items.find((c) => c.caseId === target.caseId)!.appeal,
    ).toMatchObject({
      status: filed.status,
    });

    // The authority's committee sees the academy's filing.
    await t.signInAs("head_of_licensing");
    const official = await t.api.getAppeal({ caseId: target.caseId });
    expect(official.grounds.text).toBe(GROUNDS);
    expect(official.documents[0]!.fileId).toBe(doc.fileId);
  });

  it("refuses short grounds, a person in them, too many or unknown files, and a case with no step to appeal", async () => {
    const t = makeAuth(authorityId);
    const all = await academies(t);
    const mine = all.find((a) => a.appealable)!;
    await signInPortal(t, mine.academyId);
    const caseId = mine.appealable!.caseId;
    expect(
      isApiError(
        await failure(() =>
          t.api.fileAppealAsAcademy({ caseId, grounds: "too short", idempotencyKey: key() }),
        ),
        "invalid_argument",
      ),
    ).toBe(true);
    expect(
      reasonOf(
        await failure(() =>
          t.api.fileAppealAsAcademy({
            caseId,
            grounds: "The decision was wrong about ATH-•••• 7731 and his phone 0501234567 here.",
            idempotencyKey: key(),
          }),
        ),
      ),
    ).toBe("person_in_text");
    const six = Array.from({ length: 6 }, (_, i) => `fil_${i}`);
    expect(
      isApiError(
        await failure(() =>
          t.api.fileAppealAsAcademy({
            caseId,
            grounds: GROUNDS,
            documentFileIds: six,
            idempotencyKey: key(),
          }),
        ),
        "invalid_argument",
      ),
    ).toBe(true);
    expect(
      isApiError(
        await failure(() =>
          t.api.fileAppealAsAcademy({
            caseId,
            grounds: GROUNDS,
            documentFileIds: ["fil_nope"],
            idempotencyKey: key(),
          }),
        ),
        "not_found",
      ),
    ).toBe(true);
    const stuckAppeals = all.filter((a) => a.other).slice(0, 1);
    for (const stuck of stuckAppeals) {
      await signInPortal(t, stuck.academyId);
      const e = await failure(() =>
        t.api.fileAppealAsAcademy({
          caseId: stuck.other!.caseId,
          grounds: GROUNDS,
          idempotencyKey: key(),
        }),
      );
      expect(["step_not_appealable", "case_closed", "appeal_exists"]).toContain(reasonOf(e));
    }
  });
});

describe.each(AUTHORITIES)("the portal's report refusals (%s)", (authorityId) => {
  async function report(t: T) {
    const form = await t.api.getPortalReportForm();
    return {
      form,
      base: {
        athletes: { rows: form.athletes.rows.map((r) => ({ ...r })), total: form.athletes.total },
        staff: form.staff,
        incidents: form.incidents.byKind,
        declaration: { confirmed: true as const, signedBy: form.declaration.signer.en },
      },
    };
  }
  async function csv(t: T, name: string, text: string) {
    const bytes = new TextEncoder().encode(text);
    const ticket = await t.api.createUpload({
      purpose: "portal_import",
      fileName: name,
      contentType: "text/csv",
      size: bytes.length,
      sha256: sha256Hex(bytes),
      idempotencyKey: key(),
    });
    await uploadBytes(ticket, new Blob([bytes as BlobPart]));
    const file = await t.api.completeUpload({ uploadId: ticket.uploadId, idempotencyKey: key() });
    t.advance(SCAN_MS + 1);
    return t.api.getFile({ fileId: file.fileId });
  }
  const details = (e: unknown) =>
    (e as { details: { field: string; reason?: string; row?: number; column?: string }[] }).details;

  it("lists the four reasons", () => {
    expect(PORTAL_REPORT_REFUSALS).toEqual([
      "names_not_accepted",
      "bad_header",
      "duplicate_rows",
      "out_of_period",
    ]);
  });

  it("names the column and the row of a header that could hold a name", async () => {
    const t = makeAuth(authorityId);
    const { base } = await report(t);
    const file = await csv(
      t,
      "names.csv",
      "player_name,sport,age_band,girls,boys\nx,football,u8,1,2\n",
    );
    const e = await failure(() =>
      t.api.submitPortalReport({ ...base, importFileId: file.fileId, idempotencyKey: key() }),
    );
    expect(isApiError(e, "failed_precondition")).toBe(true);
    expect(reasonOf(e)).toBe("names_not_accepted");
    expect(details(e)[0]).toEqual({
      field: "importFileId",
      message: "A column of the file could hold a name.",
      reason: "names_not_accepted",
      row: 1,
      column: "player_name",
    });
  });

  it("names each column a header lacks or does not know", async () => {
    const t = makeAuth(authorityId);
    const { base } = await report(t);
    const file = await csv(t, "head.csv", "sport,age_band,girls,coach_notes\nfootball,u8,1,2\n");
    const e = await failure(() =>
      t.api.submitPortalReport({ ...base, importFileId: file.fileId, idempotencyKey: key() }),
    );
    expect(isApiError(e, "invalid_argument")).toBe(true);
    expect(reasonOf(e)).toBe("bad_header");
    expect(details(e).map((d) => [d.reason, d.row, d.column])).toEqual([
      ["bad_header", 1, "boys"],
      ["bad_header", 1, "coach_notes"],
    ]);
  });

  it("names the line of a row that is there twice and of a row outside the period", async () => {
    const t = makeAuth(authorityId);
    const { base, form } = await report(t);
    const dup = await csv(
      t,
      "dup.csv",
      "sport,age_band,girls,boys\nfootball,u8,1,2\nfootball,8_11,3,4\nfootball,u8,5,6\n",
    );
    const e = await failure(() =>
      t.api.submitPortalReport({ ...base, importFileId: dup.fileId, idempotencyKey: key() }),
    );
    expect(reasonOf(e)).toBe("duplicate_rows");
    expect(details(e)).toEqual([
      expect.objectContaining({
        field: "importFileId",
        reason: "duplicate_rows",
        row: 4,
        column: "sport",
      }),
    ]);
    const old = await csv(
      t,
      "old.csv",
      `sport,age_band,girls,boys,period\nfootball,u8,1,2,2026-06-30\nfootball,8_11,3,4,${form.period.from}\n`,
    );
    const late = await failure(() =>
      t.api.submitPortalReport({ ...base, importFileId: old.fileId, idempotencyKey: key() }),
    );
    expect(reasonOf(late)).toBe("out_of_period");
    expect(details(late)).toEqual([
      expect.objectContaining({ reason: "out_of_period", row: 2, column: "period" }),
    ]);
  });

  it("types a repeated row of the table, and a period that is not the form's", async () => {
    const t = makeAuth(authorityId);
    const { base, form } = await report(t);
    const rows = [...base.athletes.rows, { ...base.athletes.rows[0]! }];
    const twice = await failure(() =>
      t.api.submitPortalReport({
        ...base,
        athletes: { rows, total: rows.reduce((n, r) => n + r.girls + r.boys, 0) },
        idempotencyKey: key(),
      }),
    );
    expect(reasonOf(twice)).toBe("duplicate_rows");
    expect(details(twice).find((d) => d.reason === "duplicate_rows")).toMatchObject({
      field: `athletes.rows[${rows.length - 1}]`,
      row: rows.length,
    });
    const out = await failure(() =>
      t.api.submitPortalReport({
        ...base,
        period: { from: "2026-01-01", to: "2026-03-31" },
        idempotencyKey: key(),
      }),
    );
    expect(isApiError(out, "invalid_argument")).toBe(true);
    expect(reasonOf(out)).toBe("out_of_period");
    expect(details(out)[0]).toMatchObject({ field: "period", reason: "out_of_period" });
    // The form's own period is accepted.
    const receipt = await t.api.submitPortalReport({
      ...base,
      period: form.period,
      idempotencyKey: key(),
    });
    expect(receipt.status).toBe("in_review");
  });
});
