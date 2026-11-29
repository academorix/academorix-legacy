/**
 * Studio session drafts (plan §11 "AI drafts drills, formations and session plans", §13 session
 * strip; `ai.studio.sessionDraft`): the model drafts a session — warm-up, drills, game,
 * cool-down — from the team's goals and its last sessions, and for a field sport a small board
 * proposal per drill on the board on screen. Every drill's ops go through `applyAiOps` (typed,
 * validated, clamped; anything that doesn't fit is skipped) and come back as one proposal per
 * drill (source `ai`). Nothing is saved: the coach keeps a drill (`acceptProposal`, one batch)
 * or adds the plan through the normal plan save.
 */
import { z } from "../core/zod";

import { applyAiOps, StudioAiOpSchema, type StudioAiOp } from "./ai-proposal";
import type { BoardCommand } from "./commands";
import {
  acceptProposal,
  diffContent,
  proposeBatch,
  type BatchActor,
  type StudioDocument,
} from "./document";
import type { BoardContent, BoardElement } from "./schema";
import { PLAN_PHASES, type PlanPhase } from "./session-plan";
import type { IntensityLevel } from "./drills";
import { parseSwimSet } from "./swim";

export const SESSION_DRAFT_TOOL_NAME = "draft_session_plan";
export const SESSION_DRAFT_MAX_BLOCKS = 8;

export const SessionDraftBlockSchema = z.object({
  phase: z.enum(PLAN_PHASES),
  title: z.string().check(z.minLength(1), z.maxLength(80)),
  durationMin: z.number().check(z.int(), z.gte(1), z.lte(90)),
  intensity: z.number().check(z.int(), z.gte(1), z.lte(5)),
  /** Coaching points for the coach (never about a named child, health or safeguarding). */
  notes: z.optional(z.nullable(z.string().check(z.maxLength(300)))),
  /** The drill on the board on screen (field sports only; empty otherwise). */
  ops: z.optional(z.array(StudioAiOpSchema).check(z.maxLength(40))),
});

/** The tool input the model fills in. */
export const SessionDraftToolSchema = z.object({
  objectives: z.string().check(z.maxLength(500)),
  blocks: z
    .array(SessionDraftBlockSchema)
    .check(z.minLength(1), z.maxLength(SESSION_DRAFT_MAX_BLOCKS)),
});

export const sessionDraftToolInputSchema = (): Record<string, unknown> =>
  z.toJSONSchema(SessionDraftToolSchema) as Record<string, unknown>;

export interface SessionDraftBlock {
  phase: PlanPhase;
  title: string;
  durationMin: number;
  intensity: IntensityLevel;
  notes: string | null;
  /** The ops that apply to the board on screen (refs kept; Keep replays them). */
  ops: StudioAiOp[];
  skipped: number;
  /** The board on screen with this drill's ops applied (null = no board for this block). */
  preview: BoardContent | null;
}

export interface SessionDraft {
  objectives: string;
  blocks: SessionDraftBlock[];
  /** Blocks the model proposed that were malformed (dropped, never guessed). */
  droppedBlocks: number;
}

/**
 * The tool input, leniently: each block is checked on its own (a bad block is dropped, a bad op
 * is skipped by `applyAiOps`), so one mistake never loses the whole draft. `board` is the board
 * on screen for a field sport, null for set / sequence sports (their blocks carry no ops).
 */
export function readSessionDraft(
  input: string | undefined,
  board: BoardContent | null,
): SessionDraft {
  let v: unknown;
  try {
    v = JSON.parse(input ?? "");
  } catch {
    return { objectives: "", blocks: [], droppedBlocks: 0 };
  }
  const o = (v && typeof v === "object" ? v : {}) as { objectives?: unknown; blocks?: unknown };
  const raw = Array.isArray(o.blocks) ? o.blocks.slice(0, SESSION_DRAFT_MAX_BLOCKS) : [];
  const blocks: SessionDraftBlock[] = [];
  let dropped = Array.isArray(o.blocks) ? Math.max(0, o.blocks.length - raw.length) : 0;
  for (const r of raw) {
    const rawOps = r && typeof r === "object" ? (r as { ops?: unknown }).ops : undefined;
    const p = z.omit(SessionDraftBlockSchema, { ops: true }).safeParse(r);
    if (!p.success) {
      dropped++;
      continue;
    }
    const opsIn = Array.isArray(rawOps) ? rawOps : [];
    const applied = board && opsIn.length ? applyAiOps(board, opsIn) : null;
    blocks.push({
      phase: p.data.phase,
      title: p.data.title.trim(),
      durationMin: p.data.durationMin,
      intensity: p.data.intensity as IntensityLevel,
      notes: p.data.notes?.trim() || null,
      ops: applied?.applied ?? [],
      skipped: applied ? applied.skipped : opsIn.length,
      preview: applied && applied.applied.length ? applied.content : null,
    });
  }
  return {
    objectives: typeof o.objectives === "string" ? o.objectives.trim().slice(0, 500) : "",
    blocks,
    droppedBlocks: dropped,
  };
}

