import {
  createIntentKey,
  isApiError,
  sha256OfBlob,
  type ChecklistAnswer,
  type ChecklistItem,
  type ChecklistPackItem,
  type FindingSeverity,
  type InspectorDeviceKey,
  type InspectorHome,
  type IntegrityLine,
  type ItemAnswer,
  type OversightApi,
  type PauseReason,
  type QuickNotes,
  type Representative,
  type VisitChecklist,
  type VisitPack,
} from "@academorix/oversight-api";
import {
  importDeviceKey,
  importPreviousDeviceKey,
  type DeviceKey,
  type VaultStorage,
} from "@academorix/oversight-api/device-vault";
import {
  oversightKey,
  refreshOversight,
  runUpload,
  useInspectorDeviceKey,
  useInspectorHome,
  useOversightApi,
  useQuickNotes,
  useVisitChecklist,
  useVisitPack,
} from "@academorix/oversight-api/react";
import { useQueryClient, type UseQueryResult } from "@tanstack/react-query";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";

import {
  additionDraft,
  answerDraft,
  closeDraft,
  evidenceDraft,
  eventDraft,
  findingDraft,
  incidentDraft,
  noteDraft,
  pauseDraft,
  resumeDraft,
  startDraft,
  typedDraft,
  type DraftEnv,
  type FindingTarget,
  type DraftSet,
  type PickedPhoto,
  type StampLink,
} from "../../functions/outbox-draft.function.ts";
import { createLeader, createTabSignal } from "../../functions/outbox-leader.function.ts";
import {
  createOutboxEngine,
  type EngineSnapshot,
  type OutboxEngine,
} from "../../functions/outbox-engine.function.ts";
import { createSender, uploadKeyOf } from "../../functions/outbox-send.function.ts";
import {
  closableStore,
  createMemoryStore,
  META,
  type OutboxStore,
} from "../../functions/outbox-store.function.ts";
import {
  openInspectorVault,
  rekeyInspectorVault,
  vaultStore,
  type InspectorVault,
  type SeqLocks,
} from "../../functions/outbox-vault.function.ts";
import {
  countsOf,
  WORDS_REFUSED,
  type AppEventKind,
  type IncidentFields,
  type OutboxItem,
} from "../../functions/outbox.function.ts";
import { storableValue } from "../../functions/checklist-draft.function.ts";
import {
  readKeptHome,
  readKeptVisitPack,
  syncDay,
  targetsFromHome,
  type KeptHome,
  type KeptVisitPack,
} from "../../functions/inspector-sync.function.ts";
import type { LedgerEntry, VisitLedger } from "../../functions/answer-ledger.function.ts";
import { ledgerFor } from "../../functions/visit-ledger.function.ts";
import { isNetworkLike } from "../../functions/error-view.function.ts";
import {
  overlayHome,
  overlayVisit,
  type VisitOverlay,
} from "../../functions/visit-overlay.function.ts";
import {
  makePack,
  packAge,
  SYNC_EVERY_MS,
  type PackRecord,
} from "../../functions/visit-pack.function.ts";

/*
 * The inspector's outbox in the app: one engine per signed-in official who makes visits, kept for as long as the
 * signed-in app is open, over ONE store: the encrypted device vault (`outbox-vault.ts`, IN-7), every item, photo,
 * pack and fact sealed under the key the server gives the official (`getInspectorDeviceKey`). With no key (the
 * page opened with no connection, no WebCrypto) nothing can be sealed, so nothing is written: the in-memory store
 * keeps the work for this page, the app says so, and the work moves into the vault as soon as the key arrives. The
 * pure parts are `outbox*.ts`, `visit-overlay.ts`, `inspector-sync.ts`; this file is the React and browser side of
 * them:
 *
 *   engine     sends the outbox through the contract's own calls (`outbox-send.ts`), a photo through the
 *              shared upload run (`runUpload`: hash, ticket, bytes, scan), with `getSession` as the small
 *              question that asks "is the server there?" after a send that got no answer
 *   sync       while open and online, reads the day and each visit and keeps them for offline (`syncDay`)
 *   reads      a screen asks `useInspectorHomeView` / `useVisitView` / `useQuickNotesView`: the server's answer
 *              when there is one, the pack kept on the device when there is not, and the unsent items laid
 *              over it; the screens are the same either way
 *   lock       the app can be locked (a cover the person lifts with their second factor) while items go on
 *              being sent; sign-out is held while anything waits (`useSignOutGuard`)
 *
 * Nothing here knows an address or a status code: the sender calls the contract.
 */

/* ------------------------------------------------------------------------------------ the host */

