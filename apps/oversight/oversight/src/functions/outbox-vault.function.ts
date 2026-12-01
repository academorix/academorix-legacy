import {
  DEVICE_OUTBOX_STORAGE_KEY,
  openDeviceOutbox,
  rekeyDeviceOutbox,
  type DeviceAuditEvent,
  type DeviceKey,
  type DeviceOutbox,
  type OthersOnDevice,
  type StepUpProof,
  type VaultStorage,
} from "@academorix/oversight-api/device-vault";

import type { OutboxItem } from "./outbox.function.ts";
import { foreignUnsentDaysOf, planOwnerPurge } from "./outbox-purge.function.ts";
import { META, type BlobRecord, type OutboxStore } from "./outbox-store.function.ts";
import type { PackRecord } from "./visit-pack.function.ts";

/*
 * The inspector's one outbox: the engine (`outbox-engine.ts`: order, retry with backoff, replay under the item's own
 * key) over the encrypted device vault (`@academorix/oversight-api/device-vault`, IN-7). Inspection data can carry
 * safeguarding notes, so nothing of it is kept in the clear: every item, photo, visit pack and small fact is sealed
 * one entry at a time with AES-256-GCM under the key the server gives the signed-in official, and storage sees
 * ciphertext and the few fields that sort it (an opaque id, the key id, the official id, when it was sealed).
 *
 * Three vaults, one storage key each, so a photo never has to be rewritten with every change of an item's state:
 *
 *   items   the outbox items, by item id (`DEVICE_OUTBOX_STORAGE_KEY`: what the shared-phone notice counts)
 *   blobs   the photos' bytes with their SHA-256, by item id
 *   facts   the visit packs, the kept day, the answer ledger, the sequence counter; by a hash of their name, so
 *           storage does not even see which visit a pack is for. Nobody waits for another official's facts: they
 *           go the moment someone else opens the vault (`keepOthers: false`)
 *
 * Another official's items and photos stay sealed (this official cannot open, send or even tell them apart) until
 * their owner signs in again, or until the authority's `foreignUnsentMaxDays` (at most 14 days) has passed since they
 * were sealed; then the sweep deletes them unread.
 *
 * A discard of another official's work is audited once (ACA-862, CTO ruling 27 Nov 2026): one user discard is exactly
 * one event, ids and counts only. The items' event covers the photos that go with them (the blobs vault does not
 * audit then); a discard that finds only another official's photos is audited once, by the blobs vault. The events
 * wait on the device (`pendingEvents`) until the official who discarded is online (`reportPendingEvents`).
 *
 * A write that storage refuses (full, blocked) leaves the vault keeping what it holds for this page only: the store
 * says so once (`onNotKept`), and the engine stops claiming that the queue is kept. It is never written in the clear
 * instead.
 */

/** The storage keys of the three vaults. */
export const VAULT_STORAGE_KEYS = {
  items: DEVICE_OUTBOX_STORAGE_KEY,
  blobs: `${DEVICE_OUTBOX_STORAGE_KEY}.blobs`,
  facts: `${DEVICE_OUTBOX_STORAGE_KEY}.facts`,
} as const;

/** The vault of the signed-in official on this device. */
export interface InspectorVault {
  readonly officialId: string;
  readonly items: DeviceOutbox;
  readonly blobs: DeviceOutbox;
  readonly facts: DeviceOutbox;
  /** Whether what the vault holds reaches storage (false: storage refused a write, or there is none). */
  readonly persisted: boolean;
  /** What the official is told about another official's items on this device (IN-6). */
  others(): OthersOnDevice;
  /**
   * Deletes another official's items and photos from this device, unread, inside a step-up window the server
   * answered (`step_up_required` otherwise). Answers how many items went. Queues exactly one audit event when
   * anything went: the items' (covering their photos), or the photos' when only photos were left.
   */
  discardOthers(proof: StepUpProof | null | undefined): number;
  /** The signed-in official's own discard events still to report, oldest first (one per discard). */
  pendingEvents(): DeviceAuditEvent[];
  /** Drops an event once the server has it (or answered that it never will). */
  settleEvent(clientEventId: string): void;
}

/**
 * After the server rotated the official's key: re-seals what the three vaults hold under the retired key
 * (`InspectorDeviceKey.previous`) under the new one, before the vault is opened, so the items, their
 * photos, the packs and the sequence counter all carry on. Answers how many entries were re-sealed.
 */
export async function rekeyInspectorVault(
  storage: VaultStorage | null,
  previous: DeviceKey,
  current: DeviceKey,
): Promise<number> {
  let count = 0;
  for (const storageKey of Object.values(VAULT_STORAGE_KEYS))
    count += await rekeyDeviceOutbox(storage, previous, current, { storageKey });
  return count;
}

