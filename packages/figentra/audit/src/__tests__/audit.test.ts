import { describe, expect, it } from "vitest";

import {
  actionsWithRetention,
  AUDIT_ACTIONS,
  classifyField,
  createAuditLog,
  defineAuditActions,
  diffRecords,
  GENESIS_HASH,
  guardianAccessLog,
  hashClientHint,
  MASK,
  projectAccessLog,
  queryAudit,
  redactEvent,
  REVEAL_NONE,
  revealFromPermissions,
  retainUntil,
  sealEvent,
  sha256Hex,
  verifyChain,
  viewAsEvent,
  type AuditDraft,
  type AuditEvent,
} from "../index";

const draft = (over: Partial<AuditDraft> = {}): AuditDraft => ({
  tenantId: "ten_falcons",
  scopePath: "falcons.dubai",
  actor: { userId: "usr_noor", personId: null, name: "Noor Admin", role: "admin" },
  action: "athlete.updated",
  target: { type: "athlete", id: "ath_adam", label: "Adam Haddad", athleteId: "ath_adam" },
  changes: diffRecords("athlete", { firstName: "Adam", level: 2 }, { firstName: "Adam", level: 3 }),
  reason: null,
  requestId: "req_1",
  idempotencyKey: "k1",
  ipHash: null,
  uaHash: null,
  occurredAt: "2026-09-01T10:00:00.000Z",
  ...over,
});

const chainOf = (n: number) => {
  const log = createAuditLog();
  for (let i = 0; i < n; i++)
    log.append(draft({ requestId: `req_${i}`, occurredAt: `2026-09-01T10:0${i}:00.000Z` }));
  return log;
};

describe("sha256", () => {
  it("matches the standard vectors", () => {
    expect(sha256Hex("")).toBe("e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855");
    expect(sha256Hex("abc")).toBe(
      "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad",
    );
    expect(sha256Hex("abcdbcdecdefdefgefghfghighijhijkijkljklmklmnlmnomnopnopq")).toBe(
      "248d6a61d20638b8e5c026930c3e6039a33ce45964ff2167f6ecedd419db06c1",
    );
    expect(sha256Hex("é")).toBe(sha256Hex("é"));
  });
  it("hashes client hints with a salt and never returns the raw value", () => {
    const h = hashClientHint("192.0.2.10", "tenant-salt");
    expect(h).toHaveLength(32);
    expect(h).not.toContain("192");
    expect(hashClientHint("192.0.2.10", "other")).not.toBe(h);
    expect(hashClientHint(null, "s")).toBeNull();
  });
});

describe("action catalog", () => {
  it("rejects malformed action names", () => {
    expect(() =>
      defineAuditActions({
        "Bad Name": {
          label: "x",
          module: "athletes",
          target: "athlete",
          verb: "create",
          retention: "standard",
        },
      }),
    ).toThrow();
  });
  it("gives money actions the financial retention class", () => {
    expect(AUDIT_ACTIONS["refund.issued"].retention).toBe("financial");
    expect(AUDIT_ACTIONS["medical_card.updated"].retention).toBe("safeguarding");
    expect(retainUntil("2026-01-01T00:00:00.000Z", "financial")).toBe("2036-01-01T00:00:00.000Z");
  });
});

describe("diffs", () => {
  it("keeps only changed fields, flattening nested objects", () => {
    const d = diffRecords(
      "athlete",
      { firstName: "Adam", address: { city: "Dubai", line1: "A" }, tags: ["a"], version: 1 },
      { firstName: "Adam", address: { city: "Sharjah", line1: "A" }, tags: ["a", "b"], version: 2 },
    );
    expect(d.map((c) => c.field)).toEqual(["address.city", "tags"]);
    expect(d[0]).toMatchObject({ before: "Dubai", after: "Sharjah", class: "pii" });
    expect(d[1]).toMatchObject({ before: ["a"], after: ["a", "b"], class: "public" });
  });
  it("records a create as after-only and a delete as before-only", () => {
    expect(diffRecords("discount", null, { code: "SIB10" })).toEqual([
      { field: "code", before: undefined, after: "SIB10", class: "public" },
    ]);
    expect(diffRecords("discount", { code: "SIB10" }, null)[0]).toMatchObject({
      before: "SIB10",
      after: undefined,
    });
  });
  it("classifies special-category and personal fields", () => {
    expect(classifyField("athlete", "dateOfBirth")).toBe("pii");
    expect(classifyField("athlete", "guardians.0.phone")).toBe("pii");
    expect(classifyField("athlete", "medical.allergies")).toBe("special");
    expect(classifyField("medical_card", "notes")).toBe("special");
    expect(classifyField("safeguarding_case", "status")).toBe("special");
    expect(classifyField("invoice", "total")).toBe("public");
  });
});

