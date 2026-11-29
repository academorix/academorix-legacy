import type { AuthLevel, StepUpPurpose } from "../contracts/auth";
import type { DeviceAuditEvent, InspectorDeviceKey } from "../contracts/field";
import { sha256Hex } from "../core/sha256";

export type { DeviceAuditEvent } from "../contracts/field";

/*
 * The inspector's offline outbox, encrypted at rest (IN-7, spec "Offline").
 *
 * What the device keeps while it has no connection (answers, findings, notes, the report) is
 * sealed one entry at a time with AES-256-GCM under the key the server gives the signed-in official
 * (`getInspectorDeviceKey`). The key is imported non-extractable and held in memory only; storage
 * sees ciphertext and the few fields needed to sort it (id, key id, official id, when it was
 * sealed). Those fields are bound into the seal as additional data, so changing any of them makes
 * the entry unreadable rather than someone else's.
 *
 * A shared tablet may hold entries another official sealed. They stay sealed (this official's key
 * cannot open them) and wait for their owner to sign in and send them, but never longer than
 * `OTHER_OFFICIAL_MAX_AGE_DAYS`: past it a sweep deletes them.
 *
 * The server rotates an official's key every 30 days (services/oversight, ACA-860). For 14 days after a
 * rotation it hands the retired key beside the new one (`InspectorDeviceKey.previous`), and the device
 * re-seals the official's own entries under the new key (`rekeyDeviceOutbox`), keeping each entry's id
 * and sealing time, so a rotation never strands an unsent visit. The retired key is then dropped.
 *
 * On a shared phone the signed-in official is told (IN-6): how many items of another official wait,
 * that only their owner can send them by signing in on this phone, and the day they are deleted
 * (`othersOnDevice`). The official may discard them sooner, never read or send them, and only
 * within a step-up window (`discardOthers`, purpose `DISCARD_OTHERS_STEP_UP`): the server's own
 * answer (`authLevel`, `stepUpUntil` of the session) decides, never a flag of the screen.
 *
 * A discard that deleted anything queues exactly one audit event (ACA-862,
 * `inspection.foreign_unsent.discarded`): who discarded, the step-up's id, how many, whose and the
 * day, never an item. Only the official who discarded reports it, when the device is next online
 * (`reportPendingEvents` with the `reportDeviceEvent` call); a failed send keeps it for next time.
 *
 * Plain WebCrypto (`crypto.subtle`): the browser, the native webview and Node 20+.
 */

/** The envelope's version, part of the additional data. */
export const DEVICE_VAULT_VERSION = 1;
/** How long an entry sealed by another official is kept on this device. */
export const OTHER_OFFICIAL_MAX_AGE_DAYS = 14;
/** The storage key the outbox is kept under. */
export const DEVICE_OUTBOX_STORAGE_KEY = "academorix.oversight.outbox.v1";
/** Where the device keeps its audit events until it is online: ids, a count and a day, no content. */
export const DEVICE_EVENTS_STORAGE_KEY = "academorix.oversight.device-events.v1";
/** The audit event a discard of another official's items queues (ACA-862). */
export const FOREIGN_UNSENT_DISCARDED = "inspection.foreign_unsent.discarded" as const;

const DAY_MS = 86_400_000;
const AAD_PREFIX = "academorix.oversight.outbox";

/** One entry as storage holds it: ciphertext and the fields that sort it, never the content. */
export interface SealedEntry {
  v: typeof DEVICE_VAULT_VERSION;
  id: string;
  keyId: string;
  officialId: string;
  /** ISO time it was sealed; the age limit for another official's entries counts from it. */
  sealedAt: string;
  /** 12 random bytes, base64url. */
  iv: string;
  /** AES-GCM ciphertext with its tag, base64url. */
  data: string;
}

/** The server's key, imported for this session. The raw bytes are not kept. */
export interface DeviceKey {
  readonly keyId: string;
  readonly officialId: string;
  readonly expiresAt: string;
  readonly cryptoKey: CryptoKey;
}

export type DeviceVaultErrorCode =
  /** The entry was sealed under another key or by another official. */
  | "other_key"
  /** The entry was changed, cut short or is not an entry at all. */
  | "unreadable"
  /** The platform has no WebCrypto. Nothing is kept unencrypted instead. */
  | "no_crypto"
  /** Discarding another official's items needs a step-up first (`DISCARD_OTHERS_STEP_UP`). */
  | "step_up_required";

