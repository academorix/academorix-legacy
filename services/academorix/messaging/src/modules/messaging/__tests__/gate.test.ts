/**
 * messaging's module gate end to end (Encore suite): every exposed endpoint refuses while
 * `messages` is off, the reopening notice of ACA-2889's follow-up included, and starts at the gate.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { fromPublicId, newPublicId, withTenant } from "@academorix/db";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { config, messaging } from "~encore/clients";

import {
  careWorld,
  code,
  type CareWorld,
} from "../../../../../../care/safety/src/__tests__/test-world";
import type { AuthData } from "#lib/auth-data";
import { authAs, globalModuleOverride, idem, outcomeOf } from "#lib/testing";
import {
  flagEnvForTest,
  flagStoreUnreachableForTest,
} from "../../../../../../platform/config/src/modules/flags/services/store.service";
import { DeadLetterRow, MessageRow, ThreadRow } from "../../../database/entities/entities";
import {
  gateKey,
  MESSAGING_MODULE_OFF_CODE,
  messagingOnForAcademy,
  requireMessaging,
  resetGateCache,
} from "../functions/gate.function";
import { getOrm } from "../../../database/orm";
import { onWhatsappInbound } from "../listeners/whatsapp-inbound.listener";

/*
 * The pilot gate (owner decision D2, ACA-2011): with the `messages` module off for an academy,
 * every exposed endpoint (and the stream) refuses with `failed_precondition` before it reads or
 * writes anything, and an inbound WhatsApp reply is held, never shown, until the gate opens again
 * (ACA-2889; inbound-dead-letter.test.ts holds the replay). With it on, everything works as
 * before. A config read that fails answers the academy's last-known value; with nothing known for
 * the academy `messages` refuses (`whenUnknown: "closed"`), and a global kill switch stored OFF,
 * or one never read, refuses too (CTO ruling 30 Nov, 22d round 4 and its fix round).
 */

const operator = { ...authAs({ tenantID: null, operator: true }), secondFactor: "totp" as const };

async function setMessages(tenantId: string, value: boolean | null) {
  await config.setFlagOverride(
    {
      idempotencyKey: idem(),
      layer: "tenant",
      tenantId,
      key: "messages",
      value,
      reason: "messaging gate test",
    },
    { authData: operator },
  );
  resetGateCache();
}

const as = (authData: AuthData) => ({ authData });

/**
 * Lets the gate read `messages` once from the store for an academy no test asks about, as a
 * running instance has: the kill switch (clear) is the platform's, so it then holds for every
 * academy, while nothing is known for the academies under test.
 */
async function learnKillSwitch() {
  expect(await messagingOnForAcademy(newPublicId("tenant"))).toBe(true);
}

/** Stores (or removes) the global `messages` override, as an operator's kill switch would. */
async function setGlobalMessages(value: boolean | null) {
  await config.setFlagOverride(globalModuleOverride("messages", value), { authData: operator });
  resetGateCache();
}

/** The global `messages` override as stored now (config migration 3 stores it on), or null. */
async function globalMessages(): Promise<boolean | null> {
  const { overrides } = await config.listFlagOverrides({ layer: "global" }, { authData: operator });
  const v = overrides.find((o) => o.key === "messages")?.value;
  return typeof v === "boolean" ? v : null;
}

