/**
 * The automatic reply and the reopening notice (ACA-2889 follow-up, CTO ruling 30 Nov 2026),
 * against Postgres and the real shared gate (Encore suite, written for ci-box; never run on box 1).
 *
 * - A family member whose WhatsApp reply is held gets ONE generic automatic reply, at most once per
 *   24 hours, and ONLY while the academy's own stored OFF closes messaging: never under the global
 *   kill switch, during a config outage or in an unknown state. The held row is the ledger
 *   (`auto_replied_at`, migration 10); the send is recorded here through the test seam instead of
 *   notifications (notifications' own suite holds the send itself: inbound-auto-reply.test.ts).
 * - `GET /messages/held-replies`: once messaging is on again, staff see how many replies arrived
 *   while it was off and the conversations they were replayed into; families are refused; each
 *   academy sees only its own.
 *
 * The rules alone are held in plain Vitest (inbound-replay.test.ts rule 6, held-notice.test.ts).
 */
import { fromPublicId, newPublicId, withTenant } from "@academorix/db";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { config, messaging } from "~encore/clients";

import { careWorld, type CareWorld } from "../../../../../../care/safety/src/__tests__/test-world";
import type { AuthData } from "../../../../../../platform/service-kit/auth-data";
import { authAs, globalModuleOverride, idem } from "../../../../../../platform/service-kit/testing";
import { flagStoreUnreachableForTest } from "../../../../../../platform/config/src/modules/flags/services/store.service";
import { DeadLetterRow } from "../../../database/entities/entities";
import { messagingVerdictForAcademy, resetGateCache } from "../functions/gate.function";
import { getOrm } from "../../../database/orm";
import { inboundAutoReplyText } from "../../../../../../platform/notifications/src/modules/notifications/functions/text-copy.function";
import {
  onWhatsappInbound,
  replayAllHeld,
  setAutoReplySenderForTests,
} from "../listeners/whatsapp-inbound.listener";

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
      reason: "inbound auto-reply test",
    },
    { authData: operator },
  );
  resetGateCache();
}

async function globalMessages(): Promise<boolean | null> {
  const { overrides } = await config.listFlagOverrides({ layer: "global" }, { authData: operator });
  const v = overrides.find((o) => o.key === "messages")?.value;
  return typeof v === "boolean" ? v : null;
}

async function setGlobalMessages(value: boolean | null) {
  await config.setFlagOverride(globalModuleOverride("messages", value), { authData: operator });
  resetGateCache();
}

interface Academy {
  w: CareWorld;
  threadId: string;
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
  return { w, threadId };
}

const reply = (a: Academy, text: string, at = 0) => ({
  version: 1 as const,
  dedupeKey: `whatsapp:${idem()}`,
  tenantId: a.w.tenantId,
  senderUserId: a.w.guardian.userID,
  text,
  occurredAt: new Date(Date.now() - 60_000 + at * 1000).toISOString(),
});

/** The automatic replies the seam recorded: academy, sender and idempotency key. */
const sent: { tenantId: string; senderUserId: string; key: string }[] = [];
const sentTo = (a: Academy) => sent.filter((s) => s.tenantId === a.w.tenantId);

/** The academy's held rows with their automatic-reply time, oldest first. */
const ledger = async (a: Academy) =>
  withTenant(await getOrm(), { tenantID: a.w.tenantId }, (em) =>
    em.find(DeadLetterRow, {}, { orderBy: { receivedAt: "asc", heldAt: "asc" } }),
  );

/** A held row written straight into the academy's table (the rolling window's past). */
async function pastAutoReply(a: Academy, senderUserId: string, hoursAgo: number) {
  await withTenant(await getOrm(), { tenantID: a.w.tenantId }, (em) =>
    em.execute(
      `INSERT INTO inbound_dead_letters (id, tenant_id, channel, provider_message_id, thread_id,
         sender_user_id, body, received_at, held_at, retain_until, auto_replied_at)
       VALUES (?::uuid, ?::uuid, 'whatsapp', ?, ?::uuid, ?::uuid, 'earlier',
         now() - make_interval(hours => ?), now() - make_interval(hours => ?),
         now() + interval '2 years', now() - make_interval(hours => ?))`,
      [
        fromPublicId("message", newPublicId("message")),
        fromPublicId("tenant", a.w.tenantId),
        `whatsapp:${idem()}`,
        fromPublicId("thread", a.threadId),
        fromPublicId("user", senderUserId),
        hoursAgo,
        hoursAgo,
        hoursAgo,
      ],
    ),
  );
}

