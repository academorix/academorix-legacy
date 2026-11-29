import { describe, expect, it } from "vitest";

import {
  approvalId,
  checkApprovalDecision,
  checkScheduleConflictDraft,
  clashBranchPath,
  countApprovals,
  isApprovalOverdue,
  parseApprovalId,
  reachesBranch,
  scheduleConflictView,
  sortApprovals,
} from "../approvals";
import {
  checkDayPassSale,
  checkDayPassUse,
  dayPassQrPayload,
  dayPassRemaining,
  parseDayPassQr,
} from "../day-passes";
import {
  deskBranches,
  inDeskBranch,
  kioskAutoSignOutMinutes,
  kioskIdleState,
  resolveDeskBranch,
} from "../desk-settings";
import {
  arrivalState,
  countArrivals,
  isDeskStage,
  sessionPhase,
  walkInLookup,
  walkInScore,
  type LookupCandidate,
} from "../reception";
import {
  checkVisitorCheckOut,
  isPastRetention,
  nextBadge,
  purposeNearMinors,
  REDACTED_VISITOR_NAME,
  redactVisitor,
  validateVisitorDraft,
  visitorFlags,
  visitorRetainUntil,
  type VisitorEntry,
} from "../visitors";

const NOW = new Date("2026-09-28T15:00:00.000Z");

const visitor = (over: Partial<VisitorEntry> = {}): VisitorEntry => ({
  id: "vis_1",
  name: "Ahmed K.",
  company: "CoolAir",
  purpose: "contractor",
  hostName: "Hessa",
  hostUserId: "usr_hessa",
  badge: "V-001",
  area: "Pool deck",
  nearMinors: true,
  escortUserId: null,
  escortName: null,
  inAt: "2026-09-28T14:00:00.000Z",
  outAt: null,
  checkedInBy: "usr_hessa",
  redactedAt: null,
  ...over,
});

describe("visitor log", () => {
  it("validates a draft with minimal PII", () => {
    expect(
      validateVisitorDraft({ name: "", purpose: "meeting", hostName: "", area: "" }),
    ).toMatchObject({
      name: expect.any(String),
      hostName: expect.any(String),
      area: expect.any(String),
    });
    expect(
      validateVisitorDraft({
        name: "Ahmed 0501234567",
        purpose: "meeting",
        hostName: "Reem",
        area: "Office",
      }).name,
    ).toMatch(/no phone/);
    expect(
      validateVisitorDraft({
        name: "Ahmed K.",
        purpose: "meeting",
        hostName: "Reem",
        area: "Office",
      }),
    ).toEqual({});
  });

  it("hands out the lowest free badge", () => {
    expect(nextBadge([])).toBe("V-001");
    expect(nextBadge([{ badge: "V-001" }, { badge: "V-003" }])).toBe("V-002");
  });

  it("signs out once, never before sign-in", () => {
    expect(checkVisitorCheckOut(visitor(), NOW.toISOString())).toBeNull();
    expect(checkVisitorCheckOut(visitor(), "2026-09-28T13:00:00.000Z")).toMatch(/before/);
    expect(checkVisitorCheckOut(visitor({ outAt: NOW.toISOString() }), NOW.toISOString())).toMatch(
      /already/,
    );
  });

  it("keeps names for 30 days after sign-out, then redacts", () => {
    expect(visitorRetainUntil(visitor())).toBeNull();
    const left = visitor({ outAt: "2026-08-01T10:00:00.000Z" });
    expect(visitorRetainUntil(left)).toBe("2026-08-31T10:00:00.000Z");
    expect(isPastRetention(left, NOW)).toBe(true);
    expect(isPastRetention(visitor({ outAt: "2026-09-20T10:00:00.000Z" }), NOW)).toBe(false);
    const r = redactVisitor(left, NOW.toISOString());
    expect(r.name).toBe(REDACTED_VISITOR_NAME);
    expect(r.company).toBeNull();
    expect(redactVisitor(r, "2027-01-01T00:00:00.000Z").redactedAt).toBe(NOW.toISOString());
  });

  it("flags a visitor near minors without an escort", () => {
    expect(purposeNearMinors("contractor")).toBe(true);
    expect(purposeNearMinors("delivery")).toBe(false);
    expect(visitorFlags(visitor(), NOW)).toEqual(["unescorted_with_minors"]);
    expect(visitorFlags(visitor({ escortUserId: "usr_reem" }), NOW)).toEqual([]);
    expect(
      visitorFlags(visitor({ nearMinors: false, inAt: "2026-09-28T05:00:00.000Z" }), NOW),
    ).toEqual(["overstay"]);
    expect(visitorFlags(visitor({ outAt: NOW.toISOString() }), NOW)).toEqual([]);
  });
});

