/**
 * The StudioDocument layer: named operation batches for undo/redo, remote-merge conflict
 * detection, AI proposals, and audit summaries (ids and counts only).
 *
 * Every batch is one undo step. Remote changes win by default (last-writer at element level).
 * AI proposals never touch the board until a human accepts them.
 */
import {
  applyCommand,
  createHistory,
  execute,
  seal,
  undo,
  redo,
  type BoardCommand,
  type BoardHistory,
} from "./commands";
import type { BoardContent, BoardElement } from "./schema";
import { findElement, safeParseBoardContent } from "./schema";
import type { Iso } from "../core/ids";

// ================================================================================
// Public types
// ================================================================================

export type BatchSource = "user" | "ai";

export interface BatchActor {
  userId: string;
  name: string;
}

export interface OperationBatch {
  id: string;
  name: string;
  ops: readonly BoardCommand[];
  actor: BatchActor;
  source: BatchSource;
  reason: string | null;
  at: Iso;
}

export interface BatchSummary {
  id: string;
  name: string;
  source: BatchSource;
  actorId: string;
  opCount: number;
  byType: Readonly<Record<string, number>>;
  elementIds: readonly string[];
}

export interface StudioConflict {
  kind: "deleted_remotely";
  elementId: string;
  batchId: string;
  element: BoardElement;
}

export interface StudioDocument {
  history: BoardHistory;
  /** Batches committed since the last audit drain (oldest first). */
  committed: readonly OperationBatch[];
  proposals: readonly OperationBatch[];
  /** Element id → the batch that last touched it, since the last remote sync. */
  edited: Readonly<Record<string, string>>;
  /**
   * The batch a gesture is still adding to (a drag, a text edit), or null. Its ops share one
   * undo step until `sealBatch`.
   */
  open?: string | null;
}

/** The fixed operation names a batch carries (an audit label, never free text). */
export const BATCH_NAMES = [
  "add",
  "remove",
  "move",
  "edit",
  "duplicate",
  "paste",
  "arrange",
  "layer",
  "keyframe",
  "step",
  "formation.apply",
  "formation.mirror",
  "formation.snap",
  "formation.detach",
  "formation.capture",
  "squad.place",
  "squad.replace",
  "squad.remove",
  "surface",
  "sets",
  "sequence",
  "restore",
  "undo",
  "redo",
  "ai.proposal",
] as const;
export type BatchName = (typeof BATCH_NAMES)[number];

export const isBatchName = (v: unknown): v is BatchName =>
  typeof v === "string" && (BATCH_NAMES as readonly string[]).includes(v);

/** Most batch summaries one save (or one live flush) reports; older ones fold into the first. */
export const MAX_BATCH_SUMMARIES = 50;
/** Most element ids one summary lists. */
export const MAX_SUMMARY_ELEMENT_IDS = 200;

// ================================================================================
// Document creation and queries
// ================================================================================

export function createStudioDocument(content: BoardContent): StudioDocument {
  return {
    history: createHistory(content),
    committed: [],
    proposals: [],
    edited: {},
    open: null,
  };
}

export function contentOf(doc: StudioDocument): BoardContent {
  return doc.history.present;
}

// ================================================================================
// Element ID extraction
// ================================================================================

export function opElementIds(op: BoardCommand): string[] {
  switch (op.type) {
    case "add":
      return op.elements.map((e) => e.id);
    case "remove":
      return [...op.ids];
    case "translate":
      return [...op.ids];
    case "update":
      return [op.id];
    case "frame_positions":
      return Object.keys(op.positions);
    case "frame_patch":
      return Object.keys(op.patches);
    case "replace":
      return [];
  }
}

// ================================================================================
// Batch operations
// ================================================================================

