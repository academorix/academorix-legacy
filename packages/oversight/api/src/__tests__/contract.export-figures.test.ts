import { describe, expect, it } from "vitest";

import { QUEUED_MS, RUNNING_MS } from "../core/fixture/exports";
import { createFixtureOversightApi } from "../core/fixture/index";
import { SURFACE_EXPORTS } from "../core/fixture/surface-exports";
import {
  ACADEMY_EXPORT_SURFACE_IDS,
  EXPORT_SURFACES,
  EXPORT_SURFACE_IDS,
  fetchDownload,
  isApiError,
  MAX_OPEN_EXPORTS,
  OVERSIGHT_METHOD_DOMAINS,
  OVERSIGHT_WRITES,
  REPORT_EXPORT_FILTERS,
  type RequestExportInput,
} from "../index";
import { collectMembers } from "../core/fixture/access";

/*
 * Exports of a figure's own table (the overview's Scores by office and Trend), the filters a screen
 * carries into an export (the officials list's, a catalogue report's scope), and the academy's own export
 * of its log of openings. Both sample authorities; the fixture's clock moves when the test says.
 */

const AUTHORITIES = ["auth_nysa", "auth_cryso"] as const;
const key = (() => {
  let n = 0;
  return () => `export-figures-test-${(n += 1)}`;
})();

const failure = async (run: () => Promise<unknown>) => {
  try {
    await run();
  } catch (error) {
    return error;
  }
  throw new Error("expected the call to fail");
};

function make(authorityId: string) {
  const clock = { at: Date.parse("2026-11-14T12:00:00Z") };
  const api = createFixtureOversightApi({ latencyMs: 0, authorityId, clock: () => clock.at });
  const t = {
    api,
    advance: (ms: number) => (clock.at += ms),
    async official(role: string) {
      const o = (await api.demo!.listDemoOfficials()).find((x) => x.role === role)!;
      await api.demo!.signInAs({ officialId: o.id, idempotencyKey: key() });
      return o;
    },
    async academy(index = 0) {
      const owners = (await api.demo!.listAcademyViewers()).filter((v) => v.role === "owner");
      const pick = owners[index]!;
      await api.demo!.signInAsAcademy({
        academyId: pick.academyId,
        role: "owner",
        idempotencyKey: key(),
      });
      return pick;
    },
    /** A request, the wait, the download: the file as rows of cells (no cell of ours holds a comma or a break). */
    async made(input: Omit<RequestExportInput, "idempotencyKey">) {
      const job = await api.requestExport({ idempotencyKey: key(), ...input });
      t.advance(QUEUED_MS + RUNNING_MS + 1);
      return t.fileOf(job.exportId);
    },
    async fileOf(exportId: string) {
      const ready = await api.getExport({ exportId });
      expect(ready.state, JSON.stringify(ready)).toBe("ready");
      const download = await api.createExportDownload({ exportId, idempotencyKey: key() });
      const bytes = new Uint8Array(await (await fetchDownload(download)).arrayBuffer());
      const text = new TextDecoder("utf-8", { ignoreBOM: true }).decode(bytes);
      const lines = text.replace(/^﻿/, "").trimEnd().split("\r\n");
      return { job: ready, text, head: lines[0]!.split(","), rows: lines.slice(1) };
    },
  };
  return t;
}

describe("the surfaces of the overview's figures", () => {
  it("are described, recorded as surfaces and take the page's scope and period", () => {
    for (const id of ["export_overview_offices", "export_overview_trend"] as const) {
      expect(EXPORT_SURFACE_IDS).toContain(id);
      expect(EXPORT_SURFACES[id]).toMatchObject({
        childrenFigures: false,
        sensitive: false,
        filters: ["scope", "period"],
      });
      expect(SURFACE_EXPORTS.some((s) => s.id === id)).toBe(true);
    }
    expect(EXPORT_SURFACES.export_overview.filters).toContain("period");
    expect(EXPORT_SURFACES.export_bands.filters).toContain("period");
    expect(EXPORT_SURFACES.export_roles.filters).toEqual(["state", "source", "q"]);
    expect(REPORT_EXPORT_FILTERS["cases_enforcement"]).toEqual(["scope"]);
    expect(OVERSIGHT_METHOD_DOMAINS.requestOpeningsExport).toBe("exports");
    expect(OVERSIGHT_WRITES).toContain("requestOpeningsExport");
    expect(ACADEMY_EXPORT_SURFACE_IDS).toEqual(["academy_openings"]);
  });
});

