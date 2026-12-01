import type {
  ChecklistAnswer,
  ChecklistItem,
  ChecklistPackItem,
  ChecklistSectionKey,
  CloseMissing,
  EvidenceType,
  FindingSeverity,
  VisitChecklist,
  VisitClosePreview,
  VisitPackItem,
} from "@academorix/oversight-api";
import {
  evidenceMissingFor,
  findingMissingFor,
  severityRaises,
} from "@academorix/oversight-api/checklist";

import {
  evidenceCountOf,
  historyOf,
  standingOf,
  type HistoryEntry,
  type VisitLedger,
} from "./answer-ledger.function.ts";
import type { OutboxItem } from "./outbox.function.ts";

/*
 * What the checklist screens show of a visit's pack, as pure functions (no React: the node test runs this
 * file as it is). The visit's pack (`getVisitPack`) says WHAT is asked: the items, their types, evidence
 * rules, severity. The older checklist (`getVisitChecklist`, with the outbox laid over it) says what the
 * server holds of each answer; the device's ledger says what this phone answered and when. This file joins
 * the three into one state per item, groups the items by section, adds up the progress, says what an item
 * still needs before the visit can close, and works out the close preview from what the device holds (the
 * server's preview is the authority; the device's is what shows while items wait to be sent, and with no
 * connection).
 *
 * Nothing here decides who may answer (`canAnswer` is the server's) and nothing counts children: an item is
 * about adults, equipment and places.
 */

export const SECTION_ORDER: readonly ChecklistSectionKey[] = [
  "open_findings",
  "licensing",
  "people",
  "safeguarding",
  "health_safety",
  "facilities",
];

export interface ItemState {
  item: VisitPackItem;
  /** The older checklist's row for the same item (same key): the server's outcome, note, photos and finding. */
  legacy: ChecklistItem | undefined;
  section: ChecklistSectionKey;
  history: HistoryEntry[];
  /** The answer that stands (the device's latest that did not fail). */
  standing: HistoryEntry | undefined;
  outcome: ChecklistAnswer | null;
  /** Answered: a standing answer, or an outcome the server already holds. A note or a text has no outcome. */
  answered: boolean;
  /** Files on the item: pictures kept on it by the older checklist, evidence added, and a picture answer's. */
  files: number;
  /** The answer, a picture or an item of it waits on this device. */
  pending: boolean;
  findingId: string | undefined;
  /** A finding is recorded for the item: the server holds one, or one waits on this phone (not a failed one). */
  hasFinding: boolean;
}

/** The section an item is shown in: a re-check of an open finding goes first. */
export const sectionOf = (item: VisitPackItem): ChecklistSectionKey =>
  item.recheckOf ? "open_findings" : item.section;

export function buildItemStates(
  items: readonly VisitPackItem[],
  checklist: VisitChecklist,
  ledger: VisitLedger | null,
  outbox: readonly OutboxItem[],
  pendingItems: ReadonlySet<string> = new Set(),
): ItemState[] {
  const legacy = new Map(checklist.sections.flatMap((s) => s.items).map((i) => [i.id, i]));
  return items.map((item) => {
    const row = legacy.get(item.key);
    const history = historyOf(ledger, item.key, outbox);
    const standing = standingOf(history);
    const outcome = standing ? standing.outcome : (row?.answer ?? null);
    const answered = standing !== undefined || (row?.answer ?? null) !== null;
    const files =
      (row?.photoList.length ?? 0) +
      evidenceCountOf(history) +
      (standing && "evidence" in standing.value ? standing.files : 0);
    return {
      item,
      legacy: row,
      section: sectionOf(item),
      history,
      standing,
      outcome,
      answered,
      files,
      pending: pendingItems.has(item.key) || history.some((h) => h.state === "waiting"),
      findingId: row?.findingId,
      hasFinding:
        row?.findingId !== undefined ||
        outbox.some(
          (o) =>
            o.payload?.kind === "finding" && o.payload.itemId === item.key && o.state !== "failed",
        ),
    };
  });
}

export interface SectionView {
  key: ChecklistSectionKey;
  items: ItemState[];
  answered: number;
}

/** The items by section, in the order of the checklist, empty sections left out; an item keeps the pack's order inside. */
export function sectionsOf(states: readonly ItemState[]): SectionView[] {
  return SECTION_ORDER.flatMap((key) => {
    const items = states.filter((s) => s.section === key);
    return items.length ? [{ key, items, answered: items.filter((i) => i.answered).length }] : [];
  });
}

export function progressOf(states: readonly ItemState[]): { items: number; answered: number } {
  return { items: states.length, answered: states.filter((s) => s.answered).length };
}

/* ------------------------------------------------------------------------------ evidence */

export interface EvidenceStatus {
  rule: "never" | "always" | "when_not_met";
  types: readonly EvidenceType[];
  max: number;
  have: number;
  /** The item needs evidence it does not have yet, given its answer now: the visit cannot close until it does. */
  required: boolean;
  /** Another file fits. */
  room: boolean;
  /** The rule asks for evidence only if the answer turns out not met, and the item has no answer yet. */
  conditional: boolean;
}

