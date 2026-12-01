import assert from "node:assert/strict";
import { test } from "node:test";

import { importDeviceKey, type VaultStorage } from "@academorix/oversight-api/device-vault";

import {
  createOutboxEngine,
  type EngineDeps,
  type EngineEvent,
} from "../outbox-engine.function.ts";
import { META, type OutboxStore } from "../outbox-store.function.ts";
import {
  openInspectorVault,
  rekeyInspectorVault,
  vaultStore,
  type SeqLocks,
} from "../outbox-vault.function.ts";
import type { OutboxDraft, OutboxItem, OutboxPayload } from "../outbox.function.ts";

/*
 * The engine driven over the ONE outbox the app keeps: the encrypted device vault (`outbox-vault.ts`), on a storage
 * of the test's own, under each official's own key (WebCrypto, as in the browser). A clock and timers of the test's
 * own, and a fake server that answers each send as the test says. No network, no browser.
 */

/** A phone: one storage (localStorage's shape) that every page and every official on it shares. */
interface Device {
  storage: VaultStorage & { map: Map<string, string> };
  /** Storage refuses every write while this is set (a full or blocked store). */
  full: boolean;
  /** A page of the app signed in as `official`: the vault opened under their key, the engine's store over it. */
  page(
    official?: string,
    options?: { now?: () => Date; onNotKept?: () => void; locks?: SeqLocks },
  ): Promise<OutboxStore>;
  /** Everything storage holds, as text: what someone with the phone's browser profile could read. */
  raw(): string;
}

const keyOf = (official: string) => {
  const bytes = new Uint8Array(32).map(
    (_, i) => (official.charCodeAt(i % official.length) * 7 + i) & 255,
  );
  const key = btoa(String.fromCharCode(...bytes))
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replace(/=+$/, "");
  return importDeviceKey({
    keyId: `dk_${official}`,
    key,
    officialId: official,
    issuedAt: "2026-11-27T08:00:00Z",
    expiresAt: "2026-11-27T20:00:00Z",
  });
};

function newDevice(): Device {
  const map = new Map<string, string>();
  const device: Device = {
    full: false,
    storage: {
      map,
      getItem: (k) => map.get(k) ?? null,
      setItem: (k, v) => {
        if (device.full) throw new Error("QuotaExceededError");
        map.set(k, v);
      },
      removeItem: (k) => void map.delete(k),
    },
    async page(official = "o1", options = {}) {
      const vault = openInspectorVault(
        device.storage,
        await keyOf(official),
        options.now ? { now: options.now } : {},
      );
      return vaultStore(vault, {
        ...(options.onNotKept ? { onNotKept: options.onNotKept } : {}),
        ...(options.locks ? { locks: options.locks } : {}),
      });
    },
    raw: () => [...map.values()].join("\n"),
  };
  return device;
}

const subject = { academyId: "a1", academyName: { en: "Elite" } as never };

interface Harness {
  engine: ReturnType<typeof createOutboxEngine>;
  store: OutboxStore;
  sent: { key: string; kind: string }[];
  events: EngineEvent[];
  clock: { now: number };
  net: { online: boolean };
  timers: { at: number; fn: () => void }[];
  /** Answers by item kind; a function throws or returns. */
  answers: ((item: OutboxItem) => unknown)[];
  probes: { ok: boolean; calls: number };
  advance(ms: number): Promise<void>;
}

async function harness(over: Partial<EngineDeps> = {}, existing?: OutboxStore): Promise<Harness> {
  const store = existing ?? (await newDevice().page());
  const clock = { now: 1_000_000 };
  const net = { online: true };
  const sent: Harness["sent"] = [];
  const events: EngineEvent[] = [];
  const timers: Harness["timers"] = [];
  const answers: Harness["answers"] = [];
  const probes = { ok: true, calls: 0 };
  const engine = createOutboxEngine({
    store,
    ownerId: "o1",
    now: () => clock.now,
    rng: () => 0,
    browserOnline: () => net.online,
    setTimer: (fn, ms) => {
      const t = { at: clock.now + ms, fn };
      timers.push(t);
      return () => {
        const at = timers.indexOf(t);
        if (at >= 0) timers.splice(at, 1);
      };
    },
    onEvent: (e) => events.push(e),
    probe: async () => {
      probes.calls += 1;
      if (!probes.ok) throw new TypeError("Failed to fetch");
    },
    send: async (item) => {
      const answer = answers.shift();
      if (answer) {
        const out = answer(item);
        if (out instanceof Error) throw out;
      }
      sent.push({ key: item.key, kind: item.kind });
    },
    ...over,
  });
  await engine.init();
  const h: Harness = {
    engine,
    store,
    sent,
    events,
    clock,
    net,
    timers,
    answers,
    probes,
    async advance(ms) {
      clock.now += ms;
      for (const t of [...timers].filter((x) => x.at <= clock.now)) {
        timers.splice(timers.indexOf(t), 1);
        t.fn();
      }
      await engine.idle();
      await new Promise((r) => setImmediate(r));
    },
  };
  return h;
}

