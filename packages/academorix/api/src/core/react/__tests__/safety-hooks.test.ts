import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { endpointKey, invalidationKeys } from "../../endpoint-registry";
import { endpointSpecs } from "../../generated/query-keys";
import { safetyKeys } from "../safety";

/*
 * ACA-183: the safety reads and writes are generated. What the family and the console rely on:
 * the reads about a child's medical, injury, safeguarding or pickup data stay never-cached
 * (`gcTime: 0` through `specialCategory`), every read sits under the "safety" root, and every write
 * refreshes "safety" and the notifications it can raise.
 */

const E = endpointSpecs.safety;
const src = readFileSync(new URL("../safety.tsx", import.meta.url), "utf8");

/** The reads the hand-written hooks kept out of the cache (`gcTime: 0`). */
const NEVER_CACHED = [
  "medicalCardPrompts",
  "pickupPersonPhotoFor",
  "incidentList",
  "incident",
  "incidentAttachmentUrlFor",
  "safeguardingCases",
  "safeguardingCase",
  "adminIncidents",
] as const;

describe("generated safety hooks", () => {
  it("every read about a child's special-category data is never cached", () => {
    for (const name of NEVER_CACHED) expect(E[name], name).toMatchObject({ specialCategory: true });
  });

  it("the hand-written reads keep gcTime 0 as well", () => {
    for (const hook of ["useMedicalCard", "useCaseEvidenceUrl"]) {
      const body = src.slice(src.indexOf(`export const ${hook}`));
      expect(body.slice(0, 1100), hook).toContain("gcTime: 0");
    }
  });

  it("every read sits under the safety root, each under its own name", () => {
    // 24, plus the first-use family consent and its console report (owner decision of 27 Nov)
    const reads = Object.values(E).filter((s) => s.method === "GET");
    expect(reads.length).toBe(26);
    const prefixes = reads.map((s) => JSON.stringify(endpointKey(s, {}).slice(0, 2)));
    expect(new Set(prefixes).size).toBe(prefixes.length);
    for (const s of reads) expect(endpointKey(s, {})[0]).toBe("safety");
  });

  it("safetyKeys are the generated keys, so a write's root refresh reaches them", () => {
    expect(safetyKeys.pickup("ath_1")).toEqual(
      endpointKey(E.pickupOverview, { athleteId: "ath_1" }),
    );
    expect(safetyKeys.incidents()).toEqual(endpointKey(E.incidentList, {}));
    expect(safetyKeys.incidents("ath_1")).toEqual(
      endpointKey(E.incidentList, { athleteId: "ath_1" }),
    );
    for (const key of [safetyKeys.family, safetyKeys.cases, safetyKeys.medical("ath_1")])
      expect(key[0]).toBe("safety");
  });

  it("every write refreshes safety and notifications; the roll-call sends reach the schedule too", () => {
    // 24, plus the roll-call's "reached another way" (ACA-2251)
    const writes = Object.values(E).filter((s) => s.method !== "GET");
    expect(writes.length).toBe(25);
    for (const w of writes) {
      const roots = invalidationKeys(w).map((k) => k[0]);
      expect(roots).toContain("safety");
      expect(roots).toContain("notifications");
    }
    for (const w of [E.sendEmergencyBroadcast, E.resendEmergencyBroadcast]) {
      const roots = invalidationKeys(w).map((k) => k[0]);
      for (const r of ["events", "event", "coachToday", "family", "admin"])
        expect(roots).toContain(r);
    }
    expect(invalidationKeys(E.advanceSession).map((k) => k[0])).toEqual(
      expect.arrayContaining(["coachToday", "event"]),
    );
  });

  it("the hand file keeps only the reads that cannot be generated, each with a reason", () => {
    expect(src).toContain("Stays here, with its reason");
    // + the paper consent form's signed link: no endpoint registry entry yet (G7 in
    // hand-written-hooks.registry.ts);
    // stale since the structure transplant b7bd9e3c13 merged development's hooks
    expect(src.match(/useQuery\(/g)?.length).toBe(3);
    expect(src.match(/useInfiniteQuery\(/g)?.length).toBe(1);
  });
});
