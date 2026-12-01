import { describe, expect, it } from "vitest";

import { ApiError } from "../core/errors";
import {
  DEVICE_EVENTS_STORAGE_KEY,
  DEVICE_OUTBOX_STORAGE_KEY,
  DeviceVaultError,
  FOREIGN_UNSENT_DISCARDED,
  reportPendingEvents,
  stepUpIdOf,
  importDeviceKey,
  importPreviousDeviceKey,
  isSealedEntry,
  openDeviceOutbox,
  rekeyDeviceOutbox,
  openEntry,
  sealEntry,
  othersOnDevice,
  stepUpCounts,
  sweepEntries,
  type SealedEntry,
  type VaultStorage,
} from "../core/device-vault/index";
import { createFixtureOversightApi } from "../core/fixture/index";
import { DEVICE_AUDIT_EVENT_FIELDS, isApiError, type DeviceAuditEvent } from "../index";

/* The inspector's offline outbox, encrypted at rest (IN-7). */

const NOW = new Date("2026-11-14T12:40:00Z");
const DAY = 86_400_000;

function rawKey(fill: number) {
  return btoa(String.fromCharCode(...new Uint8Array(32).fill(fill)))
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replace(/=+$/, "");
}

const given = (officialId: string, fill: number, keyId = `dk_${officialId}`) =>
  importDeviceKey({
    keyId,
    key: rawKey(fill),
    officialId,
    issuedAt: NOW.toISOString(),
    expiresAt: new Date(NOW.getTime() + DAY / 2).toISOString(),
  });

function memoryStorage(): VaultStorage & { map: Map<string, string> } {
  const map = new Map<string, string>();
  return {
    map,
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => void map.set(k, v),
    removeItem: (k) => void map.delete(k),
  };
}

const ANSWER = { inspectionId: "ins_today_3", itemId: "fence_no_gap", answer: "not_met" };

async function failure(run: () => Promise<unknown>) {
  try {
    await run();
  } catch (error) {
    return error;
  }
  throw new Error("expected a failure");
}

describe("the device vault", () => {
  it("seals an entry so storage holds no word of it, and opens it again", async () => {
    const key = await given("off_1", 7);
    const sealed = await sealEntry(key, "e1", ANSWER, NOW);
    expect(JSON.stringify(sealed)).not.toContain("fence");
    expect(JSON.stringify(sealed)).not.toContain("ins_today_3");
    expect(sealed).toMatchObject({ v: 1, id: "e1", keyId: "dk_off_1", officialId: "off_1" });
    expect(await openEntry(key, sealed)).toEqual(ANSWER);
    // A fresh IV each time: the same entry never seals to the same bytes.
    expect((await sealEntry(key, "e1", ANSWER, NOW)).data).not.toBe(sealed.data);
  });

  it("will not open an entry under another key, or one whose fields were changed", async () => {
    const key = await given("off_1", 7);
    const other = await given("off_2", 9);
    const sealed = await sealEntry(key, "e1", ANSWER, NOW);
    const wrong = await failure(() => openEntry(other, sealed));
    expect(wrong).toBeInstanceOf(DeviceVaultError);
    expect((wrong as DeviceVaultError).code).toBe("other_key");
    // Same id, different bytes (a rotated key): the seal fails, not someone else's content.
    const rotated = await given("off_1", 8);
    expect(((await failure(() => openEntry(rotated, sealed))) as DeviceVaultError).code).toBe(
      "unreadable",
    );
    // The sorting fields are bound into the seal.
    const moved: SealedEntry = { ...sealed, sealedAt: new Date(NOW.getTime() + 1).toISOString() };
    expect(((await failure(() => openEntry(key, moved))) as DeviceVaultError).code).toBe(
      "unreadable",
    );
    const cut: SealedEntry = { ...sealed, data: sealed.data.slice(0, -4) };
    expect(((await failure(() => openEntry(key, cut))) as DeviceVaultError).code).toBe(
      "unreadable",
    );
  });

  it("refuses a key that is not 32 bytes", async () => {
    const short = await failure(() =>
      importDeviceKey({
        keyId: "k",
        key: "AAAA",
        officialId: "off_1",
        issuedAt: NOW.toISOString(),
        expiresAt: NOW.toISOString(),
      }),
    );
    expect((short as DeviceVaultError).code).toBe("unreadable");
  });

  it("drops another official's entries after 14 days, never the official's own", async () => {
    const mine = await given("off_1", 7);
    const theirs = await given("off_2", 9);
    const old = new Date(NOW.getTime() - 15 * DAY);
    const recent = new Date(NOW.getTime() - 13 * DAY);
    const entries = [
      await sealEntry(mine, "mine-old", ANSWER, old),
      await sealEntry(theirs, "theirs-old", ANSWER, old),
      await sealEntry(theirs, "theirs-recent", ANSWER, recent),
      { not: "an entry" },
    ];
    const { kept, dropped } = sweepEntries(entries, "off_1", NOW);
    expect(kept.map((e) => e.id)).toEqual(["mine-old", "theirs-recent"]);
    expect(dropped).toBe(2);
  });
});