beforeAll(() => {
  setAutoReplySenderForTests(async (tenantId, r) => {
    sent.push({ tenantId, senderUserId: r.senderUserId, key: r.idempotencyKey });
    return "sent";
  });
});

afterAll(() => {
  setAutoReplySenderForTests(undefined);
});

describe("automatic reply: the academy's own stored OFF, once per sender per 24 hours", () => {
  let a: Academy;

  beforeAll(async () => {
    a = await academy("arown");
    await setMessages(a.w.tenantId, false);
  });

  afterAll(async () => {
    await setMessages(a.w.tenantId, null);
  });

  it("the gate reads the academy's own OFF as academy_off", async () => {
    expect(await messagingVerdictForAcademy(a.w.tenantId)).toEqual({
      on: false,
      reason: "academy_off",
    });
  });

  it("the first held reply is answered once, keyed by the sender and the window", async () => {
    await onWhatsappInbound(reply(a, "Is training on?"));
    expect(sentTo(a)).toHaveLength(1);
    expect(sentTo(a)[0]).toMatchObject({ senderUserId: a.w.guardian.userID });
    expect(sentTo(a)[0]?.key).toMatch(new RegExp(`^auto-reply:${a.w.guardian.userID}:\\d+$`));
    const [row] = await ledger(a);
    expect(row?.autoRepliedAt).not.toBeNull();
  });

  it("a second reply within 24 hours is held and not answered", async () => {
    await onWhatsappInbound(reply(a, "Hello?", 5));
    expect(sentTo(a)).toHaveLength(1);
    const rows = await ledger(a);
    expect(rows.filter((r) => r.autoRepliedAt !== null)).toHaveLength(1);
    expect(rows).toHaveLength(2);
  });

  it("the ledger row cannot be edited: the automatic-reply time is fixed", async () => {
    await expect(
      withTenant(await getOrm(), { tenantID: a.w.tenantId }, (em) =>
        em.execute(
          `UPDATE inbound_dead_letters SET auto_replied_at = NULL WHERE tenant_id = ?::uuid`,
          [fromPublicId("tenant", a.w.tenantId)],
        ),
      ),
    ).rejects.toThrow();
  });
});

describe("automatic reply: the rolling window in the database", () => {
  let a: Academy;
  let other: Academy;

  beforeAll(async () => {
    a = await academy("arwin");
    other = await academy("arwin-b");
    await setMessages(a.w.tenantId, false);
    await setMessages(other.w.tenantId, false);
  });

  afterAll(async () => {
    await setMessages(a.w.tenantId, null);
    await setMessages(other.w.tenantId, null);
  });

  it("answered 23 hours ago: not again", async () => {
    await pastAutoReply(a, a.w.guardian.userID, 23);
    await onWhatsappInbound(reply(a, "still off?"));
    expect(sentTo(a)).toHaveLength(0);
  });

  it("tenant isolation: another academy's recent automatic reply never spends this one's", async () => {
    // Academy A holds a fresh automatic reply for B's guardian id; B still answers its own.
    await pastAutoReply(a, other.w.guardian.userID, 1);
    await onWhatsappInbound(reply(other, "to academy B"));
    expect(sentTo(other)).toHaveLength(1);
  });
});

describe("automatic reply: the window passed", () => {
  let a: Academy;

  beforeAll(async () => {
    a = await academy("arpast");
    await setMessages(a.w.tenantId, false);
  });

  afterAll(async () => {
    await setMessages(a.w.tenantId, null);
  });

  it("answered 25 hours ago: answered again", async () => {
    await pastAutoReply(a, a.w.guardian.userID, 25);
    await onWhatsappInbound(reply(a, "a day later"));
    expect(sentTo(a)).toHaveLength(1);
  });
});

