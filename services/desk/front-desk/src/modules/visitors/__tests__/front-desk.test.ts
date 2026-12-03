import { beforeAll, describe, expect, it } from "vitest";
import { commerce, frontdesk, people, safety, scheduling, tenancy } from "~encore/clients";

import { onGuardianLinked as onSafetyGuardianLinked } from "../../../../../../care/safety/src/modules/read_model/actions/internal.action";
import { onRosterChanged } from "../../../../../../care/safety/src/modules/read_model/listeners/wiring.listener";

import { authAs, grant, idem } from "#lib/testing";
import {
  buildTestWorld,
  draft,
  linkFamily,
  type TestWorld,
} from "../../../../../../academorix/people/src/__tests__/testing";
import {
  dayFromNow,
  laterToday,
  oneOff,
  opsWorld,
  type OpsWorld,
} from "../../../../../../academorix/scheduling/src/__tests__/test-world";
import { VisitorRow } from "../../../database/entities/entities";
import { getOrm } from "../../../database/orm";
import { redactVisitors } from "../actions/visitors.action";
import { withTenant } from "@academorix/db";
import { syntheticName } from "../../../../../../platform/service-kit/synthetic-auth";

/* Ported from the retired fixture adapter's front-desk tests, against the real services. */

const code = async (p: Promise<unknown>) => {
  try {
    await p;
    return "ok";
  } catch (e) {
    return (e as { code?: string }).code ?? String(e);
  }
};

const until = async <T>(fn: () => Promise<T>, ok: (v: T) => boolean, tries = 50): Promise<T> => {
  let v = await fn();
  for (let i = 0; i < tries && !ok(v); i++) {
    await new Promise((r) => setTimeout(r, 100));
    v = await fn();
  }
  return v;
};

let w: OpsWorld;
let session: string;
beforeAll(async () => {
  w = await opsWorld("desk");
  session = await oneOff(w, 0, laterToday());
});

