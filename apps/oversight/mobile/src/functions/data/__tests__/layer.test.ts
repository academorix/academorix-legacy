import { existsSync } from "node:fs";

import type { OversightApi } from "@academorix/oversight-api";
import { createFixtureOversightApi } from "@academorix/oversight-api/fixture";
import { afterEach, describe, expect, it } from "vitest";

import { createFakeDeviceFiles } from "#functions/device/files.function";
import { createFakeLocation } from "#functions/device/location.function";
import { onlineOf, createFakeNetwork } from "#functions/device/network.function";
import { createFakePush, parsePushMessage } from "#functions/device/push.function";
import { createFakeRealtime, createPollingRealtime } from "#functions/device/realtime.function";
import { prng } from "#functions/outbox/testing/kit.function";
import type { Timers } from "#functions/outbox/runner.function";
import {
  createFileStore,
  FileStoreError,
  MAX_FILE_BYTES,
} from "#stores/data/file-store.store";
import { DATABASE_KEY_NAME } from "../key-vault.function";
import {
  openDataLayer,
  signOutAndForget,
  type DataLayerDeps,
  type DeviceServices,
} from "../layer.function";
import { openSecureStore } from "#stores/data/store.store";
import { pullChanges, syncedRecords } from "../sync.function";
import {
  createMemorySecrets,
  createNodeSqliteHost,
  seededRandom,
  type NodeSqliteHost,
} from "../testing/node-sqlite-host.function";

/*
 * The data layer over the fixture's sample world (`syncPull`, the push device, the outbox through
 * the contract) with the fakes of the four device services, on a real store file.
 */

const hosts: NodeSqliteHost[] = [];
afterEach(() => {
  for (const h of hosts.splice(0)) h.dispose();
});

/** Timers that never fire by themselves: a test that wants one fires it. */
const heldTimers = () => {
  const set: { fn: () => void; ms: number }[] = [];
  const timers: Timers = {
    set(fn, ms) {
      const entry = { fn, ms };
      set.push(entry);
      return () => {
        const i = set.indexOf(entry);
        if (i >= 0) set.splice(i, 1);
      };
    },
  };
  return { timers, set };
};

async function signedIn(role: string, nth = 0): Promise<{ api: OversightApi; officialId: string }> {
  const api = createFixtureOversightApi({ latencyMs: 0, authorityId: "auth_nysa" });
  const demo = api.demo;
  if (!demo) throw new Error("the fixture has a demo extension");
  const official = (await demo.listDemoOfficials()).filter((o) => o.role === role)[nth];
  if (!official) throw new Error(`no ${role}`);
  await demo.signInAs({ officialId: official.id, idempotencyKey: `sign-in-${role}-${nth}` });
  return { api, officialId: official.id };
}

function rig(api: OversightApi, options: { online?: boolean } = {}) {
  const host = createNodeSqliteHost();
  hosts.push(host);
  const secrets = createMemorySecrets();
  const push = createFakePush();
  const realtime = createFakeRealtime();
  const services: DeviceServices = {
    push,
    realtime,
    location: createFakeLocation(),
    files: createFakeDeviceFiles(),
    network: createFakeNetwork(options.online ?? true),
  };
  let ids = 0;
  const clock = { now: Date.parse("2026-11-14T08:00:00Z") };
  const deps: DataLayerDeps = {
    host,
    secrets,
    random: seededRandom(5),
    api,
    services,
    timers: heldTimers().timers,
    now: () => clock.now,
    unit: prng(9),
    newId: () => `id_${(ids += 1)}`,
    app: { appVersion: "0.1.0 (1)", locale: "en" },
  };
  return { host, secrets, push, realtime, services, deps, clock };
}