export interface SyncState {
  /** The last good sync (ms), or `null`. */
  at: number | null;
  running: boolean;
  /** The last try did not get through. */
  failed: boolean;
  run: () => Promise<void>;
}

export interface InspectorHost {
  ownerId: string;
  engine: OutboxEngine;
  store: OutboxStore;
  /** The encrypted vault under the official's key, or `null` while the page has no key (memory only). */
  vault: InspectorVault | null;
  persistent: boolean;
  sync: SyncState;
  locked: boolean;
  lock: () => void;
  unlock: () => void;
}

const HostContext = createContext<InspectorHost | null>(null);

/** The host, or `null` while it opens (and for an official who makes no visits). */
export const useInspectorHost = (): InspectorHost | null => useContext(HostContext);

interface SessionLike {
  official: { id: string };
  can: { conductInspections: boolean };
}

/** Provides the host to the signed-in app. An official who makes no visits gets no engine at all. */
export function InspectorOutboxProvider({
  session,
  children,
}: {
  session: SessionLike;
  children: ReactNode;
}) {
  if (!session.can.conductInspections) return children;
  return <Host ownerId={session.official.id}>{children}</Host>;
}

const SYNC_FAILED_RETRY_MS = 30_000;

function deviceStorage(): VaultStorage | null {
  try {
    return typeof window === "undefined" ? null : window.localStorage;
  } catch {
    return null;
  }
}

interface OpenedStore {
  store: OutboxStore;
  persistent: boolean;
  vault: InspectorVault | null;
}

/**
 * The vault under the official's key; with no key (or no WebCrypto) the in-memory store, which keeps nothing. After a
 * rotation, what the device holds under the retired key is re-sealed under the new one first (`previous`).
 */
async function openStore(
  key: Promise<DeviceKey> | null,
  previous: Promise<DeviceKey | null> | null,
  onNotKept: () => void,
): Promise<OpenedStore> {
  if (key) {
    try {
      const current = await key;
      const retired = previous ? await previous.catch(() => null) : null;
      // A re-seal that fails leaves the entries under the retired key; they are never written in the clear.
      if (retired) await rekeyInspectorVault(deviceStorage(), retired, current).catch(() => 0);
      const vault = openInspectorVault(deviceStorage(), current);
      // The official's tabs number their items under one lock, so two tabs never give the same number.
      const locks: SeqLocks | undefined =
        typeof navigator === "undefined" ? undefined : navigator.locks;
      return {
        store: vaultStore(vault, { onNotKept, ...(locks ? { locks } : {}) }),
        persistent: vault.persisted,
        vault,
      };
    } catch {
      // No WebCrypto or a broken key: nothing can be sealed, so nothing is written to the device.
    }
  }
  return { store: createMemoryStore(), persistent: false, vault: null };
}

/**
 * What a page with no key kept in memory moves into the vault once the key arrives: the items (numbered after what
 * the vault already holds, an intent it already has is not added twice), their photos' bytes and the visit packs.
 */
async function carryOver(from: OutboxStore, to: OutboxStore, ownerId: string): Promise<void> {
  const held = new Set((await to.load(ownerId)).items.map((i) => i.key));
  const items = (await from.load(ownerId)).items.filter((i) => !held.has(i.key));
  for (const item of items) {
    if (item.kind !== "photo") continue;
    const bytes = await from.getBlob(item.id, ownerId);
    if (bytes) await to.putBlob(bytes);
  }
  const numbered: OutboxItem[] = [];
  for (const item of items) numbered.push({ ...item, seq: await to.nextSeq() });
  if (numbered.length) await to.putItems(numbered);
  for (const pack of await from.listPacks(ownerId)) await to.putPack(pack);
}

