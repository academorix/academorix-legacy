import { describe, expect, it } from "vitest";

import { SWAP_STATES, type SwapState } from "../functions/rules.function";
import {
  checkAsk,
  effectiveState,
  exchangedShiftIds,
  isLive,
  isOpenOffer,
  isParty,
  isTakerRefusal,
  isUniqueViolation,
  managerIsParty,
  liveConflict,
  movesOf,
  responderRefusal,
  shiftRefusal,
  supersededIds,
  transition,
  visibleToSelf,
} from "../functions/rules-swaps.function";

/* The swap and cover state machine and checks (W3): pure, no I/O. */

const NOW = new Date("2026-11-20T10:00:00Z");
const ahead = new Date("2026-11-21T10:00:00Z");
const behind = new Date("2026-11-19T10:00:00Z");

describe("state machine", () => {
  it("accept goes to accepted, or straight to approved when no approval is needed", () => {
    expect(transition("asked", "accept", true)).toEqual({
      ok: true,
      state: "accepted",
      completes: false,
    });
    expect(transition("asked", "accept", false)).toEqual({
      ok: true,
      state: "approved",
      completes: true,
    });
  });

  it("decline, cancel, reject and approve land where the design says", () => {
    expect(transition("asked", "decline", true)).toMatchObject({ ok: true, state: "declined" });
    expect(transition("asked", "cancel", true)).toMatchObject({ ok: true, state: "cancelled" });
    expect(transition("accepted", "cancel", true)).toMatchObject({ ok: true, state: "cancelled" });
    expect(transition("asked", "reject", true)).toMatchObject({ ok: true, state: "rejected" });
    expect(transition("accepted", "reject", true)).toMatchObject({ ok: true, state: "rejected" });
    expect(transition("accepted", "approve", true)).toEqual({
      ok: true,
      state: "approved",
      completes: true,
    });
  });

  it("approve needs an accept first; an accepted request can't be accepted or declined again", () => {
    expect(transition("asked", "approve", true)).toEqual({
      ok: false,
      refusal: "not_accepted_yet",
    });
    expect(transition("accepted", "accept", true)).toEqual({
      ok: false,
      refusal: "already_accepted",
    });
    expect(transition("accepted", "decline", true)).toEqual({
      ok: false,
      refusal: "already_accepted",
    });
  });

  it("every terminal state is closed to every action", () => {
    const terminal = SWAP_STATES.filter((s) => !isLive(s));
    expect(terminal.sort()).toEqual(
      ["approved", "cancelled", "declined", "expired", "rejected"].sort(),
    );
    for (const state of terminal)
      for (const action of ["accept", "decline", "cancel", "approve", "reject"] as const)
        expect(transition(state, action, true)).toEqual({ ok: false, refusal: "closed" });
  });
});

