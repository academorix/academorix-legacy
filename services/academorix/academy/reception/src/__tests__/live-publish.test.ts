import { beforeAll, describe, expect, it, vi } from "vitest";
import { reception as frontdesk, people } from "~encore/clients";

import { authAs, grant, idem } from "#lib/testing";
import { buildTestWorld, draft } from "../../../people/src/__tests__/testing";
import {
  dayFromNow,
  laterToday,
  oneOff,
  opsWorld,
  type OpsWorld,
} from "../../../../operations/scheduling/src/__tests__/test-world";
import { recordChanged, type RecordChangedV1 } from "../../../../../platform/live/src/infra/topics";

/* Live publish tests: each write publishes a record-changed v1 message (ids only). */

/**
 * The last notice of one resource. A write may also make other services announce theirs (a
 * decision notifies the requester: `notification`; a sale issues an invoice), so never "the last
 * call" blindly.
 */
function lastOf(spy: { mock: { calls: unknown[][] } }, resource: string): RecordChangedV1 {
  const mine = spy.mock.calls
    .map((c) => c[0] as RecordChangedV1)
    .filter((m) => m.resource === resource);
  expect(mine.length, `a ${resource} notice`).toBeGreaterThan(0);
  return mine[mine.length - 1]!;
}

let w: OpsWorld;
let session: string;
let payer: ReturnType<typeof authAs>;

beforeAll(async () => {
  w = await opsWorld("desklive");
  session = await oneOff(w, 0, laterToday());
  await buildTestWorld("desklivep");
  // Create a payer for discount test
  const kid = await people.createAthlete(draft(null) as never, { authData: w.owner });
  payer = authAs({
    tenantID: w.tenantId,
    userID: kid.guardians[0]!.userId,
    grants: [grant("guardian", w.rootPath)],
  });
});

