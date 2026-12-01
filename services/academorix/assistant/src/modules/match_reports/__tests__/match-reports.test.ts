import { withTenant } from "@academorix/db";
import { AI_NOTICE_VERSION, recordRetainUntil } from "@academorix/domain";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { ai, assistant, competition, config, safety } from "~encore/clients";

import {
  draftFor,
  world,
  type World,
} from "../../../../../../competitions/competition/src/__tests__/test-world";
import { giveFamilyConsent } from "../../../../../../care/safety/src/__tests__/test-world";
import type { AuthData } from "#lib/auth-data";
import { authAs, grant, idem } from "#lib/testing";
import { MatchReportRow } from "../../../database/entities/entities";
import { reportRetainUntil } from "../../data_lifecycle/actions/match-report-retention.action";
import { getOrm } from "../../../database/orm";
import {
  residencyReads,
  resetResidencyCache,
} from "../../ai_consent/functions/policy/residency-api";
import { RESIDENCY_MESSAGE } from "../../ai_consent/functions/residency";

/*
 * Match Day M2 (plan ai-full-scope §16): half-time talk points and per-role match reports. The test
 * engine echoes the prompt, so the assertions see exactly what a provider would have been sent.
 * Drafts stay invisible to families until a coach approves; a guardian's report is about their own
 * consented child; medical staff get the non-AI injury list and no AI; every flag-off path refuses.
 */

let w: World;
let fixtureId = "";
let version = 0;
let n = 0;

const operator: AuthData = {
  ...authAs({ tenantID: null, name: "Platform Operator", operator: true }),
  secondFactor: "totp",
};
const flag = (key: string, value: boolean | null) =>
  config.setFlagOverride(
    { idempotencyKey: idem(), layer: "tenant", tenantId: w.tenantId, key, value, reason: "test" },
    { authData: operator },
  );
const tap = (over: Record<string, unknown>) => ({
  clientEventId: `mr-${++n}`,
  kind: "note",
  minute: 0,
  period: 1,
  ...over,
});
const code = async (p: Promise<unknown>) => {
  try {
    await p;
    return "ok";
  } catch (e) {
    return (e as { code?: string }).code ?? String(e);
  }
};
const generate = (who: AuthData) =>
  assistant.generateMatchReports(
    { idempotencyKey: idem(), fixtureId, locale: "en" },
    { authData: who },
  );
const halftime = (who: AuthData) =>
  assistant.assistantRun(
    {
      idempotencyKey: idem(),
      capability: "match.halftime-points",
      subjectId: fixtureId,
      locale: "en",
    },
    { authData: who },
  );
/** ACA-2747: the academy's data region reads as unknown (unreadable) for the length of `run`. */
async function withUnknownRegion<T>(run: () => Promise<T>): Promise<T> {
  resetResidencyCache();
  const spy = vi.spyOn(residencyReads, "region").mockResolvedValue("unknown");
  try {
    return await run();
  } finally {
    spy.mockRestore();
    resetResidencyCache();
  }
}
const medic = () =>
  authAs({ tenantID: w.tenantId, grants: [grant("medical", w.owner.grants[0]!.scopePath)] });

beforeAll(async () => {
  w = await world("mreports");
  const d = await competition.createCompetition(draftFor(w, { name: "Report League" }), {
    authData: w.owner,
  });
  const f = d.rounds.flatMap((r) => r.fixtures).find((x) => x.team)!;
  fixtureId = f.id;
  version = f.version;
  await flag("match.eventLog", true);
  await ai.updateAiSettings(
    {
      idempotencyKey: idem(),
      acceptedNotice: AI_NOTICE_VERSION,
      enabled: true,
      provider: "anthropic",
      monthlyCap: null,
    },
    { authData: w.owner },
  );
  // P0's guardian says yes to Academorix AI; nobody else in the squad has.
  const [p0, p1, p2] = w.u10.athletes;
  await safety.syncAthlete(
    {
      athleteId: p0!,
      scopePath: w.owner.grants[0]!.scopePath,
      firstName: "P0",
      lastName: "U10Boys",
      dateOfBirth: "2015-01-01",
      guardians: [{ userId: w.guardian.userID, name: "Guardian", isPrimary: true }],
      teams: [],
    },
    { authData: w.owner },
  );
  await giveFamilyConsent(w.guardian); // P0's family uses the app (first-use consent)
  await safety.setConsent(
    { idempotencyKey: idem(), athleteId: p0!, kind: "ai", granted: true },
    { authData: w.guardian },
  );
  await competition.syncMatchEvents(
    {
      idempotencyKey: idem(),
      fixtureId,
      events: [
        tap({ kind: "kickoff", onPitch: [p0, p1, p2] }),
        tap({ kind: "goal", minute: 6, side: "ours", athleteId: p0, assistAthleteId: p1 }),
        tap({ kind: "injury_flag", minute: 9, athleteId: p2 }),
        tap({ kind: "note", minute: 10, noteText: "P2 limping, ice after" }),
      ] as never,
    },
    { authData: w.coach },
  );
});
afterAll(async () => {
  for (const k of ["match.eventLog", "ai.match.halfTime", "ai.match.reports"]) await flag(k, null);
});

