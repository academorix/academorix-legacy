// Academorix file contract:
// Purpose: session draft, part of this unit.
// Boundary: what session-draft declares and nothing the rest of this unit owns.
// Runtime: node
// Governing contract: docs/plans/member-standard-2026-11.md

import {
  emptyBoardContent,
  PlanContentSchema,
  readSessionDraft,
  SESSION_DRAFT_TOOL_NAME,
  sessionDraftToolInputSchema,
  sport,
  surface,
  type BoardContent,
} from "@academorix/domain";
import { withTenant } from "@academorix/db";
import { api, type Header } from "encore.dev/api";
import { ai, config, development, safety } from "~encore/clients";

import { tenantCaller } from "../../lib/authz";
import { guard, coded } from "../../lib/errors";
import { idempotent, idempotencyActor } from "../../lib/idempotency";
import { specialTerms } from "../../insights/assistant/checks";
import { boardFacts, type StudioAiOpWire } from "./ai";
import { linkedAthleteIds } from "./src/modules/ai/functions/ai-facts.function";
import { checkedSessionDraft } from "./src/modules/ai/functions/session-draft-checks.function";
import { idempotencyStore } from "./cache";
import { PlanRow } from "./src/modules/boards/models/entities.model";
import { getOrm } from "./orm";
import {
  canEditTeam,
  requireStaff,
  teamOr404,
  validContent,
} from "./src/modules/boards/services/shared.service";
import type { BoardContentWire } from "./wire";

/*
 * POST /studio/ai/session-draft — Academorix AI drafts a session (plan §11, §13 session strip;
 * `ai.studio.sessionDraft`, off everywhere). For the coach of the team only. The model sees:
 * the sport's Studio (mode, surfaces, formations — never a sport branch here), the team's age
 * group, how many athletes may be included, the goals of athletes whose guardians allowed
 * Academorix AI (titles only, no names; anything with health / safeguarding words left out), and
 * the team's last three session plans (block phases, titles, minutes), and the board on screen
 * (boardFacts: a token linked to an athlete carries that child's name and shirt number only with
 * the child's own current AI "yes", asked for every linked athlete — on or off this team's roster;
 * otherwise its position role only). Never medical or safeguarding data. It answers ONLY through
 * `draft_session_plan`: blocks (warm-up, drills, game, cool-down) and, for a field sport, ops per
 * drill on the board on screen, each
 * checked by `applyAiOps` and returned as a proposal with source `ai`. Nothing is saved: the
 * coach keeps a drill in the editor (`acceptProposal`, one batch, the normal versioned save).
 * Idempotent; metered once as `studio.session-draft` (the engine's capability grammar has no
 * underscore).
 */

export const SESSION_DRAFT_CAPABILITY = "studio.session-draft";
const MAX_FOCUS = 500;
const MAX_GOALS = 8;
const LAST_PLANS = 3;
const LANGUAGE: Readonly<Record<string, string>> = {
  en: "English",
  ar: "Arabic",
  ru: "Russian",
};

interface SessionDraftRequest {
  idempotencyKey: Header<"Idempotency-Key">;
  teamId: string;
  /** The board on screen (field sports); omitted = an empty board of the sport's first surface. */
  content?: BoardContentWire | null;
  /** What the coach wants from the session; ≤ 500 characters, optional. */
  focus?: string | null;
  /** Session length in minutes (20–180, default 60). */
  minutes?: number | null;
  /** en | ar | ru. */
  locale: string;
}

/** One drill's board proposal (source `ai`; Keep replays `ops` on the board as it is then). */
export interface SessionDraftProposalWire {
  id: string;
  name: string;
  source: string;
  ops: StudioAiOpWire[];
  skipped: number;
  preview: BoardContentWire;
}

export interface SessionDraftBlockWire {
  id: string;
  phase: string;
  title: string;
  durationMin: number;
  intensity: number;
  notes: string | null;
  /** Null for a block with no board change (and always for set / sequence sports). */
  proposal: SessionDraftProposalWire | null;
}