/** Every exposed endpoint, called with a well-formed request. */
function everyEndpoint(w: CareWorld): Record<string, (a: AuthData) => Promise<unknown>> {
  const k = () => idem();
  const thr = newPublicId("thread");
  const msg = newPublicId("message");
  return {
    messageInbox: (a) => messaging.messageInbox({}, as(a)),
    markDelivered: (a) => messaging.markDelivered({}, as(a)),
    messageThread: (a) => messaging.messageThread({ threadId: thr }, as(a)),
    messageContacts: (a) => messaging.messageContacts({}, as(a)),
    previewThread: (a) => messaging.previewThread({ userIds: [w.guardian.userID] }, as(a)),
    startThread: (a) =>
      messaging.startThread(
        { idempotencyKey: k(), subject: "Gate", userIds: [w.guardian.userID], body: "Hello" },
        as(a),
      ),
    startGroup: (a) =>
      messaging.startGroup(
        { idempotencyKey: k(), subject: "Gate", userIds: [w.guardian.userID], body: "Hello" },
        as(a),
      ),
    sendBroadcast: (a) =>
      messaging.sendBroadcast(
        { idempotencyKey: k(), subject: "Gate", teamId: w.u10.id, body: "Hello" },
        as(a),
      ),
    sendMessage: (a) =>
      messaging.sendMessage({ idempotencyKey: k(), threadId: thr, body: "Hello" }, as(a)),
    replyPrivately: (a) =>
      messaging.replyPrivately({ idempotencyKey: k(), threadId: thr, body: "Hello" }, as(a)),
    markThreadRead: (a) => messaging.markThreadRead({ threadId: thr }, as(a)),
    muteThread: (a) =>
      messaging.muteThread({ idempotencyKey: k(), threadId: thr, until: "2999-01-01" }, as(a)),
    hideMessage: (a) => messaging.hideMessage({ idempotencyKey: k(), messageId: msg }, as(a)),
    reportMessage: (a) =>
      messaging.reportMessage({ idempotencyKey: k(), messageId: msg, note: "Not right" }, as(a)),
    reactToMessage: (a) =>
      messaging.reactToMessage(
        { idempotencyKey: k(), messageId: msg, emoji: "👍", on: true },
        as(a),
      ),
    editMessage: (a) =>
      messaging.editMessage({ idempotencyKey: k(), messageId: msg, body: "Edited" }, as(a)),
    pinThread: (a) => messaging.pinThread({ idempotencyKey: k(), threadId: thr, on: true }, as(a)),
    archiveThread: (a) =>
      messaging.archiveThread({ idempotencyKey: k(), threadId: thr, on: true }, as(a)),
    searchMessages: (a) => messaging.searchMessages({ q: "hello" }, as(a)),
    // ACA-2889 follow-up: the reopening notice reads nothing while messaging is off.
    heldRepliesNotice: (a) => messaging.heldRepliesNotice(as(a)),
    // L3 (ACA-1839): the quick reactions and the crest reaction answer behind the same gate.
    messagingQuickReactions: (a) => messaging.messagingQuickReactions(as(a)),
    updateMessagingQuickReactions: (a) =>
      messaging.updateMessagingQuickReactions(
        { idempotencyKey: k(), reactions: ["👍", "❤️", "😂"] },
        as(a),
      ),
    messagingCrestReaction: (a) => messaging.messagingCrestReaction(as(a)),
  };
}

/** The service folder (encore.service.ts and src/), four levels above this __tests__ folder. */
const SERVICE_ROOT = join(__dirname, "../../../..");

/** Every source file of the service (the handlers can live in any of them). */
function sourceFiles(): string[] {
  const out: string[] = [];
  const walk = (dir: string) => {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      if (e.isDirectory()) {
        if (e.name !== "migrations" && e.name !== "node_modules") walk(join(dir, e.name));
      } else if (e.name.endsWith(".ts") && !e.name.endsWith(".test.ts"))
        out.push(join(dir, e.name));
    }
  };
  walk(SERVICE_ROOT);
  return out;
}