describe("the data layer", () => {
  it("keeps the inspector's day from the sync delta, and applies the next delta in place", async () => {
    const { api, officialId } = await signedIn("inspector", 1);
    const r = rig(api);
    const layer = await openDataLayer(officialId, r.deps);
    const first = await layer.sync();
    expect(first.reset).toBe(false);
    expect(first.upserts).toBeGreaterThan(0);
    const home = await api.getInspectorHome();
    const visits = await syncedRecords(layer.store.db, "visit");
    expect(visits.map((v) => v.id).sort()).toEqual(
      [...home.visits.map((s) => s.inspection.id), ...home.next.map((n) => n.id)].sort(),
    );
    const again = await layer.sync();
    expect(again).toMatchObject({ upserts: 0, removals: 0 });
    await layer.close();
    // The kept records survive a restart of the app.
    const reopened = await openDataLayer(officialId, r.deps);
    expect((await syncedRecords(reopened.store.db, "visit")).length).toBe(visits.length);
    await reopened.close();
  });

  it("sends a queued write through the contract with its own key", async () => {
    const { api, officialId } = await signedIn("head_of_licensing");
    const r = rig(api);
    const layer = await openDataLayer(officialId, r.deps);
    const view = await api.getMapAcademies();
    let academyId = "";
    for (const area of view.areas) {
      const page = await api.listMapAreaAcademies({ areaId: area.areaId, limit: 100 });
      const off = page.items.find((row) => !row.onMap);
      if (off) {
        academyId = off.academy.id;
        break;
      }
    }
    expect(academyId).not.toBe("");
    await layer.enqueue({
      recordKey: `academy:${academyId}`,
      call: "askForLocation",
      input: { academyId },
    });
    await layer.outbox.flush();
    expect(layer.outbox.snapshot().pending).toBe(0);
    await expect(layer.enqueue({ recordKey: "x", call: "signOut", input: {} })).rejects.toThrow(
      "cannot wait in the outbox",
    );
    await layer.close();
  });

  it("holds sign-out while anything waits, then stops pushes, ends the session and forgets the store", async () => {
    const { api, officialId } = await signedIn("inspector", 1);
    // No network: the change waits in the outbox.
    const r = rig(api, { online: false });
    const held = await openDataLayer(officialId, r.deps);
    const deviceId = await held.registerPush();
    expect(deviceId).toMatch(/^pd_/);
    await held.enqueue({
      recordKey: "visit:ins_today_4",
      call: "recordVisitEvents",
      input: { inspectionId: "ins_today_4", events: [] },
    });
    let signedOut = 0;
    const signOut = async () => {
      signedOut += 1;
      await api.signOut({ idempotencyKey: "sign-out" });
    };
    expect(await signOutAndForget(held, r.deps, signOut)).toEqual({ done: false, held: 1 });
    expect(signedOut).toBe(0);
    const item = held.outbox.snapshot().items[0];
    if (!item) throw new Error("expected the queued change");
    await held.outbox.discard(item.id);
    expect(await signOutAndForget(held, r.deps, signOut)).toEqual({ done: true });
    expect(signedOut).toBe(1);
    // The push device was stopped before the session ended.
    await expect(
      api.unregisterPushDevice({ deviceId: deviceId ?? "", idempotencyKey: "again" }),
    ).rejects.toMatchObject({ code: "unauthenticated" });
    expect(existsSync(r.host.path)).toBe(false);
    expect(r.secrets.values.has(DATABASE_KEY_NAME)).toBe(false);
  });

  it("keeps the store when the server refuses the sign-out", async () => {
    const { api, officialId } = await signedIn("inspector", 1);
    const r = rig(api);
    const layer = await openDataLayer(officialId, r.deps);
    await expect(
      signOutAndForget(layer, r.deps, async () => {
        throw new Error("no network");
      }),
    ).rejects.toThrow("no network");
    expect(r.secrets.values.has(DATABASE_KEY_NAME)).toBe(true);
    await layer.close();
  });

  it("turns a push into a poke of the change feed, and nothing else", async () => {
    const { api, officialId } = await signedIn("inspector", 1);
    const r = rig(api);
    const layer = await openDataLayer(officialId, r.deps);
    expect(r.realtime.running).toBe(true);
    r.push.deliver({ kind: "approval.requested", refresh: ["access", "session"] });
    r.push.deliver({ kind: "something.else", refresh: [] });
    r.push.deliver("not even an object");
    expect(r.realtime.pokes).toBe(1);
    await layer.close();
    expect(r.realtime.running).toBe(false);
  });
});

describe("the sync delta in the store", () => {
  it("writes a whole answer or none of it, removes what the server removed, and a reset replaces all", async () => {
    const { api } = await signedIn("inspector", 1);
    const real = await api.syncPull();
    const [a, b, ...rest] = real.upserts;
    if (!a || !b) throw new Error("the inspector has records to keep");
    const host = createNodeSqliteHost();
    hosts.push(host);
    const store = await openSecureStore({
      host,
      secrets: createMemorySecrets(),
      random: seededRandom(4),
      ownerId: "off_x",
    });
    const base = { hasMore: false, reset: false, serverNow: real.serverNow, retryAfterSeconds: 60 };
    const answers = [
      { ...base, cursor: "s1.1", upserts: [a, b, ...rest], removals: [] },
      { ...base, cursor: "s1.2", upserts: [], removals: [{ kind: a.kind, id: a.id }] },
      { ...base, cursor: "s1.3", upserts: [b], removals: [], reset: true },
    ];
    const asked: (string | undefined)[] = [];
    const pull = () =>
      pullChanges(
        store.db,
        async (q) => {
          asked.push(q?.sinceCursor);
          const next = answers.shift();
          if (!next) throw new Error("lost");
          return next;
        },
        () => 1,
      );
    const all = async () =>
      (await store.db.all("SELECT kind, id FROM sync_records ORDER BY kind, id")).map(
        (row) => `${String(row["kind"])}:${String(row["id"])}`,
      );
    await pull();
    expect((await all()).length).toBe(real.upserts.length);
    await pull();
    expect(await all()).not.toContain(`${a.kind}:${a.id}`);
    await pull();
    expect(await all()).toEqual([`${b.kind}:${b.id}`]);
    expect(asked).toEqual([undefined, "s1.1", "s1.2"]);
    // A pull that fails changes nothing.
    await expect(pull()).rejects.toThrow("lost");
    expect(await all()).toEqual([`${b.kind}:${b.id}`]);
    expect(await store.db.all("SELECT cursor FROM sync_state")).toEqual([{ cursor: "s1.3" }]);
    await store.close();
  });
});

