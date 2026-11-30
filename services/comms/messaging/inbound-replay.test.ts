/**
 * The rules of inbound-replay.ts (ACA-2889: inbound replies are never lost), in plain Vitest: no
 * Encore runtime, no database. A fake academy store stands in for the dead-letter table and the
 * thread; each test names the rule it holds, so reverting a rule fails at least one test. The
 * Encore suite inbound-dead-letter.test.ts holds the same rules against Postgres (RLS, the unique
 * provider id, the guard trigger) and the real gate (stored OFF, kill switch, unknown state).
 */
import { describe, expect, it } from "vitest";

import {
  receiveInbound,
  replayHeld,
  replayOrder,
  sweepAcademy,
  type HeldReply,
  type InboundPort,
  type InboundReply,
  type InboundStore,
} from "./inbound-replay";

interface Row extends HeldReply {
  body: string | null;
  replayedAt: Date | null;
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
      hold: async (reply, target) => {
        if (this.rows.some((r) => r.providerMessageId === reply.providerMessageId)) return false;
        this.rows.push({
          ...reply,
          id: `${this.name}-held-${String(this.next++).padStart(3, "0")}`,
          threadId: target,
          heldAt: new Date(1_000 + this.next),
          body: reply.text,
          replayedAt: null,
        });
        return true;
      },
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
      isOpen: async () => this.open,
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
    expect(r).toEqual({ open: false, live: "held", replayed: 0, placed: [], waiting: 0 });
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
    let asked = 0;
    const port = a.port();
    const isOpen = async () => {
      asked++;
      return true;
    };
    const r = await sweepAcademy({ ...port, isOpen }, async () => 0);
    expect(r).toEqual({ placed: [], waiting: 0 });
    expect(asked).toBe(0);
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
