import { describe, expect, it } from "vitest";

import { orderRealms, type MyRealmWire } from "../actions/my-realms-rule";

/* The order of the places on "Choose where to go" (AuthRealmStates E; my-realms-rule.ts). */

const place = (kind: MyRealmWire["kind"], name: string, id = name): MyRealmWire => ({
  kind,
  id,
  name,
  names: null,
  role: "member",
  host: null,
  logoUrl: null,
});

describe("orderRealms", () => {
  it("lists academies, then organizations, then authorities, each by name", () => {
    const out = orderRealms([
      place("authority", "NYSA Oversight"),
      place("academy", "Zayed Swim"),
      place("organization", "Elite Sports Group"),
      place("academy", "Elite Sports Academy"),
    ]);
    expect(out.map((r) => r.name)).toEqual([
      "Elite Sports Academy",
      "Zayed Swim",
      "Elite Sports Group",
      "NYSA Oversight",
    ]);
  });

  it("keeps two places of the same name apart by id, and leaves the input as it was", () => {
    const input = [place("academy", "Elite", "ten_b"), place("academy", "Elite", "ten_a")];
    expect(orderRealms(input).map((r) => r.id)).toEqual(["ten_a", "ten_b"]);
    expect(input.map((r) => r.id)).toEqual(["ten_b", "ten_a"]);
  });
});