describe("live publish", () => {
  it("deskCheckIn publishes checkin create", async () => {
    const publishSpy = vi.spyOn(recordChanged, "publish").mockResolvedValue("msg");
    const [a1] = w.u10.athletes;
    await frontdesk.deskCheckIn(
      { idempotencyKey: idem(), eventId: session, athleteIds: [a1!], stage: "arrived" },
      { authData: w.frontDesk },
    );
    const call = lastOf(publishSpy, "checkin");
    expect(call).toMatchObject({
      version: 1,
      tenantId: w.tenantId,
      resource: "checkin",
      id: session,
      op: "create",
    });
    expect(call.scopePath).toBeTypeOf("string");
    // No PII in message
    expect(JSON.stringify(publishSpy.mock.calls)).not.toMatch(/Ahmed|Julia|Mona|Tariq|Grandpa/i);
    publishSpy.mockRestore();
  });

  it("permission denied publishes nothing", async () => {
    const publishSpy = vi.spyOn(recordChanged, "publish").mockResolvedValue("msg");
    await expect(frontdesk.visitorLog({}, { authData: w.guardian })).rejects.toThrow();
    expect(publishSpy).not.toHaveBeenCalled();
    publishSpy.mockRestore();
  });

  it("checkInVisitor publishes visitor create", async () => {
    const publishSpy = vi.spyOn(recordChanged, "publish").mockResolvedValue("msg");
    const v = await frontdesk.checkInVisitor(
      {
        idempotencyKey: idem(),
        name: "Visitor One",
        purpose: "meeting",
        hostName: "Host",
        area: "Lobby",
      },
      { authData: w.frontDesk },
    );
    const call = lastOf(publishSpy, "visitor");
    expect(call).toMatchObject({
      version: 1,
      tenantId: w.tenantId,
      resource: "visitor",
      id: v.id,
      op: "create",
    });
    expect(call.scopePath).toBeTypeOf("string");
    expect(JSON.stringify(publishSpy.mock.calls)).not.toMatch(/Visitor One/i);
    publishSpy.mockRestore();
  });

  it("checkOutVisitor publishes visitor update", async () => {
    const v = await frontdesk.checkInVisitor(
      {
        idempotencyKey: idem(),
        name: "Visitor Two",
        purpose: "delivery",
        hostName: "Host",
        area: "Dock",
      },
      { authData: w.frontDesk },
    );
    const publishSpy = vi.spyOn(recordChanged, "publish").mockResolvedValue("msg");
    await frontdesk.checkOutVisitor(
      { idempotencyKey: idem(), visitorId: v.id },
      { authData: w.frontDesk },
    );
    const call = lastOf(publishSpy, "visitor");
    expect(call).toMatchObject({
      version: 1,
      tenantId: w.tenantId,
      resource: "visitor",
      id: v.id,
      op: "update",
    });
    expect(JSON.stringify(publishSpy.mock.calls)).not.toMatch(/Visitor Two/i);
    publishSpy.mockRestore();
  });

  it("assignVisitorEscort publishes visitor update", async () => {
    const v = await frontdesk.checkInVisitor(
      {
        idempotencyKey: idem(),
        name: "Visitor Three",
        purpose: "contractor",
        hostName: "Host",
        area: "Field",
      },
      { authData: w.frontDesk },
    );
    const publishSpy = vi.spyOn(recordChanged, "publish").mockResolvedValue("msg");
    await frontdesk.assignVisitorEscort(
      { idempotencyKey: idem(), visitorId: v.id, escortUserId: w.frontDesk.userID },
      { authData: w.frontDesk },
    );
    const call = lastOf(publishSpy, "visitor");
    expect(call).toMatchObject({
      version: 1,
      tenantId: w.tenantId,
      resource: "visitor",
      id: v.id,
      op: "update",
    });
    publishSpy.mockRestore();
  });

  it("sellDayPass publishes day_pass create (one per pass)", async () => {
    // Setup venue
    const venue = await frontdesk.saveDayPassVenue(
      {
        idempotencyKey: idem(),
        branchScopeId: w.branch.id,
        branchName: "Main",
        name: "Test Venue",
        dailyCapacity: 10,
        priceMinor: 5000,
        currency: "AED",
        minUnaccompaniedAge: 12,
      },
      { authData: w.owner },
    );
    const publishSpy = vi.spyOn(recordChanged, "publish").mockResolvedValue("msg");
    const sale = await frontdesk.sellDayPass(
      {
        idempotencyKey: idem(),
        venueId: venue.id,
        validOn: dayFromNow(0),
        holderNames: ["Pass Holder One", "Pass Holder Two"],
        payerUserId: null,
      },
      { authData: w.frontDesk },
    );
    // Only this service's notices: selling a pass also makes commerce announce the invoice.
    const calls = publishSpy.mock.calls.map((c) => c[0]).filter((c) => c.resource === "day_pass");
    expect(calls).toHaveLength(2);
    expect(calls[0]).toMatchObject({
      version: 1,
      tenantId: w.tenantId,
      resource: "day_pass",
      id: sale.passes[0]!.id,
      op: "create",
    });
    expect(calls[1]).toMatchObject({
      version: 1,
      tenantId: w.tenantId,
      resource: "day_pass",
      id: sale.passes[1]!.id,
      op: "create",
    });
    expect(JSON.stringify(publishSpy.mock.calls)).not.toMatch(/Pass Holder/i);
    publishSpy.mockRestore();
  });

  it("redeemDayPass publishes day_pass update", async () => {
    const venue = await frontdesk.saveDayPassVenue(
      {
        idempotencyKey: idem(),
        branchScopeId: w.branch.id,
        branchName: "Main",
        name: "Test Venue 2",
        dailyCapacity: 10,
        priceMinor: 5000,
        currency: "AED",
        minUnaccompaniedAge: 12,
      },
      { authData: w.owner },
    );
    const sale = await frontdesk.sellDayPass(
      {
        idempotencyKey: idem(),
        venueId: venue.id,
        validOn: dayFromNow(0),
        holderNames: ["Redeem Test"],
        payerUserId: null,
      },
      { authData: w.frontDesk },
    );
    const publishSpy = vi.spyOn(recordChanged, "publish").mockResolvedValue("msg");
    await frontdesk.redeemDayPass(
      { idempotencyKey: idem(), passId: sale.passes[0]!.id },
      { authData: w.frontDesk },
    );
    const call = lastOf(publishSpy, "day_pass");
    expect(call).toMatchObject({
      version: 1,
      tenantId: w.tenantId,
      resource: "day_pass",
      id: sale.passes[0]!.id,
      op: "update",
    });
    publishSpy.mockRestore();
  });

  it("raiseApprovalRequest publishes approval create", async () => {
    const publishSpy = vi.spyOn(recordChanged, "publish").mockResolvedValue("msg");
    const req = await frontdesk.raiseApprovalRequest(
      {
        idempotencyKey: idem(),
        kind: "leave",
        reason: "Test leave",
        from: dayFromNow(30),
        until: dayFromNow(31),
      },
      { authData: w.frontDesk },
    );
    const call = lastOf(publishSpy, "approval");
    expect(call).toMatchObject({
      version: 1,
      tenantId: w.tenantId,
      resource: "approval",
      id: req.id,
      op: "create",
    });
    publishSpy.mockRestore();
  });

  it("decideApprovals publishes approval update per decided id", async () => {
    const req = await frontdesk.raiseApprovalRequest(
      {
        idempotencyKey: idem(),
        kind: "discount",
        reason: "Decision test discount",
        payerUserId: payer.userID,
        amountMinor: 5000,
        currency: "AED",
      },
      { authData: w.frontDesk },
    );
    const publishSpy = vi.spyOn(recordChanged, "publish").mockResolvedValue("msg");
    const result = await frontdesk.decideApprovals(
      { idempotencyKey: idem(), approvalIds: [req.id], approve: false, note: "Test decline" },
      { authData: w.owner },
    );
    expect(result.ok).toContain(req.id);
    expect(publishSpy).toHaveBeenCalled();
    // The requester's "your approval was decided" notice (notification gaps) now publishes its own
    // inbox update after the approval's, so look for the approval's message, not the last one.
    const call = publishSpy.mock.calls
      .map(([m]) => m)
      .find((m) => m.resource === "approval" && m.id === req.id);
    expect(call).toMatchObject({
      version: 1,
      tenantId: w.tenantId,
      resource: "approval",
      id: req.id,
      op: "update",
    });
    publishSpy.mockRestore();
  });
});