let n = 0;
const draft = (payload: OutboxPayload, more: Partial<OutboxDraft> = {}): OutboxDraft => {
  n += 1;
  return {
    id: `d${n}`,
    ownerId: "o1",
    inspectionId: "v1",
    key: `key-${n}`,
    subject,
    payload,
    ...more,
  };
};
const answerOf = (itemId = "x"): OutboxPayload => ({ kind: "answer", itemId, answer: "met" });
const apiError = (code: string, reason?: string, extra: object = {}) =>
  Object.assign(new Error(code), { code, reason, ...extra });
const network = () => Object.assign(new TypeError("Failed to fetch"));

test("what is queued goes in order, each with its own key", async () => {
  const h = await harness();
  const [a, b, c] = [
    draft({ kind: "start" }),
    draft(answerOf("a")),
    draft({ kind: "close", signature: "signed" }),
  ];
  await h.engine.enqueue({ drafts: [a, b, c] });
  await h.engine.idle();
  assert.deepEqual(
    h.sent.map((s) => s.kind),
    ["start", "answer", "close"],
  );
  assert.deepEqual(
    h.sent.map((s) => s.key),
    [a.key, b.key, c.key],
  );
  assert.equal(h.engine.getSnapshot().counts.sent, 3);
  assert.equal(h.engine.getSnapshot().counts.unsent, 0);
});

test("with no network nothing is tried, and what was made is kept until it is back", async () => {
  const h = await harness();
  h.net.online = false;
  h.engine.browserChanged();
  await h.engine.enqueue({ drafts: [draft(answerOf("a"))] });
  await h.engine.idle();
  assert.equal(h.sent.length, 0);
  assert.equal(h.engine.getSnapshot().online, false);
  assert.equal(h.engine.getSnapshot().counts.unsent, 1);
  h.net.online = true;
  h.engine.browserChanged();
  await h.engine.idle();
  assert.equal(h.sent.length, 1);
});

test("a send with no answer proves the browser wrong: offline, the try is not spent, a probe brings it back", async () => {
  const h = await harness();
  h.answers.push(() => network());
  h.probes.ok = false;
  await h.engine.enqueue({ drafts: [draft(answerOf("a"))] });
  await h.engine.idle();
  const snap = h.engine.getSnapshot();
  assert.equal(snap.online, false);
  assert.equal(snap.items[0]!.attempts, 0);
  assert.equal(snap.items[0]!.state, "queued");
  assert.ok(h.events.some((e) => e.type === "offline"));
  // The probe fails once, then the server answers.
  await h.advance(3_000);
  assert.equal(h.probes.calls, 1);
  assert.equal(h.engine.getSnapshot().online, false);
  h.probes.ok = true;
  await h.advance(60_000);
  assert.equal(h.engine.getSnapshot().online, true);
  assert.equal(h.sent.length, 1);
  assert.ok(h.events.some((e) => e.type === "online"));
});

test("a server that is resting is tried again after a wait, the same key every time", async () => {
  const h = await harness();
  h.answers.push(
    () => apiError("unavailable"),
    () => apiError("unavailable"),
  );
  const d = draft(answerOf("a"));
  await h.engine.enqueue({ drafts: [d] });
  await h.engine.idle();
  assert.equal(h.sent.length, 0);
  assert.equal(h.engine.getSnapshot().items[0]!.state, "queued");
  assert.ok(h.engine.getSnapshot().nextAttemptAt! > h.clock.now);
  await h.advance(1_000);
  assert.equal(h.engine.getSnapshot().items[0]!.attempts, 2);
  await h.advance(10_000);
  assert.deepEqual(
    h.sent.map((s) => s.key),
    [d.key],
  );
});

