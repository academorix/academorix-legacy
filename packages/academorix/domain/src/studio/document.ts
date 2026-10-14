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
import type { Iso } from "../ids";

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
  committed: readonly OperationBatch[];
  proposals: readonly OperationBatch[];
  edited: Readonly<Record<string, string>>;
}

// ================================================================================
// Document creation and queries
// ================================================================================

export function createStudioDocument(content: BoardContent): StudioDocument {
  return {
    history: createHistory(content),
    committed: [],
    proposals: [],
    edited: {},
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
  let h = doc.history;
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
  };
}

export function undoBatch(doc: StudioDocument): StudioDocument {
  return {
    ...doc,
    history: undo(doc.history),
    // Keep edited, committed, proposals as they are
  };
}

export function redoBatch(doc: StudioDocument): StudioDocument {
  return {
    ...doc,
    history: redo(doc.history),
    // Keep edited, committed, proposals as they are
  };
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
    elementIds: [...elementIdSet].sort(),
  };
}

// ================================================================================
// Audit drain
// ================================================================================

export function drainCommitted(doc: StudioDocument): {
  doc: StudioDocument;
  batches: OperationBatch[];
} {
  return {
    doc: { ...doc, committed: [] },
    batches: [...doc.committed],
  };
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