describe("asking", () => {
  const base = {
    shiftId: "wsh_a",
    toStaffId: "usr_b",
    offeredShiftId: null,
    askerId: "usr_a",
  };

  it("a swap names a taker; a cover offer may be open", () => {
    expect(checkAsk({ ...base, kind: "swap" })).toBeNull();
    expect(checkAsk({ ...base, kind: "swap", toStaffId: null })).toBe("swap_needs_taker");
    expect(checkAsk({ ...base, kind: "cover", toStaffId: null })).toBeNull();
    expect(checkAsk({ ...base, kind: "cover" })).toBeNull();
  });

  it("only a swap offers a shift, and not the same shift; nobody asks themself", () => {
    expect(checkAsk({ ...base, kind: "swap", offeredShiftId: "wsh_b" })).toBeNull();
    expect(checkAsk({ ...base, kind: "cover", offeredShiftId: "wsh_b" })).toBe(
      "cover_has_offered_shift",
    );
    expect(checkAsk({ ...base, kind: "swap", offeredShiftId: "wsh_a" })).toBe(
      "offered_is_same_shift",
    );
    expect(checkAsk({ ...base, kind: "swap", toStaffId: "usr_a" })).toBe("taker_is_asker");
  });

  it("a cancelled shift or one that has started can't be swapped", () => {
    expect(shiftRefusal({ status: "assigned", startsAt: ahead }, NOW)).toBeNull();
    expect(shiftRefusal({ status: "open", startsAt: ahead }, NOW)).toBeNull();
    expect(shiftRefusal({ status: "cancelled", startsAt: ahead }, NOW)).toBe("cancelled");
    expect(shiftRefusal({ status: "assigned", startsAt: behind }, NOW)).toBe("started");
    expect(shiftRefusal({ status: "assigned", startsAt: NOW }, NOW)).toBe("started");
  });

  it("one live request per shift and kind", () => {
    const others = [
      { shiftId: "wsh_a", kind: "swap", state: "asked" },
      { shiftId: "wsh_b", kind: "cover", state: "accepted" },
      { shiftId: "wsh_c", kind: "cover", state: "declined" },
    ];
    expect(liveConflict(others, "wsh_a", "swap")).toBe(true);
    expect(liveConflict(others, "wsh_a", "cover")).toBe(false);
    expect(liveConflict(others, "wsh_b", "cover")).toBe(true);
    expect(liveConflict(others, "wsh_c", "cover")).toBe(false);
  });
});

describe("who may respond", () => {
  const named = { kind: "swap", fromStaffId: "usr_a", toStaffId: "usr_b" };
  const open = { kind: "cover", fromStaffId: "usr_a", toStaffId: null };

  it("the named taker accepts; nobody else does; never the asker", () => {
    expect(responderRefusal(named, "usr_b")).toBeNull();
    expect(responderRefusal(named, "usr_c")).toBe("not_party");
    expect(responderRefusal(named, "usr_a")).toBe("asker");
  });

  it("an open offer is open to anyone but the asker", () => {
    expect(isOpenOffer(open)).toBe(true);
    expect(isOpenOffer({ kind: "cover", toStaffId: "usr_b" })).toBe(false);
    expect(isOpenOffer({ kind: "swap", toStaffId: null })).toBe(false);
    expect(responderRefusal(open, "usr_c")).toBeNull();
    expect(responderRefusal(open, "usr_a")).toBe("asker");
  });
});

describe("what a staff member sees", () => {
  const open = { kind: "cover", state: "asked", fromStaffId: "usr_a", toStaffId: null };

  it("own requests, requests asked of them, and open offers still ahead", () => {
    expect(visibleToSelf(open, "usr_a", { startsAt: behind }, NOW)).toBe(true);
    expect(
      visibleToSelf(
        { ...open, kind: "swap", toStaffId: "usr_b" },
        "usr_b",
        { startsAt: behind },
        NOW,
      ),
    ).toBe(true);
    expect(visibleToSelf(open, "usr_c", { startsAt: ahead }, NOW)).toBe(true);
  });

  it("not an open offer that started, was taken or closed, nor someone else's named request", () => {
    expect(visibleToSelf(open, "usr_c", { startsAt: behind }, NOW)).toBe(false);
    expect(visibleToSelf(open, "usr_c", null, NOW)).toBe(false);
    expect(visibleToSelf({ ...open, state: "accepted" }, "usr_c", { startsAt: ahead }, NOW)).toBe(
      false,
    );
    expect(
      visibleToSelf(
        { ...open, kind: "swap", toStaffId: "usr_b" },
        "usr_c",
        { startsAt: ahead },
        NOW,
      ),
    ).toBe(false);
  });

  it("a live request on a shift that started reads as expired; closed ones keep their state", () => {
    expect(effectiveState("asked", { startsAt: behind }, NOW)).toBe("expired");
    expect(effectiveState("accepted", { startsAt: behind }, NOW)).toBe("expired");
    expect(effectiveState("asked", { startsAt: ahead }, NOW)).toBe("asked");
    for (const s of ["approved", "declined", "cancelled", "rejected"] as SwapState[])
      expect(effectiveState(s, { startsAt: behind }, NOW)).toBe(s);
  });
});