describe("reception board", () => {
  it("shows the desk today's sessions with every athlete expected", async () => {
    const b = await frontdesk.receptionBoard({}, { authData: w.frontDesk });
    expect(b.date).toBe(dayFromNow(0));
    const s = b.sessions.find((x) => x.eventId === session)!;
    expect(s.arrivals.length).toBe(w.u10.athletes.length);
    expect(s.counts.expected).toBe(w.u10.athletes.length);
    expect(s.canCheckIn).toBe(true);
    expect(b.can).toMatchObject({ checkIn: true, visitors: true });
  });

  it("narrows to the desk's branch; an unknown branch is no filter, never more access", async () => {
    const all = await frontdesk.receptionBoard({}, { authData: w.frontDesk });
    expect(all.branchId).toBeNull();
    const ids = new Set(all.sessions.map((s) => s.eventId));

    const mine = await frontdesk.receptionBoard(
      { branchScopeId: w.branch.id },
      { authData: w.frontDesk },
    );
    expect(mine.branchId).toBe(w.branch.id);
    expect(mine.sessions.every((s) => ids.has(s.eventId))).toBe(true);

    const stale = await frontdesk.receptionBoard(
      { branchScopeId: "scp_00000000000000000000000000" },
      { authData: w.frontDesk },
    );
    expect(stale.branchId).toBeNull();
    expect(stale.sessions.map((s) => s.eventId).sort()).toEqual([...ids].sort());
  });

  it("gives a head coach their own teams only; families nothing", async () => {
    const coachBoard = await frontdesk.receptionBoard({}, { authData: w.headCoach });
    expect(coachBoard.sessions.map((s) => s.eventId)).toContain(session);
    expect(coachBoard.visitorsOnSite).toBe(0);
    expect(await code(frontdesk.receptionBoard({}, { authData: w.guardian }))).toBe(
      "permission_denied",
    );
  });

  it("checks in at the desk — Arrived and Checked in only, roster athletes only", async () => {
    const [a1, a2] = w.u10.athletes;
    const r = await frontdesk.deskCheckIn(
      { idempotencyKey: idem(), eventId: session, athleteIds: [a1!], stage: "arrived" },
      { authData: w.frontDesk },
    );
    expect(r.arrivals.find((x) => x.athleteId === a1)?.state).toBe("arrived");
    const r2 = await frontdesk.deskCheckIn(
      { idempotencyKey: idem(), eventId: session, athleteIds: [a1!, a2!], stage: "checked_in" },
      { authData: w.headCoach },
    );
    expect(r2.arrivals.filter((x) => x.state === "checked_in")).toHaveLength(2);
    expect(r2.counts.here).toBe(2);
    expect(
      await code(
        frontdesk.deskCheckIn(
          { idempotencyKey: idem(), eventId: session, athleteIds: [a1!], stage: "running" },
          { authData: w.frontDesk },
        ),
      ),
    ).toBe("invalid_argument");
    expect(
      await code(
        frontdesk.deskCheckIn(
          {
            idempotencyKey: idem(),
            eventId: session,
            athleteIds: [w.u12.athletes[0]!],
            stage: "arrived",
          },
          { authData: w.frontDesk },
        ),
      ),
    ).toBe("invalid_argument");
  });

  it("relays pickup to safety: an unknown collector is blocked, a coded one is released", async () => {
    const [a1, a2] = w.u10.athletes;
    // Safety learns this scheduling-only roster from `scheduling.roster-changed`, and the
    // guardian from `people.guardian-linked` (encore test doesn't deliver Pub/Sub: handlers direct).
    const team = (await scheduling.teamsInfo({ teamIds: [w.u10.id] }, { authData: w.owner }))
      .teams[0]!;
    await onRosterChanged({
      version: 1,
      dedupeKey: `roster:${w.u10.id}:test`,
      tenantId: w.tenantId,
      teamId: team.id,
      teamName: team.name,
      teamPath: team.scopePath,
      joined: team.roster.map((r) => ({
        athleteId: r.athleteId,
        firstName: r.firstName,
        lastName: r.lastName,
        dateOfBirth: "2016-03-01",
      })),
      left: [],
      occurredAt: new Date().toISOString(),
    });
    await onSafetyGuardianLinked({
      version: 1,
      dedupeKey: "gl-desk",
      tenantId: w.tenantId,
      athleteId: a2!,
      userId: w.guardian.userID,
      kind: "linked",
      childCount: 1,
      occurredAt: new Date().toISOString(),
    });

    // The same link in people, which the gate and savePickupPerson ask (ACA-2769).
    await linkFamily(w.tenantId, w.guardian.userID, [a2!]);

    // 1. Unknown person for a1 → blocked (and alerted).
    const blocked = await frontdesk.deskVerifyPickup(
      {
        idempotencyKey: idem(),
        eventId: session,
        athleteId: a1!,
        presented: { kind: "unknown", description: "Man in a red cap, not on the list" },
      },
      { authData: w.frontDesk },
    );
    expect(blocked).toMatchObject({ outcome: "blocked", athleteId: a1, alerted: true });

    // 2. The guardian names grandpa and issues a one-time code; the desk releases a2 on it.
    const grandpa = await safety.savePickupPerson(
      {
        idempotencyKey: idem(),
        athleteId: a2!,
        name: "Grandpa Yusuf",
        relationship: "grandparent",
        phone: null,
        photoRef: null,
        validFrom: "2020-01-01",
        validUntil: null,
        days: null,
      },
      { authData: w.guardian },
    );
    const issued = await safety.issuePickupCode(
      { idempotencyKey: idem(), athleteId: a2!, authorisationId: grandpa.id },
      { authData: w.guardian },
    );
    await frontdesk.deskCheckIn(
      { idempotencyKey: idem(), eventId: session, athleteIds: [a2!], stage: "arrived" },
      { authData: w.frontDesk },
    );
    const released = await frontdesk.deskVerifyPickup(
      { idempotencyKey: idem(), eventId: session, presented: { kind: "code", code: issued.code } },
      { authData: w.frontDesk },
    );
    expect(released).toMatchObject({ outcome: "released", athleteId: a2, alerted: false });
    expect(released.collector?.name).toBe("Grandpa Yusuf");

    // Families never reach the desk relay.
    expect(
      await code(
        frontdesk.deskVerifyPickup(
          {
            idempotencyKey: idem(),
            eventId: session,
            athleteId: a1!,
            presented: { kind: "unknown", description: "x" },
          },
          { authData: w.guardian },
        ),
      ),
    ).toBe("not_found");
  });

  it("shows safety's pickup list and medical flag on the board (names only)", async () => {
    const b = await frontdesk.receptionBoard({}, { authData: w.frontDesk });
    const s = b.sessions.find((x) => x.eventId === session)!;
    for (const r of s.arrivals) {
      expect(typeof r.hasMedicalAlert).toBe("boolean");
      for (const p of r.pickupList)
        expect(Object.keys(p).sort()).toEqual([
          "authorisationId",
          "isGuardian",
          "name",
          "relationship",
        ]);
    }
  });
});

