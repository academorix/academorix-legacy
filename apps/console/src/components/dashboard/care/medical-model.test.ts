import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  cardDetailRows,
  clearanceReading,
  clearanceRowState,
  clinicalShown,
  daysBetween,
  endsSoon,
  profileAlerts,
  rosterAlerts,
  type RosterAlertFacts,
} from "./medical-model";

const TODAY = "2026-11-17";
const row = (over: Partial<RosterAlertFacts> = {}): RosterAlertFacts => ({
  status: { status: "available" },
  clearance: "valid",
  clearanceExpiresOn: "2027-06-01",
  severeAllergy: null,
  immunisationsDue: null,
  ...over,
});

describe("clearanceReading", () => {
  it("in date is cleared with its date", () => {
    assert.deepEqual(clearanceReading(row(), TODAY), {
      state: "cleared",
      reason: "in_date",
      date: "2027-06-01",
    });
  });
  it("no record is pending, never not cleared", () => {
    assert.equal(
      clearanceReading(row({ clearance: "unknown", clearanceExpiresOn: null }), TODAY).state,
      "pending",
    );
  });
  it("the server's valid word stands even when the date reads past (N6)", () => {
    const r = clearanceReading(row({ clearanceExpiresOn: "2026-11-01" }), TODAY);
    assert.equal(r.state, "cleared");
    assert.equal(r.date, "2026-11-01");
  });
  it("expired is not cleared", () => {
    assert.equal(clearanceReading(row({ clearance: "expired" }), TODAY).state, "not_cleared");
  });
});

describe("clearanceRowState (X11: a replaced clearance is never 'Not cleared' beside 'Cleared')", () => {
  const c = (
    id: string,
    issuedOn: string,
    o: Partial<{ outcome: string; expired: boolean; kind: string }> = {},
  ) => ({
    id,
    kind: o.kind ?? "pre_participation",
    outcome: o.outcome ?? "cleared",
    issuedOn,
    recordedAt: `${issuedOn}T09:00:00Z`,
    expired: o.expired ?? false,
  });
  it("an older clearance of the same kind reads replaced, whatever its dates", () => {
    const old = c("c1", "2025-09-01", { expired: true });
    const now = c("c2", "2026-09-02");
    assert.equal(clearanceRowState(old, [old, now]), "replaced");
    assert.equal(clearanceRowState(now, [old, now]), "cleared");
  });
  it("the one in force is not cleared when refused or when the server says it expired", () => {
    const lapsed = c("c3", "2025-01-01", { expired: true });
    assert.equal(clearanceRowState(lapsed, [lapsed]), "not_cleared");
    const refused = c("c4", "2026-11-01", { outcome: "not_cleared" });
    assert.equal(clearanceRowState(refused, [refused]), "not_cleared");
  });
  it("return-to-play clearances of different injuries never replace each other (N6)", () => {
    const a = { ...c("r1", "2025-09-01", { kind: "return_to_play" }), injuryId: "inj1" };
    const b = { ...c("r2", "2026-09-01", { kind: "return_to_play" }), injuryId: "inj2" };
    assert.equal(clearanceRowState(a, [a, b]), "cleared");
    const b2 = { ...b, id: "r3", injuryId: "inj1" };
    assert.equal(clearanceRowState(a, [a, b2]), "replaced");
  });
  it("without a link a return-to-play clearance is never called replaced", () => {
    const a = c("r4", "2025-09-01", { kind: "return_to_play" });
    const b = c("r5", "2026-09-01", { kind: "return_to_play" });
    assert.equal(clearanceRowState(a, [a, b]), "cleared");
  });
  it("the pre-participation one in force follows the server's word", () => {
    const a = c("p1", "2026-01-01", { expired: true });
    assert.equal(clearanceRowState(a, [a], "valid"), "cleared");
    assert.equal(clearanceRowState(a, [a], "expired"), "not_cleared");
  });
  it("another kind follows the server's expired flag, never a date (FU-W9-7)", () => {
    const rtp = { ...c("r6", "2026-01-01", { kind: "return_to_play" }), injuryId: "inj9" };
    assert.equal(clearanceRowState(rtp, [rtp]), "cleared");
    assert.equal(clearanceRowState({ ...rtp, expired: true }, [rtp]), "not_cleared");
  });
  it("a different kind is not a replacement", () => {
    const a = c("c5", "2025-09-01", { kind: "pre_participation" });
    const b = c("c6", "2026-09-01", { kind: "return_to_play" });
    assert.equal(clearanceRowState(a, [a, b]), "cleared");
  });
});

