import { beforeAll, describe, expect, it } from "vitest";
import { studio } from "~encore/clients";

import { idem } from "../../../../../../lib/testing";
import {
  oneOff,
  opsWorld,
  type OpsWorld,
} from "../../../../../../academy/scheduling/src/__tests__/test-world";

/*
 * The season plan (rows 32-34): a team's season grid from Schedule's calendar and sessions, the
 * coaches' phases and week themes, the week view, optimistic versions and who may edit. The pure
 * rules (weeks, overlaps, copies, start-from) are in the domain's season-plan.test.ts.
 */

const code = async (p: Promise<unknown>) => {
  try {
    await p;
    return "ok";
  } catch (e) {
    return e instanceof Error && "code" in e ? String(e.code) : String(e);
  }
};

let w: OpsWorld;
beforeAll(async () => {
  w = await opsWorld("studioseason");
});

const read = (who = w.headCoach, teamId = w.u10.id) =>
  studio.studioSeason({ teamId }, { authData: who });

describe("the season grid", () => {
  it("answers every week of the academy's season, with the team's sessions on their local day", async () => {
    await oneOff(w, 3, "17:00");
    const s = await read();
    expect(s.season?.name).toBe("2026/27");
    expect(s.timeZone).toBe("Asia/Dubai");
    expect(s.weeks.length).toBeGreaterThan(20);
    expect(s.weeks.every((x) => new Date(`${x.week}T00:00:00Z`).getUTCDay() === 1)).toBe(true);
    expect(s.weeks.flatMap((x) => x.sessions)).toHaveLength(1);
    expect(s.weeks.flatMap((x) => x.breaks).map((b) => b.name)).toContain("Public holiday");
    expect(s).toMatchObject({ version: 0, canEdit: true, phases: [], lastSeason: null });
  });

  it("is for the team's coaches and console staff, not a coach of another team or a family", async () => {
    expect((await read(w.owner)).canEdit).toBe(true);
    expect(await code(read(w.headCoach, w.u12.id))).toBe("not_found");
    expect(await code(read(w.guardian))).toBe("permission_denied");
  });
});

describe("editing the season plan", () => {
  it("saves a week's theme and note, copies it, and bumps the version", async () => {
    const s = await read();
    const [a, b, c] = s.weeks.map((x) => x.week);
    const out = await studio.saveStudioSeasonWeek(
      {
        idempotencyKey: idem(),
        teamId: w.u10.id,
        week: a ?? "",
        theme: " Press in pairs ",
        note: "Match Saturday",
        copyTo: [b ?? "", c ?? ""],
        version: s.version,
      },
      { authData: w.headCoach },
    );
    expect(out.version).toBe(s.version + 1);
    expect(out.weeks.slice(0, 3).map((x) => [x.theme, x.note])).toEqual([
      ["Press in pairs", "Match Saturday"],
      ["Press in pairs", "Match Saturday"],
      ["Press in pairs", "Match Saturday"],
    ]);
  });

  it("refuses a stale version and a week outside the season", async () => {
    const s = await read();
    expect(
      await code(
        studio.saveStudioSeasonWeek(
          {
            idempotencyKey: idem(),
            teamId: w.u10.id,
            week: s.weeks[0]?.week ?? "",
            theme: "Late",
            note: "",
            version: s.version - 1,
          },
          { authData: w.headCoach },
        ),
      ),
    ).toBe("aborted");
    expect(
      await code(
        studio.saveStudioSeasonWeek(
          {
            idempotencyKey: idem(),
            teamId: w.u10.id,
            week: "2001-01-01",
            theme: "Long ago",
            note: "",
            version: s.version,
          },
          { authData: w.headCoach },
        ),
      ),
    ).toBe("invalid_argument");
  });

  it("adds, changes and removes phases; a week sits in one phase", async () => {
    let s = await read();
    const weeks = s.weeks.map((x) => x.week);
    s = await studio.saveStudioSeasonPhase(
      {
        idempotencyKey: idem(),
        teamId: w.u10.id,
        name: "Pre-season",
        firstWeek: weeks[0] ?? "",
        lastWeek: weeks[3] ?? "",
        version: s.version,
      },
      { authData: w.headCoach },
    );
    const pre = s.phases[0];
    expect(pre).toMatchObject({ name: "Pre-season", firstWeek: weeks[0], lastWeek: weeks[3] });
    expect(s.weeks[2]?.phaseId).toBe(pre?.id);
    expect(
      await code(
        studio.saveStudioSeasonPhase(
          {
            idempotencyKey: idem(),
            teamId: w.u10.id,
            name: "Pressing",
            firstWeek: weeks[3] ?? "",
            lastWeek: weeks[6] ?? "",
            version: s.version,
          },
          { authData: w.headCoach },
        ),
      ),
    ).toBe("failed_precondition");
    s = await studio.removeStudioSeasonPhase(
      { idempotencyKey: idem(), teamId: w.u10.id, phaseId: pre?.id ?? "", version: s.version },
      { authData: w.headCoach },
    );
    expect(s.phases).toEqual([]);
    expect(s.weeks[0]?.theme).toBe("Press in pairs");
  });

  it("is refused for a coach of another team, and the same retry answers once", async () => {
    const s = await read();
    expect(
      await code(
        studio.saveStudioSeasonWeek(
          {
            idempotencyKey: idem(),
            teamId: w.u12.id,
            week: s.weeks[0]?.week ?? "",
            theme: "Not mine",
            note: "",
            version: 0,
          },
          { authData: w.coach },
        ),
      ),
    ).toBe("not_found");
    const key = idem();
    const req = {
      idempotencyKey: key,
      teamId: w.u10.id,
      week: s.weeks[5]?.week ?? "",
      theme: "Once",
      note: "",
      version: s.version,
    };
    const first = await studio.saveStudioSeasonWeek(req, { authData: w.headCoach });
    const again = await studio.saveStudioSeasonWeek(req, { authData: w.headCoach });
    expect(again.version).toBe(first.version);
  });

  it("starts from a curriculum only on an empty plan, unless asked to replace it", async () => {
    const s = await read();
    expect(
      await code(
        studio.startStudioSeason(
          {
            idempotencyKey: idem(),
            teamId: w.u10.id,
            from: "last_season",
            version: s.version,
          },
          { authData: w.headCoach },
        ),
      ),
    ).toBe("failed_precondition");
    expect(
      await code(
        studio.startStudioSeason(
          {
            idempotencyKey: idem(),
            teamId: w.u10.id,
            from: "last_season",
            replace: true,
            version: s.version,
          },
          { authData: w.headCoach },
        ),
      ),
    ).toBe("failed_precondition");
  });
});

describe("the week view", () => {
  it("answers one week day by day, with its neighbours", async () => {
    const s = await read();
    const second = s.weeks[1]?.week ?? "";
    const v = await studio.studioSeasonWeek(
      { teamId: w.u10.id, week: second },
      { authData: w.headCoach },
    );
    expect(v.days).toHaveLength(7);
    expect(v.days[0]?.date).toBe(second);
    expect(v.previousWeek).toBe(s.weeks[0]?.week);
    expect(v.nextWeek).toBe(s.weeks[2]?.week);
    expect(v.theme).toBe("Press in pairs");
    expect(
      await code(
        studio.studioSeasonWeek(
          { teamId: w.u10.id, week: "2001-01-01" },
          { authData: w.headCoach },
        ),
      ),
    ).toBe("not_found");
  });
});