test("a refusal is final: the item is kept as failed with its reason, and holds back the rest of its visit", async () => {
  const h = await harness();
  h.answers.push(() => apiError("failed_precondition", "visit_closed"));
  const [a, b] = [draft(answerOf("a")), draft(answerOf("b"))];
  await h.engine.enqueue({ drafts: [a, b] });
  await h.engine.idle();
  const items = h.engine.getSnapshot().items;
  assert.equal(items[0]!.state, "failed");
  assert.equal(items[0]!.reason, "visit_closed");
  assert.equal(items[1]!.state, "blocked");
  assert.equal(h.sent.length, 0);
  assert.ok(h.events.some((e) => e.type === "failed"));
  // The person discards the first: the second goes.
  await h.engine.discard(items[0]!.id);
  await h.engine.idle();
  assert.deepEqual(
    h.sent.map((s) => s.key),
    [b.key],
  );
});

test("a session that ended pauses the queue without spending a try; resume carries on", async () => {
  const h = await harness();
  h.answers.push(() => apiError("unauthenticated", "session_expired"));
  await h.engine.enqueue({ drafts: [draft(answerOf("a"))] });
  await h.engine.idle();
  const snap = h.engine.getSnapshot();
  assert.equal(snap.paused, "session");
  assert.equal(snap.items[0]!.attempts, 0);
  assert.equal(h.sent.length, 0);
  h.engine.resume();
  await h.engine.idle();
  assert.equal(h.sent.length, 1);
  assert.equal(h.engine.getSnapshot().paused, null);
});

test("a step-up the authority asks for pauses it the same way", async () => {
  const h = await harness();
  h.answers.push(() => apiError("failed_precondition", "reauth_required"));
  await h.engine.enqueue({ drafts: [draft(answerOf("a"))] });
  await h.engine.idle();
  assert.equal(h.engine.getSnapshot().paused, "step_up");
});

test("a start that the server already has counts as sent", async () => {
  const h = await harness();
  h.answers.push(() => apiError("failed_precondition", "already_started"));
  await h.engine.enqueue({ drafts: [draft({ kind: "start" })] });
  await h.engine.idle();
  assert.equal(h.engine.getSnapshot().items[0]!.state, "sent");
});

test("a page that closed while an item was on its way sends it again, with the same key (idempotent replay)", async () => {
  const device = newDevice();
  const store = await device.page();
  const first = await harness({}, store);
  const d = draft(answerOf("a"));
  // The first page's send never answers: the page closes with the item `sending`.
  let release: () => void = () => undefined;
  const hung = await harness(
    {
      send: () =>
        new Promise<void>((resolve) => {
          release = resolve;
        }),
    },
    store,
  );
  await hung.engine.enqueue({ drafts: [d] });
  // The engine writes on a chain: wait until the store itself shows the item as on its way.
  for (
    let tries = 0;
    tries < 100 && (await store.load("o1")).items[0]?.state !== "sending";
    tries += 1
  )
    await new Promise((resolve) => setTimeout(resolve, 0));
  assert.equal((await store.load("o1")).items[0]!.state, "sending");
  hung.engine.dispose();
  release();
  first.engine.dispose();

  // The next page opens the vault again from storage.
  const second = await harness({}, await device.page());
  await second.engine.idle();
  assert.deepEqual(
    second.sent.map((s) => s.key),
    [d.key],
  );
  // Enqueueing the same intent again (a press after the reload) adds nothing.
  await second.engine.enqueue({ drafts: [{ ...d, id: "again" }] });
  assert.equal(second.engine.getSnapshot().items.length, 1);
});

test("a photo is uploaded before its parent, its file is passed on, and a refused one is kept while the parent goes", async () => {
  const seen: string[] = [];
  const h = await harness({
    send: async (item, items) => {
      if (item.payload.kind === "photo") {
        seen.push(`photo:${item.id}`);
        if (item.id === "p2") throw apiError("failed_precondition", "photo_refused");
        return { payload: { ...item.payload, fileId: `file-${item.id}` } };
      }
      const files = items
        .filter((i) => i.parentId === item.id && i.payload.kind === "photo")
        .map((i) => (i.payload.kind === "photo" ? i.payload.fileId : undefined))
        .filter(Boolean);
      seen.push(`${item.kind}:${files.join(",")}`);
    },
  });
  const photo = (id: string): OutboxPayload => ({
    kind: "photo",
    purpose: "visit_photo",
    name: `${id}.jpg`,
    type: "image/jpeg",
    size: 3,
    sha256: "00",
  });
  await h.engine.enqueue({
    drafts: [
      draft(answerOf("a"), { id: "parent" }),
      draft(photo("p1"), { id: "p1", parentId: "parent" }),
      draft(photo("p2"), { id: "p2", parentId: "parent" }),
    ],
    blobs: [{ id: "p1", ownerId: "o1", blob: new Blob(["a"]), sha256: "00" }],
  });
  await h.engine.idle();
  assert.deepEqual(seen, ["photo:p1", "photo:p2", "answer:file-p1"]);
  const items = h.engine.getSnapshot().items;
  assert.equal(items.find((i) => i.id === "parent")!.state, "sent");
  assert.equal(items.find((i) => i.id === "p2")!.state, "failed");
  assert.equal(items.find((i) => i.id === "p2")!.reason, "photo_refused");
  // The sent photo's bytes are gone from the phone.
  assert.equal(await h.store.getBlob("p1", "o1"), undefined);
});