describe("the device outbox", () => {
  it("keeps ciphertext only in storage and lists the official's own entries", async () => {
    const storage = memoryStorage();
    const key = await given("off_1", 7);
    let clock = NOW;
    const outbox = openDeviceOutbox(storage, key, { now: () => clock });
    await outbox.put("answers", ANSWER);
    clock = new Date(NOW.getTime() + 1000);
    await outbox.put("note", { text: "Gate latch loose" });
    const stored = storage.map.get(DEVICE_OUTBOX_STORAGE_KEY)!;
    expect(stored).not.toContain("Gate latch");
    expect(stored).not.toContain("fence_no_gap");
    expect((await outbox.list()).map((e) => e.id)).toEqual(["answers", "note"]);

    await outbox.put("answers", { ...ANSWER, answer: "met" });
    const listed = await outbox.list<typeof ANSWER>();
    expect(listed).toHaveLength(2);
    expect(listed.find((e) => e.id === "answers")!.value.answer).toBe("met");

    outbox.remove("answers");
    outbox.remove("note");
    expect(await outbox.list()).toEqual([]);
    expect(storage.map.has(DEVICE_OUTBOX_STORAGE_KEY)).toBe(false);
  });

  it("leaves another official's entries sealed, then sweeps them past the age limit", async () => {
    const storage = memoryStorage();
    const first = await given("off_1", 7);
    await openDeviceOutbox(storage, first, { now: () => NOW }).put("report", {
      signature: "signed",
    });

    const second = await given("off_2", 9);
    const soon = openDeviceOutbox(storage, second, { now: () => new Date(NOW.getTime() + DAY) });
    expect(await soon.list()).toEqual([]);
    expect(soon.othersWaiting()).toBe(1);

    const later = openDeviceOutbox(storage, second, {
      now: () => new Date(NOW.getTime() + 15 * DAY),
    });
    expect(later.othersWaiting()).toBe(0);
    expect(storage.map.has(DEVICE_OUTBOX_STORAGE_KEY)).toBe(false);
  });

  it("drops an entry that will not open and keeps entries in memory when storage is blocked", async () => {
    const storage = memoryStorage();
    const key = await given("off_1", 7);
    const outbox = openDeviceOutbox(storage, key, { now: () => NOW });
    await outbox.put("answers", ANSWER);
    const [entry] = JSON.parse(storage.map.get(DEVICE_OUTBOX_STORAGE_KEY)!) as SealedEntry[];
    storage.map.set(
      DEVICE_OUTBOX_STORAGE_KEY,
      JSON.stringify([{ ...entry!, data: entry!.data.slice(0, -4) }]),
    );
    expect(await outbox.list()).toEqual([]);

    const blocked: VaultStorage = {
      getItem: () => null,
      setItem: () => {
        throw new Error("QuotaExceededError");
      },
      removeItem: () => {},
    };
    const memoryOnly = openDeviceOutbox(blocked, key, { now: () => NOW });
    await memoryOnly.put("answers", ANSWER);
    expect(memoryOnly.persisted).toBe(false);
    expect((await memoryOnly.list()).map((e) => e.id)).toEqual(["answers"]);
  });

  it("tells the signed-in official about another official's items and when they go", async () => {
    const storage = memoryStorage();
    const first = await given("off_1", 7);
    const third = await given("off_3", 5);
    await openDeviceOutbox(storage, first, { now: () => NOW }).put("report", { s: 1 });
    await openDeviceOutbox(storage, third, {
      now: () => new Date(NOW.getTime() + DAY),
    }).put("note", { s: 2 });

    const second = await given("off_2", 9);
    const outbox = openDeviceOutbox(storage, second, {
      now: () => new Date(NOW.getTime() + 2 * DAY),
    });
    await outbox.put("mine", ANSWER);
    expect(outbox.others()).toEqual({
      count: 2,
      officials: 2,
      oldestSealedAt: NOW.toISOString(),
      deletesAt: new Date(NOW.getTime() + 14 * DAY).toISOString(),
    });
    expect(JSON.stringify(outbox.others())).not.toContain("off_");
    expect(othersOnDevice([], "off_2")).toEqual({
      count: 0,
      officials: 0,
      oldestSealedAt: null,
      deletesAt: null,
    });
  });

  it("discards another official's items only inside a step-up window, keeping the official's own", async () => {
    const storage = memoryStorage();
    const first = await given("off_1", 7);
    await openDeviceOutbox(storage, first, { now: () => NOW }).put("report", { s: 1 });
    const second = await given("off_2", 9);
    const outbox = openDeviceOutbox(storage, second, { now: () => NOW });
    await outbox.put("mine", ANSWER);

    const standard = {
      authLevel: "standard" as const,
      stepUpUntil: null,
      serverNow: NOW.toISOString(),
    };
    const lapsed = {
      authLevel: "elevated" as const,
      stepUpUntil: new Date(NOW.getTime() - 1000).toISOString(),
      serverNow: NOW.toISOString(),
    };
    for (const proof of [null, undefined, standard, lapsed]) {
      expect(stepUpCounts(proof)).toBe(false);
      const refused = await failure(async () => outbox.discardOthers(proof));
      expect((refused as DeviceVaultError).code).toBe("step_up_required");
    }
    expect(outbox.othersWaiting()).toBe(1);

    const elevated = {
      authLevel: "elevated" as const,
      stepUpUntil: new Date(NOW.getTime() + 600_000).toISOString(),
      serverNow: NOW.toISOString(),
    };
    expect(outbox.discardOthers(elevated)).toBe(1);
    expect(outbox.others().count).toBe(0);
    expect((await outbox.list()).map((e) => e.id)).toEqual(["mine"]);
    expect(outbox.discardOthers(elevated)).toBe(0);
  });

  it("opens one entry by id, lists ids without opening, and drops one that will not open", async () => {
    const storage = memoryStorage();
    const key = await given("off_1", 7);
    const outbox = openDeviceOutbox(storage, key, { now: () => NOW });
    await outbox.put("a", ANSWER);
    await outbox.put("b", { s: 2 });
    expect(await outbox.get("a")).toEqual(ANSWER);
    expect(await outbox.get("missing")).toBeUndefined();
    expect(outbox.ids().sort()).toEqual(["a", "b"]);
    const stored = JSON.parse(storage.map.get(DEVICE_OUTBOX_STORAGE_KEY)!) as SealedEntry[];
    storage.map.set(
      DEVICE_OUTBOX_STORAGE_KEY,
      JSON.stringify(stored.map((e) => (e.id === "b" ? { ...e, data: `${e.data}AA` } : e))),
    );
    expect(await outbox.get("b")).toBeUndefined();
    expect(outbox.ids()).toEqual(["a"]);
  });

  it("drops another official's entries sooner at an authority's shorter limit, and a facts vault keeps none", async () => {
    const storage = memoryStorage();
    const first = await given("off_1", 7);
    await openDeviceOutbox(storage, first, { now: () => NOW }).put("report", { s: 1 });
    await openDeviceOutbox(storage, first, { now: () => NOW, storageKey: "facts" }).put("day", {
      s: 1,
    });
    const second = await given("off_2", 9);
    const soon = openDeviceOutbox(storage, second, { now: () => new Date(NOW.getTime() + DAY) });
    expect(soon.sweepOthers(2)).toBe(0);
    expect(soon.othersWaiting()).toBe(1);
    const later = openDeviceOutbox(storage, second, {
      now: () => new Date(NOW.getTime() + 3 * DAY),
    });
    expect(later.sweepOthers(2)).toBe(1);
    expect(later.othersWaiting()).toBe(0);
    // Never longer than the vault's own limit, whatever the number given.
    expect(sweepEntries([], "off_2", NOW, 60)).toEqual({ kept: [], dropped: 0 });

    const facts = openDeviceOutbox(storage, second, {
      now: () => NOW,
      storageKey: "facts",
      keepOthers: false,
    });
    expect(facts.othersWaiting()).toBe(0);
    expect(storage.map.has("facts")).toBe(false);
  });

  it("forgets the whole outbox", async () => {
    const storage = memoryStorage();
    const key = await given("off_1", 7);
    const outbox = openDeviceOutbox(storage, key, { now: () => NOW });
    await outbox.put("answers", ANSWER);
    outbox.forget();
    expect(storage.map.size).toBe(0);
  });
});