function Host({ ownerId, children }: { ownerId: string; children: ReactNode }) {
  const api = useOversightApi();
  const qc = useQueryClient();
  const [opened, setOpened] = useState<{
    engine: OutboxEngine;
    store: OutboxStore;
    vault: InspectorVault | null;
    persistent: boolean;
  } | null>(null);
  // The key the outbox is sealed with (IN-7): read once and imported non-extractable; the raw value is not kept.
  const [keyId, setKeyId] = useState<string | null>(null);
  const keyRef = useRef<Promise<DeviceKey> | null>(null);
  // The key the server's last rotation retired, for re-sealing only (14 days after the rotation, then none).
  const previousRef = useRef<Promise<DeviceKey | null> | null>(null);
  const deviceKey = useInspectorDeviceKey(keyId === null);
  const keyData: InspectorDeviceKey | undefined = deviceKey.data;
  useEffect(() => {
    if (keyData && keyData.officialId === ownerId && keyData.keyId !== keyId) {
      const imported = importDeviceKey(keyData);
      // A key that will not import leaves the page on memory (`openStore`); the rejection is read there.
      imported.catch(() => undefined);
      keyRef.current = imported;
      const retired = importPreviousDeviceKey(keyData);
      retired.catch(() => undefined);
      previousRef.current = retired;
      setKeyId(keyData.keyId);
    }
  }, [keyData, keyId, ownerId]);
  const noKey = keyId === null && (deviceKey.isError || deviceKey.fetchStatus === "paused");
  // Which store the engine runs on: the vault under a key, memory while there is none, or nothing yet.
  const source = keyId !== null ? `vault:${keyId}` : noKey ? "memory" : null;
  /** The memory store of a page that had no key: carried into the vault when the key arrives. */
  const carryRef = useRef<OutboxStore | null>(null);
  const [locked, setLocked] = useState(false);
  const [sync, setSync] = useState<Omit<SyncState, "run">>({
    at: null,
    running: false,
    failed: false,
  });
  const running = useRef(false);
  const engineRef = useRef<OutboxEngine | null>(null);
  const closeRef = useRef<(() => void) | null>(null);

  // The session ended (idle expiry, a 401, a remote revoke, "sign out everywhere", the person's own sign-out)
  // and the signed-in app went away: the device forgets the packs, the day and the sent items when nothing is
  // unsent. Anything unsent stays, for the same official, and still goes after the next sign-in. The effect
  // has no inputs, so it runs when the host goes, not when the engine is replaced.
  useEffect(
    () => () => {
      // eslint-disable-next-line react-hooks/exhaustive-deps
      // The store stops taking the day and the packs first, so nothing in flight writes them back after the purge.
      closeRef.current?.();
      // A refusal of the device's storage is told by the engine (`storage_error`); the purge never rejects.
      void engineRef.current?.purgeDevice();
    },
    [],
  );

  // Opens the store and starts the engine; closes it when the official, the key or the app goes away.
  useEffect(() => {
    if (source === null) return;
    let cancelled = false;
    let engine: OutboxEngine | null = null;
    let closeStore: (() => void) | null = null;
    let detach: (() => void) | null = null;
    // One tab of the official sends (the lock), the others show; they tell each other when the store changed.
    const tabName = `academorix-oversight-outbox:${ownerId}`;
    const tabs = createTabSignal({
      channel: typeof BroadcastChannel === "undefined" ? undefined : new BroadcastChannel(tabName),
      onChanged: () => void engine?.refresh(),
    });
    const leader = createLeader({
      locks: typeof navigator === "undefined" ? undefined : navigator.locks,
      name: tabName,
      onChange: (isLeader) => {
        if (isLeader) void engine?.refresh();
      },
    });
    void (async () => {
      const opened_ = await openStore(
        source === "memory" ? null : keyRef.current,
        source === "memory" ? null : previousRef.current,
        () => engine?.storageLost(),
      );
      if (cancelled) return;
      if (opened_.vault && carryRef.current) {
        await carryOver(carryRef.current, opened_.store, ownerId).catch(() => undefined);
        carryRef.current = null;
        if (cancelled) return;
      } else if (!opened_.vault) carryRef.current = opened_.store;
      const { persistent, vault } = opened_;
      // Closed with the host: a write still in flight cannot bring back what the device has just forgotten.
      const closable = closableStore(opened_.store);
      const store = closable.store;
      closeStore = closable.close;
      closeRef.current = closable.close;
      engine = createOutboxEngine({
        store,
        ownerId,
        persistent,
        leader,
        onWritten: tabs.notify,
        send: createSender({
          api,
          store,
          upload: (blob, item, signal) => {
            if (item.payload.kind !== "photo") throw new Error("Not a photo.");
            const key = uploadKeyOf(item);
            return runUpload(
              api,
              {
                purpose: item.payload.purpose,
                file: blob,
                fileName: item.payload.name,
                contentType: item.payload.type,
                // The item's own key: an upload repeated after a lost answer replays the same ticket (a new one after `expired`).
                intent: { key, renew: () => key },
              },
              { dispatch: () => undefined, signal },
            );
          },
        }),
        probe: () => probe(api),
        browserOnline: () => (typeof navigator === "undefined" ? true : navigator.onLine),
        onEvent: (event) => {
          if (event.type === "sent") {
            void refreshOversight(qc, ["inspections", "academies", "entities", "overview", "map"]);
            // The outcome the server derived for an answer stands in the device's own record too.
            const sent = event.item;
            if (sent.payload.kind === "typed")
              void ledgerFor(store, ownerId, sent.inspectionId).setOutcome(
                sent.key,
                sent.payload.outcome,
              );
          }
          // Words the server refused for naming a person are not kept in the device's ledger either.
          if (
            event.type === "failed" &&
            event.item.reason &&
            WORDS_REFUSED.includes(event.item.reason)
          )
            void ledgerFor(store, ownerId, event.item.inspectionId).blankWords(event.item.key);
          if (event.type === "paused" && event.why === "session")
            void refreshOversight(qc, ["session"]);
        },
      });
      await engine.init();
      if (cancelled) {
        engine.dispose();
        return;
      }
      const wasLocked = await store.getMeta<boolean>(META.locked(ownerId)).catch(() => undefined);
      if (cancelled) return;
      if (wasLocked) setLocked(true);
      const changed = () => engine?.browserChanged();
      window.addEventListener("online", changed);
      window.addEventListener("offline", changed);
      const visible = () => {
        if (document.visibilityState === "visible") engine?.browserChanged();
      };
      document.addEventListener("visibilitychange", visible);
      leader.start();
      detach = () => {
        window.removeEventListener("online", changed);
        window.removeEventListener("offline", changed);
        document.removeEventListener("visibilitychange", visible);
      };
      engineRef.current = engine;
      setOpened({ engine, store, vault, persistent });
    })();
    return () => {
      cancelled = true;
      leader.stop();
      tabs.close();
      detach?.();
      closeStore?.();
      engine?.dispose();
      setOpened(null);
    };
  }, [api, ownerId, qc, source]);

  const runSync = useCallback(async () => {
    if (!opened || running.current) return;
    if (!opened.engine.getSnapshot().online) return;
    running.current = true;
    setSync((s) => ({ ...s, running: true }));
    try {
      const keep = new Set(
        opened.engine
          .getSnapshot()
          .items.filter((i) => i.state !== "sent")
          .map((i) => i.inspectionId),
      );
      const result = await syncDay({
        api,
        store: opened.store,
        ownerId,
        now: Date.now(),
        keep,
      });
      opened.engine.applySync(result.gone);
      qc.setQueryData(oversightKey("inspections", "getInspectorHome"), result.home);
      // The authority's limit for another official's unsent items is kept on the phone, so a purge offline still obeys it.
      void api
        .getVisitRules()
        .then((rules) =>
          opened.store.setMeta(META.foreignUnsentMaxDays, rules.foreignUnsentMaxDays),
        )
        .catch(() => undefined);
      setSync({ at: Date.now(), running: false, failed: false });
    } catch {
      setSync((s) => ({ ...s, running: false, failed: true }));
    } finally {
      running.current = false;
    }
  }, [api, opened, ownerId, qc]);

  // The day is read when the engine is ready, every ten minutes, soon after a failure, and when the
  // connection comes back.
  const subscribeOnline = useCallback(
    (listener: () => void) => (opened ? opened.engine.subscribe(listener) : () => undefined),
    [opened],
  );
  const online = useSyncExternalStore(
    subscribeOnline,
    () => (opened ? opened.engine.getSnapshot().online : true),
    () => true,
  );
  useEffect(() => {
    if (!opened || !online) return;
    void runSync();
    const id = window.setInterval(() => void runSync(), SYNC_EVERY_MS);
    return () => window.clearInterval(id);
  }, [opened, online, runSync]);
  useEffect(() => {
    if (!sync.failed || !online) return;
    const id = window.setTimeout(() => void runSync(), SYNC_FAILED_RETRY_MS);
    return () => window.clearTimeout(id);
  }, [sync.failed, online, runSync]);

  const lock = useCallback(() => {
    setLocked(true);
    void opened?.store.setMeta(META.locked(ownerId), true).catch(() => undefined);
  }, [opened, ownerId]);
  const unlock = useCallback(() => {
    setLocked(false);
    void opened?.store.deleteMeta(META.locked(ownerId)).catch(() => undefined);
  }, [opened, ownerId]);

  const host = useMemo<InspectorHost | null>(
    () =>
      opened ? { ownerId, ...opened, sync: { ...sync, run: runSync }, locked, lock, unlock } : null,
    [opened, ownerId, sync, runSync, locked, lock, unlock],
  );
  return <HostContext.Provider value={host}>{children}</HostContext.Provider>;
}

