import { eligibilityClearance, type Clearance } from "@academorix/domain";
import { describe, expect, it } from "vitest";

import { clearanceStandings, type ClearanceFacts } from "../functions/clearance-standing.function";

/* N6-3 (ACA-1131): replacedBy, inForce and expired on every clearance row. */

const DAY = "2026-11-27";
const c = (id: string, issuedOn: string, o: Partial<ClearanceFacts> = {}): ClearanceFacts => ({
  id: id as never,
  kind: "pre_participation",
  outcome: "cleared",
  issuedOn,
  expiresOn: null,
  injuryId: null,
  recordedAt: `${issuedOn}T09:00:00Z`,
  ...o,
});

describe("clearanceStandings", () => {
  it("an older pre-participation clearance points at the next one and is not in force", () => {
    const a = c("c1", "2024-09-01", { expiresOn: "2025-09-01" });
    const b = c("c2", "2025-09-01", { expiresOn: "2026-09-01" });
    const n = c("c3", "2026-09-01", { expiresOn: "2027-09-01" });
    const s = clearanceStandings([n, a, b], DAY);
    expect(s.get("c1")).toEqual({ replacedBy: "c2", expired: true, inForce: false });
    expect(s.get("c2")).toEqual({ replacedBy: "c3", expired: true, inForce: false });
    expect(s.get("c3")).toEqual({ replacedBy: null, expired: false, inForce: true });
  });

  it("the same issue day is ordered by the time it was recorded", () => {
    const a = c("c1", "2026-09-01");
    const b = { ...c("c2", "2026-09-01"), recordedAt: "2026-09-01T10:00:00Z" };
    const s = clearanceStandings([b, a], DAY);
    expect(s.get("c1")!.replacedBy).toBe("c2");
    expect(s.get("c2")!.replacedBy).toBeNull();
  });

  it("the latest one is not in force when refused or past its expiry; the last day is in date", () => {
    expect(
      clearanceStandings([c("r", "2026-11-01", { outcome: "not_cleared" })], DAY).get("r"),
    ).toEqual({ replacedBy: null, expired: false, inForce: false });
    expect(
      clearanceStandings([c("l", "2025-01-01", { expiresOn: "2026-11-26" })], DAY).get("l"),
    ).toEqual({ replacedBy: null, expired: true, inForce: false });
    expect(
      clearanceStandings([c("d", "2025-11-27", { expiresOn: DAY })], DAY).get("d")!.inForce,
    ).toBe(true);
  });

  it("cleared with restrictions is in force", () => {
    const s = clearanceStandings(
      [c("w", "2026-10-01", { outcome: "cleared_with_restrictions" })],
      DAY,
    );
    expect(s.get("w")!.inForce).toBe(true);
  });

  it("return-to-play clearances replace only within the same injury", () => {
    const rtp = (id: string, on: string, injuryId: string | null) =>
      c(id, on, { kind: "return_to_play", injuryId: injuryId as never });
    const a = rtp("r1", "2025-09-01", "inj1");
    const b = rtp("r2", "2026-09-01", "inj2");
    const a2 = rtp("r3", "2026-10-01", "inj1");
    const s = clearanceStandings([a, b, a2], DAY);
    expect(s.get("r1")!.replacedBy).toBe("r3");
    expect(s.get("r2")!.replacedBy).toBeNull();
    expect(s.get("r3")!.replacedBy).toBeNull();
    const loose = clearanceStandings(
      [rtp("x1", "2025-01-01", null), rtp("x2", "2026-01-01", null)],
      DAY,
    );
    expect(loose.get("x1")!.replacedBy).toBeNull();
    expect(loose.get("x1")!.inForce).toBe(true);
  });

  it("a different kind never replaces a pre-participation clearance", () => {
    const pre = c("p", "2025-09-01");
    const rtp = c("q", "2026-09-01", { kind: "return_to_play", injuryId: "inj" as never });
    expect(clearanceStandings([pre, rtp], DAY).get("p")!.replacedBy).toBeNull();
  });

  it("the latest pre-participation clearance is in force exactly when eligibility reads valid", () => {
    const cases = [
      [c("a", "2026-01-01", { expiresOn: "2027-01-01" })],
      [c("a", "2025-01-01", { expiresOn: "2026-01-01" })],
      [c("a", "2026-01-01", { outcome: "not_cleared" })],
      [c("a", "2025-01-01", { outcome: "not_cleared" }), c("b", "2026-01-01")],
      [c("a", "2026-01-01"), c("b", "2026-02-01", { outcome: "not_cleared" })],
    ];
    for (const list of cases) {
      const s = clearanceStandings(list, DAY);
      const latest = [...s.values()].filter((x) => x.replacedBy === null);
      expect(latest).toHaveLength(1);
      expect(latest[0]!.inForce).toBe(
        eligibilityClearance(list as unknown as Clearance[], DAY as never) === "valid",
      );
    }
  });
});
