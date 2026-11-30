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
    const events = await import("../modules/structure/events/structure-changed.event");

    expect(events.structureChanged.name).toBe("structure-changed");
    expect("seasonChanged" in events).toBe(false);
  });

  it("exports API endpoints", async () => {
    const api = await import("../modules/structure/actions/api.action");

    const { declaration } = await import("../service.declaration");

    expect(api.adminStructure).toBeDefined();
    // `./api` is generated from the declaration and exports only its endpoints. The order is not
    // asserted: the test runner lists a module's exports in the order they are defined (the
    // declaration's), a native module namespace lists them alphabetically.
    expect(Object.keys(api).sort()).toEqual([
      "adminStructure",
      "archiveCustomAttribute",
      "createCustomAttribute",
      "listCustomAttributes",
      "updateCustomAttribute",
    ]);
    expect(Object.keys(api).sort()).toEqual(declaration.endpoints.map((e) => e.name).sort());
  });
});