describe("walk-in lookup (people)", () => {
  let P: TestWorld;
  let athleteName: string;
  beforeAll(async () => {
    P = await buildTestWorld("deskp");
    const r = await people.createAthlete(draft(P.teams.u10.id) as never, { authData: P.owner });
    athleteName = `${r.athlete.firstName} ${r.athlete.lastName}`;
  });

  it("finds athletes by name and guardians by the end of a phone number", async () => {
    const byName = await frontdesk.walkInLookupEndpoint(
      { q: athleteName.split(" ")[1]! },
      { authData: P.frontDesk },
    );
    expect(byName.matches[0]).toMatchObject({ kind: "athlete", name: athleteName });
    expect(byName.matches[0]!.detail).toContain("U10");
    const byPhone = await frontdesk.walkInLookupEndpoint(
      { q: "1112222" },
      { authData: P.frontDesk },
    );
    expect(byPhone.matches.some((m) => m.kind === "guardian" && m.children.length === 1)).toBe(
      true,
    );
    expect(await code(frontdesk.walkInLookupEndpoint({ q: "Tariq" }, { authData: P.coach }))).toBe(
      "permission_denied",
    );
    // a one-letter query finds nobody; matches carry the payer's open balance fields
    expect(
      (await frontdesk.walkInLookupEndpoint({ q: "a" }, { authData: P.frontDesk })).matches,
    ).toEqual([]);
    expect(byName.matches[0]).toMatchObject({ openInvoices: 0, amountDue: null });
  });

  it("lists a requested transfer and decides it through people (note needed to decline)", async () => {
    const r = await people.createAthlete(draft(P.teams.u10.id, { documents: [] }) as never, {
      authData: P.owner,
    });
    const t = await people.requestTransfer(
      {
        idempotencyKey: idem(),
        enrollmentId: r.enrollment!.id,
        toTeamId: P.teams.u10b.id,
        effectiveOn: "2099-01-01",
        reason: "Moving house",
      },
      { authData: P.owner },
    );
    const id = `transfer:${t.id}`;
    const inbox = await until(
      () => frontdesk.approvals({}, { authData: P.owner }),
      (x) => x.rows.some((row) => row.id === id),
    );
    expect(inbox.rows.find((row) => row.id === id)).toMatchObject({
      kind: "transfer",
      noteRequiredToReject: true,
    });
    const noNote = await frontdesk.decideApprovals(
      { idempotencyKey: idem(), approvalIds: [id], approve: false },
      { authData: P.owner },
    );
    expect(noNote.failed).toHaveLength(1);
    const ok = await frontdesk.decideApprovals(
      { idempotencyKey: idem(), approvalIds: [id], approve: true },
      { authData: P.owner },
    );
    expect(ok).toEqual({ ok: [id], failed: [] });
    const list = await people.listTransfers({}, { authData: P.owner });
    expect(list.transfers.find((x) => x.id === t.id)?.status).toBe("approved");
  });

  it("lists an unverified document in the inbox and verifies it through people", async () => {
    const r = await people.createAthlete(draft(P.teams.u10.id, { documents: [] }) as never, {
      authData: P.owner,
    });
    const doc = await people.addDocument(
      { idempotencyKey: idem(), athleteId: r.athlete.id, type: "birth_certificate" },
      { authData: P.owner },
    );
    const id = `document:${doc.id}`;
    const inbox = await until(
      () => frontdesk.approvals({}, { authData: P.owner }),
      (x) => x.rows.some((row) => row.id === id),
    );
    expect(inbox.rows.find((row) => row.id === id)?.can.decide).toBe(true);
    const done = await frontdesk.decideApprovals(
      { idempotencyKey: idem(), approvalIds: [id], approve: true },
      { authData: P.owner },
    );
    expect(done).toEqual({ ok: [id], failed: [] });
    const after = await until(
      () => frontdesk.approvals({}, { authData: P.owner }),
      (x) => !x.rows.some((row) => row.id === id),
    );
    expect(after.rows.map((row) => row.id)).not.toContain(id);
  });

  it("declining a document is a real rejection in people, with the note as the reason", async () => {
    const r = await people.createAthlete(
      { ...draft(P.teams.u10.id), documents: [] },
      {
        authData: P.owner,
      },
    );
    const doc = await people.addDocument(
      { idempotencyKey: idem(), athleteId: r.athlete.id, type: "birth_certificate" },
      { authData: P.owner },
    );
    const id = `document:${doc.id}`;
    await until(
      () => frontdesk.approvals({}, { authData: P.owner }),
      (x) => x.rows.some((row) => row.id === id),
    );
    const done = await frontdesk.decideApprovals(
      {
        idempotencyKey: idem(),
        approvalIds: [id],
        approve: false,
        note: "Name doesn't match the athlete",
      },
      { authData: P.owner },
    );
    expect(done).toEqual({ ok: [id], failed: [] });
    const d = await people.getAthlete({ id: r.athlete.id }, { authData: P.owner });
    expect(d.documents.find((x) => x.id === doc.id)?.rejection?.reason).toBe(
      "Name doesn't match the athlete",
    );
  });

  it("approving a playing-up request enrolls the athlete in the older team through people", async () => {
    const r = await people.createAthlete(
      { ...draft(P.teams.u10.id), documents: [] },
      {
        authData: P.owner,
      },
    );
    const req = await frontdesk.raiseApprovalRequest(
      {
        idempotencyKey: idem(),
        kind: "playing_up",
        reason: "Ready for the older group",
        athleteId: r.athlete.id,
        athleteName: `${r.athlete.firstName} ${r.athlete.lastName}`,
        teamId: P.teams.u12.id,
        teamName: "U12 Girls",
        scopePath: P.teams.u12.scopePath,
      },
      { authData: P.frontDesk },
    );
    const desk = await frontdesk.decideApprovals(
      { idempotencyKey: idem(), approvalIds: [req.id], approve: true },
      { authData: P.frontDesk },
    );
    expect(desk.ok).toEqual([]); // athletes.override_age is the owner's / admin's
    const done = await frontdesk.decideApprovals(
      { idempotencyKey: idem(), approvalIds: [req.id], approve: true },
      { authData: P.owner },
    );
    expect(done).toEqual({ ok: [req.id], failed: [] });
    const d = await people.getAthlete({ id: r.athlete.id }, { authData: P.owner });
    expect(d.enrollments.some((e) => e.teamId === P.teams.u12.id && e.endedOn === null)).toBe(true);
    const left = await frontdesk.approvals({}, { authData: P.owner });
    expect(left.rows.map((row) => row.id)).not.toContain(req.id);
  });

  it("a playing-up request needs approvals.request on the athlete's team: its coach may, staff elsewhere may not (CTO 28 Nov)", async () => {
    const r = await people.createAthlete(
      { ...draft(P.teams.u10.id), documents: [] },
      { authData: P.owner },
    );
    const raise = (who: ReturnType<typeof authAs>) =>
      frontdesk.raiseApprovalRequest(
        {
          idempotencyKey: idem(),
          kind: "playing_up",
          reason: "Ready for the older group",
          athleteId: r.athlete.id,
          teamId: P.teams.u12.id,
          scopePath: P.teams.u12.scopePath,
        },
        { authData: who },
      );
    // An admin of the other branch, and the coach of a team the athlete is not on, are refused.
    const otherBranch = authAs({ tenantID: P.tenantId, grants: [grant("admin", P.branch2.path)] });
    const u10bCoach = authAs({
      tenantID: P.tenantId,
      grants: [grant("coach", P.teams.u10b.scopePath)],
    });
    for (const who of [otherBranch, u10bCoach])
      expect(await code(raise(who))).toBe("permission_denied");
    // U10's coach raises it for their own player; so does the admin at the academy's root.
    expect((await raise(P.coach)).id).toMatch(/^playing_up:/);
    const rootAdmin = authAs({ tenantID: P.tenantId, grants: [grant("admin", P.rootPath)] });
    expect((await raise(rootAdmin)).id).toMatch(/^playing_up:/);
  });
});

