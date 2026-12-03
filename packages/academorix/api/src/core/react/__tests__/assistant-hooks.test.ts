import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { endpointKey, invalidationKeys } from "../../endpoint-registry";
import { endpointSpecs } from "../../generated/query-keys";
import { assistantKeys } from "../assistant";

/*
 * ACA-183: the assistant's availability, credits, operator spend, Sidekick, hints, permissions,
 * connectors and guides are generated. Each resource has its own key root, so a hint press or a
 * preference save refreshes its own reads and not the whole assistant; a run and a change to the AI
 * settings still refresh the credits.
 */

const E = endpointSpecs.assistant;
const read = (name: string) => readFileSync(new URL(name, import.meta.url), "utf8");

describe("generated assistant hooks", () => {
  it("each group of reads has its own root, apart from the settings and the threads", () => {
    expect(endpointKey(E.assistantAvailability, {})[0]).toBe("aiAvailability");
    for (const [spec, root] of [
      [E.myAiCredits, "aiCredits"],
      [E.aiOperatorSpendFor, "aiOperator"],
      [E.sidekickSettings, "aiSidekick"],
      [E.aiPermissions, "aiPermissions"],
      [E.connectorGrants, "aiConnectors"],
      [E.savedGuidesFor, "aiGuides"],
    ] as const)
      expect(endpointKey(spec, {})[0]).toBe(root);
    expect(assistantKeys.aiSettings).toEqual(endpointKey(E.aiSettings, {}));
  });

  it("the keys the cache writes use are the generated read keys", () => {
    expect(assistantKeys.availability).toEqual(endpointKey(E.assistantAvailability, {}));
    expect(assistantKeys.sidekick).toEqual(endpointKey(E.sidekickSettings, {}));
    expect(assistantKeys.hints).toEqual(endpointKey(E.aiHints, {}));
    expect(assistantKeys.permissions).toEqual(endpointKey(E.aiPermissions, {}));
    expect(assistantKeys.academyFeatures).toEqual(endpointKey(E.academyAiFeatures, {}));
  });

  it("a hint reset refreshes nothing: its resource has no read", () => {
    expect(invalidationKeys(E.resetAiHints)).toEqual([["aiHintPresses"]]);
  });

  it("a permissions or features change also refreshes the availability read", () => {
    for (const w of [E.setAiPermissions, E.setAcademyAiFeatures])
      expect(invalidationKeys(w)).toEqual(
        expect.arrayContaining([["aiPermissions"], ["aiAvailability"]]),
      );
    expect(invalidationKeys(E.setAiPreferences)).toEqual(
      expect.arrayContaining([["aiSidekick"], ["notifications"]]),
    );
  });

  it("a run and a change to the AI settings still refresh the credits they move", () => {
    expect(invalidationKeys(E.assistantRun)).toEqual(
      expect.arrayContaining([["assistant"], ["aiCredits"]]),
    );
    expect(invalidationKeys(E.updateAiSettings)).toEqual(
      expect.arrayContaining([
        ["aiCredits"],
        ["aiAvailability"],
        ["aiSidekick"],
        ["aiPermissions"],
      ]),
    );
  });

  it("the hand file keeps the operator presses, the hint press and the revoke, each with a reason", () => {
    const src = read("../assistant.tsx");
    expect(src).toContain("Stays here, with its reason");
    for (const name of ["useOperatorAssistant", "useAiHintPress", "useRevokeConnectorGrant"])
      expect(src).toMatch(new RegExp(`export (function|const) ${name}`));
  });
});