export function openInspectorVault(
  storage: VaultStorage | null,
  key: DeviceKey,
  options: { now?: () => Date } = {},
): InspectorVault {
  const open = (storageKey: string, keepOthers = true) =>
    openDeviceOutbox(storage, key, {
      storageKey,
      keepOthers,
      ...(options.now ? { now: options.now } : {}),
    });
  const items = open(VAULT_STORAGE_KEYS.items);
  const blobs = open(VAULT_STORAGE_KEYS.blobs);
  const facts = open(VAULT_STORAGE_KEYS.facts, false);
  return {
    officialId: key.officialId,
    items,
    blobs,
    facts,
    get persisted() {
      return items.persisted && blobs.persisted && facts.persisted;
    },
    others: () => items.others(),
    discardOthers(proof) {
      // The items first: it throws `step_up_required` before anything is deleted. Their event covers the photos
      // that go with them; only a discard that finds photos alone is audited by the blobs vault.
      const count = items.discardOthers(proof);
      blobs.discardOthers(proof, { audit: count === 0 });
      return count;
    },
    pendingEvents() {
      // The vaults share one events key in storage; with none, each keeps its own in memory.
      const seen = new Set<string>();
      const out: DeviceAuditEvent[] = [];
      for (const event of [...items.pendingEvents(), ...blobs.pendingEvents()])
        if (!seen.has(event.clientEventId)) {
          seen.add(event.clientEventId);
          out.push(event);
        }
      return out;
    },
    settleEvent(clientEventId) {
      items.settleEvent(clientEventId);
      blobs.settleEvent(clientEventId);
    },
  };
}

/** An item, photo or fact sealed under another official's key never comes out of this store. */
const sameOwner = (vault: InspectorVault, ownerId: string) => vault.officialId === ownerId;

/** A fact's entry id: the SHA-256 of its name, so storage does not see a visit id or a key name. */
async function factId(name: string): Promise<string> {
  const digest = await globalThis.crypto.subtle.digest("SHA-256", new TextEncoder().encode(name));
  let hex = "";
  for (const b of new Uint8Array(digest)) hex += b.toString(16).padStart(2, "0");
  return `f_${hex.slice(0, 40)}`;
}

interface Fact {
  name: string;
  value: unknown;
}

interface SealedBlob {
  ownerId: string;
  sha256: string;
  type: string;
  /** The bytes, base64. */
  data: string;
}

function bytesToBase64(bytes: Uint8Array): string {
  let bin = "";
  const step = 0x8000;
  for (let i = 0; i < bytes.length; i += step)
    bin += String.fromCharCode(...bytes.subarray(i, i + step));
  return btoa(bin);
}

function base64ToBytes(text: string): Uint8Array<ArrayBuffer> {
  const bin = atob(text);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) out[i] = bin.charCodeAt(i);
  return out;
}

const PACK = "pack:";
const META_PREFIX = "meta:";
const SEQ = "seq";

/** What of `navigator.locks` the sequence counter uses; a fake stands in for it in tests. */
export interface SeqLocks {
  request(name: string, callback: () => Promise<number>): Promise<number>;
}

/** The lock the official's tabs take to read and write the sequence counter as one. */
export const seqLockName = (officialId: string) => `academorix-oversight-outbox-seq:${officialId}`;

/**
 * The engine's store over the vault. `onNotKept` is called once, the first time storage refuses a write (the vault
 * then keeps what it holds for this page only): the host tells the engine (`storageLost`). `locks` (the browser's
 * Web Locks) makes the counter's read and write one step across the official's tabs, as IndexedDB's read-write
 * transaction did, so two tabs never give the same number; with none, numbers are given one at a time on this page.
 */