test("what is on the phone survives a reload, in order, and nothing is dropped", async () => {
  const device = newDevice();
  const a = await harness({ browserOnline: () => false }, await device.page());
  const ds = [
    draft(answerOf("a")),
    draft(answerOf("b")),
    draft({ kind: "close", signature: "declined" }),
  ];
  await a.engine.enqueue({ drafts: ds });
  a.engine.dispose();
  const b = await harness({}, await device.page());
  await b.engine.idle();
  assert.deepEqual(
    b.sent.map((s) => s.key),
    ds.map((d) => d.key),
  );
});

test("the sequence number never repeats on the device", async () => {
  const device = newDevice();
  const a = await harness({ browserOnline: () => false }, await device.page());
  await a.engine.enqueue({ drafts: [draft(answerOf("a"))] });
  a.engine.dispose();
  const b = await harness({ browserOnline: () => false }, await device.page());
  await b.engine.enqueue({ drafts: [draft(answerOf("b"))] });
  const seqs = b.engine.getSnapshot().items.map((i) => i.seq);
  assert.equal(new Set(seqs).size, seqs.length);
  assert.deepEqual(
    [...seqs].sort((x, y) => x - y),
    seqs,
  );
});

test("a purge of the device is refused while anything waits, and clears everything once it is empty", async () => {
  const h = await harness();
  h.net.online = false;
  h.engine.browserChanged();
  await h.engine.enqueue({ drafts: [draft(answerOf("a"))] });
  assert.equal(await h.engine.purgeDevice(), "waiting");
  assert.equal(h.engine.getSnapshot().items.length, 1);
  h.net.online = true;
  h.engine.browserChanged();
  await h.engine.idle();
  assert.equal(await h.engine.purgeDevice(), "purged");
  assert.equal(h.engine.getSnapshot().items.length, 0);
  assert.equal((await h.store.load("o1")).items.length, 0);
});

test("a purge the device's storage refuses is told, never thrown, and leaves the sent list as it was", async () => {
  const store = await newDevice().page();
  let broken = false;
  const failing = {
    ...store,
    async clearOwner(ownerId: string) {
      if (broken) throw new Error("QuotaExceededError");
      return store.clearOwner(ownerId);
    },
  };
  const h = await harness({ store: failing }, store);
  await h.engine.enqueue({ drafts: [draft(answerOf("a")), draft(answerOf("b"))] });
  await h.engine.idle();
  assert.equal(h.sent.length, 2);
  broken = true;
  // It answers, it does not reject: the screen is told once and nothing claims the queue is kept.
  assert.equal(await h.engine.purgeDevice(), "storage_error");
  assert.equal(h.events.filter((e) => e.type === "storage_error").length, 1);
  assert.equal(h.engine.getSnapshot().persistent, false);
  // A known state: the same two items, both sent, so nothing goes again.
  const left = h.engine.getSnapshot().items;
  assert.equal(left.length, 2);
  assert.ok(left.every((i) => i.state === "sent"));
  await h.engine.idle();
  assert.equal(h.sent.length, 2);
  // The chain is not stuck: a later purge, once storage takes it, forgets everything.
  broken = false;
  assert.equal(await h.engine.purgeDevice(), "purged");
  assert.equal(h.engine.getSnapshot().items.length, 0);
  assert.equal((await store.load("o1")).items.length, 0);
  h.engine.dispose();
});

/** The browser's Web Locks as the tabs see them: one holder of a name at a time, the rest wait in turn. */
const fakeLocks = (): SeqLocks & { taken: string[] } => {
  let chain: Promise<unknown> = Promise.resolve();
  const taken: string[] = [];
  return {
    taken,
    request(name, callback) {
      taken.push(name);
      const run = chain.then(callback);
      chain = run.catch(() => undefined);
      return run;
    },
  };
};

