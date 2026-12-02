/**
 * The rules of inbound-replay.ts (ACA-2889: inbound replies are never lost; rule 6, the automatic
 * reply, is the CTO's follow-up of 30 Nov), in plain Vitest: no Encore runtime, no database. A fake
 * academy store stands in for the dead-letter table and the thread; each test names the rule it
 * holds, so reverting a rule fails at least one test. The Encore suite inbound-dead-letter.test.ts
 * holds the same rules against Postgres (RLS, the unique provider id, the guard trigger) and the
 * real gate (stored OFF, kill switch, unknown state).
 */
import { describe, expect, it } from "vitest";

import {
  AUTO_REPLY_WINDOW_MS,
  autoReplies,
  autoReplyKey,
  inboundGate,
  receiveInbound,
  replayHeld,
  replayOrder,
  sweepAcademy,
  type ClosedBy,
  type HeldReply,
  type InboundPort,
  type InboundReply,
  type InboundStore,
} from "../functions/inbound-replay";

interface Row extends HeldReply {
  body: string | null;
  replayedAt: Date | null;
  /** Rule 6: when the sender's automatic reply was decided with this hold. */
  autoRepliedAt: Date | null;
}

/** One academy's fake store: held rows, the thread's message bodies, and the audit counts. */
class Academy {
  rows: Row[] = [];
  thread: string[] = [];
  /** Senders with no direct thread (a reply from them goes nowhere). */
  homeless = new Set<string>();
  /** Thread ids that no longer take replies. */
  gone = new Set<string>();
  /** The sender's latest direct thread now. */
  current: string;
  open = true;
  /** Why the gate is closed while `open` is false (an outage unless a test says otherwise). */
  closedBy: ClosedBy = "outage";
  /** The academy's clock (rule 6's window). */
  clock = new Date(Date.UTC(2026, 10, 30, 12, 0, 0));
  gateAsked = 0;
  rounds: { count: number; waiting: number }[] = [];
  transactions = 0;
  private next = 0;

  constructor(readonly name: string) {
    this.current = `${name}-thread`;
  }

  store(): InboundStore<string, string> {
    return {
      resolve: async (reply, pinned) => {
        if (this.homeless.has(reply.senderUserId) || reply.text.trim() === "") return null;
        if (pinned && !this.gone.has(pinned)) return pinned;
        return this.gone.has(this.current) ? null : this.current;
      },
      hold: async (reply, target, autoReplyAt) => {
        if (this.rows.some((r) => r.providerMessageId === reply.providerMessageId)) return false;
        this.rows.push({
          ...reply,
          id: `${this.name}-held-${String(this.next++).padStart(3, "0")}`,
          threadId: target,
          heldAt: new Date(1_000 + this.next),
          body: reply.text,
          replayedAt: null,
          autoRepliedAt: autoReplyAt,
        });
        return true;
      },
      autoRepliedSince: async (sender, since) =>
        this.rows.some(
          (r) =>
            r.senderUserId === sender &&
            r.autoRepliedAt !== null &&
            r.autoRepliedAt.getTime() > since.getTime(),
        ),
      seen: async (id) => this.rows.some((r) => r.providerMessageId === id),
      pending: async () => this.rows.filter((r) => r.replayedAt === null).reverse(),
      append: async (reply, target, heldId) => {
        this.thread.push(reply.text);
        return `${target}:${heldId ?? "live"}:${reply.text}`;
      },
      remember: async (reply, target) => {
        this.rows.push({
          ...reply,
          id: `${this.name}-live-${String(this.next++).padStart(3, "0")}`,
          threadId: target,
          heldAt: new Date(1_000 + this.next),
          body: null,
          replayedAt: new Date(),
          autoRepliedAt: null,
        });
      },
      markReplayed: async (id) => {
        const row = this.rows.find((r) => r.id === id);
        if (row) Object.assign(row, { replayedAt: new Date(), body: null });
      },
      noteReplayed: async (count, waiting) => {
        this.rounds.push({ count, waiting });
      },
    };
  }

