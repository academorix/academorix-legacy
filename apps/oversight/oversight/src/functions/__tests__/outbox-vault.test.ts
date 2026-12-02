import assert from "node:assert/strict";
import { test } from "node:test";

import {
  FOREIGN_UNSENT_DISCARDED,
  importDeviceKey,
  reportPendingEvents,
  stepUpIdOf,
  type DeviceAuditEvent,
  type VaultStorage,
} from "@academorix/oversight-api/device-vault";

import { VAULT_STORAGE_KEYS, openInspectorVault } from "../outbox-vault.function.ts";

/*
 * The discard's audit line over the inspector's three vaults (ACA-862, CTO ruling 27 Nov 2026): one user discard is
 * exactly one event, so exactly one audit line once it reaches the server. A notice discard's photos are covered by
 * the items' event; a discard that finds only another official's photos is audited once, by the blobs vault.
 */

const ELEVATED = {
  authLevel: "elevated" as const,
  stepUpUntil: "2026-11-27T12:10:00Z",
  serverNow: "2026-11-27T12:00:00Z",
  sessionId: "ses_vault_test",
};

const SECRET = "safeguarding note that never leaves the seal";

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

function phoneStorage(): VaultStorage & { map: Map<string, string> } {
  const map = new Map<string, string>();
  return {
    map,
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => void map.set(k, v),
    removeItem: (k) => void map.delete(k),
  };
}

/** Sends every pending event to a fake server that writes one audit line per event it takes. */
async function report(vault: ReturnType<typeof openInspectorVault>) {
  const lines: DeviceAuditEvent[] = [];
  const result = await reportPendingEvents(vault, async (event) => {
    if (!lines.some((l) => l.clientEventId === event.clientEventId)) lines.push(event);
  });
  return { result, lines };
}

test("a notice discard of another official's items and their photos is exactly one audit line", async () => {
  const storage = phoneStorage();
  const first = openInspectorVault(storage, await keyOf("o1"));
  await first.items.put("i1", { ownerId: "o1", note: SECRET });
  await first.items.put("i2", { ownerId: "o1", note: SECRET });
  await first.blobs.put("i1", { ownerId: "o1", data: "cGhvdG8=" });
  await first.blobs.put("i2", { ownerId: "o1", data: "cGhvdG8=" });

  const vault = openInspectorVault(storage, await keyOf("o2"));
  assert.deepEqual(vault.pendingEvents(), []);
  assert.equal(vault.discardOthers(ELEVATED), 2);

  // The photos went with the items, under the items' one event: the blobs vault did not audit.
  assert.equal(vault.blobs.othersWaiting(), 0);
  assert.equal(storage.map.has(VAULT_STORAGE_KEYS.blobs), false);
  const events = vault.pendingEvents();
  assert.equal(events.length, 1);
  const { clientEventId, ...rest } = events[0]!;
  assert.match(clientEventId, /^dev_[A-Za-z0-9_-]{22}$/);
  assert.deepEqual(rest, {
    event: FOREIGN_UNSENT_DISCARDED,
    actorId: "o2",
    stepUpId: stepUpIdOf(ELEVATED),
    count: 2,
    officialIds: ["o1"],
    deletionDay: "2026-11-27",
  });
  // Ids and counts only: no item content, no photo, no key.
  assert.equal(JSON.stringify(events).includes(SECRET), false);
  assert.equal(JSON.stringify(events).includes("cGhvdG8="), false);

  const { result, lines } = await report(vault);
  assert.deepEqual(result, { reported: 1, kept: 0 });
  assert.equal(lines.length, 1);
  assert.deepEqual(vault.pendingEvents(), []);

  // Nothing left: a second press queues nothing more.
  assert.equal(vault.discardOthers(ELEVATED), 0);
  assert.deepEqual(vault.pendingEvents(), []);
});

test("a discard that finds only another official's photos is audited once, by the blobs vault", async () => {
  const storage = phoneStorage();
  const first = openInspectorVault(storage, await keyOf("o1"));
  await first.blobs.put("p1", { ownerId: "o1", data: "cGhvdG8=" });

  const vault = openInspectorVault(storage, await keyOf("o2"));
  assert.equal(vault.discardOthers(ELEVATED), 0);
  assert.equal(vault.blobs.othersWaiting(), 0);
  const events = vault.pendingEvents();
  assert.equal(events.length, 1);
  assert.equal(events[0]!.count, 1);
  assert.deepEqual(events[0]!.officialIds, ["o1"]);
  const { result, lines } = await report(vault);
  assert.deepEqual(result, { reported: 1, kept: 0 });
  assert.equal(lines.length, 1);

  // The blobs vault on its own, the same: one discard, one line.
  await first.blobs.put("p2", { ownerId: "o1", data: "cGhvdG8=" });
  const again = openInspectorVault(storage, await keyOf("o2"));
  assert.equal(again.blobs.discardOthers(ELEVATED), 1);
  assert.equal(again.pendingEvents().length, 1);
  assert.equal((await report(again)).lines.length, 1);
  assert.deepEqual(again.pendingEvents(), []);
});

test("a refused discard queues no line, and another official never reports one", async () => {
  const storage = phoneStorage();
  const first = openInspectorVault(storage, await keyOf("o1"));
  await first.items.put("i1", { ownerId: "o1", note: SECRET });
  await first.blobs.put("i1", { ownerId: "o1", data: "cGhvdG8=" });

  const vault = openInspectorVault(storage, await keyOf("o2"));
  assert.throws(() => vault.discardOthers(null), { name: "DeviceVaultError" });
  assert.deepEqual(vault.pendingEvents(), []);
  assert.equal(vault.items.othersWaiting(), 1);
  assert.equal(vault.blobs.othersWaiting(), 1);

  assert.equal(vault.discardOthers(ELEVATED), 1);
  const third = openInspectorVault(storage, await keyOf("o3"));
  assert.deepEqual(third.pendingEvents(), []);
  assert.equal(vault.pendingEvents().length, 1);
});
