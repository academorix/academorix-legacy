import { newPublicId, withTenant } from "@academorix/db";
import { randomBytes } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import { commerce } from "~encore/clients";

import type { AttendanceSubmittedV1 } from "../../academy/attendance/events";
import { idem } from "../../lib/testing";
import { onAttendanceSubmitted, onPackInvoicePaid } from "./credits";
import type { InvoiceChangedV1 } from "./events";
import { getOrm } from "./orm";
import { makeWorld, type World } from "./test-world";

/*
 * Session credits: a paid session pack grants a lot (once), an attended session debits one
 * credit from the lot that expires first (idempotent; put back when the mark turns absent; left
 * alone when a membership covers the athlete), the daily run writes off lapsed lots, staff grant
 * and void with a reason, and another academy sees none of it.
 */

const iso = (offsetDays = 0) =>
  new Date(Date.now() + offsetDays * 86_400_000).toISOString().slice(0, 10);

let A: World;
let B: World;
let packId: string;
/** An athlete with no membership who bought a pack. */
let dropIn: string;
let lotId = "";
let paidInvoiceId = "";

function attendance(
  w: World,
  athleteId: string,
  status: "present" | "late" | "absent" | "excused",
  eventId: string,
  tag: string,
): AttendanceSubmittedV1 {
  return {
    version: 1,
    dedupeKey: `att-${tag}-${randomBytes(4).toString("hex")}`,
    tenantId: w.tenantId,
    eventId,
    teamId: newPublicId("team"),
    scopePath: w.rootPath,
    state: "submitted",
    counts: { present: 0, late: 0, absent: 0, excused: 0 },
    absentAthleteIds: [],
    occurredAt: new Date().toISOString(),
    marks: [{ athleteId, status, rsvp: "confirmed", minutesLate: null }],
  };
}

const paidMessage = (w: World, invoiceId: string): InvoiceChangedV1 => ({
  version: 1,
  dedupeKey: `paid-${invoiceId}`,
  tenantId: w.tenantId,
  kind: "paid",
  invoiceId,
  number: "INV-1",
  payerUserId: w.family.userID,
  athleteId: null,
  scopePath: w.dubai.path,
  total: { amountMinor: 0, currency: "AED" },
  amountDue: { amountMinor: 0, currency: "AED" },
  dueOn: iso(7),
  dayOffset: 0,
  occurredAt: new Date().toISOString(),
});

const board = async (w: World, athleteId?: string, as = w.finance) =>
  commerce.sessionCredits({ athleteId }, { authData: as });

beforeAll(async () => {
  A = await makeWorld("scr");
  B = await makeWorld("scrb");
  packId = (
    await commerce.upsertProduct(
      {
        idempotencyKey: idem(),
        kind: "session_pack",
        name: "3-session pack",
        description: "",
        priceMinor: 30_000,
        currency: "AED",
        returnWindowDays: null,
        variants: [],
        sessions: 3,
        validityDays: 30,
        active: true,
      },
      { authData: A.owner },
    )
  ).id;
  dropIn = A.athlete2Id;
  // A member (active membership) — his credits are for sessions the membership doesn't cover.
  await commerce.startMembership(
    {
      athleteId: A.athleteId,
      payerUserId: A.family.userID,
      scopeId: A.dubai.id,
      planId: null,
      planName: "Monthly squad",
      priceMinor: 45_000,
      cadence: "monthly",
      startsOn: iso(0),
      sourceKey: `scr-${randomBytes(6).toString("hex")}`,
    },
    { authData: A.owner },
  );
});

describe("a paid session pack", () => {
  it("is refused without a session count or with a bad validity", async () => {
    const bad = (over: Record<string, unknown>) =>
      commerce.upsertProduct(
        {
          idempotencyKey: idem(),
          kind: "session_pack",
          name: "x",
          description: "",
          priceMinor: 1000,
          currency: "AED",
          returnWindowDays: null,
          variants: [],
          sessions: 5,
          active: true,
          ...over,
        },
        { authData: A.owner },
      );
    await expect(bad({ sessions: null })).rejects.toMatchObject({ code: "invalid_argument" });
    await expect(bad({ validityDays: 0 })).rejects.toMatchObject({ code: "invalid_argument" });
  });

  it("grants one lot when the invoice is paid — and only once, however often the event arrives", async () => {
    const o = await commerce.createOrderEndpoint(
      {
        idempotencyKey: idem(),
        payerUserId: A.family.userID,
        scopeId: A.dubai.id,
        lines: [{ productId: packId, quantity: 1, athleteId: dropIn }],
        submit: true,
      },
      { authData: A.owner },
    );
    paidInvoiceId = o.invoiceId!;
    expect((await board(A, dropIn)).lots).toHaveLength(0); // unpaid: nothing yet
    await commerce.recordDeskPayment(
      { idempotencyKey: idem(), id: o.id, method: "cash", reference: "C-1" },
      { authData: A.frontDesk },
    );
    await onPackInvoicePaid(paidMessage(A, paidInvoiceId));
    await onPackInvoicePaid(paidMessage(A, paidInvoiceId));
    const b = await board(A, dropIn);
    expect(b.lots).toHaveLength(1);
    const lot = b.lots[0]!;
    lotId = lot.id;
    expect(lot).toMatchObject({
      source: "pack",
      unitsGranted: 3,
      remaining: 3,
      used: 0,
      state: "active",
      invoiceId: paidInvoiceId,
    });
    expect(lot.expiresOn).toBe(iso(29)); // valid 30 days from today (today counts)
    expect(b.summary).toMatchObject({ athletes: 1, usable: 3 });
  });
});