/** "Is the server there?": any answer, even a refusal, is yes; no answer is no. */
async function probe(api: OversightApi): Promise<void> {
  try {
    await api.getSession();
  } catch (error) {
    if (isNetworkLike(error)) throw error;
    // An answer (a refusal, an ended session) proves the server is reachable.
    if (isApiError(error)) return;
    throw error;
  }
}

/* ------------------------------------------------------------------------------------ the outbox */

const EMPTY: EngineSnapshot = {
  ready: false,
  ownerId: "",
  items: [],
  counts: countsOf([]),
  online: true,
  paused: null,
  sending: false,
  nextAttemptAt: null,
  persistent: true,
};

/** What the engine says now; `ready` is false until the device's storage was read. */
export function useOutbox(): EngineSnapshot {
  const host = useInspectorHost();
  const subscribe = useCallback(
    (listener: () => void) => (host ? host.engine.subscribe(listener) : () => undefined),
    [host],
  );
  return useSyncExternalStore(
    subscribe,
    () => (host ? host.engine.getSnapshot() : EMPTY),
    () => EMPTY,
  );
}

export interface OutboxActions {
  retry: (id: string) => void;
  retryAll: () => void;
  discard: (id: string) => Promise<void>;
  sendNow: () => void;
  resume: () => void;
}

