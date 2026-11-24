import { describe, expect, it } from "vitest";

import { isSafeguardingEvent, notSafeguardingSql, redactSafeguardingView } from "./safeguarding";
import type { AuditEventViewWire } from "./wire";

const view = (over: Partial<AuditEventViewWire> = {}): AuditEventViewWire => ({
  id: "aud_1",
  seq: 1,
  tenantId: "ten_1",
  scopePath: "root",
  actor: { userId: "usr_reporter", personId: "per_1", name: "Coach Sam", role: "coach" },
  action: "safeguarding_case.raised",
  target: {
    type: "safeguarding_case",
    id: "sgc_1",
    label: "SG-2026-001",
    athleteId: "ath_adam",
    parent: { type: "athlete", id: "ath_adam" },
  },
  changes: [
    { field: "category", after: "welfare", class: "special", masked: true },
    { field: "severity", after: "high", class: "special", masked: true },
    { field: "summary", after: "Adam said …", class: "special", masked: false },
  ],
  reason: "Raised by the coach",
  reasonMasked: false,
  redacted: false,
  revealable: null,
  requestId: "req_1",
  idempotencyKey: null,
  ipHash: null,
  uaHash: null,
  occurredAt: "2026-11-24T10:00:00.000Z",
  retention: "special",
  retainUntil: "2033-11-24T10:00:00.000Z",
  contentDigest: "d",
  prevHash: "p",
  hash: "h",
  ...over,
});

describe("isSafeguardingEvent", () => {
  it("is true for a case target or a case action, false for the rest", () => {
    expect(isSafeguardingEvent(view())).toBe(true);
    expect(isSafeguardingEvent(view({ action: "record.viewed" }))).toBe(true); // a read of a case
    expect(
      isSafeguardingEvent(
        view({ action: "safeguarding_case.updated", target: { type: "x", id: "1", label: null } }),
      ),
    ).toBe(true);
    expect(
      isSafeguardingEvent(
        view({ action: "athlete.updated", target: { type: "athlete", id: "a", label: null } }),
      ),
    ).toBe(false);
    expect(
      isSafeguardingEvent(
        view({ action: "incident.raised", target: { type: "incident", id: "i", label: null } }),
      ),
    ).toBe(false);
  });
});

describe("redactSafeguardingView", () => {
  it("drops the child, the reporter, the summary and the reason from a raised case", () => {
    const out = redactSafeguardingView(view());
    expect(out.target.athleteId).toBeNull();
    expect(out.target.parent).toBeNull();
    expect(out.target.label).toBe("SG-2026-001"); // the case reference stays
    expect(out.actor).toMatchObject({ userId: null, personId: null, role: "system" });
    expect(out.actor.name).not.toContain("Sam");
    expect(out.changes.map((c) => c.field)).toEqual(["category", "severity"]);
    expect(out.reason).toBeNull();
    expect(JSON.stringify(out)).not.toMatch(/Adam|Sam|usr_reporter|ath_adam|summary/);
  });

  it("keeps the actor of a later event (a lead's update is not the reporter) but still drops child and summary", () => {
    const out = redactSafeguardingView(
      view({
        action: "safeguarding_case.updated",
        actor: { userId: "usr_dsl", personId: null, name: "Dana DSL", role: "dsl" as never },
      }),
    );
    expect(out.actor.name).toBe("Dana DSL");
    expect(out.target.athleteId).toBeNull();
    expect(out.changes.map((c) => c.field)).toEqual(["category", "severity"]);
  });

  it("leaves every other event alone", () => {
    const other = view({
      action: "athlete.updated",
      target: { type: "athlete", id: "ath_adam", label: "Adam", athleteId: "ath_adam" },
    });
    expect(redactSafeguardingView(other)).toBe(other);
  });
});

describe("notSafeguardingSql", () => {
  it("names the alias and both the target and the action prefix", () => {
    expect(notSafeguardingSql("a")).toBe(
      "NOT (a.target_type = 'safeguarding_case' OR a.action LIKE 'safeguarding_case.%')",
    );
  });
});
