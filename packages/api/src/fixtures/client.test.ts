import { describe, expect, it } from "vitest";

import { isApiError } from "../errors";
import { createFixtureClient } from "./client";

// A Wednesday afternoon, so the weekly plan yields past and upcoming sessions.
const NOW = new Date("2026-09-23T13:00:00");
const signedIn = async (email: string) => {
  const c = createFixtureClient({ latencyMs: 0, now: NOW });
  await c.signIn({ email });
  return c;
};
const range = {
  from: new Date(NOW.getTime() - 21 * 864e5).toISOString(),
  to: new Date(NOW.getTime() + 28 * 864e5).toISOString(),
};
const code = async (p: Promise<unknown>) =>
  p.then(
    () => "ok",
    (e: unknown) => (isApiError(e) ? e.code : "unknown"),
  );

describe("session & personas", () => {
  it("rejects calls without a session", async () => {
    const c = createFixtureClient({ latencyMs: 0, now: NOW });
    expect(await code(c.me())).toBe("unauthenticated");
  });
  it("derives multiple personas and scoped grants", async () => {
    const c = await signedIn("omar@elite.academy");
    const me = await c.me();
    expect(me.personas).toEqual(["coach", "family"]);
    expect(me.grants.some((g) => g.role === "head_coach" && g.scopePath.endsWith("tea_u10"))).toBe(
      true,
    );
    expect(me.grants.some((g) => g.role === "parent_guardian")).toBe(true);
  });
  it("forbids a persona the account does not hold", async () => {
    const c = await signedIn("sara@elite.academy");
    expect(await code(c.coachToday())).toBe("permission_denied");
  });
});

describe("scoping", () => {
  it("a parent only sees their children's teams' events", async () => {
    const c = await signedIn("sara@elite.academy");
    const events = await c.events({ view: "family", ...range });
    const teams = new Set(events.map((e) => e.team.id));
    expect([...teams].sort()).toEqual(["tea_swim", "tea_u10"]);
    expect(
      events.every((e) => e.mine.every((r) => ["ath_adam", "ath_layla"].includes(r.athleteId))),
    ).toBe(true);
  });
  it("another family's event is not found, not forbidden", async () => {
    const c = await signedIn("sara@elite.academy");
    const tennis = c.world.events.find((e) => e.teamId === "tea_tennis")!;
    expect(await code(c.event(tennis.id))).toBe("not_found");
  });
  it("families never see the roster; coaches do", async () => {
    const parent = await signedIn("sara@elite.academy");
    expect((await parent.team("tea_u10")).roster).toHaveLength(0);
    const coach = await signedIn("omar@elite.academy");
    expect((await coach.team("tea_u10")).roster.length).toBeGreaterThan(10);
  });
});

describe("rsvp", () => {
  const nextFor = (c: Awaited<ReturnType<typeof signedIn>>, teamId: string) =>
    c.world.events.find(
      (e) => e.teamId === teamId && e.status === "scheduled" && new Date(e.startsAt) > NOW,
    )!;

  it("confirms, is idempotent on replay, and enforces transitions", async () => {
    const c = await signedIn("sara@elite.academy");
    const e = nextFor(c, "tea_u10");
    const first = await c.respondRsvp({
      idempotencyKey: "k1",
      eventId: e.id,
      athleteId: "ath_adam",
      status: "confirmed",
    });
    expect(first.status).toBe("confirmed");
    const replay = await c.respondRsvp({
      idempotencyKey: "k1",
      eventId: e.id,
      athleteId: "ath_adam",
      status: "confirmed",
    });
    expect(replay).toEqual(first);
    expect(
      await code(
        c.respondRsvp({
          idempotencyKey: "k2",
          eventId: e.id,
          athleteId: "ath_adam",
          status: "cancelled",
        }),
      ),
    ).toBe("invalid_argument");
    expect(
      (
        await c.respondRsvp({
          idempotencyKey: "k3",
          eventId: e.id,
          athleteId: "ath_adam",
          status: "cancelled",
          note: "Sick",
        })
      ).status,
    ).toBe("cancelled");
  });
  it("cannot answer for someone else's child", async () => {
    const c = await signedIn("sara@elite.academy");
    const e = nextFor(c, "tea_tennis");
    expect(
      await code(
        c.respondRsvp({
          idempotencyKey: "x",
          eventId: e.id,
          athleteId: "ath_yousef",
          status: "confirmed",
        }),
      ),
    ).toBe("permission_denied");
  });
  it("an athlete answers for themselves once graduated autonomy allows it", async () => {
    const c = await signedIn("zain@student.elite.academy");
    const e = nextFor(c, "tea_swim");
    // Zain is 15: under the default region policy (self RSVP from 16) his guardian answers.
    expect(
      await code(
        c.respondRsvp({
          idempotencyKey: "z0",
          eventId: e.id,
          athleteId: "ath_zain",
          status: "declined",
        }),
      ),
    ).toBe("permission_denied");
    await c.signIn({ email: "reem@elite.academy" });
    await c.saveAutonomyPolicy({
      idempotencyKey: "ap",
      policy: {
        region: "AE",
        bands: [
          { fromAge: 0, level: "guardian_managed" },
          { fromAge: 13, level: "sees_progress" },
          { fromAge: 15, level: "self_rsvp" },
        ],
      },
    });
    await c.signIn({ email: "zain@student.elite.academy" });
    expect(
      (
        await c.respondRsvp({
          idempotencyKey: "z",
          eventId: e.id,
          athleteId: "ath_zain",
          status: "declined",
        })
      ).status,
    ).toBe("declined");
  });
  it("chasing is throttled to once per 24h", async () => {
    const c = await signedIn("omar@elite.academy");
    const e = nextFor(c, "tea_u10");
    expect(await code(c.chaseRsvps({ idempotencyKey: "c1", eventId: e.id }))).toBe("ok");
    expect(await code(c.chaseRsvps({ idempotencyKey: "c2", eventId: e.id }))).toBe(
      "resource_exhausted",
    );
  });
});