describe("flags off", () => {
  it("ai.match.halfTime off: the capability is refused", async () => {
    expect(await code(halftime(w.coach))).toBe("invalid_argument");
  });
  it("ai.match.reports off: every report endpoint is not_found", async () => {
    expect(await code(generate(w.coach))).toBe("not_found");
    expect(await code(assistant.matchReports({ fixtureId }, { authData: w.coach }))).toBe(
      "not_found",
    );
    expect(
      await code(
        assistant.approveMatchReport(
          { idempotencyKey: idem(), id: "mrp_01JX0000000000000000000000" },
          { authData: w.coach },
        ),
      ),
    ).toBe("not_found");
  });
});

describe("half-time talk points", () => {
  beforeAll(() => flag("ai.match.halfTime", true));

  it("the coach gets points from the log: consented names only, no injury or note", async () => {
    const r = await halftime(w.coach);
    expect(r.aiGenerated).toBe(true);
    expect(r.text).toContain("P0");
    expect(r.text).not.toMatch(/"P1"|"P2"|limping|injur/i);
  });

  it("a guardian and medical staff can't ask", async () => {
    expect(await code(halftime(w.guardian))).toBe("permission_denied");
    expect(await code(halftime(medic()))).toBe("permission_denied");
  });
});

describe("match reports", () => {
  beforeAll(async () => {
    await flag("ai.match.reports", true);
  });

  it("only after the confirmed full time, and only for the team's coaches", async () => {
    expect(await code(generate(w.coach))).toBe("failed_precondition");
    await competition.syncMatchEvents(
      {
        idempotencyKey: idem(),
        fixtureId,
        events: [tap({ kind: "full_time", minute: 60 })] as never,
      },
      { authData: w.coach },
    );
    await competition.confirmFullTime(
      { idempotencyKey: idem(), fixtureId, version },
      { authData: w.coach },
    );
    // No existence leak: a guardian of a child in the squad gets not_found, like another coach.
    expect(await code(generate(w.guardian))).toBe("not_found");
    expect(await code(generate(w.otherCoach))).toBe("not_found");
  });

  it("an academy whose data region can't be read gets no draft and no model call (ACA-2747)", async () => {
    await withUnknownRegion(() =>
      expect(generate(w.coach)).rejects.toMatchObject({
        code: "failed_precondition",
        message: RESIDENCY_MESSAGE.region_unknown,
      }),
    );
    const staff = await assistant.matchReports({ fixtureId }, { authData: w.coach });
    expect(staff.reports).toHaveLength(0);
  });

  it("drafts per role: the guardian report is the own consented child only", async () => {
    const r = await generate(w.coach);
    const roles = r.reports.map((x) => `${x.role}:${x.subjectAthleteId ?? ""}`).sort();
    expect(roles).toEqual(["coach:", `guardian:${w.u10.athletes[0]}`, "owner:"]);
    expect(r.reports.every((x) => x.status === "draft" && x.aiGenerated)).toBe(true);
    const g = r.reports.find((x) => x.role === "guardian")!;
    expect(g.body).toContain("P0");
    expect(g.body).not.toMatch(/"P1"|"P2"|limping|injur/i);
    const owner = r.reports.find((x) => x.role === "owner")!;
    expect(owner.body).not.toMatch(/"P0"|ath_/);
  });

  it("an athlete under 18 gets no report of their own (the squad is under 18: no athlete draft)", async () => {
    const staff = await assistant.matchReports({ fixtureId }, { authData: w.coach });
    expect(staff.reports.length).toBeGreaterThan(0);
    expect(staff.reports.some((x) => x.role === "athlete")).toBe(false);
  });

  it("a draft is invisible to families until a coach approves it; the push names no child", async () => {
    const before = await assistant.matchReports({ fixtureId }, { authData: w.guardian });
    expect(before.reports).toEqual([]);
    const staff = await assistant.matchReports({ fixtureId }, { authData: w.coach });
    const g = staff.reports.find((x) => x.role === "guardian")!;
    expect(
      await code(
        assistant.approveMatchReport(
          { idempotencyKey: idem(), id: g.id },
          { authData: w.guardian },
        ),
      ),
    ).toBe("not_found");
    const ok = await assistant.approveMatchReport(
      { idempotencyKey: idem(), id: g.id, body: "P0 played the whole match and scored." },
      { authData: w.coach },
    );
    expect(ok.status).toBe("approved");
    const after = await assistant.matchReports({ fixtureId }, { authData: w.guardian });
    expect(after.reports.map((x) => x.subjectAthleteId)).toEqual([w.u10.athletes[0]]);
    expect(after.reports[0]!.body).toBe("P0 played the whole match and scored.");
    // Approved once: approving again is refused.
    expect(
      await code(
        assistant.approveMatchReport({ idempotencyKey: idem(), id: g.id }, { authData: w.coach }),
      ),
    ).toBe("failed_precondition");
  });

  it("medical staff get the injury follow-up list and no AI", async () => {
    const m = medic();
    expect(await code(generate(m))).toBe("permission_denied");
    const r = await assistant.matchReports({ fixtureId }, { authData: m });
    expect(r.reports).toEqual([]);
    expect(r.injuryFollowUp.map((x) => x.athleteId)).toEqual([w.u10.athletes[2]]);
  });
});