describe("getInspectorDeviceKey on sample data", () => {
  async function signedIn(role: string) {
    const api = createFixtureOversightApi({ latencyMs: 0, authorityId: "auth_nysa" });
    const official = (await api.demo!.listDemoOfficials()).find((o) => o.role === role)!;
    await api.demo!.signInAs({ officialId: official.id, idempotencyKey: `dk-${role}` });
    return { api, official };
  }

  it("gives an inspector their own key, the same after a reload, and it seals an entry", async () => {
    const { api, official } = await signedIn("inspector");
    const one = await api.getInspectorDeviceKey();
    expect(one.officialId).toBe(official.id);
    expect(one.key).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(Date.parse(one.expiresAt)).toBeGreaterThan(Date.parse(one.issuedAt));
    expect(await api.getInspectorDeviceKey()).toEqual(one);
    const key = await importDeviceKey(one);
    expect(await openEntry(key, await sealEntry(key, "e", ANSWER))).toEqual(ANSWER);
  });

  it("refuses an official who makes no visits", async () => {
    const { api } = await signedIn("analyst");
    const refused = await failure(() => api.getInspectorDeviceKey());
    expect(isApiError(refused, "permission_denied")).toBe(true);
  });
});

/* The discard's audit event (ACA-862): one per discard, ids and counts only, sent once online. */
describe("the discard's audit event", () => {
  const ELEVATED = {
    authLevel: "elevated" as const,
    stepUpUntil: new Date(NOW.getTime() + 10 * 60_000).toISOString(),
    serverNow: "2026-11-14T16:40:00+04:00",
    sessionId: "ses_demo_inspector",
  };

  async function sharedPhone() {
    const storage = memoryStorage();
    const first = await given("off_1", 7);
    const firstOutbox = openDeviceOutbox(storage, first, { now: () => NOW });
    await firstOutbox.put("report", { s: 1 });
    await firstOutbox.put("note", { s: 2 });
    await openDeviceOutbox(storage, await given("off_3", 5), { now: () => NOW }).put("photo", {
      s: 3,
    });
    const second = await given("off_2", 9);
    const outbox = openDeviceOutbox(storage, second, { now: () => NOW });
    await outbox.put("mine", ANSWER);
    return { storage, outbox, second };
  }

  it("queues exactly one event with who, the step-up, how many, whose and the day", async () => {
    const { storage, outbox } = await sharedPhone();
    expect(outbox.pendingEvents()).toEqual([]);

    expect(outbox.discardOthers(ELEVATED)).toBe(3);
    const events = outbox.pendingEvents();
    expect(events).toHaveLength(1);
    expect(events[0]).toEqual({
      event: FOREIGN_UNSENT_DISCARDED,
      clientEventId: expect.stringMatching(/^dev_[A-Za-z0-9_-]{22}$/),
      actorId: "off_2",
      stepUpId: stepUpIdOf(ELEVATED),
      count: 3,
      officialIds: ["off_1", "off_3"],
      deletionDay: "2026-11-14",
    });
    // No item field, no ciphertext, no key: the allowlist and nothing else.
    expect(Object.keys(events[0]!).sort()).toEqual([...DEVICE_AUDIT_EVENT_FIELDS].sort());
    expect(JSON.parse(storage.map.get(DEVICE_EVENTS_STORAGE_KEY)!)).toEqual(events);
    expect(storage.map.get(DEVICE_EVENTS_STORAGE_KEY)).not.toContain(ANSWER.itemId);

    // The step-up id names the session's step-up without carrying its handle.
    expect(stepUpIdOf(ELEVATED)).toMatch(/^stp_[0-9a-f]{32}$/);
    expect(stepUpIdOf(ELEVATED)).not.toContain(ELEVATED.sessionId);
    expect(stepUpIdOf({ ...ELEVATED, stepUpUntil: NOW.toISOString() })).not.toBe(
      stepUpIdOf(ELEVATED),
    );

    // Nothing left to discard: no second event. A refused discard queues none either.
    expect(outbox.discardOthers(ELEVATED)).toBe(0);
    await failure(async () => outbox.discardOthers(null));
    expect(outbox.pendingEvents()).toHaveLength(1);
  });

  it("is sent once online by the official who discarded, then dropped", async () => {
    const { storage, outbox, second } = await sharedPhone();
    outbox.discardOthers(ELEVATED);
    const [queued] = outbox.pendingEvents();

    // Another official signed in on the phone does not send it: it is not theirs to report.
    const third = openDeviceOutbox(storage, await given("off_3", 5), { now: () => NOW });
    expect(third.pendingEvents()).toEqual([]);

    // Offline: the send fails, the event stays for the next time.
    const offline = await reportPendingEvents(outbox, async () => {
      throw new ApiError("unavailable", "No connection.");
    });
    expect(offline).toEqual({ reported: 0, kept: 1 });
    expect(openDeviceOutbox(storage, second, { now: () => NOW }).pendingEvents()).toEqual([queued]);

    const sent: unknown[] = [];
    const online = await reportPendingEvents(outbox, async (event) => {
      sent.push(event);
      return { clientEventId: event.clientEventId, auditId: "AUD-1", recorded: true };
    });
    expect(online).toEqual({ reported: 1, kept: 0 });
    expect(sent).toEqual([queued]);
    expect(outbox.pendingEvents()).toEqual([]);
    expect(storage.map.has(DEVICE_EVENTS_STORAGE_KEY)).toBe(false);
  });

  it("drops an event the server will never take, and reaches the fixture's audit log", async () => {
    const { outbox } = await sharedPhone();
    outbox.discardOthers(ELEVATED);
    const refused = await reportPendingEvents(outbox, async () => {
      throw new ApiError("invalid_argument", "Unknown field.", [{ field: "x", message: "" }]);
    });
    expect(refused).toEqual({ reported: 0, kept: 0 });
    expect(outbox.pendingEvents()).toEqual([]);

    // End to end with the fixture: the inspector's own device key, a discard under the session's
    // own step-up answer, one line whose step-up the server finds in its records (ACA-2620).
    const api = createFixtureOversightApi({
      latencyMs: 0,
      authorityId: "auth_nysa",
      clock: () => NOW.getTime(),
    });
    const demo = api.demo;
    if (!demo) throw new Error("the fixture has a demo");
    const officials = await demo.listDemoOfficials();
    const inspector = officials.find((o) => o.role === "inspector");
    const colleague = officials.find((o) => o.role === "inspector" && o.id !== inspector?.id);
    const chairman = officials.find((o) => o.role === "chairman");
    if (!inspector || !colleague || !chairman) throw new Error("the sample has these officials");
    const storage = memoryStorage();
    await openDeviceOutbox(storage, await given(colleague.id, 3), { now: () => NOW }).put(
      "report",
      { s: 1 },
    );
    await demo.signInAs({ officialId: inspector.id, idempotencyKey: "vault-sign-in" });
    const mine = openDeviceOutbox(
      storage,
      await importDeviceKey(await api.getInspectorDeviceKey()),
      {
        now: () => NOW,
      },
    );
    const { auth } = await api.getSession();
    expect(mine.discardOthers(auth)).toBe(1);
    const send = (event: DeviceAuditEvent) =>
      api.reportDeviceEvent({ ...event, idempotencyKey: `vault-${event.clientEventId}` });
    expect(await reportPendingEvents(mine, send)).toEqual({ reported: 1, kept: 0 });
    await demo.signInAs({ officialId: chairman.id, idempotencyKey: "vault-chairman" });
    const lines = (await api.listAuditEntries({ limit: 100 })).items.filter(
      (line) => line.what.key === "foreign_unsent_discarded",
    );
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({
      what: { params: { count: 1, day: "2026-11-14" } },
      reference: stepUpIdOf(auth),
      officials: [{ id: colleague.id, name: colleague.name }],
    });
    // Verified: no `step_up_unverified` detail, and no official's id in the sentence.
    expect(lines[0]?.detail).toBeUndefined();
    expect(JSON.stringify(lines[0]?.what)).not.toContain(colleague.id);
  });
});