describe("day passes", () => {
  const venue = { id: "pool", name: "Leisure pool", dailyCapacity: 3 };
  const passes = [
    { venueId: "pool", validOn: "2026-09-28", status: "valid" as const },
    { venueId: "pool", validOn: "2026-09-28", status: "used" as const },
    { venueId: "pool", validOn: "2026-09-28", status: "void" as const },
    { venueId: "pool", validOn: "2026-09-29", status: "valid" as const },
    { venueId: "gym", validOn: "2026-09-28", status: "valid" as const },
  ];

  it("counts every non-void pass for that venue and day", () => {
    expect(dayPassRemaining(venue, passes, "2026-09-28")).toBe(1);
    expect(dayPassRemaining(venue, passes, "2026-09-30")).toBe(3);
  });

  it("refuses over capacity, past dates and silly quantities", () => {
    const base = { venue, passes, on: "2026-09-28", today: "2026-09-28" };
    expect(checkDayPassSale({ ...base, quantity: 1 })).toBeNull();
    expect(checkDayPassSale({ ...base, quantity: 2 })).toMatch(/Only 1 pass left/);
    expect(checkDayPassSale({ ...base, quantity: 0 })).toMatch(/at least one/);
    expect(checkDayPassSale({ ...base, on: "2026-09-27", quantity: 1 })).toMatch(/past/);
    expect(checkDayPassSale({ ...base, passes: [...passes, passes[0]!], quantity: 1 })).toMatch(
      /full/,
    );
  });

  it("scans a pass once, on its day", () => {
    expect(checkDayPassUse({ status: "valid", validOn: "2026-09-28" }, "2026-09-28")).toBeNull();
    expect(checkDayPassUse({ status: "used", validOn: "2026-09-28" }, "2026-09-28")).toMatch(
      /already/,
    );
    expect(checkDayPassUse({ status: "valid", validOn: "2026-09-29" }, "2026-09-28")).toMatch(
      /for 2026-09-29/,
    );
    expect(checkDayPassUse({ status: "void", validOn: "2026-09-28" }, "2026-09-28")).toMatch(
      /voided/,
    );
  });
});

describe("reception board", () => {
  it("maps the safety timeline to arrival states", () => {
    expect(arrivalState(null, false)).toBe("expected");
    expect(arrivalState(null, true)).toBe("not_coming");
    expect(arrivalState("checked_in", false)).toBe("checked_in");
    expect(arrivalState("ended", false)).toBe("done");
    expect(countArrivals(["expected", "arrived", "checked_in", "not_coming", "picked_up"])).toEqual(
      {
        expected: 1,
        here: 2,
        notComing: 1,
        pickedUp: 1,
        total: 5,
      },
    );
  });

  it("lets the desk record only arrival and check-in", () => {
    expect(isDeskStage("arrived")).toBe(true);
    expect(isDeskStage("checked_in")).toBe(true);
    expect(isDeskStage("running")).toBe(false);
    expect(isDeskStage("picked_up")).toBe(false);
  });

  it("phases sessions around the arrival window", () => {
    const s = {
      startsAt: "2026-09-28T16:00:00.000Z",
      endsAt: "2026-09-28T17:30:00.000Z",
      meetAt: "2026-09-28T15:45:00.000Z",
    };
    expect(sessionPhase(s, new Date("2026-09-28T14:00:00.000Z"))).toBe("upcoming");
    expect(sessionPhase(s, new Date("2026-09-28T15:30:00.000Z"))).toBe("arriving");
    expect(sessionPhase(s, new Date("2026-09-28T16:30:00.000Z"))).toBe("live");
    expect(sessionPhase(s, new Date("2026-09-28T18:00:00.000Z"))).toBe("finished");
  });

  it("finds walk-ins by name, other terms or the end of a phone number", () => {
    const people: LookupCandidate[] = [
      {
        id: "ath_adam",
        kind: "athlete",
        name: "Adam Al Mansoori",
        terms: ["U10 Boys"],
        phoneDigits: null,
      },
      {
        id: "usr_sara",
        kind: "guardian",
        name: "Sara Al Mansoori",
        terms: ["Adam", "Layla"],
        phoneDigits: "971501114417",
      },
      {
        id: "ath_layla",
        kind: "athlete",
        name: "Layla Al Mansoori",
        terms: ["Swim"],
        phoneDigits: null,
      },
    ];
    expect(walkInLookup(people, "adam").map((p) => p.id)).toEqual(["ath_adam", "usr_sara"]);
    expect(walkInLookup(people, "sara man").map((p) => p.id)).toEqual(["usr_sara"]);
    expect(walkInLookup(people, "4417").map((p) => p.id)).toEqual(["usr_sara"]);
    expect(walkInLookup(people, "9715")).toEqual([]);
    expect(walkInScore(people[0]!, "a")).toBe(0);
  });
});

