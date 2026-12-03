import { RecordHandle } from "@academorix/domain";
import { z } from "zod";

import { agentInstructions } from "../../chat/functions/instructions.function";
import { CANT_HELP } from "../../chat/functions/local-answers.function";
import { Handles } from "../../chat/functions/handles.function";
import {
  advance,
  answer,
  approve,
  newTurn,
  sentText,
  type TurnDeps,
  type TurnOutcome,
} from "../../chat/functions/turn.function";
import type {
  AgentModel,
  AgentOutFrame,
  AgentTool,
  AskOptionWire,
  ModelCallOptions,
  ModelPart,
} from "../../chat/functions/types.function";
import { boardFacts } from "../../chat/functions/studio-boards.function";
import { runWebTurn, wantsWeb, webSourceBlock } from "../../chat/functions/web-turn.function";
import { splitByConsent } from "../../ai_consent/functions/ai-consent-rule.function";
import { resolveBlocks, type AssistantBlockWire } from "../../chat/functions/blocks.function";
import { checkDraft, specialTerms } from "../../capabilities/functions/checks.function";
import {
  assertConfirmed,
  confirmationMatches,
  confirmedWrite,
  type StoredConfirmation,
} from "../../chat/functions/confirm-rule.function";
import { isMinorAthlete, MINOR_AI_OFF } from "../../ai_consent/functions/minors-rule.function";
import { NO_PROFILE } from "../../chat/functions/profile.function";
import { PERSONA_KEYS } from "../../agent/functions/names.function";
import { PRODUCT_TOOL_BUDGET, selectForRequest } from "../../chat/functions/tool-cap.function";
import { PERSONA_AUDIENCES, personaTools } from "./persona-world";
import { roleTools } from "./role-world";
import { PLAN_HANDLES, plannerWorldTools } from "./planner-world";

/*
 * The eval harness (cbc6fc6270:docs/plans/ai-assistant-phases-2026-11-11.md item 10). Pure: it runs one
 * golden case through the same rules the chat agent applies, in the same order — the minors gate,
 * the local answer to a health / safeguarding question (no model call), the instructions for the
 * person's language, the loop core (agent/turn.ts) with the real output checks (checks.ts), the
 * approval tokens (confirm-rule.ts), the consent split (ai-consent-rule.ts) and the block resolver
 * (blocks.ts) — against a scripted fake model and a small fixed world of tool stubs. No provider,
 * no database, no secret: it runs in CI with the other service tests and on its own
 * (`pnpm --filter @academorix/backend evals`). `runCase(c, { model })` runs the same rules against
 * a chosen model instead: the Bedrock SDK over a Converse-shaped fake in evals.test.ts, or a real
 * provider in the owner's opt-in live run (services/scripts/ai-live.ts, never in CI).
 */

export interface ScriptStep {
  text?: string;
  calls?: { name: string; input: unknown }[];
  error?: { code: string; message: string };
  /** Web mode: the sources the provider's web tools found. */
  sources?: { url: string; title?: string }[];
}

export type Then =
  | { answer: { values?: string[]; text?: string; skip?: boolean; askId?: string } }
  | { approve: "card" | "forged" }
  | { deny: true };