const NONE: OutboxActions = {
  retry: () => undefined,
  retryAll: () => undefined,
  discard: async () => undefined,
  sendNow: () => undefined,
  resume: () => undefined,
};

export function useOutboxActions(): OutboxActions {
  const host = useInspectorHost();
  return useMemo(
    () =>
      host
        ? {
            retry: (id) => host.engine.retry(id),
            retryAll: () => host.engine.retryAll(),
            discard: async (id) => {
              // A discarded answer or picture leaves the device's record of the visit too.
              const gone = host.engine.getSnapshot().items.find((i) => i.id === id);
              if (gone && (gone.payload.kind === "typed" || gone.payload.kind === "evidence"))
                await ledgerFor(host.store, host.ownerId, gone.inspectionId).remove(gone.key);
              return host.engine.discard(id);
            },
            sendNow: () => host.engine.sendNow(),
            resume: () => host.engine.resume(),
          }
        : NONE,
    [host],
  );
}

/* ------------------------------------------------------------------------------------ the writes */

/** A new key for a new intent: an id for an item, the key of a tap on an answer. */
const freshKey = (): string => createIntentKey().key;

/** The photo as the outbox keeps it: the bytes, their type and their SHA-256. */
export async function pickedPhoto(file: File): Promise<PickedPhoto> {
  return {
    blob: file,
    name: file.name || "photo.jpg",
    type: file.type || "image/jpeg",
    size: file.size,
    sha256: await sha256OfBlob(file),
  };
}

export interface VisitWrites {
  /** The arrival; with the presence lock on it carries the stamp (taken while online, or kept on the phone and sent first). */
  start(checklist: VisitChecklist, key?: string, stamp?: StampLink): Promise<OutboxItem[]>;
  answer(
    checklist: VisitChecklist,
    item: ChecklistItem,
    input: {
      answer: ChecklistAnswer;
      note?: string;
      photos?: readonly PickedPhoto[];
      key?: string;
    },
  ): Promise<OutboxItem[]>;
  /** An answer by its type (`submitItemAnswer`), written on the device with its pictures after it. */
  answerTyped(
    checklist: VisitChecklist,
    item: ChecklistPackItem,
    input: {
      packVersionId: string;
      value: ItemAnswer;
      outcome: ChecklistAnswer | null;
      note?: string;
      photos?: readonly PickedPhoto[];
      key: string;
    },
  ): Promise<OutboxItem[]>;
  /** A picture put on an item as evidence (`attachEvidence`). */
  evidence(
    checklist: VisitChecklist,
    item: ChecklistPackItem,
    input: { photo: PickedPhoto; key: string; stamp?: StampLink },
  ): Promise<OutboxItem[]>;
  finding(
    checklist: VisitChecklist,
    item: FindingTarget,
    input: {
      severity: FindingSeverity;
      what: string;
      photos?: readonly PickedPhoto[];
      key: string;
      packVersionId?: string;
      raised?: boolean;
    },
  ): Promise<OutboxItem[]>;
  /** A finding outside the checklist (the standard or `other`, the severity, a pin, the two ticks, photos after it). */
  addition(
    checklist: VisitChecklist,
    input: {
      standardKey: string;
      severity: FindingSeverity;
      what: string;
      space?: { x: number; y: number };
      fixedWhileThere?: boolean;
      academyTold?: boolean;
      photos?: readonly PickedPhoto[];
      key: string;
    },
  ): Promise<OutboxItem[]>;
  /** The app left or came back, at the device's own time. */
  event(
    checklist: VisitChecklist,
    input: { event: AppEventKind; key?: string },
  ): Promise<OutboxItem[]>;
  /** A pause with its reason, or the resume: the clock follows the press, not the arrival of the call. */
  pause(
    checklist: VisitChecklist,
    input: { reason: PauseReason; key?: string },
  ): Promise<OutboxItem[]>;
  resume(checklist: VisitChecklist, input?: { key?: string }): Promise<OutboxItem[]>;
  /** An incident, structured; the sheet has already refused a note that holds a person. */
  incident(
    checklist: VisitChecklist,
    input: { incident: IncidentFields; key: string },
  ): Promise<OutboxItem[]>;
  close(
    checklist: VisitChecklist,
    input: {
      signature: "signed" | "declined";
      receipt?: "received" | "declined" | "refused";
      representative?: Representative;
      handPhone?: boolean;
      representativeNote?: string;
      integrity?: IntegrityLine;
      key: string;
      stamp?: StampLink;
    },
  ): Promise<OutboxItem[]>;
  note(
    target: Parameters<typeof noteDraft>[1],
    input: { text: string; photo?: PickedPhoto; key: string },
  ): Promise<OutboxItem[]>;
}

