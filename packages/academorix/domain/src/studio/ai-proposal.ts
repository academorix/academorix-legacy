/**
 * Studio AI (plan §77): the model never edits a board. It proposes a list of small, typed
 * operations on the structured board ("move the winger 15 m wider", "switch to 4-3-3", "add
 * the next step"); the editor shows the result as a preview and the coach applies or rejects
 * it. Applying is one undoable `replace` command and an ordinary versioned save.
 *
 * `applyAiOps` is the only interpreter: every op is validated, ids must exist, coordinates
 * are clamped to the surface, and an op that doesn't fit is skipped — never guessed.
 *
 * Each op may carry a `reason` (≤ 120 characters), kept on the applied op for the coach to read.
 *
 * A whole drill in one proposal ("create a 4-step attacking drill"): `add_token` may carry a
 * `ref`, and later ops in the same proposal name that token by its ref (arrows, steps, moves).
 */
import { z } from "../core/zod";

import { applyCommand } from "./commands";
import { applyFormation } from "./board-ops";
import {
  ARROW_TYPES,
  BoardContentSchema,
  nextElementId,
  type BoardContent,
  type BoardElement,
} from "./schema";
import { surface, type Point } from "./surfaces";

const id = z.string().check(z.minLength(1), z.maxLength(40));
const num = z.number();

const MoveSchema = z.object({ id, x: num, y: num });
const ref = z.string().check(z.regex(/^[a-z][a-z0-9_]{0,23}$/));
/** Why this change helps, in a few words ("Less running for under 12s"): shown beside it. */
export const STUDIO_AI_REASON_MAX = 120;
const why = { reason: z.optional(z.string().check(z.maxLength(STUDIO_AI_REASON_MAX))) };

export const StudioAiOpSchema = z.discriminatedUnion("op", [
  /** Move a token, piece of equipment or note to (x, y) metres. */
  z.object({ op: z.literal("move"), id, x: num, y: num, ...why }),
  /** Rename a token, zone or arrow. */
  z.object({ op: z.literal("relabel"), id, label: z.string().check(z.maxLength(24)), ...why }),
  /** Instructions for a player (what they see in "My role"). */
  z.object({ op: z.literal("instruct"), id, note: z.string().check(z.maxLength(500)), ...why }),
  z.object({
    op: z.literal("add_token"),
    kind: z.enum(["player", "opponent", "ball"]),
    label: z.string().check(z.maxLength(24)),
    x: num,
    y: num,
    /** A name later ops in this proposal use as the new token's id (e.g. "new_striker"). */
    ref: z.optional(ref),
    ...why,
  }),
  /** An arrow from a token to another token, or to a point. */
  z.object({
    op: z.literal("add_arrow"),
    type: z.enum(ARROW_TYPES),
    fromTokenId: id,
    toTokenId: z.optional(z.nullable(id)),
    x: z.optional(num),
    y: z.optional(num),
    ...why,
  }),
  z.object({ op: z.literal("remove"), id, ...why }),
  z.object({
    op: z.literal("formation"),
    formationId: z.string().check(z.minLength(1), z.maxLength(20)),
    side: z.enum(["home", "away"]),
    ...why,
  }),
  /** The next step of the drill: a keyframe where the listed elements end up. */
  z.object({
    op: z.literal("add_step"),
    label: z.optional(z.nullable(z.string().check(z.maxLength(40)))),
    moves: z.array(MoveSchema).check(z.minLength(1), z.maxLength(60)),
    ...why,
  }),
]);
export type StudioAiOp = z.output<typeof StudioAiOpSchema>;

export const STUDIO_AI_MAX_OPS = 40;

/** The tool input the model fills in (its JSON Schema is the tool's input schema). */
export const StudioAiProposalSchema = z.object({
  /** One sentence for the coach: what this proposal changes. */
  summary: z.string().check(z.minLength(1), z.maxLength(280)),
  ops: z.array(StudioAiOpSchema).check(z.maxLength(STUDIO_AI_MAX_OPS)),
});
export type StudioAiProposal = z.output<typeof StudioAiProposalSchema>;

export const STUDIO_AI_TOOL_NAME = "propose_board_changes";

/** The tool's input as a JSON Schema object (what `ai.generate` sends the model). */
export const studioAiToolInputSchema = (): Record<string, unknown> =>
  z.toJSONSchema(StudioAiProposalSchema) as Record<string, unknown>;

/**
 * The model's ops with each `reason` trimmed to `STUDIO_AI_REASON_MAX` characters (a long reason
 * never costs the coach the change itself) and a reason that isn't text dropped. Anything that
 * isn't an object is passed on as it came: `applyAiOps` skips it.
 */
export function trimAiReasons(raw: readonly unknown[]): unknown[] {
  return raw.map((r) => {
    if (typeof r !== "object" || r === null || Array.isArray(r)) return r;
    const rest = Object.fromEntries(Object.entries(r).filter(([k]) => k !== "reason"));
    const reason = Object.entries(r).find(([k]) => k === "reason")?.[1];
    const text = typeof reason === "string" ? reason.trim().slice(0, STUDIO_AI_REASON_MAX) : "";
    return text ? { ...rest, reason: text } : rest;
  });
}

export interface AiOpsResult {
  content: BoardContent;
  /** The ops that took effect, in order (what Apply replays). */
  applied: StudioAiOp[];
  /** Ops that were malformed or didn't fit this board. */
  skipped: number;
}