  port(): InboundPort<string, string> {
    return {
      gate: async () => {
        this.gateAsked++;
        return this.open ? { open: true } : { open: false, closedBy: this.closedBy };
      },
      now: () => this.clock,
      transaction: async (work) => {
        this.transactions++;
        return work(this.store());
      },
    };
  }

  held() {
    return this.rows.filter((r) => r.replayedAt === null).map((r) => r.text);
  }
}

let seq = 0;
const reply = (text: string, at = 0, sender = "usr_guardian"): InboundReply => ({
  providerMessageId: `whatsapp:${text}:${seq++}`,
  senderUserId: sender,
  text,
  receivedAt: new Date(Date.UTC(2026, 10, 30, 9, 0, at)),
});

describe("rule 1: a reply received while the gate is closed is held, not lost", () => {
  it("closed: held with its body and thread, never appended, nobody notified", async () => {
    const a = new Academy("a");
    a.open = false;
    const r = await receiveInbound(a.port(), reply("Can he come late?"));
    expect(r).toEqual({
      open: false,
      live: "held",
      replayed: 0,
      placed: [],
      waiting: 0,
      autoReply: null,
    });
    expect(a.thread).toEqual([]);
    expect(a.held()).toEqual(["Can he come late?"]);
    expect(a.rows[0]).toMatchObject({ body: "Can he come late?", threadId: "a-thread" });
  });

  it("closed: a reply the live path would drop (no direct thread) is dropped, not held", async () => {
    const a = new Academy("a");
    a.open = false;
    a.homeless.add("usr_stranger");
    const r = await receiveInbound(a.port(), reply("Hi", 0, "usr_stranger"));
    expect(r.live).toBe("dropped");
    expect(a.rows).toEqual([]);
  });

  it("open: the reply is appended live, nothing held (its provider id remembered, no body)", async () => {
    const a = new Academy("a");
    const r = await receiveInbound(a.port(), reply("See you there"));
    expect(r).toMatchObject({ open: true, live: "appended", replayed: 0 });
    expect(a.thread).toEqual(["See you there"]);
    expect(a.held()).toEqual([]);
    expect(a.rows.map((x) => x.body)).toEqual([null]);
  });
});

describe("rule 2: idempotent, keyed by the provider message id", () => {
  it("a redelivery while closed is not held twice", async () => {
    const a = new Academy("a");
    a.open = false;
    const r = reply("Once");
    await receiveInbound(a.port(), r);
    expect((await receiveInbound(a.port(), r)).live).toBe("duplicate");
    expect(a.rows).toHaveLength(1);
  });

  it("a redelivery after the replay is not appended again", async () => {
    const a = new Academy("a");
    a.open = false;
    const r = reply("Once only");
    await receiveInbound(a.port(), r);
    a.open = true;
    expect((await receiveInbound(a.port(), r)).live).toBe("duplicate");
    expect((await receiveInbound(a.port(), r)).live).toBe("duplicate");
    expect(a.thread).toEqual(["Once only"]);
  });

  it("a live reply redelivered after the gate closed is not held (and so never replayed twice)", async () => {
    const a = new Academy("a");
    const r = reply("Appended live");
    await receiveInbound(a.port(), r);
    a.open = false;
    expect((await receiveInbound(a.port(), r)).live).toBe("duplicate");
    a.open = true;
    await replayHeld(a.store());
    expect(a.thread).toEqual(["Appended live"]);
  });

  it("closed: a reply the redelivery cache already handled is not held", async () => {
    const a = new Academy("a");
    a.open = false;
    expect((await receiveInbound(a.port(), reply("Cached"), true)).live).toBe("duplicate");
    expect(a.rows).toEqual([]);
  });

  it("the live path skips a reply the redelivery cache already handled, but still replays", async () => {
    const a = new Academy("a");
    a.open = false;
    await receiveInbound(a.port(), reply("Held"));
    a.open = true;
    const r = await receiveInbound(a.port(), reply("Cached"), true);
    expect(r).toMatchObject({ live: "duplicate", replayed: 1 });
    expect(a.thread).toEqual(["Held"]);
  });
});