/** What storage holds under the outbox key, read the way the vault reads it. */
function storedEntries(storage: { map: Map<string, string> }): SealedEntry[] {
  const parsed: unknown = JSON.parse(storage.map.get(DEVICE_OUTBOX_STORAGE_KEY) ?? "[]");
  return Array.isArray(parsed) ? parsed.filter(isSealedEntry) : [];
}

describe("a rotation of the official's key (ACA-860)", () => {
  const OLD = "dk-000000000000000000000001";
  const NEW = "dk-000000000000000000000002";
  const answer = (previous: { keyId: string; fill: number } | null) => ({
    keyId: NEW,
    key: rawKey(9),
    officialId: "off_insp",
    issuedAt: NOW.toISOString(),
    expiresAt: new Date(NOW.getTime() + DAY / 2).toISOString(),
    previous: previous
      ? { keyId: previous.keyId, key: rawKey(previous.fill), retiredAt: NOW.toISOString() }
      : null,
  });

  it("imports the retired key for the same official, and nothing when there is none", async () => {
    const retired = await importPreviousDeviceKey(answer({ keyId: OLD, fill: 3 }));
    expect(retired).toMatchObject({ keyId: OLD, officialId: "off_insp" });
    expect(await importPreviousDeviceKey(answer(null))).toBeNull();
    const noField = {
      keyId: NEW,
      key: rawKey(9),
      officialId: "off_insp",
      issuedAt: NOW.toISOString(),
      expiresAt: NOW.toISOString(),
    };
    expect(await importPreviousDeviceKey(noField)).toBeNull();
    expect(await importPreviousDeviceKey(answer({ keyId: NEW, fill: 3 }))).toBeNull();
  });

  it("re-seals the official's own entries under the new key, keeping ids, order and sealing times", async () => {
    const storage = memoryStorage();
    const old = await given("off_insp", 3, OLD);
    let clock = NOW.getTime();
    const before = openDeviceOutbox(storage, old, { now: () => new Date((clock += 1000)) });
    await before.put("a", { n: 1 });
    await before.put("b", { n: 2 });
    const times = (await before.list()).map((e) => e.sealedAt);

    const current = await importDeviceKey(answer(null));
    expect(await openDeviceOutbox(storage, current).list()).toEqual([]);
    expect(await rekeyDeviceOutbox(storage, old, current)).toBe(2);

    const after = openDeviceOutbox(storage, current);
    const listed = await after.list<{ n: number }>();
    expect(listed.map((e) => [e.id, e.value.n, e.sealedAt])).toEqual([
      ["a", 1, times[0]],
      ["b", 2, times[1]],
    ]);
    const raw = storedEntries(storage);
    expect(raw.every((e) => e.keyId === NEW)).toBe(true);
    expect(storage.map.get(DEVICE_OUTBOX_STORAGE_KEY)).not.toContain('"n"');
    expect(after.othersWaiting()).toBe(0);
    // Nothing is left under the old key, so a second pass has nothing to do.
    expect(await rekeyDeviceOutbox(storage, old, current)).toBe(0);
    expect(await openDeviceOutbox(storage, old).list()).toEqual([]);
  });

  it("leaves another official's entries sealed and untouched", async () => {
    const storage = memoryStorage();
    const other = await given("off_other", 5, "dk-000000000000000000000077");
    await openDeviceOutbox(storage, other, { now: () => NOW }).put("theirs", { n: 7 });
    const old = await given("off_insp", 3, OLD);
    await openDeviceOutbox(storage, old, { now: () => NOW }).put("mine", { n: 1 });
    const current = await importDeviceKey(answer(null));
    expect(await rekeyDeviceOutbox(storage, old, current)).toBe(1);
    const raw = storedEntries(storage);
    expect(raw.find((e) => e.id === "theirs")).toMatchObject({
      officialId: "off_other",
      keyId: "dk-000000000000000000000077",
    });
    expect(await openDeviceOutbox(storage, other, { now: () => NOW }).get("theirs")).toEqual({
      n: 7,
    });
    // A retired key of another official never re-seals this official's entries.
    expect(await rekeyDeviceOutbox(storage, other, current)).toBe(0);
  });

  it("an entry the new key already wrote under the same id wins over the old one", async () => {
    const storage = memoryStorage();
    const old = await given("off_insp", 3, OLD);
    await openDeviceOutbox(storage, old, { now: () => NOW }).put("a", { n: 1 });
    const current = await importDeviceKey(answer(null));
    await openDeviceOutbox(storage, current, { now: () => new Date(NOW.getTime() + DAY) }).put(
      "a",
      { n: 2 },
    );
    expect(await rekeyDeviceOutbox(storage, old, current)).toBe(1);
    const listed = await openDeviceOutbox(storage, current).list<{ n: number }>();
    expect(listed.map((e) => e.value.n)).toEqual([2]);
    const raw = storedEntries(storage);
    expect(raw).toHaveLength(1);
  });

  it("an entry that will not open under the old key is left as it is, never guessed", async () => {
    const storage = memoryStorage();
    const old = await given("off_insp", 3, OLD);
    await openDeviceOutbox(storage, old, { now: () => NOW }).put("a", { n: 1 });
    const wrong = await given("off_insp", 4, OLD);
    const current = await importDeviceKey(answer(null));
    expect(await rekeyDeviceOutbox(storage, wrong, current)).toBe(0);
    const raw = storedEntries(storage);
    expect(raw.map((e) => e.keyId)).toEqual([OLD]);
  });

  it("does nothing without storage, with blocked storage, or with the same key twice", async () => {
    const old = await given("off_insp", 3, OLD);
    const current = await importDeviceKey(answer(null));
    expect(await rekeyDeviceOutbox(null, old, current)).toBe(0);
    expect(await rekeyDeviceOutbox(memoryStorage(), current, current)).toBe(0);
    const storage = memoryStorage();
    await openDeviceOutbox(storage, old, { now: () => NOW }).put("a", { n: 1 });
    const blocked: VaultStorage = {
      getItem: (k) => storage.getItem(k),
      setItem: () => {
        throw new Error("QuotaExceededError");
      },
      removeItem: () => undefined,
    };
    expect(await rekeyDeviceOutbox(blocked, old, current)).toBe(0);
    const raw = storedEntries(storage);
    expect(raw.map((e) => e.keyId)).toEqual([OLD]);
  });
});
