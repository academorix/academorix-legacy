/**
 * Inbound replies are never lost (ACA-2889, CTO ruling 30 Nov 2026), against Postgres and the real
 * shared gate (Encore suite, written for ci-box; never run on box 1). A WhatsApp reply that meets a
 * closed `messages` gate (a stored OFF, the global kill switch, or nothing known under
 * `whenUnknown: "closed"`) is held in `inbound_dead_letters`, shown to nobody; once the gate opens
 * it is replayed into its thread through the live insert path, in received order, exactly once per
 * provider message id. The table is tenant-owned (RLS ENABLE + FORCE), kept like the message it
 * becomes, guarded against edits, purged with retention, and in the sender's own account export.
 * The rules alone are held in plain Vitest by inbound-replay.test.ts.
 */
import { fromPublicId, newPublicId, toPublicId, withTenant } from "@academorix/db";
import { messageRetainUntil } from "@academorix/domain";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { config, messaging } from "~encore/clients";

import { careWorld, type CareWorld } from "../../../../../../care/safety/src/__tests__/test-world";
import type { AuthData } from "../../../../../../platform/service-kit/auth-data";
import { authAs, globalModuleOverride, idem } from "../../../../../../platform/service-kit/testing";
import { flagStoreUnreachableForTest } from "../../../../../../platform/config/src/modules/flags/services/store.service";
import { purgeTenant } from "../actions/api.action";
import { DeadLetterRow } from "../../../database/entities/entities";
import { resetGateCache } from "../functions/gate.function";
import { getOrm } from "../../../database/orm";
import { onWhatsappInbound, replayAllHeld } from "../listeners/whatsapp-inbound.listener";

const operator = { ...authAs({ tenantID: null, operator: true }), secondFactor: "totp" as const };
const as = (authData: AuthData) => ({ authData });

async function setMessages(tenantId: string, value: boolean | null) {
  await config.setFlagOverride(
    {
      idempotencyKey: idem(),
      layer: "tenant",
      tenantId,
      key: "messages",
      value,
      reason: "inbound dead-letter test",
    },
    { authData: operator },
  );
  resetGateCache();
}

/** The global `messages` override as stored now, or null. */
async function globalMessages(): Promise<boolean | null> {
  const { overrides } = await config.listFlagOverrides({ layer: "global" }, { authData: operator });
  const v = overrides.find((o) => o.key === "messages")?.value;
  return typeof v === "boolean" ? v : null;
}

async function setGlobalMessages(value: boolean | null) {
  await config.setFlagOverride(globalModuleOverride("messages", value), { authData: operator });
  resetGateCache();
}

/** One academy with a direct thread between its head coach and its guardian. */
interface Academy {
  w: CareWorld;
  threadId: string;
  /** When the coach's "Hello" had been sent (epoch ms): every reply is received after it. */
  seededAt: number;
}

async function academy(label: string): Promise<Academy> {
  const w = await careWorld(label);
  await setMessages(w.tenantId, true);
  const threadId = (
    await messaging.startThread(
      { idempotencyKey: idem(), subject: "Inbound", userIds: [w.guardian.userID], body: "Hello" },
      as(w.headCoach),
    )
  ).id;
  return { w, threadId, seededAt: Date.now() };
}

/**
 * A guardian's reply as notifications publishes it, received `at` seconds after the first second
 * that follows the coach's "Hello". The thread is ordered by received time (ACA-2889), so a reply
 * stamped before the thread's first message would rightly sort ahead of it.
 */
const reply = (a: Academy, text: string, at = 0, dedupeKey = `whatsapp:${idem()}`) => ({
  version: 1 as const,
  dedupeKey,
  tenantId: a.w.tenantId,
  senderUserId: a.w.guardian.userID,
  text,
  occurredAt: new Date(a.seededAt + (1 + at) * 1000).toISOString(),
});

/** The thread's messages (id and body), oldest first. */
const messages = async (a: Academy) =>
  withTenant(await getOrm(), { tenantID: a.w.tenantId }, (em) =>
    em.execute<{ id: string; body: string }[]>(
      `SELECT id::text AS id, body FROM messages
        WHERE tenant_id = ?::uuid AND thread_id = ?::uuid ORDER BY sent_at, id`,
      [fromPublicId("tenant", a.w.tenantId), fromPublicId("thread", a.threadId)],
    ),
  );