describe("rule 3: replay on reopen happens once, in received order", () => {
  it("replays every held reply in received order, whatever order they arrived in", async () => {
    const a = new Academy("a");
    a.open = false;
    await receiveInbound(a.port(), reply("third", 30));
    await receiveInbound(a.port(), reply("first", 10));
    await receiveInbound(a.port(), reply("second", 20));
    a.open = true;
    const r = await sweepAcademy(a.port(), async () => a.held().length);
    expect(r?.placed.map((p) => p.split(":").pop())).toEqual(["first", "second", "third"]);
    expect(a.thread).toEqual(["first", "second", "third"]);
    expect(a.held()).toEqual([]);
  });

  it("each replayed reply takes its held id and its body is cleared", async () => {
    const a = new Academy("a");
    a.open = false;
    await receiveInbound(a.port(), reply("Evidence"));
    a.open = true;
    const r = await replayHeld(a.store());
    expect(r.placed).toEqual([`a-thread:${a.rows[0]?.id}:Evidence`]);
    expect(a.rows[0]).toMatchObject({ body: null });
    expect(a.rows[0]?.replayedAt).toBeInstanceOf(Date);
  });

  it("a second replay places nothing (exactly once)", async () => {
    const a = new Academy("a");
    a.open = false;
    await receiveInbound(a.port(), reply("One"));
    await receiveInbound(a.port(), reply("Two", 5));
    a.open = true;
    await replayHeld(a.store());
    const again = await replayHeld(a.store());
    expect(again).toEqual({ placed: [], waiting: 0 });
    expect(a.thread).toEqual(["One", "Two"]);
    expect(a.rounds).toEqual([{ count: 2, waiting: 0 }]);
  });

  it("ties on the received time fall to the held time, then the id", () => {
    const at = new Date(0);
    const row = (id: string, held: number): HeldReply => ({
      ...reply(id),
      id,
      receivedAt: at,
      threadId: null,
      heldAt: new Date(held),
    });
    expect(replayOrder([row("c", 2), row("b", 1), row("a", 2)]).map((r) => r.id)).toEqual([
      "b",
      "a",
      "c",
    ]);
  });
});

describe("rule 4: open again, the held replies go before the live one", () => {
  it("the next inbound reply replays the held ones first, then appends itself", async () => {
    const a = new Academy("a");
    a.open = false;
    await receiveInbound(a.port(), reply("while closed 1", 1));
    await receiveInbound(a.port(), reply("while closed 2", 2));
    a.open = true;
    const r = await receiveInbound(a.port(), reply("after reopen", 3));
    expect(r).toMatchObject({ open: true, live: "appended", replayed: 2, waiting: 0 });
    expect(a.thread).toEqual(["while closed 1", "while closed 2", "after reopen"]);
    expect(a.transactions).toBe(3);
  });

  it("the sweep leaves held replies alone while the gate stays closed", async () => {
    const a = new Academy("a");
    a.open = false;
    await receiveInbound(a.port(), reply("still closed"));
    expect(await sweepAcademy(a.port(), async () => a.held().length)).toBeNull();
    expect(a.thread).toEqual([]);
    expect(a.held()).toEqual(["still closed"]);
  });

  it("the sweep asks nothing of the gate when nothing is held", async () => {
    const a = new Academy("a");
    const r = await sweepAcademy(a.port(), async () => 0);
    expect(r).toEqual({ placed: [], waiting: 0 });
    expect(a.gateAsked).toBe(0);
  });
});

