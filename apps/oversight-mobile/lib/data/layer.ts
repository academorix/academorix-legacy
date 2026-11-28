import type { OversightCalls } from "@academorix/oversight-api";

import type { DeviceFiles } from "../device/files";
import type { LocationService } from "../device/location";
import { registerForPush, type PushService } from "../device/push";
import type { Realtime } from "../device/realtime";
import { createOutbox, type Outbox } from "../outbox/outbox";
import { createOutboxRepo } from "../outbox/repo";
import {
  startOutboxRunner,
  type NetworkWatch,
  type OutboxRunner,
  type Timers,
} from "../outbox/runner";
import { isQueueableCall, sendThrough } from "../outbox/send";
import type { OutboxDraft, OutboxItem } from "../outbox/types";
import { pruneVisitJournal } from "../inspect/visit-store";
import { createFileStore, type FileStore } from "./file-store";
import type { RandomBytes, SecretStore } from "./key-vault";
import { text } from "./sql";
import { openSecureStore, wipeStore, type DatabaseHost, type SecureStore } from "./store";
import { pullChanges, type PullReport } from "./sync";

/*
 * THE DATA LAYER (M1): what the phone keeps and sends, opened for the signed-in official and
 * forgotten at sign-out. It joins the encrypted store, the outbox and its runner, the synced
 * records, the file store and the four device services (push, location, files, realtime), each
 * behind its interface: the phone's own on a device build, the fakes in the tests and the demo
 * (`lib/data/services.ts` chooses).
 *
 * Sign-out is held while the outbox holds anything (nothing the official did is lost); otherwise
 * the push device is stopped, the session is ended, and the store's file and key are deleted.
 */

export interface DeviceServices {
  push: PushService;
  location: LocationService;
  files: DeviceFiles;
  realtime: Realtime;
  network: NetworkWatch;
}

/** The calls the layer makes itself; the outbox reaches the rest through `sendThrough`. */
export type LayerApi = Pick<
  OversightCalls,
  "syncPull" | "registerPushDevice" | "unregisterPushDevice"
> &
  object;

export interface DataLayerDeps {
  host: DatabaseHost;
  secrets: SecretStore;
  random: RandomBytes;
  api: LayerApi;
  services: DeviceServices;
  timers: Timers;
  now: () => number;
  /** A number in [0, 1) for the back-off's jitter. */
  unit: () => number;
  /** Unique ids (items, keys, files). */
  newId: () => string;
  app: { appVersion: string; locale: string };
}

export interface DataLayer {
  readonly ownerId: string;
  readonly store: SecureStore;
  readonly outbox: Outbox;
  readonly files: FileStore;
  readonly services: DeviceServices;
  /** Queues a write of the contract for the outbox and sends it when it can. */
  enqueue(draft: OutboxDraft): Promise<OutboxItem>;
  /** Pulls the synced records now. */
  sync(): Promise<PullReport>;
  /** Registers this install for pushes when the official allowed them; answers the device id. */
  registerPush(): Promise<string | null>;
  close(): Promise<void>;
}

export class NotQueueableError extends Error {
  constructor(call: string) {
    super(`${call} cannot wait in the outbox.`);
    this.name = "NotQueueableError";
  }
}

const PUSH_DEVICE = "push_device";

export async function openDataLayer(ownerId: string, deps: DataLayerDeps): Promise<DataLayer> {
  const store = await openSecureStore({
    host: deps.host,
    secrets: deps.secrets,
    random: deps.random,
    ownerId,
  });
  const outbox = createOutbox({
    repo: createOutboxRepo(store.db),
    send: sendThrough(deps.api),
    now: deps.now,
    random: deps.unit,
    newId: deps.newId,
    newKey: deps.newId,
  });
  await outbox.init();
  const runner: OutboxRunner = startOutboxRunner(outbox, {
    timers: deps.timers,
    network: deps.services.network,
    now: deps.now,
  });
  const files = createFileStore(store.db, { newId: deps.newId, now: deps.now });
  const { realtime, push } = deps.services;
  // A push only says "ask again": the feed says what changed.
  const stopPush = push.onMessage(() => realtime.poke());
  realtime.start();

  let closed = false;
  return {
    ownerId,
    store,
    outbox,
    files,
    services: deps.services,

    async enqueue(draft) {
      if (!isQueueableCall(draft.call)) throw new NotQueueableError(draft.call);
      const item = await outbox.enqueue(draft);
      runner.kick();
      return item;
    },

    async sync() {
      const report = await pullChanges(store.db, (q) => deps.api.syncPull(q), deps.now);
      // A visit the phone no longer keeps, with nothing of it waiting, leaves no journal behind (M2).
      await pruneVisitJournal(store.db, outbox.snapshot().items);
      return report;
    },

    async registerPush() {
      const device = await registerForPush(push, (input) => deps.api.registerPushDevice(input), {
        ...deps.app,
        idempotencyKey: deps.newId(),
      });
      if (!device) return null;
      await store.db.run("INSERT OR REPLACE INTO meta (key, value) VALUES (?, ?)", [
        PUSH_DEVICE,
        device.deviceId,
      ]);
      return device.deviceId;
    },

    async close() {
      if (closed) return;
      closed = true;
      runner.stop();
      realtime.stop();
      stopPush();
      outbox.dispose();
      await store.close();
    },
  };
}

export type SignOutResult = { done: true } | { done: false; held: number };

/**
 * Signs out and forgets everything the phone kept. Held while the outbox holds anything; a sign-out
 * the server refused keeps the store as it was. Stopping the push device is best effort: the
 * server forgets a device whose session ended anyway.
 */
export async function signOutAndForget(
  layer: DataLayer,
  deps: Pick<DataLayerDeps, "host" | "secrets" | "api" | "newId">,
  signOut: () => Promise<void>,
): Promise<SignOutResult> {
  const pending = layer.outbox.snapshot().pending;
  if (pending > 0) return { done: false, held: pending };
  const rows = await layer.store.db.all("SELECT value FROM meta WHERE key = ?", [PUSH_DEVICE]);
  const row = rows[0];
  if (row) {
    try {
      await deps.api.unregisterPushDevice({
        deviceId: text(row, "value"),
        idempotencyKey: deps.newId(),
      });
    } catch {
      // The server forgets the device with the session.
    }
  }
  await signOut();
  await layer.close();
  await wipeStore(deps.host, deps.secrets);
  return { done: true };
}
