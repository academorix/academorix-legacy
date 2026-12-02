import { describe, expect, it } from "vitest";

import { createFixtureOversightApi } from "../core/fixture/index";
import { isApiError, OVERSIGHT_TEXT_KEYS } from "../index";

const AUTHORITIES = ["auth_nysa", "auth_cryso"] as const;

/** The exports of list and figure screens, as the app names them (`recordReportExport`). */
const SURFACES = [
  "export_register",
  "export_overview",
  "export_national",
  "export_compare",
  "export_corrective",
  "export_safeguarding",
  "export_rulebook",
  "export_roles",
  "export_approvals",
  "export_bands",
] as const;

const key = (() => {
  let n = 0;
  return () => `exports-test-${(n += 1)}`;
})();

function make(authorityId: string) {
  const api = createFixtureOversightApi({ latencyMs: 0, authorityId });
  return {
    api,
    async signInAs(role: string) {
      const official = (await api.demo!.listDemoOfficials()).find((o) => o.role === role);
      if (!official) throw new Error(`no sample official with role ${role}`);
      await api.demo!.signInAs({ officialId: official.id, idempotencyKey: key() });
      return official;
    },
  };
}

const failure = async (run: () => Promise<unknown>) => {
  try {
    await run();
  } catch (error) {
    return error;
  }
  throw new Error("expected the call to fail");
};

const listed = OVERSIGHT_TEXT_KEYS.auditText as readonly string[];

/*
 * EXPORTS of list and figure screens (boards CcRegister, CcOverview, CcNational, CcCompare,
 * CcCorrective, CcSafeguarding, CcRulebook, CcRolesP1, CcApprovalChain): each screen's Export
 * records one line in the record of exports and one line in the audit log, through the same call
 * as a catalogue report. The demo makes no file on the server.
 */
describe.each(AUTHORITIES)("screen exports (%s)", (authorityId) => {
  it("records each export in the exports log and in the audit log, newest first", async () => {
    const { api, signInAs } = make(authorityId);
    await signInAs("chairman");
    const exportsBefore = await api.listReportExports();
    const catalogueBefore = await api.listReports();
    const auditBefore = (await api.listAuditEntries({ kind: "export", limit: 100 })).total;

    for (const [i, reportId] of SURFACES.entries()) {
      const line = await api.recordReportExport({
        reportId,
        format: "csv",
        idempotencyKey: key(),
      });
      expect(line).toMatchObject({ reportId, titleKey: reportId, format: "csv" });

      const log = await api.listReportExports();
      expect(log.items[0]!.id).toBe(line.id);
      expect(log.thisMonth).toBe(exportsBefore.thisMonth + i + 1);

      const audit = await api.listAuditEntries({ kind: "export", limit: 100 });
      expect(audit.total).toBe(auditBefore + i + 1);
      const entry = audit.items[0]!;
      expect(entry.kind).toBe("export");
      expect(entry.what).toEqual({
        key: "exported_report",
        params: { report: reportId, format: "CSV" },
      });
      expect(entry.academy).toEqual({ kind: "all" });
      expect(entry.reference).toMatch(/^EXP-2026-\d{4}$/);
      // Every sentence the line holds is one the app has words for.
      expect(listed).toContain(entry.what.key);
      expect(listed).toContain(entry.detail!.key);
    }

    // The catalogue is the same: a screen's export is not a report card.
    const catalogueAfter = await api.listReports();
    expect(catalogueAfter.counts.reports).toBe(catalogueBefore.counts.reports);
    expect(catalogueAfter.groups.flatMap((g) => g.reports).map((r) => r.id)).not.toContain(
      "export_register",
    );
  });

  it("says what each export holds: small cells cut, nothing about children, or counts and times only", async () => {
    const { api, signInAs } = make(authorityId);
    await signInAs("chairman");
    const detailOf = async (reportId: string) => {
      await api.recordReportExport({ reportId, format: "csv", idempotencyKey: key() });
      return (await api.listAuditEntries({ kind: "export", limit: 1 })).items[0]!.detail!.key;
    };
    expect(await detailOf("export_register")).toBe("export_small_cells_cut");
    expect(await detailOf("export_roles")).toBe("export_no_children");
    expect(await detailOf("export_safeguarding")).toBe("export_counts_and_times");

    const log = await api.listReportExports();
    const byId = (id: string) => log.items.find((l) => l.reportId === id)!;
    expect(byId("export_register").suppression).not.toBeNull();
    expect(byId("export_roles").suppression).toBeNull();
    // A safeguarding export holds no figure about children and names no academy or person.
    expect(byId("export_safeguarding").suppression).toBeNull();
    const audit = await api.listAuditEntries({ kind: "export", limit: 1 });
    expect(JSON.stringify(audit.items[0])).not.toMatch(/ATH-|"kind":"one"/);
  });

  it("answers the same line to the same key, refuses a format it is not made in and an unknown screen", async () => {
    const { api, signInAs } = make(authorityId);
    await signInAs("chairman");
    const k = key();
    const first = await api.recordReportExport({
      reportId: "export_national",
      format: "csv",
      idempotencyKey: k,
    });
    const again = await api.recordReportExport({
      reportId: "export_national",
      format: "csv",
      idempotencyKey: k,
    });
    expect(again.id).toBe(first.id);
    const log = await api.listReportExports();
    expect(log.items.filter((l) => l.reportId === "export_national")).toHaveLength(1);

    // The print page of a screen is recorded as a PDF, with the same suppression note as the CSV.
    const printed = await api.recordReportExport({
      reportId: "export_register",
      format: "pdf",
      idempotencyKey: key(),
    });
    expect(printed).toMatchObject({ reportId: "export_register", format: "pdf" });
    for (const format of ["xlsx", "docx"] as const) {
      const refused = await failure(() =>
        api.recordReportExport({
          reportId: "export_register",
          format: format as never,
          idempotencyKey: key(),
        }),
      );
      expect(isApiError(refused, "invalid_argument")).toBe(true);
    }
    expect(
      isApiError(
        await failure(() =>
          api.recordReportExport({
            reportId: "export_nothing",
            format: "csv",
            idempotencyKey: key(),
          }),
        ),
        "not_found",
      ),
    ).toBe(true);
  });

  it("refuses a role that may not export, and writes nothing", async () => {
    const { api, signInAs } = make(authorityId);
    await signInAs("inspector");
    expect(
      isApiError(
        await failure(() =>
          api.recordReportExport({
            reportId: "export_register",
            format: "csv",
            idempotencyKey: key(),
          }),
        ),
        "permission_denied",
      ),
    ).toBe(true);
    await signInAs("chairman");
    const log = await api.listReportExports();
    expect(log.items.some((l) => l.reportId === "export_register")).toBe(false);
  });

  it("forgets the demo's exports and their audit lines on reset", async () => {
    const { api, signInAs } = make(authorityId);
    await signInAs("chairman");
    const exportsBefore = (await api.listReportExports()).items.length;
    const auditBefore = (await api.listAuditEntries({ limit: 100 })).total;
    await api.recordReportExport({
      reportId: "export_overview",
      format: "csv",
      idempotencyKey: key(),
    });
    expect((await api.listReportExports()).items).toHaveLength(exportsBefore + 1);
    expect((await api.listAuditEntries({ limit: 100 })).total).toBe(auditBefore + 1);

    await api.demo!.resetDemoData({ idempotencyKey: key() });
    await signInAs("chairman");
    expect((await api.listReportExports()).items).toHaveLength(exportsBefore);
    expect((await api.listAuditEntries({ limit: 100 })).total).toBe(auditBefore);
  });
});
