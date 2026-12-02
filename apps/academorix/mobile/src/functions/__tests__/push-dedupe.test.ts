import { describe, expect, it } from "vitest";

import {
  LEDGER_KEY,
  LEDGER_MAX,
  LEDGER_TTL_MS,
  type LedgerStore,
  createDeliveryLedger,
  deliveryIdOf,
  parseLedger,
  pruneLedger,
  reconcileTray,
  rememberDelivery,
} from "../push-dedupe.function";

const T0 = 1_800_000_000_000;

function memoryStore(initial?: string): LedgerStore & { value: string | null; writes: number } {
  const s = {
    value: initial ?? null,
    writes: 0,
    getItem: async (key: string) => (key === LEDGER_KEY ? s.value : null),
    setItem: async (key: string, value: string) => {
      if (key === LEDGER_KEY) {
        s.value = value;
        s.writes += 1;
      }
    },
  };
  return s;
}

describe("ACA-2252: the delivery id a push carries", () => {
  it("reads data.deliveryId, trimmed", () => {
    expect(deliveryIdOf({ deliveryId: " dlv_123 ", url: "/emergency" })).toBe("dlv_123");
    expect(deliveryIdOf({ deliveryId: "emergency:ten_1:usr_2:push" })).toBe(
      "emergency:ten_1:usr_2:push",
    );
  });

  it("is null for a push without one (local test pushes, older servers) or junk", () => {
    expect(deliveryIdOf({ url: "/notifications" })).toBeNull();
    expect(deliveryIdOf(null)).toBeNull();
    expect(deliveryIdOf("dlv_1")).toBeNull();
    expect(deliveryIdOf({ deliveryId: 42 })).toBeNull();
    expect(deliveryIdOf({ deliveryId: "   " })).toBeNull();
    expect(deliveryIdOf({ deliveryId: "a".repeat(257) })).toBeNull();
    expect(deliveryIdOf({ deliveryId: "bad\nid" })).toBeNull();
  });
});

describe("ACA-2252: deciding an arriving push", () => {
  it("shows the first arrival and drops the resend with the same delivery id", () => {
    const first = rememberDelivery([], { deliveryId: "d1", nid: "n1" }, T0);
    expect(first.repeat).toBe(false);
    const resend = rememberDelivery(first.list, { deliveryId: "d1", nid: "n2" }, T0 + 30_000);
    expect(resend.repeat).toBe(true);
  });

  it("asking again about the notification already shown is not a repeat", () => {
    const first = rememberDelivery([], { deliveryId: "d1", nid: "n1" }, T0);
    expect(rememberDelivery(first.list, { deliveryId: "d1", nid: "n1" }, T0).repeat).toBe(false);
  });

  it("different delivery ids are different alerts", () => {
    const first = rememberDelivery([], { deliveryId: "d1", nid: "n1" }, T0);
    expect(rememberDelivery(first.list, { deliveryId: "d2", nid: "n2" }, T0).repeat).toBe(false);
  });

  it("forgets after 48 hours", () => {
    const first = rememberDelivery([], { deliveryId: "d1", nid: "n1" }, T0);
    const later = rememberDelivery(first.list, { deliveryId: "d1", nid: "n2" }, T0 + LEDGER_TTL_MS);
    expect(later.repeat).toBe(false);
  });

  it("keeps only the newest 200 ids", () => {
    let list = rememberDelivery([], { deliveryId: "old", nid: "n0" }, T0).list;
    for (let i = 1; i <= LEDGER_MAX; i++)
      list = rememberDelivery(list, { deliveryId: `d${i}`, nid: `n${i}` }, T0 + i).list;
    expect(list).toHaveLength(LEDGER_MAX);
    expect(list.some((e) => e.id === "old")).toBe(false);
    expect(rememberDelivery(list, { deliveryId: "old", nid: "nX" }, T0 + 500).repeat).toBe(false);
    expect(rememberDelivery(list, { deliveryId: "d200", nid: "nX" }, T0 + 500).repeat).toBe(true);
  });

  it("prunes expired and far-future entries, oldest first", () => {
    const list = pruneLedger(
      [
        { id: "b", at: T0 - 10, nid: null },
        { id: "a", at: T0 - LEDGER_TTL_MS, nid: null },
        { id: "c", at: T0 + 3_600_000, nid: null },
        { id: "d", at: T0 - 20, nid: null },
      ],
      T0,
    );
    expect(list.map((e) => e.id)).toEqual(["d", "b"]);
  });
});

