import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  clearanceReading,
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
  it("a valid roster past its date is not cleared", () => {
    const r = clearanceReading(row({ clearanceExpiresOn: "2026-11-01" }), TODAY);
    assert.equal(r.state, "not_cleared");
    assert.equal(r.reason, "lapsed");
  });
  it("expired is not cleared", () => {
    assert.equal(clearanceReading(row({ clearance: "expired" }), TODAY).state, "not_cleared");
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