/** The writes of a visit, as drafts the engine keeps and sends. `null` until the outbox is ready. */
export function useVisitWrites(): VisitWrites | null {
  const host = useInspectorHost();
  return useMemo(() => {
    if (!host) return null;
    const env: DraftEnv = { ownerId: host.ownerId, newId: freshKey };
    const put = (set: DraftSet) => host.engine.enqueue(set);
    return {
      start: (c, key = freshKey(), stamp) => put(startDraft(env, c, key, stamp)),
      answer: (c, item, input) =>
        put(answerDraft(env, c, item, { ...input, key: input.key ?? freshKey() })),
      answerTyped: async (c, item, input) => {
        const value = storableValue(input.value);
        const items = await put(typedDraft(env, c, item, { ...input, value }));
        const parent = items.find((i) => i.key === input.key && !i.parentId) ?? items[0];
        if (parent)
          await ledgerFor(host.store, host.ownerId, c.inspection.id).add({
            key: input.key,
            itemKey: item.key,
            kind: "answer",
            seq: parent.seq,
            at: parent.capturedAt,
            value,
            outcome: input.outcome,
            ...(input.note ? { note: input.note } : {}),
            files: input.photos?.length ?? 0,
            by: { id: c.inspection.inspector.id, name: c.inspection.inspector.name },
          });
        return items;
      },
      evidence: async (c, item, input) => {
        const items = await put(evidenceDraft(env, c, item, input));
        const parent = items.find((i) => i.key === input.key && !i.parentId) ?? items[0];
        if (parent)
          await ledgerFor(host.store, host.ownerId, c.inspection.id).add({
            key: input.key,
            itemKey: item.key,
            kind: "evidence",
            seq: parent.seq,
            at: parent.capturedAt,
            value: { kind: "photo", evidence: [] },
            outcome: null,
            files: 1,
            by: { id: c.inspection.inspector.id, name: c.inspection.inspector.name },
          });
        return items;
      },
      finding: (c, item, input) => put(findingDraft(env, c, item, input)),
      addition: (c, input) => put(additionDraft(env, c, input)),
      event: (c, input) =>
        put(eventDraft(env, c, { event: input.event, key: input.key ?? freshKey() })),
      pause: (c, input) =>
        put(pauseDraft(env, c, { reason: input.reason, key: input.key ?? freshKey() })),
      resume: (c, input) => put(resumeDraft(env, c, { key: input?.key ?? freshKey() })),
      incident: (c, input) => put(incidentDraft(env, c, input)),
      close: (c, input) => put(closeDraft(env, c, input)),
      note: (target, input) => put(noteDraft(env, target, input)),
    };
  }, [host]);
}

/* ------------------------------------------------------------------------------------ the reads */

/** The part of a query the screens' `QueryState` reads. */
export interface KeptQuery<T> {
  data: T | undefined;
  isPending: boolean;
  isError: boolean;
  error: unknown;
  refetch: () => unknown;
  fetchStatus: "fetching" | "paused" | "idle";
  isRefetchError: boolean;
  dataUpdatedAt: number;
}