describe("approvals inbox", () => {
  it("round-trips ids", () => {
    expect(parseApprovalId(approvalId("refund", "rfd_0001"))).toEqual({
      kind: "refund",
      sourceId: "rfd_0001",
    });
    expect(parseApprovalId("nope")).toBeNull();
    expect(parseApprovalId("bogus:x")).toBeNull();
  });

  it("goes overdue after the kind's SLA", () => {
    expect(isApprovalOverdue("document", "2026-09-27T14:00:00.000Z", NOW)).toBe(true);
    expect(isApprovalOverdue("transfer", "2026-09-27T14:00:00.000Z", NOW)).toBe(false);
  });

  it("sorts high priority, then overdue, then oldest", () => {
    const rows = [
      { id: "a", priority: "normal" as const, overdue: false, requestedAt: "2026-09-20" },
      { id: "b", priority: "normal" as const, overdue: true, requestedAt: "2026-09-25" },
      { id: "c", priority: "high" as const, overdue: false, requestedAt: "2026-09-27" },
      { id: "d", priority: "normal" as const, overdue: true, requestedAt: "2026-09-21" },
    ];
    expect(sortApprovals(rows).map((r) => r.id)).toEqual(["c", "d", "b", "a"]);
  });

  it("counts and gates decisions", () => {
    const yes = { decide: true, blocker: null };
    const no = { decide: false, blocker: "Only finance can approve refunds" };
    const c = countApprovals([
      { kind: "refund", overdue: true, can: yes },
      { kind: "refund", overdue: false, can: no },
      { kind: "leave", overdue: false, can: yes },
    ]);
    expect(c.total).toBe(3);
    expect(c.overdue).toBe(1);
    expect(c.decidable).toBe(2);
    expect(c.byKind.refund).toBe(2);
    expect(c.byKind.document).toBe(0);
    expect(checkApprovalDecision({ can: no, noteRequiredToReject: true }, true, null)).toMatch(
      /finance/,
    );
    expect(checkApprovalDecision({ can: yes, noteRequiredToReject: true }, false, " ")).toMatch(
      /why/,
    );
    expect(checkApprovalDecision({ can: yes, noteRequiredToReject: true }, true, null)).toBeNull();
  });
});

describe("coach clash across branches (D3)", () => {
  const a = "acad.jbr.u12";
  const b = "acad.marina.u10";

  it("parses the new kind and finds the branch of a team node", () => {
    expect(parseApprovalId("schedule_conflict:apr_1")).toEqual({
      kind: "schedule_conflict",
      sourceId: "apr_1",
    });
    expect(clashBranchPath(a)).toBe("acad.jbr");
    expect(clashBranchPath("acad")).toBe("acad");
  });

  it("only escalates a clash across two branches, with a resolution", () => {
    const start = "2026-11-02T15:00:00Z";
    const end = "2026-11-02T16:00:00Z";
    expect(
      checkScheduleConflictDraft({
        requesterScopePath: a,
        otherScopePath: b,
        resolution: "cancel",
      }),
    ).toBeNull();
    expect(
      checkScheduleConflictDraft({
        requesterScopePath: a,
        otherScopePath: b,
        resolution: "move",
        start,
        end,
      }),
    ).toBeNull();
    expect(
      checkScheduleConflictDraft({
        requesterScopePath: a,
        otherScopePath: "acad.jbr.u14",
        resolution: "cancel",
      }),
    ).toMatch(/same branch/);
    expect(
      checkScheduleConflictDraft({
        requesterScopePath: a,
        otherScopePath: b,
        resolution: "move",
        start: end,
        end: start,
      }),
    ).toMatch(/new time/);
    expect(
      checkScheduleConflictDraft({ requesterScopePath: a, otherScopePath: b, resolution: "swap" }),
    ).toMatch(/moves or is cancelled/);
  });

  it("addresses both branches' staff and the academy's, not a third branch", () => {
    expect(reachesBranch(["acad.marina.u10"], "acad.marina")).toBe(true);
    expect(reachesBranch(["acad"], "acad.marina")).toBe(true);
    expect(reachesBranch(["acad.jbr"], "acad.marina")).toBe(false);
    expect(reachesBranch(["acad.marinaview"], "acad.marina")).toBe(false);
  });

  it("shows the other branch's coach the slot and the change only", () => {
    const row = {
      summary: "Move to Mon 18:00–19:00 · Sam is needed for the U12 cup tie",
      requestedByName: "Jo Coach",
      publicSummary: "Move to Mon 18:00–19:00",
      requesterBranchPath: "acad.jbr",
    };
    expect(scheduleConflictView(row, ["acad.jbr.u12"])).toEqual({
      summary: row.summary,
      requestedByName: "Jo Coach",
    });
    const other = scheduleConflictView(row, ["acad.marina.u10"]);
    expect(other).toEqual({ summary: row.publicSummary, requestedByName: "Another branch" });
    expect(JSON.stringify(other)).not.toMatch(/Sam|cup|Jo Coach/);
  });
});

