import { describe, expect, it } from "vitest";

import type { Store } from "../../reports/services/engine.service";
import { digestDue, familyDigest, staffDigest } from "../actions/weekly-digest.action";

/* Spec 057 V.42: the weekly digests — when they go, and what staff and families see. */

const DAY = 86_400_000;
// Sunday 25 Oct 2026, 14:00 UTC = 18:00 in Dubai.
const now = new Date("2026-10-25T14:00:00Z");
const at = (days: number, hour = 13) => new Date(Date.UTC(2026, 9, 25 + days, hour));

function store(): Store {
  const team = {
    id: "tea_u10",
    scopePath: "root.u10",
    name: "U10",
    sportKey: "football",
    branchScopeId: "scp_b",
    branchName: "Main",
    capacity: 12,
    coaches: [],
    status: "active",
  };
  return {
    timeZone: "Asia/Dubai",
    currency: "AED",
    teams: new Map([["tea_u10", team as never]]),
    athletes: new Map([["ath_omar", { name: "Omar Khalid", photoUrl: null }]]),
    enrollments: [
      {
        athleteId: "ath_omar",
        teamId: "tea_u10",
        startedOn: "2026-10-22",
        endedOn: null,
        endReason: null,
      },
    ],
    sessions: [
      {
        eventId: "evt_1",
        teamId: "tea_u10",
        title: "U10 Training",
        startsAt: at(2),
        endsAt: at(2, 14),
        status: "scheduled",
        venue: "Pitch 2",
        homeAway: null,
      },
      {
        eventId: "evt_far",
        teamId: "tea_u10",
        title: "U10 Training",
        startsAt: at(9),
        endsAt: at(9, 14),
        status: "scheduled",
        venue: "Pitch 2",
        homeAway: null,
      },
    ],
    marks: [],
    invoices: [
      {
        invoiceId: "inv_1",
        number: "INV-1",
        payerUserId: "usr_sara",
        athleteId: "ath_omar",
        currency: "AED",
        totalMinor: 50_000,
        amountDueMinor: 50_000,
        own: { currency: "AED", totalMinor: 50_000 },
        issuedAt: new Date(now.getTime() - 3 * DAY),
        dueOn: "2026-10-28",
        status: "issued",
      },
      {
        invoiceId: "inv_0",
        number: "INV-0",
        payerUserId: "usr_sara",
        athleteId: "ath_omar",
        currency: "AED",
        totalMinor: 20_000,
        amountDueMinor: 20_000,
        own: { currency: "AED", totalMinor: 20_000 },
        issuedAt: new Date(now.getTime() - 40 * DAY),
        dueOn: "2026-10-01",
        status: "overdue",
      },
    ],
    collections: [],
    refunds: [],
    paymentAttempts: [],
    leads: [],
    people: new Map(),
    whole: true,
  };
}

describe("digestDue", () => {
  it("is Sunday 18:00–18:59 in the academy's time zone", () => {
    expect(digestDue(now, "Asia/Dubai")).toEqual({ due: true, localDate: "2026-10-25" });
    expect(digestDue(new Date("2026-10-25T15:00:00Z"), "Asia/Dubai").due).toBe(false);
    expect(digestDue(now, "Europe/London").due).toBe(false);
  });

  it("follows the academy's day and hour, and never sends when off", () => {
    const fri = new Date("2026-10-23T04:30:00Z"); // Friday 08:30 in Dubai
    expect(digestDue(fri, "Asia/Dubai", { day: "fri", at: "08:00" }).due).toBe(true);
    expect(digestDue(fri, "Asia/Dubai", { day: "fri", at: "09:00" }).due).toBe(false);
    expect(digestDue(now, "Asia/Dubai", { day: "off", at: "18:00" }).due).toBe(false);
    // A malformed time keeps 18:00.
    expect(digestDue(now, "Asia/Dubai", { day: "sun", at: "6pm" }).due).toBe(true);
  });
});

