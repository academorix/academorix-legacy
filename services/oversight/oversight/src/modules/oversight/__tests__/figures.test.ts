import { describe, expect, it } from "vitest";

import {
  addDays,
  cellIdOf,
  cellInReach,
  computeFigureCells,
  figuresFor,
  readKeyOf,
  registerRowProblem,
  scopeInReach,
  type FiguresReach,
  type RegisterAcademy,
} from "../functions/figures";

const TODAY = "2026-11-27";

const academy = (over: Partial<RegisterAcademy> & { academyRef: string }): RegisterAcademy => ({
  officeIds: ["office-north"],
  areaPaths: ["uae/dubai/north"],
  sports: ["football"],
  licenceStatus: "licensed",
  licenceExpiresOn: "2027-06-30",
  reportsThrough: "academorix",
  lastReportedOn: "2026-11-26",
  ...over,
});

const REGISTER: RegisterAcademy[] = [
  academy({ academyRef: "A-1" }),
  academy({ academyRef: "A-2", licenceExpiresOn: "2026-12-10" }),
  academy({ academyRef: "A-3", lastReportedOn: "2026-11-20" }),
  academy({
    academyRef: "B-1",
    officeIds: ["office-south"],
    areaPaths: ["uae/dubai/south"],
    sports: ["swimming"],
    licenceStatus: "lapsed",
  }),
  academy({
    academyRef: "B-2",
    officeIds: ["office-south"],
    areaPaths: ["uae/dubai/south"],
    sports: ["swimming"],
    licenceStatus: "suspended",
  }),
  academy({
    academyRef: "B-3",
    officeIds: ["office-south"],
    areaPaths: ["uae/dubai/south"],
    sports: [],
    licenceStatus: "applicant",
    licenceExpiresOn: null,
    lastReportedOn: null,
  }),
  // Two branches, two sports: counted once wherever it is seen from.
  academy({
    academyRef: "C-1",
    officeIds: ["office-north", "office-south"],
    areaPaths: ["uae/dubai/north", "uae/dubai/south"],
    sports: ["football", "swimming"],
    reportsThrough: "portal",
  }),
];

const ALL: FiguresReach = { allReach: true, officeIDs: [], areaIDs: [], sports: null };

describe("the figures job's cells", () => {
  const cells = computeFigureCells(REGISTER, TODAY);

  it("puts every academy in exactly one cell", () => {
    const total = cells.reduce((n, c) => n + c.counts.academies + c.counts.applicants, 0);
    expect(total).toBe(REGISTER.length);
  });

  it("one signature is one cell, whatever the order of its parts", () => {
    expect(cellIdOf({ officeIds: ["b", "a"], areaPaths: ["x/y"], sports: ["s", "r"] })).toBe(
      cellIdOf({ officeIds: ["a", "b"], areaPaths: ["x/y"], sports: ["r", "s"] }),
    );
  });

  it("counts licences, expiry within 30 days and late reports", () => {
    expect(figuresFor(cells, ALL, null)).toEqual({
      academies: 6,
      licensed: 4,
      lapsed: 1,
      pausedOrSuspended: 1,
      revoked: 0,
      applicants: 1,
      expiringIn30Days: 1,
      reportingThroughAcademorix: 3,
      lateLastNight: 1,
    });
  });

  it("a licence ending today counts as expiring; one that ended yesterday does not", () => {
    const c = computeFigureCells(
      [
        academy({ academyRef: "T", licenceExpiresOn: TODAY }),
        academy({ academyRef: "Y", licenceExpiresOn: addDays(TODAY, -1) }),
        academy({ academyRef: "D", licenceExpiresOn: addDays(TODAY, 31) }),
      ],
      TODAY,
    );
    expect(figuresFor(c, ALL, null)?.expiringIn30Days).toBe(1);
  });

  it("a report from yesterday is on time; none at all is late", () => {
    const c = computeFigureCells(
      [
        academy({ academyRef: "Y", lastReportedOn: addDays(TODAY, -1) }),
        academy({ academyRef: "N", lastReportedOn: null }),
      ],
      TODAY,
    );
    expect(figuresFor(c, ALL, null)?.lateLastNight).toBe(1);
  });
});

