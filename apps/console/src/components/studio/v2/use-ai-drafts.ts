import type { StudioAiProposal, StudioSessionDraft } from "@academorix/api";
import type { AgentState } from "@academorix/collaboration";
import {
  createDraft,
  draftingIds,
  keepable,
  markRemoteChanges,
  setDraftStatus,
  type BoardContent,
  type StudioDraft,
} from "@academorix/domain";
import { useCallback, useMemo, useRef, useState } from "react";

/*
 * Academorix AI's drafts in this member's editor (ADR 0039 §4–6). Drafts live here, outside
 * the shared document: each records the elements it touches (`createDraft`); a remote change to
 * one marks it "Changed by <name>, check again" (`markRemoteChanges`) and Keep is disabled.
 * Keep hands the draft to the editor, which commits it with `keepAiDraft` (acceptProposal: one
 * batch, source `ai`, the normal versioned save, audited as ids and counts). Stop discards every
 * open draft and takes the AI off the board.
 *
 * Set and sequence boards get blocks with no ops: those are kept with `draftBlockInto`.
 */

/** A drafted session block (any sport): what the strip and the set / sequence builders show. */
export interface DraftBlock {
  id: string;
  phase: string;
  title: string;
  durationMin: number;
  notes: string | null;
  /** The board proposal's draft id (field sports), when the block has one. */
  draftId: string | null;
  preview: BoardContent | null;
  status: "ready" | "kept" | "discarded";
}

export interface AiDrafts {
  drafts: readonly StudioDraft[];
  blocks: readonly DraftBlock[];
  objectives: string;
  /** Requests answered in this editor (one credit each). */
  credits: number;
  /** What the AI participant shows on the board. */
  agentState: AgentState;
  /** Element ids open drafts work on (the AI cursor's `drafting` list). */
  drafting: string[];
  working: boolean;
  setWorking(on: boolean): void;
  fromSessionDraft(r: StudioSessionDraft, board: BoardContent): void;
  fromProposal(p: StudioAiProposal, board: BoardContent): void;
  /** After a remote update (Live Boards): mark drafts whose elements someone else changed. */
  onRemoteChange(board: BoardContent, byName: string | null): void;
  /** Mark these drafts kept (the editor committed them). */
  markKept(ids: readonly string[]): void;
  markBlockKept(id: string): void;
  discard(id: string): void;
  /** Stop: discard every open draft and block. */
  stop(): void;
  keepableIds: string[];
}

export function useAiDrafts(): AiDrafts {
  const [drafts, setDrafts] = useState<readonly StudioDraft[]>([]);
  const [blocks, setBlocks] = useState<readonly DraftBlock[]>([]);
  const [objectives, setObjectives] = useState("");
  const [credits, setCredits] = useState(0);
  const [working, setWorking] = useState(false);
  const draftsRef = useRef(drafts);
  draftsRef.current = drafts;

  const fromSessionDraft = useCallback((r: StudioSessionDraft, board: BoardContent) => {
    setCredits((c) => c + 1);
    setObjectives(r.objectives);
    const nextDrafts: StudioDraft[] = [];
    const nextBlocks: DraftBlock[] = r.blocks.map((b) => {
      const p = b.proposal;
      if (p && p.ops.length)
        nextDrafts.push(
          createDraft(board, {
            id: p.id,
            title: b.title,
            summary: b.notes ?? "",
            ops: p.ops as StudioDraft["ops"],
          }),
        );
      return {
        id: `${r.id}:${b.id}`,
        phase: b.phase,
        title: b.title,
        durationMin: b.durationMin,
        notes: b.notes,
        draftId: p && p.ops.length ? p.id : null,
        preview: p && p.ops.length ? p.preview : null,
        status: "ready",
      };
    });
    setDrafts((cur) => [...cur.filter((d) => d.status === "kept"), ...nextDrafts]);
    setBlocks(nextBlocks);
  }, []);

  const fromProposal = useCallback((p: StudioAiProposal, board: BoardContent) => {
    setCredits((c) => c + 1);
    if (!p.ops.length) return;
    setDrafts((cur) => [
      ...cur,
      createDraft(board, {
        id: p.id,
        title: p.summary,
        summary: p.summary,
        ops: p.ops as StudioDraft["ops"],
      }),
    ]);
  }, []);

  const onRemoteChange = useCallback((board: BoardContent, byName: string | null) => {
    setDrafts((cur) => markRemoteChanges(cur, board, byName));
  }, []);

  const markKept = useCallback((ids: readonly string[]) => {
    setDrafts((cur) => setDraftStatus(cur, ids, "kept"));
    const set = new Set(ids);
    setBlocks((cur) =>
      cur.map((b) => (b.draftId && set.has(b.draftId) ? { ...b, status: "kept" } : b)),
    );
  }, []);

  const markBlockKept = useCallback((id: string) => {
    setBlocks((cur) => cur.map((b) => (b.id === id ? { ...b, status: "kept" } : b)));
  }, []);

  const discard = useCallback((id: string) => {
    setDrafts((cur) => setDraftStatus(cur, [id], "discarded"));
    setBlocks((cur) =>
      cur.map((b) => (b.id === id || b.draftId === id ? { ...b, status: "discarded" } : b)),
    );
  }, []);

  const stop = useCallback(() => {
    setWorking(false);
    setDrafts((cur) =>
      setDraftStatus(
        cur,
        cur.filter((d) => d.status === "ready" || d.status === "changed").map((d) => d.id),
        "discarded",
      ),
    );
    setBlocks((cur) => cur.map((b) => (b.status === "ready" ? { ...b, status: "discarded" } : b)));
  }, []);

  const drafting = useMemo(() => draftingIds(drafts), [drafts]);
  const open = drafts.some((d) => d.status === "ready" || d.status === "changed");
  const openBlocks = blocks.some((b) => b.status === "ready");
  const agentState: AgentState = working ? "working" : open || openBlocks ? "idle" : "off";
  const keepableIds = useMemo(() => drafts.filter(keepable).map((d) => d.id), [drafts]);

  return {
    drafts,
    blocks,
    objectives,
    credits,
    agentState,
    drafting,
    working,
    setWorking,
    fromSessionDraft,
    fromProposal,
    onRemoteChange,
    markKept,
    markBlockKept,
    discard,
    stop,
    keepableIds,
  };
}
