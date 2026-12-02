import { stableCodeIn } from "@academorix/domain";
import { withTenant } from "@academorix/db";
import { beforeAll, describe, expect, it } from "vitest";
import { config, safety, scheduling } from "~encore/clients";

import { gateTestOperator, idem } from "../../../../platform/service-kit/testing";
import { StaffStandingRow } from "../database/entities/entities";
import { getOrm } from "../database/orm";
import { STAFF_STANDING_FLAG } from "../modules/safety/actions/staff-standing";
import { careWorld, type CareWorld } from "./test-world";
import { dayFromNow } from "../../../../academorix/scheduling/src/__tests__/test-world";

/*
 * ACA-1372 (CTO ruling 27 Nov, final 2 Dec; HIGH: safeguarding, special-category data). Staff
 * under 18 and volunteers pass the same credential and background-check gate as staff, are never
 * the only adult in charge of a session, and never see medical, safeguarding or payroll data.
 * Threat model: a standing recorded by someone without safety.manage, another academy reading or
 * writing it, a session left to a 16-year-old alone, a DSL sharing a case with a volunteer, a
 * limited member named on a case before the rule, the flag turned off after use (must stay
 * closed). The date of birth is never stored. (iam's strip of medical / payroll / case
 * permissions is iam's `staff-limits.test.ts`.)
 */

interface Outcome {
  status: string;
  code: string | undefined;
}
const outcome = async (p: Promise<unknown>): Promise<Outcome> => {
  try {
    await p;
    return { status: "ok", code: undefined };
  } catch (e) {
    const status =
      e instanceof Error && "code" in e && typeof e.code === "string" ? e.code : String(e);
    const details = e instanceof Error && "details" in e ? e.details : undefined;
    return { status, code: stableCodeIn(details) };
  }
};

async function setFlag(tenantId: string, value: boolean | null): Promise<void> {
  await config.setFlagOverride(
    {
      idempotencyKey: idem(),
      layer: "tenant",
      tenantId,
      key: STAFF_STANDING_FLAG,
      value,
      reason: "test",
    },
    { authData: gateTestOperator },
  );
}

/** A date of birth `years` ago (plus a month, so the birthday is never today). */
const bornYearsAgo = (years: number) => {
  const d = new Date();
  d.setUTCFullYear(d.getUTCFullYear() - years);
  d.setUTCMonth(d.getUTCMonth() + 1);
  return d.toISOString().slice(0, 10);
};

const record = (w: CareWorld, staffId: string, volunteer: boolean, dateOfBirth: string | null) =>
  safety.saveStaffStanding(
    { idempotencyKey: idem(), staffId, volunteer, dateOfBirth },
    { authData: w.owner },
  );

const clearance = (w: CareWorld, staffIds: string[]) =>
  safety.staffClearance({ staffIds }, { authData: w.owner });

let A: CareWorld;
let B: CareWorld;

beforeAll(async () => {
  A = await careWorld("stda");
  B = await careWorld("stdb");
  await setFlag(B.tenantId, true);
});

describe("the switch", () => {
  it("off: recording is refused and nothing is stored", async () => {
    await setFlag(A.tenantId, false);
    expect(await outcome(record(A, A.staff.assistant, true, null))).toEqual({
      status: "failed_precondition",
      code: "safety_staff_standing_off",
    });
    const rows = await withTenant(await getOrm(), { tenantID: A.tenantId }, (em) =>
      em.find(StaffStandingRow, {}),
    );
    expect(rows).toHaveLength(0);
    await setFlag(A.tenantId, true);
  });
});

describe("recording a standing", () => {
  it("only safety.manage records it; the date of birth is never kept", async () => {
    expect(
      await outcome(
        safety.saveStaffStanding(
          {
            idempotencyKey: idem(),
            staffId: A.staff.assistant,
            volunteer: false,
            dateOfBirth: null,
          },
          { authData: A.coach },
        ),
      ),
    ).toMatchObject({ status: "permission_denied" });
    const dob = bornYearsAgo(16);
    const w = await record(A, A.staff.assistant, false, dob);
    expect(w).toMatchObject({ under18: true, volunteer: false, canLead: false, recorded: true });
    expect(w.adultOn).not.toBe(dob);
    const rows = await withTenant(await getOrm(), { tenantID: A.tenantId }, (em) =>
      em.find(StaffStandingRow, { staffId: A.staff.assistant as never }),
    );
    expect(rows).toHaveLength(1);
    expect(JSON.stringify(rows[0])).not.toContain(dob);
  });

  it("a future date of birth and a non-date are refused", async () => {
    for (const dateOfBirth of [dayFromNow(3), "16 years ago"])
      expect(await outcome(record(A, A.staff.head, false, dateOfBirth))).toEqual({
        status: "invalid_argument",
        code: "safety_staff_standing_invalid",
      });
  });
});

