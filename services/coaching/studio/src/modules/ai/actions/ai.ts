import {
  applyAiOps,
  STUDIO_AI_REASON_MAX,
  STUDIO_AI_TOOL_NAME,
  studioAiToolInputSchema,
  trimAiReasons,
} from "@academorix/domain";
import { api, type Header } from "encore.dev/api";
import { ai, safety } from "~encore/clients";

import { tenantCaller } from "../../../../../../lib/authz";
import { guard, coded } from "../../../../../../lib/errors";
import { idempotent, idempotencyActor } from "../../../../../../lib/idempotency";
import { boardFacts, linkedAthleteIds } from "../functions/ai-facts";
import { idempotencyStore } from "../../../infra/cache";
import { requireStaff, validContent } from "../../boards/services/shared";
import type { BoardContentWire } from "../../studio/functions/wire";
import { gate } from "../../studio/functions/gate";

/*
 * POST /studio/ai/proposals — Studio AI (plan §77). The coach types what they want ("move the
 * winger 15 m wider", "switch to 4-3-3", "add the next step"); the model answers ONLY through
 * the `propose_board_changes` tool (a tool definition on platform/ai), and the domain's
 * `applyAiOps` interprets its ops against the board on screen. Nothing is saved here: the
 * editor previews the result and the coach applies (an undoable edit, then the normal
 * versioned save) or rejects it. The board comes from the editor so unsaved edits count; the
 * caller needs Studio access, and saving still checks edit rights. Idempotent (metered once).
 */

export const STUDIO_AI_CAPABILITY = "studio.propose";
const MAX_INSTRUCTION = 500;
const LANGUAGE: Readonly<Record<string, string>> = {
  en: "English",
  ar: "Arabic",
  ru: "Russian",
};

interface ProposeRequest {
  idempotencyKey: Header<"Idempotency-Key">;
  /** The board as it is on screen (validated like a save). */
  content: BoardContentWire;
  /** What the coach asked for; ≤ 500 characters. */
  instruction: string;
  /** Language of the summary: en | ar | ru. */
  locale: string;
}

/** One proposed op (the domain's `StudioAiOp`, widened for the wire). */
export interface StudioAiOpWire {
  op: string;
  id?: string;
  x?: number;
  y?: number;
  label?: string | null;
  note?: string;
  kind?: string;
  type?: string;
  fromTokenId?: string;
  toTokenId?: string | null;
  formationId?: string;
  side?: string;
  /** add_token: the name later ops in this proposal use for the new token. */
  ref?: string;
  moves?: { id: string; x: number; y: number }[];
  /** Why this change helps, in a few words (≤ 120 characters), shown beside it. */
  reason?: string;
}

export interface StudioAiProposalWire {
  /** The metered engine call (`aic_…`). */
  id: string;
  /** One sentence: what the proposal changes. */
  summary: string;
  /** The ops that apply to this board, in order — Apply replays them on the current board. */
  ops: StudioAiOpWire[];
  /** Ops the model proposed that didn't fit the board (skipped, never guessed). */
  skipped: number;
  /** The board with the ops applied — what the preview shows. */
  preview: BoardContentWire;
  aiGenerated: boolean;
  model: string;
  /**
   * The credits line (ADR 0038 §11), only while `ai.credits.tokenPriced` is on (null / false
   * otherwise): this proposal's credits, what the coach has left this month, what that is "of",
   * and whether they are at 80% of their own cap. From the ledger, never the model.
   */
  credits: number | null;
  remaining: number | null;
  allowance: number | null;
  nearCap: boolean;
}

/** Stable rules (cacheable by the provider). Exported for the test. */
export function studioSystemPrompt(locale: string): string {
  return [
    "You are Academorix AI inside Coach Studio, a tactics board for a youth sports academy.",
    `Answer ONLY by calling ${STUDIO_AI_TOOL_NAME} with small operations on the board described in the user message.`,
    "Coordinates are metres on the surface; x runs along the length from the home goal, y across the width. Stay inside the surface.",
    "Refer to existing elements by their id. Use formation ids only from the list given. Keep proposals minimal: change only what was asked.",
    `Give every operation a reason: why it helps, in a few plain words (at most ${STUDIO_AI_REASON_MAX} characters), in the summary's language.`,
    "To build a drill in one go, give each new token a short ref (e.g. new_striker) and use that ref as its id in later arrows, moves and steps; add one add_step per step, in order.",
    "Never write about health, injuries or safeguarding, and never rate or compare children.",
    `Write the summary in ${LANGUAGE[locale] ?? "English"}, one sentence.`,
  ].join("\n");
}