describe("ACA-2252: repeats that reached the tray while the app was in the background", () => {
  it("keeps the oldest of two with the same delivery id and dismisses the other", () => {
    const { dismiss, list } = reconcileTray(
      [],
      [
        { nid: "n2", date: T0 + 60_000, data: { deliveryId: "d1" } },
        { nid: "n1", date: T0, data: { deliveryId: "d1" } },
        { nid: "n3", date: T0, data: { deliveryId: "d2" } },
        { nid: "n4", date: T0, data: { url: "/notifications" } },
      ],
      T0 + 120_000,
    );
    expect(dismiss).toEqual(["n2"]);
    expect(list.find((e) => e.id === "d1")?.nid).toBe("n1");
  });

  it("dismisses a tray resend of an alert already shown while the app was open", () => {
    const shown = rememberDelivery([], { deliveryId: "d1", nid: "n1" }, T0).list;
    const { dismiss } = reconcileTray(
      shown,
      [{ nid: "n2", date: T0 + 30_000, data: { deliveryId: "d1" } }],
      T0 + 60_000,
    );
    expect(dismiss).toEqual(["n2"]);
  });

  it("leaves the notification being decided to the arrival check", () => {
    const { dismiss, list } = reconcileTray(
      [],
      [{ nid: "n1", date: T0, data: { deliveryId: "d1" } }],
      T0,
      "n1",
    );
    expect(dismiss).toEqual([]);
    expect(list).toEqual([]);
  });
});

describe("ACA-2252: the stored ledger", () => {
  it("reads malformed storage as empty", () => {
    expect(parseLedger(null)).toEqual([]);
    expect(parseLedger("not json")).toEqual([]);
    expect(parseLedger('{"id":"d1"}')).toEqual([]);
    expect(parseLedger('[{"id":"d1","at":"x"},{"id":"d2","at":5,"nid":"n2"},7]')).toEqual([
      { id: "d2", at: 5, nid: "n2" },
    ]);
  });

  it("drops the resend across a restart (the ledger is persisted)", async () => {
    const store = memoryStore();
    const a = createDeliveryLedger(store);
    expect((await a.arrive({ data: { deliveryId: "d1" }, nid: "n1" }, [], T0)).repeat).toBe(false);
    const b = createDeliveryLedger(store);
    const again = await b.arrive({ data: { deliveryId: "d1" }, nid: "n2" }, [], T0 + 1_000);
    expect(again.repeat).toBe(true);
  });

  it("decides two pushes arriving together one at a time", async () => {
    const ledger = createDeliveryLedger(memoryStore());
    const [x, y] = await Promise.all([
      ledger.arrive({ data: { deliveryId: "d1" }, nid: "n1" }, [], T0),
      ledger.arrive({ data: { deliveryId: "d1" }, nid: "n2" }, [], T0),
    ]);
    expect([x.repeat, y.repeat]).toEqual([false, true]);
  });

  it("treats a resend as a repeat when the original is still unswept in the tray", async () => {
    const ledger = createDeliveryLedger(memoryStore());
    const result = await ledger.arrive(
      { data: { deliveryId: "d1" }, nid: "n2" },
      [{ nid: "n1", date: T0, data: { deliveryId: "d1" } }],
      T0 + 30_000,
    );
    expect(result).toEqual({ repeat: true, dismiss: [] });
  });

  it("never hides a push without a delivery id", async () => {
    const store = memoryStore();
    const ledger = createDeliveryLedger(store);
    expect((await ledger.arrive({ data: { url: "/x" }, nid: "n1" }, [], T0)).repeat).toBe(false);
    expect((await ledger.arrive({ data: { url: "/x" }, nid: "n2" }, [], T0)).repeat).toBe(false);
    expect(store.writes).toBe(0);
  });

  it("fails open when the store breaks: the alert is shown", async () => {
    const ledger = createDeliveryLedger({
      getItem: () => Promise.reject(new Error("disk")),
      setItem: () => Promise.reject(new Error("disk")),
    });
    expect((await ledger.arrive({ data: { deliveryId: "d1" }, nid: "n1" }, [], T0)).repeat).toBe(
      false,
    );
    // The in-memory ledger still drops the resend while the app runs.
    expect((await ledger.arrive({ data: { deliveryId: "d1" }, nid: "n2" }, [], T0)).repeat).toBe(
      true,
    );
  });

  it("sweep returns the tray repeats and stores what it adopted", async () => {
    const store = memoryStore();
    const ledger = createDeliveryLedger(store);
    const dismiss = await ledger.sweep(
      [
        { nid: "n1", date: T0, data: { deliveryId: "d1" } },
        { nid: "n2", date: T0 + 1, data: { deliveryId: "d1" } },
      ],
      T0 + 10,
    );
    expect(dismiss).toEqual(["n2"]);
    expect(parseLedger(store.value)).toEqual([{ id: "d1", at: T0 + 10, nid: "n1" }]);
  });
});