describe("hash chain", () => {
  it("links every event to the previous one and verifies", () => {
    const log = chainOf(5);
    const [first, second] = log.all();
    expect(first!.prevHash).toBe(GENESIS_HASH);
    expect(second!.prevHash).toBe(first!.hash);
    expect(log.verify()).toMatchObject({ ok: true, count: 5, contentChecked: 5, head: { seq: 5 } });
  });

  it("is deterministic — the same draft seals to the same hash", () => {
    expect(sealEvent(draft(), null).hash).toBe(sealEvent(draft(), null).hash);
  });

  const tampered = (mutate: (events: AuditEvent[]) => void) => {
    const events = structuredClone(chainOf(5).all()) as AuditEvent[];
    mutate(events);
    return verifyChain(events);
  };

  it("detects an edited header field", () => {
    expect(tampered((e) => (e[2]!.actor.name = "Someone Else"))).toMatchObject({
      ok: false,
      brokenAt: 3,
      reason: "hash_mismatch",
    });
  });
  it("detects an edited diff even when the header is untouched", () => {
    expect(tampered((e) => (e[1]!.changes[0]!.after = 9))).toMatchObject({
      ok: false,
      brokenAt: 2,
      reason: "content_mismatch",
    });
  });
  it("detects an edited reason", () => {
    expect(tampered((e) => (e[0]!.reason = "covered up"))).toMatchObject({
      ok: false,
      reason: "content_mismatch",
    });
  });
  it("detects a deleted event", () => {
    expect(tampered((e) => e.splice(2, 1))).toMatchObject({
      ok: false,
      brokenAt: 4,
      reason: "sequence_gap",
    });
  });
  it("detects a re-hashed forgery that no longer links", () => {
    const events = structuredClone(chainOf(3).all()) as AuditEvent[];
    const forged = sealEvent({ ...draft(), reason: "forged" }, { seq: 1, hash: events[0]!.hash });
    events[1] = forged;
    expect(verifyChain(events)).toMatchObject({
      ok: false,
      brokenAt: 3,
      reason: "prev_hash_mismatch",
    });
  });
  it("detects reordering", () => {
    expect(tampered((e) => e.reverse())).toMatchObject({ ok: false });
  });
  it("verifies a purged chain from its anchor", () => {
    const all = chainOf(5).all();
    const tail = all.slice(2);
    expect(verifyChain(tail).ok).toBe(false);
    expect(verifyChain(tail, { anchor: all[1]!.hash }).ok).toBe(true);
  });
});

describe("redaction", () => {
  const log = createAuditLog();
  const pii = log.append(
    draft({
      changes: diffRecords(
        "athlete",
        { dateOfBirth: "2016-03-01", level: 2 },
        { dateOfBirth: "2016-03-02", level: 3 },
      ),
    }),
  );
  const special = log.append(
    draft({
      action: "medical_card.updated",
      target: { type: "medical_card", id: "ath_adam", label: "Adam Haddad", athleteId: "ath_adam" },
      changes: diffRecords(
        "medical_card",
        { allergies: ["nuts"] },
        { allergies: ["nuts", "dairy"] },
      ),
      reason: "Guardian called with a new allergy",
    }),
  );

  it("masks personal and special values by default, never the field name", () => {
    const v = redactEvent(pii, REVEAL_NONE);
    expect(v.redacted).toBe(true);
    expect(v.revealable).toBe("pii");
    expect(v.changes.find((c) => c.field === "dateOfBirth")).toMatchObject({
      before: MASK,
      after: MASK,
      masked: true,
    });
    expect(v.changes.find((c) => c.field === "level")).toMatchObject({
      before: 2,
      after: 3,
      masked: false,
    });
    expect(JSON.stringify(v)).not.toContain("2016-03");
  });

  it("masks the reason on special-category records", () => {
    const v = redactEvent(special, revealFromPermissions(["audit.reveal_pii"]));
    expect(v.reasonMasked).toBe(true);
    expect(v.reason).toBe(MASK);
    expect(v.revealable).toBe("special");
    expect(JSON.stringify(v)).not.toContain("dairy");
  });

  it("reveals only with the matching permission", () => {
    const piiOnly = revealFromPermissions(["audit.reveal_pii"]);
    expect(redactEvent(pii, piiOnly).redacted).toBe(false);
    expect(redactEvent(special, piiOnly).redacted).toBe(true);
    const all = revealFromPermissions(["audit.reveal_pii", "audit.reveal_special"]);
    const v = redactEvent(special, all);
    expect(v.redacted).toBe(false);
    expect(v.reason).toBe("Guardian called with a new allergy");
  });

  it("a redacted copy still verifies link by link, but not content", () => {
    const views = log.all().map((e) => redactEvent(e, REVEAL_NONE));
    const events = views.map(viewAsEvent);
    expect(verifyChain(events).ok).toBe(false); // content was masked
    // The medical card's label is masked too (ACA-4003): its header verifies by its links only.
    expect(
      verifyChain(events, { isRedacted: (e) => views.find((v) => v.id === e.id)!.redacted }).ok,
    ).toBe(false);
    const r = verifyChain(events, {
      isRedacted: (e) => views.find((v) => v.id === e.id)!.redacted,
      isHeaderRedacted: (e) => !!views.find((v) => v.id === e.id)!.labelMasked,
    });
    expect(r).toMatchObject({ ok: true, contentChecked: 0 });
  });
});