export function vaultStore(
  vault: InspectorVault,
  options: { onNotKept?: () => void; locks?: SeqLocks } = {},
): OutboxStore {
  let claimed = vault.persisted;
  /** After every write: the first refusal is told, once. */
  const checked = () => {
    if (claimed && !vault.persisted) {
      claimed = false;
      options.onNotKept?.();
    }
  };
  let seqTop = -1;
  let seqChain: Promise<unknown> = Promise.resolve();

  const facts = async <T>(prefix: string): Promise<{ id: string; fact: Fact & { value: T } }[]> =>
    (await vault.facts.list<Fact & { value: T }>())
      .filter((e) => e.value && typeof e.value.name === "string" && e.value.name.startsWith(prefix))
      .map((e) => ({ id: e.id, fact: e.value }));
  const putFact = async (name: string, value: unknown) => {
    await vault.facts.put(await factId(name), { name, value } satisfies Fact);
    checked();
  };
  const getFact = async <T>(name: string): Promise<T | undefined> =>
    (await vault.facts.get<Fact>(await factId(name)))?.value as T | undefined;
  const removeFact = async (name: string) => {
    vault.facts.remove(await factId(name));
    checked();
  };
  const ownItems = async (): Promise<OutboxItem[]> =>
    (await vault.items.list<OutboxItem>())
      .map((e) => e.value)
      .filter((i) => i && i.ownerId === vault.officialId);
  /** Reads the sealed counter and writes the next number; run one at a time (see `nextSeq`). */
  const allocateSeq = async (): Promise<number> => {
    // Never below a number given before, on this page, in another tab (the sealed counter) or to a stored item.
    if (seqTop < 0) seqTop = (await ownItems()).reduce((m, i) => Math.max(m, i.seq), 0);
    const counter = (await getFact<number>(SEQ)) ?? 0;
    seqTop = Math.max(seqTop, typeof counter === "number" ? counter : 0) + 1;
    await vault.facts.put(await factId(SEQ), { name: SEQ, value: seqTop } satisfies Fact);
    // A refused write is told by the next write the engine makes, not by the number it waits for.
    return seqTop;
  };

  return {
    async load(ownerId) {
      if (!sameOwner(vault, ownerId)) return { items: [], seq: 0 };
      const items = (await ownItems()).sort((a, b) => a.seq - b.seq);
      const counter = (await getFact<number>(SEQ)) ?? 0;
      return { items, seq: Math.max(counter, items.at(-1)?.seq ?? 0) };
    },
    async putItems(list) {
      for (const item of list)
        if (sameOwner(vault, item.ownerId)) await vault.items.put(item.id, item);
      checked();
    },
    async deleteItems(ids) {
      for (const id of ids) vault.items.remove(id);
      checked();
    },
    nextSeq() {
      // Sealing is asynchronous, so the counter's read and write are not one step by themselves: one at a time on
      // this page, and inside the official's lock across tabs.
      const { locks } = options;
      const run = () =>
        locks ? locks.request(seqLockName(vault.officialId), allocateSeq) : allocateSeq();
      const next = seqChain.then(run, run);
      seqChain = next.catch(() => undefined);
      return next;
    },

    async putBlob(record: BlobRecord) {
      if (!sameOwner(vault, record.ownerId)) return;
      const sealed: SealedBlob = {
        ownerId: record.ownerId,
        sha256: record.sha256,
        type: record.blob.type,
        data: bytesToBase64(new Uint8Array(await record.blob.arrayBuffer())),
      };
      await vault.blobs.put(record.id, sealed);
      checked();
    },
    async getBlob(id, ownerId) {
      if (!sameOwner(vault, ownerId)) return undefined;
      const found = await vault.blobs.get<SealedBlob>(id);
      if (!found || found.ownerId !== ownerId) return undefined;
      return {
        id,
        ownerId,
        sha256: found.sha256,
        blob: new Blob([base64ToBytes(found.data)], { type: found.type }),
      };
    },
    async deleteBlobs(ids) {
      for (const id of ids) vault.blobs.remove(id);
      checked();
    },

    async putPack(pack: PackRecord) {
      if (sameOwner(vault, pack.ownerId)) await putFact(`${PACK}${pack.inspectionId}`, pack);
    },
    async getPack(ownerId, inspectionId) {
      if (!sameOwner(vault, ownerId)) return undefined;
      return getFact<PackRecord>(`${PACK}${inspectionId}`);
    },
    async listPacks(ownerId) {
      if (!sameOwner(vault, ownerId)) return [];
      return (await facts<PackRecord>(PACK)).map((f) => f.fact.value);
    },
    async deletePacks(ownerId, ids) {
      if (!sameOwner(vault, ownerId)) return;
      for (const id of ids) vault.facts.remove(await factId(`${PACK}${id}`));
      checked();
    },

    getMeta: <T>(key: string) => getFact<T>(`${META_PREFIX}${key}`),
    setMeta: (key, value) => putFact(`${META_PREFIX}${key}`, value),
    deleteMeta: (key) => removeFact(`${META_PREFIX}${key}`),

    async clearOwner(ownerId) {
      if (!sameOwner(vault, ownerId)) return;
      for (const { id } of await facts(PACK)) vault.facts.remove(id);
      for (const { id, fact } of await facts(META_PREFIX))
        if (fact.name.endsWith(`:${ownerId}`)) vault.facts.remove(id);
      const plan = planOwnerPurge(
        {
          items: await ownItems(),
          blobs: vault.blobs.ids().map((id) => ({ id, ownerId })),
        },
        ownerId,
      );
      for (const id of plan.itemIds) vault.items.remove(id);
      for (const id of plan.blobIds) vault.blobs.remove(id);
      checked();
    },
    async clearOthers(ownerId) {
      if (!sameOwner(vault, ownerId)) return;
      // Another official's facts went when the vault opened; their items and photos go at the authority's limit.
      const days = foreignUnsentDaysOf(await getFact(`${META_PREFIX}${META.foreignUnsentMaxDays}`));
      vault.facts.sweepOthers(0);
      vault.items.sweepOthers(days);
      vault.blobs.sweepOthers(days);
      checked();
    },
  };
}