export function commitBatch(doc: StudioDocument, batch: OperationBatch): StudioDocument {
  if (batch.ops.length === 0) return doc;

  // Apply every op with coalesceKey, then seal so the whole batch is ONE undo step
  let h = seal(doc.history);
  for (const op of batch.ops) {
    h = execute(h, op, { coalesceKey: "batch:" + batch.id });
  }
  h = seal(h);

  // Record which elements this batch touched
  const newEdited: Record<string, string> = { ...doc.edited };
  for (const op of batch.ops) {
    for (const id of opElementIds(op)) {
      newEdited[id] = batch.id;
    }
  }

  return {
    ...doc,
    history: h,
    committed: [...doc.committed, batch],
    edited: newEdited,
    open: null,
  };
}

/**
 * Adds ops to a gesture's batch: the first call opens it (like `commitBatch`, without sealing),
 * later calls with the same batch id append to the same committed batch and the same undo step.
 * A different id seals the open batch first. Call `sealBatch` when the gesture ends.
 */
export function extendBatch(doc: StudioDocument, batch: OperationBatch): StudioDocument {
  if (batch.ops.length === 0) return doc;
  const reopening = doc.open === batch.id && doc.committed.at(-1)?.id === batch.id;
  let h = reopening ? doc.history : seal(doc.history);
  for (const op of batch.ops) h = execute(h, op, { coalesceKey: "batch:" + batch.id });
  const edited: Record<string, string> = { ...doc.edited };
  for (const op of batch.ops) for (const id of opElementIds(op)) edited[id] = batch.id;
  const committed = reopening
    ? [
        ...doc.committed.slice(0, -1),
        { ...doc.committed.at(-1)!, ops: [...doc.committed.at(-1)!.ops, ...batch.ops] },
      ]
    : [...doc.committed, batch];
  return { ...doc, history: h, committed, edited, open: batch.id };
}

/** Ends the open gesture batch: the next edit is its own undo step. */
export function sealBatch(doc: StudioDocument): StudioDocument {
  if (!doc.open && doc.history.past.at(-1)?.coalesceKey == null) return doc;
  return { ...doc, history: seal(doc.history), open: null };
}

/** The meta of a batch an undo / redo records (`name` is set by the call). */
export type BatchMeta = Omit<OperationBatch, "ops" | "name">;

function recordStep(
  doc: StudioDocument,
  history: BoardHistory,
  ops: readonly BoardCommand[],
  name: "undo" | "redo",
  meta: BatchMeta | undefined,
): StudioDocument {
  if (!meta || history === doc.history) return { ...doc, history, open: null };
  const batch: OperationBatch = { ...meta, name, ops };
  const edited: Record<string, string> = { ...doc.edited };
  for (const op of ops) for (const id of opElementIds(op)) edited[id] = batch.id;
  return { ...doc, history, committed: [...doc.committed, batch], edited, open: null };
}

/**
 * Undoes the last step. With `meta` the undo is itself recorded as a batch (named "undo", its
 * ops the inverse commands), so the audit trail shows it like any other edit.
 */
export function undoBatch(doc: StudioDocument, meta?: BatchMeta): StudioDocument {
  const sealed = seal(doc.history);
  const step = sealed.past.at(-1);
  const history = undo(sealed);
  return recordStep(doc, history, step ? step.backward : [], "undo", meta);
}

/** Redoes the next step; with `meta` the redo is recorded as a batch named "redo". */
export function redoBatch(doc: StudioDocument, meta?: BatchMeta): StudioDocument {
  const step = doc.history.future[0];
  const history = redo(seal(doc.history));
  return recordStep(doc, history, step ? step.forward : [], "redo", meta);
}

// ================================================================================
// Batch summary
// ================================================================================

export function summarizeBatch(batch: OperationBatch): BatchSummary {
  const byType: Record<string, number> = {};
  const elementIdSet = new Set<string>();

  for (const op of batch.ops) {
    const type = op.type;
    byType[type] = (byType[type] ?? 0) + 1;
    for (const id of opElementIds(op)) {
      elementIdSet.add(id);
    }
  }

  return {
    id: batch.id,
    name: batch.name,
    source: batch.source,
    actorId: batch.actor.userId,
    opCount: batch.ops.length,
    byType,
    elementIds: [...elementIdSet].sort().slice(0, MAX_SUMMARY_ELEMENT_IDS),
  };
}