describe("the move", () => {
  it("a cover moves the asker's shift to the taker", () => {
    expect(
      movesOf({ shiftId: "wsh_a", offeredShiftId: null, fromStaffId: "usr_a" }, "usr_b"),
    ).toEqual([{ shiftId: "wsh_a", fromStaffId: "usr_a", toStaffId: "usr_b" }]);
  });

  it("an exchange moves the offered shift back to the asker", () => {
    const swap = { shiftId: "wsh_a", offeredShiftId: "wsh_b", fromStaffId: "usr_a" };
    expect(movesOf(swap, "usr_b")).toEqual([
      { shiftId: "wsh_a", fromStaffId: "usr_a", toStaffId: "usr_b" },
      { shiftId: "wsh_b", fromStaffId: "usr_b", toStaffId: "usr_a" },
    ]);
    expect(exchangedShiftIds(swap)).toEqual(["wsh_a", "wsh_b"]);
    expect(exchangedShiftIds({ shiftId: "wsh_a", offeredShiftId: null })).toEqual(["wsh_a"]);
  });

  it("other live requests on a shift that changed hands are superseded", () => {
    const swap = { id: "wsw_1", shiftId: "wsh_a", offeredShiftId: "wsh_b" };
    const others = [
      { id: "wsw_1", shiftId: "wsh_a", offeredShiftId: "wsh_b", state: "accepted" },
      { id: "wsw_2", shiftId: "wsh_a", offeredShiftId: null, state: "asked" },
      { id: "wsw_3", shiftId: "wsh_b", offeredShiftId: null, state: "asked" },
      { id: "wsw_4", shiftId: "wsh_z", offeredShiftId: "wsh_b", state: "accepted" },
      { id: "wsw_5", shiftId: "wsh_a", offeredShiftId: null, state: "declined" },
      { id: "wsw_6", shiftId: "wsh_z", offeredShiftId: null, state: "asked" },
    ];
    expect(supersededIds(swap, others).sort()).toEqual(["wsw_2", "wsw_3", "wsw_4"]);
  });
});

describe("eligibility refusals", () => {
  it("knows the three refusals of assertCanWork and nothing else", () => {
    expect(isTakerRefusal("workforce_taker_on_leave")).toBe(true);
    expect(isTakerRefusal("workforce_taker_unavailable")).toBe(true);
    expect(isTakerRefusal("workforce_taker_has_overlap")).toBe(true);
    expect(isTakerRefusal("workforce_swap_closed")).toBe(false);
    expect(isTakerRefusal(undefined)).toBe(false);
  });
});

describe("parties", () => {
  const swap = { fromStaffId: "usr_a", toStaffId: "usr_b" };

  it("the asker and the named taker are parties; a manager who is one can't decide", () => {
    expect(isParty(swap, "usr_a")).toBe(true);
    expect(isParty(swap, "usr_b")).toBe(true);
    expect(isParty(swap, "usr_c")).toBe(false);
    expect(isParty({ fromStaffId: "usr_a", toStaffId: null }, "usr_c")).toBe(false);
    expect(managerIsParty(swap, "usr_a")).toBe(true);
    expect(managerIsParty(swap, "usr_b")).toBe(true);
    expect(managerIsParty(swap, "usr_m")).toBe(false);
  });
});

describe("unique violations", () => {
  it("knows Postgres 23505, also wrapped, and nothing else", () => {
    expect(isUniqueViolation({ code: "23505" })).toBe(true);
    expect(isUniqueViolation({ code: "XX", cause: { code: "23505" } })).toBe(true);
    expect(isUniqueViolation({ code: "40P01" })).toBe(false);
    expect(isUniqueViolation(new Error("boom"))).toBe(false);
    expect(isUniqueViolation(null)).toBe(false);
    expect(isUniqueViolation("23505")).toBe(false);
  });
});