test("two tabs numbering items at the same moment never give the same number", async () => {
  const device = newDevice();
  const locks = fakeLocks();
  const a = await device.page("o1", { locks });
  const b = await device.page("o1", { locks });
  const seqs = await Promise.all([a.nextSeq(), b.nextSeq(), a.nextSeq(), b.nextSeq(), a.nextSeq()]);
  assert.deepEqual(
    [...seqs].sort((x, y) => x - y),
    [1, 2, 3, 4, 5],
  );
  assert.ok(locks.taken.every((name) => name === locks.taken[0] && name.endsWith(":o1")));
  // The next page carries on from the sealed counter.
  assert.equal(await (await device.page("o1", { locks })).nextSeq(), 6);
});

test("one official's items are never sent by another's session", async () => {
  const device = newDevice();
  const mine = await harness({ browserOnline: () => false }, await device.page());
  await mine.engine.enqueue({ drafts: [draft(answerOf("a"))] });
  mine.engine.dispose();
  const other = await harness({ ownerId: "someone-else" }, await device.page("someone-else"));
  await other.engine.idle();
  assert.equal(other.sent.length, 0);
  assert.equal(other.engine.getSnapshot().items.length, 0);
});

const photoPayload = (name: string): OutboxPayload => ({
  kind: "photo",
  purpose: "visit_photo",
  name,
  type: "image/jpeg",
  size: 3,
  sha256: "00",
});

test("a sent photo's bytes are deleted only after its 'sent' write, on the same chain", async () => {
  const store = await newDevice().page();
  const log: string[] = [];
  const spied = {
    ...store,
    putItems: async (list: readonly OutboxItem[]) => {
      await store.putItems(list);
      for (const i of list) if (i.id === "p1") log.push(`put:${i.state}`);
    },
    deleteBlobs: async (ids: readonly string[]) => {
      log.push(`blobs:${ids.join(",")}`);
      await store.deleteBlobs(ids);
    },
  };
  const h = await harness({ store: spied }, store);
  await h.engine.enqueue({
    drafts: [draft(photoPayload("a.jpg"), { id: "p1" })],
    blobs: [{ id: "p1", ownerId: "o1", blob: new Blob(["a"]), sha256: "00" }],
  });
  await h.engine.idle();
  await h.engine.purgeDevice();
  const sentAt = log.indexOf("put:sent");
  const blobsAt = log.indexOf("blobs:p1");
  assert.ok(sentAt >= 0 && blobsAt > sentAt, log.join(" > "));
  assert.equal(await store.getBlob("p1", "o1"), undefined);
});

test("a duplicate press stores no bytes: the key is checked before the blobs are kept", async () => {
  const h = await harness({ browserOnline: () => false });
  const d = draft(photoPayload("a.jpg"), { id: "p1" });
  const bytes = { id: "p1", ownerId: "o1", blob: new Blob(["a"]), sha256: "00" };
  await h.engine.enqueue({ drafts: [d], blobs: [bytes] });
  // The same intent again, as another item with its own bytes: nothing is added, nothing is left behind.
  const again = { ...d, id: "p2" };
  await h.engine.enqueue({ drafts: [again], blobs: [{ ...bytes, id: "p2" }] });
  assert.equal(h.engine.getSnapshot().items.length, 1);
  assert.notEqual(await h.store.getBlob("p1", "o1"), undefined);
  assert.equal(await h.store.getBlob("p2", "o1"), undefined);
});

test("another official's sign-in opens nothing of the first: their packs and day go at once, their work waits sealed for them", async () => {
  const device = newDevice();
  const store = await device.page("o1");
  const first = await harness({ browserOnline: () => false }, store);
  const unsent = draft(photoPayload("u.jpg"), { id: "u1" });
  await first.engine.enqueue({
    drafts: [unsent],
    blobs: [{ id: "u1", ownerId: "o1", blob: new Blob(["u"]), sha256: "00" }],
  });
  first.engine.dispose();
  // What the first official's phone also holds: a sent item with its leftover bytes, a pack and the day.
  await store.putItems([
    { ...first.engine.getSnapshot().items[0]!, id: "s1", key: "k-sent", state: "sent", seq: 99 },
  ]);
  await store.putBlob({ id: "s1", ownerId: "o1", blob: new Blob(["s"]), sha256: "00" });
  await store.putPack({ ownerId: "o1", inspectionId: "v1" } as never);
  await store.setMeta("home:o1", { home: {} });

  const theirs = await device.page("o2");
  const second = await harness({ ownerId: "o2", browserOnline: () => false }, theirs);
  assert.equal(second.engine.getSnapshot().items.length, 0);
  // The second official's store gives nothing of the first's, and storage holds no word of it in the clear.
  assert.deepEqual((await theirs.load("o1")).items, []);
  assert.equal(await theirs.getBlob("u1", "o1"), undefined);
  assert.equal(await theirs.getPack("o1", "v1"), undefined);
  for (const word of ["u.jpg", "k-sent", "home:o1", "image/jpeg"])
    assert.ok(!device.raw().includes(word), word);

  // The first official's facts went at once (nobody waits for them); their items and photos wait sealed.
  second.engine.dispose();
  const back = await device.page("o1");
  assert.equal(await back.getPack("o1", "v1"), undefined);
  assert.equal(await back.getMeta("home:o1"), undefined);
  assert.deepEqual(
    (await back.load("o1")).items.map((i) => i.id),
    ["u1", "s1"],
  );
  assert.notEqual(await back.getBlob("u1", "o1"), undefined);

  // The first official comes back: the unsent photo is still theirs to send.
  const again = await harness({}, back);
  await again.engine.idle();
  assert.equal(again.sent.length, 1);
});

