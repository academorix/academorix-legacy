import { describe, expect, it } from "vitest";

import {
  archiveStartsAt,
  deletionDeadline,
  dueTrialNotice,
  END_OF_SERVICE,
  endOfServiceBase,
  endOfServiceFromProblem,
  endOfServiceFromValue,
  endOfServicePhase,
  erasureStartsAt,
  TRIAL_NOTICE_OFFSETS,
  trialNoticeFacts,
  trialNoticeStage,
  trialSweepStep,
  type TrialSweepInput,
} from "../end-of-service";

const DAY = 86_400_000;
const HOUR = 3_600_000;
const END = new Date("2027-01-16T09:00:00Z");
const IN_FORCE = new Date("2027-01-01T00:00:00Z");
const at = (days: number, hours = 0) => new Date(END.getTime() + days * DAY + hours * HOUR);

describe("the end-of-service windows (T09)", () => {
  it("export runs days 1–30, the archive days 31–90, and deletion lands inside day 90", () => {
    expect(END_OF_SERVICE).toMatchObject({ exportDays: 30, deleteByDay: 90 });
    expect(archiveStartsAt(END)).toEqual(at(30));
    expect(deletionDeadline(END)).toEqual(at(90));
    expect(erasureStartsAt(END).getTime()).toBeGreaterThan(at(89).getTime());
    expect(erasureStartsAt(END).getTime()).toBeLessThan(at(90).getTime());
  });

  it("names the phase on each side of every boundary", () => {
    expect(endOfServicePhase(END, at(0, -1))).toBeNull();
    expect(endOfServicePhase(END, at(0))).toBe("export");
    expect(endOfServicePhase(END, at(29, 23))).toBe("export");
    expect(endOfServicePhase(END, at(30))).toBe("archive");
    expect(endOfServicePhase(END, at(89))).toBe("archive");
    expect(endOfServicePhase(END, erasureStartsAt(END))).toBe("erase_due");
    expect(endOfServicePhase(END, at(120))).toBe("erase_due");
  });

  it("counts from the later of the trial's end and the day the lifecycle took force", () => {
    expect(endOfServiceBase(END, null)).toBeNull();
    expect(endOfServiceBase(END, new Date("not a date"))).toBeNull();
    expect(endOfServiceBase(END, IN_FORCE)).toEqual(END);
    const late = new Date("2027-03-01T00:00:00Z");
    expect(endOfServiceBase(END, late)).toEqual(late);
  });
});

describe("legal.endOfService.from", () => {
  it("reads a real day, and anything else as not in force", () => {
    expect(endOfServiceFromValue("2027-01-01")).toEqual(new Date("2027-01-01T00:00:00Z"));
    for (const v of ["", "  ", null, undefined, 20270101, "2027-02-30", "1 Jan 2027", "2027-1-1"])
      expect(endOfServiceFromValue(v)).toBeNull();
  });

  it("the setting accepts empty or a real day only", () => {
    expect(endOfServiceFromProblem("")).toBeNull();
    expect(endOfServiceFromProblem("2027-01-01")).toBeNull();
    expect(endOfServiceFromProblem("2027-02-30")).toMatch(/YYYY-MM-DD/);
  });
});

describe("trial notices (T11): −7, −1, expiry, +30, +60, +83, +89", () => {
  it("is exactly the approved schedule", () => {
    expect([...TRIAL_NOTICE_OFFSETS]).toEqual([-7, -1, 0, 30, 60, 83, 89]);
  });

  it("sends each offset once, on its own day, in order", () => {
    let last: number | null = null;
    const sent: number[] = [];
    const late: number[] = [];
    // Hourly sweeps from 10 days before the end to the day after deletion.
    for (let h = -10 * 24; h <= 91 * 24; h++) {
      const due = dueTrialNotice(END, last, at(0, h), 15, END);
      if (due === null) continue;
      sent.push(due);
      late.push(at(0, h).getTime() - at(due).getTime());
      last = due;
    }
    expect(late.every((ms) => ms >= 0 && ms < HOUR)).toBe(true);
    expect(sent).toEqual([-7, -1, 0, 30, 60, 83, 89]);
  });

  for (const offset of TRIAL_NOTICE_OFFSETS) {
    it(`offset ${offset}: due at its time, not an hour before, and not twice`, () => {
      const prev = TRIAL_NOTICE_OFFSETS[TRIAL_NOTICE_OFFSETS.indexOf(offset) - 1] ?? null;
      expect(dueTrialNotice(END, prev, at(offset, -1), 15, END)).toBeNull();
      expect(dueTrialNotice(END, prev, at(offset), 15, END)).toBe(offset);
      expect(dueTrialNotice(END, offset, at(offset, 1), 15, END)).toBeNull();
    });
  }

  it("a missed notice is superseded by the next, never sent late", () => {
    expect(dueTrialNotice(END, -7, at(31), 15, END)).toBe(30);
    expect(dueTrialNotice(END, null, at(-1), 15, END)).toBe(-1);
  });

  it("a short trial skips an offset before its first day", () => {
    expect(dueTrialNotice(END, null, at(-7), 5, END)).toBeNull();
    expect(dueTrialNotice(END, null, at(-1), 5, END)).toBe(-1);
  });

  it("nothing is due after the deletion deadline", () => {
    expect(dueTrialNotice(END, 89, at(90), 15, END)).toBeNull();
    expect(dueTrialNotice(END, null, at(91), 15, END)).toBeNull();
  });

  it("while the lifecycle is not in force only the notices up to the expiry go out", () => {
    expect(dueTrialNotice(END, null, at(-7), 15, null)).toBe(-7);
    expect(dueTrialNotice(END, -1, at(0), 15, null)).toBe(0);
    expect(dueTrialNotice(END, 0, at(30), 15, null)).toBeNull();
    expect(dueTrialNotice(END, 0, at(400), 15, null)).toBeNull();
  });

  it("an academy whose trial ended before the lifecycle took force gets every later notice from that day", () => {
    const from = at(200);
    expect(dueTrialNotice(END, 0, at(229), 15, from)).toBeNull();
    expect(dueTrialNotice(END, 0, at(230), 15, from)).toBe(30);
    expect(dueTrialNotice(END, 83, at(289), 15, from)).toBe(89);
  });

  it("names each notice's stage and its facts", () => {
    expect(TRIAL_NOTICE_OFFSETS.map(trialNoticeStage)).toEqual([
      "ending",
      "ending",
      "ended",
      "archived",
      "deleting",
      "deleting",
      "deleting",
    ]);
    expect(trialNoticeFacts(-7, END, at(-7), END)).toMatchObject({ stage: "ending", daysLeft: 7 });
    expect(trialNoticeFacts(0, END, at(0), END)).toMatchObject({
      stage: "ended",
      daysLeft: 30,
      exportUntil: at(30).toISOString(),
      deletesOn: at(90).toISOString(),
    });
    expect(trialNoticeFacts(30, END, at(30), END)).toMatchObject({
      stage: "archived",
      daysLeft: 60,
    });
    expect(trialNoticeFacts(83, END, at(83), END)).toMatchObject({ daysLeft: 7 });
    expect(trialNoticeFacts(89, END, at(89), END)).toMatchObject({ daysLeft: 1 });
    expect(trialNoticeFacts(0, END, at(0), null)).toMatchObject({
      exportUntil: null,
      deletesOn: null,
    });
  });
});

