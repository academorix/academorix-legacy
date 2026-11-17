import { GENESIS_HASH, sealEvent, verifyChain, type AuditDraft } from "@academorix/audit";
import { newPublicId, withTenant } from "@academorix/db";
import { describe, expect, it } from "vitest";
import { audit } from "~encore/clients";

import { authAs, grant } from "../../lib/testing";
import { actorKindOfEvent, sealedActorOf } from "./actor-kind";
import { appendAuditEvent } from "./chain";
import { AuditEventRow } from "./entities";
import type { AuditActorV1, AuditRecordedV1 } from "./events";
import { getOrm } from "./orm";

/*
 * F24: the actor kind of an audit line. The kind is sealed into the event only when it is a known
 * kind, goes to the nullable `actor_kind` column, old rows read as "user", and the chain hashes
 * the stored event as it is, so a chain with an old row (no kind) and a new row (a kind) verifies.
 */

const member = newPublicId("user");

const person: AuditActorV1 = {
  userId: member,
  personId: null,
  name: "Sara Haddad",
  role: "owner",
  onBehalfOf: null,
};

const assistant: AuditActorV1 = {
  userId: member,
  personId: null,
  name: "Assistant",
  role: "owner",
  onBehalfOf: { userId: member, name: "Sara Haddad" },
  kind: "agent",
  tool: "book_session",
};

describe("sealedActorOf (pure)", () => {
  it("keeps a missing kind missing, so an old producer seals exactly as before", () => {
    const sealed = sealedActorOf(person);
    expect(sealed.actor).toEqual(person);
    expect("kind" in sealed.actor).toBe(false);
    expect(sealed.actorKind).toBeNull();
  });

  it("keeps an agent kind with its tool and the member as onBehalfOf", () => {
    const sealed = sealedActorOf(assistant);
    expect(sealed.actorKind).toBe("agent");
    expect(sealed.actor).toMatchObject({
      kind: "agent",
      tool: "book_session",
      onBehalfOf: { userId: member },
    });
  });

  it("drops a kind it does not know (stored as null, never an error) and its tool", () => {
    const sealed = sealedActorOf({ ...person, kind: "root", tool: "x" });
    expect(sealed.actorKind).toBeNull();
    expect(sealed.actor).toEqual(person);
  });

  it("keeps a tool only for an agent, trimmed and capped", () => {
    expect(sealedActorOf({ ...person, kind: "job", tool: "x" }).actor).not.toHaveProperty("tool");
    const long = sealedActorOf({ ...assistant, tool: `  ${"t".repeat(200)}  ` });
    expect(long.actor.tool).toHaveLength(80);
  });

  it("reads old rows as user", () => {
    expect(actorKindOfEvent({})).toBe("user");
    expect(actorKindOfEvent({ kind: null })).toBe("user");
    expect(actorKindOfEvent({ kind: "something-else" })).toBe("user");
    expect(actorKindOfEvent({ kind: "agent" })).toBe("agent");
  });
});

describe("chain verification across old and new events (pure)", () => {
  const draft = (actor: AuditDraft["actor"], n: number): AuditDraft => ({
    tenantId: "ten_x",
    scopePath: "alpha",
    actor,
    action: "athlete.updated",
    target: { type: "athlete", id: "ath_x", label: null },
    changes: [],
    reason: null,
    requestId: `req_${n}`,
    idempotencyKey: null,
    ipHash: null,
    uaHash: null,
    occurredAt: "2026-11-17T08:00:00.000Z",
  });

  it("an event without a kind and one with a kind verify in one chain", () => {
    const first = sealEvent(draft(person as AuditDraft["actor"], 1), null);
    const second = sealEvent(draft(assistant as AuditDraft["actor"], 2), {
      seq: first.seq,
      hash: first.hash,
    });
    expect(first.prevHash).toBe(GENESIS_HASH);
    expect(verifyChain([first, second])).toMatchObject({ ok: true, count: 2 });
  });

  it("changing a sealed kind breaks the chain: the kind is part of what is hashed", () => {
    const first = sealEvent(draft(assistant as AuditDraft["actor"], 1), null);
    const forged = { ...first, actor: { ...first.actor, kind: "user" as const } };
    expect(verifyChain([forged])).toMatchObject({ ok: false, reason: "hash_mismatch" });
  });
});

describe("actor kind in the audit service", () => {
  const T = { tenantId: newPublicId("tenant"), root: "delta" };
  const owner = authAs({ tenantID: T.tenantId, grants: [grant("owner", T.root)] });

  const msg = (actor: AuditActorV1): AuditRecordedV1 => ({
    version: 1,
    dedupeKey: newPublicId("event"),
    tenantId: T.tenantId,
    scopePath: `${T.root}.north`,
    actor,
    action: "athlete.updated",
    target: {
      type: "athlete",
      id: "ath_k",
      label: "Adam",
      athleteId: "ath_k",
      eventId: null,
      parent: null,
    },
    changes: [{ field: "status", before: "active", after: "paused", class: "public" }],
    reason: null,
    requestId: newPublicId("event"),
    idempotencyKey: null,
    ipHash: null,
    uaHash: null,
    occurredAt: new Date().toISOString(),
  });

  it("stores agent in the column, nothing for an old producer, null for an unknown kind", async () => {
    const old = await appendAuditEvent(msg(person));
    const agent = await appendAuditEvent(msg(assistant));
    const unknown = await appendAuditEvent(msg({ ...person, kind: "root" }));
    const orm = await getOrm();
    const rows = await withTenant(orm, { tenantID: T.tenantId }, (em) =>
      em.find(AuditEventRow, {}, { orderBy: { seq: "asc" }, filters: { scope: false } }),
    );
    expect(rows.map((r) => [r.seq, r.actorKind])).toEqual([
      [old.seq, null],
      [agent.seq, "agent"],
      [unknown.seq, null],
    ]);
    // the agent's tool is sealed inside the event, not a column
    expect(rows[1]!.event.actor).toMatchObject({ kind: "agent", tool: "book_session" });
    expect(rows[2]!.event.actor).not.toHaveProperty("kind");
  });

  it("the chain verifies across the old and the new rows, and the log reads old rows as user", async () => {
    expect(await audit.verifyAuditChain({ authData: owner })).toMatchObject({
      ok: true,
      count: 3,
      broken: null,
    });
    const page = await audit.auditLog({}, { authData: owner });
    const bySeq = [...page.items].sort((x, y) => x.seq - y.seq);
    // the response returns the actor as sealed: no kind on an old or unknown line; a reader
    // takes the missing kind as "user"
    expect(bySeq.map((e) => e.actor.kind)).toEqual([undefined, "agent", undefined]);
    expect(bySeq.map((e) => actorKindOfEvent(e.actor))).toEqual(["user", "agent", "user"]);
    expect(bySeq[1]!.actor.onBehalfOf).toEqual({ userId: member, name: "Sara Haddad" });
  });

  it("the column's check refuses a value that is not a kind", async () => {
    const orm = await getOrm();
    await expect(
      withTenant(orm, { tenantID: T.tenantId }, (em) =>
        em.execute(
          `INSERT INTO audit_events (id, tenant_id, seq, dedupe_key, occurred_at, action, module,
             target_type, target_id, scope_path, event, hash, prev_hash, actor_kind)
           SELECT gen_random_uuid(), tenant_id, 999, 'bad', now(), 'x', 'x', 'x', 'x', 'a', '{}', 'h', 'p', 'root'
             FROM audit_heads LIMIT 1`,
        ),
      ),
    ).rejects.toThrow();
  });
});