/**
 * Summaries for a drained list of batches, at most `MAX_BATCH_SUMMARIES`: when there are more,
 * the oldest fold into one summary (counts added, ids merged) so nothing goes unreported.
 */
export function summarizeBatches(batches: readonly OperationBatch[]): BatchSummary[] {
  // One summary per batch id (a gesture re-opened after a seal shares its id): merge them.
  const byId = new Map<string, OperationBatch>();
  for (const b of batches) {
    if (b.ops.length === 0) continue;
    const prev = byId.get(b.id);
    byId.set(b.id, prev ? { ...prev, ops: [...prev.ops, ...b.ops] } : b);
  }
  const all = [...byId.values()].map(summarizeBatch);
  if (all.length <= MAX_BATCH_SUMMARIES) return all;
  const fold = all.slice(0, all.length - MAX_BATCH_SUMMARIES + 1);
  const byType: Record<string, number> = {};
  const ids = new Set<string>();
  for (const s of fold) {
    for (const [k, v] of Object.entries(s.byType)) byType[k] = (byType[k] ?? 0) + v;
    for (const id of s.elementIds) ids.add(id);
  }
  const first = fold[0]!;
  const folded: BatchSummary = {
    id: first.id,
    name: first.name,
    source: fold.some((s) => s.source === "ai") ? "ai" : "user",
    actorId: first.actorId,
    opCount: fold.reduce((n, s) => n + s.opCount, 0),
    byType,
    elementIds: [...ids].sort().slice(0, MAX_SUMMARY_ELEMENT_IDS),
  };
  return [folded, ...all.slice(all.length - MAX_BATCH_SUMMARIES + 1)];
}

// ================================================================================
// Audit drain
// ================================================================================

/**
 * Takes the committed batches for the audit trail. An open gesture batch stays (it is still
 * growing); it is reported by the next drain once sealed.
 */
export function drainCommitted(doc: StudioDocument): {
  doc: StudioDocument;
  batches: OperationBatch[];
} {
  const open = doc.open ? doc.committed.at(-1) : undefined;
  const keep = open && open.id === doc.open ? [open] : [];
  return {
    doc: { ...doc, committed: keep },
    batches: doc.committed.slice(0, doc.committed.length - keep.length),
  };
}

/** Forgets batches the server has recorded (after a save or a live flush succeeded). */
export function dropCommitted(doc: StudioDocument, ids: ReadonlySet<string>): StudioDocument {
  const committed = doc.committed.filter((b) => !ids.has(b.id) || b.id === doc.open);
  return committed.length === doc.committed.length ? doc : { ...doc, committed };
}

// ================================================================================
// Sync tracking
// ================================================================================

export function markSynced(doc: StudioDocument): StudioDocument {
  return {
    ...doc,
    edited: {},
  };
}

// ================================================================================
// Remote update and conflict detection
// ================================================================================

export function receiveRemote(
  doc: StudioDocument,
  remote: BoardContent,
): { doc: StudioDocument; conflicts: StudioConflict[] } {
  const before = doc.history.present;
  const conflicts: StudioConflict[] = [];

  // A conflict is an element in `edited` that exists in `before` and does not exist in `remote`
  for (const [elementId, batchId] of Object.entries(doc.edited)) {
    const afterElement = findElement(remote, elementId);
    if (afterElement !== null) continue; // Element still exists, no conflict

    const beforeElement = findElement(before, elementId);
    if (beforeElement === null) continue; // Element was already deleted locally, no conflict

    // Element was edited locally and deleted remotely → conflict
    conflicts.push({
      kind: "deleted_remotely",
      elementId,
      batchId,
      element: beforeElement,
    });
  }

  // Remote wins; bump revision
  const newHistory: BoardHistory = {
    present: remote,
    past: doc.history.past,
    future: doc.history.future,
    revision: doc.history.revision + 1,
  };

  return {
    doc: {
      ...doc,
      history: newHistory,
      // Do not clear `edited`
    },
    conflicts,
  };
}