describe("the trial sweep's decision", () => {
  const input = (over: Partial<TrialSweepInput>): TrialSweepInput => ({
    planStatus: "trialing",
    trialEndsAt: END,
    trialDays: 15,
    lastNotice: null,
    tenantStatus: "active",
    closureSource: null,
    founding: false,
    inForceFrom: IN_FORCE,
    ...over,
  });

  it("expiry only ever makes the plan read-only: no paid conversion without the academy's checkout", () => {
    const s = trialSweepStep(input({ lastNotice: -1 }), at(0));
    expect(s).toMatchObject({ expire: true, notice: 0, archive: false, restore: false });
    // Nothing in the step can make a plan active or start a charge: its only plan change is expire.
    expect(Object.keys(s).sort()).toEqual(["archive", "eraseAfter", "expire", "notice", "restore"]);
    // An expired academy stays read-only for the whole lifecycle; the sweep never activates it.
    for (const d of [1, 30, 60, 83, 89, 95])
      expect(trialSweepStep(input({ planStatus: "read_only", lastNotice: 0 }), at(d)).expire).toBe(
        false,
      );
  });

  it("before the end: a notice, no expiry", () => {
    expect(trialSweepStep(input({}), at(-7))).toMatchObject({ expire: false, notice: -7 });
    expect(trialSweepStep(input({ lastNotice: -7 }), at(-3))).toMatchObject({ notice: null });
  });

  it("a founding academy's free months get no pre-expiry notice, but the ones after it", () => {
    expect(trialSweepStep(input({ founding: true }), at(-1)).notice).toBeNull();
    expect(trialSweepStep(input({ founding: true }), at(0))).toMatchObject({
      expire: true,
      notice: 0,
    });
  });

  it("after the export window the academy is archived, erasure set inside day 90", () => {
    const s = trialSweepStep(input({ planStatus: "read_only", lastNotice: 0 }), at(30));
    expect(s).toMatchObject({ archive: true, notice: 30 });
    expect(s.eraseAfter).toEqual(erasureStartsAt(END));
    // Already archived (trial-expiry closure): reminders continue, no second closure.
    const archived = input({
      planStatus: "read_only",
      lastNotice: 30,
      tenantStatus: "closing",
      closureSource: "trial_expiry",
    });
    expect(trialSweepStep(archived, at(60))).toMatchObject({ archive: false, notice: 60 });
    expect(trialSweepStep({ ...archived, lastNotice: 60 }, at(83)).notice).toBe(83);
    expect(trialSweepStep({ ...archived, lastNotice: 83 }, at(89)).notice).toBe(89);
  });

  it("choosing a plan during the archive restores the academy", () => {
    const s = trialSweepStep(
      input({ planStatus: "active", tenantStatus: "closing", closureSource: "trial_expiry" }),
      at(45),
    );
    expect(s).toEqual({
      expire: false,
      notice: null,
      archive: false,
      eraseAfter: null,
      restore: true,
    });
  });

  it("leaves an owner's or operator's closure, erasure and suspension alone", () => {
    for (const [tenantStatus, closureSource] of [
      ["closing", "owner"],
      ["closing", "operator"],
      ["erasing", "trial_expiry"],
      ["erased", null],
      ["suspended", null],
    ] as const)
      expect(
        trialSweepStep(input({ planStatus: "read_only", tenantStatus, closureSource }), at(40)),
      ).toEqual({ expire: false, notice: null, archive: false, eraseAfter: null, restore: false });
  });

  it("archives and deletes nothing while the lifecycle is not in force", () => {
    const s = trialSweepStep(
      input({ planStatus: "read_only", lastNotice: 0, inForceFrom: null }),
      at(400),
    );
    expect(s).toMatchObject({ archive: false, notice: null, eraseAfter: null });
  });

  it("an active academy with an old trial date is never touched", () => {
    expect(trialSweepStep(input({ planStatus: "active" }), at(50))).toMatchObject({
      expire: false,
      notice: null,
      archive: false,
      restore: false,
    });
  });
});