describe("rule 5: a held reply with nowhere to go stays held and blocks nothing", () => {
  it("its thread gone and the sender has no other: kept, the next ones still replayed", async () => {
    const a = new Academy("a");
    a.open = false;
    await receiveInbound(a.port(), reply("orphan", 1, "usr_leaver"));
    await receiveInbound(a.port(), reply("fine", 2));
    a.homeless.add("usr_leaver");
    a.open = true;
    const r = await replayHeld(a.store());
    expect(r.waiting).toBe(1);
    expect(a.thread).toEqual(["fine"]);
    expect(a.held()).toEqual(["orphan"]);
    expect(a.rounds).toEqual([{ count: 1, waiting: 1 }]);
  });

  it("its pinned thread still open: it goes there, not to a newer thread", async () => {
    const a = new Academy("a");
    a.open = false;
    await receiveInbound(a.port(), reply("answer to the old thread"));
    a.current = "a-newer-thread";
    a.open = true;
    const r = await replayHeld(a.store());
    expect(r.placed).toEqual([`a-thread:${a.rows[0]?.id}:answer to the old thread`]);
  });

  it("its pinned thread gone: it goes to the sender's thread now", async () => {
    const a = new Academy("a");
    a.open = false;
    await receiveInbound(a.port(), reply("moved"));
    expect(a.rows[0]?.threadId).toBe("a-thread");
    a.gone.add("a-thread");
    a.current = "a-thread-2";
    a.open = true;
    const r = await replayHeld(a.store());
    expect(r.placed).toEqual([`a-thread-2:${a.rows[0]?.id}:moved`]);
  });
});

describe("tenant isolation: one academy's held replies never reach another", () => {
  it("replaying academy A leaves academy B's held replies held, and B's thread empty", async () => {
    const a = new Academy("a");
    const b = new Academy("b");
    a.open = false;
    b.open = false;
    await receiveInbound(a.port(), reply("for A"));
    await receiveInbound(b.port(), reply("for B"));
    a.open = true;
    await sweepAcademy(a.port(), async () => a.held().length);
    expect(a.thread).toEqual(["for A"]);
    expect(b.thread).toEqual([]);
    expect(b.held()).toEqual(["for B"]);
  });
});