describe.each(AUTHORITIES)("a figure's own export (%s)", (authorityId) => {
  it("Scores by office exports one row per office with its median and bins, as the overview shows them", async () => {
    const t = make(authorityId);
    await t.official("chairman");
    const overview = await t.api.getOverview();
    const file = await t.made({ surface: "export_overview_offices", format: "csv" });
    expect(file.rows).toHaveLength(overview.scoresByOffice.length);
    expect(file.job.file!.rows).toBe(overview.scoresByOffice.length);
    expect(file.head).toHaveLength(EXPORT_SURFACES.export_overview_offices.columns.length);
    const first = overview.scoresByOffice[0]!;
    expect(file.rows[0]!.split(",").slice(-7)).toEqual(first.histogram.map(String));
    expect(file.rows[0]!).toContain(String(first.median));
    expect(file.job.suppression).toBeNull();
    // It is that figure's table and not the whole overview file.
    const whole = await t.made({ surface: "export_overview", format: "csv" });
    expect(whole.text).not.toBe(file.text);
    expect(file.text).not.toMatch(/ATH-|•••/);
  });

  it("a figure of one office carries that office, and the page's period reaches the trend", async () => {
    const t = make(authorityId);
    await t.official("chairman");
    const overview = await t.api.getOverview();
    const office = overview.scoresByOffice[1]!.officeId;
    const one = await t.made({
      surface: "export_overview_offices",
      format: "csv",
      filters: { scope: office },
    });
    expect(one.rows).toHaveLength(1);
    const trend = await t.made({ surface: "export_overview_trend", format: "csv" });
    expect(trend.rows).toHaveLength(overview.trend.length);
    const year = await t.made({
      surface: "export_overview_trend",
      format: "csv",
      filters: { period: "year" },
    });
    expect(year.rows).toHaveLength((await t.api.getOverview({ period: "year" })).trend.length);
    expect(year.rows.length).toBeGreaterThan(trend.rows.length);
  });

  it("refuses a filter the surface does not have, a period that is not one and a scope outside reach", async () => {
    const t = make(authorityId);
    await t.official("chairman");
    const surface = "export_overview_trend";
    const unknown: RequestExportInput["filters"][] = [{ colour: "red" }, { sport: "karate" }];
    for (const filters of unknown)
      expect(
        await failure(() =>
          t.api.requestExport({ surface, format: "csv", filters, idempotencyKey: key() }),
        ),
      ).toMatchObject({ code: "invalid_argument", reason: "unknown_filter" });
    expect(
      await failure(() =>
        t.api.requestExport({
          surface,
          format: "csv",
          filters: { period: "decade" },
          idempotencyKey: key(),
        }),
      ),
    ).toMatchObject({ code: "invalid_argument" });
    expect(isApiError(await failure(() => t.api.getOverview({ period: "decade" as never })))).toBe(
      true,
    );
    expect(
      isApiError(
        await failure(() =>
          t.api.requestExport({
            surface,
            format: "csv",
            filters: { scope: "nowhere" },
            idempotencyKey: key(),
          }),
        ),
        "not_found",
      ),
    ).toBe(true);
  });
});

describe.each(AUTHORITIES)("filters a screen carries into an export (%s)", (authorityId) => {
  it("narrows a catalogue report to an office, as the report read does, and refuses any other key", async () => {
    const t = make(authorityId);
    await t.official("chairman");
    const office = (await t.api.getOverview()).scoresByOffice[0]!.officeId;
    for (const surface of Object.keys(REPORT_EXPORT_FILTERS)) {
      let allowed = true;
      try {
        await t.api.getReport({ reportId: surface });
      } catch {
        allowed = false;
      }
      if (!allowed) continue;
      const narrowed = await t.api.getReport({ reportId: surface, scope: office });
      const everything = await t.api.getReport({ reportId: surface });
      const file = await t.made({ surface, format: "csv", filters: { scope: office } });
      const whole = await t.made({ surface, format: "csv" });
      // The cases and the participation reports are made of figures that move with the place.
      const moves = ["cases_enforcement", "participation_sport_age"].includes(surface);
      expect(moves ? JSON.stringify(narrowed) : "-", surface).not.toBe(JSON.stringify(everything));
      expect(moves ? file.text : "-", surface).not.toBe(whole.text);
      expect(file.text, surface).not.toMatch(/ATH-|•••/);
      expect(
        await failure(() =>
          t.api.requestExport({
            surface,
            format: "csv",
            filters: { sport: "karate" },
            idempotencyKey: key(),
          }),
        ),
      ).toMatchObject({ reason: "unknown_filter" });
    }
    // A report that takes no filter says so, on the export and on the read.
    expect(
      await failure(() =>
        t.api.requestExport({
          surface: "licences_renewals",
          format: "csv",
          filters: { scope: office },
          idempotencyKey: key(),
        }),
      ),
    ).toMatchObject({ reason: "unknown_filter" });
    expect(
      await failure(() => t.api.getReport({ reportId: "licences_renewals", scope: office })),
    ).toMatchObject({ code: "invalid_argument", reason: "unknown_filter" });
    expect(
      isApiError(
        await failure(() =>
          t.api.getReport({ reportId: "cases_enforcement", scope: "area_nowhere" }),
        ),
        "not_found",
      ),
    ).toBe(true);
  });

  it("exports the officials the list's filters match, every one and not the page shown", async () => {
    const t = make(authorityId);
    await t.official("head_of_licensing");
    const everyone = await collectMembers(t.api);
    const blocked = everyone.filter((o) => o.blocked).length;
    const file = await t.made({
      surface: "export_roles",
      format: "csv",
      filters: { state: "blocked" },
    });
    expect(file.rows).toHaveLength(blocked);
    expect(blocked).toBeLessThan(everyone.length);
    const all = await t.made({ surface: "export_roles", format: "csv" });
    expect(all.rows).toHaveLength(everyone.length);
    const bySource = await t.made({
      surface: "export_roles",
      format: "csv",
      filters: { source: "scim" },
    });
    expect(bySource.rows).toHaveLength(everyone.filter((o) => o.source === "scim").length);
  });
});