test("the same official's own packs and day are kept at sign-in", async () => {
  const device = newDevice();
  const store = await device.page();
  await store.putPack({ ownerId: "o1", inspectionId: "v1" } as never);
  await store.setMeta("home:o1", { home: {} });
  await harness({}, await device.page());
  assert.notEqual(await store.getPack("o1", "v1"), undefined);
  assert.notEqual(await store.getMeta("home:o1"), undefined);
});

const waitFor = async (until: () => boolean) => {
  for (let tries = 0; tries < 200 && !until(); tries += 1)
    await new Promise((resolve) => setTimeout(resolve, 0));
  assert.ok(until(), "the engine did not get there");
};

test("an item queued while the store is slow does not undo what the sender did meanwhile", async () => {
  const store = await newDevice().page();
  let slow = false;
  let opened!: () => void;
  const gated = new Promise<void>((resolve) => (opened = resolve));
  let reached!: () => void;
  const waiting = new Promise<void>((resolve) => (reached = resolve));
  const slowStore = {
    ...store,
    async nextSeq() {
      if (slow) {
        reached();
        await gated;
      }
      return store.nextSeq();
    },
  };
  const releases: (() => void)[] = [];
  const h = await harness({
    store: slowStore,
    send: () => new Promise<void>((resolve) => releases.push(resolve)),
  });
  await h.engine.enqueue({ drafts: [draft(answerOf("a"))] });
  await waitFor(() => h.engine.getSnapshot().items[0]?.state === "sending");
  slow = true;
  const second = h.engine.enqueue({ drafts: [draft(answerOf("b"))] });
  await waiting;
  // The first item is sent while the second is still waiting for its number.
  releases[0]!();
  await waitFor(() => h.engine.getSnapshot().items[0]?.state === "sent");
  opened();
  await second;
  const states = h.engine.getSnapshot().items.map((i) => i.state);
  assert.equal(states[0], "sent");
  assert.equal(states.length, 2);
  h.engine.dispose();
  for (const release of releases) release();
});

test("queueing answers once the rows are written, not before", async () => {
  const store = await newDevice().page();
  const slowStore = {
    ...store,
    async putItems(list: readonly OutboxItem[]) {
      await new Promise((resolve) => setTimeout(resolve, 15));
      return store.putItems(list);
    },
  };
  const h = await harness({ store: slowStore, send: () => new Promise<void>(() => undefined) });
  const d = draft(answerOf("a"));
  await h.engine.enqueue({ drafts: [d] });
  assert.ok((await store.load("o1")).items.some((i) => i.id === d.id));
  h.engine.dispose();
});

test("a store that cannot write tells the screen, and the queue stops claiming that it is kept", async () => {
  const store = await newDevice().page();
  let broken = false;
  const failing = {
    ...store,
    async putItems(list: readonly OutboxItem[]) {
      if (broken) throw new Error("quota");
      return store.putItems(list);
    },
  };
  const h = await harness({ store: failing, send: () => new Promise<void>(() => undefined) });
  assert.equal(h.engine.getSnapshot().persistent, true);
  broken = true;
  const queued = await h.engine.enqueue({ drafts: [draft(answerOf("a"))] });
  // The item is still in the queue for this session; the write failed and the screen is told.
  assert.equal(queued.length, 1);
  assert.ok(h.events.some((e) => e.type === "storage_error"));
  assert.equal(h.engine.getSnapshot().persistent, false);
  h.engine.dispose();
});

/* Two tabs of one official on one store: only the leader sends, the other reads the store again. */