describe("automatic reply: never for the kill switch, an outage or an unknown state", () => {
  let a: Academy;
  let b: Academy;
  let stored: boolean | null = null;

  beforeAll(async () => {
    a = await academy("arnot");
    b = await academy("arnot-b");
    stored = await globalMessages();
  });

  afterAll(async () => {
    flagStoreUnreachableForTest(false);
    await setGlobalMessages(stored);
    await setMessages(a.w.tenantId, null);
    await setMessages(b.w.tenantId, null);
  });

  it("the global kill switch over the academy's own ON: held, not answered", async () => {
    await setGlobalMessages(false);
    try {
      expect((await messagingVerdictForAcademy(a.w.tenantId)).reason).toBe("kill_switch");
      await onWhatsappInbound(reply(a, "during the kill switch", 1));
    } finally {
      await setGlobalMessages(stored);
    }
    expect(sentTo(a)).toHaveLength(0);
    expect((await ledger(a)).every((r) => r.autoRepliedAt === null)).toBe(true);
  });

  it("the kill switch over the academy's own OFF: still not answered (the switch decides)", async () => {
    await setMessages(a.w.tenantId, false);
    await setGlobalMessages(false);
    try {
      await onWhatsappInbound(reply(a, "both off", 2));
    } finally {
      await setGlobalMessages(stored);
      await setMessages(a.w.tenantId, true);
    }
    expect(sentTo(a)).toHaveLength(0);
  });

  it("config serving the catalogue only (an outage): held, not answered", async () => {
    await setMessages(a.w.tenantId, false);
    flagStoreUnreachableForTest(true);
    try {
      await onWhatsappInbound(reply(a, "during the outage", 3));
    } finally {
      flagStoreUnreachableForTest(false);
      await setMessages(a.w.tenantId, true);
    }
    expect(sentTo(a)).toHaveLength(0);
  });

  it("config down with nothing known for the academy (unknown): held, not answered", async () => {
    resetGateCache();
    // The kill switch is read clear through academy B, so A's own state is the unknown one.
    expect((await messagingVerdictForAcademy(b.w.tenantId)).on).toBe(true);
    const spy = vi.spyOn(config, "moduleFlag").mockRejectedValue(new Error("config is down"));
    try {
      expect(await messagingVerdictForAcademy(a.w.tenantId)).toEqual({
        on: false,
        reason: "when_unknown_closed",
      });
      await onWhatsappInbound(reply(a, "unknown state", 4));
    } finally {
      spy.mockRestore();
      resetGateCache();
    }
    expect(sentTo(a)).toHaveLength(0);
  });
});

describe("automatic reply: the words", () => {
  it("are the catalogue's generic line, with no child's or person's name", () => {
    expect(inboundAutoReplyText("en")).toBe(
      "This academy isn't receiving messages here right now. Please contact them directly.",
    );
    for (const l of ["en", "ar", "ru"])
      expect(inboundAutoReplyText(l)).not.toMatch(/Adam|Haddad|\{\{/);
  });
});

describe("the reopening notice: N replies arrived while messaging was off", () => {
  let a: Academy;
  let b: Academy;

  beforeAll(async () => {
    a = await academy("arnotice");
    b = await academy("arnotice-b");
    await setMessages(a.w.tenantId, false);
    await setMessages(b.w.tenantId, false);
    await onWhatsappInbound(reply(a, "one", 1));
    await onWhatsappInbound(reply(a, "two", 2));
    await onWhatsappInbound(reply(b, "for B", 1));
  });

  afterAll(async () => {
    await setMessages(a.w.tenantId, null);
    await setMessages(b.w.tenantId, null);
  });

  it("while messaging is off, nobody reads it (the gate refuses)", async () => {
    await expect(messaging.heldRepliesNotice(as(a.w.headCoach))).rejects.toThrow();
  });

  it("on again and replayed: the count and a link to the conversation, for the staff member in it", async () => {
    await setMessages(a.w.tenantId, true);
    await replayAllHeld();
    // A live reply after the reopening is not one that arrived while it was off.
    await onWhatsappInbound(reply(a, "live", 30));
    const n = await messaging.heldRepliesNotice(as(a.w.headCoach));
    expect(n.count).toBe(2);
    expect(n.threads).toEqual([
      expect.objectContaining({ threadId: a.threadId, subject: "Inbound", count: 2 }),
    ]);
    expect(n.replayedAt).not.toBeNull();
  });

  it("a family member is refused", async () => {
    await expect(messaging.heldRepliesNotice(as(a.w.guardian))).rejects.toMatchObject({
      code: "permission_denied",
    });
  });

  it("staff who are not in the conversation see nothing of it", async () => {
    expect(await messaging.heldRepliesNotice(as(a.w.admin))).toEqual({
      count: 0,
      threads: [],
      replayedAt: null,
    });
  });

  it("tenant isolation: academy B's coach never sees A's, and B's are not replayed yet", async () => {
    await setMessages(b.w.tenantId, true);
    const nb = await messaging.heldRepliesNotice(as(b.w.headCoach));
    expect(nb.threads.every((t) => t.threadId !== a.threadId)).toBe(true);
    expect(nb.count).toBe(0);
    await replayAllHeld();
    const after = await messaging.heldRepliesNotice(as(b.w.headCoach));
    expect(after).toMatchObject({
      count: 1,
      threads: [expect.objectContaining({ threadId: b.threadId })],
    });
  });
});
