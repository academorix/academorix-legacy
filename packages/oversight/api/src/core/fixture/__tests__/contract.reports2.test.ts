import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

import { createFixtureOversightApi } from "../index";
import type { StorageLike } from "../runtime";
import {
  isApiError,
  OVERSIGHT_METHOD_DOMAINS,
  OVERSIGHT_TEXT_KEYS,
  OVERSIGHT_WRITES,
  type OversightApi,
  type ReportCell,
  type ReportDocument,
  type ReportRecipientInput,
} from "../../../index";

/*
 * REPORTS, every report as a document and the schedule of a report (board CcReports, in the style
 * of CcMinisterReportP1 and P2), in the style of contract.test.ts: written against `OversightApi`
 * and run for both sample authorities. A report is cut to the caller's reach before it is counted,
 * suppressed on the server with the rules of the screens, and holds no name of a child; a schedule
 * is a persisted write that replays on its key and is cleared by the demo's reset.
 */

const AUTHORITIES = ["auth_nysa", "auth_cryso"] as const;

const person = (id: string) => ({ kind: "official" as const, id });

const key = (() => {
  let n = 0;
  return () => `reports2-test-${(n += 1)}`;
})();

const memory = (): StorageLike & { map: Map<string, string> } => {
  const map = new Map<string, string>();
  return {
    map,
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => void map.set(k, v),
    removeItem: (k) => void map.delete(k),
  };
};