describe("query", () => {
  const log = createAuditLog();
  for (let i = 1; i <= 7; i++)
    log.append(
      draft({
        action: i % 2 ? "athlete.updated" : "invoice.paid",
        target:
          i % 2
            ? { type: "athlete", id: "ath_adam", label: "Adam", athleteId: "ath_adam" }
            : { type: "invoice", id: `inv_${i}`, label: `INV-${i}`, athleteId: "ath_adam" },
        scopePath: i < 4 ? "falcons.dubai" : "falcons.riyadh",
        occurredAt: `2026-09-0${i}T10:00:00.000Z`,
      }),
    );

  it("filters by action, module, target, athlete, scope and date", () => {
    expect(log.query({ action: "invoice.paid" }).items).toHaveLength(3);
    expect(log.query({ module: "billing" }).items).toHaveLength(3);
    expect(log.query({ retention: "financial" }).items).toHaveLength(3);
    expect(log.query({ retention: "security" }).items).toHaveLength(0);
    expect(log.query({ targetType: "invoice", targetId: "inv_4" }).items).toHaveLength(1);
    expect(log.query({ athleteId: "ath_adam" }).items).toHaveLength(7);
    expect(log.query({ scopePath: "falcons.riyadh" }).items).toHaveLength(4);
    expect(log.query({ scopePath: "falcons.riy" }).items).toHaveLength(0);
    expect(log.query({ from: "2026-09-03", to: "2026-09-05" }).items.map((e) => e.seq)).toEqual([
      4, 3,
    ]);
    expect(log.query({ q: "inv-6" }).items.map((e) => e.seq)).toEqual([6]);
  });

  it("lists the actions of a retention class", () => {
    const security = actionsWithRetention("security");
    expect(security).toContain("grant.given");
    expect(security).not.toContain("athlete.updated");
    expect(security.every((a) => AUDIT_ACTIONS[a].retention === "security")).toBe(true);
  });

  it("pages newest first with a cursor", () => {
    const p1 = queryAudit(log.all(), { limit: 3 });
    expect(p1.items.map((e) => e.seq)).toEqual([7, 6, 5]);
    const p2 = queryAudit(log.all(), { limit: 3, cursor: p1.nextCursor });
    expect(p2.items.map((e) => e.seq)).toEqual([4, 3, 2]);
    const p3 = queryAudit(log.all(), { limit: 3, cursor: p2.nextCursor });
    expect(p3.items.map((e) => e.seq)).toEqual([1]);
    expect(p3.nextCursor).toBeNull();
    expect(() => queryAudit(log.all(), { cursor: "nope" })).toThrow();
  });
});

describe("access-log projection", () => {
  it("projects sensitive reads into AccessLogEntry and hides safeguarding reads from guardians", () => {
    const log = createAuditLog();
    log.append(
      draft({
        action: "record.viewed",
        actor: { userId: "usr_omar", personId: null, name: "Omar", role: "head_coach" },
        target: {
          type: "medical_card",
          id: "ath_adam",
          label: "Adam",
          athleteId: "ath_adam",
          eventId: "evt_1",
        },
        changes: [],
        reason: "On duty — Training",
      }),
    );
    log.append(
      draft({
        action: "record.viewed",
        actor: { userId: "usr_hessa", personId: null, name: "Hessa", role: "admin" },
        target: { type: "safeguarding_case", id: "sgc_1", label: null, athleteId: "ath_adam" },
        changes: [],
        reason: "Case review",
        occurredAt: "2026-09-02T10:00:00.000Z",
      }),
    );
    log.append(draft()); // an ordinary update is not an access-log entry
    const all = projectAccessLog(log.all());
    expect(all).toHaveLength(2);
    expect(all[1]).toMatchObject({
      athleteId: "ath_adam",
      actorName: "Omar",
      actorRole: "head_coach",
      resource: "medical_card",
      action: "view",
      eventId: "evt_1",
    });
    expect(guardianAccessLog(log.all(), "ath_adam").map((e) => e.resource)).toEqual([
      "medical_card",
    ]);
  });
});