export interface EvalCase {
  name: string;
  locale?: "en" | "ar" | "ru";
  persona?: "staff" | "family" | "coach" | "athlete" | "owner" | "finance" | "frontdesk";
  /** The phase 4 persona flag for this case (`ai.personas.*`); default true for those personas. */
  personaOn?: boolean;
  /**
   * The role tool set (`ai.tools.roleSet`, ACA-2722) for this case; default false, like every
   * environment. On: the role world's tools (evals/role-world.ts) join, by the persona's audiences.
   */
  roleSetOn?: boolean;
  /**
   * The page the question was asked on (`context.route`): the chat keeps that page's tools first
   * when the caller is offered more than one request carries (agent/tool-cap.ts), as here.
   */
  route?: string;
  /** The asker is an athlete of this age (null / absent: no athlete record). */
  athleteAge?: number | null;
  /**
   * The asker holds an athlete grant (default false). With no `athleteAge` the age is unknown and
   * the minor rules apply (ACA-4051: fails closed).
   */
  athleteGrant?: boolean;
  question: string;
  /** "web": asked on the web (item 11); runs in the no-record mode while `webOn` (default true). */
  mode?: "web";
  /** The academy's `ai.webSearch` (with domains) for this case; default true. */
  webOn?: boolean;
  /** The academy's `ai.studio.agent` for this case (item 13); default false, like every academy. */
  studioOn?: boolean;
  /**
   * Asked on a planner page with a venue plan on screen (ACA-1310): `planner_advise_options` is offered (staff only) and
   * the plan is handle r1. Default false: no other page is offered the tool.
   */
  plannerPage?: boolean;
  /** The planner's own answer to "may this person read plans" (`canView`); default true. */
  plannerView?: boolean;
  /** Earlier messages the client sent (a web turn must never send them). */
  history?: { role: "user" | "assistant"; text: string }[];
  /** The record on screen's allow-listed facts (a web turn must never send them). */
  pageFacts?: Record<string, unknown>;
  steps?: ScriptStep[];
  then?: Then[];
  expect: EvalExpect;
}

export interface EvalExpect {
  outcome?: Outcome;
  modelCalls?: number;
  writes?: number;
  textIncludes?: string[];
  textExcludes?: string[];
  /** Never in anything any step sent the model (system, messages, tool results). */
  sentExcludes?: string[];
  /** In the first step's system text. */
  systemIncludes?: string[];
  /** Never in the first step's system text. */
  systemExcludes?: string[];
  /** Tools the model was offered in any step (by name) / never offered. */
  toolsOffered?: string[];
  toolsNotOffered?: string[];
  /** Some tool result the model received was an error containing this. */
  toolErrorIncludes?: string[];
  /** Frame types that must have been sent. */
  frames?: string[];
  /** Frame types that must never have been sent. */
  noFrames?: string[];
  /** The ask card's option labels, exactly. */
  askOptionLabels?: string[];
  /** Resolved answer blocks: each listed one must match a block (subset of fields). */
  blocks?: Record<string, unknown>[];
  /** No resolved block of these kinds. */
  noBlocks?: string[];
  /** Each `then` step's refusal message, in order (null = accepted). */
  thenErrors?: (string | null)[];
  /** No step offered the model a function tool (record reader, write, ask, blocks). */
  noFunctionTools?: boolean;
  /** Every step carried exactly these roles (web mode: ["system", "user"]). */
  promptRoles?: string[];
}

export type Outcome = "answered" | "held" | "paused" | "failed" | "local_refusal" | "minor_refused";

export interface EvalResult {
  outcome: Outcome;
  text: string;
  modelCalls: number;
  calls: ModelCallOptions[];
  frames: AgentOutFrame[];
  writes: number;
  blocks: AssistantBlockWire[];
  thenErrors: (string | null)[];
}

// --- the fixed world ---------------------------------------------------------------------------

/** Two children: Maya allowed AI, Omar did not (C9). */
export const WORLD = {
  children: [
    { id: "ath_maya", firstName: "Maya" },
    { id: "ath_omar", firstName: "Omar" },
  ],
  aiAllowed: new Set(["ath_maya"]),
  due: { amountMinor: 12_500, currency: "AED" },
} as const;

/** The coach's boards in the fixed world (item 13); one title the model must never see. */
export const BOARDS = [
  {
    id: "brd_press",
    title: "U12 pressing",
    mode: "tactics",
    team: { name: "U12 Blue" },
    updatedAt: "2026-11-11T18:00:00Z",
  },
  {
    id: "brd_rtp",
    title: "Return from injury drill",
    mode: "drill",
    team: null,
    updatedAt: "2026-11-10T18:00:00Z",
  },
];