describe("staffDigest", () => {
  it("counts next week's sessions and this week's sign-ups; no money without finance", () => {
    const d = staffDigest(store(), false, now);
    const h = Object.fromEntries(d.highlights.map((x) => [x.label, x.value]));
    expect(h["Sessions next week"]).toBe("1");
    expect(h["New sign-ups this week"]).toBe("1");
    expect(h["Collected this month"]).toBeUndefined();
    expect(d.preview.columns).toEqual(["When", "Session", "Venue"]);
    expect(d.preview.rows).toHaveLength(1);
    expect(d.preview.rows[0]![1]).toBe("U10 Training");
    expect(h["Assessments due"]).toBeUndefined();
    expect(h["Unread messages"]).toBeUndefined();
  });

  it("adds assessments due on the member's own teams and their unread messages", () => {
    const due = new Map([
      ["tea_u10", 3],
      ["tea_not_mine", 7],
    ]);
    const d = staffDigest(store(), false, now, { assessmentsDue: due, unread: 4 });
    const h = Object.fromEntries(d.highlights.map((x) => [x.label, x]));
    expect(h["Assessments due"]).toEqual({ label: "Assessments due", value: "3", tone: "warning" });
    expect(h["Unread messages"]!.value).toBe("4");
    const none = staffDigest(store(), false, now, { assessmentsDue: new Map([["tea_x", 2]]) });
    expect(none.highlights.some((x) => x.label === "Assessments due")).toBe(false);
  });
});

describe("familyDigest", () => {
  it("shows what is due this week, what is overdue and the children's sessions", () => {
    const d = familyDigest(store(), "usr_sara", now)!;
    const h = Object.fromEntries(d.highlights.map((x) => [x.label, x]));
    expect(h["Sessions next week"]!.value).toBe("1");
    expect(h["Due this week"]!.value).toMatch(/500/);
    expect(h["Overdue"]!.tone).toBe("danger");
    expect(d.preview.rows[0]![2]).toBe("Omar");
  });

  it("sends nothing to someone with no invoices, or with nothing to say", () => {
    expect(familyDigest(store(), "usr_other", now)).toBeNull();
    const quiet = store();
    quiet.sessions = [];
    quiet.invoices = quiet.invoices.map((i) => ({ ...i, status: "paid", amountDueMinor: 0 }));
    expect(familyDigest(quiet, "usr_sara", now)).toBeNull();
  });

  it("tells a family how many forms are waiting for their signature", () => {
    const quiet = store();
    quiet.sessions = [];
    quiet.invoices = [];
    const d = familyDigest(quiet, "usr_mum", now, [], { formsToSign: 2 })!;
    const h = Object.fromEntries(d.highlights.map((x) => [x.label, x]));
    expect(h["Forms to sign"]).toEqual({ label: "Forms to sign", value: "2", tone: "warning" });
    expect(familyDigest(quiet, "usr_mum", now, [], { formsToSign: 0 })).toBeNull();
  });

  it("counts new coach notes and unread messages; either alone is worth a digest", () => {
    const quiet = store();
    quiet.sessions = [];
    quiet.invoices = [];
    const d = familyDigest(quiet, "usr_mum", now, [], { coachNotes: 2, unread: 1 })!;
    const h = Object.fromEntries(d.highlights.map((x) => [x.label, x.value]));
    expect(h["New notes from coaches"]).toBe("2");
    expect(h["Unread messages"]).toBe("1");
    expect(familyDigest(quiet, "usr_mum", now, [], { unread: 1 })).not.toBeNull();
    expect(familyDigest(quiet, "usr_mum", now, [], { coachNotes: 0, unread: 0 })).toBeNull();
  });

  it("reaches a guardian with no invoice through their linked children", () => {
    const d = familyDigest(store(), "usr_dad", now, ["ath_omar"])!;
    const h = Object.fromEntries(d.highlights.map((x) => [x.label, x]));
    expect(h["Sessions next week"]!.value).toBe("1");
    expect(h["Overdue"]).toBeUndefined();
    expect(d.preview.rows[0]![2]).toBe("Omar");
  });
});
