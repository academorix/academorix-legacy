import { describe, expect, it } from "vitest";

import {
  DECLARED_WEBHOOK_EVENTS,
  TEST_WEBHOOK_EVENT,
  declaredCatalog,
  type DeclaredWebhookTopic,
} from "./declared-events";
import * as domain from "./domain";
import { WEBHOOK_EVENTS, isEventType } from "./domain";

/** The public catalog as it was written by hand before the declaration existed. */
const TODAY = [
  { type: "athlete.registered", group: "people" },
  { type: "invoice.issued", group: "billing" },
  { type: "invoice.paid", group: "billing" },
  { type: "invoice.voided", group: "billing" },
  { type: "attendance.submitted", group: "attendance" },
  { type: "webhook.test", group: "webhooks" },
];

describe("declared webhook events", () => {
  it("declare exactly today's five topic event types, and no new one", () => {
    const declared = Object.values(DECLARED_WEBHOOK_EVENTS).flatMap((d) =>
      d.eventTypes.map((e) => e.type),
    );
    expect(declared).toEqual([
      "athlete.registered",
      "invoice.issued",
      "invoice.paid",
      "invoice.voided",
      "attendance.submitted",
    ]);
    expect(declared).toHaveLength(5);
  });

  it("the public catalog is unchanged: same rows, same order, test event last", () => {
    expect(declaredCatalog()).toEqual(TODAY);
    expect(WEBHOOK_EVENTS).toEqual(TODAY);
    expect(WEBHOOK_EVENTS.at(-1)).toEqual(TEST_WEBHOOK_EVENT);
  });

  it("declares the three topics the webhooks service listens to", () => {
    expect(Object.keys(DECLARED_WEBHOOK_EVENTS)).toEqual([
      "athlete-registered",
      "invoice-changed",
      "attendance-submitted",
    ]);
  });

  it("every declared mapper is an exported function of domain.ts", () => {
    for (const topic of Object.keys(DECLARED_WEBHOOK_EVENTS) as DeclaredWebhookTopic[]) {
      const name = DECLARED_WEBHOOK_EVENTS[topic].mapper;
      expect(typeof (domain as Record<string, unknown>)[name]).toBe("function");
    }
  });

  it("every event type is a unique catalog type with a version of 1 or more", () => {
    const types = WEBHOOK_EVENTS.map((e) => e.type);
    expect(new Set(types).size).toBe(types.length);
    for (const t of types) expect(isEventType(t)).toBe(true);
    for (const d of Object.values(DECLARED_WEBHOOK_EVENTS))
      expect(d.since).toBeGreaterThanOrEqual(1);
    expect(isEventType("athlete.deleted")).toBe(false);
  });
});