describe("attendance", () => {
  it("head coach submit confirms; stale version is rejected; assistants only submit", async () => {
    const c = await signedIn("omar@elite.academy");
    const today = await c.coachToday();
    const due = today.attendanceDue.find((s) => s.team.id === "tea_u10") ?? today.attendanceDue[0]!;
    const sheet = await c.attendance(due.event.id);
    expect(sheet.state).toBe("draft");
    const saved = await c.saveAttendance({
      idempotencyKey: "a1",
      eventId: due.event.id,
      marks: sheet.marks,
      version: sheet.version,
      submit: false,
    });
    expect(saved.version).toBe(sheet.version + 1);
    expect(
      await code(
        c.saveAttendance({
          idempotencyKey: "a2",
          eventId: due.event.id,
          marks: sheet.marks,
          version: sheet.version,
          submit: true,
        }),
      ),
    ).toBe("aborted");
    const done = await c.saveAttendance({
      idempotencyKey: "a3",
      eventId: due.event.id,
      marks: saved.marks,
      version: saved.version,
      submit: true,
    });
    expect(done.state).toBe(due.team.id === "tea_u10" ? "confirmed" : "submitted");
  });
  it("families can't read the register", async () => {
    const c = await signedIn("sara@elite.academy");
    const e = c.world.events.find((x) => x.teamId === "tea_u10")!;
    expect(await code(c.attendance(e.id))).toBe("not_found");
  });
});

describe("billing (D5: one payer per membership)", () => {
  it("the payer pays; a non-payer guardian is read-only", async () => {
    const khalid = await signedIn("khalid@elite.academy");
    const fam = await khalid.family();
    const adam = fam.children.find((ch) => ch.athlete.id === "ath_adam")!;
    expect(adam.isPayer).toBe(false);
    const open = fam.openInvoices.find((i) => i.athleteId === "ath_adam")!;
    expect(
      await code(
        khalid.payInvoice({
          idempotencyKey: "p0",
          invoiceId: open.id,
          paymentMethodId: "pm_khalid_mc",
        }),
      ),
    ).toBe("permission_denied");

    const sara = await signedIn("sara@elite.academy");
    const paid = await sara.payInvoice({
      idempotencyKey: "p1",
      invoiceId: open.id,
      paymentMethodId: "pm_sara_visa",
    });
    expect(paid.status).toBe("paid");
    expect(paid.amountDue.amountMinor).toBe(0);
  });
  it("paying the overdue invoice clears past_due", async () => {
    const omar = await signedIn("omar@elite.academy");
    const inv = (await omar.family()).openInvoices.find((i) => i.status === "overdue")!;
    await omar.payInvoice({
      idempotencyKey: "p2",
      invoiceId: inv.id,
      paymentMethodId: "pm_omar_visa",
    });
    expect((await omar.family()).children[0]!.membership!.status).toBe("active");
  });
  it("pause / resume per child, payer only", async () => {
    const sara = await signedIn("sara@elite.academy");
    expect(
      (
        await sara.updateMembership({
          idempotencyKey: "m1",
          membershipId: "mem_adam",
          action: "pause",
        })
      ).status,
    ).toBe("paused");
    expect(
      await code(
        sara.updateMembership({ idempotencyKey: "m2", membershipId: "mem_adam", action: "pause" }),
      ),
    ).toBe("failed_precondition");
    expect(
      await code(
        sara.updateMembership({ idempotencyKey: "m3", membershipId: "mem_layla", action: "pause" }),
      ),
    ).toBe("permission_denied");
  });
});

