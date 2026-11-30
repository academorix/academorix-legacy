import type {
  ChecklistAnswer,
  IsoDateTime,
  ItemAnswer,
  OfficialRef,
} from "@academorix/oversight-api";

import { valueWithoutWords, type OutboxItem } from "./outbox.function.ts";

/*
 * The device's record of the answers an inspector gave, as pure functions (no React, no storage: the node
 * test runs this file as it is). The contract keeps every change of an answer on the server but has no read
 * for it yet (a gap, `apps/academorix/docs/src/internal/oversight/INSPECTION-WAVE-3.md`): so the app keeps what THIS device did, beside the
 * visit's pack, and draws an item's history from it: who, when, what changed, and what an amendment after
 * the close said. When the contract gains the read, this file's `HistoryEntry` is what the read maps onto and
 * only the source changes.
 *
 * A ledger entry is joined to the outbox item that carries it by the item's intent key: while the item is
 * unsent the entry is "waiting" (or "failed"); once the item is sent, or forgotten by the outbox a day later,
 * the entry is "sent". An entry whose item the person discarded is removed (`removeEntry`).
 *
 * Nothing about a child is in an entry: an answer is one of the contract's `ItemAnswer`s, whose counts are
 * of adults and equipment and whose pictures are of places.
 */

export interface LedgerEntry {
  /** The intent key of the outbox item (or the amendment's own key). */
  key: string;
  itemKey: string;
  /** An answer before the close, an amendment after it, or a picture put on the item as evidence. */
  kind: "answer" | "amendment" | "evidence";
  /** The device's own sequence number of the item. */
  seq: number;
  at: IsoDateTime;
  /** Without the files of a picture answer (they are the outbox's photo items). */
  value: ItemAnswer;
  outcome: ChecklistAnswer | null;
  note?: string;
  /** Pictures that came with the answer. */
  files: number;
  by: Pick<OfficialRef, "id" | "name">;
  /** An amendment's reason (10 to 500 characters). */
  reason?: string;
}

export interface VisitLedger {
  inspectionId: string;
  entries: LedgerEntry[];
}

/** The most entries kept for one visit: a bound, not a limit anyone meets (a visit has dozens of items). */
export const LEDGER_MAX = 2000;

export const emptyLedger = (inspectionId: string): VisitLedger => ({ inspectionId, entries: [] });

/** Adds an entry; one with the same key replaces the earlier (a retried write is one change). */
export function addEntry(ledger: VisitLedger, entry: LedgerEntry): VisitLedger {
  const rest = ledger.entries.filter((e) => e.key !== entry.key);
  return { ...ledger, entries: [...rest, entry].slice(-LEDGER_MAX) };
}

/**
 * The entry with every free word taken out (the text of an answer, its note, the reasons): what the server refused for
 * naming a person must not stay on the phone in the ledger either (`withoutWords` does the same for the outbox item).
 */
export function entryWithoutWords(entry: LedgerEntry): LedgerEntry {
  const { note: _note, reason: _reason, ...rest } = entry;
  return { ...rest, value: valueWithoutWords(entry.value) };
}

/** Blanks the words of the entry with this key; the ledger itself when there is none. */
export function blankEntryWords(ledger: VisitLedger, key: string): VisitLedger {
  const at = ledger.entries.findIndex((e) => e.key === key);
  if (at < 0) return ledger;
  const entries = [...ledger.entries];
  entries[at] = entryWithoutWords(entries[at]!);
  return { ...ledger, entries };
}

export function removeEntry(ledger: VisitLedger, key: string): VisitLedger {
  return ledger.entries.some((e) => e.key === key)
    ? { ...ledger, entries: ledger.entries.filter((e) => e.key !== key) }
    : ledger;
}

export type EntryState = "waiting" | "failed" | "sent";

/** What the outbox says of an entry: waiting, failed (the person decides), or sent (also when the outbox forgot it). */
export function stateOf(entry: LedgerEntry, outbox: readonly OutboxItem[]): EntryState {
  const item = outbox.find((i) => i.key === entry.key && !i.parentId);
  if (!item) return "sent";
  if (item.state === "sent") return "sent";
  return item.state === "failed" ? "failed" : "waiting";
}

export interface HistoryEntry extends LedgerEntry {
  state: EntryState;
  /** The first answer, a change of the outcome, a change of the value with the same outcome, or evidence added. */
  change: "first" | "outcome" | "value" | "evidence";
  /** The outcome before this entry (`undefined` for the first answer). */
  before?: ChecklistAnswer | null;
}

/** An item's changes, oldest first, each with its state and what it changed. A failed entry is listed, never counted as the answer. */
export function historyOf(
  ledger: VisitLedger | null | undefined,
  itemKey: string,
  outbox: readonly OutboxItem[],
): HistoryEntry[] {
  if (!ledger) return [];
  const mine = ledger.entries
    .filter((e) => e.itemKey === itemKey)
    .sort((a, b) => a.at.localeCompare(b.at) || a.seq - b.seq);
  const out: HistoryEntry[] = [];
  let standing: LedgerEntry | undefined;
  for (const entry of mine) {
    const state = stateOf(entry, outbox);
    if (entry.kind === "evidence") {
      out.push({ ...entry, state, change: "evidence" });
      continue;
    }
    const change: HistoryEntry["change"] = !standing
      ? "first"
      : standing.outcome !== entry.outcome
        ? "outcome"
        : "value";
    out.push({
      ...entry,
      state,
      change,
      ...(standing ? { before: standing.outcome } : {}),
    });
    if (state !== "failed") standing = entry;
  }
  return out;
}

/** The answer that stands now: the latest entry that did not fail. */
export function standingOf(history: readonly HistoryEntry[]): HistoryEntry | undefined {
  for (let i = history.length - 1; i >= 0; i -= 1) {
    const e = history[i]!;
    if (e.kind !== "evidence" && e.state !== "failed") return e;
  }
  return undefined;
}

/** The pictures put on the item as evidence from this device (not the ones that failed). */
export const evidenceCountOf = (history: readonly HistoryEntry[]): number =>
  history.filter((e) => e.kind === "evidence" && e.state !== "failed").length;

/** How many times the answer changed (the first answer is not a change). */
export const changesOf = (history: readonly HistoryEntry[]): number => {
  const answers = history.filter((e) => e.kind !== "evidence" && e.state !== "failed").length;
  return answers > 0 ? answers - 1 : 0;
};

/** The ledger as it was kept, read defensively: anything that is not a ledger of this visit is empty. */
export function readLedger(raw: unknown, inspectionId: string): VisitLedger {
  if (typeof raw !== "object" || raw === null) return emptyLedger(inspectionId);
  const r = raw as Partial<VisitLedger>;
  if (r.inspectionId !== inspectionId || !Array.isArray(r.entries))
    return emptyLedger(inspectionId);
  return {
    inspectionId,
    entries: r.entries.filter(
      (e): e is LedgerEntry =>
        typeof e === "object" &&
        e !== null &&
        typeof e.key === "string" &&
        typeof e.itemKey === "string" &&
        typeof e.seq === "number" &&
        typeof e.at === "string",
    ),
  };
}
