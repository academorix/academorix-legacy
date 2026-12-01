import { newPublicId, withTenant } from "@academorix/db";
import { beforeAll, describe, expect, it } from "vitest";
import { development } from "~encore/clients";

import {
  world,
  type World,
} from "../../../../../../competitions/competition/src/__tests__/test-world";
import { AwardRow, AwardTemplateRow } from "../../../database/entities/entities";
import { getOrm } from "../../../database/orm";

/*
 * L-C1 (ACA-1452): one child's awards over a season and their teams' names, for the season reel
 * (internal). Live awards only (never a revoked one, a reason or who gave it); a medal is one a
 * person gave, a badge an automatic grant or a milestone; another academy reads nothing.
 */

const code = async (p: Promise<unknown>) => {
  try {
    await p;
    return "ok";
  } catch (e) {
    return e instanceof Error && "code" in e && typeof e.code === "string" ? e.code : String(e);
  }
};

const DAY = 86_400_000;
let w: World;
let B: World;
let child = "";
const window = () => ({
  from: new Date(Date.now() - 60 * DAY).toISOString(),
  to: new Date().toISOString(),
});

async function seed(tenantId: string, athleteId: string) {
  await withTenant(await getOrm(), { tenantID: tenantId }, async (em) => {
    const template = (kind: string, name: string) =>
      em.create(AwardTemplateRow, {
        id: newPublicId("awardTemplate"),
        tenantId,
        kind,
        name,
        description: "",
        sportKey: null,
        levels: [],
        oncePerPeriod: false,
        certificate: { title: name, body: "", accent: "#123456" },
        active: true,
        updatedAt: new Date(),
        autoRule: null,
      });
    const potm = template("player_of_month", "Player of the Month");
    const fifty = template("milestone", "50 sessions");
    const custom = template("custom", "Passing goal");
    const award = (t: { id: string }, daysAgo: number, by: string | null, revoked = false) =>
      em.create(AwardRow, {
        id: newPublicId("award"),
        tenantId,
        templateId: t.id,
        athleteId,
        teamId: null,
        level: null,
        period: "October 2026",
        reason: "Always first to training, unlike Omar",
        issuedAt: new Date(Date.now() - daysAgo * DAY),
        issuedBy: by,
        issuedByName: by ? "Coach Omar Haddad" : "Academorix",
        revokedAt: revoked ? new Date() : null,
        revokedReason: revoked ? "given by mistake" : null,
        autoKey: by ? null : `streak:${daysAgo}`,
      });
    const coach = newPublicId("user");
    award(potm, 5, coach);
    award(custom, 20, coach);
    award(custom, 25, null);
    award(fifty, 10, coach);
    award(potm, 7, coach, true);
    award(potm, 120, coach);
    await em.flush();
  });
}

beforeAll(async () => {
  w = await world("seasonrec");
  B = await world("seasonrecb");
  child = w.u10.athletes[0] ?? "";
  await seed(w.tenantId, child);
});

describe("athleteSeasonRecords", () => {
  it("live awards in the window, newest first, medals and badges", async () => {
    const r = await development.athleteSeasonRecords({
      tenantId: w.tenantId,
      athleteId: child,
      ...window(),
      teamIds: [w.u10.id],
    });
    expect(r.awards.map((x) => [x.name, x.kind])).toEqual([
      ["Player of the Month", "medal"],
      ["50 sessions", "badge"],
      ["Passing goal", "medal"],
      ["Passing goal", "badge"],
    ]);
    expect(r.teams).toEqual([{ id: w.u10.id, name: "U10 Boys" }]);
  });

  it("never a reason, a revocation, who gave it or another child", async () => {
    const r = await development.athleteSeasonRecords({
      tenantId: w.tenantId,
      athleteId: child,
      ...window(),
      teamIds: [],
    });
    expect(JSON.stringify(r)).not.toMatch(/Omar|mistake|Always|usr_|Academorix/);
    expect(r.teams).toEqual([]);
  });

  it("another academy reads nothing; an unknown child or team reads nothing", async () => {
    expect(
      await development.athleteSeasonRecords({
        tenantId: B.tenantId,
        athleteId: child,
        ...window(),
        teamIds: [w.u10.id],
      }),
    ).toEqual({ awards: [], teams: [] });
    expect(
      await development.athleteSeasonRecords({
        tenantId: w.tenantId,
        athleteId: "nope",
        ...window(),
        teamIds: ["nope"],
      }),
    ).toEqual({ awards: [], teams: [] });
  });

  it("refuses a bad window or too many teams", async () => {
    const now = new Date().toISOString();
    expect(
      await code(
        development.athleteSeasonRecords({
          tenantId: w.tenantId,
          athleteId: child,
          from: now,
          to: now,
          teamIds: [],
        }),
      ),
    ).toBe("invalid_argument");
    expect(
      await code(
        development.athleteSeasonRecords({
          tenantId: w.tenantId,
          athleteId: child,
          ...window(),
          teamIds: Array.from({ length: 51 }, () => newPublicId("team")),
        }),
      ),
    ).toBe("invalid_argument");
  });
});
