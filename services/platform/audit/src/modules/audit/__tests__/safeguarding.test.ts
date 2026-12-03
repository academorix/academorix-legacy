import { describe, expect, it } from "vitest";

import {
  caseEventShown,
  caseVisibleSql,
  isReporterEvent,
  isSafeguardingEvent,
  notReporterSql,
  notSafeguardingSql,
  redactSafeguardingView,
  withholdReporter,
} from "../functions/safeguarding.function";
import type { AuditEventViewWire } from "../functions/wire.function";

/**
 * What a stored event carries and no view may send (ACA-4009). Spread in, so a view under test
 * receives them at run time although the wire type has no such fields.
 */
const SEALED_CHAIN = { contentDigest: "d", prevHash: "p", hash: "h" };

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
  occurredAt: "2026-11-24T10:00:00.000Z",
  retention: "special",
  retainUntil: "2033-11-24T10:00:00.000Z",
  ...SEALED_CHAIN,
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
    expect(out.target.athleteId ?? null).toBeNull();
    expect(out.target.parent ?? null).toBeNull();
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
    expect(out.target.athleteId ?? null).toBeNull();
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

describe("redactSafeguardingView is an allow-list", () => {
  it("keeps only named fields: a field added to the event later stays out", () => {
    const out = redactSafeguardingView({
      ...view(),
      extra: "secret child note",
      // What a stored event carries (ACA-4009 h3): an allow-list never copies the device hashes.
      ipHash: "iph_stored",
      uaHash: "uah_stored",
    } as never);
    expect(Object.keys(out).sort()).toEqual(
      [
        "action",
        "changes",
        "id",
        "idempotencyKey",
        "occurredAt",
        "reason",
        "reasonMasked",
        "redacted",
        "requestId",
        "retainUntil",
        "retention",
        "revealable",
        "scopePath",
        "seq",
        "target",
        "tenantId",
        "actor",
      ].sort(),
    );
    // ACA-4009: the chain fields never leave the server, even when the input carries them.
    for (const field of ["hash", "prevHash", "contentDigest", "ipHash", "uaHash"])
      expect(out).not.toHaveProperty(field);
    expect(JSON.stringify(out)).not.toContain("secret child note");
    expect(Object.keys(out.target).sort()).toEqual(["id", "label", "type"]);
  });
});

describe("reporter events (message, community and evidence uploads)", () => {
  const reported = (action: string, label: string | null = null) =>
    view({ action, target: { type: "message", id: "msg_1", label } });

  it("names the three kinds of event whose actor is a reporter", () => {
    expect(isReporterEvent(reported("message.reported"))).toBe(true);
    expect(isReporterEvent(reported("community_content.reported"))).toBe(true);
    expect(isReporterEvent(reported("file.uploaded", "safeguarding_evidence"))).toBe(true);
    expect(isReporterEvent(reported("file.uploaded", "avatar"))).toBe(false);
    expect(isReporterEvent(reported("message.sent"))).toBe(false);
  });

  it("withholds the reporter and leaves everything else of the event", () => {
    const out = withholdReporter(reported("message.reported"));
    expect(out.actor).toMatchObject({ userId: null, personId: null, role: "system" });
    expect(out.actor.name).not.toContain("Sam");
    expect(out.action).toBe("message.reported");
    const plain = reported("message.sent");
    expect(withholdReporter(plain)).toBe(plain);
  });

  it("has a SQL guard for filters and lists", () => {
    const sql = notReporterSql("a");
    expect(sql).toContain("message.reported");
    expect(sql).toContain("community_content.reported");
    expect(sql).toContain("safeguarding_evidence");
  });
});

describe("case events are shown from an allow-list of actions", () => {
  const caseEvent = (action: string) => ({ action, target: { type: "safeguarding_case" } });

  it("a reader of cases sees raised, updated and record.viewed; nothing else about a case", () => {
    for (const action of ["safeguarding_case.raised", "safeguarding_case.updated", "record.viewed"])
      expect(caseEventShown(caseEvent(action), true), action).toBe(true);
    expect(caseEventShown(caseEvent("record.exported"), true)).toBe(false);
    expect(
      caseEventShown({ action: "safeguarding_case.merged", target: { type: "x" } }, true),
    ).toBe(false);
  });

  it("a caller who may not read cases sees none; events not about a case pass for everyone", () => {
    expect(caseEventShown(caseEvent("safeguarding_case.raised"), false)).toBe(false);
    const plain = { action: "athlete.updated", target: { type: "athlete" } };
    expect(caseEventShown(plain, false)).toBe(true);
    expect(caseEventShown(plain, true)).toBe(true);
  });

  it("has the same rule in SQL", () => {
    expect(caseVisibleSql("a", false)).toBe(notSafeguardingSql("a"));
    expect(caseVisibleSql("a", true)).toBe(
      `(${notSafeguardingSql("a")} OR a.action IN ('safeguarding_case.raised', 'safeguarding_case.updated', 'record.viewed'))`,
    );
  });
});

describe("withholdReporter leaves nothing that finds the reporter again", () => {
  it("drops the request id, idempotency key and reusedFrom; keeps the rest", () => {
    const out = withholdReporter(
      view({
        action: "file.uploaded",
        target: { type: "file", id: "file_1", label: "safeguarding_evidence" },
        requestId: "req_reporter",
        idempotencyKey: "idem_reporter",
        changes: [
          { field: "mime", after: "image/jpeg", class: "internal", masked: false },
          { field: "reusedFrom", after: "file_own_avatar", class: "internal", masked: false },
        ],
      }),
    );
    expect(out.changes.map((c) => c.field)).toEqual(["mime"]);
    expect(JSON.stringify(out)).not.toMatch(
      /req_reporter|idem_reporter|file_own_avatar|usr_reporter/,
    );
  });
});