describe("day pass QR", () => {
  it("round-trips the pass id and accepts a bare id from a typed scanner", () => {
    expect(parseDayPassQr(dayPassQrPayload("dps_01JQABC"))).toBe("dps_01JQABC");
    expect(parseDayPassQr(" dps_01JQABC ")).toBe("dps_01JQABC");
  });
  it("rejects anything that is not a day pass", () => {
    expect(parseDayPassQr("academorix://pickup?code=123456")).toBeNull();
    expect(parseDayPassQr("ath_01JQABC")).toBeNull();
    expect(parseDayPassQr("academorix://day-pass?id=dps_1;drop")).toBeNull();
  });
});

describe("desk settings (spec 057 V.28)", () => {
  const nodes = [
    { id: "scp_root", type: "academy", name: "Elite", path: "elite" },
    { id: "scp_mar", type: "branch", name: "Marina", path: "elite.marina" },
    { id: "scp_dt", type: "branch", name: "Downtown", path: "elite.downtown" },
    { id: "scp_old", type: "branch", name: "Old", path: "elite.old", status: "archived" },
    { id: "scp_u9", type: "team", name: "U9", path: "elite.downtown.u9" },
  ];

  it("lists the live branch nodes by name", () => {
    expect(deskBranches(nodes).map((b) => b.id)).toEqual(["scp_dt", "scp_mar"]);
  });

  it("opens on the saved branch, else the first; a stale id never selects", () => {
    const branches = deskBranches(nodes);
    expect(resolveDeskBranch("scp_mar", branches)?.id).toBe("scp_mar");
    expect(resolveDeskBranch("", branches)?.id).toBe("scp_dt");
    expect(resolveDeskBranch("scp_other_tenant", branches)?.id).toBe("scp_dt");
    expect(resolveDeskBranch(null, branches)?.id).toBe("scp_dt");
  });

  it("does not filter when there is nothing to choose", () => {
    expect(resolveDeskBranch("scp_dt", deskBranches(nodes).slice(0, 1))).toBeNull();
    expect(resolveDeskBranch("scp_dt", [])).toBeNull();
  });

  it("keeps rows of the branch's subtree only", () => {
    expect(inDeskBranch("elite.downtown.u9", "elite.downtown")).toBe(true);
    expect(inDeskBranch("elite.marina.u9", "elite.downtown")).toBe(false);
    expect(inDeskBranch("elite.marina.u9", null)).toBe(true);
  });

  it("reads the sign-out minutes inside the setting's bounds", () => {
    expect(kioskAutoSignOutMinutes(30)).toBe(30);
    expect(kioskAutoSignOutMinutes(undefined)).toBe(15);
    expect(kioskAutoSignOutMinutes(0)).toBe(15);
    expect(kioskAutoSignOutMinutes(241)).toBe(15);
    expect(kioskAutoSignOutMinutes(2.5)).toBe(15);
    expect(kioskAutoSignOutMinutes("20")).toBe(15);
  });

  it("warns in the last minute and expires at the limit", () => {
    const min = 60_000;
    expect(kioskIdleState(0, 5 * min, 15).state).toBe("active");
    expect(kioskIdleState(0, 14 * min + 1, 15)).toEqual({ state: "warning", remainingMs: min - 1 });
    expect(kioskIdleState(0, 15 * min, 15)).toEqual({ state: "expired", remainingMs: 0 });
    expect(kioskIdleState(10 * min, 0, 15)).toEqual({ state: "active", remainingMs: 15 * min });
  });
});