describe("visitor log", () => {
  it("flags a visitor near minors until an escort is assigned", async () => {
    const v = await frontdesk.checkInVisitor(
      {
        idempotencyKey: idem(),
        name: "Ahmed K.",
        company: "CoolAir",
        purpose: "contractor",
        hostName: "Facilities",
        area: "Pool deck",
      },
      { authData: w.frontDesk },
    );
    expect(v.nearMinors).toBe(true);
    expect(v.flags).toContain("unescorted_with_minors");
    const board = await frontdesk.receptionBoard({}, { authData: w.frontDesk });
    expect(board.visitorAlerts).toBeGreaterThanOrEqual(1);
    const e = await frontdesk.assignVisitorEscort(
      { idempotencyKey: idem(), visitorId: v.id, escortUserId: w.frontDesk.userID },
      { authData: w.frontDesk },
    );
    expect(e.flags).not.toContain("unescorted_with_minors");
    expect(e.escortName).toBe(syntheticName(w.frontDesk));
  });

  it("signs a visitor in with the next badge and out once", async () => {
    const log = await frontdesk.visitorLog({}, { authData: w.frontDesk });
    const v = await frontdesk.checkInVisitor(
      {
        idempotencyKey: idem(),
        name: "Julia M.",
        purpose: "meeting",
        hostName: "Owner",
        area: "Office",
      },
      { authData: w.frontDesk },
    );
    expect(v.badge).toBe(log.nextBadge);
    const out = await frontdesk.checkOutVisitor(
      { idempotencyKey: idem(), visitorId: v.id },
      { authData: w.frontDesk },
    );
    expect(out.outAt).not.toBeNull();
    expect(out.retainUntil).not.toBeNull();
    expect(
      await code(
        frontdesk.checkOutVisitor(
          { idempotencyKey: idem(), visitorId: v.id },
          { authData: w.frontDesk },
        ),
      ),
    ).toBe("failed_precondition");
  });

  it("keeps PII minimal and redacts 30 days after sign-out", async () => {
    expect(
      await code(
        frontdesk.checkInVisitor(
          {
            idempotencyKey: idem(),
            name: "Bob 0501234567",
            purpose: "meeting",
            hostName: "x",
            area: "y",
          },
          { authData: w.frontDesk },
        ),
      ),
    ).toBe("invalid_argument");
    const v = await frontdesk.checkInVisitor(
      {
        idempotencyKey: idem(),
        name: "Old Visitor",
        company: "Printers",
        purpose: "delivery",
        hostName: "Desk",
        area: "Reception",
      },
      { authData: w.frontDesk },
    );
    await withTenant(await getOrm(), { tenantID: w.tenantId }, async (em) => {
      const row = await em.findOneOrFail(VisitorRow, { id: v.id as never });
      row.inAt = new Date(Date.now() - 30 * 86_400_000 - 2 * 3_600_000);
      row.outAt = new Date(Date.now() - 30 * 86_400_000 - 3_600_000);
      await em.flush();
    });
    expect(await redactVisitors(w.tenantId)).toBeGreaterThanOrEqual(1);
    const log = await frontdesk.visitorLog({}, { authData: w.frontDesk });
    const r = log.recent.find((x) => x.id === v.id)!;
    expect(r).toMatchObject({ name: "Visitor (redacted)", company: null });
    expect(r.redactedAt).not.toBeNull();
  });

  it("is the desk's: coaches and families can't read or write it", async () => {
    expect(await code(frontdesk.visitorLog({}, { authData: w.coach }))).toBe("permission_denied");
    expect(
      await code(
        frontdesk.checkInVisitor(
          { idempotencyKey: idem(), name: "X", purpose: "meeting", hostName: "x", area: "y" },
          { authData: w.guardian },
        ),
      ),
    ).toBe("permission_denied");
  });
});