describe("attendance debits a credit", () => {
  const event = newPublicId("event");
  const remaining = async () =>
    (await board(A, dropIn)).lots.find((l) => l.id === lotId)!.remaining;

  it("debits one for a present mark; the same register again changes nothing", async () => {
    const m = attendance(A, dropIn, "present", event, "a");
    await onAttendanceSubmitted(m);
    await onAttendanceSubmitted(m); // redelivery
    expect(await remaining()).toBe(2);
    await onAttendanceSubmitted(attendance(A, dropIn, "late", event, "b")); // confirmed, still came
    expect(await remaining()).toBe(2);
    const lot = (await board(A, dropIn)).lots[0]!;
    expect(lot.used).toBe(1);
    expect(lot.recent.find((e) => e.kind === "debit")).toMatchObject({
      units: -1,
      sessionId: event,
    });
  });

  it("puts it back when the mark turns absent, and takes it again if he did come", async () => {
    await onAttendanceSubmitted(attendance(A, dropIn, "absent", event, "c"));
    expect(await remaining()).toBe(3);
    await onAttendanceSubmitted(attendance(A, dropIn, "present", event, "d"));
    expect(await remaining()).toBe(2);
    await onAttendanceSubmitted(attendance(A, dropIn, "excused", event, "e"));
    expect(await remaining()).toBe(3);
  });

  it("an absent athlete costs nothing, and a session with no credits left is just not debited", async () => {
    const other = newPublicId("event");
    await onAttendanceSubmitted(attendance(A, dropIn, "absent", other, "f"));
    expect(await remaining()).toBe(3);
    for (let i = 0; i < 4; i++)
      await onAttendanceSubmitted(attendance(A, dropIn, "present", newPublicId("event"), `g${i}`));
    expect(await remaining()).toBe(0); // 3 sessions used the 3 credits; the 4th found none
    expect((await board(A, dropIn)).lots[0]!.state).toBe("used");
    // Never below zero, whatever arrives.
    await onAttendanceSubmitted(attendance(A, dropIn, "present", newPublicId("event"), "h"));
    expect(await remaining()).toBe(0);
  });

  it("leaves the credits of an athlete whose membership covers him alone", async () => {
    const g = await commerce.grantSessionCredits(
      {
        idempotencyKey: idem(),
        athleteId: A.athleteId,
        units: 2,
        validityDays: null,
        reason: "Make-up",
      },
      { authData: A.finance },
    );
    await onAttendanceSubmitted(attendance(A, A.athleteId, "present", newPublicId("event"), "m"));
    const after = (await board(A, A.athleteId)).lots.find((l) => l.id === g.id)!;
    expect(after.remaining).toBe(2);
  });
});