describe("rule 1: the same credential and background-check gate", () => {
  it("recording someone as under 18 or a volunteer never changes whether they are cleared", async () => {
    const before = (await clearance(A, [A.staff.head])).staff[0]!;
    await record(A, A.staff.head, true, bornYearsAgo(17));
    const after = (await clearance(A, [A.staff.head])).staff[0]!;
    expect(after.ok).toBe(before.ok);
    expect(after.blockedReason).toBe(before.blockedReason);
    expect(after.canLead).toBe(false);
    await record(A, A.staff.head, false, null);
  });
});

describe("rule 2: never the only adult in charge", () => {
  const draft = (coachStaffIds: string[]) => ({
    idempotencyKey: idem(),
    teamId: A.u10.id,
    kind: "training" as const,
    title: "Youth-led",
    startLocal: `${dayFromNow(9)}T06:00`,
    durationMinutes: 60,
    resourceIds: [],
    coachStaffIds,
    recurrence: null,
    skipBreaks: false,
    rsvp: { required: true, opensDaysBefore: 7, closesHoursBefore: 2, reminderHoursBefore: 24 },
    acknowledgeWarnings: true,
  });

  it("safety answers canLead: no for the under 18, yes for an adult employee", async () => {
    const { staff } = await clearance(A, [A.staff.assistant, A.staff.head]);
    expect(staff.find((s) => s.staffId === A.staff.assistant)?.canLead).toBe(false);
    expect(staff.find((s) => s.staffId === A.staff.head)?.canLead).toBe(true);
  });

  it("scheduling refuses a session with only the under 18; accepts it with an adult beside them", async () => {
    expect(
      await outcome(scheduling.createSessions(draft([A.staff.assistant]), { authData: A.owner })),
    ).toEqual({ status: "failed_precondition", code: "staff_no_adult_in_charge" });
    const ok = await scheduling.createSessions(draft([A.staff.assistant, A.staff.head]), {
      authData: A.owner,
    });
    expect(ok.eventIds.length).toBeGreaterThan(0);
  });

  it("another academy's standings never decide this academy's sessions", async () => {
    await record(B, B.staff.head, true, null);
    expect((await clearance(A, [A.staff.head])).staff[0]!.canLead).toBe(true);
  });
});

describe("rule 3: never safeguarding data", () => {
  it("a DSL can't share a case with them, and a case that named them before is gone for them", async () => {
    await safety.raiseConcern(
      {
        idempotencyKey: idem(),
        athleteId: A.u10.athletes[0]!,
        category: "welfare",
        severity: "medium",
        summary: "Mentioned not eating breakfast most days this week.",
      },
      // Raising a concern stays open to everyone, the under 18 included.
      { authData: A.coach },
    );
    const caseId = (await safety.safeguardingCases({ authData: A.dsl })).queue[0]!.id;
    // Named before the rule (adult employee then) ...
    await record(A, A.staff.head, false, null);
    await safety.updateSafeguardingCase(
      { idempotencyKey: idem(), caseId, note: "", addReader: A.headCoach.userID },
      { authData: A.dsl },
    );
    expect((await safety.safeguardingCase({ id: caseId }, { authData: A.headCoach })).id).toBe(
      caseId,
    );
    // ... then recorded as a volunteer: the case is not found for them, the list is closed.
    await record(A, A.staff.head, true, null);
    expect(
      await outcome(safety.safeguardingCase({ id: caseId }, { authData: A.headCoach })),
    ).toMatchObject({ status: "not_found" });
    expect(await outcome(safety.safeguardingCases({ authData: A.headCoach }))).toMatchObject({
      status: "permission_denied",
    });
    // And the under 18 can't be given it.
    expect(
      await outcome(
        safety.updateSafeguardingCase(
          { idempotencyKey: idem(), caseId, note: "", addReader: A.coach.userID },
          { authData: A.dsl },
        ),
      ),
    ).toEqual({ status: "failed_precondition", code: "safety_case_reader_limited" });
    await record(A, A.staff.head, false, null);
  });
});

describe("flag off after use fails closed", () => {
  it("a recorded standing keeps limiting, and can't be lifted while off", async () => {
    await setFlag(A.tenantId, false);
    expect((await clearance(A, [A.staff.assistant])).staff[0]!.canLead).toBe(false);
    expect(await outcome(record(A, A.staff.assistant, false, null))).toMatchObject({
      code: "safety_staff_standing_off",
    });
    expect((await clearance(A, [A.staff.assistant])).staff[0]!.canLead).toBe(false);
    await setFlag(A.tenantId, true);
  });
});

describe("tenant isolation", () => {
  it("another academy neither reads nor writes this academy's standings", async () => {
    expect(
      await outcome(safety.staffStanding({ staffId: A.staff.assistant }, { authData: B.owner })),
    ).toMatchObject({ status: "not_found" });
    expect(await outcome(record(B, A.staff.assistant, false, null))).toMatchObject({
      status: "not_found",
    });
    const mine = await safety.staffStanding({ staffId: A.staff.assistant }, { authData: A.owner });
    expect(mine).toMatchObject({ under18: true, canLead: false });
  });
});