describe("day passes", () => {
  let venueId: string;
  beforeAll(async () => {
    // commerce issues the order under the branch's business entity.
    const e = await tenancy.createBusinessEntity(
      {
        idempotencyKey: idem(),
        legalName: "Desk Academy LLC",
        country: "AE",
        type: "company",
        vatNumber: "100123456700003",
        crNumber: "CN-7654321",
        address: "Dubai",
      },
      { authData: w.owner },
    );
    await tenancy.updateBusinessEntity(
      { idempotencyKey: idem(), id: e.id, patch: { assignedScopeIds: [w.branch.id] } },
      { authData: w.owner },
    );
    venueId = (
      await frontdesk.saveDayPassVenue(
        {
          idempotencyKey: idem(),
          branchScopeId: w.branch.id,
          branchName: "Downtown",
          name: "Tennis courts — casual play",
          dailyCapacity: 2,
          priceMinor: 7500,
          currency: "AED",
          minUnaccompaniedAge: 12,
        },
        { authData: w.owner },
      )
    ).id;
  });

  it("sells passes as one commerce order, under the venue's daily capacity", async () => {
    const sale = await frontdesk.sellDayPass(
      {
        idempotencyKey: idem(),
        venueId,
        validOn: dayFromNow(0),
        holderNames: ["Priya S.", "Tom W."],
        payerUserId: null,
      },
      { authData: w.frontDesk },
    );
    expect(sale.passes).toHaveLength(2);
    expect(sale.orderNumber).toBeTruthy();
    expect(sale.total.amountMinor).toBeGreaterThanOrEqual(15_000);
    const venues = await frontdesk.dayPassVenues({}, { authData: w.frontDesk });
    expect(venues.venues.find((v) => v.id === venueId)).toMatchObject({ sold: 2, remaining: 0 });
    expect(
      await code(
        frontdesk.sellDayPass(
          {
            idempotencyKey: idem(),
            venueId,
            validOn: dayFromNow(0),
            holderNames: ["Hamad A."],
            payerUserId: null,
          },
          { authData: w.frontDesk },
        ),
      ),
    ).toBe("failed_precondition");
  });

  it("scans a pass once", async () => {
    const { passes } = await frontdesk.dayPasses({}, { authData: w.frontDesk });
    const p = passes.find((x) => x.venueId === venueId)!;
    const used = await frontdesk.redeemDayPass(
      { idempotencyKey: idem(), passId: p.id },
      { authData: w.frontDesk },
    );
    expect(used.status).toBe("used");
    expect(
      await code(
        frontdesk.redeemDayPass(
          { idempotencyKey: idem(), passId: p.id },
          { authData: w.frontDesk },
        ),
      ),
    ).toBe("failed_precondition");
  });
});