describe("reach and scope", () => {
  const cells = computeFigureCells(REGISTER, TODAY);

  it("an office sees its academies, the shared one once", () => {
    const north = { allReach: false, officeIDs: ["office-north"], areaIDs: [], sports: null };
    expect(figuresFor(cells, north, null)?.academies).toBe(4);
  });

  it("an area grant covers everything under it", () => {
    const dubai = { allReach: false, officeIDs: [], areaIDs: ["dubai"], sports: null };
    expect(figuresFor(cells, dubai, null)?.academies).toBe(6);
    const south = { allReach: false, officeIDs: [], areaIDs: ["south"], sports: null };
    expect(figuresFor(cells, south, null)?.academies).toBe(3);
  });

  it("a sport list keeps academies with one of those sports, and those with none", () => {
    const swim = { allReach: true, officeIDs: [], areaIDs: [], sports: ["swimming"] };
    const f = figuresFor(cells, swim, null);
    expect(f?.academies).toBe(3);
    expect(f?.applicants).toBe(1);
  });

  it("nothing outside the grant is counted", () => {
    const nowhere = { allReach: false, officeIDs: ["office-east"], areaIDs: [], sports: null };
    expect(figuresFor(cells, nowhere, null)?.academies).toBe(0);
    expect(cells.some((c) => cellInReach(c, nowhere))).toBe(false);
  });

  it("a scope inside the reach narrows; outside it answers null (not_found)", () => {
    const south = { allReach: false, officeIDs: [], areaIDs: ["south"], sports: null };
    expect(figuresFor(cells, ALL, "south")?.academies).toBe(3);
    expect(figuresFor(cells, south, "south")?.academies).toBe(3);
    // A wider area above the grant is outside it, though in-reach academies sit under it.
    expect(scopeInReach("dubai", south, cells)).toBe(false);
    expect(figuresFor(cells, south, "dubai")).toBeNull();
    expect(figuresFor(cells, south, "north")).toBeNull();
    expect(figuresFor(cells, ALL, "nowhere")).toBeNull();
  });

  it("an area under a granted one is a valid scope", () => {
    const dubai = { allReach: false, officeIDs: [], areaIDs: ["dubai"], sports: null };
    expect(scopeInReach("north", dubai, cells)).toBe(true);
    expect(figuresFor(cells, dubai, "north")?.academies).toBe(4);
  });

  it("the cache key is the reach and scope, not the order of the lists", () => {
    const a = { allReach: false, officeIDs: ["b", "a"], areaIDs: [], sports: null };
    const b = { allReach: false, officeIDs: ["a", "b"], areaIDs: [], sports: null };
    expect(readKeyOf(a, null)).toBe(readKeyOf(b, null));
    expect(readKeyOf(a, null)).not.toBe(readKeyOf(a, "a"));
    expect(readKeyOf({ ...a, sports: [] }, null)).not.toBe(readKeyOf(a, null));
  });
});

describe("register rows", () => {
  it("accepts a well-formed row", () => {
    expect(registerRowProblem(academy({ academyRef: "LIC-2026/0001" }))).toBeNull();
  });

  it("names the first bad field", () => {
    expect(registerRowProblem(academy({ academyRef: "" }))).toBe("academyRef");
    expect(registerRowProblem(academy({ academyRef: "A", areaPaths: [] }))).toBe("areaPaths");
    expect(registerRowProblem(academy({ academyRef: "A", areaPaths: ["a//b"] }))).toBe("areaPaths");
    expect(registerRowProblem(academy({ academyRef: "A", sports: ["Foot Ball"] }))).toBe("sports");
    expect(registerRowProblem(academy({ academyRef: "A", licenceStatus: "open" as never }))).toBe(
      "licenceStatus",
    );
    expect(registerRowProblem(academy({ academyRef: "A", licenceExpiresOn: "2026-13-40" }))).toBe(
      "licenceExpiresOn",
    );
  });
});