/** The server's read with what the device kept as the answer when there is none. */
export function kept<T>(
  live: Pick<
    UseQueryResult<T>,
    | "data"
    | "isPending"
    | "isError"
    | "error"
    | "refetch"
    | "fetchStatus"
    | "isRefetchError"
    | "dataUpdatedAt"
  >,
  keptData: { data: T; at: number } | null | undefined,
): KeptQuery<T> & { source: "live" | "device" } {
  const fromDevice = live.data === undefined && keptData ? keptData : null;
  const data = live.data ?? fromDevice?.data;
  return {
    data,
    // `keptData === undefined` is "the device has not been asked yet".
    isPending: data === undefined && (live.isPending || keptData === undefined),
    isError: live.isError,
    error: live.error,
    refetch: live.refetch,
    fetchStatus: live.fetchStatus,
    isRefetchError: live.isRefetchError || (fromDevice !== null && live.isError),
    dataUpdatedAt: live.data !== undefined ? live.dataUpdatedAt : (fromDevice?.at ?? 0),
    source: fromDevice ? "device" : "live",
  };
}

export type HomeView = KeptQuery<InspectorHome> & { source: "live" | "device" };

/** The inspector's day: the server's, or the one kept on the device, with the phone's own work laid over it. */
export function useInspectorHomeView(enabled = true): HomeView {
  const host = useInspectorHost();
  const live = useInspectorHome(enabled);
  const outbox = useOutbox();
  const [keptHome, setKept] = useState<KeptHome | null | undefined>(undefined);
  useEffect(() => {
    let off = false;
    if (!host) return;
    void readKeptHome(host.store, host.ownerId).then(
      (value) => !off && setKept(value ?? null),
      () => !off && setKept(null),
    );
    return () => {
      off = true;
    };
  }, [host]);
  // A good live read is kept too, so a reload with no connection still has the day.
  useEffect(() => {
    if (!host || !live.data) return;
    void host.store
      .setMeta(META.home(host.ownerId), {
        home: live.data,
        at: live.dataUpdatedAt,
      } satisfies KeptHome)
      .catch(() => undefined);
  }, [host, live.data, live.dataUpdatedAt]);
  const base = kept(
    live,
    !host
      ? null
      : keptHome === undefined
        ? undefined
        : keptHome
          ? { data: keptHome.home, at: keptHome.at }
          : null,
  );
  return useMemo(
    () =>
      base.data
        ? {
            ...base,
            data: overlayHome(base.data, outbox.items, { readAt: base.dataUpdatedAt }),
          }
        : base,
    // `base` is rebuilt on every render; its parts are what changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [base.data, base.dataUpdatedAt, base.isPending, base.isError, base.fetchStatus, outbox.items],
  );
}

export interface VisitView extends KeptQuery<VisitChecklist> {
  source: "live" | "device";
  overlay: VisitOverlay | null;
  /** The pack's age, when the visit is drawn from the device. */
  age: { stale: boolean; hours: number } | null;
}