export function evidenceStatus(
  item: ChecklistPackItem,
  outcome: ChecklistAnswer | null,
  files: number,
): EvidenceStatus {
  const e = item.evidence;
  return {
    rule: e.when,
    types: e.types,
    max: e.max,
    have: files,
    required: evidenceMissingFor(item, outcome, files),
    room: files < e.max,
    conditional: e.when === "when_not_met" && outcome !== "not_met",
  };
}

/* ------------------------------------------------------------------------------ the close */

const emptyCounts = (): Record<ChecklistAnswer, number> => ({
  met: 0,
  not_met: 0,
  not_seen: 0,
  not_applicable: 0,
});

/**
 * What the visit still needs before it can close, from what this device holds: the same four things the
 * server's `getVisitClosePreview` lists (unanswered, evidence missing, a reason missing, a finding missing). The server's list
 * stands when it has seen everything; this one is what shows while answers wait on the phone, and offline.
 */
export function localClosePreview(
  states: readonly ItemState[],
  checklist: VisitChecklist,
): VisitClosePreview {
  const missing: CloseMissing[] = [];
  const outcomes = emptyCounts();
  let answered = 0;
  for (const s of states) {
    if (!s.answered) {
      missing.push({ itemKey: s.item.key, kind: "unanswered" });
      continue;
    }
    answered += 1;
    if (s.outcome) outcomes[s.outcome] += 1;
    if (findingMissingFor(s.outcome, s.hasFinding))
      missing.push({ itemKey: s.item.key, kind: "finding_missing" });
    if (evidenceMissingFor(s.item, s.outcome, s.files))
      missing.push({ itemKey: s.item.key, kind: "evidence_missing" });
    const needsReason = s.outcome === "not_seen" || s.outcome === "not_applicable";
    const gaveReason = s.standing
      ? s.standing.value.kind === "outcome"
        ? Boolean(s.standing.value.reason)
        : s.standing.value.kind !== "sample"
      : Boolean(s.legacy?.note);
    if (needsReason && !gaveReason) missing.push({ itemKey: s.item.key, kind: "reason_missing" });
  }
  return {
    inspectionId: checklist.inspection.id,
    canClose: missing.length === 0,
    missing,
    totals: { items: states.length, answered },
    outcomes,
    findings: checklist.findings.length,
    integrityRequired: true,
    handshake: checklist.handshake?.close ?? "not_started",
  };
}

/**
 * The preview the close sheet shows. The server's stands when nothing of the visit waits on the phone and it
 * has been read; otherwise the device's own, which also carries the server's handshake state.
 */
export function previewOf(
  local: VisitClosePreview,
  server: VisitClosePreview | undefined,
  unsent: number,
): { preview: VisitClosePreview; source: "server" | "device" } {
  if (!server || unsent > 0) return { preview: local, source: "device" };
  return { preview: server, source: "server" };
}

export const MISSING_ORDER: readonly CloseMissing["kind"][] = [
  "unanswered",
  "evidence_missing",
  "reason_missing",
  "finding_missing",
];

/** The missing things grouped by kind, each kind in the pack's item order. */
export function missingByKind(
  missing: readonly CloseMissing[],
  order: readonly string[],
): { kind: CloseMissing["kind"]; keys: string[] }[] {
  const at = new Map(order.map((k, i) => [k, i]));
  return MISSING_ORDER.flatMap((kind) => {
    const keys = missing
      .filter((m) => m.kind === kind)
      .map((m) => m.itemKey)
      .sort((a, b) => (at.get(a) ?? 0) - (at.get(b) ?? 0));
    return keys.length ? [{ kind, keys }] : [];
  });
}

/* ------------------------------------------------------------------------------ severity */

const RANK: Record<FindingSeverity, number> = { minor: 1, major: 2, critical: 3 };
export const SEVERITIES_UP: readonly FindingSeverity[] = ["minor", "major", "critical"];

/** The severities an inspector may raise a pack's to: strictly higher, never lower. */
export const raisesTo = (pack: FindingSeverity): FindingSeverity[] =>
  SEVERITIES_UP.filter((s) => RANK[s] > RANK[pack]);

export const isRaise = (pack: FindingSeverity, chosen: FindingSeverity): boolean =>
  RANK[chosen] > RANK[pack] && severityRaises(pack, chosen);

/** The reason a raise needs: 10 to 120 characters (it is written into the finding's own words). */
export const RAISE_REASON_MIN = 10;
export const RAISE_REASON_MAX = 120;
export const WHAT_MAX = 500;

/**
 * The words of a finding with the reason of a raise written under them. The contract has no field for a
 * raise's reason yet (a gap), so the reason is a line of the finding's own text; `lead` is the catalogue's
 * words for it ("Raised because").
 */
export function composeWhat(what: string, raise: { lead: string; reason: string } | null): string {
  const base = what.trim();
  if (!raise) return base;
  return `${base}\n${raise.lead}: ${raise.reason.trim()}`;
}

/** How much of the 500 characters the finding's own words may use when a raise's line goes with them. */
export function whatBudget(raise: { lead: string; reason: string } | null): number {
  if (!raise) return WHAT_MAX;
  return Math.max(0, WHAT_MAX - (raise.lead.length + 2 + raise.reason.trim().length) - 1);
}