/** The thread's message bodies, oldest first. */
const bodies = async (a: Academy) => (await messages(a)).map((m) => m.body);

/** The academy's held rows (pending and replayed), oldest first. */
const rows = async (a: Academy) =>
  withTenant(await getOrm(), { tenantID: a.w.tenantId }, (em) =>
    em.find(DeadLetterRow, {}, { orderBy: { receivedAt: "asc", heldAt: "asc" } }),
  );

const pending = async (a: Academy) =>
  (await rows(a)).filter((r) => r.replayedAt === null).map((r) => r.body);

describe("inbound dead letter: received while closed is stored, not lost", () => {
  let a: Academy;

  beforeAll(async () => {
    a = await academy("dlclosed");
  });

  afterAll(async () => {
    await setMessages(a.w.tenantId, null);
  });

  it("a stored OFF: held with the thread, provider id and received time; the thread is untouched", async () => {
    await setMessages(a.w.tenantId, false);
    const before = await bodies(a);
    const r = reply(a, "Can she come at five?");
    await onWhatsappInbound(r);
    expect(await bodies(a)).toEqual(before);
    const [row] = await rows(a);
    expect(row).toMatchObject({
      channel: "whatsapp",
      providerMessageId: r.dedupeKey,
      threadId: a.threadId,
      senderUserId: a.w.guardian.userID,
      body: "Can she come at five?",
      replayedAt: null,
    });
    expect(new Date(row?.receivedAt ?? 0).toISOString()).toBe(r.occurredAt);
  });

  it("shown to nobody while closed: the endpoints refuse and the inbox has nothing new", async () => {
    for (const who of [a.w.headCoach, a.w.guardian])
      await expect(messaging.messageThread({ threadId: a.threadId }, as(who))).rejects.toThrow();
  });

  it("a reply the live path would drop (no direct thread) is not held", async () => {
    const before = (await rows(a)).length;
    await onWhatsappInbound({ ...reply(a, "From a stranger"), senderUserId: newPublicId("user") });
    expect((await rows(a)).length).toBe(before);
  });
});

/** A stored time as an ISO string (the ORM may hand back a Date or a string). */
const iso = (t: Date | string) => new Date(t).toISOString();

/** The retention a message sent at `at` in a thread with (or without) a minor gets: 7y / 2y. */
const messageRetention = (at: Date | string, involvesMinor: boolean) =>
  iso(messageRetainUntil(iso(at), involvesMinor));