export class DeviceVaultError extends Error {
  readonly code: DeviceVaultErrorCode;
  constructor(code: DeviceVaultErrorCode, message: string) {
    super(message);
    this.name = "DeviceVaultError";
    this.code = code;
  }
}

/** The part of `Storage` the outbox needs (localStorage, or a map in tests). */
export interface VaultStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

function subtle(): SubtleCrypto {
  const s = (globalThis as { crypto?: Crypto }).crypto?.subtle;
  if (!s) throw new DeviceVaultError("no_crypto", "This device cannot encrypt its outbox.");
  return s;
}

function toBase64Url(bytes: Uint8Array): string {
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
}

function fromBase64Url(text: string): Uint8Array<ArrayBuffer> {
  if (!/^[A-Za-z0-9_-]*$/.test(text)) throw new DeviceVaultError("unreadable", "Not base64url.");
  const pad = text.length % 4 === 0 ? "" : "=".repeat(4 - (text.length % 4));
  const bin = atob(text.replaceAll("-", "+").replaceAll("_", "/") + pad);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) out[i] = bin.charCodeAt(i);
  return out;
}

function additionalData(e: Pick<SealedEntry, "id" | "keyId" | "officialId" | "sealedAt">) {
  return new TextEncoder().encode(
    [AAD_PREFIX, `v${DEVICE_VAULT_VERSION}`, e.id, e.keyId, e.officialId, e.sealedAt].join("|"),
  );
}

async function importRaw(
  keyId: string,
  key: string,
  officialId: string,
  expiresAt: string,
): Promise<DeviceKey> {
  const raw = fromBase64Url(key);
  if (raw.length !== 32)
    throw new DeviceVaultError("unreadable", "The device key is not 32 bytes.");
  const cryptoKey = await subtle().importKey("raw", raw, { name: "AES-GCM" }, false, [
    "encrypt",
    "decrypt",
  ]);
  raw.fill(0);
  return { keyId, officialId, expiresAt, cryptoKey };
}

/** Imports the server's key for this session: AES-GCM, non-extractable, encrypt and decrypt only. */
export function importDeviceKey(given: InspectorDeviceKey): Promise<DeviceKey> {
  return importRaw(given.keyId, given.key, given.officialId, given.expiresAt);
}

/**
 * Imports the key the server's last rotation retired, handed beside the current one for 14 days
 * (`previous`), the same way: non-extractable, in memory only. `null` when the answer has none. It is
 * used once, to re-seal what the device still holds under it (`rekeyDeviceOutbox`), never to seal.
 */
export async function importPreviousDeviceKey(
  given: InspectorDeviceKey,
): Promise<DeviceKey | null> {
  const previous = given.previous;
  if (!previous || previous.keyId === given.keyId) return null;
  return importRaw(previous.keyId, previous.key, given.officialId, previous.retiredAt);
}

/** Seals one entry under the session's key. */
export async function sealEntry(
  key: DeviceKey,
  id: string,
  value: unknown,
  now: Date = new Date(),
): Promise<SealedEntry> {
  const iv = new Uint8Array(12);
  globalThis.crypto.getRandomValues(iv);
  const head = { id, keyId: key.keyId, officialId: key.officialId, sealedAt: now.toISOString() };
  const plain = new TextEncoder().encode(JSON.stringify(value));
  const cipher = await subtle().encrypt(
    { name: "AES-GCM", iv, additionalData: additionalData(head) },
    key.cryptoKey,
    plain,
  );
  return {
    v: DEVICE_VAULT_VERSION,
    ...head,
    iv: toBase64Url(iv),
    data: toBase64Url(new Uint8Array(cipher)),
  };
}

/** Whether this session's key is the one an entry was sealed under. */
export const isOwnEntry = (key: DeviceKey, entry: SealedEntry) =>
  entry.keyId === key.keyId && entry.officialId === key.officialId;

/** Opens one entry. `other_key` for another key or official, `unreadable` for a changed entry. */
export async function openEntry<T = unknown>(key: DeviceKey, entry: SealedEntry): Promise<T> {
  if (!isSealedEntry(entry)) throw new DeviceVaultError("unreadable", "Not an outbox entry.");
  if (!isOwnEntry(key, entry))
    throw new DeviceVaultError("other_key", "The entry was sealed under another key.");
  let plain: ArrayBuffer;
  try {
    plain = await subtle().decrypt(
      { name: "AES-GCM", iv: fromBase64Url(entry.iv), additionalData: additionalData(entry) },
      key.cryptoKey,
      fromBase64Url(entry.data),
    );
  } catch (error) {
    if (error instanceof DeviceVaultError && error.code === "no_crypto") throw error;
    throw new DeviceVaultError("unreadable", "The entry was changed or cut short.");
  }
  return JSON.parse(new TextDecoder().decode(plain)) as T;
}

