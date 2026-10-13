import { describe, expect, it } from "vitest";

/**
 * Wiring tests: verify event subscriptions and cross-service calls.
 *
 * Structure subscribes to:
 * - (none yet - structure owns the data)
 *
 * Structure publishes:
 * - structure-changed
 * - season-changed
 * - window-changed
 * - age-rule-changed
 */

describe("structure wiring", () => {
  it("exports event topics", async () => {
    const { structureChanged, seasonChanged, registrationWindowChanged, ageRuleChanged } =
      await import("./events");

    expect(structureChanged.name).toBe("structure-changed");
    expect(seasonChanged.name).toBe("season-changed");
    expect(registrationWindowChanged.name).toBe("window-changed");
    expect(ageRuleChanged.name).toBe("age-rule-changed");
  });

  it("exports API endpoints", async () => {
    const api = await import("./api");

    expect(api.adminStructure).toBeDefined();
    expect(api.adminSeasons).toBeDefined();
    expect(api.createSeason).toBeDefined();
    expect(api.updateSeasonStatus).toBeDefined();
    expect(api.upsertRegistrationWindow).toBeDefined();
    expect(api.upsertAgeRule).toBeDefined();
  });
});
