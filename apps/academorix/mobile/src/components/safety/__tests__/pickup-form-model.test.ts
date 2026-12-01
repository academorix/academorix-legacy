import { describe, expect, it } from "vitest";

import {
  pickupDefaultValues,
  pickupFormReady,
  pickupLookup,
  pickupPhotoRef,
  pickupRecordToKeep,
  pickupValuesFrom,
  type PickupPersonRecord,
} from "../pickup-form-model";

const person: PickupPersonRecord = {
  name: "Huda Saleh",
  relationship: "aunt" as PickupPersonRecord["relationship"],
  phone: "+971501112222",
  validFrom: "2026-09-01",
  validUntil: "2026-12-31",
  days: [1, 3],
};

describe("pickupDefaultValues", () => {
  it("starts a new person today, any day, no end date", () => {
    expect(pickupDefaultValues("2026-11-17")).toEqual({
      name: "",
      relationship: "grandparent",
      phone: "",
      validFrom: "2026-11-17",
      validUntil: "",
      anyDay: true,
      days: [],
    });
  });
});

describe("pickupValuesFrom", () => {
  it("fills the form from the record, days as text", () => {
    expect(pickupValuesFrom(person)).toEqual({
      name: "Huda Saleh",
      relationship: "aunt",
      phone: "+971501112222",
      validFrom: "2026-09-01",
      validUntil: "2026-12-31",
      anyDay: false,
      days: ["1", "3"],
    });
  });
  it("a record with no phone, no end and any day", () => {
    expect(
      pickupValuesFrom({ ...person, phone: null, validUntil: null, days: null }),
    ).toMatchObject({
      phone: "",
      validUntil: "",
      anyDay: true,
      days: [],
    });
  });
});

describe("filling once when the record arrives", () => {
  it("keeps the first record seen for an edit", () => {
    expect(pickupRecordToKeep("p1", null, person)).toBe(person);
  });
  it("never replaces it on a refetch (the form is not refilled)", () => {
    const refetched = { ...person, name: "Someone Else" };
    expect(pickupRecordToKeep("p1", person, refetched)).toBeNull();
  });
  it("waits while the record is not in the overview", () => {
    expect(pickupRecordToKeep("p1", null, undefined)).toBeNull();
    expect(pickupFormReady("p1", null)).toBe(false);
  });
  it("adding a person needs no record", () => {
    expect(pickupRecordToKeep(undefined, null, person)).toBeNull();
    expect(pickupFormReady(undefined, null)).toBe(true);
  });
  it("editing is ready once the record was kept", () => {
    expect(pickupFormReady("p1", person)).toBe(true);
  });
});

describe("pickupPhotoRef (the photo ref cannot cross people)", () => {
  const a = { id: "pp_a", photoRef: "file_a" };
  const b = { id: "pp_b", photoRef: "file_b" };

  it("an edit for person A carries A's ref, never B's", () => {
    expect(pickupPhotoRef("pp_a", a, undefined)).toBe("file_a");
    expect(pickupPhotoRef("pp_a", b, undefined)).toBeNull();
    expect(pickupPhotoRef("pp_b", a, undefined)).toBeNull();
  });

  it("what the person picked wins, and null clears the photo", () => {
    expect(pickupPhotoRef("pp_a", a, "file://new.jpg")).toBe("file://new.jpg");
    expect(pickupPhotoRef("pp_a", a, null)).toBeNull();
  });

  it("a new person starts with no photo, whatever record is around", () => {
    expect(pickupPhotoRef(undefined, a, undefined)).toBeNull();
  });
});

describe("pickupLookup (an unknown id is an error with a retry, not an endless skeleton)", () => {
  const people = [{ id: "pp_a" }, { id: "pp_b" }];

  it("adding needs no record; editing waits for the list", () => {
    expect(pickupLookup(undefined, undefined, null)).toBe("new");
    expect(pickupLookup("pp_a", undefined, null)).toBe("loading");
  });

  it("a known id is ready; an unknown id is missing once the list is here", () => {
    expect(pickupLookup("pp_a", people, null)).toBe("ready");
    expect(pickupLookup("pp_x", people, null)).toBe("missing");
  });

  it("a record kept for another person is not this person's", () => {
    expect(pickupLookup("pp_x", people, { id: "pp_a" })).toBe("missing");
    expect(pickupLookup("pp_a", undefined, { id: "pp_a" })).toBe("ready");
  });
});
