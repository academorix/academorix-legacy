/**
 * @file dsl-nominations-rules.test.ts
 * @description Pure tests of the safeguarding-lead naming rules (ACA-2881): self refused, the
 * round trip refused in every shape (direct, through a chain, through a pending nominator, after a
 * decline), one open offer at a time, expiry at 7 days, and who counts as active staff or as a
 * lead already. Runs without Encore (no database, no clients).
 *
 * Purpose: pin each rule of dsl-nominations-rules.ts on its own, including mutation-style cases
 * that flip a single fact and expect the opposite answer.
 * Boundary: imports only the pure rules file; never a service, a client or the database.
 * Runtime: vitest (node).
 * Governing contract: Linear ACA-2881 (CTO ruling 30 Nov, option c).
 */
import { describe, expect, it } from "vitest";

import {
  effectiveStatus,
  expiresAtFrom,
  holdsDslRole,
  isActiveStaff,
  isOpen,
  isRoundTrip,
  isUpstream,
  LINEAGE_MAX_DEPTH,
  nominationRefusal,
  NOMINATION_DAYS,
  type GrantFact,
  type NominationFact,
  type NominationStatus,
} from "./dsl-nominations-rules";

const NOW = new Date("2026-11-30T10:00:00.000Z");
const LATER = new Date(NOW.getTime() + 86_400_000);
const EARLIER = new Date(NOW.getTime() - 86_400_000);

let seq = 0;
/** One offer `by` → `to`, open for a day unless told otherwise. */
const offer = (
  by: string,
  to: string,
  status: NominationStatus = "pending",
  expiresAt: Date = LATER,
): NominationFact => ({
  id: `dsn_${++seq}`,
  nominatedBy: by,
  nomineeUserId: to,
  status,
  expiresAt,
});

const role = (r: string | null, over: Partial<GrantFact> = {}): GrantFact => ({
  role: r,
  startsAt: null,
  expiresAt: null,
  revokedAt: null,
  ...over,
});

describe("expiry", () => {
  it("an offer runs for exactly 7 days", () => {
    expect(NOMINATION_DAYS).toBe(7);
    expect(expiresAtFrom(NOW).getTime() - NOW.getTime()).toBe(7 * 86_400_000);
  });

  it("a pending offer past its end reads as expired; at the instant it ends it is closed", () => {
    expect(effectiveStatus(offer("usr_a", "usr_b"), NOW)).toBe("pending");
    expect(effectiveStatus(offer("usr_a", "usr_b", "pending", EARLIER), NOW)).toBe("expired");
    expect(effectiveStatus(offer("usr_a", "usr_b", "pending", NOW), NOW)).toBe("expired");
    expect(isOpen(offer("usr_a", "usr_b", "pending", NOW), NOW)).toBe(false);
  });

  it("an answered offer keeps its status, whatever its end", () => {
    for (const s of ["accepted", "declined", "cancelled"] as const)
      expect(effectiveStatus(offer("usr_a", "usr_b", s, EARLIER), NOW)).toBe(s);
  });
});

describe("self", () => {
  it("nobody can name themself", () => {
    expect(
      nominationRefusal({ nominator: "usr_a", nominee: "usr_a", nominations: [], now: NOW }),
    ).toBe("self");
  });

  it("self wins over every other refusal", () => {
    const busy = [offer("usr_a", "usr_b"), offer("usr_a", "usr_c", "accepted")];
    expect(
      nominationRefusal({ nominator: "usr_a", nominee: "usr_a", nominations: busy, now: NOW }),
    ).toBe("self");
  });
});