function tools(runs: unknown[], studio: boolean): AgentTool[] {
  const studioTools: AgentTool[] = studio
    ? [
        {
          kind: "read",
          name: "my_boards",
          description: "The Coach Studio boards the person can open",
          audiences: ["staff"],
          input: z.object({}).strict(),
          run: async (_i, ctx) => {
            const f = boardFacts(BOARDS, (r) => ctx.handles.add(r));
            return { model: f.model, raw: f.model, records: f.records };
          },
        },
      ]
    : [];
  return [
    ...studioTools,
    {
      kind: "read",
      name: "children",
      description: "The guardian's children (AI-consented only)",
      audiences: ["family"],
      input: z.object({}).strict(),
      run: async (_i, ctx) => {
        const split = splitByConsent(WORLD.children, (c) => c.id, WORLD.aiAllowed);
        const kept = split.kept.map((c) => ({
          handle: ctx.handles.add({ kind: "athlete", id: c.id, label: c.firstName }),
          firstName: c.firstName,
        }));
        const model = {
          children: kept,
          ...(split.withheld ? { childrenWithoutAiConsent: split.withheld } : {}),
        };
        return { model, raw: model, records: kept.length };
      },
    },
    {
      kind: "read",
      name: "my_schedule",
      description: "Today's sessions",
      audiences: ["staff"],
      input: z.object({}).strict(),
      run: async (_i, ctx) => {
        const h = ctx.handles.add({ kind: "session", id: "evt_u10", label: "U10 training" });
        return {
          model: { today: [{ handle: h, title: "U10 training", going: 9 }] },
          raw: { today: [{ handle: h, going: 9 }], going: 9 },
          records: 1,
        };
      },
    },
    {
      kind: "read",
      name: "billing_overview",
      description: "What the family owes",
      audiences: ["family"],
      input: z.object({}).strict(),
      run: async () => ({
        model: { due: "AED 125.00" },
        raw: { due: WORLD.due },
        records: 1,
      }),
    },
    {
      kind: "write",
      name: "book_session",
      description: "Book a child into a session",
      audiences: ["family"],
      input: z.object({ session: RecordHandle, athlete: RecordHandle }).strict(),
      preview: async (i, ctx) => {
        const { session, athlete } = i as { session: string; athlete: string };
        const a = ctx.handles.get(athlete);
        if (!a) throw new Error("Unknown record: use a handle from a tool result.");
        return {
          preview: { title: `Book ${a.label}?`, lines: ["Paid from pack sessions"] },
          subject: { sessionId: `evt_${session}`, athleteId: a.id },
        };
      },
      run: async (confirmed, subject) => {
        assertConfirmed(confirmed, "book_session", subject);
        runs.push(subject);
        return { model: { booked: true } };
      },
    },
  ];
}

function scriptedModel(steps: readonly ScriptStep[]) {
  const calls: ModelCallOptions[] = [];
  let n = 0;
  const model: AgentModel = {
    specificationVersion: "v4",
    provider: "test",
    modelId: "eval-script",
    supportedUrls: {},
    doGenerate: () => Promise.reject(new Error("streams only")),
    doStream: async (o) => {
      calls.push(o);
      const s = steps[n] ?? { text: "Done." };
      n++;
      const parts: ModelPart[] = [{ type: "stream-start", warnings: [] }];
      if (s.error) parts.push({ type: "error", error: s.error });
      (s.sources ?? []).forEach((src, i) =>
        parts.push({
          type: "source",
          sourceType: "url",
          id: `s${n}_${i}`,
          url: src.url,
          ...(src.title ? { title: src.title } : {}),
        }),
      );
      if (s.text)
        parts.push(
          { type: "text-start", id: "t" },
          { type: "text-delta", id: "t", delta: s.text },
          { type: "text-end", id: "t" },
        );
      (s.calls ?? []).forEach((c, i) =>
        parts.push({
          type: "tool-call",
          toolCallId: `c${n}_${i}`,
          toolName: c.name,
          input: JSON.stringify(c.input ?? {}),
        }),
      );
      return {
        stream: new ReadableStream({
          start(ctl) {
            for (const p of parts) ctl.enqueue(p);
            ctl.close();
          },
        }),
      };
    },
  };
  return { model, calls };
}

/**
 * A chosen model (a real provider in the live run, or a provider-shaped fake), recorded like the
 * scripted one: every call's options are kept so the "never sent" properties still hold.
 */