export interface SessionDraftWire {
  /** The metered engine call (`aic_…`). */
  id: string;
  objectives: string;
  minutes: number;
  blocks: SessionDraftBlockWire[];
  /** Athletes whose data could be included (AI consent given) / left out. */
  consented: number;
  withheld: number;
  aiGenerated: boolean;
  model: string;
}

/** Stable rules (cacheable). Exported for the test. */
export function sessionDraftSystemPrompt(locale: string, mode: string): string {
  return [
    "You are Academorix AI inside Coach Studio, drafting one training session for a youth sports academy coach.",
    `Answer ONLY by calling ${SESSION_DRAFT_TOOL_NAME}: short objectives and the session's blocks in order (warm_up, drill, game, cool_down), each with minutes and intensity 1-5, adding up to about the session length.`,
    mode === "field"
      ? "For each drill you may add board ops on the board described (metres; x along the length from the home goal, y across). Give new tokens short refs and use them in later ops of the same block; add one add_step per step. Use formation ids only from the list given."
      : "This sport has no tactics board: give blocks only, with no ops.",
    "Build on the team's goals and recent sessions, progress them, and never repeat a recent session exactly.",
    "Never write about health, injuries or safeguarding, never name or rate a child, and never compare children.",
    `Write titles, notes and objectives in ${LANGUAGE[locale] ?? "English"}.`,
  ].join("\n");
}

const clean = (s: string, max: number) => s.replace(/\s+/g, " ").trim().slice(0, max);
const safe = (s: string) => !!s && specialTerms(s).length === 0;

export const draftStudioSession = api(
  { expose: true, auth: true, method: "POST", path: "/studio/ai/session-draft" },
  async (req: SessionDraftRequest): Promise<SessionDraftWire> =>
    guard(async () => {
      const a = tenantCaller();
      // Flag off: the endpoint does not exist for this academy.
      if (!(await config.capabilityFlag({ key: "ai.studio.sessionDraft" })).on)
        throw coded.notFound("studio_not_found", "not found");
      requireStaff(a);
      const team = await teamOr404(a, req.teamId);
      if (!canEditTeam(a, team))
        throw coded.permissionDenied(
          "studio_session_drafts_are_for_teams_coaches",
          "Session drafts are for the team's coaches",
        );
      const locale = (req.locale ?? "").slice(0, 2).toLowerCase();
      if (!(locale in LANGUAGE))
        throw coded.invalidArgument(
          "studio_locale_must_be_en_ar_or_ru",
          "locale must be en, ar or ru",
        );
      const focus = (req.focus ?? "").trim();
      if (focus.length > MAX_FOCUS)
        throw coded.invalidArgument(
          "studio_describe_session_in_at_most_characters",
          `Describe the session in at most ${MAX_FOCUS} characters`,
        );
      if (focus && !safe(focus))
        throw coded.invalidArgument(
          "studio_session_drafts_cant_use_health_injury_or",
          "Session drafts can't use health, injury or safeguarding details",
        );
      const minutes = Math.round(req.minutes ?? 60);
      if (minutes < 20 || minutes > 180)
        throw coded.invalidArgument(
          "studio_session_is_20_180_minutes",
          "A session is 20–180 minutes",
        );

      const studio = sport(team.sportKey).studio;
      let board: BoardContent | null = null;
      if (studio.mode === "field") {
        const own = req.content ? validContent(req.content) : null;
        board =
          own && own.mode === "field" && own.surfaceId
            ? own
            : emptyBoardContent("field", studio.surfaces[0] ?? "generic-field");
      }

      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "draftStudioSession",
          key: req.idempotencyKey,
        },
        async () => {
          // Per-child AI consent (C9), one call for the roster and every athlete linked on the
          // board: only consented athletes' goals, and only a consented child's token label and
          // shirt number, reach the model.
          const roster = team.roster.map((r) => r.athleteId);
          const asked = [...new Set([...roster, ...(board ? linkedAthleteIds(board) : [])])];
          const { allowed } = asked.length
            ? await safety.aiConsents({ athleteIds: asked })
            : { allowed: [] as string[] };
          const consented = new Set(allowed);
          const ok = new Set(roster.filter((id) => consented.has(id)));
          const goals = ok.size ? await teamGoalTitles(team.id, ok) : [];
          const recent = await lastPlans(a, team.id);

          const facts = {
            sport: { key: team.sportKey, studioMode: studio.mode },
            team: { ageGroup: team.ageGroup ?? null, athletes: ok.size },
            minutes,
            goals,
            recentSessions: recent,
            ...(board ? { board: boardFacts(board, consented) } : {}),
          };
          const prompt = [
            `Session facts (JSON): ${JSON.stringify(facts)}`,
            "The coach asks:",
            focus || "Draft the next session.",
          ].join("\n\n");
          const res = await ai.generate({
            capability: SESSION_DRAFT_CAPABILITY,
            system: sessionDraftSystemPrompt(locale, studio.mode),
            prompt,
            maxOutputTokens: 4000,
            contextRecords: ok.size + recent.length,
            tools: [
              {
                name: SESSION_DRAFT_TOOL_NAME,
                description:
                  "Draft a training session: objectives and blocks in order; for a field sport, board ops per drill. Nothing is saved until the coach keeps it.",
                inputSchema: JSON.stringify(sessionDraftToolInputSchema()),
              },
            ],
          });
          const call = res.toolCalls.find((c) => c.name === SESSION_DRAFT_TOOL_NAME);
          const d = readSessionDraft(call?.input, board);
          // The model's free text is checked like an answer (session-draft-checks.ts): a block
          // that fails is dropped, a failing op label or note drops the block's board proposal.
          const { objectives, blocks } = checkedSessionDraft(d, prompt, locale);
          return {
            id: res.id,
            objectives,
            minutes,
            blocks: blocks.map((b, i) => ({
              id: `blk_${i + 1}`,
              phase: b.phase,
              title: b.title,
              durationMin: b.durationMin,
              intensity: b.intensity,
              notes: b.notes,
              proposal:
                b.opsOk && b.preview && b.ops.length
                  ? {
                      id: `${res.id}:${i + 1}`,
                      name: "ai.proposal",
                      source: "ai",
                      ops: b.ops as StudioAiOpWire[],
                      skipped: b.skipped,
                      preview: b.preview as unknown as BoardContentWire,
                    }
                  : null,
            })),
            consented: ok.size,
            withheld: roster.length - ok.size,
            aiGenerated: true,
            model: res.model,
          };
        },
      );
    }),
);

