import { describe, expect, it } from "vitest";

/**
 * Wiring tests: verify event subscriptions and cross-service calls.
 *
 * Structure subscribes to:
 * - (none yet - structure owns the data)
 *
 * Structure publishes:
 * - structure-changed
 *
 * Seasons, windows and age rules (and their events) are tenancy's — row 2.40.
 */

describe("structure wiring", () => {
  it("exports event topics", async () => {
    const events = await import("./events");

    expect(events.structureChanged.name).toBe("structure-changed");
    expect("seasonChanged" in events).toBe(false);
  });

  it("exports API endpoints", async () => {
    const api = await import("./api");

    expect(api.adminStructure).toBeDefined();
    expect(Object.keys(api)).toEqual(["adminStructure"]);
  });
});