describe("rule 6: one automatic reply, only for the academy's own stored OFF", () => {
  const H = 60 * 60 * 1000;
  const later = (a: Academy, ms: number) => {
    a.clock = new Date(a.clock.getTime() + ms);
  };

  it("the academy's own OFF: the held reply is answered once, keyed by sender and window", async () => {
    const a = new Academy("a");
    a.open = false;
    a.closedBy = "academy_off";
    const r = await receiveInbound(a.port(), reply("Is training on?"));
    expect(r.live).toBe("held");
    expect(r.autoReply).toEqual({
      senderUserId: "usr_guardian",
      at: a.clock,
      idempotencyKey: `auto-reply:usr_guardian:${a.clock.getTime()}`,
    });
    // The ledger is the held row: decided with the hold, in the same transaction.
    expect(a.rows[0]?.autoRepliedAt).toEqual(a.clock);
    expect(a.transactions).toBe(1);
  });

  for (const closedBy of ["kill_switch", "unknown", "outage", "off"] as const)
    it(`closed by ${closedBy}: held, never answered`, async () => {
      const a = new Academy("a");
      a.open = false;
      a.closedBy = closedBy;
      const r = await receiveInbound(a.port(), reply("Is training on?"));
      expect(r).toMatchObject({ live: "held", autoReply: null });
      expect(a.rows[0]?.autoRepliedAt).toBeNull();
    });

  it("open: a live reply is never answered automatically", async () => {
    const a = new Academy("a");
    const r = await receiveInbound(a.port(), reply("See you"));
    expect(r).toMatchObject({ live: "appended", autoReply: null });
  });

  it("at most once per sender per 24 hours (rolling): the next one after the window", async () => {
    const a = new Academy("a");
    a.open = false;
    a.closedBy = "academy_off";
    const first = await receiveInbound(a.port(), reply("one"));
    expect(first.autoReply).not.toBeNull();
    later(a, 2 * H);
    expect((await receiveInbound(a.port(), reply("two"))).autoReply).toBeNull();
    later(a, 22 * H - 1);
    // 1 ms short of 24 hours after the first: still inside the window.
    expect((await receiveInbound(a.port(), reply("three"))).autoReply).toBeNull();
    later(a, 1);
    const fourth = await receiveInbound(a.port(), reply("four"));
    expect(fourth.autoReply?.at).toEqual(a.clock);
    expect(fourth.autoReply?.idempotencyKey).not.toBe(first.autoReply?.idempotencyKey);
    expect(a.rows.filter((x) => x.autoRepliedAt !== null)).toHaveLength(2);
  });

  it("per sender: another family member in the same window gets their own", async () => {
    const a = new Academy("a");
    a.open = false;
    a.closedBy = "academy_off";
    expect((await receiveInbound(a.port(), reply("one", 0, "usr_mum"))).autoReply).not.toBeNull();
    const dad = await receiveInbound(a.port(), reply("two", 1, "usr_dad"));
    expect(dad.autoReply?.senderUserId).toBe("usr_dad");
    expect((await receiveInbound(a.port(), reply("three", 2, "usr_mum"))).autoReply).toBeNull();
  });

  it("a redelivery of the answered reply is not answered again (it is not held twice)", async () => {
    const a = new Academy("a");
    a.open = false;
    a.closedBy = "academy_off";
    const once = reply("Is training on?");
    expect((await receiveInbound(a.port(), once)).autoReply).not.toBeNull();
    later(a, 25 * H);
    const again = await receiveInbound(a.port(), once);
    expect(again).toMatchObject({ live: "duplicate", autoReply: null });
  });

  it("a reply the cache already handled, or with no thread to go to, gets none", async () => {
    const a = new Academy("a");
    a.open = false;
    a.closedBy = "academy_off";
    expect((await receiveInbound(a.port(), reply("x"), true)).autoReply).toBeNull();
    a.homeless.add("usr_stranger");
    expect((await receiveInbound(a.port(), reply("Hi", 0, "usr_stranger"))).autoReply).toBeNull();
    expect(a.rows).toEqual([]);
  });

  it("an earlier window under another reason does not count: only automatic replies sent do", async () => {
    const a = new Academy("a");
    a.open = false;
    a.closedBy = "outage";
    await receiveInbound(a.port(), reply("during the outage"));
    a.closedBy = "academy_off";
    expect((await receiveInbound(a.port(), reply("after"))).autoReply).not.toBeNull();
  });

  it("tenant isolation: academy A's automatic reply never spends academy B's window", async () => {
    const a = new Academy("a");
    const b = new Academy("b");
    for (const x of [a, b]) {
      x.open = false;
      x.closedBy = "academy_off";
    }
    expect((await receiveInbound(a.port(), reply("to A"))).autoReply).not.toBeNull();
    expect((await receiveInbound(b.port(), reply("to B"))).autoReply).not.toBeNull();
    expect(b.rows.filter((x) => x.autoRepliedAt !== null)).toHaveLength(1);
  });

  it("the window constant is exactly 24 hours and the key names only ids and a time", () => {
    expect(AUTO_REPLY_WINDOW_MS).toBe(24 * H);
    expect(autoReplyKey("usr_1", new Date(5))).toBe("auto-reply:usr_1:5");
  });
});

describe("rule 6: the shared gate's reason, as the inbound path reads it", () => {
  it("only the store's academy_off answers automatically", () => {
    expect(inboundGate({ on: false, reason: "academy_off" })).toEqual({
      open: false,
      closedBy: "academy_off",
    });
    expect(autoReplies(inboundGate({ on: false, reason: "academy_off" }))).toBe(true);
  });

  it("the kill switch, an unknown state, an outage and a default OFF never do", () => {
    const cases = [
      [{ on: false, reason: "kill_switch" }, "kill_switch"],
      [{ on: false, reason: "when_unknown_closed" }, "unknown"],
      [{ on: false, reason: "last_known" }, "outage"],
      [{ on: false, reason: "catalogue_default" }, "outage"],
      [{ on: false, reason: "store" }, "off"],
    ] as const;
    for (const [verdict, closedBy] of cases) {
      expect({ verdict, gate: inboundGate(verdict) }).toEqual({
        verdict,
        gate: { open: false, closedBy },
      });
      expect({ verdict, replies: autoReplies(inboundGate(verdict)) }).toEqual({
        verdict,
        replies: false,
      });
    }
  });

  it("an open gate is open whatever the reason (a last-known ON in an outage too)", () => {
    for (const reason of ["store", "last_known", "catalogue_default", "core"] as const)
      expect(inboundGate({ on: true, reason })).toEqual({ open: true });
    expect(autoReplies({ open: true })).toBe(false);
  });
});