describe("the file store", () => {
  it("keeps a camera file's bytes in the store with their SHA-256 and deletes the clear copy", async () => {
    const host = createNodeSqliteHost();
    hosts.push(host);
    const store = await openSecureStore({
      host,
      secrets: createMemorySecrets(),
      random: seededRandom(6),
      ownerId: "off_x",
    });
    let n = 0;
    const files = createFileStore(store.db, { newId: () => `file_${(n += 1)}`, now: () => 5 });
    const device = createFakeDeviceFiles();
    const bytes = new TextEncoder().encode("abc");
    device.put("file:///cache/photo.jpg", bytes);
    const kept = await files.importFrom(device, "file:///cache/photo.jpg", {
      name: "hall.jpg",
      contentType: "image/jpeg",
    });
    expect(kept.sha256).toBe("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
    expect(await device.exists("file:///cache/photo.jpg")).toBe(false);
    const read = await files.get(kept.id);
    expect(read?.bytes).toEqual(bytes);
    expect(await files.totalBytes()).toBe(3);
    await files.remove(kept.id);
    expect(await files.list()).toEqual([]);
    for (const bad of [
      { name: "x.jpg", contentType: "image/jpeg", bytes: new Uint8Array(0) },
      { name: "x.jpg", contentType: "not a type", bytes },
      { name: "../x.jpg", contentType: "image/jpeg", bytes },
      { name: "x.jpg", contentType: "image/jpeg", bytes: new Uint8Array(MAX_FILE_BYTES + 1) },
    ])
      await expect(files.put(bad)).rejects.toBeInstanceOf(FileStoreError);
    await store.close();
  });
});

describe("the device services", () => {
  it("reads a push as a known kind and the roots to read again, nothing more", () => {
    expect(
      parsePushMessage({
        kind: "case.updated",
        refresh: ["cases", "drop me please", 7],
        academy: "Falcons",
      }),
    ).toEqual({ kind: "case.updated", refresh: ["cases"] });
    expect(parsePushMessage({ kind: "case.updated" })).toBeNull();
    expect(parsePushMessage(null)).toBeNull();
  });

  it("answers a fresh fix only, and none without permission", async () => {
    const now = 1_000_000;
    const location = createFakeLocation({
      now: () => now,
      fixes: [
        { lng: 55.1, lat: 25.2, accuracyM: 12, at: now - 1_000 },
        { lng: 55.1, lat: 25.2, accuracyM: 12, at: now - 60_000 },
        { lng: 200, lat: 25.2, accuracyM: 12, at: now },
      ],
    });
    expect(await location.current()).toMatchObject({ lng: 55.1 });
    expect(await location.current()).toBeNull();
    expect(await location.current()).toBeNull();
    location.setPermission("denied");
    expect(await location.current()).toBeNull();
    expect(location.reads).toBe(3);
  });

  it("is offline only when the phone is sure", () => {
    expect(onlineOf({ isConnected: true, isInternetReachable: true })).toBe(true);
    expect(onlineOf({ isConnected: true })).toBe(true);
    expect(onlineOf({ isConnected: false })).toBe(false);
    expect(onlineOf({ isConnected: true, isInternetReachable: false })).toBe(false);
  });

  it("polls the change feed at the server's pace and asks at once when poked", async () => {
    const { api } = await signedIn("head_of_licensing");
    const t = heldTimers();
    let asked = 0;
    const realtime = createPollingRealtime({
      listChanges: (q) => {
        asked += 1;
        return api.listChanges(q);
      },
      timers: t.timers,
    });
    const batches: unknown[] = [];
    realtime.subscribe((b) => batches.push(b));
    realtime.start();
    await new Promise((resolve) => setTimeout(resolve, 5));
    expect(asked).toBe(1);
    expect(t.set.length).toBe(1);
    expect(t.set[0]?.ms).toBeGreaterThan(0);
    realtime.poke();
    await new Promise((resolve) => setTimeout(resolve, 5));
    expect(asked).toBe(2);
    realtime.stop();
    expect(t.set.length).toBe(0);
  });
});