/** The shape check of a stored entry (storage is not trusted to hold what was written). */
export function isSealedEntry(value: unknown): value is SealedEntry {
  if (!value || typeof value !== "object") return false;
  const e = value as Record<string, unknown>;
  return (
    e.v === DEVICE_VAULT_VERSION &&
    ["id", "keyId", "officialId", "sealedAt", "iv", "data"].every(
      (k) => typeof e[k] === "string" && (e[k] as string).length > 0,
    ) &&
    !Number.isNaN(Date.parse(e.sealedAt as string))
  );
}

/**
 * Sorts stored entries for the signed-in official: entries another official sealed more than
 * `maxAgeDays` ago are dropped (never more than `OTHER_OFFICIAL_MAX_AGE_DAYS`; `0` drops every
 * entry of another official), as is anything that is not an entry. The official's own entries are
 * never dropped by age (they are the visit's record until sent).
 */
export function sweepEntries(
  entries: readonly unknown[],
  officialId: string,
  now: Date = new Date(),
  maxAgeDays: number = OTHER_OFFICIAL_MAX_AGE_DAYS,
): { kept: SealedEntry[]; dropped: number } {
  const days = Math.min(OTHER_OFFICIAL_MAX_AGE_DAYS, Math.max(0, maxAgeDays));
  const cutoff = now.getTime() - days * DAY_MS;
  const kept: SealedEntry[] = [];
  let dropped = 0;
  for (const e of entries) {
    if (!isSealedEntry(e)) dropped += 1;
    else if (e.officialId !== officialId && (days === 0 || Date.parse(e.sealedAt) < cutoff))
      dropped += 1;
    else kept.push(e);
  }
  return { kept, dropped };
}

/** What the signed-in official is told about another official's items on this device (IN-6). */
export interface OthersOnDevice {
  /** How many entries of another official wait sealed. */
  count: number;
  /** How many officials they belong to. Never who: the device does not say. */
  officials: number;
  /** ISO time the oldest was sealed, or `null` when none wait. */
  oldestSealedAt: string | null;
  /** ISO time the oldest is deleted by the sweep, or `null` when none wait. */
  deletesAt: string | null;
}

/** Why the discard asks for a step-up: removing another official's records from a device. */
export const DISCARD_OTHERS_STEP_UP: StepUpPurpose = "security_setting";

/** The session's own step-up state, as the server answered it (`session.auth`). */
export interface StepUpProof {
  authLevel: AuthLevel;
  stepUpUntil: string | null;
  /** The server's clock of that answer; the window is read in it, not the device's clock. */
  serverNow: string;
  /** The session's own handle (`auth.sessionId`). Only its digest leaves the device (`stepUpIdOf`). */
  sessionId?: string;
}

/** Whether a session's answer allows the discard now: elevated, and the window not over. */
export function stepUpCounts(proof: StepUpProof | null | undefined): boolean {
  if (!proof || proof.authLevel !== "elevated" || !proof.stepUpUntil) return false;
  const until = Date.parse(proof.stepUpUntil);
  const now = Date.parse(proof.serverNow);
  return !Number.isNaN(until) && !Number.isNaN(now) && until > now;
}

/**
 * The id of the step-up a proof shows: `stp_` and 32 hex digits of the session's handle and the end
 * of its window. A new step-up moves the window's end, so each has its own id; the server can work
 * it out from its own session, and the handle itself (which revokes the session) never leaves.
 */
export function stepUpIdOf(proof: StepUpProof): string {
  const text = `academorix.oversight.step-up|${proof.sessionId ?? ""}|${proof.stepUpUntil ?? ""}`;
  return `stp_${sha256Hex(new TextEncoder().encode(text)).slice(0, 32)}`;
}

/** A new event id made on the device: `dev_` and 16 random bytes as base64url. */
function newClientEventId(): string {
  const bytes = new Uint8Array(16);
  globalThis.crypto.getRandomValues(bytes);
  return `dev_${toBase64Url(bytes)}`;
}

/** The day of the server's answer (its own offset), else the device's UTC day. */
function dayOf(serverNow: string, fallback: Date): string {
  return /^\d{4}-\d{2}-\d{2}/.test(serverNow)
    ? serverNow.slice(0, 10)
    : fallback.toISOString().slice(0, 10);
}