describe("clinicalShown (Y1: withheld is not none)", () => {
  it("is false when the server left both clinical columns null for this person", () => {
    assert.equal(clinicalShown({ severeAllergy: null, immunisationsDue: null }), false);
  });
  it("is true when the server sent them, even with nothing to report", () => {
    assert.equal(clinicalShown({ severeAllergy: false, immunisationsDue: 0 }), true);
  });
});

describe("rosterAlerts", () => {
  it("raises nothing for an available, cleared athlete", () => {
    assert.deepEqual(rosterAlerts(row(), TODAY), []);
  });
  it("never invents a clinical alert from a field the server left null", () => {
    assert.equal(
      rosterAlerts(row({ severeAllergy: null, immunisationsDue: null }), TODAY).length,
      0,
    );
  });
  it("orders the urgent first", () => {
    const ids = rosterAlerts(
      row({
        status: { status: "injured" },
        severeAllergy: true,
        clearance: "unknown",
        clearanceExpiresOn: null,
        immunisationsDue: 2,
      }),
      TODAY,
    ).map((a) => a.id);
    assert.deepEqual(ids, ["injured", "severe_allergy", "no_clearance", "immunisations_due"]);
  });
});

describe("profileAlerts", () => {
  it("passes the server's clearanceExpiresOn through and never re-reads it against the clock (N6)", () => {
    const base = { clearances: [], injuries: [], profile: null };
    // The server says valid, with a date already past by the browser's clock: still no lapse alert.
    const valid = profileAlerts(
      { ...base, clearance: "valid" as const, clearanceExpiresOn: "2020-01-01" },
      TODAY,
    );
    assert.deepEqual(
      valid.map((a) => a.id),
      [],
    );
    // The server says expired: the lapse alert, whatever the date says.
    const expired = profileAlerts(
      { ...base, clearance: "expired" as const, clearanceExpiresOn: "2099-12-31" },
      TODAY,
    );
    assert.deepEqual(
      expired.map((a) => a.id),
      ["clearance_lapsed"],
    );
    // The reading carries the server's date as given.
    assert.equal(
      clearanceReading({ clearance: "expired", clearanceExpiresOn: "2026-10-31" }, TODAY).date,
      "2026-10-31",
    );
  });

  it("names severe allergies and open injuries; no card means no allergy alert", () => {
    const base = {
      clearance: "valid" as const,
      clearances: [],
      injuries: [{ label: "Ankle", status: "open" }],
    };
    assert.deepEqual(
      profileAlerts({ ...base, profile: null }, TODAY).map((a) => a.id),
      ["open_injury"],
    );
    const withCard = profileAlerts(
      {
        ...base,
        profile: {
          card: {
            allergies: [
              { name: "Peanut", severity: "anaphylaxis" },
              { name: "Dust", severity: "mild" },
            ],
          },
        },
      },
      TODAY,
    );
    assert.deepEqual(withCard[0], { id: "severe_allergy", tone: "danger", names: ["Peanut"] });
  });
});

describe("dates", () => {
  it("counts whole days", () => {
    assert.equal(daysBetween(TODAY, "2026-11-20"), 3);
    assert.equal(daysBetween(TODAY, "2026-11-10"), -7);
  });
  it("says when a clearance ends soon", () => {
    const r = clearanceReading(row({ clearanceExpiresOn: "2026-12-01" }), TODAY);
    assert.equal(endsSoon(r, TODAY), 14);
    assert.equal(endsSoon(clearanceReading(row(), TODAY), TODAY), null);
  });
});

describe("the held-back card row (D6, ACA-2107 / ACA-2151)", () => {
  it("emergency information only reads as one 'not shared' row, never the held-back fields", () => {
    assert.deepEqual(cardDetailRows("emergency"), ["notShared"]);
    for (const k of ["conditions", "medication", "bloodType"] as const)
      assert.ok(!cardDetailRows("emergency").includes(k), k);
  });
  it("the whole card (guardian, medical staff, consent given) lists the three rows", () => {
    assert.deepEqual(cardDetailRows("full"), ["conditions", "medication", "bloodType"]);
  });
});