/** The exposed endpoints declared anywhere in the service's source (`expose: true`). */
function declaredEndpoints(): { name: string; file: string }[] {
  const out: { name: string; file: string }[] = [];
  const re = /export const (\w+) = api(?:\.\w+)?(?:<[^>]*>)?\(\s*\{[^}]*expose:\s*true/g;
  for (const file of sourceFiles())
    for (const m of readFileSync(file, "utf8").matchAll(re)) out.push({ name: m[1]!, file });
  return out.sort((x, y) => x.name.localeCompare(y.name));
}

const rows = async (tenantId: string) =>
  withTenant(await getOrm(), { tenantID: tenantId }, async (em) => ({
    threads: await em.count(ThreadRow, {}),
    messages: await em.count(MessageRow, {}),
  }));

describe("messaging gate: the module flag is off", () => {
  let w: CareWorld;
  let before: { threads: number; messages: number };

  beforeAll(async () => {
    w = await careWorld("msgoff");
    await setMessages(w.tenantId, false);
    before = await rows(w.tenantId);
  });

  afterAll(async () => {
    await setMessages(w.tenantId, null);
  });

  it("every exposed endpoint is in this test (a new one must be added here)", () => {
    const tested = Object.keys(everyEndpoint(w));
    // The stream can't be called like a request: it is checked by source order below.
    expect(
      declaredEndpoints()
        .map((e) => e.name)
        .filter((n) => n !== "stream"),
    ).toEqual([...tested].sort());
  });

  it("refuses every exposed endpoint with failed_precondition, for every role", async () => {
    const calls = everyEndpoint(w);
    for (const who of [w.owner, w.headCoach, w.guardian, w.dsl, w.teen]) {
      for (const [name, call] of Object.entries(calls)) {
        const c = await code(call(who));
        expect({ name, c }).toEqual({ name, c: "failed_precondition" });
      }
    }
  });

  it("the refusal names the reason in words a person can act on", async () => {
    await expect(
      messaging.startThread(
        { idempotencyKey: idem(), subject: "Gate", userIds: [w.guardian.userID], body: "Hi" },
        as(w.headCoach),
      ),
    ).rejects.toMatchObject({
      code: "failed_precondition",
      message: expect.stringMatching(/isn't switched on/),
    });
  });

  it("every exposed handler (the stream too) starts at the gate, before any other work", () => {
    const api = readFileSync(join(__dirname, "../actions/api.action.ts"), "utf8");
    expect(api).not.toMatch(/\btenantCaller\(/);
    const parts = api.split(/export const (\w+) = api/).slice(1);
    let checked = 0;
    for (let i = 0; i < parts.length; i += 2) {
      const name = parts[i]!;
      const h = parts[i + 1]!;
      if (!/expose:\s*true/.test(h.slice(0, 200))) continue;
      checked++;
      // pin and archive hand over to threadFlag, whose first statement is the gate (below).
      if (name === "pinThread" || name === "archiveThread") continue;
      const body = h.slice(h.indexOf("=>"));
      const first = body.search(/await |gatedCaller\(/);
      expect({ name, first: body.slice(first, first + 19) }).toEqual({
        name,
        first: "await gatedCaller()",
      });
    }
    expect(checked).toBe(19);
    const flag = api.slice(api.indexOf("function threadFlag("));
    const firstInFlag = flag.search(/await |gatedCaller\(/);
    expect(flag.slice(firstInFlag, firstInFlag + 19)).toBe("await gatedCaller()");
    // The reopening notice (ACA-2889 follow-up) lives in its own file and starts at the gate too.
    const held = readFileSync(join(__dirname, "../functions/held-replies.ts"), "utf8");
    const heldBody = held.slice(held.indexOf("export const heldRepliesNotice = api"));
    const heldFirst = heldBody.search(/await |gatedCaller\(/);
    expect(heldBody.slice(heldFirst, heldFirst + 19)).toBe("await gatedCaller()");
    const stream = readFileSync(join(__dirname, "../actions/stream.action.ts"), "utf8");
    expect(stream).not.toMatch(/\btenantCaller\(/);
    expect(stream.indexOf("await gatedCaller()")).toBeLessThan(stream.indexOf("hub.open("));
  });

  it("the stream's gate fails closed: no signed-in caller for the tenant is off", async () => {
    await expect(requireMessaging(w.tenantId)).rejects.toMatchObject({
      code: "failed_precondition",
    });
  });

  it("nothing was written while off", async () => {
    expect(await rows(w.tenantId)).toEqual(before);
  });

  it("caches one answer per tenant and user", () => {
    expect(gateKey(w.tenantId, w.owner.userID)).not.toBe(gateKey(w.tenantId, w.guardian.userID));
    expect(gateKey(w.tenantId, "academy")).not.toBe(gateKey(w.tenantId, w.owner.userID));
  });
});

describe("messaging gate: the module flag is on", () => {
  let w: CareWorld;

  beforeAll(async () => {
    w = await careWorld("msgon");
    // Development and test default `messages` on; an explicit override proves the switch itself.
    await setMessages(w.tenantId, true);
  });

  afterAll(async () => {
    await setMessages(w.tenantId, null);
  });

  it("startThread, sendMessage, messageInbox and search work as before", async () => {
    const t = await messaging.startThread(
      { idempotencyKey: idem(), subject: "Gate on", userIds: [w.guardian.userID], body: "Hello" },
      as(w.headCoach),
    );
    expect(t.subject).toBe("Gate on");
    const m = await messaging.sendMessage(
      { idempotencyKey: idem(), threadId: t.id, body: "Second" },
      as(w.headCoach),
    );
    expect(m.body).toBe("Second");
    const inbox = await messaging.messageInbox({}, as(w.guardian));
    expect(inbox.threads.some((x) => x.id === t.id)).toBe(true);
    expect((await rows(w.tenantId)).messages).toBeGreaterThanOrEqual(2);
  });

  it("a switch-off takes effect once the cached answer is dropped", async () => {
    await setMessages(w.tenantId, false);
    expect(await code(messaging.messageInbox({}, as(w.guardian)))).toBe("failed_precondition");
    await setMessages(w.tenantId, true);
    expect(await code(messaging.messageInbox({}, as(w.guardian)))).not.toBe("failed_precondition");
  });
});

/*
 * CTO ruling 30 Nov, 22d round 4 (ACA-2630) and its fix round: the gate answers through the shared
 * module gate. While config can't answer from its store, the academy's last-known answer holds;
 * with nothing known for the academy `messages` refuses (`whenUnknown: "closed"`, a child-contact
 * surface), whatever the catalogue default; and an instance that never read the global kill switch
 * refuses too. Only an unknown state closes: a last-known ON is followed. The last-known answer is
 * the academy's own: another academy never gets it.
 */
describe("messaging gate: the flag store is unreadable", () => {
  let w: CareWorld;
  let other: CareWorld;

  beforeAll(async () => {
    w = await careWorld("msgstore");
    other = await careWorld("msgstore2");
    resetGateCache();
  });

  afterAll(async () => {
    flagStoreUnreachableForTest(false);
    await setMessages(w.tenantId, null);
    await setMessages(other.tenantId, null);
  });

  it("nothing known for the academy: refused (closed), not the catalogue default", async () => {
    resetGateCache();
    await learnKillSwitch();
    flagStoreUnreachableForTest(true);
    try {
      for (const who of [w.owner, w.guardian])
        expect(await outcomeOf(messaging.messageInbox({}, as(who)))).toBe(
          MESSAGING_MODULE_OFF_CODE,
        );
      expect(await messagingOnForAcademy(w.tenantId)).toBe(false);
    } finally {
      flagStoreUnreachableForTest(false);
      resetGateCache();
    }
  });

  it("a thrown config call with nothing known is refused too", async () => {
    resetGateCache();
    await learnKillSwitch();
    const spy = vi.spyOn(config, "moduleFlag").mockRejectedValue(new Error("config is down"));
    try {
      expect(await messagingOnForAcademy(w.tenantId)).toBe(false);
      expect(await code(messaging.messageInbox({}, as(w.guardian)))).toBe("failed_precondition");
    } finally {
      spy.mockRestore();
      resetGateCache();
    }
  });

  it("an instance that never read the kill switch refuses while config is down", async () => {
    resetGateCache();
    flagStoreUnreachableForTest(true);
    try {
      expect(await messagingOnForAcademy(w.tenantId)).toBe(false);
      expect(await outcomeOf(messaging.messageInbox({}, as(w.owner)))).toBe(
        MESSAGING_MODULE_OFF_CODE,
      );
    } finally {
      flagStoreUnreachableForTest(false);
      resetGateCache();
    }
  });

  it("an outage after a store answer ON follows that last-known ON (intended: only unknown closes)", async () => {
    resetGateCache();
    // The store answers on (the development default) for the academy's own work.
    expect(await messagingOnForAcademy(w.tenantId)).toBe(true);
    flagStoreUnreachableForTest(true);
    try {
      expect(await messagingOnForAcademy(w.tenantId)).toBe(true);
      // A member whose answer was never cached: the academy's last-known ON.
      expect(await code(messaging.messageInbox({}, as(w.guardian)))).not.toBe(
        "failed_precondition",
      );
    } finally {
      flagStoreUnreachableForTest(false);
      resetGateCache();
    }
  });

  it("a stored OFF refuses with messaging_module_off and holds through an outage", async () => {
    await setMessages(w.tenantId, false);
    // The store answers OFF once (the owner's request): the gate remembers it for the academy.
    expect(await outcomeOf(messaging.messageInbox({}, as(w.owner)))).toBe(
      MESSAGING_MODULE_OFF_CODE,
    );
    flagStoreUnreachableForTest(true);
    try {
      // Members whose answer is not cached yet, and the academy's own work: still off.
      expect(await outcomeOf(messaging.messageInbox({}, as(w.guardian)))).toBe(
        MESSAGING_MODULE_OFF_CODE,
      );
      expect(await messagingOnForAcademy(w.tenantId)).toBe(false);
    } finally {
      flagStoreUnreachableForTest(false);
    }
  });

  it("a thrown config call after a stored OFF is off too (last-known)", async () => {
    await setMessages(w.tenantId, false);
    expect(await outcomeOf(messaging.messageInbox({}, as(w.owner)))).toBe(
      MESSAGING_MODULE_OFF_CODE,
    );
    const spy = vi.spyOn(config, "moduleFlag").mockRejectedValue(new Error("config is down"));
    try {
      expect(await messagingOnForAcademy(w.tenantId)).toBe(false);
      expect(await code(messaging.messageInbox({}, as(w.guardian)))).toBe("failed_precondition");
    } finally {
      spy.mockRestore();
    }
  });

  it("one academy's remembered answer is never another academy's", async () => {
    await setMessages(w.tenantId, false);
    expect(await outcomeOf(messaging.messageInbox({}, as(w.owner)))).toBe(
      MESSAGING_MODULE_OFF_CODE,
    );
    // The other academy's own store answer (on), remembered for it alone.
    expect(await messagingOnForAcademy(other.tenantId)).toBe(true);
    flagStoreUnreachableForTest(true);
    try {
      expect(await code(messaging.messageInbox({}, as(w.guardian)))).toBe("failed_precondition");
      expect(await code(messaging.messageInbox({}, as(other.guardian)))).not.toBe(
        "failed_precondition",
      );
      expect(await messagingOnForAcademy(other.tenantId)).toBe(true);
      // A third academy, nothing known for it: closed, never w's or other's answer.
      expect(await messagingOnForAcademy(newPublicId("tenant"))).toBe(false);
    } finally {
      flagStoreUnreachableForTest(false);
    }
  });

  it("readable again, the module answers as its default", async () => {
    await setMessages(w.tenantId, null);
    expect(await code(messaging.messageInbox({}, as(w.guardian)))).not.toBe("failed_precondition");
  });
});

/*
 * The global kill switch (CTO ruling 30 Nov, 22d round 4 fix): a global `messages` OFF refuses
 * every academy, one with its own ON included, and holds through an outage.
 */
describe("messaging gate: the global kill switch", () => {
  let w: CareWorld;
  let stored: boolean | null = null;

  beforeAll(async () => {
    w = await careWorld("msgkill");
    stored = await globalMessages();
    await setMessages(w.tenantId, true);
  });

  afterAll(async () => {
    flagStoreUnreachableForTest(false);
    await setGlobalMessages(stored);
    await setMessages(w.tenantId, null);
  });

  /*
   * config's moduleFlag answers `academyOff` since the ACA-2889 follow-up (a4b16c56f7): true only
   * for the academy's own stored OFF, never for the kill switch. This academy stores its own ON, so
   * the engaged kill switch must read `academyOff: false` (no automatic reply goes out under it),
   * and the same once the switch is released. The full shape is asserted, as config's own
   * module-flag-store.test.ts does; the three-field shape here predated that field.
   */
  it("config reports it with the flag", async () => {
    await setGlobalMessages(false);
    expect(await config.moduleFlag({ key: "messages" }, as(w.owner))).toEqual({
      on: true,
      source: "store",
      killSwitch: "engaged",
      academyOff: false,
    });
    await setGlobalMessages(stored);
    const released = await config.moduleFlag({ key: "messages" }, as(w.owner));
    expect(released.killSwitch).toBe("clear");
    expect(released.academyOff).toBe(false);
  });

  it("a stored global OFF refuses every academy, its own ON included", async () => {
    await setGlobalMessages(false);
    try {
      for (const who of [w.owner, w.guardian])
        expect(await outcomeOf(messaging.messageInbox({}, as(who)))).toBe(
          MESSAGING_MODULE_OFF_CODE,
        );
      expect(await messagingOnForAcademy(w.tenantId)).toBe(false);
      expect(await messagingOnForAcademy(newPublicId("tenant"))).toBe(false);
      // Through an outage: the kill switch last known engaged still refuses.
      flagStoreUnreachableForTest(true);
      try {
        expect(await outcomeOf(messaging.messageInbox({}, as(w.headCoach)))).toBe(
          MESSAGING_MODULE_OFF_CODE,
        );
      } finally {
        flagStoreUnreachableForTest(false);
      }
    } finally {
      await setGlobalMessages(stored);
    }
  });

  it("released, the academy's own ON answers again", async () => {
    await setGlobalMessages(stored);
    expect(await code(messaging.messageInbox({}, as(w.guardian)))).not.toBe("failed_precondition");
  });
});

describe("messaging gate: inbound WhatsApp", () => {
  let w: CareWorld;
  let threadId: string;

  const reply = (text: string) => ({
    version: 1 as const,
    dedupeKey: `whatsapp:${idem()}`,
    tenantId: w.tenantId,
    senderUserId: w.guardian.userID,
    text,
    occurredAt: new Date().toISOString(),
  });
  const bodies = async () =>
    withTenant(await getOrm(), { tenantID: w.tenantId }, async (em) =>
      (
        await em.find(MessageRow, { threadId: threadId as never }, { orderBy: { sentAt: "asc" } })
      ).map((m) => m.body),
    );
  /** The replies held for the academy and not replayed yet (ACA-2889). */
  const held = async () =>
    withTenant(await getOrm(), { tenantID: w.tenantId }, async (em) =>
      (await em.find(DeadLetterRow, { replayedAt: null })).map((m) => m.body),
    );

  beforeAll(async () => {
    w = await careWorld("msgwa");
    await setMessages(w.tenantId, true);
    threadId = (
      await messaging.startThread(
        { idempotencyKey: idem(), subject: "WA", userIds: [w.guardian.userID], body: "Hello" },
        as(w.headCoach),
      )
    ).id;
    fromPublicId("thread", threadId);
  });

  afterAll(async () => {
    await setMessages(w.tenantId, null);
  });

  it("with the module on, the reply is appended to the direct thread", async () => {
    await onWhatsappInbound(reply("Yes, see you there"));
    expect(await bodies()).toContain("Yes, see you there");
  });

  it("with the module off, the reply is held (not lost) and nothing reaches the thread", async () => {
    await setMessages(w.tenantId, false);
    const before = await bodies();
    await onWhatsappInbound(reply("Sent while off"));
    expect(await bodies()).toEqual(before);
    expect(await held()).toContain("Sent while off");
  });

  it("closed while config is down and nothing is known for the academy: held", async () => {
    await setMessages(w.tenantId, true);
    await learnKillSwitch();
    const before = await bodies();
    flagStoreUnreachableForTest(true);
    try {
      await onWhatsappInbound(reply("Sent while unknown"));
    } finally {
      flagStoreUnreachableForTest(false);
      resetGateCache();
    }
    expect(await bodies()).toEqual(before);
    expect(await held()).toContain("Sent while unknown");
  });

  it("an instance that never read the kill switch holds it during an outage", async () => {
    await setMessages(w.tenantId, true);
    const before = await bodies();
    const spy = vi.spyOn(config, "moduleFlag").mockRejectedValue(new Error("config is down"));
    try {
      await onWhatsappInbound(reply("Sent while cold"));
    } finally {
      spy.mockRestore();
      resetGateCache();
    }
    expect(await bodies()).toEqual(before);
    expect(await held()).toContain("Sent while cold");
  });

  it("open again, the next reply replays the held ones first, in received order", async () => {
    await setMessages(w.tenantId, true);
    await onWhatsappInbound(reply("Back on"));
    const all = await bodies();
    expect(all.slice(-4)).toEqual([
      "Sent while off",
      "Sent while unknown",
      "Sent while cold",
      "Back on",
    ]);
    expect(await held()).toEqual([]);
  });
});

/*
 * The owner's "all on now" (28 Nov 2026, FIG-88): `messages` is on in production by default and as
 * a global override (config migration 3), so an academy with no override of its own gets messaging.
 */
describe("messaging gate: production after the owner's all-on decision", () => {
  let w: CareWorld;

  beforeAll(async () => {
    w = await careWorld("msgallon");
    await setMessages(w.tenantId, null);
    flagEnvForTest("production");
    resetGateCache();
  });

  afterAll(() => {
    flagEnvForTest(null);
    resetGateCache();
  });

  it("opens for a member and for the academy's own work, with no academy override", async () => {
    expect(await code(messaging.messageInbox({}, as(w.guardian)))).not.toBe("failed_precondition");
    expect(await messagingOnForAcademy(w.tenantId)).toBe(true);
  });

  it("an academy override still switches it off", async () => {
    await setMessages(w.tenantId, false);
    expect(await code(messaging.messageInbox({}, as(w.guardian)))).toBe("failed_precondition");
    await setMessages(w.tenantId, null);
  });
});