function make(authorityId: string, storage: StorageLike | null = null) {
  const api = createFixtureOversightApi({ latencyMs: 0, authorityId, storage });
  return {
    api,
    async signInAs(role: string, nth = 0) {
      const official = (await api.demo!.listDemoOfficials()).filter((o) => o.role === role)[nth];
      if (!official) throw new Error(`no sample official ${nth} with role ${role}`);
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

const cells = (doc: ReportDocument): ReportCell[] => [
  ...doc.figures.map((f) => f.value),
  ...doc.sections.flatMap((s) => s.rows.flatMap((r) => r.cells)),
];

/** The ids of every report that has a body (the minister's report has its own call). */
async function reportIds(api: OversightApi) {
  const cat = await api.listReports();
  return [...cat.composed, ...cat.groups.flatMap((g) => g.reports)]
    .filter((c) => c.id !== "minister_monthly")
    .map((c) => c.id);
}

const LOCALES = ["en", "ar"] as const;
const catalogue = (lang: string) =>
  JSON.parse(
    readFileSync(
      fileURLToPath(
        new URL(
          `../../../../../../figentra/i18n/assets/lang/${lang}/oversight.json`,
          import.meta.url,
        ),
      ),
      "utf8",
    ),
  ) as Record<string, string>;

describe("the registries", () => {
  it("maps the new calls to the reports domain, and the writes are listed as writes", () => {
    for (const call of [
      "getReport",
      "getReportScheduleOptions",
      "scheduleReport",
      "removeReportSchedule",
    ])
      expect(OVERSIGHT_METHOD_DOMAINS[call as keyof typeof OVERSIGHT_METHOD_DOMAINS]).toBe(
        "reports",
      );
    expect(OVERSIGHT_WRITES).toContain("scheduleReport");
    expect(OVERSIGHT_WRITES).toContain("removeReportSchedule");
    expect(OVERSIGHT_WRITES).not.toContain("getReport");
  });
});

for (const authorityId of AUTHORITIES) {
  describe(`every report: ${authorityId}`, () => {
    it("opens every card of the catalogue but the safeguarding lead's, each at its own page", async () => {
      const t = make(authorityId);
      await t.signInAs("head_of_licensing");
      const cat = await t.api.listReports();
      const cards = [...cat.composed, ...cat.groups.flatMap((g) => g.reports)];
      expect(cards).toHaveLength(17);
      const targets = Object.fromEntries(
        cards.map((c) => [
          c.id,
          c.locked
            ? null
            : c.target === (c.id === "minister_monthly" ? "/reports/minister" : `/reports/${c.id}`),
        ]),
      );
      // Every card opens at its own page; the locked one has no target.
      expect(Object.values(targets).filter((v) => v === false)).toEqual([]);
      expect(cards.filter((c) => c.locked).map((c) => c.target)).toEqual([undefined]);
    });

    it("answers every report as a document, in the card's group, with figures and tables", async () => {
      const t = make(authorityId);
      await t.signInAs("head_of_licensing");
      const cat = await t.api.listReports();
      const cards = [...cat.composed, ...cat.groups.flatMap((g) => g.reports)].filter(
        (c) => c.id !== "minister_monthly" && !c.locked,
      );
      expect(cards).toHaveLength(15);
      for (const card of cards) {
        const doc = await t.api.getReport({ reportId: card.id });
        expect(doc.reportId).toBe(card.id);
        expect(doc.group).toBe(card.group);
        expect(doc.childrenFigures).toBe(card.childrenFigures);
        expect(doc.formats).toEqual(card.formats);
        expect(doc.figures.length, card.id).toBeGreaterThanOrEqual(2);
        expect(doc.sections.length).toBeGreaterThanOrEqual(1);
        for (const s of doc.sections) {
          expect(s.rows.length).toBeGreaterThan(0);
          // Every row has one cell for each column, and a total row adds the others up.
          for (const r of s.rows) expect(r.cells).toHaveLength(s.columns.length);
        }
        expect(doc.footer).toMatchObject({ aggregatedOnly: true, noChildNamed: true });
        expect(doc.canExport).toBe(true);
        expect(doc.canSchedule).toBe(true);
      }
    });

    it("keeps the safeguarding lead's report for the safeguarding lead, and says no other thing", async () => {
      const t = make(authorityId);
      await t.signInAs("head_of_licensing");
      expect(
        await failure(() => t.api.getReport({ reportId: "safeguarding_timeliness" })),
      ).toMatchObject({ code: "permission_denied" });
      const lead = make(authorityId);
      await lead.signInAs("safeguarding_lead");
      const doc = await lead.api.getReport({ reportId: "safeguarding_timeliness" });
      expect(doc.triageTimes).toBe("shared");
      // Counts and times only: no cell of this report is a count of children or a date of birth.
      expect(cells(doc).filter((c) => c.kind === "count")).toEqual([]);
      expect(doc.sections.map((s) => s.id)).toEqual([
        "sec_by_unit",
        "sec_by_severity",
        "sec_by_academy",
      ]);
    });

    it("sends no triage time where the authority's links do not carry them", async () => {
      const t = make(authorityId);
      await t.signInAs("safeguarding_lead");
      await t.api.demo!.setDemoShow({
        show: "safeguardingWithoutTriage",
        on: true,
        idempotencyKey: key(),
      });
      const doc = await t.api.getReport({ reportId: "safeguarding_timeliness" });
      expect(doc.triageTimes).toBe("not_shared");
      const columns = doc.sections.flatMap((s) => s.columns.map((c) => c.id));
      expect(columns).not.toContain("col_on_time");
      expect(columns).not.toContain("col_overdue_now");
      expect(doc.sections.map((s) => s.id)).not.toContain("sec_by_severity");
      expect(cells(doc).filter((c) => c.kind === "minutes")).toEqual([]);
    });

    it("answers not_found for an unknown report and for the minister's, which has its own call", async () => {
      const t = make(authorityId);
      await t.signInAs("head_of_licensing");
      expect(await failure(() => t.api.getReport({ reportId: "no_such_report" }))).toMatchObject({
        code: "not_found",
      });
      expect(await failure(() => t.api.getReport({ reportId: "minister_monthly" }))).toMatchObject({
        code: "not_found",
      });
    });

    it("suppresses every count of children on the server, and never gives a hidden cell away", async () => {
      const t = make(authorityId);
      await t.signInAs("head_of_licensing");
      const session = await t.api.getSession();
      const floor = Math.max(6, session.profile.minCount);
      for (const id of await reportIds(t.api)) {
        if (id === "safeguarding_timeliness") continue;
        const doc = await t.api.getReport({ reportId: id });
        const small = cells(doc).filter(
          (c) =>
            (c.kind === "count" && c.value.kind === "value" && c.value.n < floor) ||
            (c.kind === "rate" &&
              c.value.kind === "value" &&
              c.value.base < session.profile.rateBase),
        );
        expect(small, `${id}: a count or a rate that is too small to show`).toEqual([]);
        // A report with figures about children says what suppression did; the others say nothing.
        expect(doc.suppression === null).toBe(!doc.childrenFigures);
        // In a table of counts, no row and no column has exactly one hidden cell.
        for (const s of doc.sections) {
          const body = s.rows.filter((r) => !r.total);
          const hidden = (list: readonly ReportCell[]) =>
            list.filter((c) => c.kind === "count" && c.value.kind === "suppressed").length;
          const lines = [
            ...body.map((r) => ({ at: `${id}/${s.id}/${r.id}`, list: r.cells })),
            ...s.columns.slice(1).map((_, i) => ({
              at: `${id}/${s.id}/column ${i + 1}`,
              list: body.map((r) => r.cells[i + 1]!),
            })),
          ].filter((l) =>
            l.list.every(
              (c) =>
                c.kind === "count" ||
                c.kind === "word" ||
                c.kind === "sport" ||
                c.kind === "office" ||
                c.kind === "age",
            ),
          );
          expect(
            lines.filter((l) => hidden(l.list) === 1).map((l) => l.at),
            `${id}/${s.id}: a line with exactly one hidden cell`,
          ).toEqual([]);
        }
      }
    });

    it("holds no name of a child, and no cell that could: only the kinds the contract lists", async () => {
      const t = make(authorityId);
      await t.signInAs("chairman");
      const kinds = new Set<string>();
      for (const id of await reportIds(t.api)) {
        if (id === "safeguarding_timeliness") continue;
        const doc = await t.api.getReport({ reportId: id });
        for (const c of cells(doc)) kinds.add(c.kind);
        // Nothing in a document is a field that holds a person's name but the officials' own.
        const text = JSON.stringify({ ...doc, preparedBy: null });
        expect(text).not.toMatch(/"(childName|athleteName|dateOfBirth|dob|guardian)"/i);
      }
      expect([...kinds].sort()).toEqual(
        [
          "academy",
          "age",
          "count",
          "date",
          "days",
          "minutes",
          "none",
          "number",
          "office",
          "percent",
          "rate",
          "safety",
          "sport",
          "word",
        ].filter((k) => kinds.has(k)),
      );
    });

    it("gives each office its row and says the total is everything, for every role that has reports", async () => {
      for (const role of ["head_of_licensing", "chairman", "analyst", "auditor"]) {
        const t = make(authorityId);
        await t.signInAs(role);
        const session = await t.api.getSession();
        expect(session.reach.all).toBe(true);
        const doc = await t.api.getReport({ reportId: "bands_by_office" });
        const rows = doc.sections[0]!.rows;
        const offices = rows.filter((r) => r.cells[0]!.kind === "office");
        expect(offices.map((r) => (r.cells[0] as { id: string }).id).sort()).toEqual(
          session.profile.organisation.offices.map((o) => o.id).sort(),
        );
        expect(rows.at(-1)!.cells[0]).toEqual({ kind: "word", key: "all_units" });
        // The total is the offices added up.
        const numbers = (r: (typeof rows)[number]) =>
          r.cells.slice(1).map((c) => (c.kind === "number" ? c.n : 0));
        const sum = offices.map(numbers).reduce((a, b) => a.map((x, i) => x + b[i]!));
        expect(numbers(rows.at(-1)!)).toEqual(sum);
      }
    });

    it("adds up to the minister's report where both say the same thing", async () => {
      const t = make(authorityId);
      await t.signInAs("chairman");
      const minister = await t.api.getMinisterReport();
      const bands = await t.api.getReport({ reportId: "bands_by_office" });
      const total = bands.sections[0]!.rows.find((r) => r.total)!;
      const n = (cell: ReportCell) => (cell.kind === "number" ? cell.n : null);
      expect(total.cells.slice(1).map(n)).toEqual([
        minister.bands.meets,
        minister.bands.improving,
        minister.bands.below,
        minister.bands.provisional,
        minister.headline.academies - (minister.bands.scored + minister.bands.provisional),
        minister.headline.academies,
      ]);
      const expiring = await t.api.getReport({ reportId: "licences_expiring" });
      expect(expiring.sections[0]!.rows.map((r) => n(r.cells[1]!))).toEqual(
        minister.expiring.buckets.map((b) => b.count),
      );
      const girls = await t.api.getReport({ reportId: "girls_in_sport" });
      const small = girls.sections.find((s) => s.id === "sec_girls_small")!;
      expect(small.rows.map((r) => r.cells.slice(1, 5))).toEqual(
        minister.participation.girlsInSmallSports.rows.map((r) =>
          r.cells.map((value) => ({ kind: "count", value })),
        ),
      );
    });

    it("says that a report about staff counts adults, with the named record behind a request", async () => {
      const t = make(authorityId);
      await t.signInAs("head_of_licensing");
      for (const id of ["staff_credentials", "coach_register"])
        expect((await t.api.getReport({ reportId: id })).namedRecordBehindRequest).toBe(true);
      for (const id of ["participation_sport_age", "bands_by_office"])
        expect((await t.api.getReport({ reportId: id })).namedRecordBehindRequest).toBe(false);
    });

    it("records an export of a report with what suppression did to that file", async () => {
      const t = make(authorityId);
      await t.signInAs("analyst");
      const doc = await t.api.getReport({ reportId: "participation_sport_age" });
      expect(doc.suppression).not.toBeNull();
      const line = await t.api.recordReportExport({
        reportId: "participation_sport_age",
        format: "csv",
        idempotencyKey: key(),
      });
      expect(line.suppression).toEqual(doc.suppression);
      const none = await t.api.recordReportExport({
        reportId: "bands_by_office",
        format: "pdf",
        idempotencyKey: key(),
      });
      expect(none.suppression).toBeNull();
      const log = await t.api.listReportExports();
      expect(log.items[0]!.reportId).toBe("bands_by_office");
      // A format the report is not made in is refused.
      expect(
        await failure(() =>
          t.api.recordReportExport({
            reportId: "minister_monthly",
            format: "csv",
            idempotencyKey: key(),
          }),
        ),
      ).toMatchObject({ code: "invalid_argument" });
    });

    it("sends only catalogue keys that exist in English and in Arabic", async () => {
      const t = make(authorityId);
      await t.signInAs("head_of_licensing");
      const lead = make(authorityId);
      await lead.signInAs("safeguarding_lead");
      const label = new Set<string>(OVERSIGHT_TEXT_KEYS.reportLabel);
      const word = new Set<string>(OVERSIGHT_TEXT_KEYS.reportWord);
      const sentLabels = new Set<string>();
      const sentWords = new Set<string>();
      for (const [api, ids] of [
        [t.api, await reportIds(t.api)],
        [lead.api, ["safeguarding_timeliness"]],
      ] as const)
        for (const id of ids) {
          if (id === "safeguarding_timeliness" && api === t.api) continue;
          const doc = await api.getReport({ reportId: id });
          for (const f of doc.figures) {
            sentLabels.add(f.labelKey);
            if (f.hintKey) sentLabels.add(f.hintKey);
          }
          for (const s of doc.sections) {
            sentLabels.add(s.titleKey);
            if (s.noteKey) sentLabels.add(s.noteKey);
            for (const c of s.columns) sentLabels.add(c.labelKey);
          }
          for (const c of cells(doc)) if (c.kind === "word") sentWords.add(c.key);
        }
      expect([...sentLabels].filter((k) => !label.has(k))).toEqual([]);
      expect([...sentWords].filter((k) => !word.has(k))).toEqual([]);
      for (const lang of LOCALES) {
        const words = catalogue(lang);
        const missing = [
          ...OVERSIGHT_TEXT_KEYS.reportLabel
            // `band_*` is the authority's own band word, set in the profile's terms.
            .filter((k) => !k.startsWith("band_"))
            .map((k) => `oversight.reportDoc.label.${k}`),
          ...OVERSIGHT_TEXT_KEYS.reportWord.map((k) => `oversight.reportDoc.word.${k}`),
        ].filter((k) => !(k in words));
        expect(missing, lang).toEqual([]);
      }
    });
  });

  describe(`scheduling a report: ${authorityId}`, () => {
    const weekly = (over: Record<string, unknown> = {}) => ({
      reportId: "bands_by_office",
      schedule: { every: "week" as const, weekday: 1, time: "07:00" },
      format: "pdf" as const,
      editions: ["en"],
      recipients: [] as ReportRecipientInput[],
      ...over,
    });

    async function ready(storage: StorageLike | null = null) {
      const t = make(authorityId, storage);
      const official = await t.signInAs("head_of_licensing");
      const options = await t.api.getReportScheduleOptions();
      const recipient = options.recipients.find((r) => r.id === official.id)!;
      return { ...t, official, options, recipient };
    }

    it("offers the reports the caller may schedule, officials who may open them, and the editions", async () => {
      const { options, official } = await ready();
      expect(options.reports).toHaveLength(16);
      expect(options.reports.map((r) => r.id)).not.toContain("safeguarding_timeliness");
      expect(options.reports.map((r) => r.id)).toContain("minister_monthly");
      expect(options.recipients.map((r) => r.id)).toContain(official.id);
      expect(options.maxRecipients).toBe(10);
      expect(options.editions[0]).toBe("en");
      expect(options.timeZone).toBeTruthy();
      // The role that cannot export cannot schedule.
      const auditor = make(authorityId);
      await auditor.signInAs("auditor");
      expect(await failure(() => auditor.api.getReportScheduleOptions())).toMatchObject({
        code: "permission_denied",
      });
      const lead = make(authorityId);
      await lead.signInAs("safeguarding_lead");
      const leadOptions = await lead.api.getReportScheduleOptions();
      expect(leadOptions.reports.map((r) => r.id)).toContain("safeguarding_timeliness");
    });

    it("schedules a weekly report, answers its first send, and lists it with who scheduled it", async () => {
      const { api, recipient, official } = await ready();
      const before = await api.listReports();
      const line = await api.scheduleReport({
        ...weekly({ recipients: [person(recipient.id)] }),
        idempotencyKey: key(),
      });
      expect(line.reportId).toBe("bands_by_office");
      expect(line.recipients).toMatchObject([{ kind: "official", official: { id: official.id } }]);
      expect(line.scheduledBy?.id).toBe(official.id);
      expect(line.lastSend).toBeNull();
      expect(line.canRemove).toBe(true);
      // The sample world's "now" is Saturday 14 November, 16:40: the next Monday 07:00 comes first.
      expect(line.nextSend.startsWith("2026-11-16T07:00")).toBe(true);
      const after = await api.listReports();
      expect(after.counts.scheduled).toBe(before.counts.scheduled + 1);
      expect(after.scheduled.map((s) => s.id)).toContain(line.id);
      // The three sample schedules are untouched.
      expect(after.scheduled.filter((s) => s.scheduledBy === null)).toHaveLength(3);
    });

    it("works out the next send of a monthly schedule from the sample world's clock", async () => {
      const { api, recipient } = await ready();
      const monthly = (dayOfMonth: number, time: string) =>
        api.scheduleReport({
          ...weekly({ schedule: { every: "month", dayOfMonth, time } }),
          recipients: [person(recipient.id)],
          idempotencyKey: key(),
        });
      // The 1st at 06:00 is next month's; the 14th at 16:00 has passed today; at 17:00 it has not.
      expect((await monthly(1, "06:00")).nextSend.startsWith("2026-12-01T06:00")).toBe(true);
      expect((await monthly(14, "16:00")).nextSend.startsWith("2026-12-14T16:00")).toBe(true);
      expect((await monthly(14, "17:00")).nextSend.startsWith("2026-11-14T17:00")).toBe(true);
      // Saturday itself: the 07:00 Saturday has passed, the 17:00 one has not.
      const sat = (time: string) =>
        api.scheduleReport({
          ...weekly({ schedule: { every: "week", weekday: 6, time } }),
          recipients: [person(recipient.id)],
          idempotencyKey: key(),
        });
      expect((await sat("07:00")).nextSend.startsWith("2026-11-21T07:00")).toBe(true);
      expect((await sat("17:00")).nextSend.startsWith("2026-11-14T17:00")).toBe(true);
    });

    it("replays on the same key and changes nothing, and refuses the same schedule on a new key", async () => {
      const { api, recipient } = await ready();
      const input = { ...weekly({ recipients: [person(recipient.id)] }), idempotencyKey: key() };
      const first = await api.scheduleReport(input);
      const again = await api.scheduleReport(input);
      expect(again).toEqual(first);
      const list = await api.listReports();
      expect(list.scheduled.filter((s) => s.id === first.id)).toHaveLength(1);
      expect(list.counts.scheduled).toBe(4);
      expect(
        await failure(() => api.scheduleReport({ ...input, idempotencyKey: key() })),
      ).toMatchObject({ code: "failed_precondition", reason: "already_scheduled" });
      // A different time is a different schedule.
      await api.scheduleReport({
        ...input,
        schedule: { every: "week", weekday: 1, time: "08:00" },
        idempotencyKey: key(),
      });
      expect((await api.listReports()).counts.scheduled).toBe(5);
    });

    it("names the fields it refuses and keeps nothing of a refused schedule", async () => {
      const { api, recipient } = await ready();
      const fields = async (over: Record<string, unknown>) => {
        const error = await failure(() =>
          api.scheduleReport({
            ...weekly({ recipients: [person(recipient.id)] }),
            ...over,
            idempotencyKey: key(),
          } as never),
        );
        expect(isApiError(error, "invalid_argument")).toBe(true);
        return isApiError(error) ? error.details.map((d) => d.field) : [];
      };
      expect(await fields({ recipients: [] })).toEqual(["recipients"]);
      expect(await fields({ recipients: [person("off_nobody")] })).toEqual(["recipients.0"]);
      expect(await fields({ format: "xlsx", reportId: "minister_monthly" })).toEqual(["format"]);
      expect(await fields({ editions: [] })).toEqual(["editions"]);
      expect(await fields({ editions: ["xx"] })).toEqual(["editions"]);
      expect(await fields({ schedule: { every: "week", weekday: 9, time: "07:00" } })).toEqual([
        "schedule",
      ]);
      expect(await fields({ schedule: { every: "week", weekday: 1, time: "7am" } })).toEqual([
        "schedule",
      ]);
      expect(await fields({ schedule: { every: "month", dayOfMonth: 31, time: "07:00" } })).toEqual(
        ["schedule"],
      );
      expect(await fields({ schedule: { every: "" } })).toEqual(["schedule"]);
      expect(await fields({ reportId: "" })).toEqual(["reportId"]);
      expect(
        await failure(() =>
          api.scheduleReport({
            ...weekly({ reportId: "no_such_report", recipients: [person(recipient.id)] }),
            idempotencyKey: key(),
          }),
        ),
      ).toMatchObject({ code: "not_found" });
      expect((await api.listReports()).counts.scheduled).toBe(3);
    });

    it("refuses a recipient who cannot open the report, and a role that cannot schedule", async () => {
      const { api, options } = await ready();
      // The safeguarding lead's report cannot be scheduled by someone who cannot open it.
      expect(
        await failure(() =>
          api.scheduleReport({
            ...weekly({ reportId: "safeguarding_timeliness" }),
            recipients: [person(options.recipients[0]!.id)],
            idempotencyKey: key(),
          }),
        ),
      ).toMatchObject({ code: "permission_denied" });
      const lead = make(authorityId);
      const leadOfficial = await lead.signInAs("safeguarding_lead");
      const chair = (await lead.api.getReportScheduleOptions()).recipients.find(
        (r) => r.id !== leadOfficial.id,
      )!;
      const error = await failure(() =>
        lead.api.scheduleReport({
          ...weekly({ reportId: "safeguarding_timeliness", format: "pdf" }),
          recipients: [person(chair.id)],
          idempotencyKey: key(),
        }),
      );
      expect(error).toMatchObject({ code: "invalid_argument" });
      expect(isApiError(error) && error.details.map((d) => d.field)).toEqual(["recipients.0"]);
      const ok = await lead.api.scheduleReport({
        ...weekly({ reportId: "safeguarding_timeliness", format: "pdf" }),
        recipients: [person(leadOfficial.id)],
        idempotencyKey: key(),
      });
      expect(ok.reportId).toBe("safeguarding_timeliness");
      const auditor = make(authorityId);
      const a = await auditor.signInAs("auditor");
      expect(
        await failure(() =>
          auditor.api.scheduleReport({
            ...weekly({ recipients: [person(a.id)] }),
            idempotencyKey: key(),
          }),
        ),
      ).toMatchObject({ code: "permission_denied" });
    });

    it("removes a schedule, the demo's own and a sample one, and answers not_found for another", async () => {
      const { api, recipient } = await ready();
      const own = await api.scheduleReport({
        ...weekly({ recipients: [person(recipient.id)] }),
        idempotencyKey: key(),
      });
      const removeKey = key();
      expect(
        await api.removeReportSchedule({ scheduleId: own.id, idempotencyKey: removeKey }),
      ).toEqual({ scheduleId: own.id });
      // Replaying the same key answers the same and removes nothing more.
      expect(
        await api.removeReportSchedule({ scheduleId: own.id, idempotencyKey: removeKey }),
      ).toEqual({ scheduleId: own.id });
      await api.removeReportSchedule({ scheduleId: "sch_minister_monthly", idempotencyKey: key() });
      const list = await api.listReports();
      expect(list.scheduled.map((s) => s.id)).toEqual([
        "sch_licences_expiring",
        "sch_inspections_week",
      ]);
      expect(list.counts.scheduled).toBe(2);
      expect(
        await failure(() =>
          api.removeReportSchedule({ scheduleId: own.id, idempotencyKey: key() }),
        ),
      ).toMatchObject({ code: "not_found" });
    });

    it("offers the roles that may receive a report and the domains a shared mailbox may be at", async () => {
      const { options, api } = await ready();
      const domains = (await api.getAccess()).invite.emailDomains;
      expect(options.addressDomains).toEqual(domains);
      expect(options.roles.length).toBeGreaterThan(1);
      for (const r of options.roles) {
        expect(r.officials).toBeGreaterThan(0);
        expect(options.recipients.length).toBeGreaterThanOrEqual(r.officials);
      }
    });

    it("takes officials, roles and shared mailboxes, and says each as it was written", async () => {
      const { api, options, recipient } = await ready();
      const domain = options.addressDomains[0]!;
      const role = options.roles[0]!;
      const line = await api.scheduleReport({
        ...weekly({
          recipients: [
            person(recipient.id),
            { kind: "role", role: role.role },
            { kind: "address", address: `  Reports.Desk@${domain.toUpperCase()} ` },
          ],
        }),
        idempotencyKey: key(),
      });
      expect(line.recipients).toHaveLength(3);
      expect(line.recipients[0]).toMatchObject({ kind: "official" });
      expect(line.recipients[1]).toEqual({
        kind: "role",
        role: role.role,
        officials: role.officials,
      });
      expect(line.recipients[2]).toEqual({ kind: "address", address: `reports.desk@${domain}` });
      expect(line.revision).toMatch(/^r\d+$/);
      expect(line.can).toEqual({ edit: true, sendNow: true });
    });

    it("names the recipient it refuses by its place, and an address that names a person", async () => {
      const { api, options, recipient } = await ready();
      const domain = options.addressDomains[0]!;
      const refused = async (recipients: readonly ReportRecipientInput[]) => {
        const error = await failure(() =>
          api.scheduleReport({ ...weekly({ recipients }), idempotencyKey: key() } as never),
        );
        expect(isApiError(error, "invalid_argument")).toBe(true);
        return isApiError(error) ? error.details.map((d) => d.field) : [];
      };
      // The second and the third are refused, the first is fine.
      expect(
        await refused([
          person(recipient.id),
          { kind: "address", address: "reports.desk@elsewhere.example" },
          { kind: "address", address: `ath-7731@${domain}` },
        ]),
      ).toEqual(["recipients.1", "recipients.2"]);
      expect(await refused([{ kind: "address", address: `0501234567@${domain}` }])).toEqual([
        "recipients.0",
      ]);
      expect(await refused([{ kind: "address", address: "not-an-address" }])).toEqual([
        "recipients.0",
      ]);
      expect(await refused([{ kind: "role", role: "nobody" as never }])).toEqual(["recipients.0"]);
      // The safeguarding lead's report goes to officials who may open it, never to a mailbox.
      const lead = make(authorityId);
      await lead.signInAs("safeguarding_lead");
      const leadDomain = (await lead.api.getReportScheduleOptions()).addressDomains[0]!;
      const error = await failure(() =>
        lead.api.scheduleReport({
          ...weekly({
            reportId: "safeguarding_timeliness",
            recipients: [{ kind: "address", address: `desk@${leadDomain}` }],
          }),
          idempotencyKey: key(),
        }),
      );
      expect(isApiError(error) && error.details.map((d) => d.field)).toEqual(["recipients.0"]);
      expect((await api.listReports()).counts.scheduled).toBe(3);
    });

    it("changes a sample schedule: a new revision, the new times and recipients, audited", async () => {
      const { api, options, signInAs } = await ready();
      const before = (await api.listReports()).scheduled.find(
        (s) => s.id === "sch_licences_expiring",
      )!;
      expect(before.revision).toBe("r1");
      const role = options.roles[0]!;
      const line = await api.updateReportSchedule({
        scheduleId: before.id,
        revision: before.revision,
        schedule: { every: "month", dayOfMonth: 5, time: "09:00" },
        recipients: [{ kind: "role", role: role.role }],
        format: "pdf",
        editions: ["en"],
        idempotencyKey: key(),
      });
      expect(line).toMatchObject({
        id: before.id,
        reportId: before.reportId,
        revision: "r2",
        schedule: { every: "month", dayOfMonth: 5, time: "09:00" },
        format: "pdf",
      });
      expect(line.recipients).toEqual([
        { kind: "role", role: role.role, officials: role.officials },
      ]);
      // The next send follows the new schedule; the sends already made stay.
      expect(line.nextSend.startsWith("2026-12-05T09:00")).toBe(true);
      expect(line.lastSend).not.toBeNull();
      const listed = (await api.listReports()).scheduled.find((s) => s.id === before.id)!;
      expect(listed).toEqual(line);
      // The audit log is the chairman's and the auditor's: the head of licensing who made the change cannot read it.
      expect(await failure(() => api.listAuditEntries({ limit: 20 }))).toMatchObject({
        code: "permission_denied",
      });
      await signInAs("chairman");
      const audit = await api.listAuditEntries({ limit: 20 });
      expect(audit.items.some((a) => a.what.key === "changed_report_schedule")).toBe(true);
    });

    it("answers a stale revision with nothing written, and an unchanged save without a new one", async () => {
      const { api } = await ready();
      const before = (await api.listReports()).scheduled.find(
        (s) => s.id === "sch_licences_expiring",
      )!;
      const same = {
        scheduleId: before.id,
        schedule: before.schedule,
        recipients: before.recipients.flatMap((r) =>
          r.kind === "official" ? [person(r.official.id)] : [],
        ),
        format: before.format,
        editions: [...before.editions],
      };
      // Nothing changes, so nothing is written and the revision stays.
      const kept = await api.updateReportSchedule({
        ...same,
        revision: before.revision,
        idempotencyKey: key(),
      });
      expect(kept.revision).toBe(before.revision);
      const first = await api.updateReportSchedule({
        ...same,
        schedule: { every: "week", weekday: 4, time: "07:00" },
        revision: before.revision,
        idempotencyKey: key(),
      });
      expect(first.revision).not.toBe(before.revision);
      // A second official still holding the first revision is refused, and nothing is written.
      const stale = await failure(() =>
        api.updateReportSchedule({
          ...same,
          schedule: { every: "week", weekday: 5, time: "07:00" },
          revision: before.revision,
          idempotencyKey: key(),
        }),
      );
      expect(stale).toMatchObject({ code: "aborted", reason: "stale_revision" });
      const now = (await api.listReports()).scheduled.find((s) => s.id === before.id)!;
      expect(now.schedule).toEqual({ every: "week", weekday: 4, time: "07:00" });
    });

    it("replays an edit on its key, and refuses a change that makes two schedules the same", async () => {
      const { api, recipient } = await ready();
      const own = await api.scheduleReport({
        ...weekly({ recipients: [person(recipient.id)] }),
        idempotencyKey: key(),
      });
      const other = await api.scheduleReport({
        ...weekly({
          recipients: [person(recipient.id)],
          schedule: { every: "week", weekday: 2, time: "07:00" },
        }),
        idempotencyKey: key(),
      });
      const k = key();
      const edit = {
        scheduleId: other.id,
        revision: other.revision,
        schedule: { every: "week" as const, weekday: 3, time: "07:00" },
        recipients: [person(recipient.id)],
        format: "pdf" as const,
        editions: ["en"],
        idempotencyKey: k,
      };
      const first = await api.updateReportSchedule(edit);
      expect(await api.updateReportSchedule(edit)).toEqual(first);
      // Making it the same as the first schedule is refused.
      expect(
        await failure(() =>
          api.updateReportSchedule({
            ...edit,
            revision: first.revision,
            schedule: own.schedule,
            idempotencyKey: key(),
          }),
        ),
      ).toMatchObject({ code: "failed_precondition", reason: "already_scheduled" });
      // The same fields name what is wrong, recipient by recipient.
      const bad = await failure(() =>
        api.updateReportSchedule({
          ...edit,
          revision: first.revision,
          recipients: [person(recipient.id), person("off_nobody")],
          idempotencyKey: key(),
        }),
      );
      expect(isApiError(bad) && bad.details.map((d) => d.field)).toEqual(["recipients.1"]);
      expect(
        await failure(() =>
          api.updateReportSchedule({ ...edit, scheduleId: "sch_nothing", idempotencyKey: key() }),
        ),
      ).toMatchObject({ code: "not_found" });
    });

    it("sends a schedule now: a run of its own with a delivery per recipient, a role resolved, an address masked", async () => {
      const { api, options, recipient } = await ready();
      const domain = options.addressDomains[0]!;
      const role = options.roles[0]!;
      const line = await api.scheduleReport({
        ...weekly({
          recipients: [
            person(recipient.id),
            { kind: "role", role: role.role },
            { kind: "address", address: `reports.desk@${domain}` },
          ],
        }),
        idempotencyKey: key(),
      });
      const k = key();
      const run = await api.sendReportNow({ scheduleId: line.id, idempotencyKey: k });
      expect(run).toMatchObject({ scheduleId: line.id, reportId: line.reportId, trigger: "now" });
      // Officials once each (the named one may also be in the role), then the mailbox.
      const officials = run.deliveries.flatMap((d) => (d.to.kind === "official" ? [d.to.id] : []));
      expect(new Set(officials).size).toBe(officials.length);
      expect(officials).toContain(recipient.id);
      expect(officials.length).toBeLessThanOrEqual(role.officials + 1);
      expect(run.deliveries.map((d) => d.to).filter((x) => x.kind === "address")).toEqual([
        { kind: "address", masked: expect.stringContaining("•••@") },
      ]);
      expect(JSON.stringify(run)).not.toContain("reports.desk");
      // A replay of the key makes no second run; the run is listed under its schedule.
      expect(await api.sendReportNow({ scheduleId: line.id, idempotencyKey: k })).toEqual(run);
      const runs = await api.listScheduledRuns({ scheduleId: line.id });
      expect(runs.items.map((r) => r.id)).toEqual([run.id]);
      const sample = await api.sendReportNow({
        scheduleId: "sch_licences_expiring",
        idempotencyKey: key(),
      });
      expect(sample.deliveries).toHaveLength(1);
      expect(
        await failure(() =>
          api.sendReportNow({ scheduleId: "sch_nothing", idempotencyKey: key() }),
        ),
      ).toMatchObject({ code: "not_found" });
    });

    it("keeps change and send for the role that may export", async () => {
      expect(OVERSIGHT_WRITES).toContain("updateReportSchedule");
      expect(OVERSIGHT_WRITES).toContain("sendReportNow");
      expect(OVERSIGHT_METHOD_DOMAINS.updateReportSchedule).toBe("reports");
      expect(OVERSIGHT_METHOD_DOMAINS.sendReportNow).toBe("reports");
      const auditor = make(authorityId);
      await auditor.signInAs("auditor");
      for (const run of [
        () =>
          auditor.api.updateReportSchedule({
            scheduleId: "sch_licences_expiring",
            schedule: { every: "week", weekday: 1, time: "07:00" },
            recipients: [],
            format: "csv",
            editions: ["en"],
            idempotencyKey: key(),
          }),
        () =>
          auditor.api.sendReportNow({ scheduleId: "sch_licences_expiring", idempotencyKey: key() }),
      ])
        expect(await failure(run)).toMatchObject({ code: "permission_denied" });
      const lines = (await auditor.api.listReports()).scheduled;
      expect(lines.every((l) => !l.can.edit && !l.can.sendNow)).toBe(true);
    });

    it("keeps a schedule between visits, and the demo's reset clears every one", async () => {
      const storage = memory();
      const first = await ready(storage);
      const line = await first.api.scheduleReport({
        ...weekly({ recipients: [person(first.recipient.id)] }),
        idempotencyKey: key(),
      });
      await first.api.removeReportSchedule({
        scheduleId: "sch_inspections_week",
        idempotencyKey: key(),
      });

      // A second visit to the same browser storage sees both writes.
      const again = make(authorityId, storage);
      await again.signInAs("head_of_licensing");
      const kept = await again.api.listReports();
      expect(kept.scheduled.map((s) => s.id)).toContain(line.id);
      expect(kept.scheduled.map((s) => s.id)).not.toContain("sch_inspections_week");

      await again.api.demo!.resetDemoData({ idempotencyKey: key() });
      await again.signInAs("head_of_licensing");
      const fresh = await again.api.listReports();
      expect(fresh.scheduled.map((s) => s.id)).toEqual([
        "sch_minister_monthly",
        "sch_licences_expiring",
        "sch_inspections_week",
      ]);
      expect(fresh.counts.scheduled).toBe(3);
    });
  });
}
