/**
 * The AI draft layer (ADR 0039 §4–6): a member's AI drafts live in that member's editor, outside
 * the shared document. Each draft records the state (a fingerprint) of every element it touches
 * when it was made. When someone else changes or deletes one of those elements, the draft is
 * marked "Changed by <name>, check again" and Keep is disabled until the member asks AI to redo
 * it or discards it. A person's change marks a draft — never the other way round.
 *
 * Pure: the editor calls `markRemoteChanges` from its Live Board observer (with the name it
 * looked up from the update's `from` peer key, or null) and `keepable` before Keep, which then
 * runs `acceptProposal` (one batch, source `ai`, the normal versioned save).
 */
import { formationTokenIds } from "./board-ops";
import type { StudioAiOp } from "./ai-proposal";
import type { BoardContent } from "./schema";

export type DraftStatus = "ready" | "changed" | "kept" | "discarded";

export interface StudioDraft {
  /** Stable id (the proposal's id): Keep accepts the proposal with this id. */
  id: string;
  /** What the coach sees ("Warm-up: rondo 4v1"). */
  title: string;
  summary: string;
  ops: readonly StudioAiOp[];
  /** Element id → its fingerprint when the draft was made (null = it did not exist then). */
  bases: Readonly<Record<string, string | null>>;
  status: DraftStatus;
  /** Who changed a touched element (status `changed`); null = someone the editor can't name. */
  changedBy: string | null;
}

type Collection = "tokens" | "arrows" | "zones" | "equipment" | "notes";
const COLLECTIONS: readonly Collection[] = ["tokens", "arrows", "zones", "equipment", "notes"];

/** A stable fingerprint of one element on the board, or null when it is not there. */
export function elementFingerprint(b: BoardContent, id: string): string | null {
  for (const c of COLLECTIONS) {
    const el = (b[c] as readonly { id: string }[]).find((e) => e.id === id);
    if (el) return stableJson(el);
  }
  return null;
}

function stableJson(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(stableJson).join(",")}]`;
  if (v && typeof v === "object") {
    const o = v as Record<string, unknown>;
    return `{${Object.keys(o)
      .sort()
      .map((k) => `${JSON.stringify(k)}:${stableJson(o[k])}`)
      .join(",")}}`;
  }
  return JSON.stringify(v ?? null);
}

/** The existing elements a list of AI ops reads or changes (new tokens' refs are not elements). */
export function touchedIds(b: BoardContent, ops: readonly StudioAiOp[]): string[] {
  const ids = new Set<string>();
  const exists = (id: string | null | undefined) => !!id && elementFingerprint(b, id) !== null;
  for (const op of ops) {
    switch (op.op) {
      case "move":
      case "relabel":
      case "instruct":
      case "remove":
        if (exists(op.id)) ids.add(op.id);
        break;
      case "add_arrow":
        if (exists(op.fromTokenId)) ids.add(op.fromTokenId);
        if (exists(op.toTokenId)) ids.add(op.toTokenId!);
        break;
      case "add_step":
        for (const m of op.moves) if (exists(m.id)) ids.add(m.id);
        break;
      case "formation":
        for (const id of formationTokenIds(b, op.side)) ids.add(id);
        break;
      case "add_token":
        break;
    }
  }
  return [...ids];
}

/** A new draft over `board` (status `ready`). */
export function createDraft(
  board: BoardContent,
  d: { id: string; title: string; summary: string; ops: readonly StudioAiOp[] },
): StudioDraft {
  const bases: Record<string, string | null> = {};
  for (const id of touchedIds(board, d.ops)) bases[id] = elementFingerprint(board, id);
  return { ...d, bases, status: "ready", changedBy: null };
}

/** The element ids a draft is working on (the AI cursor's `drafting` list). */
export const draftingIds = (drafts: readonly StudioDraft[]): string[] => [
  ...new Set(drafts.filter((d) => d.status === "ready").flatMap((d) => Object.keys(d.bases))),
];

/**
 * After a remote update: every ready draft whose touched element now differs from its base (or
 * is gone) is marked `changed` by `byName` (null = unknown peer). Drafts already changed keep
 * the first name; kept / discarded drafts are left alone. Returns the same array when nothing
 * changed.
 */
export function markRemoteChanges(
  drafts: readonly StudioDraft[],
  board: BoardContent,
  byName: string | null,
): readonly StudioDraft[] {
  let touched = false;
  const next = drafts.map((d) => {
    if (d.status !== "ready") return d;
    const moved = Object.entries(d.bases).some(
      ([id, base]) => elementFingerprint(board, id) !== base,
    );
    if (!moved) return d;
    touched = true;
    return { ...d, status: "changed" as const, changedBy: byName };
  });
  return touched ? next : drafts;
}

/** Keep is allowed only on a draft that nobody changed underneath. */
export const keepable = (d: StudioDraft): boolean => d.status === "ready" && d.ops.length > 0;

export function setDraftStatus(
  drafts: readonly StudioDraft[],
  ids: readonly string[],
  status: "kept" | "discarded",
): StudioDraft[] {
  const set = new Set(ids);
  return drafts.map((d) =>
    set.has(d.id) && (status === "discarded" || keepable(d)) ? { ...d, status } : d,
  );
}

/** The name in the conflict mark: the person, or the caller's word for "someone else". */
export const changedByName = (d: StudioDraft, someoneElse = "someone else"): string =>
  d.changedBy?.trim() || someoneElse;

/** The English conflict mark (apps translate with `changedByName`). */
export const conflictMark = (d: StudioDraft): string | null =>
  d.status === "changed" ? `Changed by ${changedByName(d)}, check again` : null;
