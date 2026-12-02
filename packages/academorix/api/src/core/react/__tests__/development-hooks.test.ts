import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { endpointKey, invalidationKeys } from "../../endpoint-registry";
import { endpointSpecs } from "../../generated/query-keys";
import { developmentKeys } from "../development";

/*
 * ACA-183: the development reads and writes are generated. Three reads keep the "athlete" key root
 * (a saved card refreshes them); every write refreshes "development" and the roots its reads use,
 * plus the roots it listed before.
 */

const E = endpointSpecs.development;
const src = readFileSync(new URL("../development.tsx", import.meta.url), "utf8");
const roots = (spec: (typeof E)[keyof typeof E]) => invalidationKeys(spec).map((k) => k[0]);

describe("generated development hooks", () => {
  it("every read has its own key prefix, under development or the athlete root", () => {
    const reads = Object.values(E).filter((s) => s.method === "GET");
    expect(reads.length).toBe(19);
    const prefixes = reads.map((s) => JSON.stringify(endpointKey(s, {}).slice(0, 2)));
    expect(new Set(prefixes).size).toBe(prefixes.length);
    for (const s of reads) expect(["development", "athlete"]).toContain(endpointKey(s, {})[0]);
  });

  it("the assessments, the overview and an athlete's gradings stay under the athlete root", () => {
    expect(developmentKeys.assessments("ath_1")[0]).toBe("athlete");
    expect(developmentKeys.overview[0]).toBe("athlete");
    expect(developmentKeys.athleteGradings("ath_1")[0]).toBe("athlete");
    expect(developmentKeys.gradings()[0]).toBe("development");
  });

  it("the keys are the generated keys", () => {
    expect(developmentKeys.sessions("team_1")).toEqual(
      endpointKey(E.testSessionList, { teamId: "team_1" }),
    );
    expect(developmentKeys.sessions()).toEqual(endpointKey(E.testSessionList, {}));
    expect(developmentKeys.battery("team_1")).toEqual(
      endpointKey(E.testBattery, { teamId: "team_1" }),
    );
  });

  it("every write refreshes development and the athlete reads; the old extra roots stay", () => {
    const writes = Object.values(E).filter((s) => s.method !== "GET");
    expect(writes.length).toBe(19);
    for (const w of writes) {
      expect(roots(w)).toContain("development");
      expect(roots(w)).toContain("athlete");
    }
    for (const r of ["admin", "athlete", "family"])
      expect(roots(E.decidePbSuggestion)).toContain(r);
    for (const r of ["enrollment", "admin"]) expect(roots(E.inviteProspectToTrial)).toContain(r);
    for (const r of ["athlete", "playerCard", "goals"])
      expect(roots(E.recordGradingResult)).toContain(r);
    expect(roots(E.promoteAthlete)).toContain("admin");
  });

  it("the hand file keeps only the hooks that cannot be generated, each with a reason", () => {
    expect(src).toContain("Stays here, with its reason");
    expect(src.match(/useMutation\(/g)?.length).toBe(2);
    expect(src.match(/useQuery\(/g)).toBeNull();
  });
});