describe("approvals inbox", () => {
  let leave: string;
  let discount: string;
  let payer: ReturnType<typeof authAs>; // a real guardian in people (the server names the payer)
  beforeAll(async () => {
    const kid = await people.createAthlete(draft(null) as never, { authData: w.owner });
    payer = authAs({
      tenantID: w.tenantId,
      userID: kid.guardians[0]!.userId,
      grants: [grant("guardian", w.rootPath)],
    });
    leave = (
      await frontdesk.raiseApprovalRequest(
        {
          idempotencyKey: idem(),
          kind: "leave",
          reason: "Family wedding",
          from: dayFromNow(10),
          until: dayFromNow(14),
          staffName: "Coach Sam",
        },
        { authData: w.coach },
      )
    ).id;
    discount = (
      await frontdesk.raiseApprovalRequest(
        {
          idempotencyKey: idem(),
          kind: "discount",
          reason: "Sibling rate early",
          payerUserId: payer.userID,
          payerName: "Smith family",
          amountMinor: 15_000,
          currency: "AED",
        },
        { authData: w.frontDesk },
      )
    ).id;
  });

  it("aggregates pending decisions for the owner", async () => {
    const inbox = await frontdesk.approvals({}, { authData: w.owner });
    // The title names the payer from people, not the client's payerName.
    expect(inbox.rows.find((r) => r.id === discount)?.title).toMatch(/· Mona Nasser$/);
    expect(inbox.rows.map((r) => r.id)).toEqual(expect.arrayContaining([leave, discount]));
    expect(inbox.counts.byKind.leave).toBeGreaterThanOrEqual(1);
    expect(inbox.hiddenKinds).toEqual([]);
  });

  it("lets the desk see the queue but decide only what its role owns", async () => {
    const inbox = await frontdesk.approvals({}, { authData: w.frontDesk });
    const row = inbox.rows.find((r) => r.id === leave);
    expect(row?.can.decide).toBe(false);
    const r = await frontdesk.decideApprovals(
      { idempotencyKey: idem(), approvalIds: [leave], approve: true },
      { authData: w.frontDesk },
    );
    expect(r.ok).toEqual([]);
    expect(r.failed[0]!.id).toBe(leave);
  });

  it("decides locally-raised requests and needs a note to decline", async () => {
    const noNote = await frontdesk.decideApprovals(
      { idempotencyKey: idem(), approvalIds: [discount], approve: false },
      { authData: w.owner },
    );
    expect(noNote.failed).toHaveLength(1);
    const ok = await frontdesk.decideApprovals(
      {
        idempotencyKey: idem(),
        approvalIds: [leave, discount],
        approve: false,
        note: "Not this month",
      },
      { authData: w.owner },
    );
    expect(ok.ok.sort()).toEqual([leave, discount].sort());
    const after = await frontdesk.approvals({}, { authData: w.owner });
    expect(after.rows.map((r) => r.id)).not.toContain(leave);
  });

  it("refuses a discount for a user who isn't a payer in this academy", async () => {
    expect(
      await code(
        frontdesk.raiseApprovalRequest(
          {
            idempotencyKey: idem(),
            kind: "discount",
            reason: "Not ours",
            payerUserId: w.guardian.userID,
            amountMinor: 5_000,
            currency: "AED",
          },
          { authData: w.frontDesk },
        ),
      ),
    ).toBe("not_found");
  });

  it("approving a discount credits the family's wallet through commerce", async () => {
    const before = await commerce.wallet({ currency: "AED" }, { authData: payer });
    const id = (
      await frontdesk.raiseApprovalRequest(
        {
          idempotencyKey: idem(),
          kind: "discount",
          reason: "Loyalty discount",
          payerUserId: payer.userID,
          amountMinor: 5_000,
          currency: "AED",
        },
        { authData: w.frontDesk },
      )
    ).id;
    const r = await frontdesk.decideApprovals(
      { idempotencyKey: idem(), approvalIds: [id], approve: true },
      { authData: w.owner },
    );
    expect(r).toEqual({ ok: [id], failed: [] });
    const after = await commerce.wallet({ currency: "AED" }, { authData: payer });
    expect(after.usable.amountMinor - before.usable.amountMinor).toBe(5_000);
  });

  it("approving leave blocks the requester's staff calendar in scheduling", async () => {
    const id = (
      await frontdesk.raiseApprovalRequest(
        {
          idempotencyKey: idem(),
          kind: "leave",
          reason: "Annual leave",
          from: dayFromNow(20),
          until: dayFromNow(21),
        },
        { authData: w.headCoach },
      )
    ).id;
    const r = await frontdesk.decideApprovals(
      { idempotencyKey: idem(), approvalIds: [id], approve: true },
      { authData: w.owner },
    );
    expect(r).toEqual({ ok: [id], failed: [] });
    const fb = await scheduling.freeBusy(
      {
        staffId: w.staff.head,
        from: `${dayFromNow(20)}T00:00:00Z`,
        to: `${dayFromNow(22)}T00:00:00Z`,
      },
      { authData: w.owner },
    );
    expect(fb.busy).toContainEqual(
      expect.objectContaining({
        provider: "leave",
        start: `${dayFromNow(20)}T00:00:00.000Z`,
        end: `${dayFromNow(22)}T00:00:00.000Z`,
      }),
    );
  });

  it("is closed to families and coaches", async () => {
    expect(await code(frontdesk.approvals({}, { authData: w.guardian }))).toBe("permission_denied");
    expect(await code(frontdesk.approvals({}, { authData: w.coach }))).toBe("permission_denied");
  });
});