/** A visit's checklist: the server's, or the pack on the device, with the visit's unsent items laid over it. */
export function useVisitView(inspectionId: string): VisitView {
  const host = useInspectorHost();
  const live = useVisitChecklist(inspectionId || null);
  const outbox = useOutbox();
  const [pack, setPack] = useState<PackRecord | null | undefined>(undefined);
  useEffect(() => {
    let off = false;
    if (!host || !inspectionId) return;
    void host.store.getPack(host.ownerId, inspectionId).then(
      (value) => !off && setPack(value ?? null),
      () => !off && setPack(null),
    );
    return () => {
      off = true;
    };
  }, [host, inspectionId]);
  // A good live read is kept as the visit's pack.
  useEffect(() => {
    if (!host || !live.data) return;
    const checklist = live.data;
    void host.store
      .getPack(host.ownerId, inspectionId)
      .then((before) =>
        host.store.putPack(makePack(host.ownerId, checklist, live.dataUpdatedAt, before)),
      )
      .catch(() => undefined);
  }, [host, inspectionId, live.data, live.dataUpdatedAt]);
  const base = kept(
    live,
    host
      ? pack === undefined
        ? undefined
        : pack
          ? { data: pack.checklist, at: pack.downloadedAt }
          : null
      : null,
  );
  return useMemo(() => {
    const overlay = base.data
      ? overlayVisit(base.data, outbox.items, { readAt: base.dataUpdatedAt })
      : null;
    return {
      ...base,
      data: overlay?.checklist ?? base.data,
      overlay,
      age:
        base.source === "device" && base.dataUpdatedAt
          ? packAge({ downloadedAt: base.dataUpdatedAt }, Date.now())
          : null,
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    base.data,
    base.dataUpdatedAt,
    base.isPending,
    base.isError,
    base.fetchStatus,
    base.source,
    outbox.items,
  ]);
}

export type PackView = KeptQuery<VisitPack> & { source: "live" | "device" };

/**
 * The pack a visit pinned (its typed items, evidence rules and severities): the server's, or the one the sync
 * kept on the device. Not the same read as the checklist: a screen that has the checklist and no pack falls back to
 * the older four-answer rows, so a failed pack read never hides the visit.
 */
export function useVisitPackView(inspectionId: string): PackView {
  const host = useInspectorHost();
  const live = useVisitPack(inspectionId || null);
  const [kept_, setKept] = useState<KeptVisitPack | null | undefined>(undefined);
  useEffect(() => {
    let off = false;
    if (!host || !inspectionId) return;
    void readKeptVisitPack(host.store, host.ownerId, inspectionId).then(
      (value) => !off && setKept(value ?? null),
      () => !off && setKept(null),
    );
    return () => {
      off = true;
    };
  }, [host, inspectionId]);
  // A good live read is kept too, so a reload with no connection still has the pack.
  useEffect(() => {
    if (!host || !live.data) return;
    void host.store
      .setMeta(META.visitPack(host.ownerId, inspectionId), {
        pack: live.data,
        at: live.dataUpdatedAt,
      } satisfies KeptVisitPack)
      .catch(() => undefined);
  }, [host, inspectionId, live.data, live.dataUpdatedAt]);
  const view = kept(
    live,
    host
      ? kept_ === undefined
        ? undefined
        : kept_
          ? { data: kept_.pack, at: kept_.at }
          : null
      : null,
  );
  // No visit named: the read is switched off and there is nothing to wait for (a disabled query stays "pending").
  return inspectionId ? view : { ...view, isPending: false };
}

/**
 * Puts an amendment (an answer corrected after the close, with its reason) in the device's record of the visit.
 * The server holds the amendment from the call itself; the record is what the item's history shows.
 */
export function useRecordAmendment():
  | ((inspectionId: string, entry: LedgerEntry) => Promise<void>)
  | null {
  const host = useInspectorHost();
  return useMemo(
    () =>
      host
        ? (inspectionId, entry) => ledgerFor(host.store, host.ownerId, inspectionId).add(entry)
        : null,
    [host],
  );
}

/** The device's record of the answers given in a visit (who, when, what changed), or `null` until it is read. */
export function useVisitLedger(inspectionId: string): VisitLedger | null {
  const host = useInspectorHost();
  const handle = useMemo(
    () => (host && inspectionId ? ledgerFor(host.store, host.ownerId, inspectionId) : null),
    [host, inspectionId],
  );
  const subscribe = useCallback(
    (listener: () => void) => (handle ? handle.subscribe(listener) : () => undefined),
    [handle],
  );
  return useSyncExternalStore(
    subscribe,
    () => (handle ? handle.get() : null),
    () => null,
  );
}

/** The visits a note can go on and the caller's notes: the server's, or drawn from the day kept on the device. */
export function useQuickNotesView(): KeptQuery<QuickNotes> {
  const live = useQuickNotes();
  const home = useInspectorHomeView();
  const derived = home.data
    ? { data: { targets: targetsFromHome(home.data), notes: [] }, at: home.dataUpdatedAt }
    : null;
  return kept(live, home.isPending ? undefined : derived);
}

/** The unsent items of the person, newest last: what the Outbox lists and what blocks a sign-out. */
export function useUnsent(): OutboxItem[] {
  return useOutbox().items.filter((i) => i.state !== "sent");
}

/* ----------------------------------------------------------------------------------- sign-out */

/**
 * Sign-out and "sign out everywhere" are held while anything waits on the phone (the guard says how many).
 * `run` forgets what this device holds once nothing waits (the packs, the day) and then calls the sign-out.
 */
export function useSignOutGuard(): {
  waiting: number;
  run: (signOut: () => Promise<unknown>) => Promise<boolean>;
} {
  const host = useInspectorHost();
  const outbox = useOutbox();
  const waiting = outbox.items.filter((i) => i.state !== "sent").length;
  const run = useCallback(
    async (signOut: () => Promise<unknown>) => {
      if (host) {
        if (host.engine.getSnapshot().items.some((i) => i.state !== "sent")) return false;
        // Something was queued in the meantime: the hold opens. A storage that refused to forget is told by the
        // engine (`storage_error`) and the sign-out still goes: what is left is sealed under the official's key.
        if ((await host.engine.purgeDevice()) === "waiting") return false;
      }
      await signOut();
      return true;
    },
    [host],
  );
  return { waiting, run };
}
