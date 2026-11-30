import {
  addEntry,
  blankEntryWords,
  emptyLedger,
  readLedger,
  removeEntry,
  type LedgerEntry,
  type VisitLedger,
} from "./answer-ledger.function.ts";
import { META, type OutboxStore } from "./outbox-store.function.ts";

/*
 * The device's ledger of one visit's answers, kept in the outbox's own storage beside the visit's pack
 * (`answer-ledger.ts` says what it holds and why). No React and no browser object: the node test drives it with
 * the memory store. One `LedgerHandle` per (store, official, visit): it reads the stored ledger once, keeps it in
 * memory, tells its listeners when it changes (the screens subscribe with `useSyncExternalStore`) and writes
 * every change back in order, so two quick answers can never overwrite each other.
 */

export interface LedgerHandle {
  /** The ledger now, or `null` until the stored one has been read. */
  get(): VisitLedger | null;
  subscribe(listener: () => void): () => void;
  add(entry: LedgerEntry): Promise<void>;
  remove(key: string): Promise<void>;
  /** Takes the free words out of an entry the server refused for naming a person. */
  blankWords(key: string): Promise<void>;
  /** Changes an entry's outcome (the server derived another: a scanned code's reading). */
  setOutcome(key: string, outcome: LedgerEntry["outcome"]): Promise<void>;
}

const handles = new WeakMap<OutboxStore, Map<string, LedgerHandle>>();

export function ledgerFor(store: OutboxStore, ownerId: string, inspectionId: string): LedgerHandle {
  let byVisit = handles.get(store);
  if (!byVisit) {
    byVisit = new Map();
    handles.set(store, byVisit);
  }
  const id = `${ownerId}\u0000${inspectionId}`;
  const found = byVisit.get(id);
  if (found) return found;

  let ledger: VisitLedger | null = null;
  let chain: Promise<unknown> = Promise.resolve();
  const listeners = new Set<() => void>();
  const metaKey = META.answers(ownerId, inspectionId);
  const emit = () => {
    for (const l of listeners) l();
  };

  // The stored ledger is read once, the first time anyone asks; what was added meanwhile is kept on top of it.
  let loading: Promise<void> | null = null;
  const load = (): Promise<void> => {
    loading ??= store.getMeta<unknown>(metaKey).then(
      (raw) => {
        const stored = readLedger(raw, inspectionId);
        const early = ledger;
        ledger = early ? early.entries.reduce((l, e) => addEntry(l, e), stored) : stored;
        emit();
      },
      () => {
        ledger ??= emptyLedger(inspectionId);
        emit();
      },
    );
    return loading;
  };

  const change = (fn: (l: VisitLedger) => VisitLedger): Promise<void> => {
    chain = chain.then(async () => {
      await load();
      const next = fn(ledger ?? emptyLedger(inspectionId));
      if (next === ledger) return;
      ledger = next;
      emit();
      await store.setMeta(metaKey, next).catch(() => undefined);
    });
    return chain.then(() => undefined);
  };

  const handle: LedgerHandle = {
    get: () => ledger,
    subscribe(listener) {
      listeners.add(listener);
      void load();
      return () => void listeners.delete(listener);
    },
    add: (entry) => change((l) => addEntry(l, entry)),
    remove: (key) => change((l) => removeEntry(l, key)),
    blankWords: (key) => change((l) => blankEntryWords(l, key)),
    setOutcome: (key, outcome) =>
      change((l) => {
        const at = l.entries.findIndex((e) => e.key === key);
        if (at < 0 || l.entries[at]!.outcome === outcome) return l;
        const entries = [...l.entries];
        entries[at] = { ...entries[at]!, outcome };
        return { ...l, entries };
      }),
  };
  byVisit.set(id, handle);
  return handle;
}
