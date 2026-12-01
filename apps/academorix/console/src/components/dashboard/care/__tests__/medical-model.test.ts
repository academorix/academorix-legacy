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
} from "../medical-model";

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

describe("clearanceRowState (N6-3: the server's replacedBy and inForce decide; X11)", () => {
  it("a clearance the server says was replaced reads replaced, whatever else it says", () => {
    assert.equal(clearanceRowState({ replacedBy: "c2", inForce: false }), "replaced");
    assert.equal(clearanceRowState({ replacedBy: "c2", inForce: true }), "replaced");
  });
  it("the latest one reads cleared exactly when the server says it is in force", () => {
    assert.equal(clearanceRowState({ replacedBy: null, inForce: true }), "cleared");
    assert.equal(clearanceRowState({ replacedBy: null, inForce: false }), "not_cleared");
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
