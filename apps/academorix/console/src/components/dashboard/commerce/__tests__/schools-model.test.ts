import assert from "node:assert/strict";
import { describe, it } from "node:test";

import type { SchoolPurchaseOrder } from "@academorix/api";

import {
  addressFields,
  addressText,
  lineProblems,
  linesForApi,
  readAddress,
  shareCurrent,
  usablePurchaseOrders,
  type AddressFields,
} from "../schools-model.ts";

const empty: AddressFields = addressFields(null);
const full: AddressFields = {
  street: " King Fahd Road ",
  buildingNumber: "1234",
  district: "Al Olaya",
  city: "Riyadh",
  postalCode: "12211",
  country: "sa",
  additionalNumber: "",
};

describe("readAddress", () => {
  it("no part filled is no address; every part filled is one, tidied", () => {
    assert.deepEqual(readAddress(empty), { kind: "none" });
    assert.deepEqual(readAddress(full), {
      kind: "complete",
      address: {
        street: "King Fahd Road",
        buildingNumber: "1234",
        district: "Al Olaya",
        city: "Riyadh",
        postalCode: "12211",
        country: "SA",
      },
    });
  });

  it("some parts only, or a country that is not two letters, is an error", () => {
    assert.deepEqual(readAddress({ ...empty, city: "Dubai" }), { kind: "partial" });
    assert.deepEqual(readAddress({ ...empty, additionalNumber: "8228" }), { kind: "partial" });
    assert.deepEqual(readAddress({ ...full, country: "KSA" }), { kind: "badCountry" });
  });

  it("round-trips through the form and prints on one line", () => {
    const read = readAddress({ ...full, additionalNumber: "8228" });
    assert.equal(read.kind, "complete");
    if (read.kind !== "complete") return;
    assert.deepEqual(readAddress(addressFields(read.address)), read);
    assert.equal(
      addressText(read.address),
      "King Fahd Road 1234 (8228), Al Olaya, Riyadh 12211, SA",
    );
  });
});

const po = (over: Partial<SchoolPurchaseOrder>): SchoolPurchaseOrder => ({
  id: "bpo_1",
  accountId: "bac_1",
  number: "PO-1",
  capMinor: 10_000,
  drawnMinor: 0,
  remainingMinor: 10_000,
  validFrom: "2026-09-01",
  validTo: "2027-06-30",
  status: "open",
  version: 1,
  createdAt: "2026-09-01T00:00:00.000Z",
  updatedAt: "2026-09-01T00:00:00.000Z",
  ...over,
});

describe("purchase orders and shares on a day", () => {
  it("offers only open orders inside their dates", () => {
    const rows = [
      po({ id: "a" }),
      po({ id: "closed", status: "closed" }),
      po({ id: "later", validFrom: "2026-12-01" }),
      po({ id: "ended", validTo: "2026-10-01" }),
      po({ id: "open-ended", validTo: null }),
    ];
    assert.deepEqual(
      usablePurchaseOrders(rows, "2026-11-01").map((p) => p.id),
      ["a", "open-ended"],
    );
  });

  it("a share applies from its first day to its last, inclusive", () => {
    const row = { validFrom: "2026-09-01", validTo: "2026-09-30" };
    assert.equal(shareCurrent(row, "2026-09-01"), true);
    assert.equal(shareCurrent(row, "2026-09-30"), true);
    assert.equal(shareCurrent(row, "2026-10-01"), false);
    assert.equal(shareCurrent({ validFrom: "2026-09-01", validTo: null }, "2030-01-01"), true);
  });
});

describe("invoice lines", () => {
  it("names the first problem of each line and an empty list", () => {
    const out = lineProblems([
      { key: "a", description: "Term 1", quantity: 2, unitMinor: 10_000 },
      { key: "b", description: " ", quantity: 1, unitMinor: 100 },
      { key: "c", description: "Kit", quantity: 0, unitMinor: 100 },
      { key: "d", description: "Kit", quantity: 1, unitMinor: 0 },
      { key: "e", description: "Kit", quantity: 1.5, unitMinor: 100 },
    ]);
    assert.equal(out.empty, false);
    assert.deepEqual(out.byKey, { b: "description", c: "quantity", d: "price", e: "quantity" });
    assert.equal(lineProblems([]).empty, true);
  });

  it("sends trimmed lines in minor units", () => {
    assert.deepEqual(
      linesForApi([{ key: "a", description: " Term 1 ", quantity: 3, unitMinor: 12_500 }]),
      [{ description: "Term 1", quantity: 3, unitMinor: 12_500 }],
    );
  });
});
