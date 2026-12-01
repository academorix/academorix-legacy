import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { endpointKey, invalidationKeys } from "../../endpoint-registry";
import { endpointSpecs } from "../../generated/query-keys";
import { wearableKeys } from "../wearables";

/*
 * ACA-183: the wearables reads and plain writes are generated. Every read sits under "wearables",
 * and the hand-written decision write (it refreshes the athlete and admin reads) reaches them.
 */

const E = endpointSpecs.wearables;
const src = readFileSync(new URL("../wearables.tsx", import.meta.url), "utf8");

describe("generated wearables hooks", () => {
  it("every read sits under the wearables root, each under its own name", () => {
    const reads = Object.values(E).filter((s) => s.method === "GET");
    expect(reads.length).toBe(6);
    const prefixes = reads.map((s) => JSON.stringify(endpointKey(s, {}).slice(0, 2)));
    expect(new Set(prefixes).size).toBe(prefixes.length);
    for (const s of reads) expect(endpointKey(s, {})[0]).toBe("wearables");
  });

  it("every write refreshes wearables", () => {
    const writes = Object.values(E).filter((s) => s.method !== "GET");
    expect(writes.length).toBe(4);
    for (const w of writes) expect(invalidationKeys(w)).toEqual([["wearables"]]);
  });

  it("wearableKeys are the generated keys or sit under the same root", () => {
    expect(wearableKeys.status("ath_1")).toEqual(
      endpointKey(E.footbarStatus, { athleteId: "ath_1" }),
    );
    expect(wearableKeys.suggestions()).toEqual(endpointKey(E.attributeSuggestions, {}));
    for (const key of [
      wearableKeys.teamLoad("team_1", 6),
      wearableKeys.eventLoad("evt_1"),
      wearableKeys.epts("ws_1"),
    ])
      expect(key[0]).toBe("wearables");
  });

  it("the hand file keeps only the hooks that cannot be generated, each with a reason", () => {
    expect(src).toContain("Stays here, with its reason");
    expect(src.match(/useQuery\(/g)?.length).toBe(2);
  });
});