/** Goal titles of consented athletes that need attention (behind / due soon), no names. */
async function teamGoalTitles(teamId: string, ok: ReadonlySet<string>): Promise<string[]> {
  let o: Awaited<ReturnType<typeof development.teamGoals>>;
  try {
    o = await development.teamGoals({ teamId });
  } catch {
    // A coach without goals.view drafts without goals.
    return [];
  }
  const titles = new Set<string>();
  for (const g of [...o.behindGoals, ...o.dueSoonGoals]) {
    if (!ok.has(g.athleteId)) continue;
    const t = clean(g.title, 80);
    if (safe(t)) titles.add(t);
    if (titles.size >= MAX_GOALS) break;
  }
  return [...titles];
}

/** The team's three most recent session plans: phases, titles and minutes only. */
async function lastPlans(
  a: ReturnType<typeof tenantCaller>,
  teamId: string,
): Promise<{ title: string; blocks: { phase: string; title: string; minutes: number }[] }[]> {
  const rows = await withTenant(await getOrm(), a, (em) =>
    em.find(
      PlanRow,
      { teamId, archivedAt: null },
      { orderBy: { updatedAt: "desc" }, limit: LAST_PLANS },
    ),
  );
  return rows.map((p) => {
    const c = PlanContentSchema.safeParse(p.content);
    return {
      title: safe(clean(p.title, 80)) ? clean(p.title, 80) : "",
      blocks: (c.success ? c.data.blocks : [])
        .filter((b) => safe(b.title))
        .slice(0, 12)
        .map((b) => ({ phase: b.phase, title: clean(b.title, 80), minutes: b.durationMin })),
    };
  });
}

/** The surface a draft's board uses (for the client's context bar). Exported for the test. */
export const draftSurfaceOf = (sportKey: string): string =>
  surface(sport(sportKey).studio.surfaces[0] ?? "generic-field").id;
