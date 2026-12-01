import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { nextToLapse, splitLots } from "../holdings-model";

const lot = (id: string, o: Record<string, unknown> = {}) => ({
  id,
  source: "pack",
  units: 10,
  available: 4,
  validFrom: "2026-01-01",
  expiresOn: null as string | null,
  isExpired: false,
  expiringSoon: false,
  ...o,
});

describe("holdings", () => {
  it("keeps a lot that is not valid yet out of the held list", () => {
    const { held, waiting } = splitLots(
      [lot("a"), lot("b", { validFrom: "2026-12-01" }), lot("c", { isExpired: true })],
      "2026-11-18",
    );
    assert.deepEqual(
      held.map((l) => l.id),
      ["a"],
    );
    assert.deepEqual(
      waiting.map((l) => l.id),
      ["b"],
    );
  });
  it("sorts soonest expiry first and finds the next to lapse", () => {
    const { held } = splitLots(
      [lot("a"), lot("b", { expiresOn: "2026-12-31" }), lot("c", { expiresOn: "2026-11-30" })],
      "2026-11-18",
    );
    assert.deepEqual(
      held.map((l) => l.id),
      ["c", "b", "a"],
    );
    assert.equal(nextToLapse(held)?.on, "2026-11-30");
    assert.equal(nextToLapse([]), null);
  });
});
