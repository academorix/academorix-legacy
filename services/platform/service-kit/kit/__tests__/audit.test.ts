import { newPublicId } from "@academorix/db";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { AuditRecordedV1 } from "../../../audit/src/infra/topics";
import { auditMessage, type AuditInput } from "../../audit";
import type { AuthData } from "../../auth-data";
import { authAs, grant, syntheticName } from "../../synthetic-auth";
import { makeAuditRecorders } from "../audit";

/*
 * The recorders of the kit against a copy of the hand-written `audit-publish.ts` they replace
 * (38 services had it; this is structure's, with `auditRecorded.publish` as the argument). The
 * message must be the same field for field: only `requestId` is random outside a request, so
 * both sides are compared with it blanked.
 */
async function legacyRecordAudit(
  publish: (m: AuditRecordedV1) => Promise<unknown>,
  a: AuthData,
  tenantId: string,
  input: AuditInput,
): Promise<void> {
  await publish(auditMessage(a, tenantId, input, { name: syntheticName(a), operatorName: null }));
}

async function legacyRecordSystemAudit(
  publish: (m: AuditRecordedV1) => Promise<unknown>,
  tenantId: string,
  system: string,
  input: AuditInput,
): Promise<void> {
  await publish({
    version: 1,
    dedupeKey: input.dedupeKey ?? newPublicId("event"),
    tenantId,
    scopePath: input.scopePath,
    actor: { userId: null, personId: null, name: system, role: "system", onBehalfOf: null },
    action: input.action,
    target: {
      type: input.target.type,
      id: input.target.id,
      label: input.target.label ?? null,
      athleteId: input.target.athleteId ?? null,
      eventId: input.target.eventId ?? null,
      parent: input.target.parent ?? null,
    },
    changes: input.changes ?? [],
    reason: input.reason ?? null,
    requestId: newPublicId("event"),
    idempotencyKey: null,
    ipHash: null,
    uaHash: null,
    occurredAt: new Date().toISOString(),
  });
}

const blank = (m: AuditRecordedV1): AuditRecordedV1 => ({ ...m, requestId: "request" });

/** identity's `callerNames` in these tests: no real member, so it knows nobody. */
const noIdentity = async () => ({ names: [] });

const input: AuditInput = {
  action: "custom_attribute.created",
  scopePath: "academy",
  target: { type: "custom_attribute", id: "cat_1", label: "Shirt size" },
  changes: [{ field: "definition", before: null, after: { key: "size" }, class: "public" }],
  reason: "because",
  idempotencyKey: "key-0001",
  dedupeKey: "evt_fixed",
};

describe("makeAuditRecorders", () => {
  const owner = authAs({ tenantID: "ten_a", grants: [grant("owner", "academy")], name: "Reem" });

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-11-17T08:00:00.000Z"));
  });
  afterEach(() => vi.useRealTimers());

  it("recordAudit publishes once, the same message as the hand-written recorder", async () => {
    const kit: AuditRecordedV1[] = [];
    const old: AuditRecordedV1[] = [];
    const { recordAudit } = makeAuditRecorders(async (m) => void kit.push(m), noIdentity);
    await recordAudit(owner, "ten_a", input);
    await legacyRecordAudit(async (m) => void old.push(m), owner, "ten_a", input);
    expect(kit).toHaveLength(1);
    expect(kit.map(blank)).toEqual(old.map(blank));
    expect(kit[0]).toMatchObject({
      version: 1,
      tenantId: "ten_a",
      action: "custom_attribute.created",
      idempotencyKey: "key-0001",
      dedupeKey: "evt_fixed",
      occurredAt: "2026-11-17T08:00:00.000Z",
    });
  });

  it("recordSystemAudit is the system variant: no user, no key unless the caller gives one", async () => {
    const kit: AuditRecordedV1[] = [];
    const old: AuditRecordedV1[] = [];
    const { recordSystemAudit } = makeAuditRecorders(async (m) => void kit.push(m), noIdentity);
    // a caller of today passes no idempotency key: the published message equals the old copy's
    const { idempotencyKey: _key, ...noKey } = input;
    await recordSystemAudit("ten_a", "Link expiry", noKey);
    await legacyRecordSystemAudit(async (m) => void old.push(m), "ten_a", "Link expiry", noKey);
    expect(kit).toHaveLength(1);
    expect(kit.map(blank)).toEqual(old.map(blank));
    expect(kit[0]?.actor).toEqual({
      userId: null,
      personId: null,
      name: "Link expiry",
      role: "system",
      onBehalfOf: null,
    });
    expect(kit[0]?.idempotencyKey).toBeNull();
  });

  it("recordSystemAudit keeps an idempotency key a future caller passes (as platform/service-kit/system-audit.ts does)", async () => {
    const kit: AuditRecordedV1[] = [];
    const { recordSystemAudit } = makeAuditRecorders(async (m) => void kit.push(m), noIdentity);
    await recordSystemAudit("ten_a", "Link expiry", input);
    expect(kit[0]?.idempotencyKey).toBe("key-0001");
  });

  it("fills the optional fields with null / [] and makes a dedupe key when none is given", async () => {
    const kit: AuditRecordedV1[] = [];
    const { recordSystemAudit } = makeAuditRecorders(async (m) => void kit.push(m), noIdentity);
    await recordSystemAudit("ten_a", "Job", {
      action: "x.done",
      scopePath: "academy",
      target: { type: "x", id: "x_1" },
    });
    expect(kit[0]).toMatchObject({
      changes: [],
      reason: null,
      target: { label: null, athleteId: null, eventId: null, parent: null },
    });
    expect(kit[0]?.dedupeKey).toMatch(/^evt_/);
  });

  it("a failing publish rejects the recorder (the write that audits it fails loudly)", async () => {
    const boom = new Error("topic down");
    const { recordAudit, recordSystemAudit } = makeAuditRecorders(async () => {
      throw boom;
    }, noIdentity);
    await expect(recordAudit(owner, "ten_a", input)).rejects.toBe(boom);
    await expect(recordSystemAudit("ten_a", "Job", input)).rejects.toBe(boom);
  });

  it("the actor's name is fetched per write: identity for a member, never from AuthData (ACA-2952)", async () => {
    const kit: AuditRecordedV1[] = [];
    const asked: string[][] = [];
    const member = authAs({ tenantID: "ten_a", userID: "usr_real_member" });
    expect(Object.keys(member)).not.toContain("displayName");
    const { recordAudit } = makeAuditRecorders(
      async (m) => void kit.push(m),
      async ({ userIds }) => {
        asked.push(userIds);
        return { names: [{ userId: "usr_real_member", name: "Sara Haddad" }] };
      },
    );
    await recordAudit(member, "ten_a", input);
    expect(asked).toEqual([["usr_real_member"]]);
    expect(kit[0]?.actor).toMatchObject({ userId: "usr_real_member", name: "Sara Haddad" });
  });
});