test("a follower tab queues but does not send; the leader reads the store, sends, and the follower then shows it sent", async () => {
  // Two tabs: two pages, each with its own vault opened over the one storage.
  const device = newDevice();
  const lead = await harness({ leader: { isLeader: () => true } }, await device.page());
  const flag = { leader: false };
  const follow = await harness({ leader: { isLeader: () => flag.leader } }, await device.page());
  await follow.engine.enqueue({ drafts: [draft({ kind: "start" }), draft(answerOf("a"))] });
  await follow.engine.idle();
  assert.equal(follow.sent.length, 0);
  assert.equal(follow.engine.getSnapshot().counts.unsent, 2);
  assert.equal(lead.engine.getSnapshot().counts.unsent, 0, "the leader has not read the store yet");

  await lead.engine.refresh();
  await lead.engine.idle();
  assert.deepEqual(
    lead.sent.map((s) => s.kind),
    ["start", "answer"],
  );
  await follow.engine.refresh();
  assert.equal(follow.engine.getSnapshot().counts.sent, 2);
  assert.equal(follow.engine.getSnapshot().counts.unsent, 0);
  assert.equal(follow.sent.length, 0, "the follower never made a call");
});

test("when the leader goes away, the next tab takes over and sends what was on its way", async () => {
  const device = newDevice();
  let release: () => void = () => undefined;
  const gone = await harness(
    {
      leader: { isLeader: () => true },
      send: () => new Promise<void>((resolve) => (release = resolve)),
    },
    await device.page(),
  );
  await gone.engine.enqueue({ drafts: [draft({ kind: "start" })] });
  await new Promise((r) => setImmediate(r));
  assert.equal(gone.engine.getSnapshot().sending, true);

  const flag = { leader: false };
  const next = await harness({ leader: { isLeader: () => flag.leader } }, await device.page());
  await next.engine.refresh();
  assert.equal(next.sent.length, 0, "a follower leaves the other tab's send alone");
  flag.leader = true;
  await next.engine.refresh();
  await next.engine.idle();
  assert.deepEqual(
    next.sent.map((s) => s.kind),
    ["start"],
  );
  release();
});

test("every write is announced to the host, and a refresh writes nothing (no message answers a message)", async () => {
  let written = 0;
  const h = await harness({ onWritten: () => (written += 1) });
  await h.engine.enqueue({ drafts: [draft({ kind: "start" })] });
  await h.engine.idle();
  const after = written;
  assert.ok(after > 0);
  await h.engine.refresh();
  await h.engine.idle();
  assert.equal(written, after);
});

test("two presses of one intent that race leave one item and one set of bytes", async () => {
  const h = await harness({ browserOnline: () => false });
  const d = draft(photoPayload("a.jpg"), { id: "r1" });
  const bytes = (id: string) => ({ id, ownerId: "o1", blob: new Blob(["a"]), sha256: "00" });
  // Both pass the key check before either has committed, so both keep their bytes first.
  await Promise.all([
    h.engine.enqueue({ drafts: [d], blobs: [bytes("r1")] }),
    h.engine.enqueue({ drafts: [{ ...d, id: "r2" }], blobs: [bytes("r2")] }),
  ]);
  await h.engine.idle();
  await new Promise((r) => setImmediate(r));
  assert.equal(h.engine.getSnapshot().items.length, 1);
  const kept = h.engine.getSnapshot().items[0]!.id;
  const other = kept === "r1" ? "r2" : "r1";
  assert.ok(await h.store.getBlob(kept, "o1"));
  assert.equal(await h.store.getBlob(other, "o1"), undefined);
});

/* What the vault adds: nothing in the clear, a refused write told honestly, another official's work aged out. */

test("storage holds no word of what waits: every item is sealed under the official's key", async () => {
  const device = newDevice();
  const h = await harness({ browserOnline: () => false }, await device.page());
  const d = draft({ kind: "note", text: "Gap.in.the.fence near.the.pitch" });
  await h.engine.enqueue({ drafts: [d, draft(answerOf("fence.gap"))] });
  await h.engine.idle();
  const raw = device.raw();
  assert.ok(raw.length > 0);
  for (const word of ["Gap.in.the.fence", "fence.gap", d.key, "Elite"])
    assert.ok(!raw.includes(word), word);
  // The same official reads it back on the next page.
  const back = await device.page();
  assert.deepEqual(
    (await back.load("o1")).items.map((i) => i.key),
    h.engine.getSnapshot().items.map((i) => i.key),
  );
});