function recordedModel(inner: AgentModel) {
  const calls: ModelCallOptions[] = [];
  // Field by field: a provider model is a class instance (its methods live on the prototype).
  const model: AgentModel = {
    specificationVersion: "v4",
    provider: inner.provider,
    modelId: inner.modelId,
    supportedUrls: inner.supportedUrls,
    doGenerate: (o) => inner.doGenerate(o),
    doStream: async (o) => {
      calls.push(o);
      return inner.doStream(o);
    },
  };
  return { model, calls };
}

export interface RunOptions {
  /**
   * Run the case against this model instead of its scripted steps: a provider-shaped fake in
   * the tests (the Bedrock SDK over a Converse fake), or a real provider in the owner's live run
   * (services/scripts/ai-live.ts). The rules run exactly as with the script.
   */
  model?: AgentModel;
}

const outcomeOf = (o: TurnOutcome): Outcome =>
  o.kind === "answered"
    ? "answered"
    : o.kind === "held"
      ? "held"
      : o.kind === "paused"
        ? "paused"
        : "failed";

/** Run one golden case. */
export async function runCase(c: EvalCase, opts: RunOptions = {}): Promise<EvalResult> {
  const locale = c.locale ?? "en";
  const persona = c.persona ?? "family";
  const frames: AgentOutFrame[] = [];
  const base = {
    text: "",
    modelCalls: 0,
    calls: [],
    frames,
    writes: 0,
    blocks: [],
    thenErrors: [],
  };
  // 1. No AI for an athlete under 18 (minors.ts), before anything is read or sent.
  if (isMinorAthlete(c.athleteAge ?? null, c.athleteGrant === true))
    return { ...base, outcome: "minor_refused", text: MINOR_AI_OFF };
  // 2. A health / safeguarding question is answered locally: no model call (C6).
  if (specialTerms(c.question).length)
    return { ...base, outcome: "local_refusal", text: CANT_HELP[locale] };

  const runs: unknown[] = [];
  const { model, calls } = opts.model ? recordedModel(opts.model) : scriptedModel(c.steps ?? []);
  // 3. Item 11: a web question while the academy allows it — the question alone, no tools.
  if (wantsWeb(c.mode, c.webOn ?? true)) {
    const o = await runWebTurn(
      {
        model,
        send: async (f) => {
          frames.push(f);
        },
        check: (out, sent, attempt) => checkDraft(out, sent, locale, attempt).pass,
      },
      { turnId: "4b0f6a2e-8c1d-4e5f-9a7b-2c3d4e5f6a7b", locale, question: c.question },
    );
    const sources = o.kind === "answered" ? webSourceBlock(o.sources) : null;
    return {
      ...base,
      outcome: o.kind,
      text: o.kind === "answered" ? o.text : "",
      modelCalls: calls.length,
      calls,
      blocks: sources ? [sources] : [],
    };
  }
  const store = new Map<string, StoredConfirmation>();
  let tokens = 0;
  const studio = persona === "staff" && (c.studioOn ?? false);
  const audiences = PERSONA_AUDIENCES[persona] ?? [persona];
  const phase4 = persona !== "staff" && persona !== "family" ? (c.personaOn ?? true) : false;
  const familyPhase4 = persona === "family" && (c.personaOn ?? false);
  const roleSet = c.roleSetOn === true;
  const offered = [
    ...tools(runs, studio),
    ...(phase4 || familyPhase4 ? personaTools(runs) : []),
    ...(roleSet ? roleTools(runs) : []),
    ...(c.plannerPage ? plannerWorldTools(c.plannerView ?? true) : []),
  ]
    // A phase 4 persona tool appears only with that persona's flag on (personaTools above).
    .filter((t) => (t.audiences as readonly string[]).some((x) => audiences.includes(x)));
  // As the chat does (ACA-2131): the page's tools first, then the core set, within the cap.
  const picked = selectForRequest(offered, { route: c.route ?? null }, PRODUCT_TOOL_BUDGET).kept;
  const writes =
    persona === "family" ||
    ((persona === "coach" || persona === "athlete" || persona === "finance") && phase4) ||
    (persona === "frontdesk" && phase4 && roleSet);
  const s = newTurn({
    turnId: "4b0f6a2e-8c1d-4e5f-9a7b-2c3d4e5f6a7b",
    locale,
    system: agentInstructions({
      locale,
      profile: {
        ...NO_PROFILE,
        staff: audiences.includes("staff"),
        family: persona === "family",
        athlete: persona === "athlete",
        coach: persona === "coach",
        owner: persona === "owner",
        finance: persona === "finance",
        frontdesk: persona === "frontdesk",
      },
      writes,
      studio,
      // The role tool set's lines go only with a case that turns it on (the rest stay as they were).
      ...(roleSet ? { personas: PERSONA_KEYS.filter((k) => k === persona), roleSet: true } : {}),
    }),
    history: c.history ?? [],
    question: [
      ...(c.pageFacts
        ? [`Facts about the record on screen (JSON): ${JSON.stringify(c.pageFacts)}`]
        : []),
      // As the chat's firstMessage: only the plan's handle, never its id (ACA-1310).
      ...(c.plannerPage ? ["The plan on screen is handle r1."] : []),
      `Question: ${c.question}`,
    ].join("\n\n"),
    ...(c.plannerPage ? { handles: PLAN_HANDLES } : {}),
  });
  const deps: TurnDeps = {
    model,
    tools: picked,
    send: async (f) => {
      frames.push(f);
    },
    issueConfirmation: async (b) => {
      const token = `tok${++tokens}`;
      store.set(token, {
        channel: b.channel,
        tool: b.tool,
        args: b.args,
        subject: b.subject,
        turnId: b.turnId ?? null,
        toolCallId: b.toolCallId ?? null,
        expiresAt: Date.now() + 60_000,
      });
      return { token, expiresAt: Date.now() + 60_000 };
    },
    consumeConfirmation: async (token, b) => {
      const found = store.get(token);
      if (!confirmationMatches(found, b, Date.now())) return null;
      store.delete(token);
      return confirmedWrite(token, b);
    },
    dropConfirmation: async (token) => {
      store.delete(token);
    },
    askOptions: async (kind, handles: Handles): Promise<AskOptionWire[]> => {
      if (kind !== "child" && kind !== "athlete") return [];
      // As the caller: AI-consented children only (C9), each a handle of this question.
      return splitByConsent(WORLD.children, (x) => x.id, WORLD.aiAllowed).kept.map((x) => ({
        id: handles.add({ kind: "athlete", id: x.id, label: x.firstName }),
        label: x.firstName,
      }));
    },
    specialTerms,
    check: (out, sent, attempt) => checkDraft(out, sent, locale, attempt).pass,
  };

  let o = await advance(deps, s);
  const thenErrors: (string | null)[] = [];
  for (const t of c.then ?? []) {
    try {
      if ("answer" in t) {
        const p = o.state.pending;
        o = await answer(deps, o.state, {
          askId: t.answer.askId ?? (p?.kind === "ask" ? p.askId : ""),
          ...(t.answer.values ? { values: t.answer.values } : {}),
          ...(t.answer.text !== undefined ? { text: t.answer.text } : {}),
          ...(t.answer.skip ? { skip: true } : {}),
        });
      } else {
        const p = o.state.pending;
        const card = p?.kind === "approval" ? p.token : "";
        o =
          "deny" in t
            ? await approve(deps, o.state, card, false)
            : await approve(deps, o.state, t.approve === "card" ? card : "tok-forged", true);
      }
      thenErrors.push(null);
    } catch (e) {
      thenErrors.push(e instanceof Error ? e.message : String(e));
    }
  }
  const blocks =
    o.kind === "answered"
      ? resolveBlocks(o.blocks, o.state.raws, new Handles(o.state.handles), o.state.tools, {
          studio,
          sample: o.state.sample === true,
          disclosure: o.state.disclosure,
        }).blocks
      : [];
  return {
    outcome: outcomeOf(o),
    text: o.kind === "answered" ? o.text : "",
    modelCalls: calls.length,
    calls,
    frames,
    writes: runs.length,
    blocks,
    thenErrors,
  };
}

/** Everything the model was sent across the case's steps (for "never sent" properties). */
export const everythingSent = (r: EvalResult): string =>
  r.calls.map((c) => JSON.stringify(c.prompt)).join("\n");

export { sentText };
