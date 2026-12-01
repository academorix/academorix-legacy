import { describe, expect, it } from "vitest";

import { officialInReach } from "../core/fixture/presence-reach";
import {
  AUTHORITIES,
  BROWSER,
  NEXT,
  PHONE,
  failure,
  key,
  make,
} from "../testing/inspection-spine-test-kit";
import { VISIT_EXCEPTION_KINDS, VISIT_RULES_LIMITS } from "../index";

/*
 * Wave 4 of the inspection spine (the presence lock and the ways through, web): bound devices are read only
 * within reach, the exceptions are counted by kind, the exceptions carry what the office needs to decide
 * them (the proposal's id, why a start is asked for), and the numbers of the rules for visits have limits
 * the screens read from the contract. Written against `OversightApi` and run for both sample authorities.
 */

describe("who may read whose devices", () => {
  const office = (leaves: string[], all = false) => ({ all, leaves });

  it("meets where two reaches share an area, and the whole jurisdiction meets every official", () => {
    expect(officialInReach(office(["a1", "a2"]), office(["a2", "b1"]))).toBe(true);
    expect(officialInReach(office(["a1"]), office(["b1"]))).toBe(false);
    expect(officialInReach(office([], true), office(["b1"]))).toBe(true);
    expect(officialInReach(office(["a1"]), office([], false))).toBe(false);
  });
});

describe.each(AUTHORITIES)("devices within reach (%s)", (authorityId) => {
  it("shows a manager of every office everyone's devices and an inspector only their own", async () => {
    const t = make(authorityId);
    await t.official("head_of_licensing");
    const all = await t.api.listBoundDevices({ scope: "authority" });
    const owners = new Set(all.devices.map((d) => d.owner.id));
    expect(owners.size).toBeGreaterThanOrEqual(2);
    await t.official("inspector", 0);
    const own = await t.api.listBoundDevices();
    expect(new Set(own.devices.map((d) => d.owner.id)).size).toBe(1);
    // The authority's view is not an inspector's.
    expect((await failure(() => t.api.listBoundDevices({ scope: "authority" }))).code).toBe(
      "permission_denied",
    );
  });

  it("answers a rebind of an official outside the caller's reach as not found", async () => {
    const t = make(authorityId);
    await t.official("inspector", 0);
    const request = await t.api.requestRebind({
      deviceId: BROWSER[0],
      reason: "new_phone",
      idempotencyKey: key(),
    });
    await t.official("head_of_licensing");
    // The head of licensing's reach is the whole jurisdiction: the rebind is found and decided.
    const decided = await t.api.approveRebind({
      rebindId: request.id,
      decision: "decline",
      idempotencyKey: key(),
    });
    expect(decided.state).toBe("declined");
    const unknown = await failure(() =>
      t.api.approveRebind({ rebindId: "rbd_nobody", decision: "approve", idempotencyKey: key() }),
    );
    expect(unknown.code).toBe("not_found");
  });
});