const round = (v: number) => Math.round(v * 10) / 10;

/** Applies proposed ops to a field board. Anything else, or a result that fails the schema, is a no-op. */
export function applyAiOps(b: BoardContent, raw: readonly unknown[]): AiOpsResult {
  const none = { content: b, applied: [], skipped: raw.length };
  if (b.mode !== "field" || !b.surfaceId) return none;
  const box = surface(b.surfaceId).viewBox;
  const clamp = (p: Point): Point => ({
    x: round(Math.min(box.x + box.w, Math.max(box.x, p.x))),
    y: round(Math.min(box.y + box.h, Math.max(box.y, p.y))),
  });
  let work = b;
  const applied: StudioAiOp[] = [];
  const run = (cmd: Parameters<typeof applyCommand>[1]) => {
    work = applyCommand(work, cmd).content;
  };
  const has = (key: "tokens" | "equipment" | "notes" | "zones" | "arrows", eid: string) =>
    work[key].some((e) => e.id === eid);
  // Proposal refs → the ids add_token actually gave (a ref never shadows an existing id).
  const refs = new Map<string, string>();
  const rid = (eid: string) => refs.get(eid) ?? eid;
  const movable = (eid: string) => has("tokens", eid) || has("equipment", eid) || has("notes", eid);

  for (const r of raw.slice(0, STUDIO_AI_MAX_OPS)) {
    const p = StudioAiOpSchema.safeParse(r);
    if (!p.success) continue;
    const op = resolveRefs(p.data, rid);
    let ok = true;
    switch (op.op) {
      case "move":
        if (movable(op.id)) run({ type: "update", id: op.id, patch: { ...clamp(op) } });
        else ok = false;
        break;
      case "relabel":
        if (has("tokens", op.id) || has("zones", op.id) || has("arrows", op.id))
          run({ type: "update", id: op.id, patch: { label: op.label } });
        else ok = false;
        break;
      case "instruct":
        if (has("tokens", op.id))
          run({ type: "update", id: op.id, patch: { note: op.note.trim() || null } });
        else ok = false;
        break;
      case "add_token": {
        const at = clamp(op);
        const el: BoardElement = {
          el: "token",
          id: nextElementId(work, op.kind === "opponent" ? "o" : op.kind === "ball" ? "b" : "p"),
          layerId: "players",
          kind: op.kind,
          athleteId: null,
          label: op.label,
          number: null,
          role: null,
          slotId: null,
          note: null,
          ...at,
        };
        if (op.ref && !refs.has(op.ref) && !elementIds(work).has(op.ref)) refs.set(op.ref, el.id);
        run({ type: "add", elements: [el] });
        break;
      }
      case "add_arrow": {
        const from = work.tokens.find((t) => t.id === op.fromTokenId);
        const to = op.toTokenId ? work.tokens.find((t) => t.id === op.toTokenId) : undefined;
        const end =
          to ?? (op.x !== undefined && op.y !== undefined ? clamp({ x: op.x, y: op.y }) : null);
        if (!from || !end || (op.toTokenId && !to)) {
          ok = false;
          break;
        }
        const el: BoardElement = {
          el: "arrow",
          id: nextElementId(work, "a"),
          layerId: "drawing",
          type: op.type,
          points: [from.x, from.y, end.x, end.y],
          fromTokenId: from.id,
          toTokenId: to?.id ?? null,
          appearsAt: 0,
          label: null,
        };
        run({ type: "add", elements: [el] });
        break;
      }
      case "remove":
        if (movable(op.id) || has("zones", op.id) || has("arrows", op.id))
          run({ type: "remove", ids: [op.id] });
        else ok = false;
        break;
      case "formation": {
        const next = applyFormation(work, op.formationId, op.side);
        if (next === work) ok = false;
        else work = next;
        break;
      }
      case "add_step": {
        const moves = op.moves.filter((m) => has("tokens", m.id) || has("equipment", m.id));
        if (!moves.length || work.frames.length >= 50) {
          ok = false;
          break;
        }
        work = {
          ...work,
          frames: [
            ...work.frames,
            {
              id: nextElementId(work, "f"),
              durationMs: 1000,
              positions: Object.fromEntries(moves.map((m) => [m.id, clamp(m)])),
              label: op.label ?? null,
            },
          ],
        };
        break;
      }
    }
    // The op as proposed (refs kept), so Apply re-resolves them on the current board.
    if (ok) applied.push(p.data);
  }
  // Belt and braces: a proposal never produces a board the editor couldn't save.
  if (!BoardContentSchema.safeParse(work).success) return none;
  return { content: work, applied, skipped: raw.length - applied.length };
}

/** The op with every element id passed through `rid` (proposal refs → real ids). */
function resolveRefs(op: StudioAiOp, rid: (id: string) => string): StudioAiOp {
  switch (op.op) {
    case "move":
    case "relabel":
    case "instruct":
    case "remove":
      return { ...op, id: rid(op.id) };
    case "add_arrow":
      return {
        ...op,
        fromTokenId: rid(op.fromTokenId),
        toTokenId: op.toTokenId ? rid(op.toTokenId) : op.toTokenId,
      };
    case "add_step":
      return { ...op, moves: op.moves.map((m) => ({ ...m, id: rid(m.id) })) };
    default:
      return op;
  }
}

const elementIds = (b: BoardContent) =>
  new Set(
    [b.tokens, b.equipment, b.notes, b.zones, b.arrows].flatMap((list) => list.map((e) => e.id)),
  );