/** The shape check of a stored event (storage is not trusted to hold what was written). */
function isDeviceAuditEvent(value: unknown): value is DeviceAuditEvent {
  if (!value || typeof value !== "object") return false;
  const e = value as Record<string, unknown>;
  return (
    e.event === FOREIGN_UNSENT_DISCARDED &&
    ["clientEventId", "actorId", "stepUpId", "deletionDay"].every(
      (k) => typeof e[k] === "string" && (e[k] as string).length > 0,
    ) &&
    typeof e.count === "number" &&
    Array.isArray(e.officialIds) &&
    e.officialIds.every((id) => typeof id === "string")
  );
}

/** Sums up the entries of another official among stored entries (already swept). */
export function othersOnDevice(
  entries: readonly SealedEntry[],
  officialId: string,
): OthersOnDevice {
  const others = entries.filter((e) => e.officialId !== officialId);
  if (!others.length) return { count: 0, officials: 0, oldestSealedAt: null, deletesAt: null };
  const oldest = others.reduce((a, b) =>
    Date.parse(a.sealedAt) <= Date.parse(b.sealedAt) ? a : b,
  );
  return {
    count: others.length,
    officials: new Set(others.map((e) => e.officialId)).size,
    oldestSealedAt: oldest.sealedAt,
    deletesAt: new Date(
      Date.parse(oldest.sealedAt) + OTHER_OFFICIAL_MAX_AGE_DAYS * DAY_MS,
    ).toISOString(),
  };
}

/** The outbox on this device for the signed-in official. */
export interface DeviceOutbox {
  /** Seals and keeps an entry; an entry with the same id is replaced. */
  put(id: string, value: unknown): Promise<void>;
  /** The official's own entries, opened, oldest first. An entry that will not open is dropped. */
  list<T = unknown>(): Promise<{ id: string; sealedAt: string; value: T }[]>;
  /** One of the official's own entries, opened, or `undefined`. An entry that will not open is dropped. */
  get<T = unknown>(id: string): Promise<T | undefined>;
  /** The ids of the official's own entries, without opening them. */
  ids(): string[];
  /** Removes an entry once the server has it. */
  remove(id: string): void;
  /**
   * Drops another official's entries sealed more than `maxAgeDays` ago (an authority's limit, never
   * longer than `OTHER_OFFICIAL_MAX_AGE_DAYS`; `0` drops them all). The same rule as the sweep on
   * open, with a shorter limit: no step-up, since it only ever deletes sooner. Answers how many went.
   */
  sweepOthers(maxAgeDays: number): number;
  /** How many entries of another official wait sealed on this device. */
  othersWaiting(): number;
  /** What the official is told about them: count, how many officials, when they are deleted. */
  others(): OthersOnDevice;
  /**
   * Deletes every entry of another official from this device, unread. Throws
   * `step_up_required` unless the session's answer shows a step-up that still counts. Answers how
   * many were deleted. The official's own entries stay. When any were deleted, queues exactly one
   * audit event (`pendingEvents`) before deleting them, unless `audit: false`: a discard that is
   * part of another one already audited (the photos of a notice discard, whose items' event covers
   * them), so one user discard is never more than one line.
   */
  discardOthers(proof: StepUpProof | null | undefined, options?: { audit?: boolean }): number;
  /** The signed-in official's own audit events still to report, oldest first. */
  pendingEvents(): DeviceAuditEvent[];
  /** Drops an audit event once the server has it (or answered that it never will). */
  settleEvent(clientEventId: string): void;
  /** Whether the entries reach storage (false: blocked storage, they last for this page). */
  readonly persisted: boolean;
  /** Deletes the whole outbox from the device (the account's erase, a reset of the device). */
  forget(): void;
}

/**
 * Re-seals the official's own entries sealed under `previous` (the key the server's last rotation
 * retired) under `current`, keeping each entry's id and sealing time, so the order of what waits and
 * the age rules are unchanged. Entries of another official, entries already under `current` and entries
 * that will not open under `previous` are left as they are; an entry `current` has already written
 * under the same id meanwhile wins over the old one. Nothing is written unencrypted at any point.
 * Answers how many entries were re-sealed; with no storage, blocked storage or another official's
 * keys, nothing is done.
 */