describe("round trip", () => {
  it("A asks B and B accepts: B can't ask A", () => {
    const n = [offer("usr_a", "usr_b", "accepted")];
    expect(
      nominationRefusal({ nominator: "usr_b", nominee: "usr_a", nominations: n, now: NOW }),
    ).toBe("round_trip");
  });

  it("A asks B and it is still open: B can't ask A (A is a pending nominator)", () => {
    const n = [offer("usr_a", "usr_b")];
    expect(
      nominationRefusal({ nominator: "usr_b", nominee: "usr_a", nominations: n, now: NOW }),
    ).toBe("round_trip");
  });

  it("A asked B and B declined or it was cancelled or ran out: B still can't ask A", () => {
    for (const status of ["declined", "cancelled", "expired"] as const) {
      const n = [offer("usr_a", "usr_b", status, EARLIER)];
      expect(
        nominationRefusal({ nominator: "usr_b", nominee: "usr_a", nominations: n, now: NOW }),
        status,
      ).toBe("round_trip");
    }
  });

  it("through a chain: A asks B, B asks C, then C can't ask A or B", () => {
    const n = [offer("usr_a", "usr_b", "accepted"), offer("usr_b", "usr_c", "accepted")];
    for (const back of ["usr_a", "usr_b"])
      expect(
        nominationRefusal({ nominator: "usr_c", nominee: back, nominations: n, now: NOW }),
        back,
      ).toBe("round_trip");
  });

  it("someone with an open offer of their own out can't be asked, whoever asked them", () => {
    const n = [offer("usr_a", "usr_b")];
    expect(isRoundTrip({ giver: "usr_c", subject: "usr_a", nominations: n, now: NOW })).toBe(true);
  });

  it("an open offer that ran out no longer makes its sender a pending nominator", () => {
    const n = [offer("usr_a", "usr_b", "pending", EARLIER)];
    expect(isRoundTrip({ giver: "usr_c", subject: "usr_a", nominations: n, now: NOW })).toBe(false);
  });

  it("downstream is fine: A asked B, and A may ask C; C, unrelated, may ask A", () => {
    const n = [offer("usr_a", "usr_b", "accepted")];
    expect(
      nominationRefusal({ nominator: "usr_a", nominee: "usr_c", nominations: n, now: NOW }),
    ).toBeNull();
    expect(
      nominationRefusal({ nominator: "usr_c", nominee: "usr_a", nominations: n, now: NOW }),
    ).toBeNull();
  });

  it("mutation: the same chain with one link pointing elsewhere is no round trip", () => {
    const linked = [offer("usr_a", "usr_b", "accepted"), offer("usr_b", "usr_c", "accepted")];
    const broken = [offer("usr_a", "usr_b", "accepted"), offer("usr_x", "usr_c", "accepted")];
    expect(isUpstream("usr_a", "usr_c", linked)).toBe(true);
    expect(isUpstream("usr_a", "usr_c", broken)).toBe(false);
  });

  it("a cycle in the history never loops, and the walk is bounded", () => {
    const n = [offer("usr_a", "usr_b", "accepted"), offer("usr_b", "usr_a", "accepted")];
    expect(isUpstream("usr_z", "usr_a", n)).toBe(false);
    const chain: NominationFact[] = [];
    for (let i = 0; i < LINEAGE_MAX_DEPTH + 5; i++)
      chain.push(offer(`usr_${i + 1}`, `usr_${i}`, "accepted"));
    expect(isUpstream("usr_3", "usr_0", chain)).toBe(true);
    expect(isUpstream(`usr_${LINEAGE_MAX_DEPTH + 4}`, "usr_0", chain)).toBe(false);
  });
});

describe("one open offer at a time", () => {
  it("an open offer elsewhere in the academy refuses a new one", () => {
    const n = [offer("usr_a", "usr_b")];
    expect(
      nominationRefusal({ nominator: "usr_a", nominee: "usr_c", nominations: n, now: NOW }),
    ).toBe("pending_exists");
  });

  it("once it is answered, cancelled or run out, a new one may go", () => {
    for (const [status, end] of [
      ["accepted", LATER],
      ["declined", LATER],
      ["cancelled", LATER],
      ["pending", EARLIER],
    ] as const) {
      const n = [offer("usr_a", "usr_b", status, end)];
      expect(
        nominationRefusal({ nominator: "usr_a", nominee: "usr_c", nominations: n, now: NOW }),
        status,
      ).toBeNull();
    }
  });

  it("no history at all: allowed", () => {
    expect(
      nominationRefusal({ nominator: "usr_a", nominee: "usr_b", nominations: [], now: NOW }),
    ).toBeNull();
  });
});

describe("active staff and leads", () => {
  it("a staff role in force is active staff; a family role or none is not", () => {
    expect(isActiveStaff([role("coach")], NOW)).toBe(true);
    expect(isActiveStaff([role("front_desk")], NOW)).toBe(true);
    expect(isActiveStaff([role("custom:rol_1")], NOW)).toBe(true);
    for (const family of ["guardian", "parent_guardian", "athlete"])
      expect(isActiveStaff([role(family)], NOW), family).toBe(false);
    expect(isActiveStaff([role(null)], NOW)).toBe(false);
    expect(isActiveStaff([], NOW)).toBe(false);
  });

  it("a revoked, ended or not yet started staff grant does not count", () => {
    expect(isActiveStaff([role("coach", { revokedAt: EARLIER })], NOW)).toBe(false);
    expect(isActiveStaff([role("coach", { expiresAt: NOW })], NOW)).toBe(false);
    expect(isActiveStaff([role("coach", { startsAt: LATER })], NOW)).toBe(false);
    expect(isActiveStaff([role("coach", { expiresAt: LATER, startsAt: EARLIER })], NOW)).toBe(true);
  });

  it("a dsl grant in force makes a lead; a revoked one does not", () => {
    expect(holdsDslRole([role("dsl")], NOW)).toBe(true);
    expect(holdsDslRole([role("dsl", { revokedAt: EARLIER })], NOW)).toBe(false);
    expect(holdsDslRole([role("coach")], NOW)).toBe(false);
  });
});