export function resolveConflict(
  doc: StudioDocument,
  c: StudioConflict,
  choice: "restore" | "accept",
  batch: Omit<OperationBatch, "ops">,
): StudioDocument {
  if (choice === "restore") {
    // Commit a batch that adds the element back
    const fullBatch: OperationBatch = {
      ...batch,
      ops: [{ type: "add", elements: [c.element] }],
    };
    return commitBatch(doc, fullBatch);
  } else {
    // Accept the deletion: remove from `edited`
    const newEdited = { ...doc.edited };
    delete newEdited[c.elementId];
    return { ...doc, edited: newEdited };
  }
}

// ================================================================================
// AI proposals
// ================================================================================

export function proposeBatch(doc: StudioDocument, batch: OperationBatch): StudioDocument {
  if (batch.source !== "ai") {
    throw new Error("proposals must have source ai");
  }

  // Store the batch in proposals, replacing one with the same id
  const proposals = [...doc.proposals.filter((p) => p.id !== batch.id), batch];

  // NEVER touch the board
  return { ...doc, proposals };
}

export function rejectProposal(doc: StudioDocument, id: string): StudioDocument {
  return {
    ...doc,
    proposals: doc.proposals.filter((p) => p.id !== id),
  };
}

export function previewProposal(
  doc: StudioDocument,
  id: string,
): { ok: true; content: BoardContent } | { ok: false; error: string } {
  const proposal = doc.proposals.find((p) => p.id === id);
  if (!proposal) {
    return { ok: false, error: "Proposal not found" };
  }

  // Apply ops to contentOf(doc) WITHOUT committing
  let content = contentOf(doc);
  for (const op of proposal.ops) {
    content = applyCommand(content, op).content;
  }

  // Validate the result
  const result = safeParseBoardContent(content);
  if (!result.ok) {
    return { ok: false, error: result.error.issues[0]?.message ?? "Invalid board" };
  }

  return { ok: true, content: result.content };
}

export function acceptProposal(
  doc: StudioDocument,
  id: string,
  actor: BatchActor,
  at: Iso,
): { ok: true; doc: StudioDocument } | { ok: false; doc: StudioDocument; error: string } {
  const proposal = doc.proposals.find((p) => p.id === id);
  if (!proposal) {
    return { ok: false, doc, error: "Proposal not found" };
  }

  // Preview first
  const preview = previewProposal(doc, id);
  if (!preview.ok) {
    return { ok: false, doc, error: preview.error };
  }

  // Commit the proposal with the human actor
  const batch: OperationBatch = {
    ...proposal,
    actor,
    at,
    // source stays "ai"
  };

  const newDoc = commitBatch(doc, batch);

  // Remove the proposal
  return {
    ok: true,
    doc: rejectProposal(newDoc, id),
  };
}

// ================================================================================
// Content diff
// ================================================================================

function same(a: unknown, b: unknown): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

export function diffContent(
  before: BoardContent,
  after: BoardContent,
): { added: string[]; removed: string[]; changed: string[] } {
  const beforeElements = [
    ...before.tokens,
    ...before.arrows,
    ...before.zones,
    ...before.equipment,
    ...before.notes,
  ];

  const afterElements = [
    ...after.tokens,
    ...after.arrows,
    ...after.zones,
    ...after.equipment,
    ...after.notes,
  ];

  const beforeById = new Map(beforeElements.map((e) => [e.id, e]));
  const afterById = new Map(afterElements.map((e) => [e.id, e]));

  const allIds = new Set([...beforeById.keys(), ...afterById.keys()]);

  const added: string[] = [];
  const removed: string[] = [];
  const changed: string[] = [];

  for (const id of allIds) {
    const inBefore = beforeById.has(id);
    const inAfter = afterById.has(id);

    if (!inBefore && inAfter) {
      added.push(id);
    } else if (inBefore && !inAfter) {
      removed.push(id);
    } else if (inBefore && inAfter) {
      if (!same(beforeById.get(id), afterById.get(id))) {
        changed.push(id);
      }
    }
  }

  return {
    added: added.sort(),
    removed: removed.sort(),
    changed: changed.sort(),
  };
}