describe.each(AUTHORITIES)(
  "the academy's own export of its log of openings (%s)",
  (authorityId) => {
    it("holds the whole log, not the lines the page shows, as adults only", async () => {
      const t = make(authorityId);
      await t.academy(0);
      const share = await t.api.getWhatWeShare();
      expect(share.openings.shown.length).toBeLessThan(share.openings.total);
      const job = await t.api.requestOpeningsExport({ format: "csv", idempotencyKey: key() });
      expect(job).toMatchObject({ surface: "academy_openings", format: "csv", suppression: null });
      expect(job.state).toBe("queued");
      t.advance(QUEUED_MS + RUNNING_MS + 1);
      const file = await t.fileOf(job.exportId);
      expect(file.job.file!.rows).toBe(share.openings.total);
      expect(file.rows).toHaveLength(share.openings.total);
      expect(file.head).toEqual(["Official", "Role", "Office", "When", "What", "Reason"]);
      // The lines the page shows are in the file, and no child is.
      for (const o of share.openings.shown) expect(file.text).toContain(o.official.name.en);
      expect(file.text).not.toMatch(/ATH-|•••/);
      expect(file.text).not.toMatch(/\d{6,}/);
    });

    it("is the academy's alone: no other academy and no official reads, downloads or stops it", async () => {
      const t = make(authorityId);
      await t.academy(0);
      const job = await t.api.requestOpeningsExport({ format: "csv", idempotencyKey: key() });
      t.advance(QUEUED_MS + RUNNING_MS + 1);
      await t.academy(1);
      for (const run of [
        () => t.api.getExport({ exportId: job.exportId }),
        () => t.api.createExportDownload({ exportId: job.exportId, idempotencyKey: key() }),
        () => t.api.cancelExport({ exportId: job.exportId, idempotencyKey: key() }),
      ])
        expect(isApiError(await failure(run), "not_found")).toBe(true);
      await t.official("chairman");
      expect(
        isApiError(await failure(() => t.api.getExport({ exportId: job.exportId })), "not_found"),
      ).toBe(true);
      // It is not a line of the authority's exports log.
      expect(
        (await t.api.listReportExports({ limit: 100 })).items.some(
          (l) => l.exportId === job.exportId,
        ),
      ).toBe(false);
      await t.academy(0);
      expect((await t.api.getExport({ exportId: job.exportId })).state).toBe("ready");
    });

    it("replays one intent, takes CSV only, and an official's surfaces are not the academy's", async () => {
      const t = make(authorityId);
      await t.academy(0);
      const intent = key();
      const first = await t.api.requestOpeningsExport({ format: "csv", idempotencyKey: intent });
      const again = await t.api.requestOpeningsExport({ format: "csv", idempotencyKey: intent });
      expect(again.exportId).toBe(first.exportId);
      expect(
        await failure(() => t.api.requestOpeningsExport({ format: "pdf", idempotencyKey: key() })),
      ).toMatchObject({ code: "invalid_argument", reason: "unsupported_format" });
      expect(
        isApiError(
          await failure(() =>
            t.api.requestOpeningsExport({
              linkId: "lnk_nowhere",
              format: "csv",
              idempotencyKey: key(),
            }),
          ),
          "not_found",
        ),
      ).toBe(true);
      // An official cannot ask for the academy's surface by name.
      await t.official("chairman");
      expect(
        await failure(() =>
          t.api.requestExport({
            surface: "academy_openings",
            format: "csv",
            idempotencyKey: key(),
          }),
        ),
      ).toMatchObject({ reason: "unknown_surface" });
    });

    it("stops at five open jobs", async () => {
      const t = make(authorityId);
      await t.academy(0);
      for (let i = 0; i < MAX_OPEN_EXPORTS; i += 1)
        await t.api.requestOpeningsExport({ format: "csv", idempotencyKey: key() });
      expect(
        await failure(() => t.api.requestOpeningsExport({ format: "csv", idempotencyKey: key() })),
      ).toMatchObject({ code: "resource_exhausted", reason: "too_many_exports" });
    });
  },
);
