import assert from "node:assert/strict";
import { describe, test } from "node:test";

import { academyOfPin, mapView, type MapAnswer } from "../organization-map-model.ts";

const DOWNTOWN = { lat: 25.2048, lng: 55.2708 };
const MARINA = { lat: 25.08, lng: 55.14 };
const RIYADH = { lat: 24.7136, lng: 46.6753 };

const answer: MapAnswer = {
  organization: { id: "acc_1", name: "Elite Sports Group" },
  academies: [
    {
      tenantId: "ten_a",
      name: "Elite Sports Academy",
      dataRegion: "uae",
      branches: [
        { scopeId: "scp_dt", name: "Downtown", city: "Dubai", location: DOWNTOWN },
        { scopeId: "scp_al", name: "Al Ain", city: "Al Ain", location: null },
        { scopeId: "scp_ma", name: "Marina", city: "Dubai", location: MARINA },
      ],
    },
    {
      tenantId: "ten_ad",
      name: "Elite Sports Abu Dhabi",
      dataRegion: "uae",
      branches: [{ scopeId: "scp_ad", name: "Corniche", city: "Abu Dhabi", location: null }],
    },
    {
      tenantId: "ten_r",
      name: "Elite Sports Riyadh",
      dataRegion: "ksa",
      branches: [{ scopeId: "scp_r", name: "Riyadh Hub", city: "Riyadh", location: RIYADH }],
    },
    { tenantId: "ten_new", name: "New Academy", dataRegion: "uae", branches: [] },
  ],
};

describe("organization map view", () => {
  test("every academy is a numbered row, in the server's order, pinned or not", () => {
    const v = mapView(answer);
    assert.deepEqual(
      v.rows.map((r) => [r.number, r.name, r.pinned]),
      [
        [1, "Elite Sports Academy", 2],
        [2, "Elite Sports Abu Dhabi", 0],
        [3, "Elite Sports Riyadh", 1],
        [4, "New Academy", 0],
      ],
    );
    assert.equal(v.unpinned, 2);
    assert.equal(v.organizationName, "Elite Sports Group");
  });

  test("only branches with a stored pin become pins, each with its academy's number and name", () => {
    const v = mapView(answer);
    assert.deepEqual(
      v.pins.map((p) => [p.id, p.number, p.academyName, p.branchName, p.city]),
      [
        ["scp_dt", 1, "Elite Sports Academy", "Downtown", "Dubai"],
        ["scp_ma", 1, "Elite Sports Academy", "Marina", "Dubai"],
        ["scp_r", 3, "Elite Sports Riyadh", "Riyadh Hub", "Riyadh"],
      ],
    );
    assert.deepEqual(v.pins[0]?.location, DOWNTOWN);
  });

  test("a row keeps every branch, marks which are on the map, and flies to its first pin", () => {
    const [first, second, , empty] = mapView(answer).rows;
    assert.deepEqual(
      first?.branches.map((b) => [b.name, b.pinned]),
      [
        ["Downtown", true],
        ["Al Ain", false],
        ["Marina", true],
      ],
    );
    assert.equal(first?.firstPinId, "scp_dt");
    assert.equal(second?.firstPinId, null);
    assert.equal(empty?.firstPinId, null);
    assert.deepEqual(empty?.branches, []);
  });

  test("a pin leads back to its academy; an unknown pin to none", () => {
    const v = mapView(answer);
    assert.equal(academyOfPin(v, "scp_ma"), "ten_a");
    assert.equal(academyOfPin(v, "scp_r"), "ten_r");
    assert.equal(academyOfPin(v, "scp_al"), null);
    assert.equal(academyOfPin(v, null), null);
  });

  test("an organization with no academies in reach has no rows and no pins", () => {
    const v = mapView({ organization: { id: "acc_2", name: "Empty" }, academies: [] });
    assert.deepEqual(v.rows, []);
    assert.deepEqual(v.pins, []);
    assert.equal(v.unpinned, 0);
  });
});