describe("attributes", () => {
  it("validates against the sport's attribute set", async () => {
    const c = await signedIn("omar@elite.academy");
    expect(
      await code(
        c.updateAttributes({
          idempotencyKey: "u1",
          enrollmentId: "enr_adam_u10",
          values: { pac: 120 },
        }),
      ),
    ).toBe("invalid_argument");
    expect(
      await code(
        c.updateAttributes({
          idempotencyKey: "u2",
          enrollmentId: "enr_adam_u10",
          values: { free50: 30 },
        }),
      ),
    ).toBe("invalid_argument");
    expect(
      (
        await c.updateAttributes({
          idempotencyKey: "u3",
          enrollmentId: "enr_adam_u10",
          values: { pac: 81, position: "FWD" },
        })
      ).attributes.pac,
    ).toBe(81);
  });
});

describe("console (academy staff)", () => {
  it("the owner signs in with no mobile persona and gets a console role", async () => {
    const c = await signedIn("reem@elite.academy");
    const me = await c.me();
    expect(me.personas).toEqual([]);
    expect(me.consoleRole).toBe("owner");
    expect(me.grants.some((g) => g.role === "owner")).toBe(true);
  });
  it("families and coaches are refused", async () => {
    for (const email of ["sara@elite.academy", "omar@elite.academy"]) {
      const c = await signedIn(email);
      expect(await code(c.adminOverview())).toBe("permission_denied");
    }
  });
  it("overview totals are consistent with the invoice ledger", async () => {
    const c = await signedIn("reem@elite.academy");
    const o = await c.adminOverview();
    const invoices = await c.adminInvoices();
    const outstanding = invoices
      .filter((i) => ["issued", "overdue", "partially_paid"].includes(i.status))
      .reduce((s, i) => s + i.amountDue.amountMinor, 0);
    expect(o.kpis.outstanding.amountMinor).toBe(outstanding);
    expect(o.kpis.activeAthletes).toBeGreaterThan(35);
    expect(o.revenueByMonth).toHaveLength(6);
    expect(o.attendanceByWeek).toHaveLength(8);
    expect(invoices.every((i) => i.payerName !== "Unknown")).toBe(true);
  });
  it("filters athletes by name, team and membership", async () => {
    const c = await signedIn("reem@elite.academy");
    expect((await c.adminAthletes({ q: "adam" })).map((r) => r.athlete.id)).toContain("ath_adam");
    expect(
      (await c.adminAthletes({ teamId: "tea_swim" })).every((r) =>
        r.teams.some((t) => t.id === "tea_swim"),
      ),
    ).toBe(true);
    expect(
      (await c.adminAthletes({ membership: "past_due" })).every(
        (r) => r.membershipStatus === "past_due",
      ),
    ).toBe(true);
  });
  it("paying stamps paidOn", async () => {
    const c = await signedIn("omar@elite.academy");
    const inv = (await c.family()).openInvoices[0]!;
    expect(
      (
        await c.payInvoice({
          idempotencyKey: "pp",
          invoiceId: inv.id,
          paymentMethodId: "pm_omar_visa",
        })
      ).paidOn,
    ).not.toBeNull();
  });
});

describe("adminEvents kind filter (console › Schedule › Matches)", () => {
  it("returns match events only, coach-scoped for a coach", async () => {
    const owner = await signedIn("reem@elite.academy");
    const all = await owner.adminEvents(range);
    const matches = await owner.adminEvents({ ...range, kind: "match" });
    expect(matches.length).toBeGreaterThan(0);
    expect(matches.length).toBeLessThan(all.length);
    expect(matches.every((m) => m.event.kind === "match")).toBe(true);

    const coach = await signedIn("daniel@elite.academy");
    const mine = new Set((await coach.myTeams()).map((t) => t.team.id as string));
    const coachMatches = await coach.adminEvents({ ...range, kind: "match" });
    expect(coachMatches.length).toBeGreaterThan(0);
    expect(coachMatches.length).toBeLessThan(matches.length);
    expect(coachMatches.every((m) => m.event.kind === "match" && mine.has(m.team.id))).toBe(true);
  });
});