/** The board facts (C9 consent applied to linked athletes): see ai-facts.ts. */
export { boardFacts };

/** The tool input, leniently: a summary string and an ops array (each op is checked by applyAiOps). */
export function readProposal(input: string | undefined): { summary: string; ops: unknown[] } {
  let v: unknown;
  try {
    v = JSON.parse(input ?? "");
  } catch {
    return { summary: "", ops: [] };
  }
  const o = (v && typeof v === "object" ? v : {}) as { summary?: unknown; ops?: unknown };
  return {
    summary: typeof o.summary === "string" ? o.summary.trim().slice(0, 280) : "",
    ops: Array.isArray(o.ops) ? trimAiReasons(o.ops) : [],
  };
}

/** The proposal's credits from the ledger (as the caller); nulls while token pricing is off. */
async function proposalCredits(callId: string) {
  const none = { credits: null, remaining: null, allowance: null, nearCap: false };
  try {
    const c = await ai.turnCredits({ callIds: [callId] });
    return c.tokenPriced && c.credits !== null
      ? { credits: c.credits, remaining: c.remaining, allowance: c.allowance, nearCap: c.nearCap }
      : none;
  } catch {
    // The proposal stands without its credits line; the next read of /ai/credits/me has them.
    return none;
  }
}

export const proposeStudioBoardChanges = api(
  { expose: true, auth: true, method: "POST", path: "/studio/ai/proposals", sensitive: true },
  async (req: ProposeRequest): Promise<StudioAiProposalWire> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("studio", a.tenantID);
      requireStaff(a);
      const content = validContent(req.content);
      if (content.mode !== "field" || !content.surfaceId)
        throw coded.failedPrecondition(
          "studio_ai_works_on_field_boards",
          "Studio AI works on field boards",
        );
      const instruction = (req.instruction ?? "").trim();
      if (!instruction || instruction.length > MAX_INSTRUCTION)
        throw coded.invalidArgument(
          "studio_describe_change_in_1",
          `Describe the change in 1–${MAX_INSTRUCTION} characters`,
        );
      const locale = (req.locale ?? "").slice(0, 2).toLowerCase();
      if (!(locale in LANGUAGE))
        throw coded.invalidArgument(
          "studio_locale_must_be_en_ar_or_ru",
          "locale must be en, ar or ru",
        );
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "proposeStudioBoardChanges",
          key: req.idempotencyKey,
        },
        async () => {
          // C9: a linked athlete's name and shirt number go to the model only with a current AI
          // "yes" (asked on every call, so a withdrawal counts at once); otherwise the slot role.
          const linked = linkedAthleteIds(content);
          const consented = new Set(
            linked.length ? (await safety.aiConsents({ athleteIds: linked })).allowed : [],
          );
          const res = await ai.generate({
            capability: STUDIO_AI_CAPABILITY,
            system: studioSystemPrompt(locale),
            prompt: [
              `Board (JSON): ${JSON.stringify(boardFacts(content, consented))}`,
              `The coach asks:`,
              instruction,
            ].join("\n\n"),
            maxOutputTokens: 3000,
            contextRecords: content.tokens.length,
            tools: [
              {
                name: STUDIO_AI_TOOL_NAME,
                description:
                  "Propose changes to the tactics board: a one-sentence summary and a list of operations. Nothing changes until the coach applies it.",
                inputSchema: JSON.stringify(studioAiToolInputSchema()),
              },
            ],
          });
          const call = res.toolCalls.find((c) => c.name === STUDIO_AI_TOOL_NAME);
          const { summary, ops } = readProposal(call?.input);
          const r = applyAiOps(content, ops);
          return {
            id: res.id,
            summary,
            ops: r.applied as StudioAiOpWire[],
            skipped: r.skipped,
            preview: r.content as unknown as BoardContentWire,
            aiGenerated: true,
            model: res.model,
            ...(await proposalCredits(res.id)),
          };
        },
      );
    }),
);