describe("staff: grant, void, expire", () => {
  it("grants with a reason and an optional last day; replaying the key grants once", async () => {
    const body = {
      idempotencyKey: idem(),
      athleteId: A.athleteId,
      units: 4,
      validityDays: 10,
      reason: "Goodwill after a cancelled week",
    };
    const g = await commerce.grantSessionCredits(body, { authData: A.finance });
    const again = await commerce.grantSessionCredits(body, { authData: A.finance });
    expect(again.id).toBe(g.id);
    expect(g).toMatchObject({ source: "manual", unitsGranted: 4, remaining: 4, state: "active" });
    expect(g.expiresOn).toBe(iso(9));
    expect(g.reason).toMatch(/Goodwill/);
    const lots = (await board(A, A.athleteId)).lots.filter((l) => l.source === "manual");
    expect(lots.filter((l) => l.id === g.id)).toHaveLength(1);
  });

  it("validates, and only finance staff may write", async () => {
    const base = { athleteId: A.athleteId, units: 1, validityDays: null, reason: "x" };
    const grant = (over: Record<string, unknown>, as = A.finance) =>
      commerce.grantSessionCredits({ idempotencyKey: idem(), ...base, ...over }, { authData: as });
    await expect(grant({ units: 0 })).rejects.toMatchObject({ code: "invalid_argument" });
    await expect(grant({ units: 501 })).rejects.toMatchObject({ code: "invalid_argument" });
    await expect(grant({ validityDays: 0 })).rejects.toMatchObject({ code: "invalid_argument" });
    await expect(grant({ reason: "  " })).rejects.toMatchObject({ code: "invalid_argument" });
    await expect(grant({}, A.frontDesk)).rejects.toMatchObject({ code: "permission_denied" });
    await expect(grant({}, A.family)).rejects.toMatchObject({ code: "permission_denied" });
    await expect(board(A, undefined, A.family)).rejects.toMatchObject({
      code: "permission_denied",
    });
    // The front desk may read (orders.manage) but not write.
    const read = await board(A, undefined, A.frontDesk);
    expect(read.can.grant).toBe(false);
    expect(read.lots.every((l) => !l.can.void)).toBe(true);
  });

  it("voids what is left with a reason, once", async () => {
    const g = await commerce.grantSessionCredits(
      {
        idempotencyKey: idem(),
        athleteId: A.athleteId,
        units: 3,
        validityDays: null,
        reason: "Typo",
      },
      { authData: A.finance },
    );
    await expect(
      commerce.voidSessionCredits(
        { lotId: g.id, idempotencyKey: idem(), reason: " " },
        { authData: A.finance },
      ),
    ).rejects.toMatchObject({ code: "invalid_argument" });
    const v = await commerce.voidSessionCredits(
      { lotId: g.id, idempotencyKey: idem(), reason: "Granted by mistake" },
      { authData: A.finance },
    );
    expect(v).toMatchObject({ remaining: 0, state: "void" });
    await expect(
      commerce.voidSessionCredits(
        { lotId: g.id, idempotencyKey: idem(), reason: "again" },
        { authData: A.finance },
      ),
    ).rejects.toMatchObject({ code: "failed_precondition" });
  });

  it("the daily run writes off a lapsed lot once and never touches a live one", async () => {
    const short = await commerce.grantSessionCredits(
      {
        idempotencyKey: idem(),
        athleteId: A.athleteId,
        units: 2,
        validityDays: 1,
        reason: "Short",
      },
      { authData: A.finance },
    );
    const live = await commerce.grantSessionCredits(
      {
        idempotencyKey: idem(),
        athleteId: A.athleteId,
        units: 2,
        validityDays: 60,
        reason: "Long",
      },
      { authData: A.finance },
    );
    const tomorrow = iso(1); // the short lot's last day was today
    await commerce.runSessionCreditExpiry({ day: tomorrow });
    await commerce.runSessionCreditExpiry({ day: tomorrow }); // a replay
    const lots = (await board(A, A.athleteId)).lots;
    expect(lots.find((l) => l.id === short.id)).toMatchObject({ remaining: 0, state: "expired" });
    expect(
      lots.find((l) => l.id === short.id)!.recent.filter((e) => e.kind === "expiry"),
    ).toHaveLength(1);
    expect(lots.find((l) => l.id === live.id)).toMatchObject({ remaining: 2, state: "active" });
  });
});

describe("isolation", () => {
  it("another academy sees none of these lots and cannot void one", async () => {
    expect((await board(B)).lots).toHaveLength(0);
    expect((await board(B, dropIn)).lots).toHaveLength(0);
    await expect(
      commerce.voidSessionCredits(
        { lotId, idempotencyKey: idem(), reason: "nope" },
        { authData: B.owner },
      ),
    ).rejects.toMatchObject({ code: "not_found" });
  });

  it("RLS fail-closed: without a tenant the credit tables read zero rows", async () => {
    const orm = await getOrm();
    for (const t of ["session_credit_lots", "session_credit_entries"]) {
      const rows = await orm.em
        .fork()
        .getConnection()
        .execute(`SELECT count(*)::int AS n FROM ${t}`);
      expect({ t, n: rows[0]?.n }).toEqual({ t, n: 0 });
    }
    // The unit ledger is append-only, even inside the academy's own tenant.
    await expect(
      withTenant(orm, A.owner, (em) =>
        em.execute(`UPDATE session_credit_entries SET units = units`),
      ),
    ).rejects.toThrow(/append-only/);
  });
});
