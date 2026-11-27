import { describe, expect, it } from "vitest";

import { flagsOf, replacedByOf } from "./clearance-chain";

const c = (id: string, kind: string, issuedOn: string, recordedAt = `${issuedOn}T09:00:00Z`) => ({
  id,
  kind,
  issuedOn,
  recordedAt,
});

describe("replacedByOf (CN-23)", () => {
  it("a newer clearance of the same kind replaces the one before it, the newest replaces nothing", () => {
    const m = replacedByOf([
      c("c3", "pre_participation", "2026-09-01"),
      c("c1", "pre_participation", "2025-09-01"),
      c("c2", "pre_participation", "2026-01-15"),
    ]);
    expect([...m]).toEqual([
      ["c1", "c2"],
      ["c2", "c3"],
    ]);
    expect(m.has("c3")).toBe(false);
  });

  it("kinds do not replace each other", () => {
    const m = replacedByOf([
      c("a", "pre_participation", "2026-01-01"),
      c("b", "return_to_play", "2026-02-01"),
    ]);
    expect(m.size).toBe(0);
  });

  it("the same day is ordered by when it was recorded, then by id, the same every time", () => {
    const rows = [
      c("x2", "return_to_play", "2026-03-01", "2026-03-01T12:00:00Z"),
      c("x1", "return_to_play", "2026-03-01", "2026-03-01T09:00:00Z"),
    ];
    expect([...replacedByOf(rows)]).toEqual([["x1", "x2"]]);
    expect(replacedByOf(rows)).toEqual(replacedByOf([...rows].reverse()));
  });

  it("nothing in, nothing out", () => {
    expect(replacedByOf([]).size).toBe(0);
  });
});

describe("flagsOf (CN-23, N6-3)", () => {
  const f = (id: string, issuedOn: string, outcome: string, expiresOn: string | null) => ({
    ...c(id, "pre_participation", issuedOn),
    outcome,
    expiresOn,
  });

  it("only the newest cleared clearance in date is in force; a replaced one is not; an old one has expired", () => {
    const m = flagsOf(
      [
        f("old", "2025-01-01", "cleared", "2025-12-31"),
        f("mid", "2026-01-01", "cleared", "2026-12-31"),
        f("new", "2026-06-01", "cleared", "2027-06-01"),
      ],
      "2026-11-19",
    );
    expect(m.get("old")).toEqual({ expired: true, inForce: false });
    expect(m.get("mid")).toEqual({ expired: false, inForce: false });
    expect(m.get("new")).toEqual({ expired: false, inForce: true });
  });

  it("a not-cleared clearance is never in force, and one with no expiry never expires", () => {
    const m = flagsOf(
      [f("a", "2026-01-01", "not_cleared", null), f("b", "2026-02-01", "cleared", null)],
      "2030-01-01",
    );
    expect(m.get("a")).toEqual({ expired: false, inForce: false });
    expect(m.get("b")).toEqual({ expired: false, inForce: true });
  });

  it("the expiry day itself is still in date", () => {
    expect(flagsOf([f("a", "2026-01-01", "cleared", "2026-11-19")], "2026-11-19").get("a")).toEqual(
      {
        expired: false,
        inForce: true,
      },
    );
  });
});

describe("replacedByOf: return to play is per injury (CN-23)", () => {
  it("a later return-to-play clearance for another injury does not replace an earlier one", () => {
    const rtp = (id: string, day: string, injuryId: string) => ({
      ...c(id, "return_to_play", day),
      injuryId,
    });
    const m = replacedByOf([
      rtp("a1", "2026-01-01", "inj-1"),
      rtp("a2", "2026-02-01", "inj-1"),
      rtp("b1", "2026-03-01", "inj-2"),
    ]);
    expect([...m]).toEqual([["a1", "a2"]]);
    expect(m.has("a2")).toBe(false);
    expect(m.has("b1")).toBe(false);
  });
});