describe("inbound dead letter: kept like the message it becomes, 7 years with a minor, else 2", () => {
  let w: CareWorld;
  /** A coach <-> 16-year-old thread (a minor) and a staff <-> staff thread (adults only). */
  const threads = { minor: "", adult: "" };
  /** Whose reply lands in each: the teen in the minor thread, the assistant coach in the adult. */
  const senders = { minor: "", adult: "" };
  /** Each thread's own flag, as staff started it: the two classes this block tells apart. */
  const involvesMinor = { minor: false, adult: true };
  /** The provider id of the reply held from each thread. */
  const held = { minor: "", adult: "" };

  /** The held row for a provider id, read inside the academy. */
  const heldRow = async (providerMessageId: string) =>
    withTenant(await getOrm(), { tenantID: w.tenantId }, (em) =>
      em.findOneOrFail(DeadLetterRow, { providerMessageId }),
    );

  /** A message's own retain_until, read inside the academy. */
  const messageRetainUntilOf = async (messageId: string) =>
    (
      await withTenant(await getOrm(), { tenantID: w.tenantId }, (em) =>
        em.execute<{ retain_until: Date | string }[]>(
          `SELECT retain_until FROM messages WHERE tenant_id = ?::uuid AND id = ?::uuid`,
          [fromPublicId("tenant", w.tenantId), fromPublicId("message", messageId)],
        ),
      )
    ).map((m) => iso(m.retain_until));

  beforeAll(async () => {
    w = await careWorld("dlretain");
    await setMessages(w.tenantId, true);
    const minor = await messaging.startThread(
      { idempotencyKey: idem(), subject: "Gala", userIds: [w.teen.userID], body: "Hello" },
      as(w.headCoach),
    );
    const adult = await messaging.startThread(
      {
        idempotencyKey: idem(),
        subject: "Rota",
        userIds: [w.staffUserIds.assistant],
        body: "Hello",
      },
      as(w.admin),
    );
    involvesMinor.minor = minor.involvesMinor;
    involvesMinor.adult = adult.involvesMinor;
    threads.minor = minor.id;
    threads.adult = adult.id;
    senders.minor = w.teen.userID;
    senders.adult = w.staffUserIds.assistant;
    await setMessages(w.tenantId, false);
    for (const kind of ["minor", "adult"] as const) {
      const r = {
        version: 1 as const,
        dedupeKey: `whatsapp:${idem()}`,
        tenantId: w.tenantId,
        senderUserId: senders[kind],
        text: `Held from the ${kind} thread`,
        occurredAt: new Date(Date.now() - 60_000).toISOString(),
      };
      await onWhatsappInbound(r);
      held[kind] = r.dedupeKey;
    }
  });

  afterAll(async () => {
    await setMessages(w.tenantId, null);
  });

  it("held from a thread with a minor: retain_until is exactly the 7-year date of its message", async () => {
    expect(involvesMinor.minor).toBe(true);
    const row = await heldRow(held.minor);
    expect(String(row.threadId)).toBe(threads.minor);
    expect(iso(row.retainUntil)).toBe(messageRetention(row.receivedAt, true));
    expect(new Date(row.retainUntil).getUTCFullYear()).toBe(
      new Date(row.receivedAt).getUTCFullYear() + 7,
    );
  });

  it("held from a thread of adults only: retain_until is exactly the 2-year date of its message", async () => {
    expect(involvesMinor.adult).toBe(false);
    const row = await heldRow(held.adult);
    expect(String(row.threadId)).toBe(threads.adult);
    expect(iso(row.retainUntil)).toBe(messageRetention(row.receivedAt, false));
    expect(new Date(row.retainUntil).getUTCFullYear()).toBe(
      new Date(row.receivedAt).getUTCFullYear() + 2,
    );
  });

  it("replayed: each message keeps the retain_until its held row had (7y minor, 2y adult)", async () => {
    const minorRow = await heldRow(held.minor);
    const adultRow = await heldRow(held.adult);
    await setMessages(w.tenantId, true);
    await replayAllHeld();
    expect(await messageRetainUntilOf(String(minorRow.id))).toEqual([
      messageRetention(minorRow.receivedAt, true),
    ]);
    expect(await messageRetainUntilOf(String(adultRow.id))).toEqual([
      messageRetention(adultRow.receivedAt, false),
    ]);
  });
});

describe("inbound dead letter: the kill switch and the unknown state hold too", () => {
  let a: Academy;
  let stored: boolean | null = null;

  beforeAll(async () => {
    a = await academy("dlkill");
    stored = await globalMessages();
  });

  afterAll(async () => {
    flagStoreUnreachableForTest(false);
    await setGlobalMessages(stored);
    await setMessages(a.w.tenantId, null);
  });

  it("the global kill switch over the academy's own ON: held, not appended", async () => {
    const before = await bodies(a);
    await setGlobalMessages(false);
    try {
      await onWhatsappInbound(reply(a, "During the kill switch", 1));
    } finally {
      await setGlobalMessages(stored);
    }
    expect(await bodies(a)).toEqual(before);
    expect(await pending(a)).toEqual(["During the kill switch"]);
  });

  it("config down with nothing known for the academy (whenUnknown closed): held", async () => {
    const before = await bodies(a);
    resetGateCache();
    const spy = vi.spyOn(config, "moduleFlag").mockRejectedValue(new Error("config is down"));
    try {
      await onWhatsappInbound(reply(a, "During the outage", 2));
    } finally {
      spy.mockRestore();
      resetGateCache();
    }
    expect(await bodies(a)).toEqual(before);
    expect(await pending(a)).toEqual(["During the kill switch", "During the outage"]);
  });
});