export async function rekeyDeviceOutbox(
  storage: VaultStorage | null,
  previous: DeviceKey,
  current: DeviceKey,
  options: { storageKey?: string } = {},
): Promise<number> {
  if (!storage) return 0;
  if (previous.officialId !== current.officialId || previous.keyId === current.keyId) return 0;
  const storageKey = options.storageKey ?? DEVICE_OUTBOX_STORAGE_KEY;
  const read = (): unknown[] => {
    try {
      const raw = storage.getItem(storageKey);
      const parsed: unknown = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  };
  const underPrevious = (e: unknown): e is SealedEntry =>
    isSealedEntry(e) && isOwnEntry(previous, e);

  const resealed = new Map<string, { from: SealedEntry; to: SealedEntry }>();
  for (const e of read()) {
    if (!underPrevious(e)) continue;
    try {
      const value = await openEntry(previous, e);
      const to = await sealEntry(current, e.id, value, new Date(e.sealedAt));
      resealed.set(e.id, { from: e, to });
    } catch (error) {
      if (error instanceof DeviceVaultError && error.code === "no_crypto") throw error;
      // An entry that will not open under the old key stays as it is: never guessed, never dropped here.
    }
  }
  if (!resealed.size) return 0;

  // Merged into what storage holds NOW, so a write made meanwhile is kept.
  const now = read();
  const ownIds = new Set(
    now
      .filter((e): e is SealedEntry => isSealedEntry(e) && isOwnEntry(current, e))
      .map((e) => e.id),
  );
  let count = 0;
  const next: unknown[] = [];
  for (const e of now) {
    const swap = underPrevious(e) ? resealed.get(e.id) : undefined;
    // Only the very entry that was opened is swapped: one rewritten meanwhile is left for the next pass.
    if (
      !swap ||
      !isSealedEntry(e) ||
      swap.from.sealedAt !== e.sealedAt ||
      swap.from.data !== e.data
    ) {
      next.push(e);
      continue;
    }
    count += 1;
    // The new key already holds this id (written meanwhile): that newer entry stands, the old one goes.
    if (!ownIds.has(e.id)) next.push(swap.to);
  }
  try {
    storage.setItem(storageKey, JSON.stringify(next));
  } catch {
    return 0; // blocked or full storage: the entries stay under the old key for the next try
  }
  return count;
}

/**
 * Opens the outbox kept in `storage` with the session's key. Each open sweeps entries of another
 * official past the age limit; with `keepOthers: false` (a store of facts nobody waits for, such as
 * a kept day or visit pack) every entry of another official goes at once. With no storage (or
 * blocked storage) entries live in memory only; nothing is ever written unencrypted.
 */
export function openDeviceOutbox(
  storage: VaultStorage | null,
  key: DeviceKey,
  options: {
    now?: () => Date;
    storageKey?: string;
    keepOthers?: boolean;
    eventsStorageKey?: string;
  } = {},
): DeviceOutbox {
  const now = options.now ?? (() => new Date());
  const storageKey = options.storageKey ?? DEVICE_OUTBOX_STORAGE_KEY;
  const othersDays = options.keepOthers === false ? 0 : OTHER_OFFICIAL_MAX_AGE_DAYS;
  let persisted = storage !== null;
  let memory: SealedEntry[] = [];

  const read = (): SealedEntry[] => {
    if (!persisted) return memory;
    try {
      const raw = storage!.getItem(storageKey);
      const parsed: unknown = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed)
        ? sweepEntries(parsed, key.officialId, now(), othersDays).kept
        : [];
    } catch {
      return [];
    }
  };
  const same = (a: SealedEntry, b: SealedEntry) =>
    a.id === b.id &&
    a.officialId === b.officialId &&
    a.keyId === b.keyId &&
    a.sealedAt === b.sealedAt;
  /** Drops entries that would not open, from what storage holds NOW (a write made meanwhile stays). */
  const dropBroken = (broken: readonly SealedEntry[]) => {
    if (broken.length) write(read().filter((e) => !broken.some((b) => same(b, e))));
  };
  const write = (entries: SealedEntry[]) => {
    memory = entries;
    if (!persisted) return;
    try {
      if (entries.length) storage!.setItem(storageKey, JSON.stringify(entries));
      else storage!.removeItem(storageKey);
    } catch {
      persisted = false; // blocked or full storage: keep them for this page
    }
  };

  const eventsKey = options.eventsStorageKey ?? DEVICE_EVENTS_STORAGE_KEY;
  let eventsMemory: DeviceAuditEvent[] = [];
  const readEvents = (): DeviceAuditEvent[] => {
    if (!persisted) return eventsMemory;
    try {
      const raw = storage!.getItem(eventsKey);
      const parsed: unknown = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed.filter(isDeviceAuditEvent) : [];
    } catch {
      return eventsMemory;
    }
  };
  const writeEvents = (events: DeviceAuditEvent[]) => {
    eventsMemory = events;
    if (!persisted) return;
    try {
      if (events.length) storage!.setItem(eventsKey, JSON.stringify(events));
      else storage!.removeItem(eventsKey);
    } catch {
      persisted = false; // blocked or full storage: keep them for this page
    }
  };

  // Sweep once on open, so another official's old entries go even if nothing is written.
  write(read());

  return {
    async put(id, value) {
      const sealed = await sealEntry(key, id, value, now());
      write([...read().filter((e) => !(e.id === id && isOwnEntry(key, e))), sealed]);
    },
    async list<T>() {
      const out: { id: string; sealedAt: string; value: T }[] = [];
      const broken: SealedEntry[] = [];
      for (const e of read()) {
        if (!isOwnEntry(key, e)) continue;
        try {
          out.push({ id: e.id, sealedAt: e.sealedAt, value: await openEntry<T>(key, e) });
        } catch {
          broken.push(e);
        }
      }
      dropBroken(broken);
      return out.sort((a, b) => a.sealedAt.localeCompare(b.sealedAt));
    },
    async get<T>(id: string) {
      const e = read().find((x) => x.id === id && isOwnEntry(key, x));
      if (!e) return undefined;
      try {
        return await openEntry<T>(key, e);
      } catch {
        dropBroken([e]);
        return undefined;
      }
    },
    ids() {
      return read()
        .filter((e) => isOwnEntry(key, e))
        .map((e) => e.id);
    },
    remove(id) {
      write(read().filter((e) => !(e.id === id && isOwnEntry(key, e))));
    },
    sweepOthers(maxAgeDays) {
      const all = read();
      const { kept } = sweepEntries(all, key.officialId, now(), Math.min(othersDays, maxAgeDays));
      if (kept.length !== all.length) write(kept);
      return all.length - kept.length;
    },
    othersWaiting() {
      return read().filter((e) => !isOwnEntry(key, e)).length;
    },
    others() {
      return othersOnDevice(read(), key.officialId);
    },
    discardOthers(proof, discardOptions = {}) {
      if (!stepUpCounts(proof))
        throw new DeviceVaultError(
          "step_up_required",
          "Confirm it is you before discarding another official's items.",
        );
      const all = read();
      const kept = all.filter((e) => e.officialId === key.officialId);
      const gone = all.filter((e) => e.officialId !== key.officialId);
      if (gone.length && discardOptions.audit !== false) {
        // The audit event first: a discard is never without its record on the device.
        writeEvents([
          ...readEvents(),
          {
            event: FOREIGN_UNSENT_DISCARDED,
            clientEventId: newClientEventId(),
            actorId: key.officialId,
            stepUpId: stepUpIdOf(proof!),
            count: gone.length,
            officialIds: [...new Set(gone.map((e) => e.officialId))].sort(),
            deletionDay: dayOf(proof!.serverNow, now()),
          },
        ]);
      }
      write(kept);
      return gone.length;
    },
    pendingEvents() {
      return readEvents().filter((e) => e.actorId === key.officialId);
    },
    settleEvent(clientEventId) {
      writeEvents(readEvents().filter((e) => e.clientEventId !== clientEventId));
    },
    get persisted() {
      return persisted;
    },
    forget() {
      memory = [];
      try {
        storage?.removeItem(storageKey);
      } catch {
        /* blocked storage held nothing */
      }
    },
  };
}

/**
 * Reports the signed-in official's queued audit events through `send` (the `reportDeviceEvent`
 * call), oldest first. An event the server took is dropped; so is one it answered
 * `invalid_argument` for (it would never take it). Any other failure (offline, a server error)
 * keeps the event for the next time the device is online.
 */
export async function reportPendingEvents(
  outbox: Pick<DeviceOutbox, "pendingEvents" | "settleEvent">,
  send: (event: DeviceAuditEvent) => Promise<unknown>,
): Promise<{ reported: number; kept: number }> {
  let reported = 0;
  let kept = 0;
  for (const event of outbox.pendingEvents()) {
    try {
      await send(event);
      outbox.settleEvent(event.clientEventId);
      reported += 1;
    } catch (error) {
      if ((error as { code?: unknown } | null)?.code === "invalid_argument")
        outbox.settleEvent(event.clientEventId);
      else kept += 1;
    }
  }
  return { reported, kept };
}