describe("tenant isolation (another academy, same flags)", () => {
  it("academy B can't list, generate, approve or discard academy A's reports", async () => {
    const b = await world("mreportsx");
    await config.setFlagOverride(
      {
        idempotencyKey: idem(),
        layer: "tenant",
        tenantId: b.tenantId,
        key: "ai.match.reports",
        value: true,
        reason: "test",
      },
      { authData: operator },
    );
    const mine = await assistant.matchReports({ fixtureId }, { authData: w.coach });
    expect(mine.reports.length).toBeGreaterThan(0);
    const draft = mine.reports.find((x) => x.status === "draft")!;
    for (const who of [b.owner, b.coach]) {
      // Not staff of A's fixture: not_found, or a family's empty list — never A's reports.
      const listed = await assistant.matchReports({ fixtureId }, { authData: who }).then(
        (r) => r.reports.length,
        (e: unknown) => (e as { code?: string }).code,
      );
      expect([0, "not_found"]).toContain(listed);
      expect(await code(generate(who))).toBe("not_found");
      for (const r of mine.reports) {
        expect(
          await code(
            assistant.approveMatchReport({ idempotencyKey: idem(), id: r.id }, { authData: who }),
          ),
        ).toBe("not_found");
        expect(
          await code(
            assistant.discardMatchReport({ idempotencyKey: idem(), id: r.id }, { authData: who }),
          ),
        ).toBe("not_found");
      }
    }
    // A's draft is untouched.
    const again = await assistant.matchReports({ fixtureId }, { authData: w.coach });
    expect(again.reports.find((x) => x.id === draft.id)?.status).toBe("draft");
    await config.setFlagOverride(
      {
        idempotencyKey: idem(),
        layer: "tenant",
        tenantId: b.tenantId,
        key: "ai.match.reports",
        value: null,
        reason: "test",
      },
      { authData: operator },
    );
  });
});

describe("retention", () => {
  const day = 86_400_000;
  const at = (days: number) => new Date(Date.now() + days * day).toISOString();
  const staff = async () =>
    (await assistant.matchReports({ fixtureId }, { authData: w.coach })).reports;
  const rowsOf = async () =>
    withTenant(await getOrm(), { tenantID: w.tenantId }, (em) =>
      em.find(MatchReportRow, { fixtureId: fixtureId as never }),
    );

  it("drafts go 90 days after they were made; an approved report with an under-18 squad is kept 7 years from approval", async () => {
    const before = await staff();
    expect(before.some((x) => x.status === "draft")).toBe(true);
    expect(before.some((x) => x.status === "approved")).toBe(true);
    // Fixed at approval: the squad is under 18, so 7 years.
    const approved = (await rowsOf()).filter((r) => r.status === "approved");
    expect(approved.length).toBeGreaterThan(0);
    for (const r of approved) {
      const want = new Date(r.approvedAt!);
      want.setUTCFullYear(want.getUTCFullYear() + 7);
      expect(r.retainUntil?.toISOString()).toBe(want.toISOString());
    }
    await assistant.purgeOldMatchReports({ at: at(89) });
    expect(await staff()).toHaveLength(before.length);
    await assistant.purgeOldMatchReports({ at: at(91) });
    const left = await staff();
    expect(left.length).toBeGreaterThan(0);
    expect(left.every((x) => x.status === "approved")).toBe(true);
    // Day 366 and 6 years 364 days: still kept.
    await assistant.purgeOldMatchReports({ at: at(366) });
    expect(await staff()).toHaveLength(left.length);
    await assistant.purgeOldMatchReports({ at: at(6 * 365 + 364) });
    expect(await staff()).toHaveLength(left.length);
    // After 7 years (plus the leap days and the day the test spent): gone.
    await assistant.purgeOldMatchReports({ at: at(7 * 365 + 3) });
    expect(await staff()).toEqual([]);
  });

  it("an adult-only report is kept 2 years; the period is the messages rule", async () => {
    const approvedAt = new Date("2026-03-01T10:00:00.000Z");
    expect(reportRetainUntil(approvedAt, false).toISOString()).toBe("2028-03-01T10:00:00.000Z");
    expect(reportRetainUntil(approvedAt, true).toISOString()).toBe("2033-03-01T10:00:00.000Z");
    expect(reportRetainUntil(approvedAt, true).toISOString()).toBe(
      recordRetainUntil(approvedAt.toISOString(), true),
    );
  });
});