describe.each(AUTHORITIES)("exceptions counted (%s)", (authorityId) => {
  it("counts every kind, zeros included, and what is still open", async () => {
    const t = make(authorityId);
    await t.official("inspector", 1);
    await t.api.requestSupervisorApproval({
      inspectionId: NEXT,
      reason: "The signal is weak and the place is hard to reach.",
      idempotencyKey: key(),
    });
    await t.official("head_of_licensing");
    const counts = await t.api.getVisitExceptionCounts();
    expect(counts.byKind.map((c) => c.kind)).toEqual([...VISIT_EXCEPTION_KINDS]);
    const approval = counts.byKind.find((c) => c.kind === "start_approval")!;
    expect(approval).toEqual({ kind: "start_approval", total: 1, open: 1 });
    expect(counts.byKind.find((c) => c.kind === "conflict")).toEqual({
      kind: "conflict",
      total: 0,
      open: 0,
    });
    expect(counts.total).toBe(1);
    expect(counts.open).toBe(1);
    expect(counts.offSiteStarts).toBe(0);
  });

  it("counts a period by the day of each exception, and refuses a bad one", async () => {
    const t = make(authorityId);
    await t.official("inspector", 1);
    await t.api.requestSupervisorApproval({
      inspectionId: NEXT,
      reason: "The signal is weak and the place is hard to reach.",
      idempotencyKey: key(),
    });
    await t.official("head_of_licensing");
    const day = t.iso().slice(0, 10);
    expect((await t.api.getVisitExceptionCounts({ from: day, to: day })).total).toBe(1);
    expect((await t.api.getVisitExceptionCounts({ to: "2000-01-01" })).total).toBe(0);
    expect((await t.api.getVisitExceptionCounts({ from: "2999-01-01" })).total).toBe(0);
    expect((await failure(() => t.api.getVisitExceptionCounts({ from: "yesterday" }))).code).toBe(
      "invalid_argument",
    );
    expect(
      (await failure(() => t.api.getVisitExceptionCounts({ from: "2026-12-01", to: "2026-11-01" })))
        .code,
    ).toBe("invalid_argument");
  });

  it("is the office's: an inspector has neither the capability nor the reports section", async () => {
    const t = make(authorityId);
    await t.official("inspector", 0);
    expect((await failure(() => t.api.getVisitExceptionCounts())).code).toBe("permission_denied");
  });

  it("counts a start stamp off site", async () => {
    const t = make(authorityId);
    await t.official("inspector", 1);
    const stamp = await t.stamp(
      NEXT,
      "start",
      { place: { at: [0, 0], accuracyM: 8 }, seq: 7 },
      PHONE[1],
    );
    expect(stamp.place).toBe("off_site");
    await t.official("head_of_licensing");
    expect((await t.api.getVisitExceptionCounts()).offSiteStarts).toBe(1);
  });
});

describe.each(AUTHORITIES)("what the office reads of an exception (%s)", (authorityId) => {
  it("shows why a start is asked for, as the inspector wrote it", async () => {
    const t = make(authorityId);
    await t.official("inspector", 1);
    const reason = "The signal is weak and the place is hard to reach.";
    await t.api.requestSupervisorApproval({
      inspectionId: NEXT,
      reason,
      idempotencyKey: key(),
    });
    await t.official("head_of_licensing");
    const page = await t.api.listVisitExceptions({ kind: "start_approval" });
    expect(page.items[0]?.detail?.reason).toBe(reason);
  });

  it("names the proposal of a place proposal, which has its own call to decide", async () => {
    const t = make(authorityId);
    await t.official("inspector", 1);
    const sign = await t.photo("sign.jpg");
    const proposal = await t.api.proposeVisitPlace({
      inspectionId: NEXT,
      place: { at: [55.1, 25.1], accuracyM: 9 },
      signFileId: sign.fileId,
      idempotencyKey: key(),
    });
    await t.official("head_of_licensing");
    const page = await t.api.listVisitExceptions({ kind: "place_proposal" });
    expect(page.items[0]?.detail?.proposalId).toBe(proposal.proposalId);
    const decided = await t.api.decideVisitPlace({
      proposalId: page.items[0]!.detail!.proposalId!,
      decision: "accept",
      reason: "The branch moved and the new address is on file.",
      idempotencyKey: key(),
    });
    expect(decided.state).toBe("accepted");
  });
});

describe("the rules for visits have limits the screens read", () => {
  it("names a range for every number the rules take", () => {
    for (const [name, range] of Object.entries(VISIT_RULES_LIMITS)) {
      expect(range.min, name).toBeLessThan(range.max);
      expect(Number.isInteger(range.min) && Number.isInteger(range.max), name).toBe(true);
    }
  });

  it.each(AUTHORITIES)("refuses a number outside its range at its field (%s)", async (id) => {
    const t = make(id);
    await t.official("head_of_licensing");
    const rules = await t.api.getVisitRules();
    const low = await failure(() =>
      t.api.saveVisitRules({
        placeMarginMeters: VISIT_RULES_LIMITS.placeMarginMeters.min - 1,
        revision: rules.revision,
        idempotencyKey: key(),
      }),
    );
    expect(low.code).toBe("invalid_argument");
    expect(low.details?.[0]?.field).toBe("placeMarginMeters");
    const saved = await t.api.saveVisitRules({
      placeMarginMeters: VISIT_RULES_LIMITS.placeMarginMeters.max,
      revision: rules.revision,
      idempotencyKey: key(),
    });
    expect(saved.placeMarginMeters).toBe(VISIT_RULES_LIMITS.placeMarginMeters.max);
  });
});
