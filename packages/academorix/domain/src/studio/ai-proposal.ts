/**
 * Studio AI (plan §77): the model never edits a board. It proposes a list of small, typed
 * operations on the structured board ("move the winger 15 m wider", "switch to 4-3-3", "add
 * the next step"); the editor shows the result as a preview and the coach applies or rejects
 * it. Applying is one undoable `replace` command and an ordinary versioned save.
 *
 * `applyAiOps` is the only interpreter: every op is validated, ids must exist, coordinates
 * are clamped to the surface, and an op that doesn't fit is skipped — never guessed.
 */
import { z } from "zod";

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

const id = z.string().min(1).max(40);
const num = z.number().finite();

const MoveSchema = z.object({ id, x: num, y: num });

export const StudioAiOpSchema = z.discriminatedUnion("op", [
  /** Move a token, piece of equipment or note to (x, y) metres. */
  z.object({ op: z.literal("move"), id, x: num, y: num }),
  /** Rename a token, zone or arrow. */
  z.object({ op: z.literal("relabel"), id, label: z.string().max(24) }),
  /** Instructions for a player (what they see in "My role"). */
  z.object({ op: z.literal("instruct"), id, note: z.string().max(500) }),
  z.object({
    op: z.literal("add_token"),
    kind: z.enum(["player", "opponent", "ball"]),
    label: z.string().max(24),
    x: num,
    y: num,
  }),
  /** An arrow from a token to another token, or to a point. */
  z.object({
    op: z.literal("add_arrow"),
    type: z.enum(ARROW_TYPES),
    fromTokenId: id,
    toTokenId: id.nullable().optional(),
    x: num.optional(),
    y: num.optional(),
  }),
  z.object({ op: z.literal("remove"), id }),
  z.object({
    op: z.literal("formation"),
    formationId: z.string().min(1).max(20),
    side: z.enum(["home", "away"]),
  }),
  /** The next step of the drill: a keyframe where the listed elements end up. */
  z.object({
    op: z.literal("add_step"),
    label: z.string().max(40).nullable().optional(),
    moves: z.array(MoveSchema).min(1).max(60),
  }),
]);
export type StudioAiOp = z.infer<typeof StudioAiOpSchema>;

export const STUDIO_AI_MAX_OPS = 40;

/** The tool input the model fills in (its JSON Schema is the tool's input schema). */
export const StudioAiProposalSchema = z.object({
  /** One sentence for the coach: what this proposal changes. */
  summary: z.string().min(1).max(280),
  ops: z.array(StudioAiOpSchema).max(STUDIO_AI_MAX_OPS),
});
export type StudioAiProposal = z.infer<typeof StudioAiProposalSchema>;

export const STUDIO_AI_TOOL_NAME = "propose_board_changes";

/** The tool's input as a JSON Schema object (what `ai.generate` sends the model). */
export const studioAiToolInputSchema = (): Record<string, unknown> =>
  z.toJSONSchema(StudioAiProposalSchema) as Record<string, unknown>;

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
  const movable = (eid: string) =>
    has("tokens", eid) || has("equipment", eid) || has("notes", eid);

  for (const r of raw.slice(0, STUDIO_AI_MAX_OPS)) {
    const p = StudioAiOpSchema.safeParse(r);
    if (!p.success) continue;
    const op = p.data;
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
        const moves = op.moves.filter(
          (m) => has("tokens", m.id) || has("equipment", m.id),
        );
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
    if (ok) applied.push(op);
  }
  // Belt and braces: a proposal never produces a board the editor couldn't save.
  if (!BoardContentSchema.safeParse(work).success) return none;
  return { content: work, applied, skipped: raw.length - applied.length };
}