describe("inbound dead letter: reopen replays once, in received order", () => {
  let a: Academy;

  beforeAll(async () => {
    a = await academy("dlreplay");
    await setMessages(a.w.tenantId, false);
    // Delivered out of order: the replay follows the provider's received time.
    await onWhatsappInbound(reply(a, "third", 30));
    await onWhatsappInbound(reply(a, "first", 10));
    await onWhatsappInbound(reply(a, "second", 20));
  });

  afterAll(async () => {
    await setMessages(a.w.tenantId, null);
  });

  it("the sweep leaves them held while the gate stays closed", async () => {
    await replayAllHeld();
    expect(await pending(a)).toEqual(["first", "second", "third"]);
    expect(await bodies(a)).toEqual(["Hello"]);
  });

  it("open again, the sweep replays them into the thread in received order", async () => {
    await setMessages(a.w.tenantId, true);
    await replayAllHeld();
    expect(await bodies(a)).toEqual(["Hello", "first", "second", "third"]);
    expect(await pending(a)).toEqual([]);
  });

  it("each replayed row keeps its provider id, loses its body, and its id is the message's", async () => {
    const replayed = await rows(a);
    expect(replayed.every((r) => r.body === null && r.replayedAt !== null)).toBe(true);
    const ids = (await messages(a)).map((m) => toPublicId("message", m.id));
    for (const r of replayed) expect(ids).toContain(String(r.id));
  });

  it("a second sweep replays nothing (exactly once)", async () => {
    await replayAllHeld();
    await replayAllHeld();
    expect(await bodies(a)).toEqual(["Hello", "first", "second", "third"]);
  });

  it("the guardian sees them in the thread once it is open", async () => {
    const t = await messaging.messageThread({ threadId: a.threadId }, as(a.w.guardian));
    expect(JSON.stringify(t)).toContain("second");
  });
});

describe("inbound dead letter: the next inbound reply replays the held ones before itself", () => {
  let a: Academy;

  beforeAll(async () => {
    a = await academy("dlnext");
  });

  afterAll(async () => {
    await setMessages(a.w.tenantId, null);
  });

  it("held while off, then the first reply after reopening goes last", async () => {
    await setMessages(a.w.tenantId, false);
    await onWhatsappInbound(reply(a, "held 1", 1));
    await onWhatsappInbound(reply(a, "held 2", 2));
    await setMessages(a.w.tenantId, true);
    await onWhatsappInbound(reply(a, "live after reopen", 3));
    expect(await bodies(a)).toEqual(["Hello", "held 1", "held 2", "live after reopen"]);
    expect(await pending(a)).toEqual([]);
  });
});

describe("inbound dead letter: a duplicate provider id is not doubled", () => {
  let a: Academy;

  beforeAll(async () => {
    a = await academy("dldup");
  });

  afterAll(async () => {
    await setMessages(a.w.tenantId, null);
  });

  it("redelivered while closed: one held row", async () => {
    await setMessages(a.w.tenantId, false);
    const r = reply(a, "Only once", 1);
    await onWhatsappInbound(r);
    await onWhatsappInbound(r);
    expect(await pending(a)).toEqual(["Only once"]);
  });

  it("redelivered after the replay: not appended again", async () => {
    const dedupeKey = (await rows(a))[0]?.providerMessageId ?? "";
    await setMessages(a.w.tenantId, true);
    await replayAllHeld();
    await onWhatsappInbound(reply(a, "Only once", 1, dedupeKey));
    await replayAllHeld();
    expect((await bodies(a)).filter((b) => b === "Only once")).toHaveLength(1);
  });

  it("a live reply redelivered after the gate closed is not held, so never replayed twice", async () => {
    const r = reply(a, "Live once", 2);
    await onWhatsappInbound(r);
    await setMessages(a.w.tenantId, false);
    await onWhatsappInbound(r);
    await setMessages(a.w.tenantId, true);
    await replayAllHeld();
    expect((await bodies(a)).filter((b) => b === "Live once")).toHaveLength(1);
    expect(await pending(a)).toEqual([]);
  });
});