/**
 * Keep one AI draft (ADR 0039 §5): the draft's ops replayed on the board as it is now, stored as
 * a proposal with source `ai`, then `acceptProposal` commits it as ONE batch with the human
 * actor (one undo step, the normal versioned save, audited as ids and counts). Returns the doc
 * unchanged with `ok: false` when the ops no longer fit.
 */
export function keepAiDraft(
  doc: StudioDocument,
  draft: { id: string; ops: readonly StudioAiOp[] },
  actor: BatchActor,
  at: string,
): { ok: boolean; doc: StudioDocument } {
  const now = doc.history.present;
  const r = applyAiOps(now, draft.ops);
  if (!r.applied.length) return { ok: false, doc };
  const proposed = proposeBatch(doc, {
    id: draft.id,
    name: "ai.proposal",
    ops: draftCommands(now, r.content),
    actor,
    source: "ai",
    reason: null,
    at,
  });
  const res = acceptProposal(proposed, draft.id, actor, at);
  return res.ok ? { ok: true, doc: res.doc } : { ok: false, doc };
}

type Coll = "tokens" | "arrows" | "zones" | "equipment" | "notes";
const COLL_EL: Readonly<Record<Coll, BoardElement["el"]>> = {
  tokens: "token",
  arrows: "arrow",
  zones: "zone",
  equipment: "equipment",
  notes: "note",
};

function tagged(b: BoardContent): Map<string, BoardElement> {
  const m = new Map<string, BoardElement>();
  for (const c of Object.keys(COLL_EL) as Coll[])
    for (const e of b[c] as readonly { id: string }[])
      m.set(e.id, { el: COLL_EL[c], ...e } as BoardElement);
  return m;
}

/**
 * The commands that turn `before` into `after`, element by element (so the batch's audit lists
 * the ids it touched), plus one trailing `replace` when steps, formations or the surface changed.
 */
export function draftCommands(before: BoardContent, after: BoardContent): BoardCommand[] {
  const d = diffContent(before, after);
  const a = tagged(after);
  const b = tagged(before);
  const ops: BoardCommand[] = [];
  if (d.removed.length) ops.push({ type: "remove", ids: d.removed });
  if (d.added.length) ops.push({ type: "add", elements: d.added.map((id) => a.get(id)!) });
  for (const id of d.changed) {
    const { el: _el, id: _id, ...patch } = a.get(id)! as BoardElement & Record<string, unknown>;
    const prev = b.get(id)! as unknown as Record<string, unknown>;
    const changed = Object.fromEntries(
      Object.entries(patch).filter(([k, v]) => JSON.stringify(prev[k]) !== JSON.stringify(v)),
    );
    ops.push({ type: "update", id, patch: changed });
  }
  const rest = (c: BoardContent) => ({
    ...c,
    tokens: [],
    arrows: [],
    zones: [],
    equipment: [],
    notes: [],
  });
  if (JSON.stringify(rest(before)) !== JSON.stringify(rest(after)))
    ops.push({ type: "replace", content: after });
  return ops;
}

/**
 * Keep one drafted block in a set (swimming, athletics) or sequence (karate, gymnastics) board
 * (plan §13: "AI drafting into them"). Sets: a new block titled like the draft, with every line
 * of its notes that reads as a set ("4x100 free on 1:30") as a set. Sequence: one step named
 * like the draft, timed from its minutes (≤ 10 min), its notes as the cue. Returns null for a
 * field board or when the board is full; the caller commits the result as one batch with
 * source `ai` (the normal versioned save).
 */
export function draftBlockInto(
  content: BoardContent,
  block: { id: string; title: string; durationMin: number; notes: string | null },
): BoardContent | null {
  const title = block.title.trim().slice(0, 60) || "AI draft";
  if (content.mode === "sets" && content.swim) {
    if (content.swim.blocks.length >= 20) return null;
    const sets = (block.notes ?? "")
      .split(/\n|;/)
      .map((l, i) => parseSwimSet(l.trim(), `${block.id}-s${i + 1}`))
      .filter((s): s is NonNullable<typeof s> => !!s)
      .slice(0, 40);
    return {
      ...content,
      swim: {
        ...content.swim,
        blocks: [...content.swim.blocks, { id: block.id, title, rounds: 1, sets }],
      },
    };
  }
  if (content.mode === "sequence" && content.sequence) {
    if (content.sequence.steps.length >= 60) return null;
    return {
      ...content,
      sequence: {
        ...content.sequence,
        steps: [
          ...content.sequence.steps,
          {
            id: block.id,
            technique: title,
            stance: null,
            side: null,
            reps: 1,
            durationSec: Math.min(600, Math.max(0, Math.round(block.durationMin * 60))),
            cue: block.notes ? block.notes.slice(0, 140) : null,
          },
        ],
      },
    };
  }
  return null;
}