describe("front desk isolation", () => {
  let B: OpsWorld;
  let visitorA: string;
  let requestA: string;
  beforeAll(async () => {
    B = await opsWorld("deskb");
    visitorA = (
      await frontdesk.checkInVisitor(
        { idempotencyKey: idem(), name: "Tenant A", purpose: "meeting", hostName: "x", area: "y" },
        { authData: w.frontDesk },
      )
    ).id;
    requestA = (
      await frontdesk.raiseApprovalRequest(
        {
          idempotencyKey: idem(),
          kind: "leave",
          reason: "A's leave",
          from: dayFromNow(20),
          until: dayFromNow(21),
        },
        { authData: w.coach },
      )
    ).id;
  });

  it("list: B sees none of A's sessions, visitors or requests", async () => {
    const board = await frontdesk.receptionBoard({}, { authData: B.frontDesk });
    expect(board.sessions.map((s) => s.eventId)).not.toContain(session);
    const log = await frontdesk.visitorLog({}, { authData: B.frontDesk });
    expect([...log.onSite, ...log.today].map((v) => v.id)).not.toContain(visitorA);
    const inbox = await frontdesk.approvals({}, { authData: B.owner });
    expect(inbox.rows.map((r) => r.id)).not.toContain(requestA);
  });

  it("get / update: B on A's records is not_found", async () => {
    expect(
      await code(
        frontdesk.checkOutVisitor(
          { idempotencyKey: idem(), visitorId: visitorA },
          { authData: B.frontDesk },
        ),
      ),
    ).toBe("not_found");
    expect(
      await code(
        frontdesk.deskCheckIn(
          {
            idempotencyKey: idem(),
            eventId: session,
            athleteIds: [w.u10.athletes[0]!],
            stage: "arrived",
          },
          { authData: B.frontDesk },
        ),
      ),
    ).toBe("not_found");
    const r = await frontdesk.decideApprovals(
      { idempotencyKey: idem(), approvalIds: [requestA], approve: true },
      { authData: B.owner },
    );
    expect(r.failed[0]!.message).toMatch(/already decided|not found/i);
  });

  it("a desk user of another branch doesn't see A's sessions", async () => {
    const outsider = authAs({
      tenantID: w.tenantId,
      grants: [grant("front_desk", `${w.rootPath}.elsewhere`)],
    });
    const board = await frontdesk.receptionBoard({}, { authData: outsider });
    expect(board.sessions.map((s) => s.eventId)).not.toContain(session);
  });

  it("RLS fail-closed: a query without withTenant sees zero rows", async () => {
    const conn = (await getOrm()).em.fork().getConnection();
    for (const t of [
      "desk_arrivals",
      "visitors",
      "day_pass_venues",
      "day_passes",
      "approvals",
      "desk_invoices",
      "desk_settings",
    ])
      expect((await conn.execute(`SELECT count(*)::int AS n FROM ${t}`))[0]?.n, t).toBe(0);
  });

  it("ORM guard: a tenant entity query outside withTenant is refused", async () => {
    await expect((await getOrm()).em.fork().find(VisitorRow, {})).rejects.toThrow(
      /filter 'tenant'/,
    );
  });
});