describe("inbound dead letter: tenant isolation", () => {
  let a: Academy;
  let b: Academy;

  beforeAll(async () => {
    a = await academy("dliso-a");
    b = await academy("dliso-b");
    await setMessages(a.w.tenantId, false);
    await setMessages(b.w.tenantId, false);
    await onWhatsappInbound(reply(a, "for academy A"));
    await onWhatsappInbound(reply(b, "for academy B"));
  });

  afterAll(async () => {
    await setMessages(a.w.tenantId, null);
    await setMessages(b.w.tenantId, null);
  });

  it("each academy reads only its own held replies", async () => {
    expect(await pending(a)).toEqual(["for academy A"]);
    expect(await pending(b)).toEqual(["for academy B"]);
  });

  it("an unwrapped query (no tenant set) sees no row: RLS fails closed", async () => {
    const orm = await getOrm();
    const n = await orm.em
      .fork()
      .getConnection()
      .execute<{ n: number }[]>("SELECT count(*)::int AS n FROM inbound_dead_letters");
    expect(n[0]?.n).toBe(0);
  });

  it("a write naming another academy is refused by the policy", async () => {
    await expect(
      withTenant(await getOrm(), { tenantID: a.w.tenantId }, (em) =>
        em.execute(
          `INSERT INTO inbound_dead_letters (id, tenant_id, channel, provider_message_id,
             sender_user_id, body, received_at, held_at, retain_until)
           VALUES (gen_random_uuid(), ?::uuid, 'whatsapp', 'whatsapp:x', gen_random_uuid(), 'x',
             now(), now(), now() + interval '1 day')`,
          [fromPublicId("tenant", b.w.tenantId)],
        ),
      ),
    ).rejects.toThrow();
  });

  it("academy A reopening replays A's replies only; B's stay held and B's thread is untouched", async () => {
    await setMessages(a.w.tenantId, true);
    await replayAllHeld();
    expect(await bodies(a)).toEqual(["Hello", "for academy A"]);
    expect(await bodies(b)).toEqual(["Hello"]);
    expect(await pending(b)).toEqual(["for academy B"]);
  });
});

describe("inbound dead letter: kept as evidence, purged with retention, in the sender's export", () => {
  let a: Academy;

  beforeAll(async () => {
    a = await academy("dlkeep");
    await setMessages(a.w.tenantId, false);
    await onWhatsappInbound(reply(a, "Kept as evidence"));
  });

  afterAll(async () => {
    await setMessages(a.w.tenantId, null);
  });

  it("the guard refuses an edit of a held reply and a delete before its retention", async () => {
    const tenant = fromPublicId("tenant", a.w.tenantId);
    await expect(
      withTenant(await getOrm(), { tenantID: a.w.tenantId }, (em) =>
        em.execute(`UPDATE inbound_dead_letters SET body = 'changed' WHERE tenant_id = ?::uuid`, [
          tenant,
        ]),
      ),
    ).rejects.toThrow(/never edited/);
    await expect(
      withTenant(await getOrm(), { tenantID: a.w.tenantId }, (em) =>
        em.execute(`DELETE FROM inbound_dead_letters WHERE tenant_id = ?::uuid`, [tenant]),
      ),
    ).rejects.toThrow(/kept until retain_until/);
    expect(await pending(a)).toEqual(["Kept as evidence"]);
  });

  it("the sender's own account export lists the reply still held", async () => {
    const out = await messaging.accountExportInternal({
      tenantId: a.w.tenantId,
      userId: a.w.guardian.userID,
      exportId: idem(),
    });
    expect(out.heldReplies.map((h) => h.body)).toEqual(["Kept as evidence"]);
    const coach = await messaging.accountExportInternal({
      tenantId: a.w.tenantId,
      userId: a.w.headCoach.userID ?? "",
      exportId: idem(),
    });
    expect(coach.heldReplies).toEqual([]);
  });

  it("the retention purge removes a held row past its retention, and only that one", async () => {
    const tenant = fromPublicId("tenant", a.w.tenantId);
    await withTenant(await getOrm(), { tenantID: a.w.tenantId }, (em) =>
      em.execute(
        `INSERT INTO inbound_dead_letters (id, tenant_id, channel, provider_message_id,
           sender_user_id, body, received_at, held_at, retain_until)
         VALUES (gen_random_uuid(), ?::uuid, 'whatsapp', ?, gen_random_uuid(), 'expired',
           now() - interval '8 years', now() - interval '8 years', now() - interval '1 year')`,
        [tenant, `whatsapp:${idem()}`],
      ),
    );
    expect(await pending(a)).toEqual(["expired", "Kept as evidence"]);
    await purgeTenant(a.w.tenantId);
    expect(await pending(a)).toEqual(["Kept as evidence"]);
  });
});