test("a write the vault's storage refuses is told once, and the queue no longer claims that it is kept", async () => {
  const device = newDevice();
  let lost = () => {};
  const store = await device.page("o1", { onNotKept: () => lost() });
  const h = await harness({ send: () => new Promise<void>(() => undefined) }, store);
  lost = () => h.engine.storageLost();
  assert.equal(h.engine.getSnapshot().persistent, true);
  device.full = true;
  const queued = await h.engine.enqueue({
    drafts: [draft(answerOf("a")), draft(answerOf("b"))],
  });
  await new Promise((r) => setImmediate(r));
  // Both are in the queue for this page; the screen is told once, and nothing claims they are kept.
  assert.equal(queued.length, 2);
  assert.equal(h.engine.getSnapshot().items.length, 2);
  assert.equal(h.events.filter((e) => e.type === "storage_error").length, 1);
  assert.equal(h.engine.getSnapshot().persistent, false);
  // Nor were they: the next page finds nothing of them, and nothing was written in the clear instead.
  device.full = false;
  assert.equal((await (await device.page()).load("o1")).items.length, 0);
  h.engine.dispose();
});

test("another official's sealed work goes unread once the authority's limit has passed, not before", async () => {
  const device = newDevice();
  const first = await harness({ browserOnline: () => false }, await device.page("o1"));
  await first.engine.enqueue({ drafts: [draft(answerOf("a"))] });
  first.engine.dispose();
  const daysOn = (days: number) => () => new Date(Date.now() + days * 86_400_000);

  // One day on, under an authority's limit of two days: the first official's item waits.
  const soon = await device.page("o2", { now: daysOn(1) });
  await soon.setMeta(META.foreignUnsentMaxDays, 2);
  (await harness({ ownerId: "o2", browserOnline: () => false }, soon)).engine.dispose();
  assert.equal((await (await device.page("o1")).load("o1")).items.length, 1);

  // Three days on: it goes, unread.
  const later = await device.page("o2", { now: daysOn(3) });
  await later.setMeta(META.foreignUnsentMaxDays, 2);
  (await harness({ ownerId: "o2", browserOnline: () => false }, later)).engine.dispose();
  assert.equal((await (await device.page("o1")).load("o1")).items.length, 0);
});

test("after the server rotates the key, what waits under the old one is re-sealed: read, numbered on, nothing lost", async () => {
  const device = newDevice();
  const a = await harness({ browserOnline: () => false }, await device.page());
  const ds = [draft(answerOf("a")), draft({ kind: "note", text: "Kept.across.the.rotation" })];
  await a.engine.enqueue({ drafts: ds });
  await a.engine.idle();
  const before = a.engine.getSnapshot().items.map((i) => i.seq);
  a.engine.dispose();

  // The server's answer after 30 days: a new key, the old one handed beside it (`previous`).
  const old = await keyOf("o1");
  const bytes = new Uint8Array(32).map((_, i) => (i * 13 + 5) & 255);
  const rotated = await importDeviceKey({
    keyId: "dk_o1_rotated",
    key: btoa(String.fromCharCode(...bytes))
      .replaceAll("+", "-")
      .replaceAll("/", "_")
      .replace(/=+$/, ""),
    officialId: "o1",
    issuedAt: "2026-12-27T08:00:00Z",
    expiresAt: "2026-12-27T20:00:00Z",
  });
  // Under the new key alone the old work is out of reach: that is what the re-seal is for.
  const unseen = vaultStore(openInspectorVault(device.storage, rotated));
  assert.deepEqual((await unseen.load("o1")).items, []);

  assert.ok((await rekeyInspectorVault(device.storage, old, rotated)) >= ds.length);
  const raw = device.raw();
  assert.ok(!raw.includes('"keyId":"dk_o1"'), "nothing is left under the old key");
  assert.ok(!raw.includes("Kept.across.the.rotation"), "still sealed");

  const b = await harness(
    { browserOnline: () => false },
    vaultStore(openInspectorVault(device.storage, rotated)),
  );
  await b.engine.enqueue({ drafts: [draft(answerOf("c"))] });
  await b.engine.idle();
  const items = b.engine.getSnapshot().items;
  assert.deepEqual(
    items.map((i) => i.key),
    [...ds.map((d) => d.key), items[2]?.key],
  );
  const seqs = items.map((i) => i.seq);
  assert.deepEqual(seqs.slice(0, 2), before);
  assert.equal(new Set(seqs).size, seqs.length);
  assert.ok((seqs[2] ?? 0) > Math.max(...before), "the counter carried on");
});
